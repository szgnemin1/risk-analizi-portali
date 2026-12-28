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
            rd_years: 6,
            adep_years: 6,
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
            rd_years: 2,
            adep_years: 2,
            rd_freq: '2 Yılda bir',
            adep_freq: '2 Yılda bir',
            muayene_freq: 'Yılda bir',
            egitim_freq: 'Yılda bir',
            egitim_hours: 16
        };
    }
    return {
        hazard_label: 'Tehlikeli',
        rd_years: 4,
        adep_years: 4,
        rd_freq: '4 Yılda bir',
        adep_freq: '4 Yılda bir',
        muayene_freq: '3 Yılda bir',
        egitim_freq: '2 Yılda bir',
        egitim_hours: 12
    };
}

function parseTurkishOrIsoDate(dateStr) {
    const raw = String(dateStr || '').trim();
    if (!raw) return null;
    let day, month, year;
    if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(raw)) {
        const parts = raw.split('.');
        day = parseInt(parts[0], 10);
        month = parseInt(parts[1], 10);
        year = parseInt(parts[2], 10);
    } else if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(raw)) {
        const parts = raw.split('-');
        year = parseInt(parts[0], 10);
        month = parseInt(parts[1], 10);
        day = parseInt(parts[2], 10);
    } else {
        return null;
    }
    if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
    return { day, month, year, utcMs: d.getTime(), dateStr: `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}.${year}` };
}

