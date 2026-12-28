/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const ROOT_DIR = path.join(__dirname, '..');

function registerAdepAndAssignmentRoutes(app, db, runtime, deps) {
    const { PORT, safeAsciiFilename, calculateLegalQuotas } = runtime;
    const { replaceDocumentPlaceholders } = deps;

// EXPORT CLEAN OFFICIAL ADEP AS VECTOR PDF (23 PAGES DİKEY A4)
app.get('/api/companies/:id/reports/adep-download-pdf', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı.');
        
        const timestamp = Date.now();
        const tempPdf = path.join(os.tmpdir(), `adep_${companyId}_${timestamp}.pdf`);
        const edgePath = runtime.resolveBrowserPath();
        const reportUrl = `http://127.0.0.1:${PORT}/api/companies/${companyId}/reports/adep`;
        
        const args = [
            '--headless',
            '--no-pdf-header-footer',
            '--run-all-compositor-stages-before-draw',
            `--print-to-pdf=${tempPdf}`,
            reportUrl
        ];
        
        execFile(edgePath, (process.platform === 'win32' ? args : ['--no-sandbox', '--disable-dev-shm-usage', ...args]), { timeout: 120000 }, (error, stdout, stderr) => {
            if (error || !fs.existsSync(tempPdf)) {
                console.error('ADEP PDF export error:', error || stderr);
                return res.status(500).send('ADEP PDF oluşturulurken hata meydana geldi: ' + (error ? error.message : stderr));
            }
            
            const cleanCompName = safeAsciiFilename(company ? company.name : 'Sirket');
            const outputFilename = `ADEP_${cleanCompName}.pdf`;
            
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);
            
            const fileStream = fs.createReadStream(tempPdf);
            fileStream.pipe(res);
            fileStream.on('close', () => {
                setTimeout(() => {
                    try { fs.unlinkSync(tempPdf); } catch (e) {}
                }, 5000);
            });
        });
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});


// 3. ADEP REPORT: 23 PAGES EXACT A4 DİKEY FORMAT (7 PAGES 3.0 + 16 PAGES 3.1)
app.get('/api/companies/:id/reports/adep', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı');

        const targetModule = req.query.module;
        let modulesToRender = [];
        
        if (targetModule) {
            modulesToRender = db.prepare("SELECT * FROM adep_modules WHERE code=?").all(targetModule);
        } else {
            // Get selected modules for company (Ensure 3.0 Prosedür is always included at start)
            const selections = db.prepare("SELECT module_code FROM company_adep_selections WHERE company_id=? AND is_selected=1").all(companyId).map(s => s.module_code);
            if (selections.length > 0) {
                let selectedCodes = [...selections];
                if (!selectedCodes.includes('3.0')) {
                    selectedCodes.unshift('3.0');
                }
                const placeholders = selectedCodes.map(() => '?').join(',');
                modulesToRender = db.prepare(`SELECT * FROM adep_modules WHERE code IN (${placeholders}) ORDER BY order_num ASC`).all(...selectedCodes);
            } else {
                modulesToRender = db.prepare("SELECT * FROM adep_modules ORDER BY order_num ASC").all();
            }
        }

        let moduleHtmlList = [];
        modulesToRender.forEach(m => {
            moduleHtmlList.push(replaceDocumentPlaceholders(m.content_html, company, db));
        });

        const totalPages = moduleHtmlList.join('').split('class="adep-page-portrait"').length - 1;

        const html = `
<!DOCTYPE html>
<html lang="tr">
<head>
    <meta charset="UTF-8">
    <title>Acil Durum Eylem Planı (Toplam ${totalPages} Sayfa Dikey A4) - ${company.name}</title>
    <style>
        @page {
            size: A4 portrait;
            margin: 0 !important;
        }
        * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        body {
            font-family: Arial, "Helvetica Neue", Helvetica, sans-serif;
            margin: 0;
            padding: 0;
            background: #525659;
            color: #000;
        }
        .page-wrapper {
            max-width: 210mm;
            margin: 20px auto;
        }
        .adep-page-portrait {
            width: 210mm;
            height: 297mm;
            max-height: 297mm;
            min-height: 297mm;
            background: #ffffff;
            margin: 0 auto 20px auto;
            padding: 6mm 7mm;
            box-shadow: 0 4px 14px rgba(0,0,0,0.3);
            border: 1px solid #cbd5e1;
            page-break-after: always;
            page-break-inside: avoid;
            overflow: hidden;
            position: relative;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
        }
        .no-print-bar {
            position: sticky;
            top: 0;
            z-index: 1000;
            padding: 10px 18px;
            background: #0f172a;
            color: white;
            display: flex;
            justify-content: space-between;
            align-items: center;
            box-shadow: 0 4px 12px rgba(0,0,0,0.25);
        }
        .btn-print {
            padding: 6px 14px;
            background: #2563eb;
            color: white;
            border: none;
            border-radius: 4px;
            font-weight: bold;
            cursor: pointer;
            text-decoration: none;
            font-size: 13px;
            margin-left: 8px;
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        .btn-print:hover { background: #1d4ed8; }
        .btn-download {
            background: #16a34a;
        }
        .btn-download:hover { background: #15803d; }
        @media print {
            @page {
                size: A4 portrait;
                margin: 7mm 8mm !important;
            }
            html, body {
                width: auto !important;
                height: auto !important;
                margin: 0 !important;
                padding: 0 !important;
                background: #ffffff !important;
            }
            .no-print-bar { display: none !important; }
            .page-wrapper {
                margin: 0 !important;
                padding: 0 !important;
                width: 210mm !important;
                max-width: 210mm !important;
            }
            * {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                box-shadow: none !important;
                text-shadow: none !important;
                filter: none !important;
            }
            .adep-page-portrait {
                margin: 0 auto !important;
                padding: 9mm 10mm !important;
                border: none !important;
                box-shadow: none !important;
                width: 210mm !important;
                height: 296mm !important;
                max-height: 296mm !important;
                min-height: 296mm !important;
                box-sizing: border-box !important;
                page-break-before: auto !important;
                page-break-after: always !important;
                break-after: page !important;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
                overflow: hidden !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
            }
            .adep-page-portrait:last-child {
                page-break-after: avoid !important;
                break-after: avoid !important;
            }
        }
    </style>
</head>
<body>
    <div class="no-print-bar">
        <div>
            <span style="font-weight: bold; font-size: 15px;">ACİL DURUM EYLEM PLANI RAPORU</span>
            <span style="margin-left: 12px; font-size: 13px; color: #94a3b8;">${company.name} | Toplam ${totalPages} Sayfa Dikey A4 (Kusursuz Çizim)</span>
        </div>
        <div>
            <a href="/api/companies/${companyId}/reports/adep-download-pdf" class="btn-print btn-download">
                <svg width="15" height="15" fill="currentColor" viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                PDF İndir (Vektörel)
            </a>
            <button onclick="window.print()" class="btn-print">
                <svg width="15" height="15" fill="currentColor" viewBox="0 0 24 24"><path d="M19 8H5c-1.66 0-3 1.34-3 3v6h4v4h12v-4h4v-6c0-1.66-1.34-3-3-3zm-3 11H8v-5h8v5zm3-7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-1-9H6v4h12V3z"/></svg>
                Yazdır / PDF Kaydet
            </button>
        </div>
    </div>
    <div class="page-wrapper">
        ${moduleHtmlList.join('\n')}
    </div>
</body>
</html>
        `;
        res.send(html);
    } catch (err) {
        console.error('ADEP Report error:', err);
        res.status(500).send('Hata: ' + err.message);
    }
});

// Export Excel: ADEP (Non-blocking async execFile)
app.get('/api/companies/:id/export/adep-excel', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı');

        const cleanCompName = safeAsciiFilename(company ? company.name : 'Sirket');
        const outputFilename = `ADEP_${cleanCompName}.xlsx`;
        const outputPath = path.join(ROOT_DIR, 'public', outputFilename);
        const pyScript = path.join(ROOT_DIR, 'export_adep_workbook.py');

        // Run python generator asynchronously
        const pyEnv = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
        execFile(runtime.PYTHON_BIN, [pyScript, companyId, outputPath], { timeout: 60000, env: pyEnv }, (error, stdout, stderr) => {
            if (error || !fs.existsSync(outputPath)) {
                console.error('ADEP Excel export error:', error || stderr);
                return res.status(500).send('ADEP Excel dosyası oluşturulamadı: ' + (error ? error.message : stderr));
            }

            res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

            const stream = fs.createReadStream(outputPath);
            stream.pipe(res);
            stream.on('end', () => {
                setTimeout(() => {
                    try { fs.unlinkSync(outputPath); } catch(e){}
                }, 5000);
            });
        });
    } catch (err) {
        res.status(500).send('Excel oluşturulurken hata: ' + err.message);
    }
});

