/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const ROOT_DIR = path.join(__dirname, '..');

function registerAnnualRoutes(app, db, runtime, deps) {
    const { PORT, safeAsciiFilename } = runtime;
    const { generateYcpReport, getCompanyYcpPlanData } = deps;

    function canAccessCompany(req, comp) {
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

    function canAccessAnnualEval(req, rec) {
        if (!rec) return false;
        const ua = String((req.headers && req.headers['user-agent']) || '');
        const ip = String(req.ip || (req.socket && req.socket.remoteAddress) || '');
        const isLoopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
        if (!req.user && isLoopback && ua.includes('Headless')) return true;
        if (!req.user) return false;
        if (req.user.role === 'admin') return true;
        if (!rec.created_by_user_id) return true;
        if (Number(rec.created_by_user_id) === Number(req.user.id)) return true;
        if (req.user.igu_cert_no && rec.igu_cert_no && String(req.user.igu_cert_no).trim() === String(rec.igu_cert_no).trim()) return true;
        return false;
    }

// YDR (YILLIK DEĞERLENDİRME RAPORU) VERİ MOTORU & HTML ÇIKTISI
// -------------------------------------------------------------
function getYdrHazardPeriods(hazardClass) {
    const hz = String(hazardClass || 'Çok Tehlikeli').trim().toLowerCase();
    const isAz = hz.includes('az');
    const isCok = !isAz && (hz.includes('çok') || hz.includes('cok'));
    if (isAz) {
        return {
            hazard_label: 'Az Tehlikeli',
            rd_freq: '6 Yılda bir',
            adep_freq: '6 Yılda bir',
            muayene_freq: '5 Yılda bir',
            egitim_freq: '3 Yılda bir',
            egitim_hours: 8
        };
    }
    if (isCok) {
        return {
            hazard_label: 'Çok Tehlikeli',
            rd_freq: '2 Yılda bir',
            adep_freq: '2 Yılda bir',
            muayene_freq: 'Yılda bir',
            egitim_freq: 'Yılda bir',
            egitim_hours: 16
        };
    }
    return {
        hazard_label: 'Tehlikeli',
        rd_freq: '4 Yılda bir',
        adep_freq: '4 Yılda bir',
        muayene_freq: '3 Yılda bir',
        egitim_freq: '2 Yılda bir',
        egitim_hours: 12
    };
}

function formatYdrCheckRow(cfg, opts) {
    const needed = cfg && cfg.needed === 'gerek_yok' ? 'gerek_yok' : 'gerekli';
    const done = cfg && cfg.status === 'yapildi';
    const dateVal = (cfg && cfg.date ? String(cfg.date).trim() : '') || '-';
    const firmVal = (cfg && cfg.firm ? String(cfg.firm).trim() : '') || '';

    if (needed === 'gerek_yok') {
        return {
            no: opts.no,
            key: opts.key,
            title: opts.title,
            date: '-',
            person: '-',
            repeat: 'Kapsam Dışı',
            method: '-',
            result: opts.notNeededText || 'Gerekli değildir / Kapsam dışı'
        };
    }
    if (!done) {
        return {
            no: opts.no,
            key: opts.key,
            title: opts.title,
            date: 'Planlanacak',
            person: opts.defaultPersonPending || 'İşveren / Yetkili Firma',
            repeat: opts.repeat || 'Yılda 1 kez',
            method: opts.method || '-',
            result: opts.pendingText || 'Firma tarafından yeniden teklif alınıp tarih verilecektir.'
        };
    }
    return {
        no: opts.no,
        key: opts.key,
        title: opts.title,
        date: dateVal,
        person: firmVal || opts.defaultPersonDone || 'Yetkili Firma',
        repeat: opts.repeat || 'Yılda 1 kez',
        method: opts.method || '-',
        result: typeof opts.doneText === 'function' ? opts.doneText(firmVal, dateVal) : (opts.doneText || 'Yapılmış ve değerlendirilmiştir.')
    };
}

function getCompanyYdrData(company) {
    const nowYear = new Date().getFullYear();
    const defaultWorkYear = nowYear;
    const defaultEvalYear = nowYear - 1;
    const defaultChecks = {
        ortam_olcumu: { needed: 'gerekli', status: 'yapilmadi', date: '', firm: '' },
        tatbikat: { needed: 'gerekli', status: 'yapildi', date: company.adep_date || company.rd_realization_date || '', firm: '' },
        ilkyardim: { needed: 'gerekli', status: 'yapilmadi', date: '', firm: '' },
        yuksekte_calisma: { needed: 'gerek_yok', status: 'yapilmadi', date: '', firm: '' },
        is_ekipmanlari: { needed: 'gerekli', status: 'yapilmadi', date: '', firm: '' },
        elektrik: { needed: 'gerekli', status: 'yapilmadi', date: '', firm: '' },
        yangin: { needed: 'gerekli', status: 'yapilmadi', date: '', firm: '' }
    };

    const defaultMeta = {
        work_year: defaultWorkYear,
        eval_year: defaultEvalYear,
        eval_prep_date: `31.12.${defaultEvalYear}`,
        ycp_prep_date: company.revision_date || company.rd_realization_date || company.contract_date || `02.01.${defaultWorkYear}`,
        igu_name: company.specialist_name || 'İş Güvenliği Uzmanı',
        ih_name: company.doctor_name || 'İşyeri Hekimi',
        employer_rep: company.employer_name || company.employer_representative || 'İşveren / İşveren Vekili'
    };

    let stored = null;
    let isCustom = false;
    if (company.ydr_custom_data) {
        try {
            stored = JSON.parse(company.ydr_custom_data);
            isCustom = true;
        } catch (e) {
            stored = null;
        }
    }

    const meta = {
        ...defaultMeta,
        ...(stored && stored.meta ? stored.meta : {})
    };
    const checks = {};
    for (const k of Object.keys(defaultChecks)) {
        checks[k] = {
            ...defaultChecks[k],
            ...(stored && stored.checks && stored.checks[k] ? stored.checks[k] : {})
        };
    }

    const periods = getYdrHazardPeriods(company.hazard_class);
    const iguLabel = meta.igu_name ? `İGU (${meta.igu_name})` : 'İş Güvenliği Uzmanı';
    const ihLabel = meta.ih_name ? `İH (${meta.ih_name})` : 'İşyeri Hekimi';

    const computedRows = [
        {
            no: 1,
            key: 'risk_degerlendirmesi',
            title: 'Risk Değerlendirmesi',
            date: company.rd_realization_date || '-',
            person: `${iguLabel} / RD Ekibi`,
            repeat: periods.rd_freq,
            method: '5*5 L Matris',
            result: 'Risk değerlendirmesi yapılmış ve mevcut durum kayıt altına alınmıştır.'
        },
        {
            no: 2,
            key: 'ortam_gozetimi',
            title: 'Risk değerlendirmesi için ortam gözetimi',
            date: 'Tüm Çalışma Yılı',
            person: iguLabel,
            repeat: 'Atama süresine bağlı olarak',
            method: 'Saha Gözetimi',
            result: 'Çalışma ortamı düzenli olarak gözetilmiş, uygunsuzluklar raporlanmıştır.'
        },
        {
            no: 3,
            key: 'adep',
            title: 'Acil Durum Eylem Planı',
            date: company.adep_date || company.rd_realization_date || '-',
            person: iguLabel,
            repeat: periods.adep_freq,
            method: 'Planlama ve Ekip Ataması',
            result: 'Acil durum planı hazırlanmış, ekipler oluşturulmuştur.'
        },
        formatYdrCheckRow(checks.ortam_olcumu, {
            no: 4,
            key: 'ortam_olcumu',
            title: 'İşletme İş Hijyeni ölçümleri (Ortam Ölçümleri)',
            repeat: 'Periyodik / İhtiyaç Halinde',
            method: 'Akredite Ortam Ölçümü',
            defaultPersonPending: 'Yetkili Ölçüm Firması',
            defaultPersonDone: 'Yetkili Ölçüm Firması',
            notNeededText: 'Gerekli değildir / Kapsam dışı',
            pendingText: 'Firma tarafından yeniden teklif alınıp tarih verilecektir.',
            doneText: () => 'Ölçümler yapılmış ve değerlendirilmiştir.'
        }),
        {
            no: 5,
            key: 'ise_giris_muayene',
            title: 'İşe Giriş Sağlık Muayeneleri',
            date: 'Tüm Çalışma Yılı',
            person: ihLabel,
            repeat: 'Her Yeni Çalışana',
            method: 'Muayene',
            result: 'Yeni işe başlayan çalışanların işe giriş muayeneleri yapılmıştır.'
        },
        {
            no: 6,
            key: 'periyodik_muayene',
            title: 'Periyodik Sağlık Muayeneleri',
            date: 'Tüm Çalışma Yılı',
            person: ihLabel,
            repeat: periods.muayene_freq,
            method: 'Muayene',
            result: 'Çalışanların periyodik sağlık muayeneleri takip edilmiştir.'
        },
        {
            no: 7,
            key: 'egitim_calismalari',
            title: 'Eğitim çalışmaları',
            date: 'Tüm Çalışma Yılı',
            person: `${iguLabel} & ${ihLabel}`,
            repeat: periods.egitim_freq,
            method: `Seminer (${periods.egitim_hours} Saat)`,
            result: `Tüm çalışanlara ${periods.egitim_freq.toLowerCase()} İSG eğitimleri verilmiştir.`
        },
        formatYdrCheckRow(checks.tatbikat, {
            no: 8,
            key: 'tatbikat',
            title: 'Tatbikat Takip Çalışmaları',
            repeat: 'Yılda 1 kez',
            method: 'Acil Durum Tatbikatı',
            defaultPersonPending: `${iguLabel} / Acil Durum Ekipleri`,
            defaultPersonDone: `${iguLabel} / Acil Durum Ekipleri`,
            notNeededText: 'Gerekli değildir / Kapsam dışı',
            pendingText: 'Planlanan tarihte tahliye ve yangın tatbikatı gerçekleştirilecektir.',
            doneText: () => 'Acil durum tahliye ve yangın tatbikatı yapılmıştır.'
        }),
        formatYdrCheckRow(checks.ilkyardim, {
            no: 9,
            key: 'ilkyardim',
            title: 'Sertifikalı İlk Yardımcı Eğitimi',
            repeat: '3 Yılda bir (Güncelleme)',
            method: 'Sertifikalı Eğitim',
            defaultPersonPending: 'Yetkili İlkyardım Eğitim Merkezi',
            defaultPersonDone: 'Yetkili İlkyardım Eğitim Merkezi',
            notNeededText: 'Gerekli değildir / Kapsam dışı',
            pendingText: 'Sertifikalı ilkyardımcı eğitimi için planlama yapılacaktır.',
            doneText: () => 'Yönetmelik kapsamında sertifikalı ilkyardımcı eğitimi tamamlanmıştır.'
        }),
        formatYdrCheckRow(checks.is_ekipmanlari, {
            no: 10,
            key: 'is_ekipmanlari',
            title: 'İş Ekipmanları - İş Makinaları teknik periyodik kontrolleri',
            repeat: 'Yılda 1 kez',
            method: 'Teknik Periyodik Kontrol',
            defaultPersonPending: 'Akredite Muayene Kuruluşu',
            defaultPersonDone: 'Akredite Muayene Kuruluşu',
            notNeededText: 'İşyerinde kapsam dahilinde iş ekipmanı bulunmamaktadır.',
            pendingText: 'Firma tarafından yeniden teklif alınıp periyodik kontrol yaptırılacaktır.',
            doneText: (firm) => firm ? `${firm} tarafından periyodik kontrolleri yapılmış ve raporlanmıştır.` : 'Periyodik kontrolleri yapılmış ve raporlanmıştır.'
        }),
        formatYdrCheckRow(checks.elektrik, {
            no: 11,
            key: 'elektrik',
            title: 'Elektrik Ekipmanları periyodik kontrolü',
            repeat: 'Yılda 1 kez',
            method: 'Topraklama & Kaçak Akım Testi',
            defaultPersonPending: 'Yetkili Elektrik Mühendisi / Firma',
            defaultPersonDone: 'Yetkili Elektrik Mühendisi / Firma',
            notNeededText: 'Gerekli değildir / Kapsam dışı',
            pendingText: 'Elektrik tesisatı, topraklama ve kaçak akım rölesi ölçümü için teklif alınacaktır.',
            doneText: (firm) => firm ? `${firm} tarafından topraklama ve elektrik tesisatı kontrolleri yapılmıştır.` : 'Topraklama ve elektrik tesisatı kontrolleri yapılmıştır.'
        }),
        formatYdrCheckRow(checks.yangin, {
            no: 12,
            key: 'yangin',
            title: 'Yangın Ekipmanları Periyodik Kontrolü',
            repeat: 'Yılda 1 kez (Tüp Kontrolü)',
            method: 'Periyodik Bakım & Kontrol',
            defaultPersonPending: 'Yetkili Yangın Ekipman Firması',
            defaultPersonDone: 'Yetkili Yangın Ekipman Firması',
            notNeededText: 'Gerekli değildir / Kapsam dışı',
            pendingText: 'Yangın söndürme cihazları ve tesisat kontrolleri yaptırılacaktır.',
            doneText: (firm) => firm ? `${firm} tarafından yangın tüpleri ve ekipmanlarının kontrolü yapılmıştır.` : 'Yangın tüpleri ve ekipmanlarının kontrolü yapılmıştır.'
        })
    ];

    let rows = computedRows;
    if (stored && Array.isArray(stored.rows) && stored.rows.length > 0) {
        rows = stored.rows.map((r, i) => ({
            no: r.no || i + 1,
            key: r.key || `row_${i + 1}`,
            title: String(r.title || '').trim(),
            date: String(r.date || '').trim(),
            person: String(r.person || '').trim(),
            repeat: String(r.repeat || '').trim(),
            method: String(r.method || '').trim(),
            result: String(r.result || '').trim()
        }));
    }

    const empTotal = parseInt(company.employee_count_total, 10) || 0;
    const empMale = parseInt(company.employee_count_male, 10) || 0;
    const empFemale = parseInt(company.employee_count_female, 10) || 0;
    const empYoung = parseInt(company.employee_count_young, 10) || 0;
    const empChild = parseInt(company.employee_count_child, 10) || 0;

    return {
        is_custom: isCustom,
        meta,
        checks,
        periods,
        emp_counts: {
            male: empMale,
            female: empFemale,
            young: empYoung,
            child: empChild,
            total: empTotal
        },
        kurul_required: empTotal >= 50,
        rows,
        computed_rows: computedRows
    };
}

function generateYdrReport(company, dbConn, autoPrint = false) {
    const data = getCompanyYdrData(company);
    const { meta, emp_counts, rows } = data;
    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const rowsHtml = rows.map((r, idx) => `
        <tr>
            <td class="c-no">${esc(r.no || idx + 1)}</td>
            <td class="c-work">${esc(r.title)}</td>
            <td class="c-date">${esc(r.date)}</td>
            <td class="c-person">${esc(r.person)}</td>
            <td class="c-repeat">${esc(r.repeat)}</td>
            <td class="c-method">${esc(r.method)}</td>
            <td class="c-result">${esc(r.result)}</td>
        </tr>
    `).join('');

    const iguTitle = company.specialist_title || 'İş Güvenliği Uzmanı';
    const iguCert = company.specialist_cert_no ? `Belge No: ${company.specialist_cert_no}` : '';
    const ihCert = company.doctor_cert_no ? `Belge No: ${company.doctor_cert_no}` : '';

    return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<title>${esc(company.name)} ${esc(meta.eval_year)} Yılı İSG Yıllık Değerlendirme Raporu</title>
<style>
    @page { size: A4 landscape; margin: 9mm 10mm; }
    * { box-sizing: border-box; }
    body {
        font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
        color: #111827;
        margin: 0;
        padding: 0;
        font-size: 9.5px;
        line-height: 1.32;
        background: #fff;
    }
    .sheet { width: 100%; }
    .header-box {
        border: 1.5px solid #1e293b;
        margin-bottom: 6px;
    }
    .title-bar {
        background: #0f172a;
        color: #ffffff;
        text-align: center;
        padding: 6px 10px;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0.4px;
        text-transform: uppercase;
    }
    .info-grid {
        width: 100%;
        border-collapse: collapse;
        font-size: 9px;
    }
    .info-grid td {
        border: 1px solid #cbd5e1;
        padding: 3.5px 6px;
        vertical-align: middle;
    }
    .info-label {
        background: #f1f5f9;
        font-weight: 700;
        color: #1e293b;
        width: 14%;
        white-space: nowrap;
    }
    .info-val { width: 36%; color: #0f172a; }
    .emp-strip {
        display: inline-flex;
        gap: 12px;
        font-weight: 600;
    }
    .emp-strip span b { color: #0f172a; }
    .main-table {
        width: 100%;
        border-collapse: collapse;
        margin-top: 4px;
        font-size: 8.8px;
    }
    .main-table th {
        background: #1e293b;
        color: #ffffff;
        font-weight: 700;
        text-align: center;
        padding: 5px 5px;
        border: 1px solid #334155;
        font-size: 8.6px;
    }
    .main-table td {
        border: 1px solid #94a3b8;
        padding: 4px 5px;
        vertical-align: middle;
    }
    .main-table tbody tr:nth-child(even) { background: #f8fafc; }
    .c-no { width: 4%; text-align: center; font-weight: 700; }
    .c-work { width: 20%; font-weight: 600; color: #0f172a; }
    .c-date { width: 10%; text-align: center; }
    .c-person { width: 16%; }
    .c-repeat { width: 12%; text-align: center; }
    .c-method { width: 13%; text-align: center; }
    .c-result { width: 25%; }
    .footnote {
        margin-top: 6px;
        padding: 4px 8px;
        background: #fffbeb;
        border: 1px solid #fde68a;
        color: #78350f;
        font-size: 8px;
        font-weight: 600;
    }
    .sign-table {
        width: 100%;
        border-collapse: collapse;
        margin-top: 8px;
        page-break-inside: avoid;
    }
    .sign-table th {
        background: #f1f5f9;
        border: 1px solid #94a3b8;
        padding: 4px 6px;
        font-size: 8.8px;
        font-weight: 700;
        text-align: center;
        width: 25%;
    }
    .sign-table td {
        border: 1px solid #94a3b8;
        padding: 6px 8px;
        height: 46px;
        vertical-align: top;
        text-align: center;
        font-size: 8.5px;
    }
    .sign-name { font-weight: 700; color: #0f172a; margin-bottom: 2px; }
    .sign-sub { color: #475569; font-size: 8px; }
</style>
</head>
<body>
<div class="sheet">
    <div class="header-box">
        <div class="title-bar">${esc(company.name)} — ${esc(meta.eval_year)} YILI İSG YILLIK DEĞERLENDİRME RAPORU</div>
        <table class="info-grid">
            <tr>
                <td class="info-label">İşyerinin Unvanı:</td>
                <td class="info-val"><strong>${esc(company.name)}</strong></td>
                <td class="info-label">SGK Sicil No / NACE:</td>
                <td class="info-val">${esc(company.sgk_sicil_no || '-')} &nbsp;|&nbsp; ${esc(company.nace_code || '-')} (${esc(data.periods.hazard_label)})</td>
            </tr>
            <tr>
                <td class="info-label">Adresi:</td>
                <td class="info-val">${esc(company.address || '-')}</td>
                <td class="info-label">Tel No / E-posta:</td>
                <td class="info-val">${esc(company.employer_phone || company.phone || '-')} &nbsp;|&nbsp; ${esc(company.employer_email || company.email || '-')}</td>
            </tr>
            <tr>
                <td class="info-label">Çalışan Sayısı:</td>
                <td class="info-val">
                    <div class="emp-strip">
                        <span>Erkek: <b>${emp_counts.male}</b></span>
                        <span>Kadın: <b>${emp_counts.female}</b></span>
                        <span>Genç: <b>${emp_counts.young}</b></span>
                        <span>Çocuk: <b>${emp_counts.child}</b></span>
                        <span>Toplam: <b>${emp_counts.total}</b></span>
                    </div>
                </td>
                <td class="info-label">Değerlendirme / Hazırlama:</td>
                <td class="info-val">${esc(meta.eval_year)} Yılı &nbsp;|&nbsp; Hazırlama Tarihi: <strong>${esc(meta.eval_prep_date)}</strong></td>
            </tr>
        </table>
    </div>

    <table class="main-table">
        <thead>
            <tr>
                <th>Sıra No.</th>
                <th>Yapılan Çalışmalar</th>
                <th>Tarih</th>
                <th>Yapan Kişi ve Unvanı</th>
                <th>Tekrar Sayısı</th>
                <th>Kullanılan Yöntem</th>
                <th>Sonuç ve Yorum</th>
            </tr>
        </thead>
        <tbody>
            ${rowsHtml}
        </tbody>
    </table>

    <div class="footnote">
        NOT: İşyerindeki çalışan sayısı (&lt;50 / &ge;50), tehlike sınıfı (${esc(data.periods.hazard_label)}) ve saha kontrol durumlarına göre periyotlar otomatik hesaplanmıştır. "İş Ekipmanları / Elektrik / Kurul Eğitimi / Yüksekte Çalışma" kapsamındaki faaliyetler saha durumuna göre güncellenir.
    </div>

    <table class="sign-table">
        <thead>
            <tr>
                <th>İş Güvenliği Uzmanı (İGU)</th>
                <th>İşyeri Hekimi (İH)</th>
                <th>Hazırlama Tarihi</th>
                <th>İşveren / İşveren Vekili</th>
            </tr>
        </thead>
        <tbody>
            <tr>
                <td>
                    <div class="sign-name">${esc(meta.igu_name)}</div>
                    <div class="sign-sub">${esc(iguTitle)} ${esc(iguCert)}</div>
                </td>
                <td>
                    <div class="sign-name">${esc(meta.ih_name)}</div>
                    <div class="sign-sub">İşyeri Hekimi ${esc(ihCert)}</div>
                </td>
                <td>
                    <div class="sign-name">${esc(meta.eval_prep_date)}</div>
                    <div class="sign-sub">Yıllık Değerlendirme Onayı</div>
                </td>
                <td>
                    <div class="sign-name">${esc(meta.employer_rep)}</div>
                    <div class="sign-sub">İmza / Kaşe</div>
                </td>
            </tr>
        </tbody>
    </table>
</div>
${autoPrint ? '<script>window.onload = function(){ setTimeout(function(){ window.print(); }, 350); };</script>' : ''}
</body>
</html>`;
}

app.get('/api/companies/:id/ydr-plan', (req, res) => {
    try {
        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(req.params.id);
        if (!company) return res.status(404).json({ error: 'Firma bulunamadı' });
        if (!canAccessCompany(req, company)) return res.status(403).json({ error: 'Bu firmaya erişim yetkiniz yok.' });
        const data = getCompanyYdrData(company);
        res.json({
            ...data,
            company_name: company.name || '',
            sgk_sicil_no: company.sgk_sicil_no || '-',
            nace_code: company.nace_code || '-',
            hazard_class: company.hazard_class || 'Çok Tehlikeli'
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/companies/:id/ydr-plan', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);
        if (!company) return res.status(404).json({ error: 'Firma bulunamadı' });
        if (!canAccessCompany(req, company)) return res.status(403).json({ error: 'Bu firmayı düzenleme yetkiniz yok.' });

        const payload = {
            meta: req.body.meta || {},
            checks: req.body.checks || {},
            rows: Array.isArray(req.body.rows) ? req.body.rows : null
        };
        db.prepare('UPDATE companies SET ydr_custom_data=? WHERE id=?').run(JSON.stringify(payload), companyId);

        let ycpSynced = false;
        if (req.body.sync_ycp) {
            const refreshedCompany = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);
            const ycpPlan = getCompanyYcpPlanData(refreshedCompany);
            const publishMonth = ycpPlan.publish_month || 3;
            const empCount = parseInt(refreshedCompany.employee_count_total, 10) || 0;
            let acts = [...(ycpPlan.activities || [])];

            // 1) Çalışan < 50 ise İSG Kurul satırlarını çıkar
            if (empCount < 50) {
                acts = acts.filter(a => !(String(a.group || '').toLowerCase().includes('kurul')));
            }

            // 2) Yüksekte Çalışma Eğitimi kontrolü
            const ycNeeded = payload.checks && payload.checks.yuksekte_calisma && payload.checks.yuksekte_calisma.needed === 'gerekli';
            const ycIdx = acts.findIndex(a => String(a.desc || '').toLowerCase().includes('yüksekte çalışma'));
            if (ycNeeded && ycIdx === -1) {
                acts.push({
                    no: acts.length + 1,
                    group: 'Eğitim',
                    desc: 'Yüksekte Çalışma Eğitimi ve KKD/Ekipman Kontrollerinin yapılması.',
                    resp: 'İş Güvenliği Uzmanı',
                    months: [publishMonth],
                    g_months: []
                });
            } else if (!ycNeeded && ycIdx !== -1) {
                acts.splice(ycIdx, 1);
            }

            // 3) Dinamik kontrolleri YÇP P/G aylarına yansıt
            const syncMap = [
                { key: 'ortam_olcumu', match: 'hijyeni ortam ölçümleri' },
                { key: 'is_ekipmanlari', match: 'iş ekipmanları' },
                { key: 'elektrik', match: 'elektrik ekip' },
                { key: 'yangin', match: 'yangın ekipmanları' }
            ];
            for (const rule of syncMap) {
                const cfg = payload.checks && payload.checks[rule.key];
                if (!cfg) continue;
                const row = acts.find(a => String(a.desc || '').toLowerCase().includes(rule.match));
                if (!row) continue;
                if (cfg.needed === 'gerek_yok') {
                    row.months = [];
                    row.g_months = [];
                } else if (cfg.status === 'yapildi' && cfg.date) {
                    let mNum = null;
                    if (cfg.date.includes('.')) mNum = parseInt(cfg.date.split('.')[1], 10);
                    else if (cfg.date.includes('-')) mNum = parseInt(cfg.date.split('-')[1], 10);
                    if (mNum >= 1 && mNum <= 12) {
                        if (!row.months.includes(mNum)) row.months.push(mNum);
                        if (!row.g_months.includes(mNum)) row.g_months.push(mNum);
                        row.months.sort((a, b) => a - b);
                        row.g_months.sort((a, b) => a - b);
                    }
                }
            }

            acts = acts.map((a, idx) => ({ ...a, no: idx + 1 }));
            db.prepare('UPDATE companies SET ycp_custom_data=? WHERE id=?').run(JSON.stringify(acts), companyId);
            ycpSynced = true;
        }

        const updatedCompany = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);
        res.json({
            success: true,
            ycp_synced: ycpSynced,
            message: ycpSynced
                ? 'Yıllık Değerlendirme Raporu kaydedildi ve YÇP ile senkronize edildi.'
                : 'Yıllık Değerlendirme Raporu başarıyla kaydedildi.',
            data: getCompanyYdrData(updatedCompany)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/companies/:id/ydr-plan', (req, res) => {
    try {
        const company = db.prepare('SELECT id, created_by_user_id FROM companies WHERE id=?').get(req.params.id);
        if (!company) return res.status(404).json({ error: 'Firma bulunamadı' });
        if (!canAccessCompany(req, company)) return res.status(403).json({ error: 'Bu firmayı sıfırlama yetkiniz yok.' });
        db.prepare('UPDATE companies SET ydr_custom_data=NULL WHERE id=?').run(req.params.id);
        res.json({ success: true, message: 'Yıllık Değerlendirme Raporu otomatik formülize haline sıfırlandı.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/companies/:id/reports/ydr', (req, res) => {
    try {
        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(req.params.id);
        if (!company) return res.status(404).send('Firma bulunamadı');
        if (!canAccessCompany(req, company)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');
        const autoPrint = req.query.autoprint === '1' || req.query.autoprint === 'true';
        const html = generateYdrReport(company, db, autoPrint);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});

app.get('/api/companies/:id/reports/ydr-download-pdf', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT id, name, created_by_user_id FROM companies WHERE id = ?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı.');
        if (!canAccessCompany(req, company)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');
        const cleanCompName = safeAsciiFilename(company.name || 'Sirket');
        runtime.renderEdgePdf(
            `http://127.0.0.1:${PORT}/api/companies/${companyId}/reports/ydr`,
            `ydr_${companyId}`,
            `YDR_Yillik_Degerlendirme_Raporu_${cleanCompName}`,
            res
        );
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});

// -------------------------------------------------------------
// BAĞIMSIZ YIL SONU (YDR + YÇP) SİSTEMİ API'LERİ
// -------------------------------------------------------------
function annualRecordToCompanyAdapter(rec) {
    let checks = {};
    let ydrRows = null;
    try { checks = rec.checks_json ? JSON.parse(rec.checks_json) : {}; } catch (_) {}
    try { ydrRows = rec.ydr_rows_json ? JSON.parse(rec.ydr_rows_json) : null; } catch (_) {}

    const ydrCustom = JSON.stringify({
        meta: {
            work_year: rec.work_year || new Date().getFullYear(),
            eval_year: rec.eval_year || (new Date().getFullYear() - 1),
            eval_prep_date: rec.eval_prep_date || `31.12.${rec.eval_year || (new Date().getFullYear() - 1)}`,
            ycp_prep_date: rec.ycp_prep_date || `02.01.${rec.work_year || new Date().getFullYear()}`,
            igu_name: rec.igu_name || 'İş Güvenliği Uzmanı',
            ih_name: rec.ih_name || 'İşyeri Hekimi',
            employer_rep: rec.employer_rep || 'İşveren / İşveren Vekili'
        },
        checks,
        rows: ydrRows
    });

    return {
        id: rec.id,
        name: rec.company_name,
        sgk_sicil_no: rec.sgk_sicil_no || '-',
        nace_code: rec.nace_code || '-',
        address: rec.address || '-',
        employer_phone: rec.phone || '-',
        phone: rec.phone || '-',
        employer_email: rec.email || '-',
        email: rec.email || '-',
        hazard_class: rec.hazard_class || 'Çok Tehlikeli',
        employee_count_male: parseInt(rec.emp_male, 10) || 0,
        employee_count_female: parseInt(rec.emp_female, 10) || 0,
        employee_count_young: parseInt(rec.emp_young, 10) || 0,
        employee_count_child: parseInt(rec.emp_child, 10) || 0,
        employee_count_total: parseInt(rec.emp_total, 10) || 0,
        ycp_prep_date: rec.ycp_prep_date || `02.01.${rec.work_year || new Date().getFullYear()}`,
        contract_date: rec.ycp_prep_date || `02.01.${rec.work_year || new Date().getFullYear()}`,
        rd_realization_date: rec.eval_prep_date || `31.12.${rec.eval_year || (new Date().getFullYear() - 1)}`,
        adep_date: rec.eval_prep_date || '',
        specialist_name: rec.igu_name || '',
        specialist_cert_no: rec.igu_cert_no || '',
        doctor_name: rec.ih_name || '',
        doctor_cert_no: rec.ih_cert_no || '',
        employer_name: rec.employer_rep || rec.company_name || '',
        revision_no: '00',
        ydr_custom_data: ydrCustom,
        ycp_custom_data: rec.ycp_rows_json || null
    };
}

function buildStandaloneYcpFromChecks(rec, checks) {
    const adapter = annualRecordToCompanyAdapter(rec);
    // Başlangıç varsayılanını al (ycp_custom_data null iken)
    const basePlan = getCompanyYcpPlanData({ ...adapter, ycp_custom_data: null });
    const publishMonth = basePlan.publish_month || 1;
    const empCount = parseInt(rec.emp_total, 10) || 0;
    let acts = [...(basePlan.activities || [])];

    if (empCount < 50) {
        acts = acts.filter(a => !(String(a.group || '').toLowerCase().includes('kurul')));
    }
    const ycNeeded = checks && checks.yuksekte_calisma && checks.yuksekte_calisma.needed === 'gerekli';
    const ycIdx = acts.findIndex(a => String(a.desc || '').toLowerCase().includes('yüksekte çalışma'));
    if (ycNeeded && ycIdx === -1) {
        acts.push({
            no: acts.length + 1,
            group: 'Eğitim',
            desc: 'Yüksekte Çalışma Eğitimi ve KKD/Ekipman Kontrollerinin yapılması.',
            resp: 'İş Güvenliği Uzmanı',
            months: [publishMonth],
            g_months: []
        });
    } else if (!ycNeeded && ycIdx !== -1) {
        acts.splice(ycIdx, 1);
    }

    const syncMap = [
        { key: 'ortam_olcumu', match: 'hijyeni ortam ölçümleri' },
        { key: 'is_ekipmanlari', match: 'iş ekipmanları' },
        { key: 'elektrik', match: 'elektrik ekip' },
        { key: 'yangin', match: 'yangın ekipmanları' }
    ];
    for (const rule of syncMap) {
        const cfg = checks && checks[rule.key];
        if (!cfg) continue;
        const row = acts.find(a => String(a.desc || '').toLowerCase().includes(rule.match));
        if (!row) continue;
        if (cfg.needed === 'gerek_yok') {
            row.months = [];
            row.g_months = [];
        } else if (cfg.status === 'yapildi' && cfg.date) {
            let mNum = null;
            if (cfg.date.includes('.')) mNum = parseInt(cfg.date.split('.')[1], 10);
            else if (cfg.date.includes('-')) mNum = parseInt(cfg.date.split('-')[1], 10);
            if (mNum >= 1 && mNum <= 12) {
                if (!row.months.includes(mNum)) row.months.push(mNum);
                if (!row.g_months.includes(mNum)) row.g_months.push(mNum);
                row.months.sort((a, b) => a - b);
                row.g_months.sort((a, b) => a - b);
            }
        }
    }
    return acts.map((a, idx) => ({ ...a, no: idx + 1 }));
}

app.get('/api/annual-evals', (req, res) => {
    try {
        const userId = req.user ? req.user.id : null;
        const isAdmin = req.user && req.user.role === 'admin';
        const certNo = req.user && req.user.igu_cert_no ? req.user.igu_cert_no : null;
        let rows;
        if (isAdmin) {
            rows = db.prepare('SELECT * FROM annual_evaluations ORDER BY updated_at DESC, id DESC').all();
        } else if (certNo) {
            rows = db.prepare('SELECT * FROM annual_evaluations WHERE created_by_user_id=? OR igu_cert_no=? ORDER BY updated_at DESC, id DESC').all(userId, certNo);
        } else {
            rows = db.prepare('SELECT * FROM annual_evaluations WHERE created_by_user_id IS NULL OR created_by_user_id=? ORDER BY updated_at DESC, id DESC').all(userId);
        }
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/annual-evals/:id', (req, res) => {
    try {
        const rec = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(req.params.id);
        if (!rec) return res.status(404).json({ error: 'Yıl sonu kaydı bulunamadı' });
        if (!canAccessAnnualEval(req, rec)) return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
        const adapter = annualRecordToCompanyAdapter(rec);
        const ydrData = getCompanyYdrData(adapter);
        const ycpPlan = getCompanyYcpPlanData(adapter);
        res.json({
            record: rec,
            ydr: ydrData,
            ycp: ycpPlan
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/annual-evals', (req, res) => {
    try {
        const b = req.body || {};
        const companyName = String(b.company_name || '').trim();
        if (!companyName) return res.status(400).json({ error: 'Firma adı zorunludur.' });

        const empMale = parseInt(b.emp_male, 10) || 0;
        const empFemale = parseInt(b.emp_female, 10) || 0;
        const empYoung = parseInt(b.emp_young, 10) || 0;
        const empChild = parseInt(b.emp_child, 10) || 0;
        const empTotal = parseInt(b.emp_total, 10) || (empMale + empFemale + empYoung + empChild);
        const nowYear = new Date().getFullYear();
        const workYear = parseInt(b.work_year, 10) || nowYear;
        const evalYear = parseInt(b.eval_year, 10) || (workYear - 1);
        const checks = b.checks || {};

        const info = db.prepare(`
            INSERT INTO annual_evaluations (
                created_by_user_id, company_name, sgk_sicil_no, nace_code, address, phone, email,
                hazard_class, emp_male, emp_female, emp_young, emp_child, emp_total,
                work_year, eval_year, eval_prep_date, ycp_prep_date,
                igu_name, igu_cert_no, ih_name, ih_cert_no, employer_rep,
                checks_json, ydr_rows_json, ycp_rows_json
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).run(
            req.user ? req.user.id : null,
            companyName,
            b.sgk_sicil_no || '',
            b.nace_code || '',
            b.address || '',
            b.phone || '',
            b.email || '',
            b.hazard_class || 'Çok Tehlikeli',
            empMale, empFemale, empYoung, empChild, empTotal,
            workYear, evalYear,
            b.eval_prep_date || `31.12.${evalYear}`,
            b.ycp_prep_date || `02.01.${workYear}`,
            b.igu_name || '',
            b.igu_cert_no || '',
            b.ih_name || '',
            b.ih_cert_no || '',
            b.employer_rep || '',
            JSON.stringify(checks),
            Array.isArray(b.ydr_rows) ? JSON.stringify(b.ydr_rows) : null,
            Array.isArray(b.ycp_rows) ? JSON.stringify(b.ycp_rows) : null
        );

        const created = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(info.lastInsertRowid);
        if (!created.ycp_rows_json) {
            const syncedYcp = buildStandaloneYcpFromChecks(created, checks);
            db.prepare('UPDATE annual_evaluations SET ycp_rows_json=? WHERE id=?').run(JSON.stringify(syncedYcp), created.id);
            created.ycp_rows_json = JSON.stringify(syncedYcp);
        }
        const adapter = annualRecordToCompanyAdapter(created);
        res.json({
            success: true,
            id: created.id,
            record: created,
            ydr: getCompanyYdrData(adapter),
            ycp: getCompanyYcpPlanData(adapter)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/annual-evals/:id', (req, res) => {
    try {
        const id = req.params.id;
        const existing = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(id);
        if (!existing) return res.status(404).json({ error: 'Kayıt bulunamadı' });
        if (!canAccessAnnualEval(req, existing)) return res.status(403).json({ error: 'Bu kaydı düzenleme yetkiniz yok.' });

        const b = req.body || {};
        const empMale = b.emp_male !== undefined ? (parseInt(b.emp_male, 10) || 0) : existing.emp_male;
        const empFemale = b.emp_female !== undefined ? (parseInt(b.emp_female, 10) || 0) : existing.emp_female;
        const empYoung = b.emp_young !== undefined ? (parseInt(b.emp_young, 10) || 0) : existing.emp_young;
        const empChild = b.emp_child !== undefined ? (parseInt(b.emp_child, 10) || 0) : existing.emp_child;
        const sumEmp = empMale + empFemale + empYoung + empChild;
        const empTotal = b.emp_total !== undefined
            ? (parseInt(b.emp_total, 10) || sumEmp)
            : (existing.emp_total || sumEmp);
        const checks = b.checks !== undefined ? b.checks : (existing.checks_json ? JSON.parse(existing.checks_json) : {});

        const ydrRowsJson = b.ydr_rows === null ? null : (Array.isArray(b.ydr_rows) ? JSON.stringify(b.ydr_rows) : existing.ydr_rows_json);
        let ycpRowsJson = b.ycp_rows === null ? null : (Array.isArray(b.ycp_rows) ? JSON.stringify(b.ycp_rows) : existing.ycp_rows_json);

        db.prepare(`
            UPDATE annual_evaluations SET
                company_name=?, sgk_sicil_no=?, nace_code=?, address=?, phone=?, email=?,
                hazard_class=?, emp_male=?, emp_female=?, emp_young=?, emp_child=?, emp_total=?,
                work_year=?, eval_year=?, eval_prep_date=?, ycp_prep_date=?,
                igu_name=?, igu_cert_no=?, ih_name=?, ih_cert_no=?, employer_rep=?,
                checks_json=?, ydr_rows_json=?, ycp_rows_json=?, updated_at=CURRENT_TIMESTAMP
            WHERE id=?
        `).run(
            b.company_name !== undefined ? String(b.company_name).trim() : existing.company_name,
            b.sgk_sicil_no !== undefined ? b.sgk_sicil_no : existing.sgk_sicil_no,
            b.nace_code !== undefined ? b.nace_code : existing.nace_code,
            b.address !== undefined ? b.address : existing.address,
            b.phone !== undefined ? b.phone : existing.phone,
            b.email !== undefined ? b.email : existing.email,
            b.hazard_class !== undefined ? b.hazard_class : existing.hazard_class,
            empMale, empFemale, empYoung, empChild, empTotal,
            b.work_year !== undefined ? (parseInt(b.work_year, 10) || existing.work_year) : existing.work_year,
            b.eval_year !== undefined ? (parseInt(b.eval_year, 10) || existing.eval_year) : existing.eval_year,
            b.eval_prep_date !== undefined ? b.eval_prep_date : existing.eval_prep_date,
            b.ycp_prep_date !== undefined ? b.ycp_prep_date : existing.ycp_prep_date,
            b.igu_name !== undefined ? b.igu_name : existing.igu_name,
            b.igu_cert_no !== undefined ? b.igu_cert_no : existing.igu_cert_no,
            b.ih_name !== undefined ? b.ih_name : existing.ih_name,
            b.ih_cert_no !== undefined ? b.ih_cert_no : existing.ih_cert_no,
            b.employer_rep !== undefined ? b.employer_rep : existing.employer_rep,
            JSON.stringify(checks),
            ydrRowsJson,
            ycpRowsJson,
            id
        );

        const updated = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(id);
        if (b.sync_ycp || b.ycp_rows === null) {
            const syncedYcp = buildStandaloneYcpFromChecks(updated, checks);
            db.prepare('UPDATE annual_evaluations SET ycp_rows_json=? WHERE id=?').run(JSON.stringify(syncedYcp), id);
            updated.ycp_rows_json = JSON.stringify(syncedYcp);
        }

        const adapter = annualRecordToCompanyAdapter(updated);
        res.json({
            success: true,
            message: 'Yıl sonu kaydı güncellendi.',
            record: updated,
            ydr: getCompanyYdrData(adapter),
            ycp: getCompanyYcpPlanData(adapter)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/annual-evals/:id', (req, res) => {
    try {
        const existing = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(req.params.id);
        if (!existing) return res.status(404).json({ error: 'Kayıt bulunamadı' });
        if (!canAccessAnnualEval(req, existing)) return res.status(403).json({ error: 'Bu kaydı silme yetkiniz yok.' });
        db.prepare('DELETE FROM annual_evaluations WHERE id=?').run(req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/annual-evals/:id/reports/ydr', (req, res) => {
    try {
        const rec = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(req.params.id);
        if (!rec) return res.status(404).send('Kayıt bulunamadı');
        if (!canAccessAnnualEval(req, rec)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');
        const autoPrint = req.query.autoprint === '1' || req.query.autoprint === 'true';
        const html = generateYdrReport(annualRecordToCompanyAdapter(rec), db, autoPrint);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});

app.get('/api/annual-evals/:id/reports/ycp', (req, res) => {
    try {
        const rec = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(req.params.id);
        if (!rec) return res.status(404).send('Kayıt bulunamadı');
        if (!canAccessAnnualEval(req, rec)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');
        const autoPrint = req.query.autoprint === '1' || req.query.autoprint === 'true';
        const html = generateYcpReport(annualRecordToCompanyAdapter(rec), db, autoPrint);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});

app.get('/api/annual-evals/:id/reports/ydr-download-pdf', (req, res) => {
    const rec = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(req.params.id);
    if (!rec) return res.status(404).send('Kayıt bulunamadı');
    if (!canAccessAnnualEval(req, rec)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');
    const clean = safeAsciiFilename(rec.company_name || 'Sirket');
    runtime.renderEdgePdf(`http://127.0.0.1:${PORT}/api/annual-evals/${rec.id}/reports/ydr`, `annual_ydr_${rec.id}`, `YDR_Yillik_Degerlendirme_${clean}`, res);
});

app.get('/api/annual-evals/:id/reports/ycp-download-pdf', (req, res) => {
    const rec = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(req.params.id);
    if (!rec) return res.status(404).send('Kayıt bulunamadı');
    if (!canAccessAnnualEval(req, rec)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');
    const clean = safeAsciiFilename(rec.company_name || 'Sirket');
    runtime.renderEdgePdf(`http://127.0.0.1:${PORT}/api/annual-evals/${rec.id}/reports/ycp`, `annual_ycp_${rec.id}`, `YCP_Yillik_Calisma_Plani_${clean}`, res);
});

app.get('/api/annual-evals/:id/reports/bundle-pdf', async (req, res) => {
    const rec = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(req.params.id);
    if (!rec) return res.status(404).send('Kayıt bulunamadı');
    if (!canAccessAnnualEval(req, rec)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');
    const ts = Date.now();
    const tempFiles = [];
    const mergedPdfPath = path.join(os.tmpdir(), `annual_bundle_${rec.id}_${ts}.pdf`);
    try {
        const authHeaders = {};
        if (req.user && req.user.token) authHeaders['Authorization'] = `Bearer ${req.user.token}`;
        else if (req.headers.cookie) authHeaders['Cookie'] = req.headers.cookie;

        const urls = [
            `http://127.0.0.1:${PORT}/api/annual-evals/${rec.id}/reports/ydr-download-pdf`,
            `http://127.0.0.1:${PORT}/api/annual-evals/${rec.id}/reports/ycp-download-pdf`
        ];
        for (let i = 0; i < urls.length; i++) {
            const r = await fetch(urls[i], { headers: authHeaders });
            if (!r.ok) throw new Error(`PDF ${i + 1} oluşturulamadı`);
            const buf = Buffer.from(await r.arrayBuffer());
            const p = path.join(os.tmpdir(), `annual_part_${i}_${rec.id}_${ts}.pdf`);
            fs.writeFileSync(p, buf);
            tempFiles.push(p);
        }
        const mergeScript = path.join(ROOT_DIR, 'merge_pdfs.py');
        await new Promise((resolve, reject) => {
            execFile(runtime.PYTHON_BIN, [mergeScript, mergedPdfPath, ...tempFiles], { timeout: 60000 }, (err, stdout, stderr) => {
                if (err || !fs.existsSync(mergedPdfPath)) return reject(new Error(stderr || (err ? err.message : 'PDF birleştirilemedi')));
                resolve();
            });
        });
        const clean = safeAsciiFilename(rec.company_name || 'Sirket');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="Yil_Sonu_YDR_YCP_${clean}.pdf"`);
        const s = fs.createReadStream(mergedPdfPath);
        s.pipe(res);
        s.on('close', () => setTimeout(() => { [...tempFiles, mergedPdfPath].forEach(f => { try { fs.unlinkSync(f); } catch (_) {} }); }, 4000));
    } catch (err) {
        [...tempFiles, mergedPdfPath].forEach(f => { try { fs.unlinkSync(f); } catch (_) {} });
        res.status(500).json({ error: err.message });
    }
});

// -------------------------------------------------------------
// YIL SONU F\u0130RMA REHBER\u0130 (\u0130SG-KAT\u0130P Excel'inden \u00e7oktan se\u00e7meli firma listesi)
// -------------------------------------------------------------
db.exec(`
    CREATE TABLE IF NOT EXISTS annual_company_directory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sgk_sicil_no TEXT UNIQUE,
        company_name TEXT NOT NULL,
        nace_code TEXT,
        city TEXT,
        hazard_class TEXT,
        emp_total INTEGER DEFAULT 0,
        igu_name TEXT,
        igu_cert_no TEXT,
        ih_name TEXT,
        ih_cert_no TEXT,
        contract_start TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
`);

function importCompanyDirectoryFromExcel(filePath) {
    return new Promise((resolve, reject) => {
        execFile(runtime.PYTHON_BIN, [path.join(ROOT_DIR, 'parse_company_excel.py'), filePath],
            { timeout: 60000, maxBuffer: 50 * 1024 * 1024, encoding: 'buffer', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } },
            (err, stdout, stderr) => {
                if (err) return reject(new Error(stderr ? stderr.toString('utf-8') : err.message));
                let firms;
                try { firms = JSON.parse(stdout.toString('utf-8')); } catch (e) { return reject(new Error('Excel okunamad\u0131')); }
                const upsert = db.prepare(`
                    INSERT INTO annual_company_directory
                        (sgk_sicil_no, company_name, nace_code, city, hazard_class, emp_total, igu_name, igu_cert_no, ih_name, ih_cert_no, contract_start, updated_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
                    ON CONFLICT(sgk_sicil_no) DO UPDATE SET
                        company_name=excluded.company_name, nace_code=excluded.nace_code, city=excluded.city,
                        hazard_class=excluded.hazard_class, emp_total=excluded.emp_total,
                        igu_name=COALESCE(NULLIF(excluded.igu_name,''), igu_name),
                        igu_cert_no=COALESCE(NULLIF(excluded.igu_cert_no,''), igu_cert_no),
                        ih_name=COALESCE(NULLIF(excluded.ih_name,''), ih_name),
                        ih_cert_no=COALESCE(NULLIF(excluded.ih_cert_no,''), ih_cert_no),
                        contract_start=excluded.contract_start, updated_at=CURRENT_TIMESTAMP
                `);
                const tx = db.transaction((list) => {
                    for (const f of list) {
                        upsert.run(f.sgk_sicil_no || f.company_name, f.company_name, f.nace_code || '', f.city || '',
                            f.hazard_class || '', parseInt(f.emp_total, 10) || 0, f.igu_name || '', f.igu_cert_no || '',
                            f.ih_name || '', f.ih_cert_no || '', f.contract_start || '');
                    }
                });
                tx(firms);
                resolve(firms.length);
            });
    });
}

try { db.prepare('ALTER TABLE users ADD COLUMN igu_cert_no TEXT').run(); } catch (_) {}

function slugifyUsername(fullName) {
    const trMap = { 'ç':'c','Ç':'c','ğ':'g','Ğ':'g','ı':'i','İ':'i','ö':'o','Ö':'o','ş':'s','Ş':'s','ü':'u','Ü':'u' };
    return String(fullName || '')
        .split('').map(ch => trMap[ch] || ch).join('')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/^\.+|\.+$/g, '');
}

function hashUserPwd(password) {
    const crypto = require('crypto');
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

function syncIguUsersFromDirectory() {
    try {
        const igus = db.prepare(`
            SELECT DISTINCT TRIM(igu_name) AS igu_name, TRIM(igu_cert_no) AS igu_cert_no
            FROM annual_company_directory
            WHERE TRIM(COALESCE(igu_name, '')) <> '' AND TRIM(COALESCE(igu_cert_no, '')) <> ''
        `).all();
        const findByCert = db.prepare('SELECT id FROM users WHERE igu_cert_no=?');
        const findByUser = db.prepare('SELECT id FROM users WHERE username=?');
        const ins = db.prepare('INSERT INTO users (username, password_hash, full_name, role, igu_cert_no, is_active) VALUES (?, ?, ?, ?, ?, 1)');

        const created = [];
        for (const u of igus) {
            if (findByCert.get(u.igu_cert_no)) continue;
            let uname = slugifyUsername(u.igu_name);
            if (!uname) continue;
            if (findByUser.get(uname)) uname = `${uname}_${u.igu_cert_no.replace(/\D/g, '')}`;
            const rawPwd = u.igu_cert_no.replace(/\D/g, '') || u.igu_cert_no;
            ins.run(uname, hashUserPwd(rawPwd), u.igu_name, 'user', u.igu_cert_no);
            created.push({ username: uname, password: rawPwd, full_name: u.igu_name, igu_cert_no: u.igu_cert_no });
        }
        return created;
    } catch (e) {
        console.error('syncIguUsersFromDirectory error:', e.message);
        return [];
    }
}
syncIguUsersFromDirectory();

try { db.prepare('ALTER TABLE annual_evaluations ADD COLUMN completed INTEGER DEFAULT 0').run(); } catch (_) {}

app.post('/api/annual-evals/:id/complete', (req, res) => {
    try {
        const rec = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(req.params.id);
        if (!rec) return res.status(404).json({ error: 'Kayıt bulunamadı' });
        if (!canAccessAnnualEval(req, rec)) return res.status(403).json({ error: 'Bu kaydı tamamlama yetkiniz yok.' });
        db.prepare('UPDATE annual_evaluations SET completed=1, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/annual-directory', (req, res) => {
    try {
        const certNo = req.user && req.user.igu_cert_no ? req.user.igu_cert_no : null;
        // Tamamlanan (4. adıma ulaşmış) firmalar listeden düşer; uzman yalnızca kendi firmalarını görür
        if (certNo) {
            res.json(db.prepare(`
                SELECT d.* FROM annual_company_directory d
                WHERE d.igu_cert_no = ?
                  AND NOT EXISTS (
                    SELECT 1 FROM annual_evaluations e
                    WHERE e.completed = 1 AND e.sgk_sicil_no IS NOT NULL AND e.sgk_sicil_no <> ''
                      AND e.sgk_sicil_no = d.sgk_sicil_no
                  )
                ORDER BY d.company_name COLLATE NOCASE
            `).all(certNo));
        } else {
            res.json(db.prepare(`
                SELECT d.* FROM annual_company_directory d
                WHERE NOT EXISTS (
                    SELECT 1 FROM annual_evaluations e
                    WHERE e.completed = 1 AND e.sgk_sicil_no IS NOT NULL AND e.sgk_sicil_no <> ''
                      AND e.sgk_sicil_no = d.sgk_sicil_no
                )
                ORDER BY d.company_name COLLATE NOCASE
            `).all());
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/annual-directory/import', async (req, res) => {
    const b64 = String((req.body && req.body.file_base64) || '').replace(/^data:.*?;base64,/, '');
    if (!b64) return res.status(400).json({ error: 'Excel dosyas\u0131 gelmedi.' });
    const tmp = path.join(os.tmpdir(), `firma_rehberi_${Date.now()}.xlsx`);
    try {
        fs.writeFileSync(tmp, Buffer.from(b64, 'base64'));
        const count = await importCompanyDirectoryFromExcel(tmp);
        syncIguUsersFromDirectory();
        const total = db.prepare('SELECT COUNT(*) AS c FROM annual_company_directory').get().c;
        res.json({ success: true, imported: count, total });
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        try { fs.unlinkSync(tmp); } catch (_) {}
    }
});
}

module.exports = { registerAnnualRoutes };