function evaluateDocValidity(docCfg, hazardClass, workYear) {
    const periods = getYdrHazardPeriods(hazardClass);
    const periodYears = periods.rd_years; // RD ve ADEP aynı tehlike sınıfı süresine tabidir (2 / 4 / 6 yıl)
    const wkYear = parseInt(workYear, 10) || (new Date().getFullYear() + 1);

    if (!docCfg || docCfg.status === 'yapilmadi' || !String(docCfg.date || '').trim()) {
        return {
            state: 'missing',
            label: 'Yapılmadı / Tarih Eksik',
            periodYears,
            dateStr: '',
            validUntilDateStr: '',
            validUntilYear: null,
            validUntilMonth: null
        };
    }

    const parsed = parseTurkishOrIsoDate(docCfg.date);
    if (!parsed) {
        return {
            state: 'missing',
            label: 'Geçersiz Tarih Formatı',
            periodYears,
            dateStr: String(docCfg.date || '').trim(),
            validUntilDateStr: '',
            validUntilYear: null,
            validUntilMonth: null
        };
    }

    const validUntilYear = parsed.year + periodYears;
    const validUntilMonth = parsed.month;
    const validUntilDay = parsed.day;
    const validDate = new Date(Date.UTC(validUntilYear, validUntilMonth - 1, validUntilDay));
    // 29 Şubat gibi artık gün kaymaları için düzelt
    const vd = validDate.getUTCDate();
    const vm = validDate.getUTCMonth() + 1;
    const vy = validDate.getUTCFullYear();
    const validUntilDateStr = `${String(vd).padStart(2, '0')}.${String(vm).padStart(2, '0')}.${vy}`;

    const now = new Date();
    const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

    let state = 'valid';
    let label = `Geçerli (Son: ${validUntilDateStr})`;
    if (validDate.getTime() < todayUtcMs) {
        state = 'expired';
        label = `Süresi Dolmuş (Son: ${validUntilDateStr})`;
    } else if (vy <= wkYear) {
        state = 'renew_in_work_year';
        label = `${wkYear} Yılında Yenilenmeli (Son: ${validUntilDateStr})`;
    }

    return {
        state,
        label,
        periodYears,
        dateStr: parsed.dateStr,
        validUntilDateStr,
        validUntilYear: vy,
        validUntilMonth: vm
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
            date: '-',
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

// 1 Ocak resmi tatil olduğu için hariç tutulur; 2 Ocak'tan başlayarak ilk iş günü (Hafta sonu atlanır)
function getFirstBusinessDayOfJanuary(year) {
    const y = parseInt(year, 10) || (new Date().getFullYear() + 1);
    const d = new Date(Date.UTC(y, 0, 2)); // 2 Ocak (ay 0-tabanlı)
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) { // 0=Pazar, 6=Cumartesi
        d.setUTCDate(d.getUTCDate() + 1);
    }
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${day}.01.${y}`;
}

function getDefaultAnnualDates(baseYear = new Date().getFullYear()) {
    const evalYear = parseInt(baseYear, 10) || new Date().getFullYear();
    const workYear = evalYear + 1;
    return {
        evalYear,
        workYear,
        evalPrepDate: `31.12.${evalYear}`,
        ycpPrepDate: getFirstBusinessDayOfJanuary(workYear)
    };
}

function getCompanyYdrData(company) {
    const defaults = getDefaultAnnualDates();
    const defaultEvalYear = defaults.evalYear;
    const defaultWorkYear = defaults.workYear;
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
        eval_prep_date: defaults.evalPrepDate,
        ycp_prep_date: company.revision_date || company.rd_realization_date || company.contract_date || defaults.ycpPrepDate,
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

    const rdCfg = checks.risk_degerlendirmesi;
    const adepCfg = checks.adep;
    const rdVal = rdCfg ? evaluateDocValidity(rdCfg, company.hazard_class, meta.work_year) : null;
    const adepVal = adepCfg ? evaluateDocValidity(adepCfg, company.hazard_class, meta.work_year) : null;

    const rdRowDate = rdCfg
        ? (rdCfg.status === 'yapilmadi' ? 'Yapılmadı' : (rdVal && rdVal.dateStr ? rdVal.dateStr : (company.rd_realization_date || '-')))
        : (company.rd_realization_date || '-');
    const rdRowMethod = (rdCfg && rdCfg.method) ? String(rdCfg.method).trim() : '5*5 L Matris';
    const rdRowResult = rdCfg
        ? (rdVal.state === 'missing'
            ? 'Risk değerlendirmesi henüz yapılmamıştır / planlanacaktır.'
            : rdVal.state === 'expired'
                ? `Risk değerlendirmesinin geçerlilik süresi dolmuştur (Son: ${rdVal.validUntilDateStr}). Acilen yenilenmelidir.`
                : rdVal.state === 'renew_in_work_year'
                    ? `Risk değerlendirmesi mevcuttur (Son Geçerlilik: ${rdVal.validUntilDateStr}). ${meta.work_year} yılında yenilenmelidir.`
                    : `Risk değerlendirmesi yapılmış ve geçerlidir (Son Geçerlilik: ${rdVal.validUntilDateStr}).`)
        : 'Risk değerlendirmesi yapılmış ve mevcut durum kayıt altına alınmıştır.';

    const adepRowDate = adepCfg
        ? (adepCfg.status === 'yapilmadi' ? 'Yapılmadı' : (adepVal && adepVal.dateStr ? adepVal.dateStr : (company.adep_date || '-')))
        : (company.adep_date || company.rd_realization_date || '-');
    const adepRowResult = adepCfg
        ? (adepVal.state === 'missing'
            ? 'Acil durum eylem planı henüz hazırlanmamıştır / planlanacaktır.'
            : adepVal.state === 'expired'
                ? `Acil durum eylem planının geçerlilik süresi dolmuştur (Son: ${adepVal.validUntilDateStr}). Acilen yenilenmelidir.`
                : adepVal.state === 'renew_in_work_year'
                    ? `Acil durum planı mevcuttur (Son Geçerlilik: ${adepVal.validUntilDateStr}). ${meta.work_year} yılında yenilenmelidir.`
                    : `Acil durum planı hazırlanmış ve geçerlidir (Son Geçerlilik: ${adepVal.validUntilDateStr}).`)
        : 'Acil durum planı hazırlanmış, ekipler oluşturulmuştur.';

    const computedRows = [
        {
            no: 1,
            key: 'risk_degerlendirmesi',
            title: 'Risk Değerlendirmesi',
            date: rdRowDate,
            person: `${iguLabel} / RD Ekibi`,
            repeat: periods.rd_freq,
            method: rdRowMethod,
            result: rdRowResult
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
            date: adepRowDate,
            person: iguLabel,
            repeat: periods.adep_freq,
            method: 'Planlama ve Ekip Ataması',
            result: adepRowResult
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

    const compact = rows.length > 10;
    const superCompact = rows.length > 14;
    const bodyFontPt = superCompact ? '6.2pt' : (compact ? '7.1pt' : '7.7pt');
    const bodyPad = superCompact ? '2px 3px' : (compact ? '3.5px 4px' : '5px 5px');
    const minRowH = superCompact ? 'auto' : (compact ? '22px' : '30px');

    const normalizeYdrDate = (raw) => {
        const val = String(raw == null ? '' : raw).trim();
        if (!val || val.toLocaleLowerCase('tr-TR') === 'planlanacak') return '-';
        return val;
    };

    const rowsHtml = rows.map((r, idx) => `
        <tr>
            <td class="c-no">${esc(r.no || idx + 1)}</td>
            <td class="c-work">${esc(r.title)}</td>
            <td class="c-date">${esc(normalizeYdrDate(r.date))}</td>
            <td class="c-person">${esc(r.person)}</td>
            <td class="c-repeat">${esc(r.repeat)}</td>
            <td class="c-method">${esc(r.method)}</td>
            <td class="c-result">${esc(r.result)}</td>
        </tr>
    `).join('');

    const iguTitle = company.specialist_title || 'İş Güvenliği Uzmanı';
    const iguCert = company.specialist_cert_no ? `Belge No: ${company.specialist_cert_no}` : '';
    const ihCert = company.doctor_cert_no ? `Belge No: ${company.doctor_cert_no}` : '';
    const sgkDisplay = (company.sgk_sicil_no || '-') + (company.nace_code ? `  |  NACE: ${company.nace_code} (${data.periods.hazard_label})` : '');
    const phoneDisplay = company.employer_phone || company.phone || '-';
    const emailDisplay = company.employer_email || company.email || '-';

    return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<title>1.0.3 YDP - ${esc(company.name)} ${esc(meta.eval_year)} Yılı İSG Yıllık Değerlendirme</title>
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
        color: #ffffff;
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
        color: #ffffff;
        font-weight: 700;
        border: none;
        border-radius: 5px;
        cursor: pointer;
        text-decoration: none;
        font-size: 12px;
    }
    .btn-action:hover { background: #1d4ed8; }
    .btn-download { background: #dc2626; }
    .btn-download:hover { background: #b91c1c; }

    .page-wrapper {
        margin: 14px auto;
        max-width: 285mm;
    }
    .ydr-sheet {
        width: 285mm;
        min-height: 192mm;
        background: #ffffff;
        margin: 0 auto;
        padding: 4mm;
        box-shadow: 0 4px 16px rgba(0,0,0,0.35);
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        overflow: hidden;
        page-break-after: auto;
        page-break-inside: avoid;
    }
    .ydr-top {
        width: 100%;
        flex-shrink: 0;
    }
    /* Row 1: Title Box (Excel A1:N1) */
    .ydr-title-box {
        width: 100%;
        border: 1.5px solid #000000;
        border-bottom: none;
        background: #ffffff;
        text-align: center;
        padding: 6px 8px;
        font-size: 20pt;
        font-weight: bold;
        color: #0070C0;
        letter-spacing: 0.4px;
        line-height: 1.15;
    }
    /* Rows 2-8: Company Info Grid (Excel A2:N8) */
    .ydr-info-table {
        width: 100%;
        border-collapse: collapse;
        border: 1.5px solid #000000;
        table-layout: fixed;
        font-size: 8.6pt;
    }
    .ydr-info-table td {
        border: 1px solid #000000;
        padding: 3.5px 7px;
        vertical-align: middle;
        line-height: 1.18;
        word-wrap: break-word;
    }
    .ydr-info-lbl {
        background: #D9D9D9;
        color: #000000;
        font-weight: bold;
        text-align: left;
    }
    .ydr-info-lbl-c {
        background: #D9D9D9;
        color: #000000;
        font-weight: bold;
        text-align: center;
        padding: 3px 3px;
    }
    .ydr-info-val {
        background: #ffffff;
        color: #000000;
    }
    .ydr-info-val-c {
        background: #ffffff;
        color: #000000;
        text-align: center;
        font-weight: bold;
    }
    /* Rows 10-18: Main Evaluation Table (Excel A10:N18) */
    .ydr-main-wrap {
        flex: 1 1 auto;
        min-height: 0;
        margin-top: 4px;
        overflow: hidden;
    }
    .ydr-main-table {
        width: 100%;
        border-collapse: collapse;
        border: 1px solid #000000;
        table-layout: fixed;
        font-size: ${bodyFontPt};
    }
    .ydr-main-table th {
        background: #D9D9D9;
        color: #000000;
        font-weight: bold;
        text-align: center;
        vertical-align: middle;
        border: 1px solid #000000;
        padding: 4px 4px;
        font-size: 8.2pt;
        line-height: 1.15;
    }
    .ydr-main-table td {
        border: 1px solid #000000;
        background: #ffffff;
        color: #000000;
        padding: ${bodyPad};
        vertical-align: middle;
        line-height: 1.2;
        word-wrap: break-word;
        overflow-wrap: break-word;
        height: ${minRowH};
    }
    .c-no { width: 4%; text-align: center; font-weight: bold; }
    .c-work { width: 22%; text-align: left; }
    .c-date { width: 9%; text-align: center; }
    .c-person { width: 17%; text-align: center; white-space: pre-line; }
    .c-repeat { width: 10%; text-align: center; }
    .c-method { width: 10%; text-align: center; }
    .c-result { width: 28%; text-align: left; white-space: pre-line; }

    /* Rows 19-23: Date Strip (F19:I19) + Signature Block (A20:N23) */
    .ydr-footer {
        width: 100%;
        flex-shrink: 0;
        margin-top: auto;
        page-break-inside: avoid;
    }
    .ydr-date-table {
        width: 100%;
        border-collapse: collapse;
        table-layout: fixed;
        margin-bottom: -1px;
    }
    .ydr-date-table td {
        padding: 2.5px 6px;
        font-size: 8.5pt;
        vertical-align: middle;
    }
    .ydr-date-lbl {
        width: 10%;
        border: 1px solid #000000;
        background: #D9D9D9;
        color: #000000;
        font-weight: bold;
        text-align: center;
    }
    .ydr-date-val {
        width: 23.334%;
        border: 1px solid #000000;
        background: #ffffff;
        color: #000000;
        font-weight: bold;
        text-align: center;
    }
    .ydr-sign-table {
        width: 100%;
        border-collapse: collapse;
        border: 1px solid #000000;
        table-layout: fixed;
    }
    .ydr-sign-table td {
        width: 33.333%;
        border: 1px solid #000000;
        text-align: center;
        vertical-align: top;
        padding: 4px 6px;
        height: 58px;
        background: #ffffff;
        color: #000000;
    }
    .ydr-sign-title {
        font-size: 8.5pt;
        font-weight: bold;
        color: #000000;
        margin-bottom: 2px;
    }
    .ydr-sign-name {
        font-size: 8.2pt;
        font-weight: bold;
        color: #000000;
    }
    .ydr-sign-sub {
        font-size: 7.2pt;
        color: #333333;
        margin-top: 1px;
    }
    .ydr-sign-space {
        height: 16px;
    }
    .ydr-sign-line {
        font-size: 7pt;
        color: #333333;
        border-top: 1px dashed #666666;
        width: 120px;
        margin: 0 auto;
        padding-top: 2px;
    }

    @media print {
        html, body {
            width: 100% !important;
            height: auto !important;
            background: #ffffff !important;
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
        .ydr-sheet {
            width: 100% !important;
            max-width: 100% !important;
            height: 192mm !important;
            min-height: 192mm !important;
            max-height: 192mm !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            border: none !important;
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
        <span style="font-weight:900; font-size:14px; color:#38bdf8;">📋 1.0.3 YDP</span>
        <span>${esc(meta.eval_year)} Yılı İSG Yıllık Değerlendirme — <strong>${esc(company.name)}</strong></span>
    </div>
    <div style="display:flex; gap:8px;">
        <button onclick="window.print()" class="btn-action">🖨️ Önizle / Yazdır</button>
        ${company.id ? `<a href="/api/companies/${company.id}/reports/ydr-download-pdf" class="btn-action btn-download">📄 PDF İndir</a>` : ''}
    </div>
</div>

<div class="page-wrapper">
    <div class="ydr-sheet">
        <div class="ydr-top">
            <div class="ydr-title-box">${esc(meta.eval_year)} YILI İSG YILLIK DEĞERLENDİRME</div>
            <table class="ydr-info-table">
                <colgroup>
                    <col style="width:14%">
                    <col style="width:8%">
                    <col style="width:9%">
                    <col style="width:8%">
                    <col style="width:9%">
                    <col style="width:8%">
                    <col style="width:9%">
                    <col style="width:8%">
                    <col style="width:9%">
                    <col style="width:9%">
                    <col style="width:9%">
                </colgroup>
                <tr>
                    <td class="ydr-info-lbl">İşyerinin Unvanı</td>
                    <td class="ydr-info-val" colspan="10"><strong>${esc(company.name)}</strong></td>
                </tr>
                <tr>
                    <td class="ydr-info-lbl">SGK Sicil No</td>
                    <td class="ydr-info-val" colspan="10">${esc(sgkDisplay)}</td>
                </tr>
                <tr>
                    <td class="ydr-info-lbl">Adresi</td>
                    <td class="ydr-info-val" colspan="10">${esc(company.address || '-')}</td>
                </tr>
                <tr>
                    <td class="ydr-info-lbl">Tel No</td>
                    <td class="ydr-info-val" colspan="4">${esc(phoneDisplay)}</td>
                    <td class="ydr-info-lbl-c">E-posta</td>
                    <td class="ydr-info-val" colspan="5">${esc(emailDisplay)}</td>
                </tr>
                <tr>
                    <td class="ydr-info-lbl">Çalışan sayısı</td>
                    <td class="ydr-info-lbl-c">Erkek</td>
                    <td class="ydr-info-val-c">${emp_counts.male}</td>
                    <td class="ydr-info-lbl-c">Kadın</td>
                    <td class="ydr-info-val-c">${emp_counts.female}</td>
                    <td class="ydr-info-lbl-c">Genç</td>
                    <td class="ydr-info-val-c">${emp_counts.young}</td>
                    <td class="ydr-info-lbl-c">Çocuk</td>
                    <td class="ydr-info-val-c">${emp_counts.child}</td>
                    <td class="ydr-info-lbl-c">Toplam</td>
                    <td class="ydr-info-val-c">${emp_counts.total}</td>
                </tr>
            </table>
        </div>

        <div class="ydr-main-wrap">
            <table class="ydr-main-table">
                <thead>
                    <tr>
                        <th class="c-no">Sıra No.</th>
                        <th class="c-work" style="text-align:center;">Yapılan çalışmalar</th>
                        <th class="c-date">Tarih</th>
                        <th class="c-person">Yapan Kişi ve Unvanı</th>
                        <th class="c-repeat">Tekrar Sayısı</th>
                        <th class="c-method">Kullanılan Yöntem</th>
                        <th class="c-result" style="text-align:center;">Sonuç ve Yorum</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>
        </div>

        <div class="ydr-footer">
            <table class="ydr-date-table">
                <tr>
                    <td style="width:33.333%;"></td>
                    <td class="ydr-date-lbl">Tarih</td>
                    <td class="ydr-date-val">${esc(meta.eval_prep_date)}</td>
                    <td style="width:33.333%;"></td>
                </tr>
            </table>
            <table class="ydr-sign-table">
                <tr>
                    <td>
                        <div class="ydr-sign-title">İş Güvenliği Uzmanı</div>
                        <div class="ydr-sign-name">${esc(meta.igu_name)}</div>
                        <div class="ydr-sign-sub">${esc(iguTitle)} ${esc(iguCert)}</div>
                        <div class="ydr-sign-space"></div>
                        <div class="ydr-sign-line">İmza</div>
                    </td>
                    <td>
                        <div class="ydr-sign-title">İşyeri Hekimi</div>
                        <div class="ydr-sign-name">${esc(meta.ih_name)}</div>
                        <div class="ydr-sign-sub">İşyeri Hekimi ${esc(ihCert)}</div>
                        <div class="ydr-sign-space"></div>
                        <div class="ydr-sign-line">İmza</div>
                    </td>
                    <td>
                        <div class="ydr-sign-title">İşveren / İşveren Vekili</div>
                        <div class="ydr-sign-name">${esc(meta.employer_rep)}</div>
                        <div class="ydr-sign-sub">&nbsp;</div>
                        <div class="ydr-sign-space"></div>
                        <div class="ydr-sign-line">Kaşe / İmza</div>
                    </td>
                </tr>
            </table>
        </div>
    </div>
</div>
${autoPrint ? '<script>window.addEventListener("load", function(){ setTimeout(function(){ window.print(); }, 400); });</script>' : ''}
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

    const defaults = getDefaultAnnualDates();
    const recEvalYear = parseInt(rec.eval_year, 10) || defaults.evalYear;
    const recWorkYear = parseInt(rec.work_year, 10) || (recEvalYear + 1);
    const recEvalPrepDate = rec.eval_prep_date || `31.12.${recEvalYear}`;
    const recYcpPrepDate = rec.ycp_prep_date || getFirstBusinessDayOfJanuary(recWorkYear);

    const ydrCustom = JSON.stringify({
        meta: {
            work_year: recWorkYear,
            eval_year: recEvalYear,
            eval_prep_date: recEvalPrepDate,
            ycp_prep_date: recYcpPrepDate,
            igu_name: rec.igu_name || 'İş Güvenliği Uzmanı',
            ih_name: rec.ih_name || 'İşyeri Hekimi',
            employer_rep: rec.employer_rep || 'İşveren / İşveren Vekili'
        },
        checks,
        rows: ydrRows
    });

    const rdCfg = checks && checks.risk_degerlendirmesi ? checks.risk_degerlendirmesi : null;
    const adepCfg = checks && checks.adep ? checks.adep : null;
    const realRdDate = rdCfg && rdCfg.date ? String(rdCfg.date).trim() : '';
    const realAdepDate = adepCfg && adepCfg.date ? String(adepCfg.date).trim() : '';
    const realRevNo = (rdCfg && rdCfg.rev_no ? String(rdCfg.rev_no).trim() : '') || (adepCfg && adepCfg.rev_no ? String(adepCfg.rev_no).trim() : '') || '00';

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
        ycp_prep_date: recYcpPrepDate,
        contract_date: recYcpPrepDate,
        rd_realization_date: realRdDate || recEvalPrepDate,
        adep_date: realAdepDate || '',
        specialist_name: rec.igu_name || '',
        specialist_cert_no: rec.igu_cert_no || '',
        doctor_name: rec.ih_name || '',
        doctor_cert_no: rec.ih_cert_no || '',
        employer_name: rec.employer_rep || rec.company_name || '',
        revision_no: realRevNo,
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
    const periods = getYdrHazardPeriods(rec.hazard_class);
    const wkYear = parseInt(rec.work_year, 10) || (new Date().getFullYear() + 1);
    const ongoingMonths = Array.from({ length: 12 - publishMonth + 1 }, (_, i) => publishMonth + i);
    let acts = [...(basePlan.activities || [])];

    const trLower = (s) => String(s || '').toLocaleLowerCase('tr-TR');

    if (empCount < 50) {
        acts = acts.filter(a => !trLower(a.group).includes('kurul'));
    }

    const extractMonth = (dateVal) => {
        const parsed = parseTurkishOrIsoDate(dateVal);
        return parsed ? parsed.month : null;
    };

    const ensureSpecialRow = (matchText, factory, cfg, defaultPendingMonth) => {
        const needle = trLower(matchText);
        const idx = acts.findIndex(a => trLower(a.desc).includes(needle));
        if (cfg && cfg.needed === 'gerek_yok') {
            if (idx !== -1) acts.splice(idx, 1);
            return;
        }
        let row = idx !== -1 ? acts[idx] : factory();
        if (idx === -1) acts.push(row);

        if (cfg) {
            if (cfg.status === 'yapildi') {
                const mNum = extractMonth(cfg.date);
                if (mNum) {
                    row.months = [mNum];
                    row.g_months = [mNum];
                } else {
                    row.months = [defaultPendingMonth];
                    row.g_months = [];
                }
            } else {
                row.months = [defaultPendingMonth];
                row.g_months = [];
            }
        }
    };

    // Temel İSG Eğitimi, Yangın Tatbikatı, Sertifikalı İlkyardımcı ve Yüksekte Çalışma Eğitimi
    // artık 1.0.2 YEP (Yıllık Eğitim Planı) belgesinde yönetilir; YÇP'de varsa temizlenir.
    acts = acts.filter(a => {
        const d = trLower(a.desc);
        return !d.includes(trLower('temel isg eğitimlerinin')) &&
               !d.includes(trLower('yangın tatbikatı')) &&
               !d.includes(trLower('ilkyardımcı eğitimi')) &&
               !d.includes(trLower('yüksekte çalışma'));
    });

    // RD & ADEP Hazırlanma / Güncelleme ayrımı:
    // - Yapılmadı / tarih eksik -> Hazırlanması: Ocak [1], Güncellemesi: []
    // - Yapıldı & çalışma yılı içinde yenilenecek -> Hazırlanması: [], Güncellemesi: [yenilenme ayı]
    // - Yapıldı & süresi dolmuş -> Hazırlanması: [], Güncellemesi: [1]
    // - Yapıldı & çalışma yılından sonra da geçerli -> Hazırlanması: [], Güncellemesi: []
    const rdCfg = checks && checks.risk_degerlendirmesi;
    if (rdCfg) {
        const rdVal = evaluateDocValidity(rdCfg, rec.hazard_class, wkYear);
        const rdPrepRow = acts.find(a =>
            trLower(a.group).includes(trLower('risk')) &&
            trLower(a.desc).includes(trLower('hazırlanması'))
        );
        const rdUpdateRow = acts.find(a =>
            trLower(a.group).includes(trLower('risk')) &&
            trLower(a.desc).includes(trLower('güncellemesi'))
        );
        if (rdCfg.status === 'yapilmadi' || rdVal.state === 'missing') {
            if (rdPrepRow) { rdPrepRow.months = [1]; rdPrepRow.g_months = []; }
            if (rdUpdateRow) { rdUpdateRow.months = []; rdUpdateRow.g_months = []; }
        } else {
            if (rdPrepRow) { rdPrepRow.months = []; rdPrepRow.g_months = []; }
            if (rdUpdateRow) {
                if (rdVal.state === 'renew_in_work_year') {
                    rdUpdateRow.months = [rdVal.validUntilMonth || 1];
                } else if (rdVal.state === 'expired') {
                    rdUpdateRow.months = [1];
                } else {
                    rdUpdateRow.months = [];
                }
                rdUpdateRow.g_months = [];
            }
        }
    }

    const adepCfg = checks && checks.adep;
    if (adepCfg) {
        const adepVal = evaluateDocValidity(adepCfg, rec.hazard_class, wkYear);
        const adepPrepRow = acts.find(a =>
            trLower(a.group).includes(trLower('acil durum')) &&
            trLower(a.desc).includes(trLower('plan hazırlanması'))
        );
        const adepUpdateRow = acts.find(a =>
            trLower(a.group).includes(trLower('acil durum')) &&
            trLower(a.desc).includes(trLower('plan güncellemesi'))
        );
        if (adepCfg.status === 'yapilmadi' || adepVal.state === 'missing') {
            if (adepPrepRow) { adepPrepRow.months = [1]; adepPrepRow.g_months = []; }
            if (adepUpdateRow) { adepUpdateRow.months = []; adepUpdateRow.g_months = []; }
        } else {
            if (adepPrepRow) { adepPrepRow.months = []; adepPrepRow.g_months = []; }
            if (adepUpdateRow) {
                if (adepVal.state === 'renew_in_work_year') {
                    adepUpdateRow.months = [adepVal.validUntilMonth || 1];
                } else if (adepVal.state === 'expired') {
                    adepUpdateRow.months = [1];
                } else {
                    adepUpdateRow.months = [];
                }
                adepUpdateRow.g_months = [];
            }
        }
    }

    // Mevcut 4 periyodik kontrol satırı senkronu
    const syncMap = [
        { key: 'ortam_olcumu', match: 'hijyeni ortam ölçümleri' },
        { key: 'is_ekipmanlari', match: 'iş ekipmanları' },
        { key: 'elektrik', match: 'elektrik ekip' },
        { key: 'yangin', match: 'yangın ekipmanları' }
    ];
    for (const rule of syncMap) {
        const cfg = checks && checks[rule.key];
        if (!cfg) continue;
        const row = acts.find(a => trLower(a.desc).includes(trLower(rule.match)));
        if (!row) continue;
        if (cfg.needed === 'gerek_yok') {
            row.months = [];
            row.g_months = [];
        } else if (cfg.status === 'yapildi') {
            const mNum = extractMonth(cfg.date);
            if (mNum) {
                if (!row.months.includes(mNum)) row.months.push(mNum);
                if (!row.g_months.includes(mNum)) row.g_months.push(mNum);
                row.months.sort((a, b) => a - b);
                row.g_months.sort((a, b) => a - b);
            }
        } else {
            row.months = [1];
            row.g_months = [];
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
        const defaults = getDefaultAnnualDates();
        const evalYear = parseInt(b.eval_year, 10) || defaults.evalYear;
        const workYear = parseInt(b.work_year, 10) || (evalYear + 1);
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
            b.ycp_prep_date || getFirstBusinessDayOfJanuary(workYear),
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

// -------------------------------------------------------------
// YEP (1.0.2 YILLIK EĞİTİM PLANI) HTML ÇIKTI ÜRETİCİ
// -------------------------------------------------------------
function generateYepReport(rec, autoPrint = false) {
    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    let checks = {};
    try { checks = rec.checks_json ? JSON.parse(rec.checks_json) : {}; } catch (_) {}

    const defaults = getDefaultAnnualDates();
    const workYear = parseInt(rec.work_year, 10) || defaults.workYear;
    const ycpPrepDate = rec.ycp_prep_date || getFirstBusinessDayOfJanuary(workYear);
    const hazardClass = rec.hazard_class || 'Çok Tehlikeli';
    const periods = getYdrHazardPeriods(hazardClass);
    const isAz = periods.hazard_label === 'Az Tehlikeli';
    const isCok = periods.hazard_label === 'Çok Tehlikeli';
    const empTotal = parseInt(rec.emp_total, 10) || 0;

    const addYearsFormatted = (rawDate, years) => {
        const p = parseTurkishOrIsoDate(rawDate);
        if (!p) return '';
        const d = new Date(Date.UTC(p.year + years, p.month - 1, p.day));
        return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
    };

    const resolveSyncTraining = (cfg, renewalYears, divisor) => {
        const reqCount = empTotal > 0 ? Math.max(1, Math.ceil(empTotal / divisor)) : 0;
        const needed = cfg && cfg.needed === 'gerek_yok' ? 'gerek_yok' : 'gerekli';
        if (needed === 'gerek_yok') {
            return {
                dateText: 'Kapsam Dışı',
                renewalDate: '-',
                badge: '<span style="color:#64748b;font-weight:700;">Kapsam Dışı</span>',
                reqCountText: '-'
            };
        }
        const done = cfg && cfg.status === 'yapildi';
        if (done) {
            const parsed = parseTurkishOrIsoDate(cfg.date);
            const dt = parsed ? parsed.dateStr : (String(cfg.date || '').trim() || 'Yapıldı');
            const ren = parsed ? addYearsFormatted(parsed.dateStr, renewalYears) : `Ocak ${workYear + renewalYears}`;
            return {
                dateText: esc(dt),
                renewalDate: esc(ren),
                badge: '<span style="color:#166534;font-weight:700;">Yapıldı</span>',
                reqCountText: reqCount > 0 ? `<strong>${reqCount} kişi</strong>` : '-'
            };
        }
        return {
            dateText: `Ocak ${workYear} (Planlandı)`,
            renewalDate: `Ocak ${workYear}`,
            badge: '<span style="color:#9a3412;font-weight:700;">Planlandı</span>',
            reqCountText: reqCount > 0 ? `<strong>${reqCount} kişi</strong>` : '-'
        };
    };

    const iyDiv = isCok ? 10 : (isAz ? 20 : 15);
    const ynDiv = isCok ? 30 : (isAz ? 50 : 40);
    const ilkyardimSync = resolveSyncTraining(checks.ilkyardim, 3, iyDiv);
    const tatbikatSync = resolveSyncTraining(checks.tatbikat, 1, ynDiv);
    const ycCfg = checks.yuksekte_calisma;
    const ycMark = (ycCfg && ycCfg.needed === 'gerekli') ? '✓' : '';

    const sec1 = [
        ['a)', 'Çalışma mevzuatı ile ilgili bilgiler', '30', '15', '15', 'Çalışan personelin haklarını bilmelerini sağlamak.'],
        ['b)', 'Çalışanların yasal hak ve sorumlulukları', '30', '10', '10', 'Çalışanların hak ve sorumluluklarını öğrenmelerini sağlamak.'],
        ['c)', 'İşyeri temizliği ve düzeni', '15', '10', '10', 'İş hijyeni konusunda bilgilendirilmelerini sağlamak.'],
        ['ç)', 'İş kazası ve meslek hastalığından doğan hukuki sonuçlar', '15', '10', '10', '']
    ];
    const sec2 = [
        ['a)', 'Meslek hastalıklarının sebepleri', '30', '30', '5', 'Çalışanları meslek hastalıkları hakkında bilgilendirmek.'],
        ['b)', 'Hastalıktan korunma prensipleri ve korunma tekniklerinin uygulanması', '30', '30', '5', 'Bulaşıcı hastalıklar ve iş hijyeni hakkında bilgilendirmek.'],
        ['c)', 'Biyolojik ve psikososyal risk etmenleri', '15', '15', '10', 'Bu tarz maruziyetlerin engellenmesine dair bilgilendirmek.'],
        ['ç)', 'İlk yardım', '30', '30', '15', 'Etkili ve doğru ilk yardım yöntemleri hakkında bilgilendirmek.'],
        ['d)', 'Bağımlılık yapıcı maddelerin zararları ve teknoloji bağımlılığı', '30', '30', '10', 'Zararları hakkında bilinçlendirmek.']
    ];
    const sec3 = [
        ['a)', 'Kimyasal, fiziksel ve ergonomik risk etmenleri', '30', '15', '10', 'Risklerin maruziyetlerine karşı bilinçlendirme.'],
        ['b)', 'Elle kaldırma ve taşıma', '15', '15', '15', 'Taşıma, kaldırma ve ergonomik risklerden korunmak.'],
        ['c)', 'Parlama ve patlama', '15', '15', '10', 'Parlama, patlama, yangın durumlarında doğru aksiyon.'],
        ['ç)', 'Yangın ve yangından korunma', '30', '30', '30', 'Yangın güvenliği ve korunma yöntemleri.'],
        ['d)', 'İş ekipmanlarının güvenli kullanımı', '45', '30', '15', 'Güvenli kullanım ve iş kazalarından korunmak.'],
        ['e)', 'Ekranlı araçlarla çalışma', '15', '15', '15', 'Doğru çalışma yönteminin yaygınlaştırılması.'],
        ['f)', 'Elektrik, tehlikeleri, riskleri ve önlemleri', '30', '25', '15', 'Elektrikle çalışmalarda riskler ve önlemler.'],
        ['g)', 'İş kazalarının sebepleri ve korunma prensipleri ile tekniklerinin uygulanması', '30', '15', '15', 'İş kazaları sebepleri ve korunma yöntemleri.'],
        ['ğ)', 'Sağlık ve güvenlik işaretleri', '30', '15', '15', 'Sağlık ve güvenlik işaretlerinin anlamları.'],
        ['h)', 'Kişisel koruyucu donanım kullanımı', '30', '15', '10', 'KKD doğru kullanımını sağlamak.'],
        ['ı)', 'İş sağlığı ve güvenliği genel kuralları ve güvenlik kültürü', '15', '15', '15', 'Temel İSG kuralları ve güvenlik kültürü.'],
        ['i)', 'Acil durumlar, tahliye ve kurtarma', '30', '20', '15', 'Acil durum tahliye ve kurtarma kuralları.']
    ];

    const sec4 = isAz
        ? [
            ['a)', 'İşyerinin acil durum planı, risk değerlendirmesi dokümanı', '✓', '-', '-', '10'],
            ['b)', 'Yüksekte çalışma', ycMark, '-', '-', '15'],
            ['c)', 'Kapalı ortamda çalışma', '✓', '-', '-', '10'],
            ['ç)', 'Yangın Tatbikatı ve Söndürme Eğitimi', checks.tatbikat && checks.tatbikat.needed === 'gerek_yok' ? '-' : '✓', '-', '-', '30'],
            ['d)', 'Özel risk taşıyan ekipman ile çalışma', '✓', '-', '-', '15'],
            ['e)', 'Benzeri konular (........................................)', '✓', '-', '-', '15']
        ]
        : [
            ['a)', 'İşyerinin acil durum planı, risk değerlendirmesi dokümanı', '✓', '45', '10', '-'],
            ['b)', 'Patlamadan korunma dokümanı', '✓', '15', '15', '-'],
            ['c)', 'Yüksekte çalışma', ycMark, '360', '180', '-'],
            ['ç)', 'Kapalı ortamda çalışma', '✓', '180', '120', '-'],
            ['d)', 'Yangın Tatbikatı ve Söndürme Eğitimi', checks.tatbikat && checks.tatbikat.needed === 'gerek_yok' ? '-' : '✓', '30', '10', '-'],
            ['e)', 'Radyasyon riskinin bulunduğu ortamlarda çalışma', '✓', '15', '15', '-'],
            ['f)', 'Kaynakla çalışma', '✓', '15', '15', '-'],
            ['g)', 'Özel risk taşıyan ekipman ile çalışma', '✓', '15', '10', '-'],
            ['ğ)', 'Kanserojen veya mutajen maddelerle çalışma', '✓', '15', '10', '-'],
            ['h)', 'Kimyasal veya biyolojik etkenlerle çalışma', '✓', '15', '10', '-'],
            ['ı)', 'Benzeri konular (........................................)', '✓', '15', '15', '-']
        ];

    const renderTopicRows = (rows, hourCt, hourT, hourAt) => rows.map((r, i) => `
        <tr>
            <td class="c">${esc(r[0])}</td>
            <td>${esc(r[1])}</td>
            <td class="c">Her İşe Girişte</td>
            <td class="c y-ct ${isCok ? 'hl' : ''}">${esc(r[2])}</td>
            ${i === 0 ? `<td class="c y-ct ${isCok ? 'hl' : ''}" rowspan="${rows.length}"><strong>${hourCt}</strong></td>` : ''}
            <td class="c y-t ${!isAz && !isCok ? 'hl' : ''}">${esc(r[3])}</td>
            ${i === 0 ? `<td class="c y-t ${!isAz && !isCok ? 'hl' : ''}" rowspan="${rows.length}"><strong>${hourT}</strong></td>` : ''}
            <td class="c y-at ${isAz ? 'hl' : ''}">${esc(r[4])}</td>
            ${i === 0 ? `<td class="c y-at ${isAz ? 'hl' : ''}" rowspan="${rows.length}"><strong>${hourAt}</strong></td>` : ''}
            <td class="c">Tüm Çalışanlar</td>
            <td style="font-size:7.5pt;">${esc(r[5])}</td>
        </tr>`).join('');

    const months = ['OCAK', 'ŞUBAT', 'MART', 'NİSAN', 'MAYIS', 'HAZİRAN', 'TEMMUZ', 'AĞUSTOS', 'EYLÜL', 'EKİM', 'KASIM', 'ARALIK'];
    const renewCfg = checks.egitim_yenileme || {};
    const renewNeeded = renewCfg.needed === 'gerekli';
    const rawRenewMonth = parseInt(renewCfg.month, 10) || 0;
    const validRenewMonth = (renewNeeded && rawRenewMonth >= 1 && rawRenewMonth <= 12) ? rawRenewMonth : 0;
    const renewHeaderNote = validRenewMonth
        ? `Planlanan Yenileme Ayı: <strong>${months[validRenewMonth - 1]}</strong>`
        : 'Durum: <strong>Yenileme Gerekli Değil</strong>';

    const yepHeaderHtml = `
  <table class="yep-header">
    <tr>
      <th colspan="6" class="yep-title">${workYear} YILI İSG YILLIK EĞİTİM PLANI (1.0.2 YEP)</th>
    </tr>
    <tr class="yep-meta">
      <td style="width:32%;"><strong>İşyeri:</strong> ${esc(rec.company_name)}</td>
      <td style="width:18%;"><strong>SGK No:</strong> ${esc(rec.sgk_sicil_no || '-')}</td>
      <td style="width:12%;"><strong>NACE:</strong> ${esc(rec.nace_code || '-')}</td>
      <td style="width:14%;" class="c"><strong>Sınıf:</strong> ${esc(periods.hazard_label)}</td>
      <td style="width:11%;" class="c"><strong>Tarih:</strong> ${esc(ycpPrepDate)}</td>
      <td style="width:13%;" class="c"><strong>ÇT:</strong>16s | <strong>T:</strong>12s | <strong>AT:</strong>8s</td>
    </tr>
  </table>`;

    const yepHeaderPage2Html = `
  <table class="yep-header">
    <tr>
      <th colspan="4" class="yep-title yep-title-sm">${workYear} YILI İSG YILLIK EĞİTİM PLANI (1.0.2 YEP) — Sayfa 2 / 2</th>
    </tr>
    <tr class="yep-meta">
      <td style="width:42%;"><strong>İşyeri:</strong> ${esc(rec.company_name)}</td>
      <td style="width:22%;"><strong>SGK No:</strong> ${esc(rec.sgk_sicil_no || '-')}</td>
      <td style="width:18%;" class="c"><strong>Sınıf:</strong> ${esc(periods.hazard_label)}</td>
      <td style="width:18%;" class="c"><strong>Tarih:</strong> ${esc(ycpPrepDate)}</td>
    </tr>
  </table>`;

    const signBlock = `
        <table class="sign-table">
            <tr>
                <th>İş Güvenliği Uzmanı</th>
                <th>İşyeri Hekimi</th>
                <th>İşveren / İşveren Vekili</th>
            </tr>
            <tr>
                <td><div class="sign-name">${esc(rec.igu_name || 'İş Güvenliği Uzmanı')}</div><div class="sign-cert">${rec.igu_cert_no ? 'Belge No: ' + esc(rec.igu_cert_no) : '&nbsp;'}</div></td>
                <td><div class="sign-name">${esc(rec.ih_name || 'İşyeri Hekimi')}</div><div class="sign-cert">${rec.ih_cert_no ? 'Belge No: ' + esc(rec.ih_cert_no) : '&nbsp;'}</div></td>
                <td><div class="sign-name">${esc(rec.employer_rep || rec.company_name || 'İşveren / İşveren Vekili')}</div><div class="sign-cert">İmza / Kaşe</div></td>
            </tr>
        </table>`;

    return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<title>${workYear} Yılı İSG Yıllık Eğitim Planı — ${esc(rec.company_name)}</title>
<style>
  @page { size: A4 landscape; margin: 6mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  html, body { font-family: Arial, Helvetica, sans-serif; font-size: 7.2pt; color: #000; margin: 0; padding: 0; background: #e2e8f0; }
  .yep-toolbar { width: 285mm; margin: 10px auto 8px; display: flex; justify-content: space-between; align-items: center; background: #eff6ff; border: 1px solid #93c5fd; padding: 6px 12px; border-radius: 6px; }
  .yep-page { width: 285mm; min-height: 192mm; margin: 0 auto 12px; padding: 4mm; background: #fff; box-shadow: 0 2px 10px rgba(15,23,42,0.12); display: flex; flex-direction: column; overflow: hidden; }
  .yep-header { width: 100%; border-collapse: collapse; margin-bottom: 3.5px; flex-shrink: 0; }
  .yep-header td, .yep-header th { border: 1px solid #000; padding: 2px 4.5px; color: #000; }
  .yep-title { background: #dbeafe; font-size: 11.5pt; font-weight: 900; text-align: center; letter-spacing: 0.4px; }
  .yep-title-sm { font-size: 10pt; }
  .yep-meta { font-size: 7pt; background: #f8fafc; }
  .yep-table { width: 100%; border-collapse: collapse; margin-bottom: 3.5px; table-layout: fixed; }
  .yep-table th, .yep-table td { border: 1px solid #000; padding: 1.5px 3px; vertical-align: middle; line-height: 1.14; color: #000; word-wrap: break-word; overflow-wrap: break-word; }
  .yep-table thead th { background: #dbeafe; font-size: 6.8pt; font-weight: 700; text-align: center; color: #000; }
  .yep-table tr { page-break-inside: avoid; break-inside: avoid; }
  .sec-row td { background: #eff6ff; font-weight: 700; font-size: 7pt; color: #000; padding: 2px 3.5px; }
  .c { text-align: center; }
  .y-ct { background: #fffdf5; }
  .y-t { background: #fffbeb; }
  .y-at { background: #f8fafc; }
  .hl { background: #fef08a !important; font-weight: 700; }
  .yep-month-th { background: #eff6ff; font-size: 6.5pt; padding: 2px 2px; width: 8.333%; font-weight: 700; }
  .yep-month-cell { height: 20px; font-weight: 700; font-size: 7.4pt; text-align: center; }
  .yep-month-active { background: #dcfce7 !important; color: #14532d !important; font-weight: 900; }
  .sync-note { font-size: 6.6pt; color: #000; margin-top: 2px; padding: 1px 0; flex-shrink: 0; }
  .sign-table { width: 100%; border-collapse: collapse; margin-top: auto; flex-shrink: 0; page-break-inside: avoid; break-inside: avoid; }
  .sign-table th { border: 1px solid #000; background: #eff6ff; font-size: 7.2pt; padding: 2.5px; width: 33.333%; color: #000; }
  .sign-table td { border: 1px solid #000; height: 42px; text-align: center; vertical-align: bottom; padding: 3px 4px; color: #000; }
  .sign-name { font-size: 7.6pt; font-weight: 700; color: #000; }
  .sign-cert { font-size: 6.5pt; color: #000; }
  @media print {
    html, body { width: 100% !important; height: auto !important; background: #fff !important; margin: 0 !important; padding: 0 !important; }
    .no-print { display: none !important; }
    .yep-page {
      width: 100% !important;
      max-width: 100% !important;
      height: 192mm !important;
      min-height: 192mm !important;
      max-height: 192mm !important;
      margin: 0 !important;
      padding: 0 !important;
      box-shadow: none !important;
      overflow: hidden !important;
      display: flex !important;
      flex-direction: column !important;
      page-break-after: always !important;
      break-after: page !important;
    }
    .yep-page:last-of-type {
      page-break-after: auto !important;
      break-after: auto !important;
    }
  }
</style>
</head>
<body>
  <div class="no-print yep-toolbar">
    <strong>1.0.2 YEP — ${esc(rec.company_name)} (${workYear})</strong>
    <button onclick="window.print()" style="background:#1d4ed8;color:#fff;border:none;padding:6px 12px;border-radius:4px;font-weight:700;cursor:pointer;">Yazdır / PDF Kaydet</button>
  </div>

  <div class="yep-page">
    ${yepHeaderHtml}

    <table class="yep-table">
      <thead>
        <tr>
          <th style="width:3%;">No</th>
          <th style="width:28%;">EĞİTİM KONULARI</th>
          <th style="width:10%;">EĞİTİM TARİHİ</th>
          <th style="width:4%;">ÇT dk</th><th style="width:4%;">ÇT s</th>
          <th style="width:4%;">T dk</th><th style="width:4%;">T s</th>
          <th style="width:4%;">AT dk</th><th style="width:4%;">AT s</th>
          <th style="width:10%;">KATILANLAR</th>
          <th style="width:21%;">EĞİTİMİN HEDEF VE AMACI</th>
        </tr>
      </thead>
      <tbody>
        <tr class="sec-row"><td colspan="11">1- TEMEL EĞİTİM (Her işe girişte — İş başı tarihine göre 3 ay içerisinde tamamlanır.)</td></tr>
        ${renderTopicRows(sec1, '2.0', '1.0', '1.0')}
        <tr class="sec-row"><td colspan="11">2- SAĞLIK KONULARI</td></tr>
        ${renderTopicRows(sec2, '3.0', '3.0', '1.0')}
        <tr class="sec-row"><td colspan="11">3- TEKNİK KONULAR</td></tr>
        ${renderTopicRows(sec3, '7.0', '5.0', '4.0')}
      </tbody>
    </table>

    ${signBlock}
  </div>

  <div class="yep-page">
    ${yepHeaderPage2Html}

    <table class="yep-table">
      <thead>
        <tr>
          <th style="width:4%;">No</th>
          <th style="width:36%;">4- İşe ve işyerine özgü riskler (${isAz ? 'Az Tehlikeli Sınıf' : 'Tehlikeli / Çok Tehlikeli Sınıf'})</th>
          <th style="width:6%;">Durum</th>
          <th style="width:12%;">Eğitim Tarihi</th>
          <th style="width:7%;">ÇT (dk)</th>
          <th style="width:7%;">T (dk)</th>
          <th style="width:7%;">AT (dk)</th>
          <th style="width:21%;">Katılanlar / Not</th>
        </tr>
      </thead>
      <tbody>
        ${sec4.map(r => `
          <tr>
            <td class="c">${esc(r[0])}</td>
            <td>${esc(r[1])}</td>
            <td class="c" style="font-weight:900;color:${r[2] === '✓' ? '#166534' : '#64748b'};">${esc(r[2])}</td>
            <td class="c">Her İşe Girişte</td>
            <td class="c y-ct ${isCok ? 'hl' : ''}">${esc(r[3])}</td>
            <td class="c y-t ${!isAz && !isCok ? 'hl' : ''}">${esc(r[4])}</td>
            <td class="c y-at ${isAz ? 'hl' : ''}">${esc(r[5])}</td>
            <td class="c">Tüm Çalışan Personel</td>
          </tr>`).join('')}
      </tbody>
    </table>

    <table class="yep-table" data-yep-section="5">
      <tbody>
        <tr class="sec-row"><td colspan="12">5- TEMEL EĞİTİM (Yenileme) — ${workYear} Yılı Planlanan Ders Saati: <strong>${periods.egitim_hours}.00 Saat</strong> (${esc(periods.egitim_freq)}) — ${renewHeaderNote}</td></tr>
        <tr>${months.map(m => `<th class="yep-month-th">${m}</th>`).join('')}</tr>
        <tr>${months.map((_, idx) => {
            const isActive = validRenewMonth > 0 && (idx + 1) === validRenewMonth;
            return `<td class="yep-month-cell${isActive ? ' yep-month-active' : ''}">${isActive ? periods.egitim_hours + ' s' : ''}</td>`;
        }).join('')}</tr>
      </tbody>
    </table>

    <table class="yep-table">
      <thead>
        <tr>
          <th style="width:3%;">No</th>
          <th style="width:21%;">6- MESLEKİ EĞİTİMLER</th>
          <th style="width:14%;">Eğitim Tarihi / Durum</th>
          <th style="width:11%;">Kişi Sayısı</th>
          <th style="width:8%;">Yenileme Periyodu</th>
          <th style="width:10%;">Yenileme Tarihi</th>
          <th style="width:11%;">Katılanlar</th>
          <th style="width:22%;">Eğitimin Hedef ve Amacı</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="c">a)</td>
          <td><strong>Sertifikalı İlk Yardımcı Eğitimi</strong></td>
          <td class="c">${ilkyardimSync.badge}<br>${ilkyardimSync.dateText}</td>
          <td class="c" style="font-size:6.6pt;">1/10 ÇT | 1/15 T | 1/20 AT<br>${ilkyardimSync.reqCountText}</td>
          <td class="c">3 Yılda Bir</td>
          <td class="c"><strong>${ilkyardimSync.renewalDate}</strong></td>
          <td class="c">Acil durum ilkyardımcı personel</td>
          <td style="font-size:6.8pt;">Herhangi bir ilkyardımlı vakada hayati ilkyardım müdahalesini yapabilmek.</td>
        </tr>
        <tr>
          <td class="c">b)</td>
          <td><strong>Yangın Tatbikatı ve Söndürme Eğitimi</strong></td>
          <td class="c">${tatbikatSync.badge}<br>${tatbikatSync.dateText}</td>
          <td class="c" style="font-size:6.6pt;">1/30 ÇT | 1/40 T | 1/50 AT<br>${tatbikatSync.reqCountText}</td>
          <td class="c">Her Yıl</td>
          <td class="c"><strong>${tatbikatSync.renewalDate}</strong></td>
          <td class="c">Tüm Çalışan Personel</td>
          <td style="font-size:6.8pt;">Acil durum tahliye ve yangına ilk müdahale tatbikatı uygulanması.</td>
        </tr>
        <tr>
          <td class="c">c)</td>
          <td>İş Makinaları Operatörlük Eğitimi</td>
          <td class="c">Operatör değişikliğinde / işe girişte</td>
          <td class="c">-</td>
          <td class="c">Süresiz</td>
          <td class="c">-</td>
          <td class="c">İş Makinalarında Çalışan Personel</td>
          <td style="font-size:6.6pt;">KTK 42. Madde uyarınca MEB onaylı operatörlük belgesi alınması zorunludur.</td>
        </tr>
        <tr>
          <td class="c">ç)</td>
          <td>MYK Eğitimi</td>
          <td class="c">Her İşe Girişte</td>
          <td class="c">-</td>
          <td class="c">Yönetmelik</td>
          <td class="c">-</td>
          <td class="c">MYK Gerektiren Personel</td>
          <td style="font-size:6.8pt;">MYK Yönetmeliğine uygun şekilde takip edilir.</td>
        </tr>
        <tr>
          <td class="c">d)</td>
          <td>SRC Belgeleri Eğitimi</td>
          <td class="c">Her İşe Girişte</td>
          <td class="c">-</td>
          <td class="c">SRC1-4 Süresiz<br>SRC5 5 Yıl</td>
          <td class="c">-</td>
          <td class="c">SRC Gerektiren Personel</td>
          <td style="font-size:6.8pt;">Ticari araç kullanacak sürücü belgeleri takibi.</td>
        </tr>
        <tr>
          <td class="c">e)</td>
          <td>Psikoteknik Analiz Eğitimi</td>
          <td class="c">Her İşe Girişte</td>
          <td class="c">-</td>
          <td class="c">5 Yılda Bir</td>
          <td class="c">-</td>
          <td class="c">SRC Gerektiren Personel</td>
          <td style="font-size:6.8pt;">SRC belgeli ticari araç kullanacak personel için değerlendirme.</td>
        </tr>
        <tr>
          <td class="c">f)</td>
          <td>İş Başı Eğitimi</td>
          <td class="c">Her İşe Girişte / Bölüm Değişikliğinde</td>
          <td class="c">-</td>
          <td class="c">-</td>
          <td class="c">-</td>
          <td class="c">Tüm Çalışan Personel</td>
          <td style="font-size:6.8pt;">İşe ve bölüme özgü saha oryantasyon ve güvenli çalışma bilgilendirmesi.</td>
        </tr>
      </tbody>
    </table>
    <div class="sync-note">* Sertifikalı İlk Yardımcı Eğitimi ve Yangın Tatbikatı / Söndürme Eğitimi satırları 1. Adım saha durumu verileriyle otomatik senkronlanır. (Cankaya OSGB)</div>

    ${signBlock}
  </div>
  ${autoPrint ? '<script>window.onload = () => setTimeout(() => window.print(), 300);</script>' : ''}
</body>
</html>`;
}

app.get('/api/annual-evals/:id/reports/yep', (req, res) => {
    try {
        const rec = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(req.params.id);
        if (!rec) return res.status(404).send('Kayıt bulunamadı');
        if (!canAccessAnnualEval(req, rec)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');
        const autoPrint = req.query.autoprint === '1' || req.query.autoprint === 'true';
        const html = generateYepReport(rec, autoPrint);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});

app.get('/api/annual-evals/:id/reports/yep-download-pdf', (req, res) => {
    const rec = db.prepare('SELECT * FROM annual_evaluations WHERE id=?').get(req.params.id);
    if (!rec) return res.status(404).send('Kayıt bulunamadı');
    if (!canAccessAnnualEval(req, rec)) return res.status(403).send('Bu rapora erişim yetkiniz yok.');
    const clean = safeAsciiFilename(rec.company_name || 'Sirket');
    runtime.renderEdgePdf(`http://127.0.0.1:${PORT}/api/annual-evals/${rec.id}/reports/yep`, `annual_yep_${rec.id}`, `YEP_Yillik_Egitim_Plani_${clean}`, res);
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
            `http://127.0.0.1:${PORT}/api/annual-evals/${rec.id}/reports/ycp-download-pdf`,
            `http://127.0.0.1:${PORT}/api/annual-evals/${rec.id}/reports/yep-download-pdf`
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
        res.setHeader('Content-Disposition', `attachment; filename="Yil_Sonu_YDR_YCP_YEP_${clean}.pdf"`);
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