// ============================================================================
// EKİP ATAMA VE EĞİTİM BELGELERİ MOTORU (EXCEL 1.1 - 2.2.6 DİNAMİK ŞABLONLAR)
// ============================================================================
function generateCompanyAssignmentPages(company, filterType = 'all') {
    const cleanPerson = (val) => {
        if (!val) return '';
        const s = String(val).trim();
        if (s === '1' || s === '0' || s === '-') return '';
        return s;
    };

    const companyName = company.name || 'FİRMA ÜNVANI';
    const employerName = company.employer_name || company.sgk_coordinator || 'İşveren / İşveren Vekili';
    const osgbName = (company.osgb_name || '').trim();
    const empTotal = parseInt(company.employee_count_total) || 0;
    const isUnder10 = empTotal > 0 && empTotal <= 10;

    // Uzman & Hekim Sertifika No ile Birlikte
    const SPEC_CERT_MAP = {
        'Fatih ÖZTÜRK': 'İGU-414877',
        'Ahmet MERDİVEN': 'İGU-54728',
        'Nurten HIDIROĞLU': 'İGU-48135',
        'Ceyda ÖZDEMİR': 'İGU-209018',
        'Salih ÖZ': 'İGU-38672',
        'Hüseyin ÇELİK': 'İGU-15195',
        'Nazan Yuvacı': 'İGU-145781'
    };
    const specName = (company.specialist_name || '').trim();
    const mappedSpec = specName ? SPEC_CERT_MAP[specName] : '';
    const specCert = (company.specialist_cert_no || mappedSpec || '').trim();
    const specFull = specName ? (specCert ? `${specName} (${specCert})` : specName) : '';

    // Revizyon Formülü (P43)
    let revNo = company.revision_no || '00';
    if (!company.revision_no) {
        if ((company.revision_02_date || '').trim()) revNo = '02';
        else if ((company.revision_01_date || '').trim()) revNo = '01';
    }
    const revDate = (company.revision_02_date || company.revision_01_date || '-').trim();

    // Tarih Formülleri (ANA BİLGİ GİRİŞİ E44, G44, P44)
    const baseDateStr = company.isg_katip_approval_date || company.contract_date || new Date().toLocaleDateString('tr-TR');
    const ctAnnounceDate = company.ct_announcement_date || baseDateStr;
    const ctAssignDate = company.ct_assignment_date || baseDateStr;
    const emgAssignDate = company.emergency_teams_assignment_date || ctAssignDate;

    // Çalışan Temsilcisi Zorunlu Sayı Formülü (ANA BİLGİ GİRİŞİ D38)
    let repCount = 1;
    if (empTotal >= 2001) repCount = 6;
    else if (empTotal >= 1001) repCount = 5;
    else if (empTotal >= 501) repCount = 4;
    else if (empTotal >= 101) repCount = 3;
    else if (empTotal >= 51) repCount = 2;
    else repCount = 1;

    const numWords = { 1: '( Bir )', 2: '( İki )', 3: '( Üç )', 4: '( Dört )', 5: '( Beş )', 6: '( Altı )' };
    const repCountText = `${repCount} ${numWords[repCount] || '( Bir )'}`;

    // Çalışan Temsilcisi Listesi (D40, F40, J40, N40, Q40 + rep6)
    const rawReps = [
        cleanPerson(company.rep1_name),
        cleanPerson(company.rep2_name),
        cleanPerson(company.rep3_name),
        cleanPerson(company.rep4_name),
        cleanPerson(company.rep5_name),
        cleanPerson(company.rep6_name)
    ].filter(Boolean);
    if (rawReps.length === 0 && cleanPerson(company.employee_rep)) {
        rawReps.push(cleanPerson(company.employee_rep));
    }
    const repList = rawReps.length > 0 ? rawReps : ['................................................'];

    // Standart Üst Antet Tablosu (1.2, 2.1.1, 2.2.1 - 2.2.6 Ortak - Excel Şablonu Birebir)
    const renderAntet = (subTitle, docDate, badgeRight = '') => `
      <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #000; font-family: Arial, sans-serif; margin-bottom: 3.5mm;">
        <tr>
          <td style="width: 34%; border: 1px solid #000; padding: 6px 8px; text-align: center; font-weight: bold; font-size: 9pt; vertical-align: middle; line-height: 1.35; text-transform: uppercase;">
            ${companyName}
          </td>
          <td style="width: 38%; border: 1px solid #000; padding: 6px 8px; text-align: center; font-weight: bold; font-size: 9.5pt; vertical-align: middle; line-height: 1.35;">
            <div>İSG SİSTEM TALİMATI</div>
            <div>ACİL DURUM PLANLARI</div>
            <div style="font-size: 10pt; font-weight: 900; margin: 1px 0;">${subTitle}</div>
            <div>EK3 - ATAMALAR</div>
          </td>
          <td style="width: 28%; border: 1px solid #000; padding: 0; vertical-align: middle; font-size: 8pt;">
            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="border-bottom: 1px solid #000; border-right: 1px solid #000; padding: 3px 5px; font-weight: bold; width: 56%;">Düzenleme. Tarihi :</td>
                <td style="border-bottom: 1px solid #000; padding: 3px 5px; font-weight: bold; text-align: center;">${docDate}</td>
              </tr>
              <tr>
                <td style="border-bottom: 1px solid #000; border-right: 1px solid #000; padding: 3px 5px; font-weight: bold;">Rev. No. Tarihi       :</td>
                <td style="border-bottom: 1px solid #000; padding: 3px 5px; text-align: center; font-weight: bold;">${revNo}${revDate && revDate !== '-' ? ' / ' + revDate : ''}</td>
              </tr>
              <tr>
                <td style="border-right: 1px solid #000; padding: 3px 5px; font-weight: bold;">Sayfa                      :</td>
                <td style="padding: 3px 5px; text-align: center; font-weight: bold;">1/1 ${badgeRight ? `<span style="font-size:7pt; font-weight: normal; display: block; color: #334155;">(${badgeRight})</span>` : ''}</td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    `;

    const pages = [];

    // =========================================================================
    // GRUP 1: ÇALIŞAN TEMSİLCİSİ BELGELERİ (1.1, 1.2, 1.3)
    // =========================================================================
    if (filterType === 'all' || filterType === 'ct') {
        // 1.1 ÇALIŞAN TEMSİLCİSİ SEÇİM DUYURUSU (EK-3) (Excel Sheet #13)
        pages.push(`
        <div class="adep-page-portrait">
          <div style="border: 1.5px solid #000; height: 100%; padding: 6mm 8mm; display: flex; flex-direction: column; justify-content: space-between; box-sizing: border-box; font-family: Arial, sans-serif;">
            <div>
              <div style="text-align: center; border-bottom: 1.5px solid #000; padding-bottom: 4mm; margin-bottom: 4mm;">
                <div style="font-size: 11.5pt; font-weight: bold; text-transform: uppercase;">${companyName}</div>
                <div style="font-size: 11pt; font-weight: bold; margin-top: 2.5mm;">EK-3</div>
                <div style="font-size: 12pt; font-weight: bold; margin-top: 1.5mm; line-height: 1.35;">
                  İŞ SAĞLIĞI VE GÜVENLİĞİ İLE İLGİLİ<br>
                  ÇALIŞAN TEMSİLCİSİ<br>
                  ADAY BAŞVURU DUYURUSU
                </div>
              </div>

              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 3.5mm; font-size: 9.5pt;">
                <div><strong>Konu:</strong> Çalışan Temsilcisi Adaylık Başvuru İlanı</div>
                <div style="border: 1px solid #000; padding: 3px 8px; font-weight: bold;">İlan Tarihi : ${ctAnnounceDate}</div>
              </div>

              <div style="font-size: 9.5pt; line-height: 1.58; text-align: justify;">
                <p style="margin: 0 0 3.5mm 0; text-indent: 6mm;">
                  30.06.2012 Tarihli 6331 Sayılı İş Sağlığı ve Güvenliği Kanunu’nun 20. Maddesi uyarınca, iş sağlığı ve güvenliği ile ilgili olarak <strong>${repCountText}</strong> Çalışan Temsilcisi <strong>${ctAssignDate}</strong> tarihinde saat 10:00’da işyerinde tüm çalışanların katılacağı oylama ile seçilecektir.
                </p>

                <div style="border: 1px solid #000; padding: 3.5mm 5mm; margin-bottom: 4mm; background: #fafafa; font-size: 9pt; line-height: 1.45;">
                  <div style="font-weight: bold; margin-bottom: 1.5mm;">Adaylık için aranan şartlar;</div>
                  <div style="padding-left: 2mm;">
                    <div>a) İşyerinin tam süreli daimi çalışanı olması,</div>
                    <div>b) En az üç yıllık iş deneyiminin bulunması,</div>
                    <div>c) En az ortaokul düzeyinde öğrenim görmüş olması,</div>
                  </div>
                  <div style="margin-top: 2mm; font-weight: bold;">Şartları aranmaktadır.</div>
                  <div style="margin-top: 1.5mm; text-align: justify; font-size: 8.5pt; color: #1e293b;">
                    Belirli süreli veya geçici işlerde (a) ve (b) bentleri, işyerinde 3 yıllık iş deneyimi bulunmayan çalışan veya aday bulunmaması halinde (b) bendi, çalışanlar veya adaylar arasında yeterli eğitim düzeyine sahip kişi bulunmaması halinde (c) bendi hükümleri uygulanmaz.
                  </div>
                </div>

                <p style="margin: 0 0 4mm 0; text-indent: 6mm;">
                  Aday olmak isteyen çalışanların; <strong>${ctAnnounceDate}</strong> tarihi mesai bitimine kadar İşverenliğe / İSG Bürosuna başvurmaları rica olunur. Tüm çalışanlarımızın bilgisine sunarız.
                </p>
              </div>
            </div>

            <div style="display: flex; justify-content: flex-end; margin-top: 6mm;">
              <div style="width: 48%; border: 1.5px solid #000; padding: 4mm 5mm; text-align: center; font-size: 9pt; min-height: 38mm; display: flex; flex-direction: column; justify-content: space-between;">
                <div>
                  <div style="font-weight: bold;">Tebliğ Eden</div>
                  <div style="font-size: 8.5pt; font-weight: bold; margin-top: 1mm;">İşveren / İşveren Vekili</div>
                  <div style="font-size: 8.5pt; margin-top: 1.5mm;">${companyName}</div>
                  <div style="font-weight: bold; font-size: 9.5pt; margin-top: 2mm;">${employerName}</div>
                </div>
                <div style="border-top: 1px dashed #000; padding-top: 1.5mm; font-size: 8pt; margin-top: 6mm;">Kaşe / İmza</div>
              </div>
            </div>
          </div>
        </div>
        `);

        // 1.2 ÇALIŞAN TEMSİLCİSİ SEÇİMSİZ ATAMA YAZISI (Her Temsilci İçin 1 Tam Sayfa - Excel Sheet #17 Birebir)
        repList.forEach((repName, idx) => {
            pages.push(`
            <div class="adep-page-portrait">
              <div style="height: 100%; display: flex; flex-direction: column; justify-content: space-between; font-family: Arial, sans-serif;">
                <div>
                  ${renderAntet('( ÇALIŞAN TEMSİLCİSİ )', ctAssignDate, `Temsilci ${idx + 1}/${repList.length}`)}

                  <div style="border: 1.5px solid #000; padding: 5mm 6mm;">
                    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #000; padding-bottom: 2.5mm; margin-bottom: 3.5mm; font-size: 9pt;">
                      <div><strong>Konu :</strong> Çalışan Temsilcisi Atanması Hakkında</div>
                      <div style="border: 1px solid #000; padding: 2px 8px; font-weight: bold;">ATAMA TARİHİ : ${ctAssignDate}</div>
                    </div>

                    <div style="font-size: 9.4pt; line-height: 1.52; text-align: justify;">
                      <p style="margin: 0 0 2.5mm 0;">
                        <strong>${ctAssignDate}</strong> tarihinde yapılması planlanan seçimde aday çıkmadığı için gerekli şartlar sağlanamamıştır.
                      </p>
                      <p style="margin: 0 0 3mm 0;">
                        Bu sebeple firmamızda İş Sağlığı ve Güvenliği Çalışmaları kapsamında 6331 Sayılı Yasaya bağlı olarak 29.08.2013 tarihinde 28750 sayı ile yayınlanan <em>Çalışan Temsilcisi'nin Nitelikleri Ve Seçilme Usul Ve Esaslarına İlişkin Tebliğ</em> uyarınca;
                      </p>
                      <div style="text-align: center; padding: 2.5mm; border: 1.5px solid #000; font-size: 10.5pt; font-weight: bold; margin: 3mm 0; background: #fafafa;">
                        <span style="text-decoration: underline;">${repName}</span> &nbsp;Çalışan Temsilcisi olarak atanmıştır.
                      </div>
                    </div>

                    <table style="width: 100%; border-collapse: collapse; margin-top: 3mm;">
                      <tr>
                        <td style="width: 48%; border: 1px solid #000; padding: 3mm; text-align: center; vertical-align: top; height: 26mm;">
                          <div style="font-weight: bold; font-size: 9pt;">Tebellüğ Eden</div>
                          <div style="font-size: 8.5pt; font-weight: bold; margin-top: 1mm;">Çalışan Temsilcisi</div>
                          <div style="font-size: 9.5pt; font-weight: bold; margin-top: 1.5mm;">${repName}</div>
                        </td>
                        <td style="width: 4%;"></td>
                        <td style="width: 48%; border: 1px solid #000; padding: 3mm; text-align: center; vertical-align: top; height: 26mm;">
                          <div style="font-weight: bold; font-size: 9pt;">Tebliğ Eden</div>
                          <div style="font-size: 8.5pt; font-weight: bold; margin-top: 1mm;">İşveren / İşveren Vekili</div>
                          <div style="font-size: 9.5pt; font-weight: bold; margin-top: 1.5mm;">${employerName}</div>
                        </td>
                      </tr>
                    </table>

                    <div style="border-top: 1px solid #000; padding-top: 3mm; margin-top: 3.5mm; font-size: 8.8pt; line-height: 1.48; text-align: justify;">
                      <div style="font-weight: bold; text-decoration: underline; margin-bottom: 1.5mm;">Çalışan Temsilcisi'nin yetki ve yükümlülüğü;</div>
                      <p style="margin: 0 0 2mm 0;">
                        <strong>(1)</strong> Çalışan temsilcisi; iş sağlığı ve güvenliği ile ilgili çalışmalara katılma, çalışmaları izleme, tehlike kaynağının yok edilmesi veya tehlikeden kaynaklanan riskin azaltılması için tedbir alınmasını isteme, tekliflerde bulunma ve benzeri konularda çalışanları temsil etmeye yetkilidir.
                      </p>
                      <p style="margin: 0 0 2mm 0;">
                        <strong>(2)</strong> Görevini yürütmesi nedeniyle, çalışan temsilcisinin hakları kısıtlanamaz ve görevini yerine getirebilmesi için işveren tarafından gerekli imkânlar sağlanır.
                      </p>
                      <p style="margin: 0;">
                        <strong>(3)</strong> Çalışan temsilcisi görevi gereği işverenin veya işyerinin mesleki sırları ile gördüğü, öğrendiği hususları ve çalışanlara ait özel bilgileri gizli tutmakla yükümlüdür.
                      </p>
                    </div>

                    <table style="width: 100%; border-collapse: collapse; margin-top: 3.5mm;">
                      <tr>
                        <td style="width: 48%; border: 1px solid #000; padding: 3mm; text-align: center; vertical-align: top; height: 28mm;">
                          <div style="font-weight: bold; font-size: 8.5pt;">Çalışan Adı Soyadı / İmza</div>
                          <div style="font-size: 8pt; color: #334155; margin-top: 1mm;">Çalışan Temsilcisi</div>
                          <div style="font-size: 9pt; font-weight: bold; margin-top: 1.5mm;">${repName}</div>
                          <div style="margin-top: 6mm; font-size: 7.5pt; color: #64748b; border-top: 1px dashed #000; padding-top: 1mm;">Tebellüğ İmza</div>
                        </td>
                        <td style="width: 4%;"></td>
                        <td style="width: 48%; border: 1px solid #000; padding: 3mm; text-align: center; vertical-align: top; height: 28mm;">
                          <div style="font-weight: bold; font-size: 8.5pt;">${companyName}</div>
                          <div style="font-size: 8pt; color: #334155; margin-top: 1mm;">İşveren / İşveren Vekili</div>
                          <div style="font-size: 9pt; font-weight: bold; margin-top: 1.5mm;">${employerName}</div>
                          <div style="margin-top: 6mm; font-size: 7.5pt; color: #64748b; border-top: 1px dashed #000; padding-top: 1mm;">Tebliğ Eden Kaşe / İmza</div>
                        </td>
                      </tr>
                    </table>
                  </div>
                </div>
              </div>
            </div>
            `);
        });

        // 1.3 ÇALIŞAN TEMSİLCİSİ EĞİTİMİ KATILIM FORMU (Excel Sheet #22 Birebir)
        const ctParticipantRows = [];
        const totalCtRows = Math.max(5, repList.length);
        for (let i = 0; i < totalCtRows; i++) {
            const rName = repList[i] || '';
            ctParticipantRows.push(`
              <tr style="height: 12mm;">
                <td style="border: 1px solid #000; text-align: center; font-weight: bold; font-size: 9pt;">${i + 1}</td>
                <td style="border: 1px solid #000; padding: 4px 8px; font-weight: bold; font-size: 9.5pt;">${rName}</td>
                <td style="border: 1px solid #000; padding: 4px 8px; text-align: center; font-size: 8.5pt; line-height: 1.25;">
                  ${rName ? `<strong>${companyName}</strong><br>Çalışan Temsilcisi` : ''}
                </td>
                <td style="border: 1px solid #000; text-align: center;"></td>
              </tr>
            `);
        }

        pages.push(`
        <div class="adep-page-portrait">
          <div style="border: 1.5px solid #000; height: 100%; padding: 5mm 6mm; display: flex; flex-direction: column; justify-content: space-between; box-sizing: border-box; font-family: Arial, sans-serif;">
            <div>
              <div style="text-align: center; border: 1.5px solid #000; padding: 3mm; font-size: 12pt; font-weight: bold; margin-bottom: 3.5mm; text-transform: uppercase;">
                Çalışan Temsilcisi Eğitimi Katılım Formu
              </div>

              <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #000; font-size: 9pt; margin-bottom: 3.5mm;">
                <tr style="height: 8mm;">
                  <td style="width: 22%; border: 1px solid #000; padding: 3px 6px; font-weight: bold;">FİRMA ADI</td>
                  <td colspan="3" style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">${companyName}</td>
                </tr>
                <tr style="height: 8mm;">
                  <td style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">EĞİTİM KONUSU</td>
                  <td colspan="3" style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">Çalışan Temsilcisi Eğitimi</td>
                </tr>
                <tr style="height: 8mm;">
                  <td style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">YAPILDIĞI YER</td>
                  <td colspan="3" style="border: 1px solid #000; padding: 3px 6px;">${companyName} İşyeri</td>
                </tr>
                <tr style="height: 8mm;">
                  <td style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">EĞİTİMİ VEREN</td>
                  <td colspan="3" style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">${specFull ? specFull + ' - İş Güvenliği Uzmanı' : 'İş Güvenliği Uzmanı'}</td>
                </tr>
                <tr style="height: 8mm;">
                  <td style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">TARİH</td>
                  <td style="width: 38%; border: 1px solid #000; padding: 3px 6px; font-weight: bold;">${ctAssignDate}</td>
                  <td style="width: 16%; border: 1px solid #000; padding: 3px 6px; font-weight: bold; text-align: center;">SÜRE</td>
                  <td style="width: 24%; border: 1px solid #000; padding: 3px 6px; font-weight: bold; text-align: center;">2 SAAT</td>
                </tr>
              </table>

              <div style="border: 1px solid #000; padding: 3mm 4mm; margin-bottom: 3.5mm;">
                <div style="font-weight: bold; font-size: 9pt; margin-bottom: 1.5mm;">ALT BAŞLIKLAR</div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1mm; font-size: 8.5pt; line-height: 1.35;">
                  <div>- Yasal mevzuat</div>
                  <div>- İSG kurulları</div>
                  <div>- İşverenin Yükümlülüğü</div>
                  <div>- Risk, Tehlike tanımlamaları</div>
                  <div>- Çalışan Temsilcisi Yükümlülükleri</div>
                  <div>- Çalışan Temsilcisi Seçim usulleri</div>
                </div>
              </div>

              <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #000; margin-bottom: 3.5mm;">
                <thead>
                  <tr style="background: #f1f5f9; height: 8.5mm; font-size: 9pt; font-weight: bold;">
                    <th style="width: 8%; border: 1px solid #000;">NO</th>
                    <th style="width: 38%; border: 1px solid #000;">ADI SOYADI</th>
                    <th style="width: 34%; border: 1px solid #000;">GÖREVİ</th>
                    <th style="width: 20%; border: 1px solid #000;">İMZA</th>
                  </tr>
                </thead>
                <tbody>
                  ${ctParticipantRows.join('')}
                </tbody>
              </table>
            </div>

            <div>
              <div style="border: 1px solid #000; border-bottom: none; padding: 1.5mm; text-align: center; font-weight: bold; font-size: 9pt; background: #f8fafc;">
                ONAYLAR
              </div>
              <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #000;">
                <tr>
                  <td style="width: 50%; border: 1px solid #000; padding: 3.5mm; text-align: center; vertical-align: top; height: 35mm;">
                    <div style="font-weight: bold; font-size: 9pt;">Eğitim Veren</div>
                    <div style="font-size: 8.5pt; font-weight: bold; margin-top: 1mm;">${osgbName || 'CANKAYA OSGB'}</div>
                    <div style="font-size: 8.5pt; color: #334155;">İş Güvenliği Uzmanı</div>
                    <div style="font-size: 9pt; font-weight: bold; margin-top: 1.5mm;">${specFull}</div>
                    <div style="margin-top: 8mm; font-size: 8pt; color: #64748b; border-top: 1px dashed #000; padding-top: 1mm;">İmza</div>
                  </td>
                  <td style="width: 50%; border: 1px solid #000; padding: 3.5mm; text-align: center; vertical-align: top; height: 35mm;">
                    <div style="font-weight: bold; font-size: 9pt;">${companyName}</div>
                    <div style="font-size: 8.5pt; color: #334155; margin-top: 1mm;">İşveren / İşveren Vekili</div>
                    <div style="font-size: 9pt; font-weight: bold; margin-top: 1.5mm;">${employerName}</div>
                    <div style="margin-top: 12mm; font-size: 8pt; color: #64748b; border-top: 1px dashed #000; padding-top: 1mm;">Kaşe / İmza</div>
                  </td>
                </tr>
              </table>
            </div>
          </div>
        </div>
        `);
    }

    // =========================================================================
    // GRUP 2: 10 KİŞİ ALTI DESTEK ELEMANI ATAMA & EĞİTİM (2.1.1 & 2.1.2)
    // =========================================================================
    if ((filterType === 'all' && isUnder10) || filterType === 'destek') {
        const destekPerson = cleanPerson(company.emergency_koruma_leader) || cleanPerson(company.support_staff) || cleanPerson(company.emergency_sondurme_leader) || '................................................';

        // 2.1.1 DESTEK ELEMANI ATAMA YAZISI (<10 KİŞİ) (Excel Sheet #23 Birebir)
        pages.push(`
        <div class="adep-page-portrait">
          <div style="height: 100%; display: flex; flex-direction: column; justify-content: space-between; font-family: Arial, sans-serif;">
            <div>
              ${renderAntet('( DESTEK )', emgAssignDate, '<10 Çalışan')}

              <div style="border: 1.5px solid #000; padding: 5mm 6mm;">
                <div style="display: flex; justify-content: flex-end; margin-bottom: 3.5mm; font-size: 9pt;">
                  <div style="border: 1px solid #000; padding: 2.5px 8px; font-weight: bold;">ATAMA TARİHİ : ${emgAssignDate}</div>
                </div>

                <div style="font-size: 9.3pt; line-height: 1.52; text-align: justify;">
                  <p style="margin: 0 0 2.5mm 0;">
                    Firmamızda İş Sağlığı ve Güvenliği Çalışmaları kapsamında 6331 Sayılı Yasaya bağlı olarak 18.06.2013 tarihinde 28681 sayı ile yayınlanan İşyerinde Acil durumlar Yönetmeliği uyarınca ;
                  </p>
                  <div style="border: 1px solid #000; background: #fafafa; padding: 3mm 4mm; margin-bottom: 3mm; font-size: 8.8pt; line-height: 1.45;">
                    <div style="font-weight: bold; text-decoration: underline; margin-bottom: 1.5mm;">Destek Elemanı'nın yetki ve yükümlülüğü</div>
                    <div><strong>(1)</strong> Destek Elemanı; iş sağlığı ve güvenliği ile ilgili çalışmalara katılma, çalışmaları izleme, tehlike kaynağının yok edilmesi veya tehlikeden kaynaklanan riskin azaltılması için tedbir alınmasını isteme, tekliflerde bulunma ve benzeri konularda çalışanları temsil etmeye yetkilidir.</div>
                    <div><strong>(2)</strong> Görevini yürütmesi nedeniyle, çalışan temsilcisinin / destek elemanının hakları kısıtlanamaz.</div>
                    <div><strong>(3)</strong> Görevi gereği işverenin veya işyerinin mesleki sırları ile gördüğü, öğrendiği hususları ve çalışanlara ait özel bilgileri gizli tutmakla yükümlüdür.</div>
                  </div>

                  <p style="margin: 0 0 2mm 0;">
                    18.06.2013 tarih ve 28681 sayılı RESMİ GAZETE de yayınlanan ''İŞYERLERİNDE ACİL DURUMLAR HAKKINDA YÖNETMELİK'' in 11. Madde ve 2. fıkrası ve BİNALARIN YANGINDAN KORUNMASI HAKKINDA YÖNETMELİK’in 126. Madde ve 1. fıkrası gereği;
                  </p>
                  <p style="margin: 0 0 1.5mm 0;">
                    - İşyerinde çıkabilecek yangınlara derhal müdahale ederek mümkünse yangını kontrol altına almak, yangının genişlemesine mani olmak ve söndürme amacıyla; <strong>SÖNDÜRME DESTEK ELEMANI</strong>,
                  </p>
                  <p style="margin: 0 0 1.5mm 0;">
                    - İşyerlerinde acil durum sonrası; çalışanların, ziyaretçilerin ve diğer kişilerin arama ve kurtarma işlerini gerçekleştirmek amacıyla; <strong>KURTARMA DESTEK ELEMANI</strong>,
                  </p>
                  <p style="margin: 0 0 2mm 0;">
                    - Acil durum nedeniyle ortaya çıkması muhtemel panik ve kargaşayı önlemek, acil durum ekipleri arasındaki koordinasyon işlerini gerçekleştirmek, sayım işlerini yürütmek, gerektiğinde ilgili ulusal ve yerel kurumların müdahale ekiplerine bilgi vermek amacıyla; <strong>KORUMA DESTEK ELEMANI</strong>,
                  </p>
                  <p style="margin: 0 0 2.5mm 0;">
                    olarak görevlendirme yapmak gereklidir. Fakat ''İŞYERLERİNDE ACİL DURUMLAR HAKKINDA YÖNETMELİK'' in 11. Madde ve 4. fıkrasında; <em>"10’dan az çalışanı olan işyerlerinde; acil durumlara ilişkin ulusal ve yerel kurum ve kuruluşlarla irtibatı sağlamak ve birinci fıkrada yer alan ekiplerden söndürme, kurtarma ve koruma ekiplerinin tamamı için uygun donanıma sahip ve özel eğitimli en az bir çalışanın destek elemanı olarak görevlendirilmesi yeterlidir."</em> ibaresi geçmektedir.
                  </p>
                  <div style="text-align: center; padding: 2.5mm; border: 1.5px solid #000; font-weight: bold; font-size: 10.5pt; margin: 2.5mm 0; background: #fafafa;">
                    Bu sebeple <span style="text-decoration: underline;">${destekPerson}</span> &nbsp;<strong>DESTEK ELEMANI</strong> olarak görevlendirilmiş bulunmaktasınız.
                  </div>
                  <p style="margin: 0 0 2mm 0;">
                    Bu itibarla; İşyeri Hekimi, İş Güvenliği Uzmanı ve varsa İş Sağlığı ve Güvenliği Kurulu ile koordinasyon içinde olmanız söz konusu hizmetler için önem taşımaktadır. İşyerimizdeki asli görevinizin yanında, iş sağlığı ve güvenliği Destek Elemanı olarak da görevinizi en iyi şekilde yerine getirmeniz beklenmektedir.
                  </p>
                  <p style="margin: 0; font-weight: bold;">Bilgilerinizi ve gereğini rica ederim.</p>
                </div>
              </div>
            </div>

            <table style="width: 100%; border-collapse: collapse; margin-top: 3.5mm;">
              <tr>
                <td style="width: 48%; border: 1.5px solid #000; padding: 3.5mm; text-align: center; vertical-align: top; height: 34mm;">
                  <div style="font-weight: bold; font-size: 8.5pt;">${companyName}</div>
                  <div style="font-weight: bold; font-size: 9.5pt; margin-top: 1.5mm;">Destek Elemanı</div>
                  <div style="font-size: 10pt; font-weight: bold; margin-top: 1.5mm;">${destekPerson}</div>
                  <div style="margin-top: 9mm; font-size: 8pt; color: #64748b; border-top: 1px dashed #000; padding-top: 1mm;">Tebellüğ Eden İmza</div>
                </td>
                <td style="width: 4%;"></td>
                <td style="width: 48%; border: 1.5px solid #000; padding: 3.5mm; text-align: center; vertical-align: top; height: 34mm;">
                  <div style="font-weight: bold; font-size: 8.5pt;">${companyName}</div>
                  <div style="font-weight: bold; font-size: 9.5pt; margin-top: 1.5mm;">İşveren / İşveren Vekili</div>
                  <div style="font-size: 10pt; font-weight: bold; margin-top: 1.5mm;">${employerName}</div>
                  <div style="margin-top: 9mm; font-size: 8pt; color: #64748b; border-top: 1px dashed #000; padding-top: 1mm;">Tebliğ Eden Kaşe / İmza</div>
                </td>
              </tr>
            </table>
          </div>
        </div>
        `);

        // 2.1.2 DESTEK ELEMANI EĞİTİMİ KATILIM FORMU (<10 KİŞİ) (Excel Sheet #24 Birebir)
        pages.push(`
        <div class="adep-page-portrait">
          <div style="border: 1.5px solid #000; height: 100%; padding: 5mm 6mm; display: flex; flex-direction: column; justify-content: space-between; box-sizing: border-box; font-family: Arial, sans-serif;">
            <div>
              <div style="text-align: center; border: 1.5px solid #000; padding: 3mm; font-size: 11.5pt; font-weight: bold; margin-bottom: 3.5mm; text-transform: uppercase;">
                DESTEK ELEMANI EĞİTİMİ KATILIM FORMU (10 KİŞİ ALTI İŞYERLERİ İÇİN)
              </div>

              <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #000; font-size: 9pt; margin-bottom: 3.5mm;">
                <tr style="height: 8mm;">
                  <td style="width: 22%; border: 1px solid #000; padding: 3px 6px; font-weight: bold;">FİRMA ADI</td>
                  <td colspan="3" style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">${companyName}</td>
                </tr>
                <tr style="height: 8mm;">
                  <td style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">EĞİTİM KONUSU</td>
                  <td colspan="3" style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">Destek Elemanı Görevi Bilgilendirme / Sorumluluk Sınırları Eğitimi ( 10 kişi altı için )</td>
                </tr>
                <tr style="height: 8mm;">
                  <td style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">YAPILDIĞI YER</td>
                  <td colspan="3" style="border: 1px solid #000; padding: 3px 6px;">${companyName}  İşyeri</td>
                </tr>
                <tr style="height: 8mm;">
                  <td style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">EĞİTİMİ VEREN</td>
                  <td colspan="3" style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">${specFull ? specFull + ' - İş Güvenliği Uzmanı' : 'İş Güvenliği Uzmanı'}</td>
                </tr>
                <tr style="height: 8mm;">
                  <td style="border: 1px solid #000; padding: 3px 6px; font-weight: bold;">TARİH</td>
                  <td style="width: 38%; border: 1px solid #000; padding: 3px 6px; font-weight: bold;">${emgAssignDate}</td>
                  <td style="width: 16%; border: 1px solid #000; padding: 3px 6px; font-weight: bold; text-align: center;">SÜRE</td>
                  <td style="width: 24%; border: 1px solid #000; padding: 3px 6px; font-weight: bold; text-align: center;">2 SAAT</td>
                </tr>
              </table>

              <div style="border: 1px solid #000; padding: 3mm 4mm; margin-bottom: 3.5mm;">
                <div style="font-weight: bold; font-size: 9pt; margin-bottom: 1.5mm;">ALT BAŞLIKLAR</div>
                <div style="font-size: 8.5pt; line-height: 1.45;">
                  <div>- Yasal mevzuat</div>
                  <div>- İşverenin Yükümlülüğü</div>
                  <div>- Destek Elemanı Yükümlülükleri</div>
                  <div>- Görevi ile ilgili bilgilendirme ( Söndürme, Arama Kurtarma- Tahliye, Koruma )</div>
                  <div>- Risk, Tehlike tanımlamaları</div>
                </div>
              </div>

              <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #000; margin-bottom: 3.5mm;">
                <thead>
                  <tr style="background: #f1f5f9; height: 8.5mm; font-size: 9pt; font-weight: bold;">
                    <th style="width: 8%; border: 1px solid #000;">NO</th>
                    <th style="width: 38%; border: 1px solid #000;">ADI SOYADI</th>
                    <th style="width: 34%; border: 1px solid #000;">GÖREV</th>
                    <th style="width: 20%; border: 1px solid #000;">İMZA</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style="height: 16mm;">
                    <td style="border: 1px solid #000; text-align: center; font-weight: bold;">1</td>
                    <td style="border: 1px solid #000; padding: 4px 8px; font-weight: bold; font-size: 10pt;">${destekPerson}</td>
                    <td style="border: 1px solid #000; padding: 4px 8px; text-align: center; font-size: 8.8pt;">
                      <strong>${companyName}</strong><br>Destek Elemanı
                    </td>
                    <td style="border: 1px solid #000;"></td>
                  </tr>
                  <tr style="height: 12mm;">
                    <td style="border: 1px solid #000; text-align: center; color: #94a3b8;">2</td>
                    <td style="border: 1px solid #000;"></td>
                    <td style="border: 1px solid #000;"></td>
                    <td style="border: 1px solid #000;"></td>
                  </tr>
                  <tr style="height: 12mm;">
                    <td style="border: 1px solid #000; text-align: center; color: #94a3b8;">3</td>
                    <td style="border: 1px solid #000;"></td>
                    <td style="border: 1px solid #000;"></td>
                    <td style="border: 1px solid #000;"></td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div>
              <div style="border: 1px solid #000; border-bottom: none; padding: 1.5mm; text-align: center; font-weight: bold; font-size: 9pt; background: #f8fafc;">
                ONAYLAR
              </div>
              <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #000;">
                <tr>
                  <td style="width: 50%; border: 1px solid #000; padding: 3.5mm; text-align: center; vertical-align: top; height: 35mm;">
                    <div style="font-weight: bold; font-size: 9pt;">Eğitim Veren</div>
                    <div style="font-size: 8.5pt; font-weight: bold; margin-top: 1mm;">${osgbName || 'CANKAYA OSGB'}</div>
                    <div style="font-size: 8.5pt; color: #334155;">İş Güvenliği Uzmanı</div>
                    <div style="font-size: 9pt; font-weight: bold; margin-top: 1.5mm;">${specFull}</div>
                    <div style="margin-top: 8mm; font-size: 8pt; color: #64748b; border-top: 1px dashed #000; padding-top: 1mm;">İmza</div>
                  </td>
                  <td style="width: 50%; border: 1px solid #000; padding: 3.5mm; text-align: center; vertical-align: top; height: 35mm;">
                    <div style="font-weight: bold; font-size: 9pt;">${companyName}</div>
                    <div style="font-size: 8.5pt; color: #334155; margin-top: 1mm;">İşveren / İşveren Vekili</div>
                    <div style="font-size: 9pt; font-weight: bold; margin-top: 1.5mm;">${employerName}</div>
                    <div style="margin-top: 12mm; font-size: 8pt; color: #64748b; border-top: 1px dashed #000; padding-top: 1mm;">Kaşe / İmza</div>
                  </td>
                </tr>
              </table>
            </div>
          </div>
        </div>
        `);
    }

    // =========================================================================
    // GRUP 3: ACİL DURUM EKİPLERİ ATAMA YAZILARI (2.2.1 - 2.2.6)
    // =========================================================================
    const collectTeamMembers = (leaderField, memberPrefix) => {
        const list = [];
        const ldr = cleanPerson(company[leaderField]);
        if (ldr) list.push({ name: ldr, isLeader: true });
        for (let i = 1; i <= 6; i++) {
            const m = cleanPerson(company[`${memberPrefix}${i}`]);
            if (m) list.push({ name: m, isLeader: false });
        }
        return list;
    };

    const renderTeamAssignmentPage = (antetSubTitle, badgeLabel, legalOpeningTitle, legalRegulationParagraph, highlightRoleTitle, extraBulletsHtml, personRoleTitle, personName) => `
      <div class="adep-page-portrait">
        <div style="height: 100%; display: flex; flex-direction: column; justify-content: space-between; font-family: Arial, sans-serif;">
          <div>
            ${renderAntet(antetSubTitle, emgAssignDate, badgeLabel)}

            <div style="border: 1.5px solid #000; padding: 5mm 6mm;">
              <div style="display: flex; justify-content: flex-end; margin-bottom: 3.5mm; font-size: 9pt;">
                <div style="border: 1px solid #000; padding: 2.5px 8px; font-weight: bold;">ATAMA TARİHİ : ${emgAssignDate}</div>
              </div>

              <div style="font-size: 9.3pt; line-height: 1.52; text-align: justify;">
                <p style="margin: 0 0 2.5mm 0;">
                  Firmamızda İş Sağlığı ve Güvenliği Çalışmaları kapsamında 6331 Sayılı Yasaya bağlı olarak 18.06.2013 tarihinde 28681 sayı ile yayınlanan İşyerinde Acil durumlar Yönetmeliği uyarınca ;
                </p>

                <div style="border: 1px solid #000; background: #fafafa; padding: 3mm 4mm; margin-bottom: 3mm; font-size: 8.8pt; line-height: 1.45;">
                  <div style="font-weight: bold; text-decoration: underline; margin-bottom: 1.5mm;">
                    ${legalOpeningTitle}
                  </div>
                  <p style="margin: 0 0 1.5mm 0;">
                    <strong>(1)</strong> ${legalOpeningTitle.split("'")[0]}; iş sağlığı ve güvenliği ile ilgili çalışmalara katılma, çalışmaları izleme, tehlike kaynağının yok edilmesi veya tehlikeden kaynaklanan riskin azaltılması için tedbir alınmasını isteme, tekliflerde bulunma ve benzeri konularda çalışanları temsil etmeye yetkilidir.
                  </p>
                  <p style="margin: 0 0 1.5mm 0;">
                    <strong>(2)</strong> Görevini yürütmesi nedeniyle, çalışan temsilcisinin / destek elemanının hakları kısıtlanamaz.
                  </p>
                  <p style="margin: 0;">
                    <strong>(3)</strong> Görevi gereği işverenin veya işyerinin mesleki sırları ile gördüğü, öğrendiği hususları ve çalışanlara ait özel bilgileri gizli tutmakla yükümlüdür.
                  </p>
                </div>

                <p style="margin: 0 0 2.5mm 0;">
                  ${legalRegulationParagraph}
                </p>

                <div style="text-align: center; padding: 2.5mm; border: 1.5px solid #000; font-size: 10.5pt; font-weight: bold; margin: 3mm 0; background: #fafafa;">
                  <span style="text-decoration: underline;">${personName}</span> &nbsp;<strong>${highlightRoleTitle}</strong> olarak görevlendirilmiş bulunmaktasınız.
                </div>

                <p style="margin: 0 0 2mm 0;">
                  Bu itibarla; İşyeri Hekimi, İş Güvenliği Uzmanı ve varsa İş Sağlığı ve Güvenliği Kurulu ile koordinasyon içinde olmanız söz konusu hizmetler için önem taşımaktadır.
                </p>
                <p style="margin: 0 0 2mm 0;">
                  İşyerimizdeki asli görevinizin yanında, iş sağlığı ve güvenliği <strong>${highlightRoleTitle}</strong> olarak da görevinizi en iyi şekilde yerine getirmeniz beklenmektedir.
                </p>

                ${extraBulletsHtml || ''}

                <p style="margin: 2mm 0 0 0; font-weight: bold;">Bilgilerinizi ve gereğini rica ederim.</p>
              </div>
            </div>
          </div>

          <table style="width: 100%; border-collapse: collapse; margin-top: 3.5mm;">
            <tr>
              <td style="width: 48%; border: 1.5px solid #000; padding: 3.5mm; text-align: center; vertical-align: top; height: 35mm;">
                <div style="font-weight: bold; font-size: 8.5pt;">${companyName}</div>
                <div style="font-weight: bold; font-size: 9.5pt; margin-top: 1.5mm;">${personRoleTitle}</div>
                <div style="font-size: 10pt; font-weight: bold; margin-top: 1.5mm;">${personName}</div>
                <div style="margin-top: 9mm; font-size: 8pt; color: #64748b; border-top: 1px dashed #000; padding-top: 1mm;">Tebellüğ Eden İmza</div>
              </td>
              <td style="width: 4%;"></td>
              <td style="width: 48%; border: 1.5px solid #000; padding: 3.5mm; text-align: center; vertical-align: top; height: 35mm;">
                <div style="font-weight: bold; font-size: 8.5pt;">${companyName}</div>
                <div style="font-weight: bold; font-size: 9.5pt; margin-top: 1.5mm;">İşveren / İşveren Vekili</div>
                <div style="font-size: 10pt; font-weight: bold; margin-top: 1.5mm;">${employerName}</div>
                <div style="margin-top: 9mm; font-size: 8pt; color: #64748b; border-top: 1px dashed #000; padding-top: 1mm;">Tebliğ Eden Kaşe / İmza</div>
              </td>
            </tr>
          </table>
        </div>
      </div>
    `;

    // 2.2.1 İLKYARDIM EKİBİ ATAMALARI (Excel Sheet #25..#31 Birebir)
    if (filterType === 'all' || filterType === 'ilkyardim') {
        let iyList = collectTeamMembers('emergency_ilkyardim_leader', 'emergency_ilkyardim_member');
        if (iyList.length === 0) iyList = [{ name: '................................................', isLeader: true }];
        iyList.forEach((p, idx) => {
            pages.push(renderTeamAssignmentPage(
                '( İLKYARDIM )',
                `İlk yardımcı ${idx + 1}/${iyList.length}`,
                "Destek Elemanı'nın yetki ve yükümlülüğü",
                "18.06.2013 tarih ve 28681 sayılı RESMİ GAZETE de yayınlanan ''İŞYERLERİNDE ACİL DURUMLAR HAKKINDA YÖNETMELİK'' in 11. Madde ve 2. fıkrası ve 19 Aralık 2007 tarih ve 26735 sayılı RESMİ GAZETE de BİNALARIN YANGINDAN KORUNMASI HAKKINDA YÖNETMELİK’in 126. Madde ve 1. fıkrası gereği işyerimizde, acil durumlar söz konusu olduğunda veya hastalanan kişilere ilkyardım yapmakla yükümlü",
                'İLKYARDIM DESTEK ELEMANI',
                '',
                p.isLeader ? 'İlkyardım Ekibi Ekip Lideri' : 'İlkyardım Ekibi Ekip Üyesi',
                p.name
            ));
        });
    }

    // 2.2.2 SÖNDÜRME EKİBİ ATAMALARI (Excel Sheet #32..#38 Birebir)
    if ((filterType === 'all' && !isUnder10) || filterType === 'sondurme') {
        let sndList = collectTeamMembers('emergency_sondurme_leader', 'emergency_sondurme_member');
        if (sndList.length === 0) sndList = [{ name: '................................................', isLeader: true }];
        sndList.forEach((p, idx) => {
            pages.push(renderTeamAssignmentPage(
                '( SÖNDÜRME )',
                `Söndürmeci ${idx + 1}/${sndList.length}`,
                "Destek Elemanı'nın yetki ve yükümlülüğü",
                "18.06.2013 tarih ve 28681 sayılı RESMİ GAZETE de yayınlanan ''İŞYERLERİNDE ACİL DURUMLAR HAKKINDA YÖNETMELİK'' in 11. Madde ve 1. fıkrası gereği işyerimizde, çıkabilecek yangınlara derhal müdahale ederek yangını kontrol altına almak, söndürmek ve acil durumlarda ekipler arası koordinasyonu sağlamak amacıyla;",
                'SÖNDÜRME DESTEK ELEMANI',
                '',
                p.isLeader ? 'Söndürme Ekibi Ekip Lideri' : 'Söndürme Ekibi Ekip Üyesi',
                p.name
            ));
        });
    }

    // 2.2.3 ARAMA - KURTARMA - TAHLİYE EKİBİ ATAMALARI (Excel Sheet #39..#45 Birebir)
    if ((filterType === 'all' && !isUnder10) || filterType === 'kurtarma') {
        let krtList = collectTeamMembers('emergency_kurtarma_leader', 'emergency_kurtarma_member');
        if (krtList.length === 0) krtList = [{ name: '................................................', isLeader: true }];
        krtList.forEach((p, idx) => {
            pages.push(renderTeamAssignmentPage(
                '(ARAMA - KURTARMA - TAHLİYE)',
                `Kurtarmacı ${idx + 1}/${krtList.length}`,
                "Destek Elemanı'nın yetki ve yükümlülüğü",
                "18.06.2013 tarih ve 28681 sayılı RESMİ GAZETE de yayınlanan ''İŞYERLERİNDE ACİL DURUMLAR HAKKINDA YÖNETMELİK'' in 11. Madde ve 1. fıkrası gereği işyerimizde, acil durumlarda çalışanların, ziyaretçilerin arama, kurtarma ve tahliyesini gerçekleştirmek ve ekipler arası koordinasyonu sağlamak amacıyla;",
                'ARAMA - KURTARMA - TAHLİYE DESTEK ELEMANI',
                '',
                p.isLeader ? 'Arama-Kurtarma-Tahliye Ekibi Ekip Lideri' : 'Arama-Kurtarma-Tahliye Ekibi Ekip Üyesi',
                p.name
            ));
        });
    }

    // 2.2.4 KORUMA EKİBİ ATAMALARI (Excel Sheet #46..#52 Birebir)
    if ((filterType === 'all' && !isUnder10) || filterType === 'koruma') {
        let korList = collectTeamMembers('emergency_koruma_leader', 'emergency_koruma_member');
        if (korList.length === 0) korList = [{ name: '................................................', isLeader: true }];
        korList.forEach((p, idx) => {
            pages.push(renderTeamAssignmentPage(
                '( KORUMA )',
                `Koruma ${idx + 1}/${korList.length}`,
                "Destek Elemanı'nın yetki ve yükümlülüğü",
                "18.06.2013 tarih ve 28681 sayılı RESMİ GAZETE de yayınlanan ''İŞYERLERİNDE ACİL DURUMLAR HAKKINDA YÖNETMELİK'' in 11. Madde ve 2. fıkrası ve BİNALARIN YANGINDAN KORUNMASI HAKKINDA YÖNETMELİK’in 126. Madde ve 1. fıkrası gereği işyerimizde, acil durumlar söz konusu olduğunda kurtarma ekibince kurtarılan eşya ve evrakı korumak, yangın nedeniyle ortaya çıkması muhtemel panik ve kargaşayı önlemek amacıyla;",
                'KORUMA DESTEK ELEMANI',
                '',
                p.isLeader ? 'Koruma Ekibi Ekip Lideri' : 'Koruma Ekibi Ekip Üyesi',
                p.name
            ));
        });
    }

    // 2.2.5 HABERLEŞME EKİBİ ATAMASI (Excel Sheet #53..#59 Birebir - 10 kişi altı işyerlerinde atanmaz)
    const haberLeader = cleanPerson(company.emergency_haberlesme_leader);
    if ((filterType === 'all' && !isUnder10 && haberLeader) || filterType === 'haberlesme') {
        const hName = haberLeader || '................................................';
        pages.push(renderTeamAssignmentPage(
            '( HABERLEŞME )',
            'Haberleşme 1/1',
            "Haberleşme Destek Elemanı'nın yetki ve yükümlülüğü",
            "18.06.2013 tarih ve 28681 sayılı RESMİ GAZETE de yayınlanan ''İŞYERLERİNDE ACİL DURUMLAR HAKKINDA YÖNETMELİK'' in 11. Madde ve 2. fıkrası ve BİNALARIN YANGINDAN KORUNMASI HAKKINDA YÖNETMELİK’in 126. Madde ve 1. fıkrası gereği işyerimizde, acil durumlar söz konusu olduğunda iç ve dış haberleşmeyi sağlamak, panik ve kargaşayı önlemek amacıyla;",
            'HABERLEŞME DESTEK ELEMANI',
            `<div style="border: 1px solid #000; padding: 2.5mm 3.5mm; font-size: 8.5pt; line-height: 1.4; margin-top: 2.5mm; background: #fafafa;">
               <div><strong>1.</strong> Olayı ilk gören kişi durumu Acil Durum Koordinasyon liderine bildirmelidir.</div>
               <div><strong>2.</strong> Olayın kapsamı ve büyüklüğüne göre Acil Durum Listesindeki kişilerden ve 112 Acil Çağrı Merkezinden yardım istemelidir.</div>
             </div>`,
            'Haberleşme Ekibi Ekip Lideri',
            hName
        ));
    }

    // 2.2.6 KİMYASAL SIZINTI EKİBİ ATAMASI (Excel Sheet #60..#66 Birebir - 10 kişi altı işyerlerinde atanmaz)
    const kimyaLeader = cleanPerson(company.emergency_kimyasal_leader);
    if ((filterType === 'all' && !isUnder10 && kimyaLeader) || filterType === 'kimyasal') {
        const kName = kimyaLeader || '................................................';
        pages.push(renderTeamAssignmentPage(
            '( KİMYASAL SIZINTI )',
            'Kimyasal Sızıntı 1/1',
            "Kimyasal Sızıntı Ekibi Destek Elemanı'nın yetki ve yükümlülüğü",
            "18.06.2013 tarih ve 28681 sayılı RESMİ GAZETE de yayınlanan ''İŞYERLERİNDE ACİL DURUMLAR HAKKINDA YÖNETMELİK'' in 11. Madde ve 2. fıkrası ve BİNALARIN YANGINDAN KORUNMASI HAKKINDA YÖNETMELİK’in 126. Madde ve 1. fıkrası gereği işyerimizde, kimyasal dökülme ve sızıntı durumlarında müdahale etmek ve tehlikeyi bertaraf etmek amacıyla;",
            'KİMYASAL SIZINTI EKİBİ DESTEK ELEMANI',
            `<div style="border: 1px solid #000; padding: 2.5mm 3.5mm; font-size: 8.2pt; line-height: 1.35; margin-top: 2.5mm; background: #fafafa;">
               <div><strong>1.</strong> Tehlikeli maddelerden akıntı ve sızıntı olması durumunda yayılmaması için önlem alın.</div>
               <div><strong>2.</strong> Kimyasal/sızıntı olayında çevre emniyetini alın.</div>
               <div><strong>3.</strong> Acil durumlarda hatların vanalarını kapatın.</div>
               <div><strong>4.</strong> Kimyasal/sızıntı olayının etkilerini azaltacak önlemler alın.</div>
               <div><strong>5.</strong> Kimyasal/sızıntı olayında kullanılacak araç, gereç ve cihazların ne olduğunu önceden öğrenin.</div>
               <div><strong>6.</strong> Acil durum sonrası raporlama yapın. Kimyasal sızıntı durumlarında olay yerine ulaşarak durumu değerlendirir, tehlikeyi bertaraf etmeye veya azaltmaya çalışır, çalışanları tahliye eder.</div>
             </div>`,
            'Kimyasal Sızıntı Ekibi Ekip Lideri',
            kName
        ));
    }

    return pages;
}

