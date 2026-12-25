/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
// Update ADEP report generator in server.js to use the exact templates with variable substitution

const express = require('express');

const cors = require('cors');

const path = require('path');


const { execSync } = require('child_process');

const fs = require('fs');

const os = require('os');

const { execFile } = require('child_process');




const app = express();

const PORT = process.env.PORT || 8000;

const runtime = require('./lib/runtime');
const naceService = require('./lib/nace_service');
const { db, DB_PATH, reloadDbFromFile } = require('./lib/db_bootstrap');
const { normalizeTr, safeAsciiFilename, calculateLegalQuotas } = runtime;
const { registerDataTransferRoutes } = require('./routes/data_transfer_routes');
const { registerRiskReportRoutes } = require('./routes/risk_report_routes');
const { registerAdepAndAssignmentRoutes } = require('./routes/adep_and_assignment_routes');
const { registerAnnualRoutes } = require('./routes/annual_routes');
runtime.PORT = PORT;







process.on('uncaughtException', (err) => {
    console.error('CRITICAL Uncaught Exception intercepted:', err);
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('CRITICAL Unhandled Rejection at:', promise, 'reason:', reason);
});



app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ extended: true, limit: '100mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Multi-User Auth, Admin Panel & Author (Yazar) Library Approval / Bulk Import Routes
const { registerAuthAndAuthorRoutes } = require('./auth_and_author_routes');
const { submitPendingLibraryRisk } = registerAuthAndAuthorRoutes(app, db, normalizeTr);

// Assign legacy companies (created before multi-user) to default uzman1 account so new user accounts start clean
try {
    const defaultUser = db.prepare("SELECT id FROM users WHERE role = 'user' ORDER BY id ASC LIMIT 1").get();
    if (defaultUser) {
        db.prepare('UPDATE companies SET created_by_user_id = ? WHERE created_by_user_id IS NULL').run(defaultUser.id);
    }
} catch (_) {}

// Helper: Legal quota calculation (Birebir Excel ANA BİLGİ GİRİŞİ A36, F36, L36, Q36 Formülleri)



// 1. Stats

