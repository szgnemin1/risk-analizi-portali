# Bilge AI — Anlamsal Risk Arama Mikroservisi

TÜBİTAK BİLGEM **`BILGEM-AI/Bilge-embedding-1B`** modeliyle Risk Kütüphanesindeki (`risk_library`) onaylı maddeler arasında **Türkçe anlamsal arama** sağlar. Model metin uydurmaz; yalnızca veritabanındaki onaylı maddeleri benzerlik puanıyla sıralar.

Bu servis tamamen **opsiyoneldir**. Çalışmıyorken ana Risk Analizi Portalı normal kelime aramasıyla sorunsuz çalışmaya devam eder.

## `192.168.1.7` Kurulum Adımları (PowerShell)

1. **Paketleri kurun** (`torch 2.15.0+cpu` kurulu olduğundan hızlıca kurulur):
   ```powershell
   pip install -r bilge_ai\requirements_bilge.txt
   ```

2. **Hugging Face erişimini ayarlayın** (`Bilge-embedding-1B` erişim onaylı/gated modeldir):
   - https://huggingface.co/BILGEM-AI/Bilge-embedding-1B sayfasında lisans şartlarını onaylayın.
   - Read yetkili bir token oluşturup ortam değişkenine tanımlayın:
   ```powershell
   $env:HF_TOKEN = "hf_..."
   ```
   *(İsterseniz token gerektirmeyen açık çok dilli alternatif için `$env:BILGE_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"` kullanabilirsiniz.)*

3. **Vektör indeksini 1 kez oluşturun** (`bilge_ai\data\risk_embeddings.npy`, ~14 MB):
   ```powershell
   python bilge_ai\bilge_indexer.py --batch-size 16 --threads 12
   ```

4. **Arama mikroservisini başlatın** (`http://127.0.0.1:8011`):
   ```powershell
   python bilge_ai\bilge_server.py
   ```
   `pm2` ile kalıcı çalıştırmak için:
   ```powershell
   pm2 start bilge_ai\bilge_server.py --name bilge-ai --interpreter python
   pm2 save
   ```

5. **Kütüphane toplu güncellendikten sonra indeksi yenilemek için:**
   ```powershell
   python bilge_ai\bilge_indexer.py
   # ardından pm2 restart bilge-ai  (veya POST http://127.0.0.1:8011/reindex)
   ```

## Ortam Değişkenleri
| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `BILGE_MODEL` | `BILGEM-AI/Bilge-embedding-1B` | Kullanılacak embedding modeli |
| `BILGE_PORT` | `8011` | Mikroservis portu (`127.0.0.1`) |
| `BILGE_THREADS` | `min(12, cpu_count)` | PyTorch CPU iş parçacığı sayısı |
| `BILGE_AI_URL` | `http://127.0.0.1:8011` | Ana `server.js` proxy hedefi |
| `HF_TOKEN` | *(boş)* | Gated Hugging Face modeli için token |
