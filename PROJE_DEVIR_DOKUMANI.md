# Risk Analizi Portalı — Proje Devir ve Teknik Durum Dokümanı

> **Son Güncelleme:** 22 Aralık 2026  
> **Amaç:** Bu doküman, projeyi devralacak veya başka bir sisteme entegre edecek geliştirici/AI ajan için mevcut mimariyi, bugüne kadar yapılan işleri, yaşanan hataları ve çözümlerini, canlı durumu ve yol haritasını tek yerde özetler.

---

## 1. Proje Özeti & Kimlik

* **Resmi Adı:** Risk Analizi Portalı
* **Hedef Alan Adı:** `https://risk.cankayaosgb.tr` *(yalnızca ekip içi kullanım)*
* **Arama Motoru Gizliliği:** `public/robots.txt` (`Disallow: /`), `<meta name="robots" content="noindex, nofollow">`, Nginx `X-Robots-Tag: noindex, nofollow, nosnippet`
* **Ana Proje Dizini:** `C:\Users\emins\.gemini\antigravity\scratch\isg_vds`
* **Kapsam:** "İSG Otomasyon" markası tamamen kaldırıldı. Kullanıcının tercihi doğrultusunda tüm mevcut çıktı modülleri korunmuştur (Risk Analizi, ADEP, Görevlendirmeler, YÇP, YEP, YDR ve bağımsız 4 adımlı Yıl Sonu modülü).
* **Teknoloji Yığını:**
  * **Backend:** Node.js (CommonJS) + Express 5 (`server.js` + `routes/`)
  * **Veritabanı:** SQLite (`better-sqlite3`, `WAL` modu, 18 tablo, `tr_norm` Türkçe arama fonksiyonu)
  * **PDF & Excel Yardımcıları:** Headless Microsoft Edge (Windows) / Chromium (Linux) PDF üretimi + Python (`openpyxl`, `pypdf`) betikleri
  * **Frontend:** Tek sayfalık HTML/JS/CSS uygulama (`public/index.html`, Tailwind CSS CDN, Font Awesome, `public/auth_admin_author.js`, `public/office_features.js`)
* **Kenarda Bekleyen Yan Proje (Bilge AI):** `C:\Users\emins\.gemini\antigravity\scratch\bilge_risk_finder`
  * Yerel `BILGEM-AI/Bilge-embedding-1B` modeliyle `4.382` risk kütüphanesi satırını anlamsal olarak eşleştiren bağımsız FastAPI test uygulaması (`8001` portu, şu an **kapalı**).
  * Tüm `4.382` satırın vektör indeksi önceden hesaplanıp `data/risk_embeddings.npy` (`35.9 MB`) ve `data/risk_meta.json` (`4.77 MB`) olarak hazır saklanmaktadır.

---

## 2. Güncel Klasör ve Modül Mimarisi

```text
isg_vds/
├── server.js                           # ~1.882 satır — Ana Express sunucusu, CRUD, route bağlama
├── lib/
│   ├── runtime.js                      # Çapraz platform PYTHON_BIN, Edge/Chromium PDF motoru, Türkçe norm, yasal kota hesabı
│   └── db_bootstrap.js                 # 18 tablo CREATE TABLE IF NOT EXISTS şeması, Proxy db, kesintisiz reloadDbFromFile()
├── routes/
│   ├── risk_report_routes.js           # ~2.385 satır — Risk Analizi matris, prosedür, son sayfa, PDF ve Excel
│   ├── adep_and_assignment_routes.js   # ~3.169 satır — ADEP, Görevlendirmeler, YÇP, YEP ve toplu PDF paketi
│   ├── annual_routes.js                # ~1.252 satır — YDR + bağımsız Yıl Sonu (YÇP & YDR) + İSG-KATİP rehber aktarımı
│   └── data_transfer_routes.js         # Admin yetkili .db durum / dışa aktarma / içe aktarma API'leri
├── auth_and_author_routes.js           # Kimlik doğrulama, rol izolasyonu (admin / author / user), Yazar onay akışı
├── office_features_routes.js           # Tatil/vekalet modu, günlük otomatik SQLite yedekleme, sektör paketleri
├── public/
│   ├── index.html                      # Ana SPA arayüzü (noindex, Risk Analizi Portalı markalı)
│   ├── auth_admin_author.js            # Giriş, Admin Paneli (kullanıcılar + Veri Yükleme & Sunucu Aktarımı), Yazar Paneli
│   ├── office_features.js              # Tatil modu ve ofis eklentileri UI
│   └── robots.txt                      # Arama motoru engeli (Disallow: /)
├── deploy/
│   ├── nginx-risk.cankayaosgb.tr.conf  # Nginx reverse proxy (100M upload limit, X-Forwarded-Proto, X-Robots-Tag)
│   └── setup-ubuntu.sh                 # Ubuntu kurulum betiği (Node 20, Python 3, Chromium, PM2, Nginx, Certbot)
├── .env.example                        # Örnek ortam değişkenleri (PORT, HOST, PUBLIC_URL, DB_PATH, PYTHON_BIN, CHROME_PATH)
├── .gitignore                          # Tüm *.db, *.sqlite*, backups/, uploads/, .env, *.pdf dosyalarını engeller
├── baslat.bat                          # Windows yerel başlatıcı
├── ofise_ac_yonetici.bat               # Windows Güvenlik Duvarı TCP 8000 açıcı (Yönetici olarak çalıştırılır)
├── README.md                           # GitHub temiz push + Ubuntu sunucu kurulum rehberi
├── export_*.py / merge_pdfs.py / parse_*.py  # Python Excel/PDF işleme betikleri
└── isg_database.db                     # YALNIZCA YERELDE (Git takibinden çıkarıldı — ASLA GitHub'a konmaz)
```

