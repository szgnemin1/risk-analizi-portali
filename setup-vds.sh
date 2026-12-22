#!/bin/bash
# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
# ========================================================
# İSG Otomasyon Sistemi - VDS Otomatik Kurulum Betiği
# Desteklenen Sistemler: Ubuntu 20.04 / 22.04 / 24.04, Debian 11/12
# ========================================================

echo ">>> VDS Paketleri Güncelleniyor..."
sudo apt update && sudo apt upgrade -y

echo ">>> Node.js v20 ve Temel Araçlar Kuruluyor..."
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs build-essential nginx python3 python3-pip python3-venv chromium fonts-dejavu fonts-liberation

echo ">>> PM2 Süreç Yöneticisi Kuruluyor..."
sudo npm install -g pm2

echo ">>> Proje Bağımlılıkları Yükleniyor..."
cd "$(dirname "$0")"
npm install --production

echo ">>> PM2 ile 7/24 Arka Plan Servisi Başlatılıyor..."
pm2 start ecosystem.config.js
pm2 save
pm2 startup

echo ">>> Nginx Yapılandırması Hazırlanıyor..."
cat << 'EOF' | sudo tee /etc/nginx/sites-available/isg
server {
    listen 80;
    server_name _;

    location / {
        proxy_pass http://localhost:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
EOF

sudo ln -sf /etc/nginx/sites-available/isg /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl restart nginx

echo "========================================================"
echo " TEBRİKLER! İSG SİSTEMİ VDS ÜZERİNDE BAŞARIYLA KURULDU!"
echo " Tarayıcınızdan VDS IP adresinizi girerek bağlanabilirsiniz:"
echo " http://$(curl -s ifconfig.me)"
echo "========================================================"
