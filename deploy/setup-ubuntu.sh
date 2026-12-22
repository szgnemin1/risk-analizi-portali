#!/usr/bin/env bash
# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
set -euo pipefail

APP_DIR="${1:-/opt/risk-analizi-portali}"
DOMAIN="risk.cankayaosgb.tr"

echo "=== Risk Analizi Portalı Sunucu Kurulumu (${DOMAIN}) ==="

sudo apt-get update
sudo apt-get install -y curl git nginx python3 python3-pip python3-venv chromium fonts-dejavu fonts-liberation certbot python3-certbot-nginx

# Node.js 20 LTS
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs
fi

# PM2
if ! command -v pm2 >/dev/null 2>&1; then
    sudo npm install -g pm2
fi

# Python bağımlılıkları (Excel / PDF birleştirme)
python3 -m pip install --break-system-packages --upgrade openpyxl pypdf || python3 -m pip install --upgrade openpyxl pypdf

cd "$APP_DIR"
npm install --omit=dev

if [ ! -f .env ]; then
    cp .env.example .env
fi

# PM2 ile başlat
pm2 delete risk-analizi-portali >/dev/null 2>&1 || true
CHROME_PATH=$(command -v chromium || command -v chromium-browser || command -v google-chrome)
echo "CHROME_PATH=${CHROME_PATH}"
pm2 start server.js --name risk-analizi-portali --update-env
pm2 save
pm2 startup || true

# Nginx ayarı
sudo cp deploy/nginx-risk.cankayaosgb.tr.conf /etc/nginx/sites-available/${DOMAIN}
sudo ln -sf /etc/nginx/sites-available/${DOMAIN} /etc/nginx/sites-enabled/${DOMAIN}
sudo nginx -t
sudo systemctl reload nginx

echo ""
echo "=== Kurulum tamamlandı! ==="
echo "HTTPS (SSL) aktif etmek için DNS A kaydı sunucuya yönlendikten sonra şunu çalıştırın:"
echo "  sudo certbot --nginx -d ${DOMAIN}"
echo ""
echo "İlk girişten sonra Admin Panel -> Veri Yükleme bölümünden yerel .db yedeğinizi yükleyebilirsiniz."