app.get('/api/companies/:id/reports/assignments', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı');

        const filterType = req.query.type || 'all';
        const pages = generateCompanyAssignmentPages(company, filterType);
        const totalPages = pages.length;

        const html = `<!DOCTYPE html>
<html lang="tr">
<head>
    <meta charset="UTF-8">
    <title>Ekip Atama ve Eğitim Belgeleri (1.1 - 2.2.6) - ${company.name}</title>
    <style>
        @page {
            size: A4 portrait;
            margin: 0 !important;
        }
        * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        body {
            font-family: Arial, "Helvetica Neue", Helvetica, sans-serif;
            margin: 0;
            padding: 0;
            background: #525659;
            color: #000;
        }
        .page-wrapper {
            max-width: 210mm;
            margin: 20px auto;
        }
        .adep-page-portrait {
            width: 210mm;
            height: 297mm;
            max-height: 297mm;
            min-height: 297mm;
            background: #ffffff;
            margin: 0 auto 20px auto;
            padding: 6mm 7mm;
            box-shadow: 0 4px 14px rgba(0,0,0,0.3);
            border: 1px solid #94a3b8;
            page-break-after: always;
            break-after: page;
            page-break-inside: avoid;
            break-inside: avoid;
            overflow: hidden;
            position: relative;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
        }
        .no-print-bar {
            position: sticky;
            top: 0;
            z-index: 1000;
            padding: 10px 18px;
            background: #0f172a;
            color: white;
            display: flex;
            justify-content: space-between;
            align-items: center;
            box-shadow: 0 4px 12px rgba(0,0,0,0.25);
            flex-wrap: wrap;
            gap: 10px;
        }
        .select-filter {
            background: #1e293b;
            color: #f8fafc;
            border: 1px solid #475569;
            padding: 6px 10px;
            border-radius: 6px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
        }
        .btn-print {
            padding: 7px 14px;
            background: #2563eb;
            color: white;
            border: none;
            border-radius: 6px;
            font-weight: 700;
            font-size: 12px;
            cursor: pointer;
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        .btn-print:hover { background: #1d4ed8; }
        @media print {
            @page {
                size: A4 portrait;
                margin: 7mm 8mm !important;
            }
            html, body {
                width: auto !important;
                height: auto !important;
                margin: 0 !important;
                padding: 0 !important;
                background: #ffffff !important;
            }
            .no-print-bar { display: none !important; }
            .page-wrapper { margin: 0 !important; padding: 0 !important; width: 100% !important; max-width: none !important; }
            * {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                box-shadow: none !important;
                text-shadow: none !important;
                filter: none !important;
            }
            .adep-page-portrait {
                margin: 0 !important;
                padding: 0 !important;
                border: none !important;
                box-shadow: none !important;
                width: 100% !important;
                height: 281mm !important;
                max-height: none !important;
                min-height: 281mm !important;
                box-sizing: border-box !important;
                page-break-before: auto !important;
                page-break-after: always !important;
                break-after: page !important;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
                overflow: visible !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
            }
            .adep-page-portrait:last-child {
                page-break-after: avoid !important;
                break-after: avoid !important;
            }
        }
    </style>
</head>
<body>
    <div class="no-print-bar">
        <div>
            <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-weight: 800; font-size: 14px;">EKİP ATAMA, DUYURU VE EĞİTİM KATILIM FORMLARI (1.1 – 2.2.6)</span>
                <span style="background: #16a34a; color: white; padding: 2px 8px; border-radius: 9999px; font-size: 10px; font-weight: 700;">Toplam ${totalPages} Sayfa Dikey A4</span>
            </div>
            <div style="font-size: 11px; color: #94a3b8; margin-top: 2px;">
                <strong>${company.name}</strong> | Çalışan Sayısı: <strong>${company.employee_count_total || 0}</strong> | Tehlike Sınıfı: <strong>${company.hazard_class || '-'}</strong>
            </div>
        </div>
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <select id="typeFilter" onchange="window.location.href='?type=' + this.value" class="select-filter">
                <option value="all" ${filterType === 'all' ? 'selected' : ''}>Tüm Aktif Atamalar (${totalPages} Sayfa)</option>
                <option value="ct" ${filterType === 'ct' ? 'selected' : ''}>1.1 - 1.3 Çalışan Temsilcisi (Duyuru + Atama + Eğitim)</option>
                <option value="destek" ${filterType === 'destek' ? 'selected' : ''}>2.1.1 - 2.1.2 Destek Elemanı (<10 Çalışan Atama + Eğitim)</option>
                <option value="ilkyardim" ${filterType === 'ilkyardim' ? 'selected' : ''}>2.2.1 İlkyardım Ekibi Atamaları</option>
                <option value="sondurme" ${filterType === 'sondurme' ? 'selected' : ''}>2.2.2 Söndürme Ekibi Atamaları</option>
                <option value="kurtarma" ${filterType === 'kurtarma' ? 'selected' : ''}>2.2.3 Arama-Kurtarma-Tahliye Ekibi Atamaları</option>
                <option value="koruma" ${filterType === 'koruma' ? 'selected' : ''}>2.2.4 Koruma Ekibi Atamaları</option>
                <option value="haberlesme" ${filterType === 'haberlesme' ? 'selected' : ''}>2.2.5 Haberleşme Ekibi Ataması</option>
                <option value="kimyasal" ${filterType === 'kimyasal' ? 'selected' : ''}>2.2.6 Kimyasal Sızıntı Ekibi Ataması</option>
            </select>
            <a href="/api/companies/${companyId}/reports/assignments-download-pdf?type=${encodeURIComponent(filterType)}" class="btn-print" style="background: #dc2626;">
                📥 Atamalar PDF İndir
            </a>
            <button onclick="window.print()" class="btn-print">
                🖨️ Yazdır (Ctrl+P)
            </button>
        </div>
    </div>
    <div class="page-wrapper">
        ${pages.join('\n')}
    </div>
</body>
</html>`;
        res.send(html);
    } catch (err) {
        console.error('Assignments Report error:', err);
        res.status(500).send('Hata: ' + err.message);
    }
});

