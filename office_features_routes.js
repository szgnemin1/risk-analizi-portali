/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
const path = require('path');
const fs = require('fs');

function getTodayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function initOfficeFeatureTables(db) {
    // Safe ALTER TABLE migrations on users
    const userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
    if (!userCols.includes('is_on_vacation')) {
        db.exec('ALTER TABLE users ADD COLUMN is_on_vacation INTEGER DEFAULT 0');
    }
    if (!userCols.includes('vacation_start')) {
        db.exec('ALTER TABLE users ADD COLUMN vacation_start TEXT');
    }
    if (!userCols.includes('vacation_end')) {
        db.exec('ALTER TABLE users ADD COLUMN vacation_end TEXT');
    }

    db.exec(`
        CREATE TABLE IF NOT EXISTS vacation_change_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            company_id INTEGER NOT NULL,
            company_name TEXT,
            owner_user_id INTEGER NOT NULL,
            requester_user_id INTEGER NOT NULL,
            requester_name TEXT,
            change_type TEXT NOT NULL,
            target_id INTEGER,
            summary TEXT,
            payload_json TEXT,
            status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            reviewed_at DATETIME
        );

        CREATE TABLE IF NOT EXISTS sector_packages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT DEFAULT '',
            created_by_user_id INTEGER,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS sector_package_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            package_id INTEGER NOT NULL,
            library_risk_id INTEGER NOT NULL,
            UNIQUE(package_id, library_risk_id),
            FOREIGN KEY (package_id) REFERENCES sector_packages(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS system_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
    `);

    // Seed default OSGB settings (CANKAYA) if not present
    db.prepare(`INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)`).run(
        'default_osgb_name',
        'CANKAYA ORTAK SAĞLIK GÜVENLİK BİRİMİ MÜHENDİSLİK EĞİTİM DANIŞMANLIK HİZMETLERİ SANAYİ VE TİCARET LİMİTED ŞİRKETİ'
    );
    db.prepare(`INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)`).run(
        'default_osgb_cert',
        '07.09.2023 / OSGB-4501'
    );
}

function expireVacationsIfNeeded(db) {
    const today = getTodayStr();
    db.prepare(`
        UPDATE users
        SET is_on_vacation = 0
        WHERE is_on_vacation = 1
          AND vacation_end IS NOT NULL
          AND vacation_end != ''
          AND vacation_end < ?
    `).run(today);
}

function isUserActivelyOnVacation(userRow) {
    if (!userRow || !userRow.is_on_vacation) return false;
    const today = getTodayStr();
    if (userRow.vacation_end && userRow.vacation_end < today) return false;
    if (userRow.vacation_start && userRow.vacation_start > today) return false;
    return true;
}

