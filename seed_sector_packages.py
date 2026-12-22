# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
import sqlite3

db_path = 'C:/Users/emins/.gemini/antigravity/scratch/isg_vds/isg_database.db'
conn = sqlite3.connect(db_path)
c = conn.cursor()

# 1. Verify risk_library count before
c.execute('SELECT count(*) FROM risk_library')
initial_count = c.fetchone()[0]
print(f"Initial risk_library item count: {initial_count}")

base = ['Acil Durumlar', 'Elektrik Kullanımı', 'Salgın Hastalıklar', 'sosyal tesisler kullanımı', 'yemekhane kullanımı']

detailed_packages = [
    # ---------------- 1. İNŞAAT VE YAPI GRUBU ----------------
    {
        'name': 'Bina İnşaatı & Şantiye (Kaba Yapı İşleri)',
        'desc': 'NACE 41.20: Kalıp, demir, beton dökümü, iskele, yüksekte çalışma, kule vinç ve şantiye acil durumları',
        'activities': base + ['yüksekte çalışma', 'İnşaat kalıp işleri', 'İnşaat demir işleri', 'İnşaat duvar örme işleri', 'İnşaat işleri genel çalışma', 'küçük inşaatlar', 'El aletleri kullanımı', 'İş Makinaları Kullanımı']
    },
    {
        'name': 'İç Mekan, Dekorasyon & İnce İnşaat İşleri',
        'desc': 'NACE 43.31, 43.32, 43.33, 43.34: Alçı, boya, alçıpan, sıva, şap, seramik, pvc doğrama ve cam montajı',
        'activities': base + ['Alçı - Boya işleri', 'alçıpan işleri', 'Alçıpan İşleri', 'sıva işleri', 'şap işleri', 'pvc alüminyum cam işleri', 'El aletleri kullanımı', 'El merdiven kullanımı']
    },
    {
        'name': 'Yol, Asfalt, Köprü & Altyapı İnşaatı',
        'desc': 'NACE 42.11, 42.12, 42.21: Asfalt serimi, yol bordür, kazı hafriyat, silindir, finişer ve iş makineleri',
        'activities': base + ['Asfalt - yol çalışmaları', 'kaldırım - yol bordür taşı döşenmesi, tamiri, bakımı', 'kazı hafriyat', 'İş Makinaları Kullanımı', 'Araç Kullanımı']
    },
    {
        'name': 'Çelik Konstrüksiyon & Prefabrik Yapı Montajı',
        'desc': 'NACE 25.11, 43.99: Çelik kolon/kiriş montajı, aşıklar, çatı makası, kaynak, vinçle kaldırma ve yüksekte çalışma',
        'activities': base + ['Çelik konstrüksiyon işleri', 'kaynak işleri', 'kaynak / kesme işleri', 'yüksekte çalışma', 'El aletleri kullanımı', 'İş Makinaları Kullanımı']
    },
    {
        'name': 'Bina Yıkımı, Hafriyat & Asbest Söküm İşleri',
        'desc': 'NACE 43.11, 43.12: Kontrollü yıkım, kırma, asbest söküm/uzaklaştırma, derin kazı hafriyat ve ağır iş makineleri',
        'activities': base + ['yıkma / kırma', 'Asbestle çalışma', 'kazı hafriyat', 'İş Makinaları Kullanımı', 'Kapalı alanda çalışma']
    },
    {
        'name': 'İzolasyon, Yalıtım & Çatı Kaplama İşleri',
        'desc': 'NACE 43.29, 43.91: Membran yapıştırma, pürmüz/LPG kullanımı, su ve ısı yalıtımı, çatı kaplama ve yüksekte çalışma',
        'activities': base + ['İzolasyon işleri', 'yüksekte çalışma', 'Basınçlı kaplar ( tüpler )', 'El aletleri kullanımı', 'kimyasallarla çalışma']
    },
    {
        'name': 'Tarihi Eser Restorasyonu & Yapı Güçlendirme',
        'desc': 'NACE 41.20.01: Hasar tespiti, yapı statik kontrolü, kumlama, raspa, enjeksiyon ve restorasyon iskeleleri',
        'activities': base + ['restorasyon işleri', 'yüksekte çalışma', 'El aletleri kullanımı', 'Alçı - Boya işleri', 'İnşaat işleri genel çalışma']
    },

    # ---------------- 2. METAL, MAKİNE VE AĞIR SANAYİ GRUBU ----------------
    {
        'name': 'Talaşlı İmalat, CNC, Torna & Freze Atölyeleri',
        'desc': 'NACE 25.62: Üniversal torna, dik/yatay freze, borverk, CNC işleme merkezleri, taşlama ve matkap tezgahları',
        'activities': base + ['Tezgah Kullanımı', 'El aletleri kullanımı', 'Üretim / Ambar / Depo', 'Fiziksel Risk Etmenleri']
    },
    {
        'name': 'Kaynak, Metal Kesme & Sac Şekillendirme',
        'desc': 'NACE 25.50, 25.62: Gazaltı/ark kaynağı, plazma kesim, abkant pres, giyotin makas, basınçlı gaz tüpleri',
        'activities': base + ['kaynak işleri', 'kaynak / kesme işleri', 'lehim işleri', 'Basınçlı kaplar ( tüpler )', 'El aletleri kullanımı', 'Üretim / Ambar / Depo']
    },
    {
        'name': 'Dökümhane & Metal Ergitme Tesisleri',
        'desc': 'NACE 24.51, 24.52, 24.53, 24.54: Silika kum kalıba döküm, kalıplama, ergitme ocakları, potalar ve döküm ortam ölçümleri',
        'activities': base + ['Döküm İşleri', 'Döküm işleri', 'Fiziksel Risk Etmenleri', 'Tezgah Kullanımı', 'Üretim / Ambar / Depo']
    },
    {
        'name': 'Metal Kaplama, Galvaniz & Polisaj İşleri',
        'desc': 'NACE 25.61: Elektrolitik kaplama banyoları, polisaj tezgahları, yüzey taşlama, asit/kimyasal buharları',
        'activities': base + ['Kaplama, polisaj', 'kimyasallarla çalışma', 'Tezgah Kullanımı', 'Fiziksel Risk Etmenleri']
    },
    {
        'name': 'Tahribatsız Muayene (NDT) & Kalite Kontrol Laboratuvarı',
        'desc': 'NACE 71.20: Radyografik kontrol (RT), ultrasonik muayene (UT), manyetik parçacık (MT), sıvı penetrant (PT)',
        'activities': base + ['Tahribatsız Muayene', 'Laboratuvar', 'kimyasallarla çalışma', 'El aletleri kullanımı']
    },
    {
        'name': 'Endüstriyel Boyama, Toz & Yaş Boya Tesisleri',
        'desc': 'NACE 25.61.01: Elektrostatik toz boya fırınları, yaş boya kabinleri, tiner/solventler, patlayıcı ortam (ATEX)',
        'activities': base + ['Toz Boyama', 'Yaş  Boyama', 'Yaş / Toz Boyama', 'kimyasallarla çalışma', 'Üretim / Ambar / Depo']
    },

    # ---------------- 3. GIDA VE YEME-İÇME GRUBU ----------------
    {
        'name': 'Restoran, Lokanta, Tabldot & Yemekhane Hizmetleri',
        'desc': 'NACE 56.10, 56.29: Endüstriyel mutfak ocakları, davlumbaz yangını, fritöz, bulaşık kimyasalları, kesici aletler',
        'activities': base + ['otel, restaurant, cafe, mutfak, fırın işleri', 'İşyeri, otel, restaurant, cafe, mutfak, fırın işleri', 'El aletleri kullanımı', 'kimyasallarla çalışma']
    },
    {
        'name': 'Kafe, Pastane, Bar & İçecek Sunum İşletmeleri',
        'desc': 'NACE 56.10.04, 56.30: Sıcak kahve makineleri, soğuk içecek dispenseri, çay ocağı, cam kırıkları, garson ergonomisi',
        'activities': base + ['otel, restaurant, cafe, mutfak, fırın işleri', 'İşyeri, otel, restaurant, cafe, mutfak, fırın işleri', 'Ergonomik Risk Etmenleri', 'El aletleri kullanımı']
    },
    {
        'name': 'Fırıncılık, Ekmek & Unlu Mamuller İmalatı',
        'desc': 'NACE 10.71: Spiral hamur karma, döner arabalı taş fırınlar, un tozu solunumu, termal konfor ve yanık riskleri',
        'activities': base + ['otel, restaurant, cafe, mutfak, fırın işleri', 'Tezgah Kullanımı', 'Fiziksel Risk Etmenleri', 'El aletleri kullanımı', 'Üretim / Ambar / Depo']
    },
    {
        'name': 'Endüstriyel Gıda Üretim & Vakumlu Paketleme Fabrikaları',
        'desc': 'NACE 10.1, 10.2, 10.3, 10.8: Gıda toplama konveyörleri, multivak vakum paketleme, soğuk hava odaları, şoklama',
        'activities': base + ['Tezgah Kullanımı', 'Üretim / Ambar / Depo', 'kimyasallarla çalışma', 'İş Ekipmanları Kullanımı']
    },

    # ---------------- 4. TEKSTİL, KONFEKSİYON VE DERİ GRUBU ----------------
    {
        'name': 'Konfeksiyon, Dikiş & Hazır Giyim Atölyeleri',
        'desc': 'NACE 14.13, 14.14, 14.19: Dikiş ve overlok makineleri, biye kesim hattı, buharlı ütü presleri, kumaş açma',
        'activities': base + ['Tekstil İşleri', 'Tezgah Kullanımı', 'El aletleri kullanımı', 'Üretim / Ambar / Depo', 'Ergonomik Risk Etmenleri']
    },
    {
        'name': 'Kuru Temizleme, Çamaşırhane & Ütüleme Tesisleri',
        'desc': 'NACE 96.01: Leke çıkarma masaları, perkloretilen solventler, sanayi tipi kurutma ve santrifüj makineleri',
        'activities': base + ['Kuru Temizleme', 'kimyasallarla çalışma', 'Ergonomik Risk Etmenleri', 'Bina ve eklenti kullanım']
    },

    # ---------------- 5. AĞAÇ, MOBİLYA VE MARANGOZLUK GRUBU ----------------
    {
        'name': 'Mobilya İmalatı, Ahşap Doğrama & Montaj Atölyeleri',
        'desc': 'NACE 31.01, 31.02, 31.09, 16.23: Yatar daire testere, freze, planya, kenar bantlama, mobilya vernik/boya',
        'activities': base + ['Mobilya işleri', 'Ahşap yapılar', 'Tezgah Kullanımı', 'Yaş / Toz Boyama', 'Toz Boyama', 'El aletleri kullanımı', 'Üretim / Ambar / Depo']
    },
    {
        'name': 'Kereste Fabrikası, Hızarhane & Bıçkı Tesisleri',
        'desc': 'NACE 16.10: Tomruk biçme arabaları, şerit testereler, çoklu dilme, talaş silosunda yangın/patlama, toz',
        'activities': base + ['Kereste fabrikası', 'Tezgah Kullanımı', 'Fiziksel Risk Etmenleri', 'El aletleri kullanımı', 'Üretim / Ambar / Depo']
    },

    # ---------------- 6. OTOMOTİV VE ARAÇ BAKIM GRUBU ----------------
    {
        'name': 'Oto Mekanik Bakım & Tamir Servisi (Oto Sanayi)',
        'desc': 'NACE 45.20.01: 2 ve 4 sütunlu hidrolik araç liftleri, motor askı sehpası, şanzıman krikosu, atık yağlar',
        'activities': base + ['Lastik tamir bakım, değiştirme', 'kaynak işleri', 'kimyasallarla çalışma', 'El aletleri kullanımı', 'Tezgah Kullanımı', 'Kapalı Otopark Kullanımı']
    },
    {
        'name': 'Oto Kaporta, Şasi Düzeltme & Oto Boyama Servisleri',
        'desc': 'NACE 45.20.02: Şasi çektirme tezgahı, gazaltı punta kaynağı, boya fırını, tiner/vernik, zımpara tozu',
        'activities': base + ['Oto Boyama', 'kaynak işleri', 'kimyasallarla çalışma', 'El aletleri kullanımı', 'Tezgah Kullanımı']
    },
    {
        'name': 'Oto Lastik Tamir, Değişim, Balans & Rot Ayarı',
        'desc': 'NACE 45.20.03: Lastik sökme-takma makineleri, tekerlek balans, basınçlı hava tankı/kompresör, bijon tabancası',
        'activities': base + ['Lastik tamir bakım, değiştirme', 'İş Ekipmanları Kullanımı', 'El aletleri kullanımı']
    },
    {
        'name': 'Oto Yıkama, Kuaför & Detaylı Araç Temizliği',
        'desc': 'NACE 45.20.04: Yüksek basınçlı yıkama pompaları, sıcak buharlı temizlik, deterjan/kimyasallar, ıslak zemin',
        'activities': base + ['Oto yıkama', 'Oto Yıkama', 'Araç yıkama', 'kimyasallarla çalışma', 'Kapalı Otopark Kullanımı']
    },

    # ---------------- 7. LOJİSTİK, DEPOLAMA VE TAŞIMACILIK GRUBU ----------------
    {
        'name': 'Lojistik Depo, Antrepo, Ambar & Raf Sistemleri',
        'desc': 'NACE 52.10: Yüksek ağır yük rafları, forklift, akülü transpalet, hidrolik yükleme rampaları, elle taşıma',
        'activities': base + ['Üretim / Ambar / Depo', 'Elle Kaldırma Taşıma İşleri', 'İş Makinaları Kullanımı', 'Kapalı alanda çalışma', 'İşletme ulaşım yolları']
    },
    {
        'name': 'Karayolu Nakliye, Taşımacılık & Kargo Dağıtım',
        'desc': 'NACE 49.41, 53.20: Kamyon/TIR şehirlerarası nakliye, kargo panelvan dağıtımı, şoför yorgunluğu, koli taşıma',
        'activities': base + ['Araç Kullanımı', 'servis taşımacığı', 'Ulaşım', 'Elle Kaldırma Taşıma İşleri']
    },
    {
        'name': 'Personel, Okul & Öğrenci Servis Taşımacılığı',
        'desc': 'NACE 49.39.03: Servis minibüsü/otobüsü şoförlüğü, trafik güvenliği, acil durum kiti, yolcu indirme-bindirme',
        'activities': base + ['servis taşımacığı', 'Araç Kullanımı', 'Ulaşım']
    },
    {
        'name': 'Konteyner Sahası, Liman & Ağır Yük Elleçleme',
        'desc': 'NACE 52.22, 52.24: Stacker konteyner taşıyıcı, mobil vinçler, rıhtım/açık saha, konteyner içi temizlik',
        'activities': base + ['Konteyner işleri', 'İş Makinaları Kullanımı', 'Kapalı alanda çalışma', 'yüksekte çalışma']
    },

    # ---------------- 8. ENERJİ VE ELEKTRİK TESİSLERİ GRUBU ----------------
    {
        'name': 'Güneş Enerjisi Santralleri (GES) Kurulum & Montaj',
        'desc': 'NACE 43.21.04, 35.11: Çatı ve arazi GES panel montajı, inverterler, DC yüksek gerilim, yüksekte çalışma',
        'activities': base + ['ges kurulumu / ges montaj', 'Ges kurulumu / ges montaj', 'yüksekte çalışma', 'Elektrik Taahhüt İşleri', 'El aletleri kullanımı']
    },
    {
        'name': 'Rüzgar Enerjisi Santralleri (RES) & Türbin Bakımı',
        'desc': 'NACE 35.11.05: Rüzgar türbin kulesi dikey merdiven tırmanışı, nacelle/kanat bakımı, yüksekte çalışma',
        'activities': base + ['Türbin Çalışması', 'yüksekte çalışma', 'Elektrik Taahhüt İşleri', 'El aletleri kullanımı']
    },
    {
        'name': 'Elektrik Taahhüt, Bina Tesisatı & Pano Montajı',
        'desc': 'NACE 43.21.01: Bina elektrik tesisatı, kablo tavası çekimi, dağıtım panoları, jeneratör, topraklama',
        'activities': base + ['Elektrik Taahhüt İşleri', 'İş Ekipmanları Kullanımı', 'El aletleri kullanımı', 'yüksekte çalışma']
    },
    {
        'name': 'Trafo, Yüksek Gerilim Şalt Sahası & Dağıtım Şebekesi',
        'desc': 'NACE 35.12, 35.13: Monoblok beton trafo köşkleri, şalt sahası manevraları, kesiciler, YG izolatörleri',
        'activities': base + ['Elektrik enerjisi üretim tesislerinde çalışma', 'Elektrik üretim', 'Elektrik Üretim', 'Şalt Sahası Çalışmaları', 'Elektrik Taahhüt İşleri']
    },

    # ---------------- 9. SAĞLIK, ECZANE VE LABORATUVAR GRUBU ----------------
    {
        'name': 'Hastaneler, Tıp Merkezleri & Muayenehaneler',
        'desc': 'NACE 86.10, 86.21, 86.22: Poliklinik, acil servis, cerrahi müdahale, delici-kesici alet yaralanması, tıbbi atık',
        'activities': base + ['Muayenehanelerde, Acil Servislerde Çalışma', 'Kontrol / Teşhis / Tedavi / Ulaşım Süreci / Ofis Çalışmaları', 'Sağlık Gözetimi', 'kimyasallarla çalışma']
    },
    {
        'name': 'Eczaneler & Tıbbi İlaç Depoları',
        'desc': 'NACE 47.73, 46.46: Eczane satış alanı, nöbet güvenliği, reçeteli ilaç hazırlama, evrak teslimatı, raf düzeni',
        'activities': base + ['Eczane', 'Ofis çalışmaları', 'kimyasallarla çalışma', 'Ergonomik Risk Etmenleri']
    },
    {
        'name': 'Veteriner Klinikleri, Hayvan Hastaneleri & Pet Shop',
        'desc': 'NACE 75.00, 47.76: Hayvan muayene/operasyon masası, ısırma/tırmalama, zoonoz enfeksiyonlar, anestezi gazları',
        'activities': base + ['Muayenehanelerde, Acil - Yoğun Bakım Servislerde Çalışma, Veteriner hekimliği klinikleri, hayvan hastaneleri ve pet shop işletmeleri', 'Veteriner hekimliği klinikleri, hayvan hastaneleri ve pet shop işletmeleri', 'Laboratuvar', 'kimyasallarla çalışma']
    },
    {
        'name': 'Tıbbi Biyokimya & Tanı Laboratuvarları',
        'desc': 'NACE 86.90.01: Biyolojik numune alma, santrifüj cihazı, pipetleme ergonomisi, otoklav, tehlikeli reaktifler',
        'activities': base + ['Laboratuvar', 'kimyasallarla çalışma', 'Kontrol / Teşhis / Tedavi / Ulaşım Süreci / Ofis Çalışmaları']
    },

    # ---------------- 10. HİZMET, TURİZM VE SOSYAL TESİSLER GRUBU ----------------
    {
        'name': 'Otel, Tatil Köyü & Konaklama Tesisleri',
        'desc': 'NACE 55.10, 55.20: Ön büro resepsiyon, kat hizmetleri (housekeeping), çamaşırhane, asansörler, oda servisi',
        'activities': base + ['otel & spa işletme', 'otel, restaurant, cafe, mutfak, fırın işleri', 'Kuru Temizleme', 'Bina ve eklenti kullanım', 'Asansör montaj']
    },
    {
        'name': 'Spor Salonu, Fitness & Yüzme Havuzu Tesisleri',
        'desc': 'NACE 93.11, 93.13: Yüzme havuzu klorlama ve kimyasal dozaj dairesi, fitness ağırlık makineleri, ıslak zemin',
        'activities': base + ['Spor salonu ve / veya yüzme havuzu', 'kimyasallarla çalışma', 'Bina ve eklenti kullanım']
    },
    {
        'name': 'Kuaför, Berber & Güzellik Salonları',
        'desc': 'NACE 96.02: Saç kesimi, fön, saç boyası ve açıcı kimyasallar, manikür-pedikür kesicileri, solunum ve ergonomi',
        'activities': base + ['Kuaför İşleri', 'kimyasallarla çalışma', 'Ergonomik Risk Etmenleri', 'El aletleri kullanımı', 'Temizlik']
    },
    {
        'name': 'Özel Güvenlik Hizmetleri (Bina, AVM & Tesis Koruma)',
        'desc': 'NACE 80.10: Güvenlik kulübesi, gece nöbeti, devriye faaliyeti, psikososyal riskler, saldırı ve hırsızlık tehlikesi',
        'activities': base + ['Özel güvenlik çalışmaları', 'sosyal ve psikolojik risk etmenleri', 'Bina ve eklenti kullanım']
    },
    {
        'name': 'Site, Apartman & Tesis Yönetimi',
        'desc': 'NACE 68.32, 81.10: Merkezi ısıtma/kazan dairesi, hidrofor, sığınak, ortak alan temizliği, bahçe, otopark, asansör',
        'activities': base + ['Bina ve eklenti kullanım', 'Kapalı Otopark Kullanımı', 'Asansör montaj', 'Bahçe - peyzaj işleri', 'Çalışanlara ilişkin uygulamalar', 'Temizlik']
    },

    # ---------------- 11. BİLİŞİM, DANIŞMANLIK VE OFİS GRUBU ----------------
    {
        'name': 'Yazılım, Bilişim & Veri Merkezi (Data Center)',
        'desc': 'NACE 62.01, 62.02, 63.11: Server odası FM200/gazlı yangın söndürme, kesintisiz güç kaynağı (UPS), ekranlı araçlar',
        'activities': base + ['server odası', 'Server odası', 'Ofis çalışmaları', 'Ekranlı çalışma', 'Ergonomik Risk Etmenleri']
    },
    {
        'name': 'Mühendislik, Mimarlık & Projelendirme Ofisleri',
        'desc': 'NACE 71.11, 71.12: CAD/teknik çizim masaları, saha keşif ziyaretleri, zihinsel yorgunluk, ekranlı çalışma',
        'activities': base + ['Projelendirme', 'Ofis çalışmaları', 'Ekranlı çalışma', 'Ergonomik Risk Etmenleri']
    },
    {
        'name': 'Mali Müşavirlik, Hukuk & Genel İdari Büro Hizmetleri',
        'desc': 'NACE 69.10, 69.20, 70.22, 78.10: Ofis ergonomisi, insan kaynakları, evrak arşivi, kağıt kesikleri, ekranlı araçlar',
        'activities': base + ['Ofis çalışmaları', 'insan kaynakları', 'Ekranlı çalışma', 'Ergonomik Risk Etmenleri', 'sosyal ve psikolojik risk etmenleri']
    },

    # ---------------- 12. TİCARET, MAĞAZACILIK VE MARKET GRUBU ----------------
    {
        'name': 'Akaryakıt İstasyonu & LPG Otogaz Satış Tesisleri',
        'desc': 'NACE 47.30: Akaryakıt pompaları, tanker dolum/boşaltım, yeraltı tankları, statik elektrik, acil stop, market',
        'activities': base + ['Akaryakıt istasyonu', 'Oto yıkama', 'Kapalı Otopark Kullanımı', 'kimyasallarla çalışma', 'Basınçlı kaplar ( tüpler )']
    },
    {
        'name': 'Süpermarket, Hipermarket & Gıda Perakendeciliği',
        'desc': 'NACE 47.11: Reyon raf istifleme, et/şarküteri dilimleme makinesi, transpalet kullanımı, kasa ergonomisi',
        'activities': base + ['Üretim / Ambar / Depo', 'Elle Kaldırma Taşıma İşleri', 'El merdiven kullanımı', 'Ofis çalışmaları']
    },
    {
        'name': 'Toptan & Perakende Mağazacılık (Giyim, Züccaciye, Yapı)',
        'desc': 'NACE 46, 47 (Gıda dışı): Ürün teşhir rafları, seyyar merdivenler, koli açma maket bıçakları, müşteri yoğunluğu',
        'activities': base + ['Üretim / Ambar / Depo', 'Elle Kaldırma Taşıma İşleri', 'El merdiven kullanımı', 'Araç Kullanımı', 'Bina ve eklenti kullanım']
    },

    # ---------------- 13. KİMYA, PLASTİK VE POLİMER GRUBU ----------------
    {
        'name': 'Plastik Enjeksiyon, Ekstrüzyon & Şişirme Atölyeleri',
        'desc': 'NACE 22.21, 22.22, 22.29: Plastik enjeksiyon presleri, kalıp bağlama, granül kırma makineleri, sıcak eriyik',
        'activities': base + ['Plastik Enjeksiyon işleri', 'montaj - pvc/polietilen alın kaynağı', 'kimyasallarla çalışma', 'Tezgah Kullanımı', 'Üretim / Ambar / Depo']
    },
    {
        'name': 'Kauçuk & Lastik Parça İmalatı',
        'desc': 'NACE 22.11, 22.19: Kauçuk hamuru karıştırma, banbury mikser, vulkanizasyon presleri, sıcak kalıplar, koku/gaz',
        'activities': base + ['Kauçuk üretimi', 'kimyasallarla çalışma', 'Tezgah Kullanımı', 'Üretim / Ambar / Depo']
    },
    {
        'name': 'Kimyasal İmalat, Mum & Parafin Ürünleri Üretimi',
        'desc': 'NACE 20.14, 20.59, 32.99: Mum/parafin eritme, reaktörler, kimyasal depolama, yanıcı-parlayıcı sıvılar, havalandırma',
        'activities': base + ['mum imalatı', 'kimyasallarla çalışma', 'Üretim / Ambar / Depo', 'Basınçlı kaplar ( tüpler )']
    },

    # ---------------- 14. TARIM, HAYVANCILIK VE PEYZAJ GRUBU ----------------
    {
        'name': 'Tavuk Çiftliği & Kanatlı Hayvan Yetiştiriciliği',
        'desc': 'NACE 01.47: Otomatik yemlik/suluk helezonları, kümes havalandırma fanları, tavuk gübresi/amonyak gazı, biyogüvenlik',
        'activities': base + ['Tavuk çiftliği ( kesim hariç )', 'kimyasallarla çalışma', 'El aletleri kullanımı']
    },
    {
        'name': 'Bahçe Düzenleme, Peyzaj & Fidanlık Hizmetleri',
        'desc': 'NACE 81.30: Motorlu tırpan, çim biçme makinesi, motorlu ağaç testeresi, yüksek dal budama, zirai gübre/ilaçlama',
        'activities': base + ['Bahçe - peyzaj işleri', 'El aletleri kullanımı', 'kimyasallarla çalışma']
    }
]