---

## 3. Bugüne Kadar Yapılanlar (Özet Kronoloji)

1. **Çekirdek Risk Analizi & Raporlama:**
   * 5x5 L tipi matris hesaplamaları, `4.382` satırlık onaylı `risk_library` entegrasyonu.
   * Risk Analizi (Prosedür + Toplam Matris + Son Sayfa), ADEP, Görevlendirmeler, YÇP, YEP ve YDR çıktıları (HTML yazdırma, Headless PDF, Excel).
   * Çoklu kullanıcı rolleri (`admin`, `author`, `user`), tatil/vekalet modu ve günlük otomatik SQLite yedekleme.
2. **Bağımsız Yıl Sonu (YÇP & YDR) Sistemi:**
   * Risk analizinden bağımsız `annual_evaluations` ve `annual_company_directory` tabloları eklendi.
   * İSG-KATİP Excel'den `319` firmalık rehber yüklendi; seçilip tamamlanan firmaların listeden otomatik düşmesi sağlandı.
   * Uzman bazlı kullanıcı hesapları (`turgut`, `soner`, `vildan`, `nurten`, `adnan`, `fatih`) oluşturuldu.
3. **Baskı / PDF Kalite ve Formül Düzeltmeleri:**
   * Her A4 yatay Risk Analizi sayfasında imza/sayfa numarası alt bilgisinin aynı hizada en altta sabitlenmesi (`commit 910bd0b`).
   * Risk matrisi üst antetinden işveren adının kaldırılması ve revizyon tarihi girildiğinde Risk Analizi, YÇP ve YEP formüllerinde öncelikli olarak `revision_date` kullanılması (`commit bbe76ac`).
   * Risk Analizi ve Prosedür baskılarındaki yatay beyaz kesik çizgilerin (banding) **tam renkli baskı korunarak** çözülmesi (`commit d63ad5e`).
4. **Modülerleştirme, Marka Dönüşümü & Sunucu Hazırlığı (`commit 1457733`):**
   * `server.js` dosyası `8.805` satırdan `1.882` satıra indirildi; rapor ve veri aktarım rotaları `routes/` ve `lib/` altına ayrıldı.
   * Windows/Linux çapraz platform Python ve Chromium/Edge algılaması eklendi; sabit masaüstü dosya yolları kaldırıldı.
   * `lib/db_bootstrap.js` ile boş bir klonda `18` tablonun sıfırdan otomatik oluşturulması doğrulandı.
   * "İSG Otomasyon" / "İSG VDS SİSTEMİ" kaldırılıp **Risk Analizi Portalı (`risk.cankayaosgb.tr`)** markalaması ve arama motoru gizliliği uygulandı.
   * Admin Paneli'ne **Veri Yükleme & Sunucu Aktarımı** bölümü eklendi (`.db` indir, `.db` yükle & kesintisiz aktif et, İSG-KATİP `.xlsx` yükle).
   * `isg_database.db` Git takibinden çıkarıldı (`git rm --cached`), `.gitignore` sıkılaştırıldı ve Ubuntu + Nginx kurulum paketi (`deploy/`) hazırlandı.
   * Oturum çerezine `HttpOnly` ve HTTPS üzerinde otomatik `Secure` bayrağı eklendi.
5. **Bilge AI (Yan Proje):**
   * Masaüstündeki `BILGEM-AI/Bilge-embedding-1B` modeli ile `bilge_risk_finder` test sistemi kuruldu.
   * Faaliyet filtresi kaldırıldı; tüm `4.382` satırda arama yapacak şekilde güncellendi. Şu an kapalı ve kenarda tutuluyor.

