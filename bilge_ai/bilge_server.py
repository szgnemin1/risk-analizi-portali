# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
"""
Risk Analizi Portalı için yerel Bilge AI anlamsal arama HTTP mikroservisi.
Sadece 127.0.0.1 üzerinde çalışır (varsayılan port: 8011).
"""
import json
import os
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8')

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, 'data')
EMBEDDINGS_PATH = os.path.join(DATA_DIR, 'risk_embeddings.npy')
META_PATH = os.path.join(DATA_DIR, 'risk_meta.json')
INDEXER_SCRIPT = os.path.join(BASE_DIR, 'bilge_indexer.py')

PORT = int(os.environ.get('BILGE_PORT', '8011'))
HOST = os.environ.get('BILGE_HOST', '127.0.0.1')
DEFAULT_MODEL = os.environ.get('BILGE_MODEL', 'BILGEM-AI/Bilge-embedding-1B')
THREADS = int(os.environ.get('BILGE_THREADS', str(min(12, os.cpu_count() or 4))))


class BilgeState:
    def __init__(self):
        self.lock = threading.Lock()
        self.model = None
        self.model_name = DEFAULT_MODEL
        self.embeddings = None
        self.ids = []
        self.indexed_at = None
        self.ready = False
        self.error = None
        self.reindexing = False
        self.supports_query_prompt = False

    def load_index(self):
        import numpy as np
        if not (os.path.exists(EMBEDDINGS_PATH) and os.path.exists(META_PATH)):
            self.error = 'Vektör indeksi henüz oluşturulmadı. Önce bilge_indexer.py çalıştırın.'
            self.ready = False
            return False
        with open(META_PATH, 'r', encoding='utf-8') as f:
            meta = json.load(f)
        arr = np.load(EMBEDDINGS_PATH).astype(np.float32, copy=False)
        # Ensure L2 normalization for exact cosine similarity via dot product
        norms = np.linalg.norm(arr, axis=1, keepdims=True)
        norms[norms == 0] = 1.0
        arr = arr / norms
        with self.lock:
            self.embeddings = arr
            self.ids = [int(x) for x in meta.get('ids', [])]
            self.model_name = meta.get('model') or DEFAULT_MODEL
            self.indexed_at = meta.get('indexed_at')
        print(f'[Bilge Server] İndeks yüklendi: {len(self.ids)} kayıt, dim={arr.shape[1]}, model={self.model_name}')
        return True

    def load_model(self):
        import torch
        from sentence_transformers import SentenceTransformer

        torch.set_num_threads(max(1, THREADS))
        hf_token = (os.environ.get('HF_TOKEN') or os.environ.get('HUGGINGFACE_HUB_TOKEN') or '').strip() or None
        print(f'[Bilge Server] Model yükleniyor: {self.model_name} (threads={THREADS})...')
        t0 = time.time()
        mdl = SentenceTransformer(
            self.model_name,
            device='cpu',
            trust_remote_code=True,
            token=hf_token,
        )
        prompts = getattr(mdl, 'prompts', None) or {}
        with self.lock:
            self.model = mdl
            self.supports_query_prompt = isinstance(prompts, dict) and ('query' in prompts)
            self.ready = self.embeddings is not None and len(self.ids) > 0
            self.error = None if self.ready else 'İndeks hazır değil.'
        print(f'[Bilge Server] Model hazır ({time.time() - t0:.1f} sn, query_prompt={self.supports_query_prompt})')

    def search(self, query, top_k=30, min_score=0.15):
        import numpy as np

        with self.lock:
            if not self.ready or self.model is None or self.embeddings is None:
                raise RuntimeError(self.error or 'Bilge AI henüz hazır değil.')
            mdl = self.model
            emb = self.embeddings
            ids = self.ids
            use_prompt = self.supports_query_prompt

        t0 = time.time()
        enc_kwargs = {'normalize_embeddings': True, 'convert_to_numpy': True}
        if use_prompt:
            enc_kwargs['prompt_name'] = 'query'
        q_vec = mdl.encode([query], **enc_kwargs)[0].astype(np.float32)
        norm = float(np.linalg.norm(q_vec))
        if norm > 0:
            q_vec = q_vec / norm

        scores = emb @ q_vec
        k = max(1, min(int(top_k), len(ids)))
        top_idx = np.argpartition(scores, -k)[-k:]
        top_idx = top_idx[np.argsort(scores[top_idx])[::-1]]

        results = []
        for idx in top_idx:
            sc = float(scores[idx])
            if sc >= float(min_score):
                results.append({'id': ids[int(idx)], 'score': round(sc, 4)})
        elapsed_ms = round((time.time() - t0) * 1000)
        return results, elapsed_ms


