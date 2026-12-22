# Risk Analizi Portalı (`risk.cankayaosgb.tr`)

Çankaya OSGB ekibi için geliştirilmiş web tabanlı **Risk Analizi Portalı** (tüm mevcut rapor/çıktı modülleri dahil: Risk Analizi, ADEP, Görevlendirmeler, YÇP, YEP, YDR ve Yıl Sonu değerlendirmeleri).

> **Gizlilik Notu:** Bu GitHub deposunda **hiçbir veritabanı (`.db`), firma kaydı veya yedek dosyası bulunmaz.** Tüm veriler sunucuya kurulumdan sonra Admin Panelindeki **Veri Yükleme & Sunucu Aktarımı** bölümünden yüklenir.

## Proje Yapısı
- `server.js` — Ana Express sunucusu ve temel CRUD uç noktaları
- `lib/runtime.js` — Çapraz platform (Windows/Linux) Python, Chromium/Edge PDF ve yardımcı fonksiyonlar
- `lib/db_bootstrap.js` — SQLite şema başlatma (18 tablo) ve sıfır kesintili `.db` içe aktarma
- `routes/risk_report_routes.js` — Risk Analizi matris, prosedür, son sayfa, PDF ve Excel raporları
- `routes/adep_and_assignment_routes.js` — ADEP, görevlendirmeler, YÇP ve YEP raporları
- `routes/annual_routes.js` — YDR ve bağımsız Yıl Sonu (YÇP & YDR) modülü
- `routes/data_transfer_routes.js` — Admin `.db` indirme/yükleme uç noktaları
- `deploy/` — Ubuntu sunucu kurulum betiği ve Nginx yapılandırması (`risk.cankayaosgb.tr`)

## 1. GitHub'a Veri Koymadan Gönderme
> Eğer geçmiş commit'lerde veritabanı dosyası (`isg_database.db`) vardıysa **eski geçmişi push etmeyin**; yeni boş bir repo oluşturup temiz tek commit (orphan branch) olarak gönderin.

```powershell
# Yerelde .db dosyasını asla kaybetmeden sadece yeni temiz geçmişle push etmek için:
git checkout --orphan github-clean
git add .
git commit -m "Risk Analizi Portali initial clean release (no data)"
git remote add github https://github.com/<KULLANICI>/<REPO>.git
git push -u github github-clean:main
```

## 2. Ubuntu Sunucuya Kurulum (`risk.cankayaosgb.tr`)
1. DNS panelinde `risk.cankayaosgb.tr` için **A kaydını** sunucu IP adresine yönlendirin.
2. Sunucuda depoyu klonlayıp kurulum betiğini çalıştırın:
```bash
git clone https://github.com/<KULLANICI>/<REPO>.git /opt/risk-analizi-portali
cd /opt/risk-analizi-portali
chmod +x deploy/setup-ubuntu.sh
./deploy/setup-ubuntu.sh
```
3. HTTPS (SSL) sertifikasını etkinleştirin:
```bash
sudo certbot --nginx -d risk.cankayaosgb.tr
```

## 3. Verileri Sunucuya Yükleme
1. Yerel sistemde **Admin** hesabıyla giriş yapın → **Admin Paneli → Veri Yükleme & Sunucu Aktarımı → Tam Veritabanı İndir (`.db`)**.
2. `https://risk.cankayaosgb.tr` adresinde ilk açılışta oluşturulan varsayılan yönetici hesabıyla (`admin` / `admin123`) giriş yapın.
3. **Admin Paneli → Veri Yükleme & Sunucu Aktarımı → Veritabanı Yükle (`.db`)** alanından indirdiğiniz dosyayı yükleyin. Önceki boş veritabanı otomatik yedeklenir ve tüm kullanıcılar, firmalar ve 4.382 maddelik risk kütüphanesi anında aktif olur.
4. *(İsteğe bağlı)* İlk girişten sonra `admin` şifresini güncellemeyi unutmayın.

## Yerel Çalıştırma (Windows)
- `baslat.bat` dosyasını çalıştırın → `http://localhost:8000`
- Ofis ağına açmak için `ofise_ac_yonetici.bat` dosyasına sağ tıklayıp **Yönetici olarak çalıştır** deyin.

## Lisans ve Telif Hakkı

- **Telif Sahibi:** Mehmet Emin Sezgin (`szgn_emin` — `m.e.sezgin04@gmail.com`)
- **Lisans:** [PolyForm Noncommercial License 1.0.0](LICENSE)
- Kaynak kod açıktır ve incelenebilir; ancak telif sahibinin yazılı izni olmadan **satılamaz, ticari amaçla kullanılamaz, pazarlanamaz veya ücretli bir sisteme dahil edilemez.**