function matchNaceToSectorPackage(naceCode, database) {
    if (!naceCode || !database) return null;
    const digits = String(naceCode).replace(/[^0-9]/g, '');
    if (digits.length < 2) return null;
    const p2 = digits.slice(0, 2);
    const p4 = digits.length >= 4 ? digits.slice(0, 4) : p2;
    const p6 = digits.length >= 6 ? digits.slice(0, 6) : p4;

    let targetName = null;

    // 1. Akaryakıt & Enerji
    if (p6.startsWith('4730') || p4 === '4730') targetName = 'Akaryakıt İstasyonu & LPG Otogaz Satış Tesisleri';
    else if (p6 === '432104') targetName = 'Güneş Enerjisi Santralleri (GES) Kurulum & Montaj';
    else if (p6 === '351105') targetName = 'Rüzgar Enerjisi Santralleri (RES) & Türbin Bakımı';
    else if (p4 === '4321') targetName = 'Elektrik Taahhüt, Bina Tesisatı & Pano Montajı';
    else if (['3512', '3513'].includes(p4) || p2 === '35') targetName = 'Trafo, Yüksek Gerilim Şalt Sahası & Dağıtım Şebekesi';

    // 2. Otomotiv & Servis
    else if (p6 === '452001') targetName = 'Oto Mekanik Bakım & Tamir Servisi (Oto Sanayi)';
    else if (p6 === '452002') targetName = 'Oto Kaporta, Şasi Düzeltme & Oto Boyama Servisleri';
    else if (p6 === '452003') targetName = 'Oto Lastik Tamir, Değişim, Balans & Rot Ayarı';
    else if (p6 === '452004') targetName = 'Oto Yıkama, Kuaför & Detaylı Araç Temizliği';
    else if (p4 === '4520' || ['29', '30'].includes(p2)) targetName = 'Oto Mekanik Bakım & Tamir Servisi (Oto Sanayi)';

    // 3. İnşaat & Yapı
    else if (p4 === '4120' && (p6 === '412001' || p6 === '412003')) targetName = 'Tarihi Eser Restorasyonu & Yapı Güçlendirme';
    else if (['4331', '4332', '4333', '4334'].includes(p4)) targetName = 'İç Mekan, Dekorasyon & İnce İnşaat İşleri';
    else if (['4311', '4312'].includes(p4)) targetName = 'Bina Yıkımı, Hafriyat & Asbest Söküm İşleri';
    else if (['4329', '4391'].includes(p4)) targetName = 'İzolasyon, Yalıtım & Çatı Kaplama İşleri';
    else if (['2511', '4399'].includes(p4)) targetName = 'Çelik Konstrüksiyon & Prefabrik Yapı Montajı';
    else if (p2 === '42') targetName = 'Yol, Asfalt, Köprü & Altyapı İnşaatı';
    else if (p2 === '41') targetName = 'Bina İnşaatı & Şantiye (Kaba Yapı İşleri)';
    else if (p2 === '43') targetName = 'İç Mekan, Dekorasyon & İnce İnşaat İşleri';

    // 4. Sağlık & Bakım
    else if (['4773', '4646'].includes(p4)) targetName = 'Eczaneler & Tıbbi İlaç Depoları';
    else if (['7500', '4776'].includes(p4)) targetName = 'Veteriner Klinikleri, Hayvan Hastaneleri & Pet Shop';
    else if (p6 === '869001') targetName = 'Tıbbi Biyokimya & Tanı Laboratuvarları';
    else if (['86', '87', '88'].includes(p2)) targetName = 'Hastaneler, Tıp Merkezleri & Muayenehaneler';

    // 5. Hizmet, Spor & Turizm
    else if (p4 === '9602') targetName = 'Kuaför, Berber & Güzellik Salonları';
    else if (p4 === '9601') targetName = 'Kuru Temizleme, Çamaşırhane & Ütüleme Tesisleri';
    else if (['9311', '9313'].includes(p4) || p2 === '93') targetName = 'Spor Salonu, Fitness & Yüzme Havuzu Tesisleri';
    else if (p2 === '55') targetName = 'Otel, Tatil Köyü & Konaklama Tesisleri';
    else if (p4 === '8010' || p2 === '80') targetName = 'Özel Güvenlik Hizmetleri (Bina, AVM & Tesis Koruma)';
    else if (['6832', '8110'].includes(p4) || p2 === '68') targetName = 'Site, Apartman & Tesis Yönetimi';
    else if (p4 === '8130') targetName = 'Bahçe Düzenleme, Peyzaj & Fidanlık Hizmetleri';

    // 6. Bilişim & Danışmanlık
    else if (['6201', '6202', '6311'].includes(p4) || ['62', '63'].includes(p2)) targetName = 'Yazılım, Bilişim & Veri Merkezi (Data Center)';
    else if (['7111', '7112'].includes(p4)) targetName = 'Mühendislik, Mimarlık & Projelendirme Ofisleri';
    else if (p4 === '7120') targetName = 'Tahribatsız Muayene (NDT) & Kalite Kontrol Laboratuvarı';
    else if (['58', '59', '60', '64', '65', '66', '69', '70', '72', '73', '74', '78', '82'].includes(p2)) targetName = 'Mali Müşavirlik, Hukuk & Genel İdari Büro Hizmetleri';

    // 7. Gıda & Yeme-İçme
    else if (p4 === '1071') targetName = 'Fırıncılık, Ekmek & Unlu Mamuller İmalatı';
    else if (p6.startsWith('561004') || p4 === '5630') targetName = 'Kafe, Pastane, Bar & İçecek Sunum İşletmeleri';
    else if (p2 === '56') targetName = 'Restoran, Lokanta, Tabldot & Yemekhane Hizmetleri';
    else if (['10', '11'].includes(p2)) targetName = 'Endüstriyel Gıda Üretim & Vakumlu Paketleme Fabrikaları';

    // 8. Ağaç & Mobilya
    else if (p4 === '1610') targetName = 'Kereste Fabrikası, Hızarhane & Bıçkı Tesisleri';
    else if (['16', '31'].includes(p2)) targetName = 'Mobilya İmalatı, Ahşap Doğrama & Montaj Atölyeleri';

    // 9. Metal & Makine
    else if (p4 === '2562') targetName = 'Talaşlı İmalat, CNC, Torna & Freze Atölyeleri';
    else if (p4 === '2550') targetName = 'Kaynak, Metal Kesme & Sac Şekillendirme';
    else if (p4 === '2561') targetName = 'Metal Kaplama, Galvaniz & Polisaj İşleri';
    else if (p2 === '24') targetName = 'Dökümhane & Metal Ergitme Tesisleri';
    else if (['25', '28'].includes(p2)) targetName = 'Talaşlı İmalat, CNC, Torna & Freze Atölyeleri';

    // 10. Tekstil & Deri
    else if (['13', '14', '15'].includes(p2)) targetName = 'Konfeksiyon, Dikiş & Hazır Giyim Atölyeleri';

    // 11. Depolama & Nakliye
    else if (p4 === '5210') targetName = 'Lojistik Depo, Antrepo, Ambar & Raf Sistemleri';
    else if (p4 === '4939') targetName = 'Personel, Okul & Öğrenci Servis Taşımacılığı';
    else if (['5222', '5224'].includes(p4)) targetName = 'Konteyner Sahası, Liman & Ağır Yük Elleçleme';
    else if (['49', '50', '51', '52', '53'].includes(p2)) targetName = 'Karayolu Nakliye, Taşımacılık & Kargo Dağıtım';

    // 12. Ticaret & Market
    else if (p4 === '4711') targetName = 'Süpermarket, Hipermarket & Gıda Perakendeciliği';
    else if (['46', '47'].includes(p2)) targetName = 'Toptan & Perakende Mağazacılık (Giyim, Züccaciye, Yapı)';

    // 13. Kimya & Plastik
    else if (['2221', '2222', '2229'].includes(p4)) targetName = 'Plastik Enjeksiyon, Ekstrüzyon & Şişirme Atölyeleri';
    else if (['2211', '2219'].includes(p4)) targetName = 'Kauçuk & Lastik Parça İmalatı';
    else if (['19', '20', '21'].includes(p2)) targetName = 'Kimyasal İmalat, Mum & Parafin Ürünleri Üretimi';

    // 14. Tarım & Hayvancılık
    else if (p4 === '0147') targetName = 'Tavuk Çiftliği & Kanatlı Hayvan Yetiştiriciliği';
    else if (['01', '02', '03'].includes(p2)) targetName = 'Bahçe Düzenleme, Peyzaj & Fidanlık Hizmetleri';

    else targetName = 'Mali Müşavirlik, Hukuk & Genel İdari Büro Hizmetleri';

    if (!targetName) return null;
    const pkg = database.prepare(`
        SELECT p.id, p.name, p.description,
               (SELECT COUNT(*) FROM sector_package_items spi WHERE spi.package_id = p.id) as item_count
        FROM sector_packages p
        WHERE p.name = ?
    `).get(targetName);
    return pkg || null;
}