app.get('/api/companies/:id/reports/assignments-download-pdf', (req, res) => {
    try {
        const companyId = req.params.id;
        const filterType = req.query.type || 'all';
        const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı.');

        const timestamp = Date.now();
        const tempPdf = path.join(os.tmpdir(), `ekip_atamalari_${companyId}_${timestamp}.pdf`);
        const edgePath = runtime.resolveBrowserPath();
        const reportUrl = `http://localhost:${PORT}/api/companies/${companyId}/reports/assignments?type=${encodeURIComponent(filterType)}`;

        const args = [
            '--headless',
            '--no-pdf-header-footer',
            '--run-all-compositor-stages-before-draw',
            `--print-to-pdf=${tempPdf}`,
            reportUrl
        ];

        execFile(edgePath, (process.platform === 'win32' ? args : ['--no-sandbox', '--disable-dev-shm-usage', ...args]), { timeout: 60000 }, (error, stdout, stderr) => {
            if (error || !fs.existsSync(tempPdf)) {
                console.error('Assignments PDF export error:', error || stderr);
                return res.status(500).send('Ekip Atamaları PDF oluşturulurken hata meydana geldi: ' + (error ? error.message : stderr));
            }

            const cleanCompName = safeAsciiFilename(company ? company.name : 'Sirket');
            const outputFilename = `Ekip_Atamalari_${cleanCompName}.pdf`;

            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);

            const fileStream = fs.createReadStream(tempPdf);
            fileStream.pipe(res);
            fileStream.on('close', () => {
                setTimeout(() => {
                    try { fs.unlinkSync(tempPdf); } catch (e) {}
                }, 5000);
            });
        });
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});

// ============================================================================
// 1.0.2 YÇP (YILLIK ÇALIŞMA PLANI) & 1.02 YEP (YILLIK EĞİTİM PLANI) GENERATORS
// ============================================================================

const YCP_SPEC_CERT_MAP = {
    'Soner KAYA': 'İGU-32291',
    'Refi Adnan ŞIKCA': 'İGU-114734',
    'Saliha Vildan DOĞAN': 'İGU-306003',
    'Nurten HIDIROĞLU': 'İGU-61173',
    'Fatih ÖZTÜRK': 'İGU-414877',
    'Turgut AYHAN': 'İGU-278389'
};
const YCP_DOC_CERT_MAP = {
    'Metin EKİCİ': 'İH-272540',
    'Enis Behiç ŞIKCA': 'İH-101008',
    'Leyla Tekşan ÖZALP': 'İH-250649',
    'Çetin ALTUNTAŞ': 'İH-186520',
    'Çetin TURAN': 'İH-123969',
    'Tarık KARACA': 'İH-258882',
    'Tülay Şener ÖZVATAN': 'İH-428054'
};

function formatYcpCert(raw, prefix) {
    if (!raw) return '';
    const clean = raw.trim();
    if (clean.toLowerCase().includes('belge') || clean.toLowerCase().includes('sertifika')) return clean;
    if (clean.toUpperCase().startsWith('İGU') || clean.toUpperCase().startsWith('IGU') || clean.toUpperCase().startsWith('İH') || clean.toUpperCase().startsWith('IH')) {
        return `Belge No: ${clean}`;
    }
    return `${prefix} Belge No: ${clean}`;
}

// -------------------------------------------------------------
// 1.0.2 YÇP ORTAK VERİ MOTORU (Çalışan <50 Kurul Hariç + Özel Düzenleme/Silme)
// -------------------------------------------------------------
function getCompanyYcpPlanData(company) {
    const rawDate = (company.ycp_prep_date && String(company.ycp_prep_date).trim())
        ? String(company.ycp_prep_date).trim()
        : ((company.revision_date && String(company.revision_date).trim())
            ? String(company.revision_date).trim()
            : (company.rd_realization_date || company.contract_date || new Date().toLocaleDateString('tr-TR')));
    let dateStr = rawDate;
    const defaultYcpYear = new Date().getFullYear() + 1;
    let year = defaultYcpYear;
    let publishMonth = 1;

    if (rawDate && rawDate.includes('.')) {
        const parts = rawDate.split('.');
        if (parts.length >= 2) publishMonth = parseInt(parts[1], 10) || 1;
        if (parts.length >= 3) year = parseInt(parts[2], 10) || defaultYcpYear;
    } else if (rawDate && rawDate.includes('-')) {
        const parts = rawDate.split('-');
        if (parts.length >= 2) publishMonth = parseInt(parts[1], 10) || 1;
        if (parts.length >= 3) {
            year = parseInt(parts[0], 10) || defaultYcpYear;
            dateStr = `${parts[2]}.${parts[1]}.${parts[0]}`;
        }
    }

    const empCount = parseInt(company.employee_count_total, 10) || 0;
    const isKurulRequired = empCount >= 50;

    const rawDefaults = [
        { group: 'İşe Giriş Muayene', desc: 'Muayenelerinin yapılması. / Tetkiklerinin yapılması.', resp: 'İşyeri Hekimi', type: 'ongoing' },
        { group: 'İşe Giriş Periyodik', desc: 'Periyodik Muayenelerinin yapılması. / Periyodik Tetkiklerinin yapılması.', resp: 'İşyeri Hekimi', type: 'ongoing' },
        { group: '', desc: 'İşletme İş Hijyeni ortam ölçümleri (Termal Konfor, Toz, Aydınlatma, Gürültü, VOC, Titreşim vb.)', resp: 'İşveren', type: 'annual' },
        { group: '', desc: 'İş Ekipmanları - İş Makinaları teknik periyodik kontrollerinin yapılması. (Kompresör / Tezgah / Makine / Vinç / Asansör / Forklift / Transpalet / Loader vb.)', resp: 'İşveren', type: 'ongoing' },
        { group: '', desc: 'Elektrik Ekip. Periyodik Kont. yapılması. (Trafo / Jeneratör / Ana-tali panolar / Paratoner / Topraklama ve kaçak akım röleleri açma süreleri raporları vb.)', resp: 'İşveren', type: 'annual' },
        { group: '', desc: 'Yangın Ekipmanları Periyodik Kontrolü. (Yangın tüpleri / Yangın Algılama ve Söndürme Tesisatları / Yangın Dolapları / Yangın Söndürme Kuyusu - Hidrant vb.)', resp: 'İşveren', type: 'ongoing' },
        { group: '', desc: 'İşyeri Saha Gözetimi', resp: 'İşveren / İYH / İGU', type: 'ongoing' },
        { group: 'İSG Kurul', desc: 'Oluşturulması ve eğitimlerinin yapılması.', resp: 'İşveren / İYH / İGU', type: 'kurul_setup', requireKurul: true },
        { group: 'İSG Kurul', desc: 'Toplantılarının yapılması.', resp: 'İşveren / İYH / İGU', type: 'kurul_meeting', requireKurul: true },
        { group: '', desc: 'Yıllık Eğitim Planının Hazırlanması', resp: 'İşveren / İYH / İGU', type: 'publish_month' },
        { group: 'Acil Durum', desc: 'Plan Hazırlanması ve Acil Durum ekiplerinin atanması, eğitimlerinin verilmesi.', resp: 'İş Güvenliği Uzmanı', type: 'publish_month' },
        { group: 'Acil Durum', desc: 'Plan Güncellemesi ve Acil Durum ekiplerinin gözden geçirilmesi, eğitimlerinin verilmesi.', resp: 'İş Güvenliği Uzmanı', type: 'ongoing' },
        { group: 'Risk Değerlendirme', desc: 'Hazırlanması. Risk değerlendirme Ekiplerinin atanması, Çalışan Temsilcisi, Destek Elemanı Atanması ve Eğitimleri.', resp: 'İş Güvenliği Uzmanı', type: 'publish_month' },
        { group: 'Risk Değerlendirme', desc: 'Güncellemesi ve Risk Değerlendirme Ekiplerinin gözden geçirilmesi, eğitimlerinin verilmesi.', resp: 'İş Güvenliği Uzmanı', type: 'ongoing' },
        { group: '', desc: 'Yıllık Değerlendirme Raporunun Hazırlanması', resp: 'İşveren / İYH / İGU', type: 'annual_end' }
    ];

    // Çalışan sayısı 50'den az ise İSG Kurul maddelerini varsayılan listeden tamamen çıkar
    const filteredDefaults = rawDefaults.filter(item => !item.requireKurul || isKurulRequired);

    const defaultActivities = filteredDefaults.map((act, idx) => {
        const months = [];
        for (let m = 1; m <= 12; m++) {
            let isPlanned = false;
            if (m < publishMonth) {
                isPlanned = false;
            } else if (act.type === 'ongoing' || act.type === 'kurul_meeting') {
                isPlanned = true;
            } else if (act.type === 'publish_month' || act.type === 'annual' || act.type === 'kurul_setup') {
                isPlanned = (m === publishMonth);
            } else if (act.type === 'annual_end') {
                isPlanned = (m === 12);
            }
            if (isPlanned) months.push(m);
        }
        return {
            no: idx + 1,
            group: act.group || '',
            desc: act.desc || '',
            resp: act.resp || '',
            months,
            g_months: []
        };
    });

    const normalizeMonthList = (arr, enforcePublishMonth) => {
        if (!Array.isArray(arr)) return [];
        let nums = [];
        if (arr.length > 0 && typeof arr[0] === 'boolean') {
            arr.forEach((v, i) => { if (v) nums.push(i + 1); });
        } else {
            nums = arr.map(v => parseInt(v, 10)).filter(n => n >= 1 && n <= 12);
        }
        if (enforcePublishMonth) {
            nums = nums.filter(m => m >= publishMonth);
        }
        return Array.from(new Set(nums)).sort((a, b) => a - b);
    };

    let isCustom = false;
    let activities = defaultActivities;
    if (company.ycp_custom_data) {
        try {
            const parsed = JSON.parse(company.ycp_custom_data);
            if (Array.isArray(parsed)) {
                activities = parsed.map((act, idx) => {
                    const groupVal = act.group !== undefined ? String(act.group || '') : (act.desc ? String(act.title || '') : '');
                    const descVal = act.desc !== undefined && String(act.desc).trim() !== ''
                        ? String(act.desc)
                        : String(act.title || '');
                    const respVal = String(act.resp !== undefined ? act.resp : (act.responsible || '')).replace(/<br\s*\/?>/gi, ' / ');
                    return {
                        no: idx + 1,
                        group: groupVal.trim(),
                        desc: descVal.trim(),
                        resp: respVal.trim(),
                        months: normalizeMonthList(act.months, false),
                        g_months: normalizeMonthList(act.g_months, false)
                    };
                });
                isCustom = true;
            }
        } catch (_) {}
    }

    return {
        is_custom: isCustom,
        publish_month: publishMonth,
        start_month: publishMonth,
        year,
        date_str: dateStr,
        contract_date: rawDate,
        emp_count: empCount,
        is_kurul_required: isKurulRequired,
        activities
    };
}

