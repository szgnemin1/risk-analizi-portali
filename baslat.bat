@echo off
:: Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
chcp 65001 > nul
title Risk Analizi Portali (risk.cankayaosgb.tr)
echo ========================================================
echo   Risk Analizi Portali Sunucusu Baslatiliyor...
echo   Yerel Adres: http://localhost:8000
echo ========================================================
echo.
cd /d "%~dp0"
start "" http://localhost:8000
node server.js
pause