---

## 4. Yaşanan Hatalar, Kök Nedenler ve Çözümler

| Sorun | Kök Neden | Uygulanan Çözüm |
| --- | --- | --- |
| **Risk Analizi çıktılarında yatay kesik beyaz çizgiler (banding)** | Global `print-color-adjust: exact` ile tam boy koyu lacivert/mavi/yeşil başlık blokları ve `#0f172a` RGB gövde metinleri yazıcıyı renkli raster moduna zorluyordu. İlk siyah-beyaz çözüm (`f170264`) kullanıcı tarafından reddedildi. | Renkli baskı geri açıldı; koyu tam boy bloklar açık tonlu kurumsal şeritlere (`#eff6ff`, `#f1f5f9`, `#dbeafe`, `#dcfce7`) çevrildi, gövde metinleri/kenarlıklar saf `#000000` yapıldı, risk rozetleri renkli kaldı (`d63ad5e`). |
| **Risk Analizi sayfa sonu / imza kutusu kaymaları** | Satır içerik yüksekliği değişken olduğu için imza bloğu her sayfada farklı konumda kalıyordu. | `.rd-sheet` baskıda sabit `196mm` + flex kolon + `.sig-table { margin-top: auto }` yapısına alındı (`910bd0b`). |
| **Ofis bilgisayarlarından siteye erişilememesi** | DHCP nedeniyle yerel IP sürekli değişti (`192.168.1.6` → `192.168.1.13` → `192.168.1.3`) ve Windows Güvenlik Duvarı'nda TCP `8000` gelen izni eksikti. | Tek tıkla kural ekleyen `ofise_ac_yonetici.bat` oluşturuldu; sabit bilgisayar adı `http://BURSASPOR-PC:8000` önerildi. Kalıcı çözüm `risk.cankayaosgb.tr` sunucusuna taşınmasıdır. |
| **GitHub'a veri sızma riski** | Eski Git geçmişinde `isg_database.db` dosyası takip ediliyordu. | `.gitignore` güncellendi, `git rm --cached isg_database.db` çalıştırıldı. **Önemli:** GitHub'a push ederken eski geçmiş gönderilmemeli; `git checkout --orphan github-clean` ile tek temiz commit oluşturulmalı. |
| **Windows `git push` SSL hatası** | Yerel ortamda `schannel: SEC_E_UNTRUSTED_ROOT` hatası alındı. | Son commit'ler yerelde `main` dalında biriktirildi; GitHub push öncesinde Git SSL/sertifika ayarı veya credential yapılandırması kontrol edilmeli. |
| **Bilge-embedding-1B bellek/hız krizi (`os error 1455`)** | Cihazda `5.74 GB` RAM (`AMD Ryzen 3 7320U`, CUDA yok) ve yoğun tarayıcı sanal bellek kullanımı nedeniyle `batch_size=32` ve `quantize_dynamic` OOM/commit hatası verdi. | `low_cpu_mem_usage=True`, `max_seq_length=64`, `batch_size=4` ve `500`'er satırlık kalıcı `.npy` parçaları ile `4.382` satırın tamamı sıfır hatayla indekslendi (`data/chunks/` + `data/risk_embeddings.npy`). |

---

## 5. Mevcut Canlı Durum & Doğrulanan Metrikler

* **Son Yerel Commit:** `1457733` (`main` dalı)
* **Canlı Yerel Sunucu:** `http://0.0.0.0:8000` (`node server.js`, çalışıyor)
* **Git Gizlilik Durumu:** `git ls-files | Select-String "\.db$"` → boş *(yerel `isg_database.db` diskte sağlam)*
* **Veritabanı Özeti (`isg_database.db`, `15.22 MB`):**
  * `users`: `9`
  * `companies`: `13`
  * `company_risks`: `1.375`
  * `risk_library`: `4.382` *(dokunulmadan korunmalı)*
  * `annual_company_directory`: `319`
  * `annual_evaluations`: `2`
  * `employees`: `4`
  * `pending_library_risks`: `0`
  * `backups/`: `28` yedek dosyası (en yenisi `isg_2026-12-22.db`)
* **Son Doğrulamalar:**
  * Tüm JS dosyalarında `node --check` exit code `0`.
  * Boş geçici `DB_PATH` başlatma testi: `18` tablo + varsayılan kullanıcılar (`admin`, `yazar`, `uzman1`) hatasız oluştu.
  * Canlı HTTP testleri: `GET /` (`200`, `Risk Analizi Portalı`, `noindex`, `İSG Otomasyon` yok), `GET /robots.txt` (`Disallow: /`), `GET /api/admin/data/status` (`200`), `GET /api/admin/data/export-db` (`200`, geçerli `SQLite format 3`), `GET risk-assessment` (`200`), `GET adep` (`200`), `GET annual-evals` (`200`).

