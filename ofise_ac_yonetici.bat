@echo off
:: Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
chcp 65001 > nul
title Risk Analizi Portali - Ofis Agina Ac (Yonetici)

net session >nul 2>&1
if %errorlevel% neq 0 (
    echo ========================================================
    echo  HATA: Yonetici izni gerekiyor!
    echo  Lutfen bu dosyaya SAG TIKLAYIP
    echo  "Yonetici olarak calistir" secenegini secin.
    echo ========================================================
    echo.
    pause
    exit /b 1
)

echo ========================================================
echo  Windows Guvenlik Duvari'nda TCP 8000 portu aciliyor...
echo ========================================================
netsh advfirewall firewall delete rule name="Risk Analizi Portali Port 8000" >nul 2>&1
netsh advfirewall firewall add rule name="Risk Analizi Portali Port 8000" dir=in action=allow protocol=TCP localport=8000 profile=any

if %errorlevel% neq 0 (
    echo.
    echo HATA: Guvenlik duvari kurali eklenemedi.
    pause
    exit /b 1
)

echo.
echo [BASARILI] Port 8000 ofis agina acildi!
echo.
echo Ofisteki bilgisayarlar asagidaki adreslerden girebilir:
echo  - Bilgisayar Adi (IP degisse bile sabit): http://%COMPUTERNAME%:8000
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /C:"IPv4"') do (
    for /f "tokens=1" %%b in ("%%a") do (
        echo  - IP Adresi: http://%%b:8000
    )
)
echo.
pause