# Reset and seed detailed packages
c.execute('DELETE FROM sector_package_items')
c.execute('DELETE FROM sector_packages')

for p in detailed_packages:
    c.execute('INSERT INTO sector_packages (name, description, created_by_user_id) VALUES (?, ?, ?)',
              (p['name'], p['desc'], 2))
    pkg_id = c.lastrowid
    
    placeholders = ','.join(['?'] * len(p['activities']))
    c.execute(f'SELECT id FROM risk_library WHERE activity IN ({placeholders})', p['activities'])
    ids = [r[0] for r in c.fetchall()]
    
    for lid in ids:
        c.execute('INSERT OR IGNORE INTO sector_package_items (package_id, library_risk_id) VALUES (?, ?)',
                  (pkg_id, lid))
    
    print(f"Created package #{pkg_id}: '{p['name']}' ({len(ids)} items)")

conn.commit()

# STRICT ASSERTION: Verify risk_library count is EXACTLY untouched
c.execute('SELECT count(*) FROM risk_library')
final_count = c.fetchone()[0]
assert initial_count == final_count, f"ERROR: risk_library count changed! {initial_count} != {final_count}"
print(f"\nSTRICT SAFETY CHECK PASSED: risk_library count is EXACTLY {final_count} (zero items added/removed).")
print(f"Total Sector Packages in DB: {len(detailed_packages)}")
