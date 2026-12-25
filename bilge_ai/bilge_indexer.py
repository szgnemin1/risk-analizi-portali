# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
"""
Risk Kütüphanesi (risk_library) için TÜBİTAK BİLGEM Bilge-embedding-1B
vektör indeksi oluşturucu.
"""
import argparse
import datetime
import json
import os
import sqlite3
import sys
import time

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8')

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(BASE_DIR)
DATA_DIR = os.path.join(BASE_DIR, 'data')
EMBEDDINGS_PATH = os.path.join(DATA_DIR, 'risk_embeddings.npy')
META_PATH = os.path.join(DATA_DIR, 'risk_meta.json')
DEFAULT_DB_PATH = os.environ.get('DB_PATH') or os.path.join(REPO_ROOT, 'isg_database.db')
DEFAULT_MODEL = os.environ.get('BILGE_MODEL', 'BILGEM-AI/Bilge-embedding-1B')


def build_doc_text(row):
    activity, sub_activity, danger, risk_effect, measures = row
    parts = [
        f"Faaliyet: {(activity or '').strip()}",
        f"Alt Faaliyet: {(sub_activity or activity or '').strip()}",
        f"Tehlike: {(danger or '').strip()}",
    ]
    if risk_effect and str(risk_effect).strip():
        parts.append(f"Risk: {str(risk_effect).strip()}")
    if measures and str(measures).strip():
        parts.append(f"Önlem: {str(measures).strip()[:600]}")
    return " | ".join(parts)


def load_risk_rows(db_path):
    abs_db = os.path.abspath(db_path).replace('\\', '/')
    con = sqlite3.connect(f'file:{abs_db}?mode=ro', uri=True)
    try:
        rows = con.execute(
            """
            SELECT id, activity, sub_activity, danger, risk_effect, recommended_measures
            FROM risk_library
            ORDER BY id ASC
            """
        ).fetchall()
    finally:
        con.close()
    return rows


def main():
    parser = argparse.ArgumentParser(description='Bilge AI Risk Library Indexer')
    parser.add_argument('--db', default=DEFAULT_DB_PATH, help='SQLite veritabanı yolu')
    parser.add_argument('--model', default=DEFAULT_MODEL, help='Hugging Face model adı')
    parser.add_argument('--batch-size', type=int, default=int(os.environ.get('BILGE_BATCH_SIZE', '16')))
    parser.add_argument('--threads', type=int, default=int(os.environ.get('BILGE_THREADS', str(min(12, os.cpu_count() or 4)))))
    args = parser.parse_args()

    if not os.path.exists(args.db):
        print(f'HATA: Veritabanı bulunamadı: {args.db}', file=sys.stderr)
        sys.exit(1)

    os.makedirs(DATA_DIR, exist_ok=True)
    rows = load_risk_rows(args.db)
    if not rows:
        print('HATA: risk_library tablosunda kayıt bulunamadı.', file=sys.stderr)
        sys.exit(1)

    ids = [int(r[0]) for r in rows]
    texts = [build_doc_text(r[1:]) for r in rows]
    print(f'[Bilge Indexer] {len(ids)} madde okundu. Model yükleniyor: {args.model} (threads={args.threads})...')

    try:
        import numpy as np
        import torch
        from sentence_transformers import SentenceTransformer
    except ImportError as exc:
        print(
            'HATA: Gerekli Python paketleri eksik. Kurulum:\n'
            '  pip install -r bilge_ai/requirements_bilge.txt\n'
            f'Detay: {exc}',
            file=sys.stderr,
        )
        sys.exit(1)

    torch.set_num_threads(max(1, args.threads))
    hf_token = (os.environ.get('HF_TOKEN') or os.environ.get('HUGGINGFACE_HUB_TOKEN') or '').strip() or None

    t0 = time.time()
    try:
        model = SentenceTransformer(
            args.model,
            device='cpu',
            trust_remote_code=True,
            token=hf_token,
        )
    except Exception as exc:
        msg = str(exc)
        if '401' in msg or '403' in msg or 'gated' in msg.lower():
            print(
                f'HATA: "{args.model}" erişim onaylı (gated) bir modeldir.\n'
                '1. https://huggingface.co/BILGEM-AI/Bilge-embedding-1B adresinden lisans şartlarını onaylayın.\n'
                '2. Read yetkili bir Hugging Face token oluşturun.\n'
                '3. $env:HF_TOKEN="hf_..." ayarlayıp tekrar çalıştırın.\n'
                'Alternatif (açık model): $env:BILGE_MODEL="sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"\n'
                f'Detay: {msg}',
                file=sys.stderr,
            )
        else:
            print(f'HATA: Model yüklenemedi: {msg}', file=sys.stderr)
        sys.exit(1)

    print(f'[Bilge Indexer] Model {time.time() - t0:.1f} sn içinde yüklendi. Vektörleme başlıyor (batch={args.batch_size})...')
    t1 = time.time()
    embeddings = model.encode(
        texts,
        batch_size=max(1, args.batch_size),
        show_progress_bar=True,
        normalize_embeddings=True,
        convert_to_numpy=True,
    )
    embeddings_f16 = np.asarray(embeddings, dtype=np.float16)

    tmp_npy = EMBEDDINGS_PATH + '.tmp.npy'
    tmp_meta = META_PATH + '.tmp'
    np.save(tmp_npy, embeddings_f16)
    meta = {
        'model': args.model,
        'count': len(ids),
        'dim': int(embeddings_f16.shape[1]),
        'dtype': 'float16',
        'indexed_at': datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        'elapsed_sec': round(time.time() - t1, 1),
        'ids': ids,
    }
    with open(tmp_meta, 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False)

    os.replace(tmp_npy, EMBEDDINGS_PATH)
    os.replace(tmp_meta, META_PATH)

    size_mb = os.path.getsize(EMBEDDINGS_PATH) / (1024 * 1024)
    print(
        f'[Bilge Indexer] TAMAMLANDI: {len(ids)} madde, boyut={embeddings_f16.shape[1]}, '
        f'dosya={size_mb:.2f} MB, süre={meta["elapsed_sec"]} sn'
    )


if __name__ == '__main__':
    main()