// -------------------------------------------------------------
// 1.0.2 YÇP RAPOR OLUŞTURUCU (İSG YILLIK ÇALIŞMA PLANI - 1 SAYFA YATAY A4)
// -------------------------------------------------------------
function generateYcpReport(company, db, autoPrint = false) {
    const plan = getCompanyYcpPlanData(company);
    const dateStr = plan.date_str;
    const year = plan.year;
    const isKurulRequired = plan.is_kurul_required;
    const revNo = company.revision_no || '00';

    const rawSpecName = String(company.specialist_name || '').trim();
    const rawDocName = String(company.doctor_name || '').trim();
    const specialistName = rawSpecName || 'İş Güvenliği Uzmanı';
    const docName = rawDocName || 'İşyeri Hekimi';
    const specCert = rawSpecName ? formatYcpCert(company.specialist_cert_no || YCP_SPEC_CERT_MAP[rawSpecName] || '', 'İGU') : '';
    const docCert = rawDocName ? formatYcpCert(company.doctor_cert_no || YCP_DOC_CERT_MAP[rawDocName] || '', 'İH') : '';
    const employerName = String(company.employer_name || '').trim() || company.name || 'İşveren / İşveren Vekili';
    const isEmployerSameAsCompany = employerName.trim().toLocaleLowerCase('tr-TR') === String(company.name || '').trim().toLocaleLowerCase('tr-TR');
    const sgkStr = company.sgk_sicil_no || '-';
    const naceStr = company.nace_code || '-';

    const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const escYcp = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const activities = plan.activities || [];
    const ycpDense = activities.length > 13;
    const ycpCellFont = ycpDense ? '6.4pt' : '7pt';
    const ycpCellPad = ycpDense ? '0.8px 2px' : '1px 2px';
    const ycpLineHeight = ycpDense ? '1.02' : '1.06';

    let rowsHtml = '';
    for (let i = 0; i < activities.length; i++) {
        const act = activities[i];
        const pSet = new Set(act.months || []);
        const gSet = new Set(act.g_months || []);

        let pCells = '';
        let gCells = '';
        for (let m = 1; m <= 12; m++) {
            pCells += pSet.has(m) ? `<td class="ycp-plan-cell"></td>` : `<td class="ycp-empty-cell"></td>`;
            gCells += gSet.has(m) ? `<td class="ycp-plan-cell" style="background:#3b82f6;"></td>` : `<td class="ycp-empty-cell"></td>`;
        }

        const grp = (act.group || '').trim();
        let colTopicCells = '';
        if (!grp) {
            colTopicCells = `<td colspan="2" rowspan="2" class="ycp-cell-left">${escYcp(act.desc)}</td>`;
        } else {
            const prevGrp = i > 0 ? (activities[i - 1].group || '').trim() : '';
            if (prevGrp !== grp) {
                // Count consecutive rows with the same group
                let spanCount = 1;
                while (i + spanCount < activities.length && (activities[i + spanCount].group || '').trim() === grp) {
                    spanCount++;
                }
                colTopicCells = `
                <td rowspan="${spanCount * 2}" class="ycp-cell-group">${escYcp(grp)}</td>
                <td rowspan="2" class="ycp-cell-left">${escYcp(act.desc)}</td>`;
            } else {
                colTopicCells = `<td rowspan="2" class="ycp-cell-left">${escYcp(act.desc)}</td>`;
            }
        }

        const respHtml = escYcp(act.resp).replace(/\s*\/\s*/g, '<br>');

        rowsHtml += `
        <tr>
            <td rowspan="2" class="ycp-col-no">${i + 1}</td>
            ${colTopicCells}
            <td rowspan="2" class="ycp-col-resp">${respHtml}</td>
            <td class="ycp-col-pg">P</td>
            ${pCells}
        </tr>
        <tr>
            <td class="ycp-col-pg">G</td>
            ${gCells}
        </tr>`;
    }

    return `<!DOCTYPE html>
<html lang="tr">
<head>
    <meta charset="UTF-8">
    <title>1.0.2 İSG Yıllık Çalışma Planı (YÇP) - ${company.name}</title>
    <style>
        @page {
            size: A4 landscape;
            margin: 6mm;
        }
        * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        html, body {
            margin: 0;
            padding: 0;
            background: #525659;
            font-family: Arial, "Helvetica Neue", Helvetica, sans-serif;
            color: #000000;
        }
        .no-print-bar {
            position: sticky;
            top: 0;
            z-index: 1000;
            padding: 8px 16px;
            background: #0f172a;
            color: white;
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 13px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        }
        .btn-action {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 6px 14px;
            background: #2563eb;
            color: white;
            font-weight: 700;
            border: none;
            border-radius: 5px;
            cursor: pointer;
            text-decoration: none;
            font-size: 12px;
            transition: all 0.15s ease;
        }
        .btn-action:hover { background: #1d4ed8; }
        .btn-download { background: #dc2626; }
        .btn-download:hover { background: #b91c1c; }
        .btn-excel { background: #15803d; }
        .btn-excel:hover { background: #166534; }

        .page-wrapper {
            margin: 15px auto;
            max-width: 285mm;
        }
        .ycp-sheet {
            width: 285mm;
            min-height: 192mm;
            background: #ffffff;
            margin: 0 auto;
            padding: 3.5mm 4mm;
            box-shadow: 0 4px 16px rgba(0,0,0,0.35);
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            overflow: hidden;
            page-break-after: auto;
            page-break-inside: avoid;
        }

        /* Antet Table (Excel A3:Q4) */
        .ycp-antet-table {
            width: 100%;
            border-collapse: collapse;
            border: 1.5px solid #000000;
            margin-bottom: 2px;
        }
        .ycp-antet-title {
            padding: 4px 8px;
            text-align: center;
            vertical-align: middle;
            border: 1.5px solid #000000;
        }
        .ycp-comp-name {
            font-size: 8.5pt;
            font-weight: bold;
            color: #000000;
            text-transform: uppercase;
            font-family: Arial, sans-serif;
            line-height: 1.15;
            margin-bottom: 1px;
        }
        .ycp-doc-title {
            font-size: 16pt;
            font-weight: bold;
            color: #0070C0;
            font-family: Arial, sans-serif;
            letter-spacing: 0.5px;
            line-height: 1.12;
        }
        .ycp-doc-sub {
            font-size: 7.5pt;
            font-weight: bold;
            color: #000000;
            font-family: Arial, sans-serif;
            margin-top: 1px;
            line-height: 1.1;
        }
        .ycp-antet-meta {
            width: 210px;
            padding: 0;
            vertical-align: middle;
            border: 1.5px solid #000000;
        }
        .ycp-meta-table {
            width: 100%;
            border-collapse: collapse;
            height: 100%;
        }
        .ycp-meta-table td {
            padding: 2.5px 6px;
            font-size: 8.5pt;
            font-weight: bold;
            font-family: Arial, sans-serif;
        }
        .ycp-meta-lbl {
            text-align: right;
            width: 55%;
            color: #000;
            border-bottom: 1px solid #000;
        }
        .ycp-meta-val {
            text-align: center;
            width: 45%;
            color: #000;
            border-left: 1px solid #000;
            border-bottom: 1px solid #000;
        }
        .ycp-meta-table tr:last-child td {
            border-bottom: none;
        }

        /* Grid Table (Excel A5:Q39) */
        .ycp-grid-table {
            width: 100%;
            border-collapse: collapse;
            border: 1px solid #000000;
            table-layout: fixed;
            font-family: Arial, sans-serif;
        }
        .ycp-grid-table th {
            background: #D9D9D9;
            color: #000000;
            font-weight: bold;
            font-size: 7.5pt;
            text-align: center;
            vertical-align: middle;
            border: 1px solid #000000;
            padding: 1.5px 1px;
            line-height: 1.1;
        }
        .ycp-grid-table td {
            border: 1px solid #000000;
            padding: ${ycpCellPad};
            line-height: ${ycpLineHeight};
            vertical-align: middle;
            font-size: ${ycpCellFont};
            word-wrap: break-word;
            overflow-wrap: break-word;
        }
        .ycp-col-no {
            width: 2.5%;
            background: #D9D9D9;
            font-weight: bold;
            text-align: center;
            font-size: 7pt;
        }
        .ycp-cell-group {
            width: 10.5%;
            font-weight: bold;
            text-align: center;
            font-size: ${ycpCellFont};
        }
        .ycp-cell-left {
            width: 28%;
            text-align: left;
            font-size: ${ycpCellFont};
            padding-left: 3px !important;
        }
        .ycp-col-resp {
            width: 8.5%;
            text-align: center;
            font-size: 6.4pt;
            line-height: 1.08;
        }
        .ycp-col-pg {
            width: 2.5%;
            text-align: center;
            font-weight: bold;
            font-size: 7pt;
        }
        .ycp-month-col {
            width: 4%;
        }
        .ycp-plan-cell {
            background: #808080 !important;
            color: #FFFFFF !important;
            font-weight: bold;
            text-align: center;
            font-size: 7.5pt;
        }
        .ycp-empty-cell {
            background: #FFFFFF;
        }

        /* Footnote */
        .ycp-footnote {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 6.8pt;
            color: #333333;
            font-family: Arial, sans-serif;
            padding: 1px 2px;
            margin: 1px 0;
        }

        /* Signatures Table (Excel A40:Q43) */
        .ycp-sig-table {
            width: 100%;
            border-collapse: collapse;
            border: 1px solid #000000;
            font-family: Arial, sans-serif;
            flex-shrink: 0;
            margin-top: auto;
            page-break-inside: avoid;
        }
        .ycp-sig-header {
            background: #D9D9D9;
            color: #000000;
            font-weight: bold;
            font-size: 8pt;
            text-align: center;
            border: 1px solid #000000;
            padding: 2px 4px;
        }
        .ycp-sig-box {
            width: 33.333%;
            border: 1px solid #000000;
            text-align: center;
            vertical-align: top;
            padding: 4px 6px 6px 6px;
            font-size: 7.5pt;
            background: #ffffff;
        }
        .ycp-sig-title {
            font-weight: bold;
            font-size: 7.5pt;
            color: #000;
        }
        .ycp-sig-name {
            font-weight: bold;
            font-size: 8pt;
            color: #000;
            margin-top: 1px;
        }
        .ycp-sig-cert {
            font-size: 7pt;
            color: #333;
        }
        .ycp-sig-space {
            height: 15px;
        }
        .ycp-sig-line {
            font-size: 7pt;
            border-top: 1px dashed #666;
            width: 110px;
            margin: 0 auto;
            padding-top: 2px;
        }

        @media print {
            html, body {
                width: 100% !important;
                height: auto !important;
                background: white !important;
                margin: 0 !important;
                padding: 0 !important;
            }
            .no-print-bar {
                display: none !important;
            }
            .page-wrapper {
                margin: 0 !important;
                max-width: 100% !important;
                width: 100% !important;
            }
            .ycp-sheet {
                width: 100% !important;
                max-width: 100% !important;
                height: 192mm !important;
                min-height: 192mm !important;
                max-height: 192mm !important;
                margin: 0 !important;
                padding: 0 !important;
                border: none !important;
                box-shadow: none !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
                overflow: hidden !important;
                page-break-after: auto !important;
                page-break-inside: avoid !important;
            }
        }
    </style>
</head>
<body>
    <div class="no-print-bar">
        <div style="display:flex; align-items:center; gap:10px;">
            <span style="font-weight:900; font-size:14px; color:#38bdf8;">📋 1.0.2 YÇP</span>
            <span>İş Sağlığı ve Güvenliği Yıllık Çalışma Planı (Excel Master Tasarımı) - <strong>${company.name}</strong></span>
            <span style="background:#1e293b; padding:2px 8px; border-radius:4px; font-size:11px; border:1px solid #334155;">
                ${isKurulRequired ? 'İSG Kurulu Zorunlu (50+)' : 'İSG Kurulu Muaf (&lt;50)'}
            </span>
        </div>
        <div style="display:flex; gap:8px;">
            <button onclick="window.print()" class="btn-action">🖨️ Önizle / Yazdır</button>
            <a href="/api/companies/${company.id}/reports/ycp-download-pdf" class="btn-action btn-download">📄 PDF İndir</a>
            <a href="/api/companies/${company.id}/export/ycp-excel" class="btn-action btn-excel">📊 Excel İndir (.xlsx)</a>
        </div>
    </div>

    <div class="page-wrapper">
        <div class="ycp-sheet">
            <!-- 1. Antet (Excel A3:Q4) -->
            <table class="ycp-antet-table">
                <tr>
                    <td class="ycp-antet-title">
                        <div class="ycp-comp-name">${company.name}</div>
                        <div class="ycp-doc-title">YILLIK ÇALIŞMA PLANI</div>
                        <div class="ycp-doc-sub">${year} YILI &nbsp;( ${naceStr} / ${sgkStr} )</div>
                    </td>
                    <td class="ycp-antet-meta">
                        <table class="ycp-meta-table">
                            <tr>
                                <td class="ycp-meta-lbl">YAYIN TARİHİ:</td>
                                <td class="ycp-meta-val">${dateStr}</td>
                            </tr>
                            <tr>
                                <td class="ycp-meta-lbl">REVİZYON NO:</td>
                                <td class="ycp-meta-val">${revNo}</td>
                            </tr>
                        </table>
                    </td>
                </tr>
            </table>

            <!-- 2. Grid Table (Excel A5:Q39) -->
            <table class="ycp-grid-table">
                <thead>
                    <tr>
                        <th style="width:2.5%;">NO</th>
                        <th colspan="2" style="width:38.5%;">KONU</th>
                        <th style="width:8.5%;">Sorumlu</th>
                        <th style="width:2.5%;">P/G</th>
                        ${months.map(m => `<th class="ycp-month-col">${m}</th>`).join('')}
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>

            <!-- 3. Footnote -->
            <div class="ycp-footnote">
                <div>* <strong>P:</strong> Planlanan Çalışmaları, <strong>G:</strong> Gerçekleşen Faaliyetleri ifade eder. Sözleşme başlangıç tarihi: <strong>${dateStr}</strong></div>
                <div>${isKurulRequired ? 'İSG Kurulu: 50 ve üzeri çalışan - Kurul Aktif' : 'İSG Kurulu: 50\'nin altında çalışan - Kuruldan Muaf (Plan dışı)'}</div>
            </div>

            <!-- 4. Signatures (Excel A40:Q43) -->
            <table class="ycp-sig-table">
                <tr>
                    <th colspan="2" class="ycp-sig-header" style="width:66.666%;">HAZIRLAYANLAR</th>
                    <th class="ycp-sig-header" style="width:33.334%;">ONAY</th>
                </tr>
                <tr>
                    <td class="ycp-sig-box">
                        <div class="ycp-sig-title">İş Güvenliği Uzmanı</div>
                        <div class="ycp-sig-name">${specialistName}</div>
                        <div class="ycp-sig-cert">${specCert}</div>
                        <div class="ycp-sig-space"></div>
                        <div class="ycp-sig-line">İmza</div>
                    </td>
                    <td class="ycp-sig-box">
                        <div class="ycp-sig-title">İşyeri Hekimi</div>
                        <div class="ycp-sig-name">${docName}</div>
                        <div class="ycp-sig-cert">${docCert}</div>
                        <div class="ycp-sig-space"></div>
                        <div class="ycp-sig-line">İmza</div>
                    </td>
                    <td class="ycp-sig-box">
                        ${isEmployerSameAsCompany ? `
                        <div class="ycp-sig-title">İşveren / İşveren Vekili</div>
                        <div class="ycp-sig-name">${employerName}</div>
                        ` : `
                        <div class="ycp-sig-title">${company.name}</div>
                        <div class="ycp-sig-title" style="margin-top:1px;">İşveren / İşveren Vekili</div>
                        <div class="ycp-sig-name">${employerName}</div>
                        `}
                        <div class="ycp-sig-space"></div>
                        <div class="ycp-sig-line">Kaşe / İmza</div>
                    </td>
                </tr>
            </table>
        </div>
    </div>

    ${autoPrint ? `
    <script>
        window.addEventListener('load', function() {
            setTimeout(function() { window.print(); }, 500);
        });
    </script>` : ''}
</body>
</html>`;
}