function importLibraryRisksToCompany(database, normFn, companyId, libIds) {
    if (!Array.isArray(libIds) || libIds.length === 0) return { inserted: 0, skipped: 0 };
    const norm = normFn || ((s) => String(s || '').toLowerCase().trim());
    const existingRows = database.prepare('SELECT library_risk_id, activity, sub_activity, danger FROM company_risks WHERE company_id = ?').all(companyId);
    const existingLibIds = new Set(existingRows.map(r => r.library_risk_id).filter(Boolean));
    const existingKeys = new Set(existingRows.map(r => `${norm(r.activity)}|${norm(r.sub_activity)}|${norm(r.danger)}`));

    const getLib = database.prepare('SELECT * FROM risk_library WHERE id = ?');
    const insRisk = database.prepare(`
        INSERT INTO company_risks (
            company_id, library_risk_id, activity, sub_activity, danger, risk_effect, consequence,
            affected, existing_measure, prob, sev, score, priority, level,
            recommended_measures, target_prob, target_sev, target_score, target_priority, target_level,
            responsible, deadline, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Açık')
    `);

    let inserted = 0;
    let skipped = 0;
    const tx = database.transaction(() => {
        for (const lid of libIds) {
            const idNum = parseInt(lid, 10);
            if (!idNum || existingLibIds.has(idNum)) { skipped++; continue; }
            const lib = getLib.get(idNum);
            if (!lib) { skipped++; continue; }
            const key = `${norm(lib.activity)}|${norm(lib.sub_activity)}|${norm(lib.danger)}`;
            if (existingKeys.has(key)) { skipped++; continue; }

            insRisk.run(
                companyId, lib.id,
                lib.activity, lib.sub_activity || '', lib.danger,
                lib.risk_effect || '-', lib.consequence || '-',
                lib.affected || 'Çalışanlar', lib.existing_measure || 'Yok',
                lib.initial_prob || 3, lib.initial_sev || 4, lib.initial_score || 12,
                lib.initial_priority || 3, lib.initial_level || 'Orta',
                lib.recommended_measures || '',
                lib.target_prob || 1, lib.target_sev || 4, lib.target_score || 4,
                lib.target_priority || 4, lib.target_level || 'Düşük',
                lib.responsible || 'İşveren Vekili, İş Güvenliği Uzmanı',
                lib.deadline || 'EN KISA ZAMANDA'
            );
            existingLibIds.add(idNum);
            existingKeys.add(key);
            inserted++;
        }
    });
    tx();
    return { inserted, skipped };
}

function autoLoadSectorPackageForCompany(companyId, naceCode, database, normFn, force = false) {
    if (!companyId || !naceCode || !database) return null;
    const existingCount = database.prepare('SELECT COUNT(*) as cnt FROM company_risks WHERE company_id = ?').get(companyId)?.cnt || 0;
    if (existingCount > 0 && !force) {
        return null;
    }
    const pkg = matchNaceToSectorPackage(naceCode, database);
    if (!pkg) return null;
    const libIds = database.prepare('SELECT library_risk_id FROM sector_package_items WHERE package_id = ?').all(pkg.id).map(r => r.library_risk_id);
    const result = importLibraryRisksToCompany(database, normFn, companyId, libIds);
    return {
        package_id: pkg.id,
        package_name: pkg.name,
        inserted: result.inserted,
        skipped: result.skipped
    };
}