STATE = BilgeState()


def _run_reindex_bg():
    try:
        print('[Bilge Server] Arka plan indeksleme başladı...')
        proc = subprocess.run([sys.executable, INDEXER_SCRIPT], check=False)
        if proc.returncode == 0:
            STATE.load_index()
            with STATE.lock:
                STATE.ready = STATE.model is not None and STATE.embeddings is not None
                STATE.error = None
            print('[Bilge Server] Arka plan indeksleme ve sıcak yeniden yükleme tamamlandı.')
        else:
            print(f'[Bilge Server] İndeksleme hata kodu ile bitti: {proc.returncode}', file=sys.stderr)
    except Exception as exc:
        print(f'[Bilge Server] Reindex hatası: {exc}', file=sys.stderr)
    finally:
        with STATE.lock:
            STATE.reindexing = False


class BilgeHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        sys.stdout.write(f'[Bilge HTTP] {self.address_string()} - {format % args}\n')
        sys.stdout.flush()

    def _send_json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split('?')[0] == '/health':
            with STATE.lock:
                self._send_json(200, {
                    'ok': True,
                    'ready': STATE.ready,
                    'model': STATE.model_name,
                    'count': len(STATE.ids),
                    'indexed_at': STATE.indexed_at,
                    'reindexing': STATE.reindexing,
                    'error': STATE.error,
                })
            return
        self._send_json(404, {'error': 'Not found'})

    def do_POST(self):
        path = self.path.split('?')[0]
        content_len = int(self.headers.get('Content-Length') or 0)
        raw = self.rfile.read(content_len) if content_len > 0 else b'{}'
        try:
            body = json.loads(raw.decode('utf-8')) if raw else {}
        except Exception:
            self._send_json(400, {'error': 'Geçersiz JSON'})
            return

        if path == '/search':
            query = str(body.get('query') or '').strip()
            if len(query) < 2:
                self._send_json(400, {'error': 'Arama metni en az 2 karakter olmalıdır.'})
                return
            top_k = int(body.get('top_k') or 30)
            min_score = float(body.get('min_score') if body.get('min_score') is not None else 0.15)
            try:
                results, elapsed_ms = STATE.search(query, top_k=top_k, min_score=min_score)
                self._send_json(200, {
                    'ok': True,
                    'model': STATE.model_name,
                    'elapsed_ms': elapsed_ms,
                    'results': results,
                })
            except Exception as exc:
                self._send_json(503, {'error': str(exc)})
            return

        if path == '/reindex':
            with STATE.lock:
                if STATE.reindexing:
                    self._send_json(409, {'error': 'İndeksleme zaten sürüyor.'})
                    return
                STATE.reindexing = True
            threading.Thread(target=_run_reindex_bg, daemon=True).start()
            self._send_json(202, {'ok': True, 'message': 'İndeksleme arka planda başlatıldı.'})
            return

        self._send_json(404, {'error': 'Not found'})


def main():
    try:
        if STATE.load_index():
            STATE.load_model()
        else:
            print(f'[Bilge Server] UYARI: {STATE.error}')
    except Exception as exc:
        STATE.error = str(exc)
        STATE.ready = False
        print(f'[Bilge Server] Başlatma hatası: {exc}', file=sys.stderr)

    server = ThreadingHTTPServer((HOST, PORT), BilgeHandler)
    print(f'[Bilge Server] Dinleniyor: http://{HOST}:{PORT}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\n[Bilge Server] Kapatılıyor...')
        server.server_close()


if __name__ == '__main__':
    main()