// -------------------------------------------------------------
// 1.02 YEP RAPOR OLUŞTURUCU (İSG YILLIK EĞİTİM PLANI - EXCEL 1.02 YEP BİREBİR TASARIM)
// -------------------------------------------------------------
function generateYepReport(company, db, autoPrint = false) {
    const rawDate = (company.revision_date && String(company.revision_date).trim())
        ? String(company.revision_date).trim()
        : (company.rd_realization_date || company.contract_date || new Date().toLocaleDateString('tr-TR'));
    let dateStr = rawDate;
    let year = 2026;
    if (rawDate && rawDate.includes('.')) {
        const parts = rawDate.split('.');
        if (parts.length === 3) year = parseInt(parts[2], 10) || 2026;
    } else if (rawDate && rawDate.includes('-')) {
        const parts = rawDate.split('-');
        if (parts.length === 3) {
            year = parseInt(parts[0], 10) || 2026;
            dateStr = `${parts[2]}.${parts[1]}.${parts[0]}`;
        }
    }

    const revNo = company.revision_no || '00';
    const hz = (company.hazard_class || 'Çok Tehlikeli').trim();
    const isAzTehlikeli = hz.toLowerCase().includes('az');
    const isCokTehlikeli = !isAzTehlikeli && (hz.toLowerCase().includes('çok') || hz.toLowerCase().includes('cok'));
    const isTehlikeli = !isAzTehlikeli && !isCokTehlikeli;

    const hazardBadgeShort = isCokTehlikeli ? 'ÇT' : (isTehlikeli ? 'T' : 'AT');
    const hzClassCss = isCokTehlikeli ? 'cok-tehlikeli' : (isTehlikeli ? 'tehlikeli' : 'az-tehlikeli');
    const empCount = parseInt(company.employee_count_total, 10) || 0;

    const rawSpecName = String(company.specialist_name || '').trim();
    const rawDocName = String(company.doctor_name || '').trim();
    const specialistName = rawSpecName || 'İş Güvenliği Uzmanı';
    const docName = rawDocName || 'İşyeri Hekimi';
    const specCert = rawSpecName ? formatYcpCert(company.specialist_cert_no || YCP_SPEC_CERT_MAP[rawSpecName] || '', 'İGU') : '';
    const docCert = rawDocName ? formatYcpCert(company.doctor_cert_no || YCP_DOC_CERT_MAP[rawDocName] || '', 'İH') : '';
    const employerName = String(company.employer_name || '').trim() || company.name || 'İşveren / İşveren Vekili';
    const naceOrSgk = company.nace_code ? (company.nace_code + (company.sgk_sicil_no ? ' / ' + company.sgk_sicil_no : '')) : (company.sgk_sicil_no || '-');

    // 1- TEMEL EĞİTİM (Excel Sheet 1.02 YEP Birebir)
    let t1 = [
        { code: 'a)', title: 'Çalışma mevzuatı ile ilgili bilgiler', dk: isCokTehlikeli ? 30 : 15, aim: 'Çalışan personelin haklarını bilmelerini sağlamak.' },
        { code: 'b)', title: 'Çalışanların yasal hak ve sorumlulukları', dk: isCokTehlikeli ? 20 : 10, aim: 'Çalışanların hak ve sorumluluklarını öğrenmelerini sağlamak.' },
        { code: 'c)', title: 'İşyeri temizliği ve düzeni (İş Hijyeni)', dk: isCokTehlikeli ? 20 : 10, aim: 'İş hijyeni konusunda bilgilendirilmelerini sağlamak.' },
        { code: 'ç)', title: 'İş kazası ve meslek hastalığından doğan hukuki sonuçlar', dk: isCokTehlikeli ? 20 : 10, aim: 'Çalışanların İş kazası ve meslek hastalığından doğan hukuki sonuçları öğrenmelerini sağlamak.' }
    ];

    // 2- SAĞLIK KONULARI (Excel Sheet 1.02 YEP Birebir)
    let s2 = [
        { code: 'a)', title: 'Meslek hastalıklarının sebepleri', dk: isAzTehlikeli ? 20 : 30, aim: 'Çalışanlara yaptığı işin niteliğinden dolayı oluşabilecek bedensel veya ruhsal hastalıklar hakkında bilgilendirmek.' },
        { code: 'b)', title: 'Hastalıktan korunma prensipleri ve korunma tekniklerinin uygulanması', dk: isAzTehlikeli ? 15 : 30, aim: 'Çalışanların bulaşıcı hastalıklar ve iş hijyeni hakkında bilgilendirmek.' },
        { code: 'c)', title: 'Biyolojik ve psikososyal risk etmenleri', dk: 15, aim: 'Çalışan personelin bu tarz maruziyetlerin engellenmesine dair bilgilendirilmesi.' },
        { code: 'ç)', title: 'İlk yardım', dk: isAzTehlikeli ? 20 : 30, aim: 'Çalışanlara etkili ve doğru yöntemler hakkında bilgilendirmek.' },
        { code: 'd)', title: 'Bağımlılık yapıcı maddelerin zararları ve teknoloji bağımlılığı', dk: isAzTehlikeli ? 20 : 30, aim: 'Çalışanlara tütün mamüllerinin kullanımının, maddelerin ve teknoloji bağımlılığının zararları hakkında bilinçlendirmek.' }
    ];

    // 3- TEKNİK KONULAR (Excel Sheet 1.02 YEP Birebir 12 Konu)
    let tek1 = [
        { code: 'a)', title: 'Kimyasal, fiziksel ve ergonomik risk etmenleri', dk: isCokTehlikeli ? 20 : (isTehlikeli ? 15 : 5), aim: 'Risklerin maruziyetlerine karşı bilinçlendirme.' },
        { code: 'b)', title: 'Elle kaldırma ve taşıma', dk: isCokTehlikeli ? 20 : (isTehlikeli ? 15 : 5), aim: 'Çalışanların taşıma, kaldırma ve ergonomik risk etmenlerinden korunmasını sağlamak.' },
        { code: 'c)', title: 'Parlama ve patlama', dk: isCokTehlikeli ? 20 : (isTehlikeli ? 10 : 0), aim: 'Parlama, patlama, yangın gibi durumlarda çalışan personelin ne yapması gerektiğine dair bilgilendirmek.' },
        { code: 'ç)', title: 'Yangın ve yangından korunma', dk: isCokTehlikeli ? 20 : 10, aim: 'Çalışanların güvenli çalışmalarını sağlamak, iş kazalarından korunmalarını sağlamak.' },
        { code: 'd)', title: 'İş ekipmanlarının güvenli kullanımı', dk: isCokTehlikeli ? 35 : (isTehlikeli ? 15 : 0), aim: 'Ekranlı araçla çalışan personelin doğru çalışma yönteminin yaygınlaştırılması.' },
        { code: 'e)', title: 'Ekranlı araçlarla çalışma', dk: isCokTehlikeli ? 20 : 10, aim: 'İşyerlerinde elektrikle çalışmalarda ortaya çıkan riskler hakkında bilgi sahibi olmalarına.' }
    ];

    let tek2 = [
        { code: 'f)', title: 'Elektrik, tehlikeleri, riskleri ve önlemleri', dk: isCokTehlikeli ? 30 : (isTehlikeli ? 20 : 10), aim: 'İş kazaları, sebepleri ve korunma yöntemleri hakkında bilgilendirmek.' },
        { code: 'g)', title: 'İş kazalarının sebepleri ve korunma prensipleri ile tekniklerinin uygulanması', dk: isCokTehlikeli ? 20 : (isTehlikeli ? 15 : 10), aim: 'Karşılaştıkları sağlık ve güvenlik işaretlerinin ne anlama geldiğini bilmelerini sağlamak.' },
        { code: 'ğ)', title: 'Sağlık ve güvenlik işaretleri', dk: isCokTehlikeli ? 25 : (isTehlikeli ? 15 : 10), aim: 'Çalışanların kişisel koruyucu donanımlarını doğru kullanımlarını sağlamak.' },
        { code: 'h)', title: 'Kişisel koruyucu donanım kullanımı', dk: isCokTehlikeli ? 20 : (isTehlikeli ? 15 : 10), aim: 'Çalışanların temel iş sağlığı ve güvenliği, kkd kullanımı ve yasal haklar konusunda bilgilenmesini sağlamak.' },
        { code: 'ı)', title: 'İş sağlığı ve güvenliği genel kuralları ve güvenlik kültürü', dk: isCokTehlikeli ? 15 : 10, aim: 'Çalışanların temel İSG kültürü ve güvenli çalışma bilincini oturtmak.' },
        { code: 'i)', title: 'Acil durumlar, tahliye ve kurtarma', dk: isCokTehlikeli ? 25 : (isTehlikeli ? 15 : 10), aim: 'Acil durumlarda paniksiz tahliye ve kurtarma sürecini yönetmek.' }
    ];

    // 4- İŞE ÖZGÜ RİSKLER (Excel Rows 37-58 Birebir)
    let ozelItems = [];
    if (isAzTehlikeli) {
        ozelItems = [
            { code: 'a)', title: 'İşyerinin acil durum planı, risk değerlendirmesi dokümanı', chk: '☑', dk: 25, aim: 'İşyerinin faaliyet konusuna özel ADEP ve RD dokümanı tanıtımı.' },
            { code: 'b)', title: 'Yangın Tatbikatı ve Söndürme Eğitimi', chk: '☑', dk: 25, aim: 'Yangın anında söndürme cihazı kullanımı ve acil tahliye tatbikatı.' },
            { code: 'c)', title: 'Ergonomi, Masa Başı ve Ekranlı Araç Güvenliği', chk: '☑', dk: 25, aim: 'Masa başı çalışan personelin omurga sağlığı ve duruş bozukluklarını önlemek.' },
            { code: 'ç)', title: 'Özel risk taşıyan ekipman ile çalışma', chk: '☐', dk: 0, aim: 'İşyerinde bulunan özel ekipmanların risk değerlendirmesine göre kullanımı.' },
            { code: 'd)', title: 'Kapalı ortamda çalışma', chk: '☐', dk: 0, aim: 'Kısıtlı ve kapalı alanlara giriş kuralları.' },
            { code: 'e)', title: 'Sektöre özgü diğer benzeri konular ve saha riskleri', chk: '☑', dk: 60, aim: 'İşyerinin faaliyet konusuna özel spesifik riskler ve önlemler.' }
        ];
    } else {
        ozelItems = [
            { code: 'a)', title: 'İşyerinin acil durum planı, risk değerlendirmesi dokümanı', chk: '☑', dk: 25, aim: 'İşyerine özel ADEP ve RD dokümanı tanıtımı.' },
            { code: 'b)', title: 'Patlamadan korunma dokümanı', chk: '☑', dk: 25, aim: 'Patlayıcı ortamların sınıflandırılması ve tedbirleri.' },
            { code: 'c)', title: 'Yüksekte çalışma', chk: '☑', dk: isCokTehlikeli ? 270 : 135, aim: 'Yüksekte güvenli çalışma ve emniyet kemeri disiplini.' },
            { code: 'ç)', title: 'Kapalı ortamda çalışma', chk: '☑', dk: isCokTehlikeli ? 90 : 45, aim: 'Kapalı alan giriş prosedürleri ve gaz ölçümü.' },
            { code: 'd)', title: 'Yangın Tatbikatı ve Söndürme Eğitimi', chk: '☑', dk: isCokTehlikeli ? 25 : 20, aim: 'Yangın anında söndürme cihazı kullanımı tatbikatı.' },
            { code: 'e)', title: 'Radyasyon riskinin bulunduğu ortamlarda çalışma', chk: '☑', dk: isCokTehlikeli ? 20 : 15, aim: 'İyonlaştırıcı ve iyonlaştırıcı olmayan radyasyon tedbirleri.' },
            { code: 'f)', title: 'Kaynakla çalışma', chk: '☑', dk: isCokTehlikeli ? 20 : 15, aim: 'Sıcak iş izin sistemi ve kaynak güvenliği.' },
            { code: 'g)', title: 'Özel risk taşıyan ekipman ile çalışma', chk: '☑', dk: isCokTehlikeli ? 20 : 15, aim: 'Pres, kule vinç vb. riskli ekipman operasyonları.' },
            { code: 'ğ)', title: 'Kanserojen veya mutajen maddelerle çalışma', chk: '☑', dk: isCokTehlikeli ? 20 : 15, aim: 'Kimyasal maruziyet sınırları ve havalandırma.' },
            { code: 'h)', title: 'Kimyasal veya biyolojik etkenlerle çalışma', chk: '☑', dk: isCokTehlikeli ? 20 : 15, aim: 'MSDS formlarının okunması ve kimyasal saklama.' },
            { code: 'ı)', title: 'Sektöre özgü diğer benzeri konular ve saha riskleri', chk: '☑', dk: isCokTehlikeli ? 50 : 35, aim: 'İşyerinin faaliyet konusuna özel spesifik riskler.' }
        ];
    }

    let customTotalDersSaati = null;
    if (company.yep_custom_data) {
        try {
            const parsed = JSON.parse(company.yep_custom_data);
            const normalize = (x, i) => ({
                code: x.code || `${i + 1})`,
                title: x.title || x.topic || '',
                topic: x.topic || x.title || '',
                chk: x.chk || '☑',
                dk: parseInt(x.dk) || 0,
                aim: x.aim || x.target || ''
            });
            if (Array.isArray(parsed.t1) && parsed.t1.length > 0) t1 = parsed.t1.map(normalize);
            if (Array.isArray(parsed.s2) && parsed.s2.length > 0) s2 = parsed.s2.map(normalize);
            if (Array.isArray(parsed.tek1) && parsed.tek1.length > 0) tek1 = parsed.tek1.map(normalize);
            if (Array.isArray(parsed.tek2) && parsed.tek2.length > 0) tek2 = parsed.tek2.map(normalize);
            if (Array.isArray(parsed.ozelItems) && parsed.ozelItems.length > 0) ozelItems = parsed.ozelItems.map(normalize);
            if (parsed.totalDersSaati) customTotalDersSaati = parsed.totalDersSaati;
        } catch (e) {
            console.error('Error parsing yep_custom_data:', e);
        }
    }

    const tekAll = [...tek1, ...tek2];

    const sumT1 = t1.reduce((s, x) => s + (parseInt(x.dk) || 0), 0);
    const hourT1 = Math.max(1, Math.round(sumT1 / 45));

    const sumS2 = s2.reduce((s, x) => s + (parseInt(x.dk) || 0), 0);
    const hourS2 = Math.max(1, Math.round(sumS2 / 45));

    const sumTek = tekAll.reduce((s, x) => s + (parseInt(x.dk) || 0), 0);
    const hourTek = Math.max(1, Math.round(sumTek / 45));

    const sumOzel = ozelItems.reduce((s, x) => s + (parseInt(x.dk) || 0), 0);
    const hourOzel = Math.max(1, Math.round(sumOzel / 45));

    const totalDersSaati = customTotalDersSaati || (hourT1 + hourS2 + hourTek + hourOzel);

    const ilkyardimQuota = isCokTehlikeli ? Math.max(1, Math.ceil(empCount / 10)) : (isTehlikeli ? Math.max(1, Math.ceil(empCount / 15)) : Math.max(1, Math.ceil(empCount / 20)));
    const yanginQuota = isCokTehlikeli ? Math.max(1, Math.ceil(empCount / 30)) : (isTehlikeli ? Math.max(1, Math.ceil(empCount / 40)) : Math.max(1, Math.ceil(empCount / 50)));

    const months = ['OCAK', 'ŞUBAT', 'MART', 'NİSAN', 'MAYIS', 'HAZİRAN', 'TEMMUZ', 'AĞUSTOS', 'EYLÜL', 'EKİM', 'KASIM', 'ARALIK'];

    return `<!DOCTYPE html>
<html lang="tr">
<head>
    <meta charset="UTF-8">
    <title>1.02 İSG Yıllık Eğitim Planı (YEP) - ${company.name}</title>
    <style>
        @page {
            size: A4 landscape;
            margin: 6mm;
        }
        * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        html, body {
            margin: 0;
            padding: 0;
            background: #525659;
            font-family: Arial, Calibri, "Segoe UI", sans-serif;
            color: #000000;
        }
        .no-print-bar {
            position: sticky;
            top: 0;
            z-index: 1000;
            padding: 8px 18px;
            background: #0f172a;
            color: white;
            display: flex;
            justify-content: space-between;
            align-items: center;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            font-size: 13px;
        }
        .btn-action {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 6px 14px;
            background: #2563eb;
            color: white;
            font-weight: 700;
            border: none;
            border-radius: 5px;
            cursor: pointer;
            text-decoration: none;
            font-size: 12px;
            transition: all 0.15s ease;
        }
        .btn-action:hover { background: #1d4ed8; }
        .btn-download { background: #dc2626; }
        .btn-download:hover { background: #b91c1c; }

        .page-wrapper {
            margin: 15px auto;
            max-width: 285mm;
        }
        .yep-page {
            width: 285mm;
            min-height: 192mm;
            background: #ffffff;
            margin: 0 auto 20px auto;
            padding: 4mm;
            box-shadow: 0 4px 16px rgba(0,0,0,0.35);
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            overflow: hidden;
            page-break-after: always;
            page-break-inside: avoid;
        }
        .yep-page:last-child,
        .yep-page:last-of-type {
            page-break-after: auto;
            break-after: auto;
        }

        /* EXACT EXCEL ANTET TABLE */
        .yep-antet-table {
            width: 100%;
            border-collapse: collapse;
            border: 1.5px solid #000000;
            margin-bottom: 0px;
        }
        .yep-antet-table td {
            border: 1px solid #000000;
            padding: 2.5px 4px;
        }
        .yep-antet-title {
            text-align: center;
            vertical-align: middle;
            width: 72%;
            background: #ffffff;
        }
        .yep-comp-title {
            font-size: 10.5pt;
            font-weight: bold;
            color: #0070c0;
            text-transform: uppercase;
            letter-spacing: 0.3px;
            line-height: 1.15;
        }
        .yep-doc-title {
            font-size: 9pt;
            font-weight: bold;
            color: #0070c0;
            margin-top: 1px;
            line-height: 1.15;
        }
        .yep-meta-lbl {
            font-size: 8pt;
            font-weight: bold;
            text-align: right;
            width: 14%;
            background: #ffffff;
            color: #000000;
            padding-right: 6px !important;
        }
        .yep-meta-val {
            font-size: 8pt;
            text-align: center;
            width: 14%;
            background: #ffffff;
            font-weight: bold;
        }

        .yep-antet-hz-table {
            width: 100%;
            border-collapse: collapse;
            border: 1.5px solid #000000;
            border-top: none;
            margin-bottom: 3px;
        }
        .yep-antet-hz-table td {
            border: 1px solid #000000;
            padding: 2px 4px;
        }
        .yep-hz-hdr {
            font-size: 8.5pt;
            font-weight: bold;
            text-align: center;
            background: #f2f2f2;
            width: 140px;
        }
        .yep-hz-badge {
            font-size: 8.5pt;
            font-weight: bold;
            text-align: center;
            background: #ffffff;
            width: 55px;
        }
        .yep-hz-note {
            font-size: 7.5pt;
            text-align: left;
            padding-left: 8px !important;
            vertical-align: middle;
            color: #000000;
            background: #ffffff;
        }
        .yep-hz-class {
            font-size: 8.5pt;
            font-weight: bold;
            text-align: center;
            color: #ffffff;
            width: 140px;
        }
        .yep-hz-class.cok-tehlikeli { background: #dc2626 !important; }
        .yep-hz-class.tehlikeli { background: #d97706 !important; }
        .yep-hz-class.az-tehlikeli { background: #16a34a !important; }

        .yep-hz-hours {
            font-size: 9.5pt;
            font-weight: bold;
            text-align: center;
            background: #ffffff;
            color: #000000;
            width: 55px;
        }

        /* MAIN TOPICS TABLE (EXCEL CLONE) */
        .yep-grid-table {
            width: 100%;
            border-collapse: collapse;
            border: 1.5px solid #000000;
            table-layout: fixed;
            font-size: 7.2pt;
        }
        .yep-grid-table th {
            background: #d9d9d9;
            color: #000000;
            font-weight: bold;
            text-align: center;
            vertical-align: middle;
            padding: 2.5px 2px;
            border: 1px solid #000000;
            line-height: 1.1;
        }
        .yep-grid-table td {
            border: 1px solid #000000;
            padding: 1.2px 3px;
            line-height: 1.1;
            vertical-align: middle;
        }

        .sec-banner {
            background: #d9d9d9 !important;
            color: #000000 !important;
            font-weight: bold !important;
            font-size: 7.6pt !important;
            padding: 2px 5px !important;
            text-align: left !important;
            border-top: 1.5px solid #000000 !important;
            border-bottom: 1px solid #000000 !important;
        }

        .c-no { width: 20px; text-align: center; font-weight: bold; }
        .c-topic { width: 285px; text-align: left; }
        .c-date { width: 80px; text-align: center; font-size: 7pt; }
        .c-dk { width: 34px; text-align: center; font-weight: bold; }
        .c-h { width: 34px; text-align: center; font-weight: bold; background: #ffffff; }
        .c-group { width: 105px; text-align: center; font-size: 7pt; }
        .c-aim { text-align: left; font-size: 6.8pt; color: #1e293b; }

        /* 12-MONTH CALENDAR GRID */
        .yep-cal-table {
            width: 100%;
            border-collapse: collapse;
            border: 1.5px solid #000000;
            margin: 2px 0;
            font-size: 7pt;
            table-layout: fixed;
        }
        .yep-cal-table th {
            background: #d9d9d9;
            color: #000000;
            font-weight: bold;
            text-align: center;
            padding: 2px;
            border: 1px solid #000000;
        }
        .yep-cal-table td {
            border: 1px solid #000000;
            text-align: center;
            padding: 1.8px;
            font-weight: bold;
        }

        /* SECTION 6 SPECIAL TABLE */
        .yep-sec6-table {
            width: 100%;
            border-collapse: collapse;
            border: 1.5px solid #000000;
            font-size: 6.8pt;
            table-layout: fixed;
        }
        .yep-sec6-table th {
            background: #d9d9d9;
            color: #000000;
            font-weight: bold;
            text-align: center;
            padding: 2px;
            border: 1px solid #000000;
        }
        .yep-sec6-table td {
            border: 1px solid #000000;
            padding: 1.2px 3px;
            line-height: 1.1;
            vertical-align: middle;
        }

        /* SIGNATURES TABLE (EXCEL CLONE) */
        .yep-sig-table {
            width: 100%;
            border-collapse: collapse;
            border: 1.5px solid #000000;
            margin-top: 2px;
            table-layout: fixed;
        }
        .yep-sig-cell {
            width: 33.333%;
            border: 1px solid #000000;
            padding: 2.5px 6px;
            text-align: center;
            vertical-align: top;
            background: #ffffff;
            font-size: 7.2pt;
        }
        .sig-role {
            font-weight: bold;
            font-size: 7.5pt;
            color: #000000;
            margin-bottom: 1px;
        }
        .sig-name {
            font-weight: bold;
            font-size: 8pt;
            color: #000000;
        }
        .sig-sub {
            font-size: 6.5pt;
            color: #334155;
            margin-top: 0.5px;
        }
        .sig-space {
            height: 16px;
        }
        .sig-foot {
            font-size: 6.5pt;
            color: #475569;
            border-top: 1px dashed #64748b;
            width: 110px;
            margin: 0 auto;
            padding-top: 1px;
        }

        @media print {
            html, body { width: 100% !important; height: auto !important; background: white !important; margin: 0 !important; padding: 0 !important; }
            .no-print-bar { display: none !important; }
            .page-wrapper { margin: 0 !important; max-width: 100% !important; width: 100% !important; }
            .yep-page {
                width: 100% !important;
                max-width: 100% !important;
                height: 192mm !important;
                min-height: 192mm !important;
                max-height: 192mm !important;
                margin: 0 !important;
                padding: 0 !important;
                border: none !important;
                box-shadow: none !important;
                overflow: hidden !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
                page-break-after: always !important;
                break-after: page !important;
                page-break-inside: avoid !important;
            }
            .yep-page:last-child,
            .yep-page:last-of-type {
                page-break-after: auto !important;
                break-after: auto !important;
            }
        }
    </style>
</head>
<body>
    <div class="no-print-bar">
        <div style="display:flex; align-items:center; gap:10px;">
            <span style="font-weight:900; font-size:14px; color:#38bdf8;">📋 1.02 YEP</span>
            <span>İş Sağlığı ve Güvenliği Yıllık Eğitim Planı (Excel Tasarımı) - <strong>${company.name}</strong></span>
            <span style="background:${isCokTehlikeli ? '#dc2626' : (isTehlikeli ? '#d97706' : '#16a34a')}; color:white; font-weight:900; padding:2px 8px; border-radius:4px; font-size:11px;">${hz} (${hazardBadgeShort})</span>
        </div>
        <div style="display:flex; gap:8px;">
            <button onclick="window.print()" class="btn-action">🖨️ Önizle / Yazdır</button>
            <a href="/api/companies/${company.id}/reports/yep-download-pdf" class="btn-action btn-download">📄 PDF İndir</a>
        </div>
    </div>

    <div class="page-wrapper">
        <!-- SAYFA 1: 1- TEMEL EĞİTİM, 2- SAĞLIK KONULARI, 3- TEKNİK KONULAR -->
        <div class="yep-page">
            <!-- ANTET -->
            <table class="yep-antet-table">
                <tr>
                    <td rowspan="2" class="yep-antet-title">
                        <div class="yep-comp-title">${company.name}</div>
                        <div class="yep-doc-title">${year} YILI İSG YILLIK EĞİTİM PLANI &nbsp; ( ${naceOrSgk} )</div>
                    </td>
                    <td class="yep-meta-lbl">YAYIN TARİHİ:</td>
                    <td class="yep-meta-val">${dateStr}</td>
                </tr>
                <tr>
                    <td class="yep-meta-lbl">REVİZYON NO:</td>
                    <td class="yep-meta-val">${revNo}</td>
                </tr>
            </table>
            <table class="yep-antet-hz-table">
                <tr>
                    <td class="yep-hz-hdr">Tehlike Sınıfı</td>
                    <td class="yep-hz-badge">${hazardBadgeShort}</td>
                    <td rowspan="2" class="yep-hz-note">
                        Çalışanların işe giriş Temel Eğitim / yenileme saatleri firmaların tehlike sınıflarına göre belirlenmektedir.
                    </td>
                </tr>
                <tr>
                    <td class="yep-hz-class ${hzClassCss}">${hz}</td>
                    <td class="yep-hz-hours">${totalDersSaati}</td>
                </tr>
            </table>

            <!-- TABLE 1: TEMEL + SAĞLIK + TEKNİK KONULAR -->
            <table class="yep-grid-table">
                <thead>
                    <tr>
                        <th rowspan="2" style="width: 20px;">NO</th>
                        <th rowspan="2" style="width: 285px;">EĞİTİM KONULARI</th>
                        <th rowspan="2" style="width: 80px;">EĞİTİM TARİHİ</th>
                        <th colspan="2" style="width: 68px;">EĞİTİM SÜRESİ</th>
                        <th rowspan="2" style="width: 105px;">EĞİTİME KATILANLAR</th>
                        <th rowspan="2">EĞİTİMİN HEDEF VE AMACI</th>
                    </tr>
                    <tr>
                        <th style="width: 34px; font-size: 6.8pt;">( dk. )</th>
                        <th style="width: 34px; font-size: 6.8pt;">( h )</th>
                    </tr>
                </thead>
                <tbody>
                    <!-- 1- TEMEL EĞİTİM -->
                    <tr><td colspan="7" class="sec-banner">1- TEMEL EĞİTİM ( Her işe girişte -İş başı tarihine göre 3 ay içerisinde tamamlanır. )</td></tr>
                    ${t1.map((item, i) => `
                    <tr>
                        <td class="c-no">${item.code}</td>
                        <td class="c-topic">${item.title}</td>
                        <td class="c-date">Her İşe Girişte</td>
                        <td class="c-dk">${item.dk}</td>
                        ${i === 0 ? `<td rowspan="${t1.length}" class="c-h">${hourT1}</td>` : ''}
                        <td class="c-group">Tüm Çalışan Personel</td>
                        <td class="c-aim">${item.aim}</td>
                    </tr>`).join('')}

                    <!-- 2- SAĞLIK KONULARI -->
                    <tr><td colspan="7" class="sec-banner">2- SAĞLIK KONULARI</td></tr>
                    ${s2.map((item, i) => `
                    <tr>
                        <td class="c-no">${item.code}</td>
                        <td class="c-topic">${item.title}</td>
                        <td class="c-date">Her İşe Girişte</td>
                        <td class="c-dk">${item.dk}</td>
                        ${i === 0 ? `<td rowspan="${s2.length}" class="c-h">${hourS2}</td>` : ''}
                        <td class="c-group">Tüm Çalışan Personel</td>
                        <td class="c-aim">${item.aim}</td>
                    </tr>`).join('')}

                    <!-- 3- TEKNİK KONULAR -->
                    <tr><td colspan="7" class="sec-banner">3- TEKNİK KONULAR</td></tr>
                    ${tekAll.map((item, i) => `
                    <tr>
                        <td class="c-no">${item.code}</td>
                        <td class="c-topic">${item.title}</td>
                        <td class="c-date">Her İşe Girişte</td>
                        <td class="c-dk">${item.dk}</td>
                        ${i === 0 ? `<td rowspan="${tekAll.length}" class="c-h">${hourTek}</td>` : ''}
                        <td class="c-group">Tüm Çalışan Personel</td>
                        <td class="c-aim">${item.aim}</td>
                    </tr>`).join('')}
                </tbody>
            </table>

            <!-- SIGNATURES PAGE 1 -->
            <table class="yep-sig-table">
                <tr>
                    <td class="yep-sig-cell">
                        <div class="sig-role">İş Güvenliği Uzmanı</div>
                        <div class="sig-name">${specialistName}</div>
                        <div class="sig-sub">${specCert}</div>
                        <div class="sig-space"></div>
                        <div class="sig-foot">İmza</div>
                    </td>
                    <td class="yep-sig-cell">
                        <div class="sig-role">İşyeri Hekimi</div>
                        <div class="sig-name">${docName}</div>
                        <div class="sig-sub">${docCert}</div>
                        <div class="sig-space"></div>
                        <div class="sig-foot">İmza</div>
                    </td>
                    <td class="yep-sig-cell">
                        <div class="sig-role">İşveren / İşveren Vekili</div>
                        <div class="sig-name">${employerName}</div>
                        <div class="sig-sub">${company.name}</div>
                        <div class="sig-space"></div>
                        <div class="sig-foot">Kaşe / İmza</div>
                    </td>
                </tr>
            </table>
        </div>

        <!-- SAYFA 2: 4- İŞE ÖZGÜ RİSKLER, 5- YENİLEME TAKVİMİ, 6- MESLEKİ EĞİTİMLER -->
        <div class="yep-page">
            <!-- REPEATED ANTET -->
            <table class="yep-antet-table">
                <tr>
                    <td rowspan="2" class="yep-antet-title">
                        <div class="yep-comp-title">${company.name}</div>
                        <div class="yep-doc-title">${year} YILI İSG YILLIK EĞİTİM PLANI &nbsp; ( İŞE ÖZGÜ RİSKLER VE MESLEKİ EĞİTİMLER )</div>
                    </td>
                    <td class="yep-meta-lbl">YAYIN TARİHİ:</td>
                    <td class="yep-meta-val">${dateStr}</td>
                </tr>
                <tr>
                    <td class="yep-meta-lbl">REVİZYON NO:</td>
                    <td class="yep-meta-val">${revNo}</td>
                </tr>
            </table>
            <table class="yep-antet-hz-table">
                <tr>
                    <td class="yep-hz-hdr">Tehlike Sınıfı</td>
                    <td class="yep-hz-badge">${hazardBadgeShort}</td>
                    <td colspan="2" rowspan="2" class="yep-hz-note">
                        Çalışanların işe giriş Temel Eğitim / yenileme saatleri firmaların tehlike sınıflarına göre belirlenmektedir.
                    </td>
                </tr>
                <tr>
                    <td class="yep-hz-class ${hzClassCss}">${hz}</td>
                    <td class="yep-hz-hours">${totalDersSaati}</td>
                </tr>
            </table>

            <!-- SECTION 4: İŞE ÖZGÜ RİSKLER TABLE -->
            <table class="yep-grid-table">
                <thead>
                    <tr>
                        <th rowspan="2" style="width: 20px;">NO</th>
                        <th rowspan="2" style="width: 285px;">EĞİTİM KONULARI</th>
                        <th rowspan="2" style="width: 80px;">EĞİTİM TARİHİ</th>
                        <th colspan="2" style="width: 68px;">EĞİTİM SÜRESİ</th>
                        <th rowspan="2" style="width: 105px;">EĞİTİME KATILANLAR</th>
                        <th rowspan="2">EĞİTİMİN HEDEF VE AMACI</th>
                    </tr>
                    <tr>
                        <th style="width: 34px; font-size: 6.8pt;">( dk. )</th>
                        <th style="width: 34px; font-size: 6.8pt;">( h )</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td colspan="7" class="sec-banner">
                            4- İşe ve işyerine özgü riskler ve risk değerlendirmesine dayalı konular (${isAzTehlikeli ? 'Az Tehlikeli Sınıf' : 'Tehlikeli veya Çok Tehlikeli Sınıf'})* / Faaliyetin Genel Tehlike ve Riskleri
                            <div style="font-weight:normal; font-size:6.5pt; font-style:italic;">*Bu bölümde eğitim konuları işyerinin tehlike sınıfı, çalışanın yaptığı iş ve faaliyete göre seçilir.</div>
                        </td>
                    </tr>
                    ${ozelItems.map((item, i) => `
                    <tr>
                        <td class="c-no">${item.code}</td>
                        <td class="c-topic">${item.chk || '☑'} ${item.title}</td>
                        <td class="c-date">Her İşe Girişte</td>
                        <td class="c-dk">${item.dk}</td>
                        ${i === 0 ? `<td rowspan="${ozelItems.length}" class="c-h">${hourOzel}</td>` : ''}
                        <td class="c-group">Tüm Çalışan Personel</td>
                        <td class="c-aim">${item.aim}</td>
                    </tr>`).join('')}
                </tbody>
            </table>

            <!-- SECTION 5: 12 AYLIK YENİLEME TAKVİMİ -->
            <div style="font-weight:bold; font-size:7.6pt; background:#d9d9d9; border:1.5px solid #000; border-bottom:none; padding:2px 5px; margin-top:2px;">
                5- TEMEL EĞİTİM ( Yenileme & Dağıtım Takvimi )
            </div>
            <table class="yep-cal-table">
                <thead>
                    <tr>
                        ${months.map(m => `<th>${m}</th>`).join('')}
                        <th style="background:#bfbfbf; width:110px;">TOPLAM SÜRE</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        ${months.map((m, i) => `<td>${(i % (isAzTehlikeli ? 3 : 2) === 0 ? '✓' : '-')}</td>`).join('')}
                        <td style="background:#f8fafc; font-weight:bold;">${totalDersSaati} Ders Saati</td>
                    </tr>
                </tbody>
            </table>

            <!-- SECTION 6: MESLEKİ EĞİTİMLER -->
            <div style="font-weight:bold; font-size:7.6pt; background:#d9d9d9; border:1.5px solid #000; border-bottom:none; padding:2px 5px; margin-top:2px;">
                6- MESLEKİ EĞİTİMLER, ZORUNLU SERTİFİKALAR VE ÖZEL YETKİNLİKLER
            </div>
            <table class="yep-sec6-table">
                <thead>
                    <tr>
                        <th style="width:20px;">NO</th>
                        <th style="width:180px;">EĞİTİM KONULARI</th>
                        <th style="width:85px;">EĞİTİM TARİHİ</th>
                        <th style="width:75px;">KİŞİ SAYISI</th>
                        <th style="width:75px;">YENİLEME PERİYODU</th>
                        <th style="width:105px;">EĞİTİME KATILANLAR</th>
                        <th>EĞİTİMİN HEDEF VE AMACI</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td style="text-align:center; font-weight:bold;">a)</td>
                        <td><strong>Sertifikalı İlk Yardımcı Eğitimi</strong></td>
                        <td style="text-align:center;">Acil Durum Ekipleri Belirlenirken</td>
                        <td style="text-align:center; font-weight:bold;">1/${isCokTehlikeli ? '10 ÇT' : (isTehlikeli ? '15 T' : '20 AT')}<br>(En az ${ilkyardimQuota} Kişi)</td>
                        <td style="text-align:center; font-weight:bold;">3 Yılda Bir</td>
                        <td style="text-align:center;">İlk Yardım Ekibi</td>
                        <td>İlkyardım Yönetmeliği gereğince hayati ilk yardım müdahalesini sertifikalı personelle sağlamak.</td>
                    </tr>
                    <tr>
                        <td style="text-align:center; font-weight:bold;">b)</td>
                        <td><strong>Yangın Tatbikatı ve Söndürme Eğitimi</strong></td>
                        <td style="text-align:center;">Acil Durum Ekipleri Belirlenirken</td>
                        <td style="text-align:center; font-weight:bold;">1/${isCokTehlikeli ? '30 ÇT' : (isTehlikeli ? '40 T' : '50 AT')}<br>(En az ${yanginQuota} Kişi)</td>
                        <td style="text-align:center; font-weight:bold;">Her Yıl</td>
                        <td style="text-align:center;">Tüm Çalışan Personel</td>
                        <td>Binaların Yangından Korunması Hakkında Yönetmelik gereğince yangın söndürme ve tahliyeyi tatbikatla pekiştirmek.</td>
                    </tr>
                    <tr>
                        <td style="text-align:center; font-weight:bold;">c)</td>
                        <td><strong>İş Makinaları Operatörlük Eğitimi</strong></td>
                        <td style="text-align:center;">Operatör Değişikliğinde / İşe Girişte</td>
                        <td style="text-align:center;">Operatör Personel</td>
                        <td style="text-align:center; font-weight:bold;">Süresiz</td>
                        <td style="text-align:center;">İş Makinası Kullananlar</td>
                        <td>Karayolları Trafik Kanunu Md. 42 ve MEB mevzuatına uygun yetkili operatörlük belgesi temini ve güvenli operasyon.</td>
                    </tr>
                    <tr>
                        <td style="text-align:center; font-weight:bold;">ç)</td>
                        <td><strong>MYK Mesleki Yeterlilik Eğitimi</strong></td>
                        <td style="text-align:center;">Her İşe Girişte</td>
                        <td style="text-align:center;">MYK Zorunlu Personel</td>
                        <td style="text-align:center; font-weight:bold;">5 Yılda Bir</td>
                        <td style="text-align:center;">MYK Kapsamındaki Çalışanlar</td>
                        <td>5544 sayılı MYK Kanunu gereğince tebliğ edilen mesleklerde ulusal meslek standartlarına uygunluk takibi.</td>
                    </tr>
                    <tr>
                        <td style="text-align:center; font-weight:bold;">d)</td>
                        <td><strong>SRC Belgeleri & Güvenli Sürüş Eğitimi</strong></td>
                        <td style="text-align:center;">Her İşe Girişte</td>
                        <td style="text-align:center;">Sürücü Personel</td>
                        <td style="text-align:center;">SRC1-4 Süresiz<br>SRC5 5 Yılda Bir</td>
                        <td style="text-align:center;">Ticari Araç Sürücüleri</td>
                        <td>Karayolu Taşıma Yönetmeliği gereğince ticari taşıt kullanan sürücülerin mesleki yeterlilik belgelendirmesi.</td>
                    </tr>
                    <tr>
                        <td style="text-align:center; font-weight:bold;">e)</td>
                        <td><strong>Psikoteknik Analiz Değerlendirmesi</strong></td>
                        <td style="text-align:center;">Her İşe Girişte</td>
                        <td style="text-align:center;">Sürücü Personel</td>
                        <td style="text-align:center; font-weight:bold;">5 Yılda Bir</td>
                        <td style="text-align:center;">Sürücü Personel</td>
                        <td>Karayolları Trafik Yönetmeliği Md. 79 gereğince sürücülerin refleks ve algı yeteneklerinin periyodik onayı.</td>
                    </tr>
                    <tr>
                        <td style="text-align:center; font-weight:bold;">f)</td>
                        <td><strong>İş Başı ve Oryantasyon Eğitimi</strong></td>
                        <td style="text-align:center;">İşe Girişte / Bölüm Değişiminde</td>
                        <td style="text-align:center;">Tüm Yeni Çalışanlar</td>
                        <td style="text-align:center; font-weight:bold;">İşe Başlamadan Önce</td>
                        <td style="text-align:center;">Tüm Çalışan Personel</td>
                        <td>Çalışanların İSG Eğitimlerinin Usul ve Esasları Hakkında Yönetmelik gereğince sahada en az 2 saatlik pratik eğitim.</td>
                    </tr>
                </tbody>
            </table>

            <!-- SIGNATURES PAGE 2 -->
            <table class="yep-sig-table">
                <tr>
                    <td class="yep-sig-cell">
                        <div class="sig-role">İş Güvenliği Uzmanı</div>
                        <div class="sig-name">${specialistName}</div>
                        <div class="sig-sub">${specCert}</div>
                        <div class="sig-space"></div>
                        <div class="sig-foot">İmza</div>
                    </td>
                    <td class="yep-sig-cell">
                        <div class="sig-role">İşyeri Hekimi</div>
                        <div class="sig-name">${docName}</div>
                        <div class="sig-sub">${docCert}</div>
                        <div class="sig-space"></div>
                        <div class="sig-foot">İmza</div>
                    </td>
                    <td class="yep-sig-cell">
                        <div class="sig-role">İşveren / İşveren Vekili</div>
                        <div class="sig-name">${employerName}</div>
                        <div class="sig-sub">${company.name}</div>
                        <div class="sig-space"></div>
                        <div class="sig-foot">Kaşe / İmza</div>
                    </td>
                </tr>
            </table>
        </div>
    </div>

    ${autoPrint ? `
    <script>
        window.addEventListener('load', function() {
            setTimeout(function() { window.print(); }, 500);
        });
    </script>` : ''}
</body>
</html>`;
}