function registerOfficeFeatureRoutes(app, db, normalizeTr, requireRole, calcLMatrix) {
    initOfficeFeatureTables(db);
    expireVacationsIfNeeded(db);

    // Periodic check every 10 minutes to auto-expire finished vacations
    setInterval(() => {
        try { expireVacationsIfNeeded(db); } catch (_) {}
    }, 10 * 60 * 1000);

    // =========================================================================
    // 1. AUTOMATIC DAILY SQLITE BACKUP + ADMIN BACKUP ENDPOINTS
    // =========================================================================
    const BACKUP_DIR = path.join(__dirname, 'backups');
    if (!fs.existsSync(BACKUP_DIR)) {
        fs.mkdirSync(BACKUP_DIR, { recursive: true });
    }

    async function performBackup(customName = null) {
        const today = getTodayStr();
        const filename = customName || `isg_${today}.db`;
        const destPath = path.join(BACKUP_DIR, filename);
        await db.backup(destPath);
        // Prune backups older than 30 days
        try {
            const files = fs.readdirSync(BACKUP_DIR)
                .filter(f => f.endsWith('.db'))
                .map(f => ({ name: f, mtime: fs.statSync(path.join(BACKUP_DIR, f)).mtimeMs }))
                .sort((a, b) => b.mtime - a.mtime);
            if (files.length > 30) {
                files.slice(30).forEach(old => {
                    try { fs.unlinkSync(path.join(BACKUP_DIR, old.name)); } catch (_) {}
                });
            }
        } catch (_) {}
        return { filename, size: fs.statSync(destPath).size };
    }

    // Run daily backup at startup if today's backup doesn't exist
    const todayBackupPath = path.join(BACKUP_DIR, `isg_${getTodayStr()}.db`);
    if (!fs.existsSync(todayBackupPath)) {
        performBackup().then(info => {
            console.log(`[Yedekleme] Günlük otomatik veritabanı yedeği alındı: ${info.filename}`);
        }).catch(err => console.error('[Yedekleme] Başlangıç yedek hatası:', err.message));
    }
    // Check every 6 hours if today's backup exists
    setInterval(() => {
        const p = path.join(BACKUP_DIR, `isg_${getTodayStr()}.db`);
        if (!fs.existsSync(p)) {
            performBackup().catch(() => {});
        }
    }, 6 * 60 * 60 * 1000);

    app.get('/api/admin/backups', requireRole('admin'), (req, res) => {
        try {
            const files = fs.readdirSync(BACKUP_DIR)
                .filter(f => f.endsWith('.db'))
                .map(f => {
                    const st = fs.statSync(path.join(BACKUP_DIR, f));
                    return {
                        filename: f,
                        size_bytes: st.size,
                        size_mb: (st.size / (1024 * 1024)).toFixed(2),
                        created_at: st.mtime.toISOString()
                    };
                })
                .sort((a, b) => b.created_at.localeCompare(a.created_at));
            res.json(files);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.post('/api/admin/backups/now', requireRole('admin'), async (req, res) => {
        try {
            const now = new Date();
            const stamp = `${getTodayStr()}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
            const info = await performBackup(`isg_manual_${stamp}.db`);
            res.json({ success: true, ...info, message: `Anlık yedek alındı: ${info.filename}` });
        } catch (err) {
            res.status(500).json({ error: 'Yedek alınamadı: ' + err.message });
        }
    });

    app.get('/api/admin/backups/download/:filename', requireRole('admin'), (req, res) => {
        try {
            const safeName = path.basename(req.params.filename || '');
            if (!safeName.endsWith('.db') || safeName.includes('..')) {
                return res.status(400).json({ error: 'Geçersiz yedek dosya adı.' });
            }
            const fullPath = path.join(BACKUP_DIR, safeName);
            if (!fs.existsSync(fullPath)) {
                return res.status(404).json({ error: 'Yedek dosyası bulunamadı.' });
            }
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
            fs.createReadStream(fullPath).pipe(res);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // =========================================================================
    // 2. ADMIN COMPANY OWNERSHIP TRANSFER (UZMANLAR ARASI FİRMA DEVRİ)
    // =========================================================================
    app.get('/api/admin/companies-ownership', requireRole('admin'), (req, res) => {
        try {
            const rows = db.prepare(`
                SELECT c.id, c.name, c.nace_code, c.hazard_class, c.employee_count_total, c.revision_no,
                       c.created_by_user_id, u.full_name as owner_name, u.username as owner_username
                FROM companies c
                LEFT JOIN users u ON u.id = c.created_by_user_id
                ORDER BY c.id DESC
            `).all();
            res.json(rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.post('/api/admin/companies/transfer', requireRole('admin'), (req, res) => {
        try {
            const targetUserId = parseInt(req.body.target_user_id, 10);
            const fromUserId = req.body.from_user_id ? parseInt(req.body.from_user_id, 10) : null;
            const companyIds = Array.isArray(req.body.company_ids) ? req.body.company_ids.map(x => parseInt(x, 10)).filter(Boolean) : [];

            const targetUser = db.prepare("SELECT id, full_name, role FROM users WHERE id = ? AND role = 'user' AND is_active = 1").get(targetUserId);
            if (!targetUser) {
                return res.status(400).json({ error: 'Geçerli ve aktif bir hedef İSG Uzmanı seçiniz.' });
            }

            let transferred = 0;
            if (fromUserId) {
                if (fromUserId === targetUserId) {
                    return res.status(400).json({ error: 'Kaynak ve hedef uzman aynı olamaz.' });
                }
                const info = db.prepare('UPDATE companies SET created_by_user_id = ? WHERE created_by_user_id = ?').run(targetUserId, fromUserId);
                transferred = info.changes;
            } else if (companyIds.length > 0) {
                const placeholders = companyIds.map(() => '?').join(',');
                const info = db.prepare(`UPDATE companies SET created_by_user_id = ? WHERE id IN (${placeholders})`).run(targetUserId, ...companyIds);
                transferred = info.changes;
            } else {
                return res.status(400).json({ error: 'Devredilecek firma veya kaynak uzman seçilmedi.' });
            }

            res.json({
                success: true,
                transferred,
                target_name: targetUser.full_name,
                message: `${transferred} firma başarıyla ${targetUser.full_name} hesabına devredildi.`
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // =========================================================================
    // 3. VACATION MODE & DELEGATED CHANGE APPROVALS (TATİLDEYİM MODU)
    // =========================================================================
    app.post('/api/auth/vacation', requireRole('admin', 'user'), (req, res) => {
        try {
            const enable = !!req.body.is_on_vacation;
            const startDate = (req.body.vacation_start || '').trim();
            const endDate = (req.body.vacation_end || '').trim();

            if (enable) {
                if (!startDate || !endDate) {
                    return res.status(400).json({ error: 'Tatildeyim modunu açmak için başlangıç ve bitiş tarihi zorunludur.' });
                }
                if (endDate < startDate) {
                    return res.status(400).json({ error: 'Bitiş tarihi başlangıç tarihinden önce olamaz.' });
                }
                const today = getTodayStr();
                if (endDate < today) {
                    return res.status(400).json({ error: 'Bitiş tarihi bugünden geçmiş bir tarih olamaz.' });
                }
                db.prepare('UPDATE users SET is_on_vacation = 1, vacation_start = ?, vacation_end = ? WHERE id = ?')
                    .run(startDate, endDate, req.user.id);
                return res.json({
                    success: true,
                    is_on_vacation: true,
                    vacation_start: startDate,
                    vacation_end: endDate,
                    message: `Tatildeyim modu aktif edildi (${startDate} – ${endDate}). Bu tarihler arasında dosyalarınız diğer uzmanlara vekalet modunda görünecektir.`
                });
            } else {
                db.prepare('UPDATE users SET is_on_vacation = 0 WHERE id = ?').run(req.user.id);
                return res.json({
                    success: true,
                    is_on_vacation: false,
                    message: 'Tatildeyim modu kapatıldı. Dosyalarınız diğer uzmanlardan gizlendi.'
                });
            }
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.get('/api/vacation/pending-changes', requireRole('admin', 'user'), (req, res) => {
        try {
            expireVacationsIfNeeded(db);
            const me = db.prepare('SELECT is_on_vacation, vacation_start, vacation_end FROM users WHERE id = ?').get(req.user.id);
            if (!me || !me.is_on_vacation) {
                return res.json({ is_on_vacation: false, items: [] });
            }
            const rows = db.prepare(`
                SELECT * FROM vacation_change_requests
                WHERE owner_user_id = ? AND status = 'pending'
                ORDER BY id DESC
            `).all(req.user.id);
            res.json({ is_on_vacation: true, items: rows });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    function applyApprovedVacationChange(reqRow) {
        const payload = JSON.parse(reqRow.payload_json || '{}');
        const cid = reqRow.company_id;

        if (reqRow.change_type === 'company_update') {
            const colsInfo = db.prepare('PRAGMA table_info(companies)').all().map(c => c.name);
            const forbidden = new Set(['id', 'created_at', 'created_by_user_id']);
            const keys = Object.keys(payload).filter(k => colsInfo.includes(k) && !forbidden.has(k));
            if (keys.length > 0) {
                const setSql = keys.map(k => `${k} = ?`).join(', ');
                db.prepare(`UPDATE companies SET ${setSql} WHERE id = ?`).run(...keys.map(k => payload[k]), cid);
            }
            return;
        }

        if (reqRow.change_type === 'risk_add') {
            const calc = calcLMatrix(payload.prob, payload.sev, payload.target_prob, payload.target_sev, payload.deadline);
            db.prepare(`
                INSERT INTO company_risks (
                    company_id, activity, sub_activity, danger, risk_effect, consequence,
                    affected, existing_measure, prob, sev, score, priority, level,
                    recommended_measures, target_prob, target_sev, target_score, target_priority, target_level,
                    responsible, deadline, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Açık')
            `).run(
                cid,
                payload.activity || 'Genel',
                payload.sub_activity || '',
                payload.danger || '',
                payload.risk_effect || '-',
                payload.consequence || payload.risk_effect || '-',
                payload.affected || 'Çalışanlar',
                payload.existing_measure || 'Yok',
                calc.prob, calc.sev, calc.score, calc.priority, calc.level,
                payload.recommended_measures || '',
                calc.tProb, calc.tSev, calc.tScore, calc.tPriority, calc.tLevel,
                payload.responsible || 'İşveren Vekili, İş Güvenliği Uzmanı',
                calc.deadline
            );
            return;
        }

        if (reqRow.change_type === 'risk_update' && reqRow.target_id) {
            const colsInfo = db.prepare('PRAGMA table_info(company_risks)').all().map(c => c.name);
            const forbidden = new Set(['id', 'company_id']);
            const keys = Object.keys(payload).filter(k => colsInfo.includes(k) && !forbidden.has(k));
            if (keys.length > 0) {
                const setSql = keys.map(k => `${k} = ?`).join(', ');
                db.prepare(`UPDATE company_risks SET ${setSql} WHERE id = ? AND company_id = ?`).run(...keys.map(k => payload[k]), reqRow.target_id, cid);
            }
            return;
        }

        if (reqRow.change_type === 'risk_delete' && reqRow.target_id) {
            db.prepare('DELETE FROM company_risks WHERE id = ? AND company_id = ?').run(reqRow.target_id, cid);
            return;
        }

        if (reqRow.change_type === 'risk_import' || reqRow.change_type === 'risk_import_package') {
            let libIds = Array.isArray(payload.library_risk_ids) ? payload.library_risk_ids : [];
            if (reqRow.change_type === 'risk_import_package' && payload.package_id) {
                libIds = db.prepare('SELECT library_risk_id FROM sector_package_items WHERE package_id = ?').all(payload.package_id).map(r => r.library_risk_id);
            }
            importLibraryRisksToCompany(db, normalizeTr, cid, libIds);
            return;
        }

        if (reqRow.change_type === 'ycp_update' && Array.isArray(payload.activities)) {
            db.prepare('UPDATE companies SET ycp_custom_data = ? WHERE id = ?').run(JSON.stringify(payload.activities), cid);
            return;
        }

        if (reqRow.change_type === 'adep_update' && Array.isArray(payload.selections)) {
            const upsert = db.prepare(`
                INSERT INTO company_adep_selections (company_id, module_code, is_selected)
                VALUES (?, ?, ?)
                ON CONFLICT(company_id, module_code) DO UPDATE SET is_selected = excluded.is_selected
            `);
            for (const s of payload.selections) {
                upsert.run(cid, s.code, s.is_selected ? 1 : 0);
            }
        }
    }

    app.post('/api/vacation/pending-changes/:id/approve', requireRole('admin', 'user'), (req, res) => {
        try {
            const row = db.prepare("SELECT * FROM vacation_change_requests WHERE id = ? AND owner_user_id = ? AND status = 'pending'").get(req.params.id, req.user.id);
            if (!row) return res.status(404).json({ error: 'Bekleyen değişiklik talebi bulunamadı.' });

            const tx = db.transaction(() => {
                applyApprovedVacationChange(row);
                db.prepare("UPDATE vacation_change_requests SET status = 'approved', reviewed_at = datetime('now') WHERE id = ?").run(row.id);
            });
            tx();

            res.json({ success: true, message: 'Vekil uzmanın değişikliği onaylandı ve dosyaya uygulandı.' });
        } catch (err) {
            res.status(500).json({ error: 'Onay uygulanırken hata: ' + err.message });
        }
    });

    app.post('/api/vacation/pending-changes/:id/reject', requireRole('admin', 'user'), (req, res) => {
        try {
            const info = db.prepare("UPDATE vacation_change_requests SET status = 'rejected', reviewed_at = datetime('now') WHERE id = ? AND owner_user_id = ? AND status = 'pending'").run(req.params.id, req.user.id);
            if (info.changes === 0) return res.status(404).json({ error: 'Bekleyen değişiklik talebi bulunamadı.' });
            res.json({ success: true, message: 'Değişiklik talebi reddedildi.' });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // =========================================================================
    // 4. SECTOR RISK PACKAGES (AUTHOR CRUD + SPECIALIST ONE-CLICK IMPORT)
    // =========================================================================

    app.get('/api/author/sector-packages', requireRole('admin', 'author'), (req, res) => {
        try {
            const rows = db.prepare(`
                SELECT p.*, (SELECT COUNT(*) FROM sector_package_items spi WHERE spi.package_id = p.id) as item_count
                FROM sector_packages p
                ORDER BY p.id DESC
            `).all();
            res.json(rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.post('/api/author/sector-packages', requireRole('admin', 'author'), (req, res) => {
        try {
            const name = (req.body.name || '').trim();
            const description = (req.body.description || '').trim();
            if (!name) return res.status(400).json({ error: 'Paket adı zorunludur.' });
            const info = db.prepare('INSERT INTO sector_packages (name, description, created_by_user_id) VALUES (?, ?, ?)').run(name, description, req.user.id);
            res.json({ success: true, id: info.lastInsertRowid, message: 'Sektör paketi oluşturuldu.' });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.delete('/api/author/sector-packages/:id', requireRole('admin', 'author'), (req, res) => {
        try {
            db.prepare('DELETE FROM sector_package_items WHERE package_id = ?').run(req.params.id);
            db.prepare('DELETE FROM sector_packages WHERE id = ?').run(req.params.id);
            res.json({ success: true, message: 'Paket silindi.' });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.get('/api/author/sector-packages/:id/items', requireRole('admin', 'author'), (req, res) => {
        try {
            const rows = db.prepare(`
                SELECT spi.id as item_id, rl.id as library_risk_id, rl.activity, rl.sub_activity, rl.danger, rl.initial_score, rl.initial_level
                FROM sector_package_items spi
                JOIN risk_library rl ON rl.id = spi.library_risk_id
                WHERE spi.package_id = ?
                ORDER BY tr_norm(rl.activity) ASC, tr_norm(rl.sub_activity) ASC, rl.id ASC
            `).all(req.params.id);
            res.json(rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.post('/api/author/sector-packages/:id/items', requireRole('admin', 'author'), (req, res) => {
        try {
            const pkgId = parseInt(req.params.id, 10);
            let libIds = Array.isArray(req.body.library_risk_ids) ? req.body.library_risk_ids : [];
            if (req.body.activity) {
                const byAct = db.prepare('SELECT id FROM risk_library WHERE activity = ?').all(req.body.activity).map(r => r.id);
                libIds = [...libIds, ...byAct];
            }
            const ins = db.prepare('INSERT OR IGNORE INTO sector_package_items (package_id, library_risk_id) VALUES (?, ?)');
            let added = 0;
            const tx = db.transaction(() => {
                for (const lid of libIds) {
                    const r = ins.run(pkgId, parseInt(lid, 10));
                    if (r.changes > 0) added++;
                }
            });
            tx();
            res.json({ success: true, added, message: `${added} madde pakete eklendi.` });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.delete('/api/author/sector-packages/:id/items/:itemId', requireRole('admin', 'author'), (req, res) => {
        try {
            db.prepare('DELETE FROM sector_package_items WHERE id = ? AND package_id = ?').run(req.params.itemId, req.params.id);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Live NACE to sector package match endpoint
    app.get('/api/sector-packages/match', (req, res) => {
        try {
            const nace = req.query.nace || '';
            const pkg = matchNaceToSectorPackage(nace, db);
            if (!pkg) return res.json({ matched: false });
            res.json({ matched: true, package: pkg });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Auto-load NACE-matched package to company
    app.post('/api/companies/:id/risks/auto-load-nace', requireRole('admin', 'author', 'user'), (req, res) => {
        try {
            const companyId = parseInt(req.params.id, 10);
            const comp = db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
            if (!comp) return res.status(404).json({ error: 'Firma bulunamadı.' });
            const nace = (req.body.nace_code || comp.nace_code || '').trim();
            if (!nace) return res.status(400).json({ error: 'Firmanın NACE kodu bulunamadı.' });
            const force = !!req.body.force;
            const result = autoLoadSectorPackageForCompany(companyId, nace, db, normalizeTr, force);
            if (!result) {
                return res.status(400).json({
                    error: 'Eşleşen paket bulunamadı veya firmanın risk matrisi zaten dolu (üzerine eklemek için force: true gönderin).'
                });
            }
            res.json({
                success: true,
                message: `"${result.package_name}" sektör paketinden ${result.inserted} madde (Acil Durumlar + İşin Riskleri) matrise yüklendi.`,
                ...result
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Specialist read packages & one-click import
    app.get('/api/sector-packages', requireRole('admin', 'author', 'user'), (req, res) => {
        try {
            const rows = db.prepare(`
                SELECT p.id, p.name, p.description,
                       (SELECT COUNT(*) FROM sector_package_items spi WHERE spi.package_id = p.id) as item_count
                FROM sector_packages p
                WHERE (SELECT COUNT(*) FROM sector_package_items spi WHERE spi.package_id = p.id) > 0
                ORDER BY p.name ASC
            `).all();
            res.json(rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.post('/api/companies/:id/risks/import-package', requireRole('admin', 'author', 'user'), (req, res) => {
        try {
            const companyId = parseInt(req.params.id, 10);
            const packageId = parseInt(req.body.package_id, 10);
            const pkg = db.prepare('SELECT * FROM sector_packages WHERE id = ?').get(packageId);
            if (!pkg) return res.status(404).json({ error: 'Sektör paketi bulunamadı.' });
            const libIds = db.prepare('SELECT library_risk_id FROM sector_package_items WHERE package_id = ?').all(packageId).map(r => r.library_risk_id);
            const result = importLibraryRisksToCompany(db, normalizeTr, companyId, libIds);
            res.json({
                success: true,
                inserted: result.inserted,
                skipped: result.skipped,
                message: `"${pkg.name}" paketinden ${result.inserted} madde matrise eklendi.${result.skipped > 0 ? ` (${result.skipped} mevcut madde atlandı)` : ''}`
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Specialist quick activity-group sector import (all library items of chosen activity/activities)
    app.post('/api/companies/:id/risks/import-activities', requireRole('admin', 'author', 'user'), (req, res) => {
        try {
            const companyId = parseInt(req.params.id, 10);
            const activities = Array.isArray(req.body.activities)
                ? req.body.activities.map(a => String(a || '').trim()).filter(Boolean)
                : [];
            if (activities.length === 0) {
                return res.status(400).json({ error: 'En az bir sektör / faaliyet seçiniz.' });
            }
            const placeholders = activities.map(() => '?').join(',');
            const libIds = db.prepare(`SELECT id FROM risk_library WHERE activity IN (${placeholders})`).all(...activities).map(r => r.id);
            const result = importLibraryRisksToCompany(db, normalizeTr, companyId, libIds);
            res.json({
                success: true,
                inserted: result.inserted,
                skipped: result.skipped,
                message: `Seçilen ${activities.length} sektör/faaliyetten ${result.inserted} madde matrise eklendi.${result.skipped > 0 ? ` (${result.skipped} mevcut madde atlandı)` : ''}`
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // =========================================================================
    // 6. SYSTEM OSGB SETTINGS (READ FOR ALL USERS, EDIT FOR ADMIN ONLY)
    // =========================================================================
    app.get('/api/settings/osgb', requireRole('admin', 'author', 'user'), (req, res) => {
        try {
            const nameRow = db.prepare("SELECT value FROM system_settings WHERE key = 'default_osgb_name'").get();
            const certRow = db.prepare("SELECT value FROM system_settings WHERE key = 'default_osgb_cert'").get();
            res.json({
                osgb_name: (nameRow && nameRow.value) || 'CANKAYA ORTAK SAĞLIK GÜVENLİK BİRİMİ MÜHENDİSLİK EĞİTİM DANIŞMANLIK HİZMETLERİ SANAYİ VE TİCARET LİMİTED ŞİRKETİ',
                osgb_cert_no: (certRow && certRow.value) || '07.09.2023 / OSGB-4501'
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.put('/api/admin/settings/osgb', requireRole('admin'), (req, res) => {
        try {
            const osgbName = String(req.body.osgb_name || '').trim();
            const osgbCert = String(req.body.osgb_cert_no || '').trim();
            const applyAll = !!req.body.apply_to_existing;
            if (!osgbName) {
                return res.status(400).json({ error: 'OSGB firma ünvanı boş bırakılamaz.' });
            }
            db.prepare("INSERT INTO system_settings (key, value) VALUES ('default_osgb_name', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(osgbName);
            db.prepare("INSERT INTO system_settings (key, value) VALUES ('default_osgb_cert', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(osgbCert);

            let updatedCompanies = 0;
            if (applyAll) {
                const info = db.prepare("UPDATE companies SET osgb_name = ?, osgb_cert_no = CASE WHEN ? != '' THEN ? ELSE osgb_cert_no END").run(osgbName, osgbCert, osgbCert);
                updatedCompanies = info.changes || 0;
            }
            res.json({
                success: true,
                osgb_name: osgbName,
                osgb_cert_no: osgbCert,
                updated_companies: updatedCompanies,
                message: applyAll
                    ? `OSGB bilgileri güncellendi ve mevcut ${updatedCompanies} firmaya uygulandı.`
                    : 'Varsayılan OSGB bilgileri başarıyla güncellendi.'
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });
}

// Middleware to intercept write requests when a specialist modifies a vacation-shared company
function createVacationInterceptMiddleware(db) {
    return function vacationIntercept(req, res, next) {
        if (!req.user || req.user.role !== 'user') return next();
        if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();

        let companyId = null;
        let changeType = null;
        let targetId = null;
        let summary = '';

        const mComp = req.path.match(/^\/companies\/(\d+)$/);
        const mRisks = req.path.match(/^\/companies\/(\d+)\/risks$/);
        const mImpBatch = req.path.match(/^\/companies\/(\d+)\/risks\/import-batch$/);
        const mImpPkg = req.path.match(/^\/companies\/(\d+)\/risks\/import-package$/);
        const mYcp = req.path.match(/^\/companies\/(\d+)\/ycp-plan$/);
        const mAdep = req.path.match(/^\/companies\/(\d+)\/adep-selections$/);
        const mCompRisk = req.path.match(/^\/company-risks\/(\d+)$/);
        const mCloneOrRev = req.path.match(/^\/companies\/(\d+)\/(duplicate-risk-analysis|new-revision)$/);

        if (mComp && req.method === 'PUT') {
            companyId = parseInt(mComp[1], 10);
            changeType = 'company_update';
            summary = 'Firma Ana Bilgi / Ekip Atama güncellemesi';
        } else if (mComp && req.method === 'DELETE') {
            companyId = parseInt(mComp[1], 10);
            changeType = 'forbidden_delete';
        } else if (mCloneOrRev) {
            companyId = parseInt(mCloneOrRev[1], 10);
            changeType = 'forbidden_clone';
        } else if (mRisks && req.method === 'POST') {
            companyId = parseInt(mRisks[1], 10);
            changeType = 'risk_add';
            summary = `Yeni risk maddesi ekleme: "${(req.body.danger || '').slice(0, 80)}"`;
        } else if (mImpBatch && req.method === 'POST') {
            companyId = parseInt(mImpBatch[1], 10);
            changeType = 'risk_import';
            const cnt = Array.isArray(req.body.library_risk_ids) ? req.body.library_risk_ids.length : 0;
            summary = `Kütüphaneden ${cnt} risk maddesi ekleme`;
        } else if (mImpPkg && req.method === 'POST') {
            companyId = parseInt(mImpPkg[1], 10);
            changeType = 'risk_import_package';
            summary = `Hazır sektör paketi (ID #${req.body.package_id}) yükleme`;
        } else if (mYcp && req.method === 'POST') {
            companyId = parseInt(mYcp[1], 10);
            changeType = 'ycp_update';
            summary = 'Yıllık Çalışma Planı (YÇP) düzenlemesi';
        } else if (mAdep && req.method === 'POST') {
            companyId = parseInt(mAdep[1], 10);
            changeType = 'adep_update';
            summary = 'ADEP modül seçimleri güncellemesi';
        } else if (mCompRisk && (req.method === 'PUT' || req.method === 'DELETE')) {
            const riskRow = db.prepare('SELECT id, company_id, danger FROM company_risks WHERE id = ?').get(parseInt(mCompRisk[1], 10));
            if (riskRow) {
                companyId = riskRow.company_id;
                targetId = riskRow.id;
                changeType = req.method === 'DELETE' ? 'risk_delete' : 'risk_update';
                summary = req.method === 'DELETE'
                    ? `Risk maddesi silme: "${(riskRow.danger || '').slice(0, 75)}"`
                    : `Risk maddesi düzenleme: "${(riskRow.danger || '').slice(0, 75)}"`;
            }
        }

        if (!companyId || !changeType) return next();

        const comp = db.prepare('SELECT id, name, created_by_user_id FROM companies WHERE id = ?').get(companyId);
        if (!comp || !comp.created_by_user_id || comp.created_by_user_id === req.user.id) {
            return next(); // Own company — proceed normally
        }

        expireVacationsIfNeeded(db);
        const owner = db.prepare('SELECT id, full_name, is_on_vacation, vacation_start, vacation_end FROM users WHERE id = ?').get(comp.created_by_user_id);
        if (!isUserActivelyOnVacation(owner)) {
            return res.status(403).json({ error: 'Bu firma başka bir uzmana aittir ve vekalet paylaşımı kapalıdır.' });
        }

        if (changeType === 'forbidden_delete') {
            return res.status(403).json({ error: 'Vekalet modunda başka bir uzmanın firmasını silemezsiniz.' });
        }
        if (changeType === 'forbidden_clone') {
            return res.status(403).json({ error: 'Vekalet modunda başka bir uzmanın firmasında kopya/revizyon oluşturamazsınız.' });
        }

        const info = db.prepare(`
            INSERT INTO vacation_change_requests (
                company_id, company_name, owner_user_id, requester_user_id, requester_name,
                change_type, target_id, summary, payload_json, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
        `).run(
            comp.id,
            comp.name,
            owner.id,
            req.user.id,
            req.user.full_name || req.user.username,
            changeType,
            targetId,
            summary,
            JSON.stringify(req.body || {})
        );

        return res.json({
            success: true,
            queued_for_owner_approval: true,
            request_id: info.lastInsertRowid,
            message: `Değişiklik firmanın asıl uzmanı (${owner.full_name}) onayına gönderildi.`
        });
    };
}

module.exports = {
    registerOfficeFeatureRoutes,
    createVacationInterceptMiddleware,
    expireVacationsIfNeeded,
    isUserActivelyOnVacation,
    getTodayStr,
    matchNaceToSectorPackage,
    autoLoadSectorPackageForCompany
};