---

## 6. Başka Sisteme Bağlama & İleride Yapılacaklar

### A. Başka Sisteme Entegre Edecek Ajan İçin Kritik Bilgiler
* **Kimlik Doğrulama:**
  * `POST /api/auth/login` (`{ username, password }`) → `isg_session` (`HttpOnly` cookie) ve JSON içinde `token` döner.
  * Tüm `/api/*` istekleri hem cookie hem `Authorization: Bearer <token>` kabul eder.
  * **Katı Rol İzolasyonu (`auth_and_author_routes.js`):**
    * `admin`: Kullanıcı yönetimi, günlük yedekler, `.db` indir/yükle (`/api/admin/data/*`). `/api/companies` gibi uzman rotalarına **403** alır.
    * `author`: Risk kütüphanesi düzenleme ve uzman önerilerini onaylama.
    * `user`: Kendi firmaları, risk satırları, çalışanlar, raporlar (`/api/companies*`, `/api/company-risks*`, `/api/risk-library*`, `/api/annual-evals*`).
* **Temel Entegrasyon Uç Noktaları:**
  * `GET /api/companies` / `GET /api/companies/:id`
  * `GET /api/companies/:id/risks`
  * `POST /api/companies/:id/risks/import-batch`
  * `GET /api/risk-library` (4.382 onaylı madde)
  * `GET /api/companies/:id/reports/risk-assessment?section=matrix|procedure|all`
  * `GET /api/companies/:id/reports/risk-assessment-download-pdf`
  * `GET /api/admin/data/status` | `GET /api/admin/data/export-db` | `POST /api/admin/data/import-db`
* **Entegrasyon Kuralları / Dikkat Edilecekler:**
  1. `risk_library` içindeki `4.382` onaylı satırı doğrudan silme veya toplu bozma işlemi yapılmamalıdır.
  2. SQLite `WAL` modunda tek-yazıcı mantığıyla çalışır; eşzamanlı çok yüksek yazma trafiği olan başka bir sistem bağlanacaksa doğrudan `.db` dosyasına erişmek yerine **HTTP API üzerinden** konuşulmalıdır.
  3. Sunucular arası (machine-to-machine) entegrasyon gerekiyorsa mevcut kullanıcı oturumu yerine özel bir **API Key / servis tokenı** ve isteğe bağlı webhook eklenmesi önerilir.
  4. `auth_and_author_routes.js` içindeki loopback istisnası (`127.0.0.1` + `User-Agent: Headless`) yalnızca yerel Edge/Chromium PDF çıktısı içindir.

### B. Önerilen Sonraki Adımlar (Öncelik Sırasıyla)
1. **GitHub'a Temiz Yayınlama:** `README.md` içindeki `git checkout --orphan github-clean` adımlarıyla `.db` olmadan yeni bir repo'ya push edilmesi.
2. **Ubuntu Sunucu & SSL Kurulumu (`risk.cankayaosgb.tr`):** DNS `A` kaydı yönlendirmesi → `deploy/setup-ubuntu.sh` → `certbot --nginx -d risk.cankayaosgb.tr` → Admin Paneli'nden yerel `.db` dosyasının yüklenmesi ve varsayılan `admin` şifresinin değiştirilmesi.
3. **Bilge AI Ana Sistem Entegrasyonu:** Daha yüksek RAM'li sunucuda hazır `4.382` satırlık `risk_embeddings.npy` indeksi kullanılarak Risk Analizi ekranına *"Saha Notundan Madde Öner → Firmaya Aktar"* özelliği bağlanabilir.
4. **Sunucu Dışı Otomatik Yedekleme:** Günlük `.db` yedeklerinin S3, Google Drive veya uzak bir sunucuya (`rsync`/cron) otomatik kopyalanması.
5. **Yıl Sonu (YÇP & YDR) Uzman Takip Özeti:** `319` firmadan hangi uzmanın kaç firmayı bitirip kaçının kaldığını gösteren özet tablo.
6. **Frontend Parçalama:** `public/index.html` (`~9.300` satır) dosyasının modüler HTML/JS parçalarına ayrılması.
7. **Renkli Baskı Fiziksel Doğrulama:** `d63ad5e` düzeltmesinden sonra ofis yazıcısından bir test çıktısı alınıp çizgi/renk kalitesinin teyit edilmesi.