// -------------------------------------------------------------
// ENDPOINTS
// -------------------------------------------------------------

function canAccessCompanyYcp(req, comp) {
    if (!comp) return false;
    const ua = String((req.headers && req.headers['user-agent']) || '');
    const ip = String(req.ip || (req.socket && req.socket.remoteAddress) || '');
    const isLoopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
    if (!req.user && isLoopback && ua.includes('Headless')) return true;
    if (!req.user) return false;
    if (req.user.role === 'admin') return true;
    if (!comp.created_by_user_id) return true;
    return Number(comp.created_by_user_id) === Number(req.user.id);
}

// 1.0.2 YÇP (YILLIK ÇALIŞMA PLANI) PREVIEW / PRINT
app.get('/api/companies/:id/reports/ycp', (req, res) => {
    try {
        const companyId = req.params.id;
        const autoPrint = req.query.autoprint === '1' || req.query.autoprint === 'true';
        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı');
        if (!canAccessCompanyYcp(req, company)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');

        const html = generateYcpReport(company, db, autoPrint);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});

// TOPLU PDF İNDİRME (Sıra: 1. YÇP -> 2. YEP -> 3. ADEP -> 4. Atamalar -> 5. Risk Analizi)
app.get('/api/companies/:id/reports/bundle-download-pdf', async (req, res) => {
    const companyId = req.params.id;
    const tempFiles = [];
    const mergedPdfPath = path.join(os.tmpdir(), `bundle_isg_${companyId}_${Date.now()}.pdf`);
    try {
        const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı.');

        const authHeaders = {};
        if (req.user && req.user.token) {
            authHeaders['Authorization'] = `Bearer ${req.user.token}`;
        } else if (req.headers.cookie) {
            authHeaders['Cookie'] = req.headers.cookie;
        }

        const endpoints = [
            { key: '1_ycp', url: `http://127.0.0.1:${PORT}/api/companies/${companyId}/reports/ycp-download-pdf` },
            { key: '2_yep', url: `http://127.0.0.1:${PORT}/api/companies/${companyId}/reports/yep-download-pdf` },
            { key: '3_adep', url: `http://127.0.0.1:${PORT}/api/companies/${companyId}/reports/adep-download-pdf` },
            { key: '4_atamalar', url: `http://127.0.0.1:${PORT}/api/companies/${companyId}/reports/assignments-download-pdf` },
            { key: '5_risk', url: `http://127.0.0.1:${PORT}/api/companies/${companyId}/reports/risk-assessment-download-pdf` }
        ];

        const ts = Date.now();
        // Generate/fetch all 5 PDFs sequentially in strict order (avoids Windows Edge headless profile lock contention)
        const results = [];
        for (const ep of endpoints) {
            const r = await fetch(ep.url, { headers: authHeaders });
            if (!r.ok) {
                throw new Error(`${ep.key} PDF oluşturulamadı (HTTP ${r.status})`);
            }
            const buf = Buffer.from(await r.arrayBuffer());
            const p = path.join(os.tmpdir(), `part_${ep.key}_${companyId}_${ts}.pdf`);
            fs.writeFileSync(p, buf);
            results.push(p);
            tempFiles.push(p);
        }

        const mergeScript = path.join(ROOT_DIR, 'merge_pdfs.py');
        await new Promise((resolve, reject) => {
            execFile(runtime.PYTHON_BIN, [mergeScript, mergedPdfPath, ...results], { timeout: 60000, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } }, (err, stdout, stderr) => {
                if (err || !fs.existsSync(mergedPdfPath)) {
                    return reject(new Error(stderr || (err ? err.message : 'PDF birleştirilemedi')));
                }
                resolve();
            });
        });

        const cleanCompName = safeAsciiFilename(company.name || 'Sirket');
        const outputFilename = `Tum_ISG_Dosyasi_${cleanCompName}.pdf`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);

        const stream = fs.createReadStream(mergedPdfPath);
        stream.pipe(res);
        stream.on('close', () => {
            setTimeout(() => {
                [...tempFiles, mergedPdfPath].forEach(f => { try { fs.unlinkSync(f); } catch (_) {} });
            }, 4000);
        });
    } catch (err) {
        console.error('Bundle PDF error:', err);
        [...tempFiles, mergedPdfPath].forEach(f => { try { fs.unlinkSync(f); } catch (_) {} });
        res.status(500).json({ error: 'Toplu PDF oluşturulamadı: ' + err.message });
    }
});

// 1.0.2 YÇP DOWNLOAD PDF
app.get('/api/companies/:id/reports/ycp-download-pdf', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT id, name, created_by_user_id FROM companies WHERE id = ?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı.');
        if (!canAccessCompanyYcp(req, company)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');
        const cleanCompName = safeAsciiFilename(company.name || 'Sirket');
        runtime.renderEdgePdf(
            `http://127.0.0.1:${PORT}/api/companies/${companyId}/reports/ycp`,
            `ycp_${companyId}`,
            `YCP_Yillik_Calisma_Plani_${cleanCompName}`,
            res
        );
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});