app.get('/api/stats', (req, res) => {

    try {

        const naceCount = db.prepare('SELECT COUNT(*) as c FROM nace_codes').get().c;

        const riskCount = db.prepare('SELECT COUNT(*) as c FROM risk_library').get().c;

        const actCount = db.prepare('SELECT COUNT(DISTINCT activity) as c FROM risk_library').get().c;

        const companyCount = db.prepare('SELECT COUNT(*) as c FROM companies').get().c;

        const empCount = db.prepare('SELECT COUNT(*) as c FROM employees WHERE is_active=1').get().c;

        const adepCount = db.prepare('SELECT COUNT(*) as c FROM adep_modules').get().c;



        res.json({

            nace_count: naceCount,

            risk_count: riskCount,

            activity_count: actCount,

            company_count: companyCount,

            employee_count: empCount,

            adep_count: adepCount

        });

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



// 2. NACE (Single Source: nace_codes + data/nace_codes.json via lib/nace_service.js)

app.get('/api/nace', (req, res) => {
    try {
        const q = (req.query.q || '').trim();
        const limit = parseInt(req.query.limit, 10) || 20;
        if (!q) return res.json([]);
        res.json(naceService.searchNace(db, q, limit));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/nace/lookup', (req, res) => {
    try {
        const code = (req.query.code || '').trim();
        if (!code) return res.json({ found: false, item: null });
        const item = naceService.lookupNaceByCode(db, code);
        if (!item) return res.json({ found: false, item: null });
        res.json({ found: true, item });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});



// 3. Companies CRUD

app.get('/api/companies', (req, res) => {
    try {
        const userId = req.user ? req.user.id : 0;
        const { expireVacationsIfNeeded, getTodayStr } = require('./office_features_routes');
        expireVacationsIfNeeded(db);
        const today = getTodayStr();

        const rows = db.prepare(`
            SELECT c.*,
                   (SELECT COUNT(*) FROM company_risks cr WHERE cr.company_id = c.id) as risk_count,
                   u.full_name as owner_full_name,
                   u.is_on_vacation as owner_on_vacation,
                   u.vacation_start as owner_vacation_start,
                   u.vacation_end as owner_vacation_end
            FROM companies c
            LEFT JOIN users u ON u.id = c.created_by_user_id
            WHERE c.created_by_user_id = ?
               OR (
                   u.id IS NOT NULL
                   AND u.role = 'user'
                   AND u.is_on_vacation = 1
                   AND (u.vacation_start IS NULL OR u.vacation_start = '' OR u.vacation_start <= ?)
                   AND (u.vacation_end IS NULL OR u.vacation_end = '' OR u.vacation_end >= ?)
               )
            ORDER BY CASE WHEN c.created_by_user_id = ? THEN 0 ELSE 1 END, c.id DESC
        `).all(userId, today, today, userId);

        const companies = rows.map(c => ({
            ...c,
            is_vacation_shared: c.created_by_user_id !== userId,
            quotas: calculateLegalQuotas(c.employee_count_total, c.hazard_class)
        }));

        res.json(companies);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 3b. Step 3 Pre-Export Readiness & Mevzuat Check
app.get('/api/companies/:id/readiness-check', (req, res) => {
    try {
        const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(req.params.id);
        if (!company) return res.status(404).json({ error: 'Firma bulunamadı' });

        const quotas = calculateLegalQuotas(company.employee_count_total, company.hazard_class);
        const riskCount = db.prepare('SELECT COUNT(*) as c FROM company_risks WHERE company_id = ?').get(company.id).c;
        const issues = [];

        if (!String(company.nace_code || '').trim()) {
            issues.push({ step: 'anabilgi', severity: 'warn', text: 'NACE kodu boş bırakılmış.' });
        }
        if (!String(company.sgk_sicil_no || '').trim()) {
            issues.push({ step: 'anabilgi', severity: 'warn', text: 'SGK Sicil Numarası boş bırakılmış.' });
        }
        if (!String(company.employer_name || '').trim()) {
            issues.push({ step: 'anabilgi', severity: 'warn', text: 'İşveren / İşveren Vekili adı boş.' });
        }
        if (!String(company.specialist_name || '').trim()) {
            issues.push({ step: 'anabilgi', severity: 'error', text: 'İş Güvenliği Uzmanı atanmamış.' });
        }
        if (!String(company.doctor_name || '').trim()) {
            issues.push({ step: 'anabilgi', severity: 'warn', text: 'İşyeri Hekimi atanmamış.' });
        }

        const countFilled = (arr) => arr.filter(v => String(v || '').trim().length > 0).length;
        const repFilled = countFilled([company.rep1_name || company.employee_rep, company.rep2_name, company.rep3_name, company.rep4_name, company.rep5_name, company.rep6_name]);
        if (quotas.calisan_temsilcisi > 0 && repFilled < quotas.calisan_temsilcisi) {
            issues.push({ step: 'anabilgi', severity: 'warn', text: `Çalışan Temsilcisi eksik (${repFilled}/${quotas.calisan_temsilcisi}).` });
        }

        const empCount = parseInt(company.employee_count_total, 10) || 0;
        const ilkFilled = countFilled([company.emergency_ilkyardim_leader, company.emergency_ilkyardim_member1, company.emergency_ilkyardim_member2, company.emergency_ilkyardim_member3, company.emergency_ilkyardim_member4, company.emergency_ilkyardim_member5, company.emergency_ilkyardim_member6]);
        if (quotas.ilkyardim > 0 && ilkFilled < quotas.ilkyardim) {
            issues.push({ step: 'anabilgi', severity: 'warn', text: `İlkyardım Ekibi eksik (${ilkFilled}/${quotas.ilkyardim}).` });
        }

        if (empCount <= 10) {
            const destekFilled = countFilled([company.emergency_koruma_leader || company.support_staff]);
            if (destekFilled < 1) {
                issues.push({ step: 'anabilgi', severity: 'warn', text: 'Destek Elemanı (<10 çalışan) atanmamış.' });
            }
        } else {
            const sondFilled = countFilled([company.emergency_sondurme_leader, company.emergency_sondurme_member1, company.emergency_sondurme_member2, company.emergency_sondurme_member3, company.emergency_sondurme_member4, company.emergency_sondurme_member5, company.emergency_sondurme_member6]);
            const kurtFilled = countFilled([company.emergency_kurtarma_leader, company.emergency_kurtarma_member1, company.emergency_kurtarma_member2, company.emergency_kurtarma_member3, company.emergency_kurtarma_member4, company.emergency_kurtarma_member5, company.emergency_kurtarma_member6]);
            const korFilled = countFilled([company.emergency_koruma_leader, company.emergency_koruma_member1, company.emergency_koruma_member2, company.emergency_koruma_member3, company.emergency_koruma_member4, company.emergency_koruma_member5, company.emergency_koruma_member6]);
            if (quotas.sondurme > 0 && sondFilled < quotas.sondurme) {
                issues.push({ step: 'anabilgi', severity: 'warn', text: `Söndürme Ekibi eksik (${sondFilled}/${quotas.sondurme}).` });
            }
            if (quotas.kurtarma > 0 && kurtFilled < quotas.kurtarma) {
                issues.push({ step: 'anabilgi', severity: 'warn', text: `Arama-Kurtarma-Tahliye Ekibi eksik (${kurtFilled}/${quotas.kurtarma}).` });
            }
            if (quotas.koruma > 0 && korFilled < quotas.koruma) {
                issues.push({ step: 'anabilgi', severity: 'warn', text: `Koruma Ekibi eksik (${korFilled}/${quotas.koruma}).` });
            }
        }

        if (riskCount === 0) {
            issues.push({ step: 'risks', severity: 'error', text: 'Risk matrisinde henüz hiç risk maddesi bulunmuyor.' });
        }

        res.json({
            ready: issues.length === 0,
            risk_count: riskCount,
            issues
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});



app.get('/api/companies/:id', (req, res) => {

    try {

        const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(req.params.id);

        if (!company) return res.status(404).json({ error: 'Firma bulunamadı' });

        company.quotas = calculateLegalQuotas(company.employee_count_total, company.hazard_class);

        res.json(company);

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



function updateCompanyAllFields(id, b) {
    const totalEmp = parseInt(b.employee_count_total) || 
        ((parseInt(b.employee_count_male) || 0) + (parseInt(b.employee_count_female) || 0) + (parseInt(b.employee_count_young) || 0) + (parseInt(b.employee_count_child) || 0)) || 1;
    const isUnder10 = totalEmp <= 10;

    // 10 ve daha az çalışanı olan işyerlerinde mevzuat gereği tek Destek Elemanı (Söndürme/Kurtarma/Koruma)
    // ve İlkyardımcı yeterlidir; Haberleşme, Kimyasal ve Ekip Lideri atanmaz.
    const cleanStaff = b.support_staff || '';
    const korumaLead = isUnder10 ? (cleanStaff || b.emergency_koruma_leader || '') : (b.emergency_koruma_leader || '');
    const sondurmeLead = isUnder10 ? '' : (b.emergency_sondurme_leader || '');
    const kurtarmaLead = isUnder10 ? '' : (b.emergency_kurtarma_leader || '');
    const haberLead = isUnder10 ? '' : (b.emergency_haberlesme_leader || '');
    const haberPhone = isUnder10 ? '' : (b.emergency_haberlesme_phone || '');
    const kimyaLead = isUnder10 ? '' : (b.emergency_kimyasal_leader || '');
    const kimyaPhone = isUnder10 ? '' : (b.emergency_kimyasal_phone || '');
    const teamLead = isUnder10 ? '' : (b.emergency_team_leader || '');
    const teamLeadPhone = isUnder10 ? '' : (b.emergency_team_leader_phone || '');

    // Varsayılan OSGB ve Çevre İşyerleri Bilgileri (Excel Master Şablonu)
    const defaultOsgbName = 'CANKAYA Ortak Sağlık Güvenlik Birimi Mühendislik, Eğitim Danışmanlık Hizmetleri Sanayii ve Tic. Ltd. Şti.';
    const defaultOsgbCert = '07.09.2023 / OSGB-4501';
    const defaultOsgbTax = '862105-ORTAK SAGLIK VE GÜVENLIK BIRIMLERININ (OSGB) FAALIYETLERI / 01.08.2023';
    const defaultOsgbPhone = '0532 402 94 61';
    const defaultOsgbEmail = 'info@cankayaosgb.com';
    const defaultOsgbAddress = 'Üçevler Mah.Özkan Sokak No:1 Daire:5';
    const defaultSurroundings = 'Burada mevcut acil durumlar dışında dışarıdan gelebilecek herhangi bir acildurum gerektirecek tehlikeler yoktur.Kayma, takılma, düşme ve trafik kazası için ilk yardımcı personel, acil durum ekibi ile kişiye olay yerinde müdahalede bulunmalı.aynı zamanda ileri tıbbi müdahale ve tedavi için 112 sağlık ekipleri ile iletişime geçilmelidir.';

    // NACE kodundan otomatik Faaliyet Alanı ve standart kod türetme (tek kaynak)
    let workplaceType = (b.workplace_type || '').trim();
    let normalizedNaceCode = b.nace_code || '';
    if (b.nace_code) {
        try {
            const nRow = naceService.lookupNaceByCode(db, b.nace_code);
            if (nRow) {
                normalizedNaceCode = nRow.code;
                if (!workplaceType && nRow.description) {
                    workplaceType = nRow.description;
                }
            }
        } catch (e) {
            console.error('NACE lookup in updateCompanyAllFields error:', e);
        }
    }

    db.prepare(`
        UPDATE companies SET
            name=?, sgk_sicil_no=?, tax_office=?, tax_no=?, nace_code=?, hazard_class=?, workplace_type=?,
            address_merkez=?, address_santiye=?, phone=?, email=?, employer_name=?, isg_katip_approval_date=?,
            contract_date=?, revision_no=?, revision_date=?, revision_01_date=?, revision_02_date=?,
            rd_realization_date=?, rd_validity_date=?, ct_assignment_date=?, rd_team_assignment_date=?,
            emergency_teams_assignment_date=?, rd_training_date=?, adep_training_date=?, active_year=?,
            specialist_name=?, specialist_cert_no=?, specialist_phone=?,
            doctor_name=?, doctor_cert_no=?, doctor_phone=?,
            dsp_name=?, dsp_cert_no=?, dsp_phone=?,
            osgb_name=?, osgb_cert_no=?, osgb_tax_office=?, osgb_phone=?, osgb_email=?, osgb_address=?,
            sgk_coordinator=?,
            employee_count_male=?, employee_count_female=?, employee_count_young=?, employee_count_child=?, employee_count_disabled=?, employee_count_total=?,
            rep1_name=?, rep1_phone=?, rep2_name=?, rep2_phone=?, rep3_name=?, rep3_phone=?, rep4_name=?, rep4_phone=?, rep5_name=?, rep5_phone=?, rep6_name=?, rep6_phone=?,
            employee_rep=?, support_staff=?, knowledgeable_worker=?,
            emergency_ilkyardim_leader=?, emergency_ilkyardim_phone=?, emergency_ilkyardim_member1=?, emergency_ilkyardim_member2=?, emergency_ilkyardim_member3=?, emergency_ilkyardim_member4=?, emergency_ilkyardim_member5=?, emergency_ilkyardim_member6=?,
            emergency_sondurme_leader=?, emergency_sondurme_phone=?, emergency_sondurme_member1=?, emergency_sondurme_member2=?, emergency_sondurme_member3=?, emergency_sondurme_member4=?, emergency_sondurme_member5=?, emergency_sondurme_member6=?,
            emergency_kurtarma_leader=?, emergency_kurtarma_phone=?, emergency_kurtarma_member1=?, emergency_kurtarma_member2=?, emergency_kurtarma_member3=?, emergency_kurtarma_member4=?, emergency_kurtarma_member5=?, emergency_kurtarma_member6=?,
            emergency_koruma_leader=?, emergency_koruma_phone=?, emergency_koruma_member1=?, emergency_koruma_member2=?, emergency_koruma_member3=?, emergency_koruma_member4=?, emergency_koruma_member5=?, emergency_koruma_member6=?,
            emergency_haberlesme_leader=?, emergency_haberlesme_phone=?,
            emergency_kimyasal_leader=?, emergency_kimyasal_phone=?,
            emergency_team_leader=?, emergency_team_leader_phone=?,
            surroundings_notes=?, ct_announcement_date=?, ct_validity_date=?,
            risk_reasons=?
        WHERE id=?
    `).run(
        b.name || '', b.sgk_sicil_no || '', b.tax_office || '', b.tax_no || '', normalizedNaceCode || '', b.hazard_class || 'Çok Tehlikeli',
        workplaceType || '', b.address_merkez || '', b.address_santiye || '', b.phone || '', b.email || '',
        b.employer_name || '', b.isg_katip_approval_date || '',
        b.contract_date || '', b.revision_no || '00', b.revision_date || '', b.revision_01_date || '', b.revision_02_date || '',
        b.rd_realization_date || '', b.rd_validity_date || '', b.ct_assignment_date || '', b.rd_team_assignment_date || '',
        b.emergency_teams_assignment_date || '', b.rd_training_date || '', b.adep_training_date || '', b.active_year || 2026,
        b.specialist_name || '', b.specialist_cert_no || '', b.specialist_phone || '',
        b.doctor_name || '', b.doctor_cert_no || '', b.doctor_phone || '',
        b.dsp_name || '', b.dsp_cert_no || '', b.dsp_phone || '',
        b.osgb_name || defaultOsgbName, b.osgb_cert_no || defaultOsgbCert, b.osgb_tax_office || defaultOsgbTax, b.osgb_phone || defaultOsgbPhone, b.osgb_email || defaultOsgbEmail, b.osgb_address || defaultOsgbAddress,
        b.sgk_coordinator || '',
        parseInt(b.employee_count_male) || 0, parseInt(b.employee_count_female) || 0, parseInt(b.employee_count_young) || 0, parseInt(b.employee_count_child) || 0, parseInt(b.employee_count_disabled) || 0, totalEmp,
        b.rep1_name || '', b.rep1_phone || '', b.rep2_name || '', b.rep2_phone || '', b.rep3_name || '', b.rep3_phone || '', b.rep4_name || '', b.rep4_phone || '', b.rep5_name || '', b.rep5_phone || '', b.rep6_name || '', b.rep6_phone || '',
        b.rep1_name || b.employee_rep || '', cleanStaff, b.knowledgeable_worker || '',
        b.emergency_ilkyardim_leader || '', b.emergency_ilkyardim_phone || '', b.emergency_ilkyardim_member1 || '', b.emergency_ilkyardim_member2 || '', b.emergency_ilkyardim_member3 || '', b.emergency_ilkyardim_member4 || '', b.emergency_ilkyardim_member5 || '', b.emergency_ilkyardim_member6 || '',
        sondurmeLead, isUnder10 ? '' : (b.emergency_sondurme_phone || ''), b.emergency_sondurme_member1 || '', b.emergency_sondurme_member2 || '', b.emergency_sondurme_member3 || '', b.emergency_sondurme_member4 || '', b.emergency_sondurme_member5 || '', b.emergency_sondurme_member6 || '',
        kurtarmaLead, isUnder10 ? '' : (b.emergency_kurtarma_phone || ''), b.emergency_kurtarma_member1 || '', b.emergency_kurtarma_member2 || '', b.emergency_kurtarma_member3 || '', b.emergency_kurtarma_member4 || '', b.emergency_kurtarma_member5 || '', b.emergency_kurtarma_member6 || '',
        korumaLead, b.emergency_koruma_phone || '', b.emergency_koruma_member1 || '', b.emergency_koruma_member2 || '', b.emergency_koruma_member3 || '', b.emergency_koruma_member4 || '', b.emergency_koruma_member5 || '', b.emergency_koruma_member6 || '',
        haberLead, haberPhone,
        kimyaLead, kimyaPhone,
        teamLead, teamLeadPhone,
        b.surroundings_notes || defaultSurroundings, b.ct_announcement_date || '', b.ct_validity_date || '',
        b.risk_reasons || '8',
        id
    );
}

// -------------------------------------------------------------
// İSG-KATİP SÖZLEŞME PDF AYRIŞTIRICI API
// (Uzman ve Hekim Sözleşmelerini Otomatik Okuyup Bilgileri Çıkarır)
// -------------------------------------------------------------
app.post('/api/parse-katip-contract', (req, res) => {
    try {
        let files = [];
        if (Array.isArray(req.body.files) && req.body.files.length > 0) {
            files = req.body.files;
        } else if (req.body.base64) {
            files = [{ filename: req.body.filename || 'contract.pdf', base64: req.body.base64 }];
        } else {
            return res.status(400).json({ error: 'Lütfen yüklenecek PDF sözleşme belgesi gönderin.' });
        }

        const tempFilePaths = [];
        const timestamp = Date.now();
        for (let i = 0; i < files.length; i++) {
            const f = files[i];
            const cleanBase64 = (f.base64 || '').replace(/^data:.*?;base64,/, '');
            const buffer = Buffer.from(cleanBase64, 'base64');
            const safeName = `katip_${timestamp}_${i}_${(f.filename || 'contract.pdf').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
            const tmpPath = path.join(os.tmpdir(), safeName);
            fs.writeFileSync(tmpPath, buffer);
            tempFilePaths.push(tmpPath);
        }

        const scriptPath = path.join(__dirname, 'parse_katip.py');
        execFile(runtime.PYTHON_BIN, [scriptPath, ...tempFilePaths], { encoding: 'utf-8', maxBuffer: 15 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } }, (err, stdout, stderr) => {
            // Clean up temporary files
            tempFilePaths.forEach(tp => {
                try { if (fs.existsSync(tp)) fs.unlinkSync(tp); } catch (e) {}
            });

            if (err) {
                console.error('parse_katip error:', err, stderr);
                return res.status(500).json({ error: 'Sözleşme PDF okuma hatası: ' + (stderr || err.message) });
            }

            try {
                const jsonMatch = stdout.match(/\{[\s\S]*\}/);
                if (!jsonMatch) {
                    throw new Error('Geçersiz Python çıktısı: ' + stdout);
                }
                const parsed = JSON.parse(jsonMatch[0]);
                res.json(parsed);
            } catch (parseErr) {
                console.error('parse_katip JSON parse error:', parseErr, stdout);
                res.status(500).json({ error: 'Ayrıştırma sonucu okunamadı: ' + parseErr.message });
            }
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/companies', (req, res) => {
    try {
        const b = req.body;
        const ownerId = req.user ? req.user.id : null;
        const info = db.prepare(`INSERT INTO companies (name, created_by_user_id) VALUES (?, ?)`).run(b.name || 'Yeni Firma', ownerId);
        const newId = info.lastInsertRowid;
        updateCompanyAllFields(newId, b);

        // Auto initialize default ADEP selections (all selected by default)
        const adepModules = db.prepare('SELECT code FROM adep_modules').all();
        const insertAdep = db.prepare('INSERT OR IGNORE INTO company_adep_selections (company_id, module_code, is_selected) VALUES (?, ?, 1)');
        for (const m of adepModules) {
            insertAdep.run(newId, m.code);
        }

        res.json({
            id: newId,
            message: 'Firma başarıyla oluşturuldu'
        });
    } catch (err) {
        console.error('Create company error:', err);
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/companies/:id', (req, res) => {
    try {
        const b = req.body;
        const id = parseInt(req.params.id, 10);
        updateCompanyAllFields(id, b);

        res.json({
            id: id,
            message: 'Firma başarıyla güncellendi'
        });
    } catch (err) {
        console.error('Update company error:', err);
        res.status(500).json({ error: err.message });
    }
});


// Duplicate / Clone Existing Risk Analysis
app.post('/api/companies/:id/duplicate-risk-analysis', (req, res) => {
    try {
        const sourceId = req.params.id;
        const source = db.prepare('SELECT * FROM companies WHERE id=?').get(sourceId);
        if (!source) {
            return res.status(404).json({ error: 'Kaynak firma bulunamadı' });
        }

        const targetName = (req.body.name || `${source.name} (Kopya)`).trim();

        // 1. Get all columns of companies table
        const colsInfo = db.prepare("PRAGMA table_info(companies)").all();
        const nonIdCols = colsInfo.map(c => c.name).filter(n => n !== 'id' && n !== 'created_at');

        // Create copy object with updated name and revision
        const copyData = { ...source };
        copyData.name = targetName;
        copyData.created_by_user_id = req.user ? req.user.id : source.created_by_user_id;
        if (!copyData.revision_no || copyData.revision_no === '00') {
            copyData.revision_no = '01';
        }

        // Insert new company
        const placeholders = nonIdCols.map(() => '?').join(', ');
        const values = nonIdCols.map(col => copyData[col]);
        const insertStmt = db.prepare(`INSERT INTO companies (${nonIdCols.join(', ')}) VALUES (${placeholders})`);
        const info = insertStmt.run(...values);
        const newCompanyId = info.lastInsertRowid;

        // 2. Copy all company_risks
        const riskCols = [
            'activity', 'sub_activity', 'danger', 'risk_effect', 'consequence',
            'affected', 'existing_measure', 'prob', 'sev', 'score', 'priority', 'level', 'recommended_measures',
            'target_prob', 'target_sev', 'target_score', 'target_priority', 'target_level', 'responsible',
            'deadline', 'actual_completion_date', 'status', 'final_prob', 'final_sev', 'final_score',
            'final_priority', 'final_level', 'explanation'
        ];
        const copyRisksStmt = db.prepare(`
            INSERT INTO company_risks (company_id, library_risk_id, ${riskCols.join(', ')})
            SELECT ?, 
                   CASE WHEN library_risk_id IN (SELECT id FROM risk_library) THEN library_risk_id ELSE NULL END,
                   ${riskCols.join(', ')} 
            FROM company_risks WHERE company_id = ?
        `);
        const riskResult = copyRisksStmt.run(newCompanyId, sourceId);

        // 3. Copy company_adep_selections
        try {
            db.prepare(`
                INSERT INTO company_adep_selections (company_id, module_code, is_selected)
                SELECT ?, module_code, is_selected FROM company_adep_selections WHERE company_id = ?
            `).run(newCompanyId, sourceId);
        } catch (e) {
            console.error('ADEP selection copy error:', e);
        }

        // 4. Copy employees (optional / representative & team assignments)
        try {
            db.prepare(`
                INSERT INTO employees (company_id, row_order, tc_no, name_surname, job_title, hire_date, leave_date, is_active, isg_training_date, isg_training_expiry, health_report_date, health_report_expiry, emergency_role, is_representative)
                SELECT ?, row_order, tc_no, name_surname, job_title, hire_date, leave_date, is_active, isg_training_date, isg_training_expiry, health_report_date, health_report_expiry, emergency_role, is_representative FROM employees WHERE company_id = ?
            `).run(newCompanyId, sourceId);
        } catch (e) {
            console.error('Employee copy error:', e);
        }

        res.json({
            success: true,
            new_company_id: newCompanyId,
            name: targetName,
            copied_risks_count: riskResult.changes,
            message: `Risk analizi başarıyla çoğaltıldı (${riskResult.changes} risk maddesi kopyalandı).`
        });
    } catch (err) {
        console.error('Duplicate risk error:', err);
        res.status(500).json({ error: err.message });
    }
});

// One-Click New Revision (Rev. 00 -> Rev. 01 -> Rev. 02 ...) preserving old revision
app.post('/api/companies/:id/new-revision', (req, res) => {
    try {
        const sourceId = req.params.id;
        const source = db.prepare('SELECT * FROM companies WHERE id = ?').get(sourceId);
        if (!source) return res.status(404).json({ error: 'Kaynak firma bulunamadı' });

        const currentRevNum = parseInt(String(source.revision_no || '0').replace(/\D/g, ''), 10) || 0;
        const nextRevStr = String(currentRevNum + 1).padStart(2, '0');
        const now = new Date();
        const todayTr = `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()}`;

        const colsInfo = db.prepare('PRAGMA table_info(companies)').all();
        const nonIdCols = colsInfo.map(c => c.name).filter(n => n !== 'id' && n !== 'created_at');

        const copyData = { ...source };
        copyData.created_by_user_id = req.user ? req.user.id : source.created_by_user_id;
        copyData.revision_no = nextRevStr;
        if (nextRevStr === '01' && nonIdCols.includes('revision_01_date')) copyData.revision_01_date = todayTr;
        if (nextRevStr === '02' && nonIdCols.includes('revision_02_date')) copyData.revision_02_date = todayTr;
        copyData.rd_realization_date = todayTr;

        // Recompute validity date based on hazard class
        const hz = String(source.hazard_class || '').toUpperCase();
        const addYrs = (hz.includes('ÇOK') || hz.includes('COK')) ? 2 : (hz.includes('AZ') ? 6 : 4);
        copyData.rd_validity_date = `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear() + addYrs}`;

        const placeholders = nonIdCols.map(() => '?').join(', ');
        const values = nonIdCols.map(col => copyData[col]);
        const info = db.prepare(`INSERT INTO companies (${nonIdCols.join(', ')}) VALUES (${placeholders})`).run(...values);
        const newCompanyId = info.lastInsertRowid;

        const riskCols = [
            'activity', 'sub_activity', 'danger', 'risk_effect', 'consequence',
            'affected', 'existing_measure', 'prob', 'sev', 'score', 'priority', 'level', 'recommended_measures',
            'target_prob', 'target_sev', 'target_score', 'target_priority', 'target_level', 'responsible',
            'deadline', 'actual_completion_date', 'status', 'final_prob', 'final_sev', 'final_score',
            'final_priority', 'final_level', 'explanation'
        ];
        const riskResult = db.prepare(`
            INSERT INTO company_risks (company_id, library_risk_id, ${riskCols.join(', ')})
            SELECT ?,
                   CASE WHEN library_risk_id IN (SELECT id FROM risk_library) THEN library_risk_id ELSE NULL END,
                   ${riskCols.join(', ')}
            FROM company_risks WHERE company_id = ?
        `).run(newCompanyId, sourceId);

        try {
            db.prepare(`
                INSERT INTO company_adep_selections (company_id, module_code, is_selected)
                SELECT ?, module_code, is_selected FROM company_adep_selections WHERE company_id = ?
            `).run(newCompanyId, sourceId);
        } catch (_) {}

        try {
            db.prepare(`
                INSERT INTO employees (company_id, row_order, tc_no, name_surname, job_title, hire_date, leave_date, is_active, isg_training_date, isg_training_expiry, health_report_date, health_report_expiry, emergency_role, is_representative)
                SELECT ?, row_order, tc_no, name_surname, job_title, hire_date, leave_date, is_active, isg_training_date, isg_training_expiry, health_report_date, health_report_expiry, emergency_role, is_representative FROM employees WHERE company_id = ?
            `).run(newCompanyId, sourceId);
        } catch (_) {}

        res.json({
            success: true,
            new_company_id: newCompanyId,
            revision_no: nextRevStr,
            copied_risks_count: riskResult.changes,
            message: `Rev. ${nextRevStr} oluşturuldu (${riskResult.changes} risk maddesi aktarıldı, eski revizyon korundu).`
        });
    } catch (err) {
        console.error('New revision error:', err);
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/companies/:id', (req, res) => {

    try {

        const id = req.params.id;
        const comp = db.prepare('SELECT id, created_by_user_id FROM companies WHERE id=?').get(id);
        if (!comp) return res.status(404).json({ error: 'Firma bulunamadı' });
        if (req.user && comp.created_by_user_id && comp.created_by_user_id !== req.user.id) {
            return res.status(403).json({ error: 'Sadece kendi oluşturduğunuz risk analizini silebilirsiniz.' });
        }

        db.prepare('DELETE FROM companies WHERE id=?').run(id);

        db.prepare('DELETE FROM employees WHERE company_id=?').run(id);

        db.prepare('DELETE FROM company_risks WHERE company_id=?').run(id);

        db.prepare('DELETE FROM company_adep_selections WHERE company_id=?').run(id);

        res.json({ message: 'Firma silindi' });

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



// 4. Employees

app.get('/api/companies/:id/employees', (req, res) => {

    try {

        const rows = db.prepare('SELECT * FROM employees WHERE company_id=? ORDER BY id ASC').all(req.params.id);

        res.json(rows);

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



app.post('/api/companies/:id/employees', (req, res) => {

    try {

        const b = req.body;

        const companyId = req.params.id;

        db.prepare(`

            INSERT INTO employees (

                company_id, tc_no, name_surname, job_title, hire_date, leave_date,

                isg_training_date, isg_training_expiry, health_report_date, health_report_expiry,

                emergency_role, is_representative

            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)

        `).run(

            companyId, b.tc_no || '', b.name_surname, b.job_title || '', b.hire_date || '', b.leave_date || '',

            b.isg_training_date || '', b.isg_training_expiry || '', b.health_report_date || '', b.health_report_expiry || '',

            b.emergency_role || '', b.is_representative ? 1 : 0

        );



        const count = db.prepare('SELECT COUNT(*) as c FROM employees WHERE company_id=? AND is_active=1').get(companyId).c;

        db.prepare('UPDATE companies SET employee_count_total=? WHERE id=?').run(count, companyId);



        res.json({ message: 'Personel eklendi' });

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



app.delete('/api/employees/:id', (req, res) => {

    try {

        const emp = db.prepare('SELECT company_id FROM employees WHERE id=?').get(req.params.id);

        if (emp) {

            db.prepare('DELETE FROM employees WHERE id=?').run(req.params.id);

            const count = db.prepare('SELECT COUNT(*) as c FROM employees WHERE company_id=? AND is_active=1').get(emp.company_id).c;

            db.prepare('UPDATE companies SET employee_count_total=? WHERE id=?').run(count, emp.company_id);

        }

        res.json({ message: 'Personel silindi' });

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



// 5. Risk Library & Company Risks

app.get('/api/risk-library/activities', (req, res) => {
    try {
        const rows = db.prepare(`
            SELECT activity, COUNT(*) as count
            FROM risk_library
            WHERE activity IS NOT NULL AND activity != ''
            GROUP BY activity
            ORDER BY tr_norm(activity) ASC
        `).all();
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Excel Tarzı Tehlike / Bulgu Filtresi İçin Benzersiz Tehlikeler Listesi
app.get('/api/risk-library/dangers', (req, res) => {
    try {
        const activity = req.query.activity;
        const q = (req.query.q || '').trim();
        let whereClause = "WHERE danger IS NOT NULL AND TRIM(danger) != ''";
        const params = [];

        if (activity && activity !== 'Tümü' && activity !== 'ALL' && activity !== '') {
            whereClause += ' AND activity = ?';
            params.push(activity);
        }
        if (q) {
            whereClause += ' AND tr_norm(danger) LIKE ?';
            params.push(`%${normalizeTr(q)}%`);
        }

        const rows = db.prepare(`
            SELECT danger, COUNT(*) as count
            FROM risk_library
            ${whereClause}
            GROUP BY danger
            ORDER BY count DESC, danger ASC
            LIMIT 400
        `).all(...params);

        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Excel Tarzı Alt Faaliyet Filtresi İçin Benzersiz Alt Faaliyetler Listesi
app.get('/api/risk-library/sub-activities', (req, res) => {
    try {
        const activity = req.query.activity;
        const q = (req.query.q || '').trim();
        let whereClause = "WHERE sub_activity IS NOT NULL AND TRIM(sub_activity) != ''";
        const params = [];

        if (activity && activity !== 'Tümü' && activity !== 'ALL' && activity !== '') {
            whereClause += ' AND activity = ?';
            params.push(activity);
        }
        if (q) {
            whereClause += ' AND tr_norm(sub_activity) LIKE ?';
            params.push(`%${normalizeTr(q)}%`);
        }

        const rows = db.prepare(`
            SELECT sub_activity, COUNT(*) as count
            FROM risk_library
            ${whereClause}
            GROUP BY sub_activity
            ORDER BY tr_norm(sub_activity) ASC
            LIMIT 400
        `).all(...params);

        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/risk-library', (req, res) => {
    try {
        const activity = req.query.activity;
        const q = (req.query.q || '').trim();
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 60;
        const offset = (page - 1) * limit;

        let whereClause = 'WHERE 1=1';
        const params = [];

        if (activity && activity !== 'Tümü' && activity !== 'ALL' && activity !== '') {
            whereClause += ' AND activity = ?';
            params.push(activity);
        }

        // Excel Tarzı Alt Faaliyet Filtresi (Çoklu seçim veya metin arama)
        const subActivity = (req.query.sub_activity || '').trim();
        const subActivitiesParam = req.query.sub_activities;

        if (subActivitiesParam) {
            try {
                const subList = JSON.parse(subActivitiesParam);
                if (Array.isArray(subList) && subList.length > 0) {
                    const placeholders = subList.map(() => '?').join(', ');
                    whereClause += ` AND sub_activity IN (${placeholders})`;
                    params.push(...subList);
                }
            } catch (e) {
                if (typeof subActivitiesParam === 'string' && subActivitiesParam.trim()) {
                    whereClause += ' AND tr_norm(sub_activity) LIKE ?';
                    params.push(`%${normalizeTr(subActivitiesParam.trim())}%`);
                }
            }
        } else if (subActivity && subActivity !== 'Tümü' && subActivity !== 'ALL' && subActivity !== '') {
            whereClause += ' AND tr_norm(sub_activity) LIKE ?';
            params.push(`%${normalizeTr(subActivity)}%`);
        }

        // Excel Tarzı Tehlike / Bulgu Filtresi (Çoklu seçim veya metin arama)
        const danger = (req.query.danger || '').trim();
        const dangersParam = req.query.dangers;

        if (dangersParam) {
            try {
                const dangerList = JSON.parse(dangersParam);
                if (Array.isArray(dangerList) && dangerList.length > 0) {
                    const placeholders = dangerList.map(() => '?').join(', ');
                    whereClause += ` AND danger IN (${placeholders})`;
                    params.push(...dangerList);
                }
            } catch (e) {
                if (typeof dangersParam === 'string' && dangersParam.trim()) {
                    whereClause += ' AND tr_norm(danger) LIKE ?';
                    params.push(`%${normalizeTr(dangersParam.trim())}%`);
                }
            }
        } else if (danger) {
            whereClause += ' AND tr_norm(danger) LIKE ?';
            params.push(`%${normalizeTr(danger)}%`);
        }

        if (q) {
            whereClause += ' AND (tr_norm(activity) LIKE ? OR tr_norm(danger) LIKE ? OR tr_norm(risk_effect) LIKE ? OR tr_norm(recommended_measures) LIKE ? OR tr_norm(sub_activity) LIKE ?)';
            const qNorm = `%${normalizeTr(q)}%`;
            params.push(qNorm, qNorm, qNorm, qNorm, qNorm);
        }

        const excludeCompanyId = parseInt(req.query.excludeCompanyId, 10) || 0;
        let total;
        let rows;
        if (excludeCompanyId > 0) {
            const compRisks = db.prepare('SELECT library_risk_id, activity, danger FROM company_risks WHERE company_id = ?').all(excludeCompanyId);
            const exclIds = new Set();
            const exclKeys = new Set();
            for (const cr of compRisks) {
                if (cr.library_risk_id != null) exclIds.add(cr.library_risk_id);
                exclKeys.add(`${normalizeTr(cr.activity)}|||${normalizeTr(cr.danger)}`);
            }
            const allRows = db.prepare(`SELECT * FROM risk_library ${whereClause} ORDER BY tr_norm(activity) ASC, tr_norm(COALESCE(sub_activity, activity)) ASC, id ASC`).all(...params);
            const filtered = allRows.filter((r) => !exclIds.has(r.id) && !exclKeys.has(`${normalizeTr(r.activity)}|||${normalizeTr(r.danger)}`));
            total = filtered.length;
            rows = filtered.slice(offset, offset + limit);
        } else {
            const countRow = db.prepare(`SELECT COUNT(*) as total FROM risk_library ${whereClause}`).get(...params);
            total = countRow.total;
            rows = db.prepare(`SELECT * FROM risk_library ${whereClause} ORDER BY tr_norm(activity) ASC, tr_norm(COALESCE(sub_activity, activity)) ASC, id ASC LIMIT ? OFFSET ?`).all(...params, limit, offset);
        }

        res.json({
            total,
            items: rows,
            page,
            limit
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});



// =========================================================================
// Bilge AI Semantic Search Proxy (optional microservice, graceful fallback)
// =========================================================================
const BILGE_AI_URL = (process.env.BILGE_AI_URL || 'http://127.0.0.1:8011').replace(/\/+$/, '');

app.get('/api/bilge/status', async (_req, res) => {
    try {
        const r = await fetch(`${BILGE_AI_URL}/health`, { signal: AbortSignal.timeout(1500) });
        if (!r.ok) {
            return res.json({ available: false, ready: false, reason: 'Bilge AI servisi yanıt vermiyor.' });
        }
        const data = await r.json();
        return res.json({
            available: true,
            ready: !!data.ready,
            model: data.model || '',
            count: data.count || 0,
            indexed_at: data.indexed_at || null,
            reindexing: !!data.reindexing,
            reason: data.error || null
        });
    } catch (_) {
        return res.json({ available: false, ready: false, reason: 'Bilge AI servisi şu an çalışmıyor.' });
    }
});

app.post('/api/bilge/search', async (req, res) => {
    try {
        const query = String((req.body && req.body.query) || '').trim();
        const companyId = parseInt(req.body && req.body.companyId, 10) || 0;
        const limit = Math.max(1, Math.min(60, parseInt(req.body && req.body.limit, 10) || 30));
        if (query.length < 3) {
            return res.status(400).json({ error: 'Lütfen en az 3 karakterlik bir saha gözlemi veya tehlike yazın.' });
        }

        let aiRes;
        try {
            aiRes = await fetch(`${BILGE_AI_URL}/search`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query, top_k: Math.max(limit * 2, 60), min_score: 0.15 }),
                signal: AbortSignal.timeout(20000)
            });
        } catch (_) {
            return res.status(503).json({
                available: false,
                error: 'Bilge AI servisi şu an çalışmıyor. Normal arama ile devam edebilirsiniz.'
            });
        }

        const aiData = await aiRes.json().catch(() => ({}));
        if (!aiRes.ok) {
            return res.status(aiRes.status === 503 ? 503 : 500).json({
                available: aiRes.status !== 503 ? true : false,
                error: aiData.error || 'Bilge AI arama hatası.'
            });
        }

        const rawResults = Array.isArray(aiData.results) ? aiData.results : [];
        if (rawResults.length === 0) {
            return res.json({
                items: [],
                total: 0,
                elapsed_ms: aiData.elapsed_ms || 0,
                model: aiData.model || ''
            });
        }

        const scoreMap = new Map();
        const ids = [];
        for (const entry of rawResults) {
            const id = parseInt(entry.id, 10);
            if (Number.isInteger(id) && id > 0 && !scoreMap.has(id)) {
                scoreMap.set(id, Number(entry.score) || 0);
                ids.push(id);
            }
        }

        const placeholders = ids.map(() => '?').join(',');
        const dbRows = db.prepare(`SELECT * FROM risk_library WHERE id IN (${placeholders})`).all(...ids);
        const rowMap = new Map(dbRows.map((r) => [r.id, r]));

        let exclIds = null;
        let exclKeys = null;
        if (companyId > 0) {
            const compRisks = db.prepare('SELECT library_risk_id, activity, danger FROM company_risks WHERE company_id = ?').all(companyId);
            exclIds = new Set();
            exclKeys = new Set();
            for (const cr of compRisks) {
                if (cr.library_risk_id != null) exclIds.add(cr.library_risk_id);
                exclKeys.add(`${normalizeTr(cr.activity)}|||${normalizeTr(cr.danger)}`);
            }
        }

        const items = [];
        for (const id of ids) {
            const row = rowMap.get(id);
            if (!row) continue;
            if (exclIds && (exclIds.has(row.id) || exclKeys.has(`${normalizeTr(row.activity)}|||${normalizeTr(row.danger)}`))) {
                continue;
            }
            const score = scoreMap.get(id) || 0;
            items.push({
                ...row,
                similarity_score: score,
                similarity_pct: Math.max(0, Math.min(100, Math.round(score * 100)))
            });
            if (items.length >= limit) break;
        }

        res.json({
            items,
            total: items.length,
            elapsed_ms: aiData.elapsed_ms || 0,
            model: aiData.model || ''
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Multi-clause company risk recommender for post-Step-1 Bilge AI Firma Asistanı
app.post('/api/bilge/recommend-company', async (req, res) => {
    const t0 = Date.now();
    try {
        const companyId = parseInt(req.body && req.body.companyId, 10) || 0;
        const description = String((req.body && req.body.description) || '').trim();
        const limit = Math.max(5, Math.min(80, parseInt(req.body && req.body.limit, 10) || 30));
        const includeEmergency = req.body && req.body.includeEmergency !== false;

        if (description.length < 5) {
            return res.status(400).json({ error: 'Lütfen firmayı ve yapılan işleri birkaç kelimeyle anlatın (en az 5 karakter).' });
        }

        const company = companyId > 0
            ? db.prepare('SELECT id, name, nace_code, workplace_type, hazard_class FROM companies WHERE id = ?').get(companyId)
            : null;

        // Split description into focused Turkish clauses + full summary + workplace type
        const seenClauses = new Set();
        const clauses = [];
        const addClause = (txt) => {
            const c = String(txt || '').trim();
            if (c.length < 6) return;
            const k = normalizeTr(c);
            if (!seenClauses.has(k)) {
                seenClauses.add(k);
                clauses.push(c);
            }
        };

        addClause(description.slice(0, 400));
        if (company && company.workplace_type) addClause(company.workplace_type.slice(0, 200));
        for (const piece of description.split(/[.\n;,]+/)) {
            if (clauses.length >= 8) break;
            addClause(piece);
        }

        const merged = new Map(); // id -> { maxScore, hits, matchedClause }
        let modelName = '';
        let aiDown = false;
        let aiErrMsg = '';

        for (const clause of clauses) {
            let aiRes;
            try {
                aiRes = await fetch(`${BILGE_AI_URL}/search`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ query: clause, top_k: Math.max(limit, 30), min_score: 0.15 }),
                    signal: AbortSignal.timeout(30000)
                });
            } catch (_) {
                aiDown = true;
                aiErrMsg = 'Bilge AI servisi şu an çalışmıyor. "Atla, Kendim Seçeceğim" ile devam edebilirsiniz.';
                break;
            }
            const aiData = await aiRes.json().catch(() => ({}));
            if (!aiRes.ok) {
                aiDown = aiRes.status === 503;
                aiErrMsg = aiData.error || 'Bilge AI arama hatası.';
                break;
            }
            if (aiData.model) modelName = aiData.model;
            for (const entry of (Array.isArray(aiData.results) ? aiData.results : [])) {
                const id = parseInt(entry.id, 10);
                if (!Number.isInteger(id) || id <= 0) continue;
                const sc = Number(entry.score) || 0;
                const prev = merged.get(id);
                if (!prev) {
                    merged.set(id, { maxScore: sc, hits: 1, matchedClause: clause });
                } else {
                    prev.hits += 1;
                    if (sc > prev.maxScore) {
                        prev.maxScore = sc;
                        prev.matchedClause = clause;
                    }
                }
            }
        }

        if (aiDown || (aiErrMsg && merged.size === 0)) {
            return res.status(503).json({ available: false, error: aiErrMsg || 'Bilge AI servisi kullanılamıyor.' });
        }

        let exclIds = new Set();
        let exclKeys = new Set();
        if (companyId > 0) {
            const compRisks = db.prepare('SELECT library_risk_id, activity, danger FROM company_risks WHERE company_id = ?').all(companyId);
            for (const cr of compRisks) {
                if (cr.library_risk_id != null) exclIds.add(cr.library_risk_id);
                exclKeys.add(`${normalizeTr(cr.activity)}|||${normalizeTr(cr.danger)}`);
            }
        }

        const ranked = Array.from(merged.entries())
            .map(([id, info]) => ({
                id,
                boostedScore: Math.min(1, info.maxScore + Math.min(3, info.hits - 1) * 0.03),
                matchedClause: info.matchedClause,
                isEmergencyDefault: false
            }))
            .sort((a, b) => b.boostedScore - a.boostedScore);

        // Fetch hydrated rows
        const candidateIds = ranked.map((r) => r.id);
        const rowMap = new Map();
        if (candidateIds.length > 0) {
            const ph = candidateIds.map(() => '?').join(',');
            db.prepare(`SELECT * FROM risk_library WHERE id IN (${ph})`).all(...candidateIds).forEach((r) => rowMap.set(r.id, r));
        }

        const isExcluded = (row) => exclIds.has(row.id) || exclKeys.has(`${normalizeTr(row.activity)}|||${normalizeTr(row.danger)}`);
        const items = [];
        const usedIds = new Set();

        // Optionally reserve up to 5 top emergency items if not already pulled/matched
        const emergencyItems = [];
        if (includeEmergency) {
            const emRows = db.prepare(`
                SELECT * FROM risk_library
                WHERE tr_norm(activity) = 'acil durumlar'
                ORDER BY initial_score DESC, id ASC
                LIMIT 20
            `).all();
            for (const r of emRows) {
                if (emergencyItems.length >= 5) break;
                if (!isExcluded(r)) {
                    emergencyItems.push({
                        ...r,
                        similarity_score: 0.99,
                        similarity_pct: 99,
                        matched_reason: 'Temel Acil Durum',
                        is_emergency_default: true
                    });
                }
            }
        }

        const mainLimit = Math.max(1, limit - emergencyItems.length);
        for (const r of ranked) {
            if (items.length >= mainLimit) break;
            const row = rowMap.get(r.id);
            if (!row || isExcluded(row) || usedIds.has(row.id)) continue;
            usedIds.add(row.id);
            items.push({
                ...row,
                similarity_score: round4(r.boostedScore),
                similarity_pct: Math.max(0, Math.min(100, Math.round(r.boostedScore * 100))),
                matched_reason: r.matchedClause.slice(0, 60),
                is_emergency_default: false
            });
        }

        for (const em of emergencyItems) {
            if (!usedIds.has(em.id)) {
                usedIds.add(em.id);
                items.push(em);
            }
        }

        // Put emergency defaults cleanly at top, rest sorted by similarity
        items.sort((a, b) => {
            if (a.is_emergency_default !== b.is_emergency_default) return a.is_emergency_default ? -1 : 1;
            return (b.similarity_score || 0) - (a.similarity_score || 0);
        });

        res.json({
            ok: true,
            items: items.slice(0, limit),
            total: Math.min(items.length, limit),
            clauses_used: clauses.length,
            elapsed_ms: Date.now() - t0,
            model: modelName
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

function round4(n) {
    return Math.round(Number(n || 0) * 10000) / 10000;
}

app.get('/api/companies/:id/risks', (req, res) => {

    try {

        const rows = db.prepare('SELECT * FROM company_risks WHERE company_id=? ORDER BY tr_norm(activity) ASC, tr_norm(COALESCE(sub_activity, activity)) ASC, id ASC').all(req.params.id);

        res.json(rows);

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



app.post('/api/companies/:id/risks/import-batch', (req, res) => {

    try {

        const companyId = req.params.id;

        const libIds = Array.isArray(req.body) ? req.body : [];

        const getItem = db.prepare('SELECT * FROM risk_library WHERE id=?');

        const checkDupByLibId = db.prepare('SELECT id FROM company_risks WHERE company_id=? AND library_risk_id=? LIMIT 1');

        const checkDupByContent = db.prepare(`
            SELECT id FROM company_risks
            WHERE company_id=? AND tr_norm(activity)=? AND tr_norm(COALESCE(sub_activity, activity))=? AND tr_norm(danger)=?
            LIMIT 1
        `);

        const insertRisk = db.prepare(`

            INSERT INTO company_risks (

                company_id, library_risk_id, activity, sub_activity, danger, risk_effect,

                consequence, affected, existing_measure, prob, sev, score, priority, level,

                recommended_measures, target_prob, target_sev, target_score, target_priority,

                target_level, responsible, deadline

            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)

        `);



        let count = 0;

        let skipped = 0;

        const tx = db.transaction(() => {

            for (const lid of libIds) {

                if (checkDupByLibId.get(companyId, lid)) {

                    skipped++;

                    continue;

                }

                const item = getItem.get(lid);

                if (item) {

                    if (checkDupByContent.get(companyId, normalizeTr(item.activity), normalizeTr(item.sub_activity || item.activity), normalizeTr(item.danger))) {

                        skipped++;

                        continue;

                    }

                    insertRisk.run(

                        companyId, lid, item.activity, item.sub_activity, item.danger, item.risk_effect,

                        item.consequence, item.affected, item.existing_measure, item.initial_prob, item.initial_sev,

                        item.initial_score, item.initial_priority, item.initial_level, item.recommended_measures,

                        item.target_prob, item.target_sev, item.target_score, item.target_priority, item.target_level,

                        item.responsible, item.deadline

                    );

                    count++;

                }

            }

        });

        tx();



        const msg = skipped > 0
            ? `${count} yeni risk maddesi aktarıldı (${skipped} madde zaten matriste mevcut olduğu için tekrar eklenmedi).`
            : `${count} risk maddesi aktarıldı.`;

        res.json({ success: true, count, skipped, message: msg });

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});

// Toplu Risk Silme / Listeden Çıkarma (Bulk Delete Company Risks)
app.post('/api/companies/:id/risks/bulk-delete', (req, res) => {
    try {
        const companyId = req.params.id;
        let ids = req.body;
        if (!Array.isArray(ids) && req.body && Array.isArray(req.body.ids)) {
            ids = req.body.ids;
        }
        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ error: 'Silinecek risk ID listesi boş olamaz.' });
        }

        const deleteStmt = db.prepare('DELETE FROM company_risks WHERE id = ? AND company_id = ?');
        let count = 0;
        const tx = db.transaction((riskIds, compId) => {
            for (const rId of riskIds) {
                const info = deleteStmt.run(rId, compId);
                if (info.changes > 0) count++;
            }
        });
        tx(ids, companyId);

        res.json({ message: `${count} adet risk kaydı başarıyla silindi.`, count });
    } catch (err) {
        console.error('Bulk delete error:', err);
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/company-risks/bulk-delete', (req, res) => {
    try {
        let ids = req.body;
        if (!Array.isArray(ids) && req.body && Array.isArray(req.body.ids)) {
            ids = req.body.ids;
        }
        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ error: 'Silinecek risk ID listesi boş olamaz.' });
        }

        const deleteStmt = db.prepare('DELETE FROM company_risks WHERE id = ?');
        let count = 0;
        const tx = db.transaction((riskIds) => {
            for (const rId of riskIds) {
                const info = deleteStmt.run(rId);
                if (info.changes > 0) count++;
            }
        });
        tx(ids);

        res.json({ message: `${count} adet risk kaydı başarıyla silindi.`, count });
    } catch (err) {
        console.error('Bulk delete error:', err);
        res.status(500).json({ error: err.message });
    }
});



// Risk Stats (5x5 Matrix Heatmap & Level Counts)

app.get('/api/companies/:id/risks/stats', (req, res) => {

    try {

        const companyId = req.params.id;

        const total = db.prepare('SELECT COUNT(*) as c FROM company_risks WHERE company_id=?').get(companyId).c;

        const levels = db.prepare(`

            SELECT 

                SUM(CASE WHEN score >= 25 THEN 1 ELSE 0 END) as cok_yuksek,

                SUM(CASE WHEN score >= 15 AND score < 25 THEN 1 ELSE 0 END) as yuksek,

                SUM(CASE WHEN score >= 8 AND score < 15 THEN 1 ELSE 0 END) as orta,

                SUM(CASE WHEN score < 8 THEN 1 ELSE 0 END) as dusuk

            FROM company_risks WHERE company_id=?

        `).get(companyId);



        const matrixGrid = db.prepare(`

            SELECT prob, sev, COUNT(*) as count

            FROM company_risks

            WHERE company_id=?

            GROUP BY prob, sev

        `).all(companyId);



        res.json({ total, levels, matrixGrid });

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



// Add Custom Risk (Excel 5x5 L Matrix Formulas)

app.post('/api/companies/:id/risks', (req, res) => {

    try {

        const companyId = req.params.id;

        const b = req.body;

        const prob = parseInt(b.prob) || 3;

        const sev = parseInt(b.sev) || 3;

        const score = prob * sev;

        

        // Excel Sheet 88 row 34 formulas: M34 and N34

        const priority = score >= 25 ? 1 : (score >= 15 ? 2 : (score >= 8 ? 3 : (score >= 2 ? 4 : 5)));

        const level = score >= 25 ? 'Çok Yüksek' : (score >= 15 ? 'Yüksek' : (score >= 8 ? 'Orta' : 'Düşük'));



        const propProb = parseInt(b.target_prob) || Math.max(1, prob - 2);

        const propSev = parseInt(b.target_sev) || sev;

        const propScore = propProb * propSev;

        const propPriority = propScore >= 25 ? 1 : (propScore >= 15 ? 2 : (propScore >= 8 ? 3 : (propScore >= 2 ? 4 : 5)));

        const propLevel = propScore >= 25 ? 'Çok Yüksek' : (propScore >= 15 ? 'Yüksek' : (propScore >= 8 ? 'Orta' : 'Düşük'));



        // Excel CA34 formula

        let deadline = b.deadline;

        if (!deadline || deadline === 'EN KISA ZAMANDA' || deadline.trim() === '') {

            deadline = score >= 25 ? 'HEMEN / 1-3 GÜN' : (score >= 15 ? 'EN KISA ZAMANDA / 4-7 GÜN' : (score >= 8 ? '8-15 GÜN' : 'ÖNLEM ALMAYA GEREK YOK'));

        }



        const stmt = db.prepare(`

            INSERT INTO company_risks (

                company_id, library_risk_id, activity, sub_activity, danger, risk_effect,

                consequence, affected, existing_measure, prob, sev, score, priority, level,

                recommended_measures, target_prob, target_sev, target_score, target_priority,

                target_level, responsible, deadline, status

            ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Açık')

        `);



        const result = stmt.run(

            companyId,

            b.activity || 'Genel',

            b.sub_activity || b.activity || 'Genel',

            b.danger || 'Belirtilmedi',

            b.risk_effect || '-',

            b.consequence || b.risk_effect || '-',

            b.affected || 'Çalışanlar',

            b.existing_measure || 'Yok',

            prob,

            sev,

            score,

            priority,

            level,

            b.recommended_measures || '-',

            propProb,

            propSev,

            propScore,

            propPriority,

            propLevel,

            b.responsible || 'İş Güvenliği Uzmanı',

            deadline

        );

        // Normal kullanıcı özel madde eklediğinde Yazar onay sayfasına da otomatik gönder
        const pendingId = submitPendingLibraryRisk(companyId, b, req.user);

        res.json({
            id: result.lastInsertRowid,
            pending_library_id: pendingId,
            submitted_for_approval: !!pendingId,
            message: pendingId
                ? 'Özel risk firmanıza eklendi ve Kütüphane Yazarı onayına gönderildi!'
                : 'Özel risk eklendi',
            score, level, priority, deadline
        });

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



// Recalculate all risk formulas for a company (Excel Sheet 88 Sync)

app.post('/api/companies/:id/risks/recalculate-formulas', (req, res) => {

    try {

        const companyId = req.params.id;

        const rows = db.prepare('SELECT id, prob, sev, target_prob, target_sev, deadline FROM company_risks WHERE company_id=?').all(companyId);

        

        const updateStmt = db.prepare(`

            UPDATE company_risks SET

                score = ?,

                priority = ?,

                level = ?,

                target_score = ?,

                target_priority = ?,

                target_level = ?,

                deadline = ?

            WHERE id = ?

        `);



        let count = 0;

        const tx = db.transaction(() => {

            for (const r of rows) {

                const prob = parseInt(r.prob) || 3;

                const sev = parseInt(r.sev) || 3;

                const score = prob * sev;

                const priority = score >= 25 ? 1 : (score >= 15 ? 2 : (score >= 8 ? 3 : (score >= 2 ? 4 : 5)));

                const level = score >= 25 ? 'Çok Yüksek' : (score >= 15 ? 'Yüksek' : (score >= 8 ? 'Orta' : 'Düşük'));

                

                const targetProb = parseInt(r.target_prob) || Math.max(1, prob - 2);

                const targetSev = parseInt(r.target_sev) || sev;

                const targetScore = targetProb * targetSev;

                const targetPriority = targetScore >= 25 ? 1 : (targetScore >= 15 ? 2 : (targetScore >= 8 ? 3 : (targetScore >= 2 ? 4 : 5)));

                const targetLevel = targetScore >= 25 ? 'Çok Yüksek' : (targetScore >= 15 ? 'Yüksek' : (targetScore >= 8 ? 'Orta' : 'Düşük'));

                

                let deadline = r.deadline;

                if (!deadline || deadline === 'EN KISA ZAMANDA' || deadline === 'Belirtilmedi' || deadline.trim() === '') {

                    deadline = score >= 25 ? 'HEMEN / 1-3 GÜN' : (score >= 15 ? 'EN KISA ZAMANDA / 4-7 GÜN' : (score >= 8 ? '8-15 GÜN' : 'ÖNLEM ALMAYA GEREK YOK'));

                }

                

                updateStmt.run(score, priority, level, targetScore, targetPriority, targetLevel, deadline, r.id);

                count++;

            }

        });

        tx();



        res.json({ message: `${count} adet risk maddesinin Excel formülleri başarıyla eşitlendi!`, count });

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



// Database Backup Download Endpoint

app.get('/api/backup/database', (req, res) => {

    try {

        if (!fs.existsSync(DB_PATH)) {

            return res.status(404).send('Veritabanı dosyası bulunamadı');

        }

        const dateStr = new Date().toISOString().slice(0, 10);

        res.setHeader('Content-Disposition', `attachment; filename="isg_database_backup_${dateStr}.db"`);

        res.setHeader('Content-Type', 'application/x-sqlite3');

        fs.createReadStream(DB_PATH).pipe(res);

    } catch (err) {

        res.status(500).send('Yedek indirilemedi: ' + err.message);

    }

});



app.get('/api/company-risks/:id', (req, res) => {

    try {

        const row = db.prepare('SELECT * FROM company_risks WHERE id=?').get(req.params.id);

        if (!row) return res.status(404).json({ error: 'Kayıt bulunamadı' });

        res.json(row);

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



app.put('/api/company-risks/:id', (req, res) => {

    try {

        const b = req.body;

        const id = req.params.id;

        const prob = parseInt(b.prob) || 1;

        const sev = parseInt(b.sev) || 1;

        const score = prob * sev;

        const priority = score >= 25 ? 1 : (score >= 15 ? 2 : (score >= 8 ? 3 : (score >= 2 ? 4 : 5)));

        const level = score >= 25 ? 'Çok Yüksek' : (score >= 15 ? 'Yüksek' : (score >= 8 ? 'Orta' : 'Düşük'));



        const targetProb = parseInt(b.target_prob) || Math.max(1, prob - 2);

        const targetSev = parseInt(b.target_sev) || sev;

        const targetScore = targetProb * targetSev;

        const targetPriority = targetScore >= 25 ? 1 : (targetScore >= 15 ? 2 : (targetScore >= 8 ? 3 : (targetScore >= 2 ? 4 : 5)));

        const targetLevel = targetScore >= 25 ? 'Çok Yüksek' : (targetScore >= 15 ? 'Yüksek' : (targetScore >= 8 ? 'Orta' : 'Düşük'));



        let deadline = b.deadline;

        if (!deadline || deadline === 'EN KISA ZAMANDA' || deadline.trim() === '') {

            deadline = score >= 25 ? 'HEMEN / 1-3 GÜN' : (score >= 15 ? 'EN KISA ZAMANDA / 4-7 GÜN' : (score >= 8 ? '8-15 GÜN' : 'ÖNLEM ALMAYA GEREK YOK'));

        }



        db.prepare(`

            UPDATE company_risks SET

                activity=?, danger=?, risk_effect=?, consequence=?, affected=?, existing_measure=?,

                prob=?, sev=?, score=?, priority=?, level=?, recommended_measures=?,

                target_prob=?, target_sev=?, target_score=?, target_priority=?, target_level=?,

                responsible=?, deadline=?, status=?

            WHERE id=?

        `).run(

            b.activity || 'Genel', b.danger || '', b.risk_effect || '', b.consequence || '', b.affected || '', b.existing_measure || '',

            prob, sev, score, priority, level, b.recommended_measures || '',

            targetProb, targetSev, targetScore, targetPriority, targetLevel,

            b.responsible || '', deadline,

            b.status || 'Açık', id

        );



        res.json({ message: 'Risk başarıyla güncellendi', score, level, priority, deadline });

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});

// FAST INLINE CELL EDIT FOR COMPANY RISKS (Only updates company_risks, NEVER touches master risk_library!)
app.patch('/api/company-risks/:id', (req, res) => {
    try {
        const id = req.params.id;
        const current = db.prepare('SELECT * FROM company_risks WHERE id=?').get(id);
        if (!current) return res.status(404).json({ error: 'Risk kaydı bulunamadı' });

        const b = req.body;
        const allowedFields = [
            'activity', 'sub_activity', 'danger', 'risk_effect', 'consequence', 
            'affected', 'existing_measure', 'recommended_measures', 'responsible', 
            'deadline', 'actual_completion_date', 'explanation', 'status'
        ];

        const updates = [];
        const params = [];

        for (const f of allowedFields) {
            if (b[f] !== undefined) {
                updates.push(`${f} = ?`);
                params.push(typeof b[f] === 'string' ? b[f].trim() : b[f]);
            }
        }

        // If prob or sev updated, re-calculate formulas automatically
        if (b.prob !== undefined || b.sev !== undefined) {
            const prob = b.prob !== undefined ? Math.min(5, Math.max(1, parseInt(b.prob) || 1)) : current.prob;
            const sev = b.sev !== undefined ? Math.min(5, Math.max(1, parseInt(b.sev) || 1)) : current.sev;
            const score = prob * sev;
            const priority = score >= 25 ? 1 : (score >= 15 ? 2 : (score >= 8 ? 3 : (score >= 2 ? 4 : 5)));
            const level = score >= 25 ? 'Çok Yüksek' : (score >= 15 ? 'Yüksek' : (score >= 8 ? 'Orta' : 'Düşük'));
            let deadline = b.deadline || current.deadline;
            if (!deadline || deadline === 'EN KISA ZAMANDA' || deadline.trim() === '' || deadline.includes('GÜN') || deadline === 'ÖNLEM ALMAYA GEREK YOK') {
                deadline = score >= 25 ? 'HEMEN / 1-3 GÜN' : (score >= 15 ? 'EN KISA ZAMANDA / 4-7 GÜN' : (score >= 8 ? '8-15 GÜN' : 'ÖNLEM ALMAYA GEREK YOK'));
            }
            updates.push('prob = ?', 'sev = ?', 'score = ?', 'priority = ?', 'level = ?', 'deadline = ?');
            params.push(prob, sev, score, priority, level, deadline);
        }

        // If target_prob or target_sev updated
        if (b.target_prob !== undefined || b.target_sev !== undefined) {
            const tProb = b.target_prob !== undefined ? Math.min(5, Math.max(1, parseInt(b.target_prob) || 1)) : (current.target_prob || 1);
            const tSev = b.target_sev !== undefined ? Math.min(5, Math.max(1, parseInt(b.target_sev) || 1)) : (current.target_sev || 1);
            const tScore = tProb * tSev;
            const tPriority = tScore >= 25 ? 1 : (tScore >= 15 ? 2 : (tScore >= 8 ? 3 : (tScore >= 2 ? 4 : 5)));
            const tLevel = tScore >= 25 ? 'Çok Yüksek' : (tScore >= 15 ? 'Yüksek' : (tScore >= 8 ? 'Orta' : 'Düşük'));
            updates.push('target_prob = ?', 'target_sev = ?', 'target_score = ?', 'target_priority = ?', 'target_level = ?');
            params.push(tProb, tSev, tScore, tPriority, tLevel);
        }

        // If final_prob or final_sev updated (Önlemler Alındıktan Sonraki RD - 3. Puanlama)
        if (b.final_prob !== undefined || b.final_sev !== undefined) {
            const fProb = b.final_prob !== undefined ? Math.min(5, Math.max(0, parseInt(b.final_prob) || 0)) : (current.final_prob || 0);
            const fSev = b.final_sev !== undefined ? Math.min(5, Math.max(0, parseInt(b.final_sev) || 0)) : (current.final_sev || 0);
            const fScore = fProb * fSev;
            const fPriority = fScore >= 25 ? 1 : (fScore >= 15 ? 2 : (fScore >= 8 ? 3 : (fScore >= 2 ? 4 : (fScore > 0 ? 5 : 0))));
            const fLevel = fScore >= 25 ? 'Çok Yüksek' : (fScore >= 15 ? 'Yüksek' : (fScore >= 8 ? 'Orta' : (fScore > 0 ? 'Düşük' : 'Belirlenmedi')));
            updates.push('final_prob = ?', 'final_sev = ?', 'final_score = ?', 'final_priority = ?', 'final_level = ?');
            params.push(fProb, fSev, fScore, fPriority, fLevel);
        }

        if (updates.length > 0) {
            params.push(id);
            db.prepare(`UPDATE company_risks SET ${updates.join(', ')} WHERE id=?`).run(...params);
        }

        const updated = db.prepare('SELECT * FROM company_risks WHERE id=?').get(id);
        res.json({ message: 'Risk başarıyla güncellendi (Kütüphane korundu)', risk: updated });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});



app.delete('/api/company-risks/:id', (req, res) => {

    try {

        db.prepare('DELETE FROM company_risks WHERE id=?').run(req.params.id);

        res.json({ message: 'Risk kaydı silindi' });

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



// 6. ADEP Modules & Selections

app.get('/api/adep-modules', (req, res) => {
    try {
        const rows = db.prepare('SELECT id, code, title, is_procedure, order_num, content_html FROM adep_modules ORDER BY order_num ASC').all().map(r => {
            const pCount = (r.content_html || '').split('adep-page-portrait').length - 1;
            const { content_html, ...rest } = r;
            return { ...rest, page_count: pCount || 1 };
        });
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/companies/:id/adep-selections', (req, res) => {
    try {
        const companyId = req.params.id;
        const allModules = db.prepare('SELECT code, title, is_procedure, order_num, content_html FROM adep_modules ORDER BY order_num ASC').all();
        const userSelections = db.prepare('SELECT module_code, is_selected FROM company_adep_selections WHERE company_id=?').all(companyId);
        
        const selMap = {};
        userSelections.forEach(s => { selMap[s.module_code] = s.is_selected === 1; });

        const result = allModules.map(m => {
            const pCount = (m.content_html || '').split('adep-page-portrait').length - 1;
            const { content_html, ...rest } = m;
            return {
                ...rest,
                page_count: pCount || 1,
                is_selected: m.is_procedure === 1 ? true : (selMap[m.code] !== undefined ? selMap[m.code] : true)
            };
        });

        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});



app.post('/api/companies/:id/adep-selections', (req, res) => {

    try {

        const companyId = req.params.id;

        const selections = req.body.selections || [];



        const upsert = db.prepare(`

            INSERT INTO company_adep_selections (company_id, module_code, is_selected)

            VALUES (?, ?, ?)

            ON CONFLICT(company_id, module_code) DO UPDATE SET is_selected=excluded.is_selected

        `);



        const tx = db.transaction(() => {

            for (const s of selections) {

                const val = (s.code === '3.0') ? 1 : (s.is_selected ? 1 : 0);

                upsert.run(companyId, s.code, val);

            }

        });

        tx();



        res.json({ message: 'ADEP modül seçimleri kaydedildi' });

    } catch (err) {

        res.status(500).json({ error: err.message });

    }

});



// Single Module Exact Excel Preview

app.get('/api/adep-modules/:code/preview', (req, res) => {

    try {

        const { code } = req.params;

        const companyId = req.query.company_id;

        let company = null;

        if (companyId) {

            company = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);

        }

        const module = db.prepare('SELECT * FROM adep_modules WHERE code=?').get(code);

        if (!module) return res.status(404).send('Modül bulunamadı');



        let html = module.content_html || '<p>İçerik bulunamadı.</p>';

        if (company) {
            html = replaceDocumentPlaceholders(html, company, db);
        }



        const fullHtml = `

<!DOCTYPE html>

<html lang="tr">

<head>

    <meta charset="UTF-8">

    <title>${module.code} - ${module.title} (Birebir Excel Görünümü)</title>

    <style>

        body { font-family: Calibri, 'Segoe UI', Arial, sans-serif; margin: 0; background: #f8fafc; color: #000; padding: 20px; }

        .excel-preview-container { max-width: 960px; margin: 0 auto; background: white; padding: 25px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); border: 1px solid #cbd5e1; border-radius: 8px; }

        .top-bar { max-width: 960px; margin: 0 auto 15px auto; display: flex; justify-content: space-between; align-items: center; }

        .btn-print { padding: 6px 14px; background: #dc2626; color: white; border: none; border-radius: 6px; font-weight: 700; font-size: 12px; cursor: pointer; }

        @media print {

            body { background: white; padding: 0; }

            .top-bar { display: none !important; }

            .excel-preview-container { box-shadow: none; border: none; padding: 0; }

        }

    </style>

</head>

<body>

    <div class="top-bar">

        <div>

            <strong style="font-size: 14px; color: #1e293b;">${module.title}</strong>

            <span style="font-size: 11px; color: #64748b; margin-left: 10px;">Birebir Excel Sayfası Önizlemesi</span>

        </div>

        <button onclick="window.print()" class="btn-print">Yazdır / PDF</button>

    </div>

    <div class="excel-preview-container">

        ${html}

    </div>

</body>

</html>

        `;

        res.send(fullHtml);

    } catch (err) {

        res.status(500).send('Hata: ' + err.message);

    }

});



// 7. PRINT REPORTS

// Risk Assessment Report


// Modular Route Registration
registerDataTransferRoutes(app, db, { DB_PATH, reloadDbFromFile });
const { replaceDocumentPlaceholders } = registerRiskReportRoutes(app, db, runtime);
const { generateYcpReport, getCompanyYcpPlanData } = registerAdepAndAssignmentRoutes(app, db, runtime, { replaceDocumentPlaceholders });
registerAnnualRoutes(app, db, runtime, { generateYcpReport, getCompanyYcpPlanData });

// Single Page Frontend
app.use((req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'), (err) => {
        if (err && !res.headersSent) {
            res.status(404).send('Not Found');
        }
    });
});

app.listen(PORT, process.env.HOST || '0.0.0.0', () => {
    console.log(`====================================================`);
    console.log(` Risk Analizi Portali Sunucusu Aktif! (risk.cankayaosgb.tr)`);
    console.log(` Adres: http://localhost:${PORT}`);
    console.log(` VDS Ag Erisimi: http://0.0.0.0:${PORT}`);
    console.log(`====================================================`);
});