// 1.0.2 YÇP DOWNLOAD EXCEL (.XLSX)
app.get('/api/companies/:id/export/ycp-excel', (req, res) => {
    try {
        const companyId = parseInt(req.params.id, 10);
        const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı.');
        if (!canAccessCompanyYcp(req, company)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');

        const timestamp = Date.now();
        const tempXlsx = path.join(os.tmpdir(), `ycp_${companyId}_${timestamp}.xlsx`);
        const pythonScript = path.join(ROOT_DIR, 'export_ycp_workbook.py');

        execFile(runtime.PYTHON_BIN, [pythonScript, companyId.toString(), tempXlsx], { timeout: 30000, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } }, (error, stdout, stderr) => {
            if (error || !fs.existsSync(tempXlsx)) {
                console.error('YCP Excel export error:', error || stderr);
                return res.status(500).send('YÇP Excel oluşturulurken hata meydana geldi: ' + (error ? error.message : stderr));
            }

            const cleanCompName = safeAsciiFilename(company ? company.name : 'Sirket');
            const outputFilename = `1.0.2_YCP_Yillik_Calisma_Plani_${cleanCompName}.xlsx`;

            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);

            const fileStream = fs.createReadStream(tempXlsx);
            fileStream.pipe(res);
            fileStream.on('close', () => {
                setTimeout(() => {
                    try { fs.unlinkSync(tempXlsx); } catch (e) {}
                }, 5000);
            });
        });
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});

// 1.02 YEP (YILLIK EĞİTİM PLANI) PREVIEW / PRINT
app.get('/api/companies/:id/reports/yep', (req, res) => {
    try {
        const companyId = req.params.id;
        const autoPrint = req.query.autoprint === '1' || req.query.autoprint === 'true';
        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı');

        const html = generateYepReport(company, db, autoPrint);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});

// 1.02 YEP DOWNLOAD PDF
app.get('/api/companies/:id/reports/yep-download-pdf', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı.');

        const timestamp = Date.now();
        const tempPdf = path.join(os.tmpdir(), `yep_${companyId}_${timestamp}.pdf`);
        const edgePath = runtime.resolveBrowserPath();
        const reportUrl = `http://localhost:${PORT}/api/companies/${companyId}/reports/yep`;

        const args = [
            '--headless',
            '--no-pdf-header-footer',
            '--run-all-compositor-stages-before-draw',
            `--print-to-pdf=${tempPdf}`,
            reportUrl
        ];

        execFile(edgePath, (process.platform === 'win32' ? args : ['--no-sandbox', '--disable-dev-shm-usage', ...args]), { timeout: 40000 }, (error, stdout, stderr) => {
            if (error || !fs.existsSync(tempPdf)) {
                console.error('YEP PDF export error:', error || stderr);
                return res.status(500).send('YEP PDF oluşturulurken hata meydana geldi: ' + (error ? error.message : stderr));
            }

            const cleanCompName = safeAsciiFilename(company ? company.name : 'Sirket');
            const outputFilename = `YEP_Yillik_Egitim_Plani_${cleanCompName}.pdf`;

            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);

            const fileStream = fs.createReadStream(tempPdf);
            fileStream.pipe(res);
            fileStream.on('close', () => {
                setTimeout(() => {
                    try { fs.unlinkSync(tempPdf); } catch (e) {}
                }, 5000);
            });
        });
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});


// -------------------------------------------------------------
// YÇP (YILLIK ÇALIŞMA PLANI) CRUD API
// -------------------------------------------------------------
app.get('/api/companies/:id/ycp-plan', (req, res) => {
    try {
        const company = db.prepare('SELECT id, name, hazard_class, employee_count_total, nace_code, sgk_sicil_no, revision_no, revision_date, rd_realization_date, contract_date, ycp_custom_data, created_by_user_id FROM companies WHERE id=?').get(req.params.id);
        if (!company) return res.status(404).json({ error: 'Firma bulunamadı' });
        if (!canAccessCompanyYcp(req, company)) return res.status(403).json({ error: 'Bu firmaya erişim yetkiniz yok.' });

        const plan = getCompanyYcpPlanData(company);
        res.json({
            ...plan,
            company_name: company.name || '',
            nace_code: company.nace_code || '-',
            sgk_sicil_no: company.sgk_sicil_no || '-',
            revision_no: company.revision_no || '00'
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/companies/:id/ycp-plan', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT id, contract_date, rd_realization_date, revision_date, created_by_user_id FROM companies WHERE id=?').get(companyId);
        if (!company) return res.status(404).json({ error: 'Firma bulunamadı' });
        if (!canAccessCompanyYcp(req, company)) return res.status(403).json({ error: 'Bu firmayı düzenleme yetkiniz yok.' });
        const rawDate = (company && (company.revision_date || company.rd_realization_date || company.contract_date)) || new Date().toLocaleDateString('tr-TR');
        let publishMonth = 3;
        if (rawDate && rawDate.includes('.')) {
            const parts = rawDate.split('.');
            if (parts.length >= 2) publishMonth = parseInt(parts[1], 10) || 3;
        } else if (rawDate && rawDate.includes('-')) {
            const parts = rawDate.split('-');
            if (parts.length >= 2) publishMonth = parseInt(parts[1], 10) || 3;
        }

        let activities = req.body.activities;
        if (!Array.isArray(activities)) {
            return res.status(400).json({ error: 'Geçersiz faaliyet listesi' });
        }

        const cleanMonthNums = (arr) => {
            if (!Array.isArray(arr)) return [];
            let nums = [];
            if (arr.length > 0 && typeof arr[0] === 'boolean') {
                arr.forEach((v, i) => { if (v) nums.push(i + 1); });
            } else {
                nums = arr.map(v => parseInt(v, 10)).filter(n => n >= 1 && n <= 12);
            }
            return Array.from(new Set(nums)).sort((a, b) => a - b);
        };

        activities = activities.map((act, idx) => ({
            no: idx + 1,
            group: String(act.group || '').trim(),
            desc: String(act.desc || act.title || '').trim(),
            resp: String(act.resp || act.responsible || '').trim(),
            months: cleanMonthNums(act.months),
            g_months: cleanMonthNums(act.g_months)
        }));

        db.prepare('UPDATE companies SET ycp_custom_data=? WHERE id=?').run(JSON.stringify(activities), companyId);
        res.json({ success: true, message: 'Yıllık Çalışma Planı başarıyla kaydedildi' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/companies/:id/ycp-plan', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT id, created_by_user_id FROM companies WHERE id=?').get(companyId);
        if (!company) return res.status(404).json({ error: 'Firma bulunamadı' });
        if (!canAccessCompanyYcp(req, company)) return res.status(403).json({ error: 'Bu firmayı sıfırlama yetkiniz yok.' });
        db.prepare('UPDATE companies SET ycp_custom_data=NULL WHERE id=?').run(companyId);
        res.json({ success: true, message: 'Yıllık Çalışma Planı varsayılan formülize haline sıfırlandı' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// -------------------------------------------------------------
// YEP (YILLIK EĞİTİM PLANI) CRUD API
// -------------------------------------------------------------
app.get('/api/companies/:id/yep-plan', (req, res) => {
    try {
        const company = db.prepare('SELECT id, name, hazard_class, employee_count_total, revision_date, rd_realization_date, contract_date, yep_custom_data FROM companies WHERE id=?').get(req.params.id);
        if (!company) return res.status(404).json({ error: 'Firma bulunamadı' });

        const hz = (company.hazard_class || 'Çok Tehlikeli').trim();
        const isAzTehlikeli = hz.toLowerCase().includes('az');
        const isCokTehlikeli = !isAzTehlikeli && (hz.toLowerCase().includes('çok') || hz.toLowerCase().includes('cok'));
        const isTehlikeli = !isAzTehlikeli && !isCokTehlikeli;

        const defaultT1 = [
            { code: 'a)', title: 'Çalışma mevzuatı ile ilgili bilgiler', dk: isCokTehlikeli ? 30 : 15, aim: 'Çalışan personelin haklarını bilmelerini sağlamak.' },
            { code: 'b)', title: 'Çalışanların yasal hak ve sorumlulukları', dk: isCokTehlikeli ? 20 : 10, aim: 'Çalışanların hak ve sorumluluklarını öğrenmelerini sağlamak.' },
            { code: 'c)', title: 'İşyeri temizliği ve düzeni (İş Hijyeni)', dk: isCokTehlikeli ? 20 : 10, aim: 'İş hijyeni konusunda bilgilendirilmelerini sağlamak.' },
            { code: 'ç)', title: 'İş kazası ve meslek hastalığından doğan hukuki sonuçlar', dk: isCokTehlikeli ? 20 : 10, aim: 'İş kazası ve meslek hastalığından doğan hukuki sonuçları öğrenmelerini sağlamak.' }
        ];

        const defaultS2 = [
            { code: 'a)', title: 'Meslek hastalıklarının sebepleri', dk: isAzTehlikeli ? 20 : 30, aim: 'İşin niteliğinden dolayı oluşabilecek bedensel/ruhsal hastalıklar hakkında bilgilendirmek.' },
            { code: 'b)', title: 'Hastalıktan korunma prensipleri ve korunma tekniklerinin uygulanması', dk: isAzTehlikeli ? 15 : 30, aim: 'Bulaşıcı hastalıklar ve iş hijyeni hakkında bilgilendirmek.' },
            { code: 'c)', title: 'Biyolojik ve psikososyal risk etmenleri', dk: 15, aim: 'Biyolojik ve psikososyal maruziyetlerin engellenmesine dair bilgilendirmek.' },
            { code: 'ç)', title: 'İlk yardım ve temel yaşam desteği', dk: isAzTehlikeli ? 20 : 30, aim: 'Etkili ve doğru ilk yardım yöntemleri hakkında bilgilendirmek.' },
            { code: 'd)', title: 'Bağımlılık yapıcı maddelerin zararları ve teknoloji bağımlılığı', dk: isAzTehlikeli ? 20 : 30, aim: 'Tütün, madde ve teknoloji bağımlılığının zararları hakkında bilinçlendirmek.' }
        ];

        const defaultTek1 = [
            { code: 'a)', title: 'Kimyasal, fiziksel ve ergonomik risk etmenleri', dk: isCokTehlikeli ? 20 : (isTehlikeli ? 15 : 5), aim: 'Risklerin maruziyetlerine karşı bilinçlendirme.' },
            { code: 'b)', title: 'Elle kaldırma ve taşıma', dk: isCokTehlikeli ? 20 : (isTehlikeli ? 15 : 5), aim: 'Taşıma, kaldırma ve ergonomik risk etmenlerinden korunmayı sağlamak.' },
            { code: 'c)', title: 'Parlama ve patlama', dk: isCokTehlikeli ? 20 : (isTehlikeli ? 10 : 0), aim: 'Parlama ve patlama durumlarında doğru davranışı aktarmak.' },
            { code: 'ç)', title: 'Yangın ve yangından korunma', dk: isCokTehlikeli ? 20 : 10, aim: 'Güvenli çalışmaları sağlamak, yangın risklerinden korunmak.' },
            { code: 'd)', title: 'İş ekipmanlarının güvenli kullanımı', dk: isCokTehlikeli ? 35 : (isTehlikeli ? 15 : 0), aim: 'İş ekipmanları ile doğru ve emniyetli çalışma yöntemlerini aktarmak.' },
            { code: 'e)', title: 'Ekranlı araçlarla çalışma', dk: isCokTehlikeli ? 20 : 10, aim: 'Ekranlı araçla çalışan personelin ergonomik duruşunu sağlamak.' }
        ];

        const defaultTek2 = [
            { code: 'f)', title: 'Elektrik, tehlikeleri, riskleri ve önlemleri', dk: isCokTehlikeli ? 30 : (isTehlikeli ? 20 : 10), aim: 'Elektrikle çalışmalarda ortaya çıkan riskler hakkında bilgi sahibi olmak.' },
            { code: 'g)', title: 'İş kazalarının sebepleri ve korunma prensipleri ile tekniklerinin uygulanması', dk: isCokTehlikeli ? 20 : (isTehlikeli ? 15 : 10), aim: 'İş kazaları sebepleri ve korunma yöntemleri hakkında bilgilendirmek.' },
            { code: 'ğ)', title: 'Sağlık ve güvenlik işaretleri', dk: isCokTehlikeli ? 25 : (isTehlikeli ? 15 : 10), aim: 'Sağlık ve güvenlik işaretlerinin anlamlarını ve uyulmasını sağlamak.' },
            { code: 'h)', title: 'Kişisel koruyucu donanım (KKD) kullanımı', dk: isCokTehlikeli ? 20 : (isTehlikeli ? 15 : 10), aim: 'KKD ekipmanlarının doğru ve sürekli kullanımını sağlamak.' },
            { code: 'ı)', title: 'İSG genel kuralları ve güvenlik kültürü', dk: isCokTehlikeli ? 15 : 10, aim: 'Temel İSG kültürü ve güvenli çalışma bilincini oturtmak.' },
            { code: 'i)', title: 'Acil durumlar, tahliye ve kurtarma', dk: isCokTehlikeli ? 25 : (isTehlikeli ? 15 : 10), aim: 'Acil durumlarda paniksiz tahliye ve kurtarma sürecini yönetmek.' }
        ];

        const defaultOzel = isAzTehlikeli ? [
            { code: 'a)', title: 'İşyerinin acil durum planı, risk değerlendirmesi dokümanı', chk: '☑', dk: 25, aim: 'İşyerinin faaliyet konusuna özel ADEP ve RD dokümanı tanıtımı.' },
            { code: 'b)', title: 'Yangın Tatbikatı ve Söndürme Eğitimi', chk: '☑', dk: 25, aim: 'Yangın anında söndürme cihazı kullanımı ve acil tahliye tatbikatı.' },
            { code: 'c)', title: 'Ergonomi, Masa Başı ve Ekranlı Araç Güvenliği', chk: '☑', dk: 25, aim: 'Masa başı çalışan personelin omurga sağlığı ve duruş bozukluklarını önlemek.' },
            { code: 'ç)', title: 'Özel risk taşıyan ekipman ile çalışma', chk: '☐', dk: 0, aim: 'İşyerinde bulunan özel ekipmanların risk değerlendirmesine göre kullanımı.' },
            { code: 'd)', title: 'Kapalı ortamda çalışma', chk: '☐', dk: 0, aim: 'Kısıtlı ve kapalı alanlara giriş kuralları.' },
            { code: 'e)', title: 'Sektöre özgü diğer benzeri konular ve saha riskleri', chk: '☑', dk: 60, aim: 'İşyerinin faaliyet konusuna özel spesifik riskler ve önlemler.' }
        ] : [
            { code: 'a)', title: 'İşyerinin acil durum planı, risk değerlendirmesi dokümanı', chk: '☑', dk: 25, aim: 'İşyerine özel ADEP ve RD dokümanı tanıtımı.' },
            { code: 'b)', title: 'Patlamadan korunma dokümanı', chk: '☑', dk: 25, aim: 'Patlayıcı ortamların sınıflandırılması ve tedbirleri.' },
            { code: 'c)', title: 'Yüksekte çalışma', chk: '☑', dk: isCokTehlikeli ? 270 : 135, aim: 'Yüksekte güvenli çalışma ve emniyet kemeri disiplini.' },
            { code: 'ç)', title: 'Kapalı ortamda çalışma', chk: '☑', dk: isCokTehlikeli ? 90 : 45, aim: 'Kapalı alan giriş prosedürleri ve gaz ölçümü.' },
            { code: 'd)', title: 'Yangın Tatbikatı ve Söndürme Eğitimi', chk: '☑', dk: isCokTehlikeli ? 25 : 20, aim: 'Yangın anında söndürme cihazı kullanımı tatbikatı.' },
            { code: 'e)', title: 'Radyasyon riskinin bulunduğu ortamlarda çalışma', chk: '☑', dk: isCokTehlikeli ? 20 : 15, aim: 'İyonlaştırıcı ve iyonlaştırıcı olmayan radyasyon tedbirleri.' },
            { code: 'f)', title: 'Kaynakla çalışma', chk: '☑', dk: isCokTehlikeli ? 20 : 15, aim: 'Sıcak iş izin sistemi ve kaynak güvenliği.' },
            { code: 'g)', title: 'Özel risk taşıyan ekipman ile çalışma', chk: '☑', dk: isCokTehlikeli ? 20 : 15, aim: 'Pres, kule vinç vb. riskli ekipman operasyonları.' },
            { code: 'ğ)', title: 'Kanserojen veya mutajen maddelerle çalışma', chk: '☑', dk: isCokTehlikeli ? 20 : 15, aim: 'Kimyasal maruziyet sınırları ve havalandırma.' },
            { code: 'h)', title: 'Kimyasal veya biyolojik etkenlerle çalışma', chk: '☑', dk: isCokTehlikeli ? 20 : 15, aim: 'MSDS formlarının okunması ve kimyasal saklama.' },
            { code: 'ı)', title: 'Sektöre özgü diğer benzeri konular ve saha riskleri', chk: '☑', dk: isCokTehlikeli ? 50 : 35, aim: 'İşyerinin faaliyet konusuna özel spesifik riskler.' }
        ];

        let isCustom = false;
        let t1 = defaultT1, s2 = defaultS2, tek1 = defaultTek1, tek2 = defaultTek2, ozelItems = defaultOzel;
        let totalDersSaati = null;

        const normalizeItem = (x, i) => ({
            code: x.code || `${i + 1})`,
            title: x.title || x.topic || '',
            topic: x.topic || x.title || '',
            chk: x.chk || '☑',
            dk: parseInt(x.dk) || 0,
            aim: x.aim || x.target || ''
        });

        if (company.yep_custom_data) {
            try {
                const parsed = JSON.parse(company.yep_custom_data);
                if (Array.isArray(parsed.t1) && parsed.t1.length > 0) t1 = parsed.t1.map(normalizeItem);
                if (Array.isArray(parsed.s2) && parsed.s2.length > 0) s2 = parsed.s2.map(normalizeItem);
                if (Array.isArray(parsed.tek1) && parsed.tek1.length > 0) tek1 = parsed.tek1.map(normalizeItem);
                if (Array.isArray(parsed.tek2) && parsed.tek2.length > 0) tek2 = parsed.tek2.map(normalizeItem);
                if (Array.isArray(parsed.ozelItems) && parsed.ozelItems.length > 0) ozelItems = parsed.ozelItems.map(normalizeItem);
                if (parsed.totalDersSaati) totalDersSaati = parsed.totalDersSaati;
                isCustom = true;
            } catch (e) {}
        } else {
            t1 = defaultT1.map(normalizeItem);
            s2 = defaultS2.map(normalizeItem);
            tek1 = defaultTek1.map(normalizeItem);
            tek2 = defaultTek2.map(normalizeItem);
            ozelItems = defaultOzel.map(normalizeItem);
        }

        const sumT1 = t1.reduce((s, x) => s + (parseInt(x.dk) || 0), 0);
        const sumS2 = s2.reduce((s, x) => s + (parseInt(x.dk) || 0), 0);
        const sumTek = [...tek1, ...tek2].reduce((s, x) => s + (parseInt(x.dk) || 0), 0);
        const sumOzel = ozelItems.reduce((s, x) => s + (parseInt(x.dk) || 0), 0);
        const calculatedTotalHours = Math.round(sumT1 / 45) + Math.round(sumS2 / 45) + Math.round(sumTek / 45) + Math.round(sumOzel / 45);
        if (!totalDersSaati) totalDersSaati = calculatedTotalHours;

        res.json({
            is_custom: isCustom,
            hazard_class: hz,
            totalDersSaati,
            t1, s2, tek1, tek2, ozelItems
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/companies/:id/yep-plan', (req, res) => {
    try {
        const companyId = req.params.id;
        const payload = req.body;
        db.prepare('UPDATE companies SET yep_custom_data=? WHERE id=?').run(JSON.stringify(payload), companyId);
        res.json({ success: true, message: 'Yıllık Eğitim Planı başarıyla kaydedildi' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/companies/:id/yep-plan', (req, res) => {
    try {
        const companyId = req.params.id;
        db.prepare('UPDATE companies SET yep_custom_data=NULL WHERE id=?').run(companyId);
        res.json({ success: true, message: 'Yıllık Eğitim Planı varsayılan formülize haline sıfırlandı' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// -------------------------------------------------------------

    return { generateYcpReport, getCompanyYcpPlanData, formatYcpCert };
}

module.exports = { registerAdepAndAssignmentRoutes };
