/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'utf8');
const REQUIRED_TABLES = ['users', 'companies', 'risk_library'];

function getTableCounts(dbInstance) {
    const tables = [
        'users',
        'companies',
        'company_risks',
        'risk_library',
        'annual_evaluations',
        'annual_company_directory',
        'employees',
        'pending_library_risks',
    ];
    const counts = {};
    const existing = new Set(
        dbInstance.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name)
    );
    for (const t of tables) {
        if (existing.has(t)) {
            counts[t] = dbInstance.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
        } else {
            counts[t] = 0;
        }
    }
    return counts;
}

function registerDataTransferRoutes(app, db, { DB_PATH, reloadDbFromFile }) {
    function requireAdmin(req, res, next) {
        if (!req.user) {
            return res.status(401).json({ error: 'Oturum açmanız gerekiyor.' });
        }
        if (req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Bu işlem yalnızca yönetici (admin) yetkisine açıktır.' });
        }
        next();
    }

    app.get('/api/admin/data/status', requireAdmin, (req, res) => {
        try {
            const sizeBytes = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
            res.json({
                success: true,
                dbSizeMb: Number((sizeBytes / (1024 * 1024)).toFixed(2)),
                counts: getTableCounts(db),
                platform: process.platform,
                publicUrl: process.env.PUBLIC_URL || 'https://risk.cankayaosgb.tr',
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.get('/api/admin/data/export-db', requireAdmin, async (req, res) => {
        const dateStr = new Date().toISOString().slice(0, 10);
        const tmpPath = path.join(os.tmpdir(), `risk_portali_export_${Date.now()}.db`);
        try {
            await db.backup(tmpPath);
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Content-Disposition', `attachment; filename="risk_portali_yedek_${dateStr}.db"`);
            res.sendFile(tmpPath, () => {
                try { fs.unlinkSync(tmpPath); } catch (_) {}
            });
        } catch (err) {
            try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
            res.status(500).json({ error: 'Veritabanı dışa aktarılamadı: ' + err.message });
        }
    });

    app.post('/api/admin/data/import-db', requireAdmin, async (req, res) => {
        const { filename, base64 } = req.body || {};
        if (!base64 || typeof base64 !== 'string') {
            return res.status(400).json({ error: 'Geçerli bir .db dosyası gönderilmedi.' });
        }
        const cleanedB64 = base64.includes(',') ? base64.split(',').pop() : base64;
        const buf = Buffer.from(cleanedB64, 'base64');

        if (buf.length < 100 || !buf.subarray(0, 16).equals(SQLITE_MAGIC)) {
            return res.status(400).json({ error: 'Yüklenen dosya geçerli bir SQLite veritabanı (.db) değil.' });
        }

        const tmpPath = path.join(os.tmpdir(), `risk_portali_import_${Date.now()}.db`);
        let checkDb = null;
        try {
            fs.writeFileSync(tmpPath, buf);
            checkDb = new Database(tmpPath, { readonly: true, fileMustExist: true });
            const tables = new Set(
                checkDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name)
            );
            const missing = REQUIRED_TABLES.filter(t => !tables.has(t));
            if (missing.length > 0) {
                checkDb.close();
                checkDb = null;
                return res.status(400).json({
                    error: `Veritabanında gerekli tablolar eksik: ${missing.join(', ')}`
                });
            }
            checkDb.close();
            checkDb = null;

            const { backupFile } = await reloadDbFromFile(tmpPath);
            const counts = getTableCounts(db);
            res.json({
                success: true,
                filename: filename || 'imported.db',
                backupFile,
                counts,
            });
        } catch (err) {
            if (checkDb) {
                try { checkDb.close(); } catch (_) {}
            }
            res.status(500).json({ error: 'Veritabanı içe aktarılamadı: ' + err.message });
        } finally {
            try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
        }
    });
}

module.exports = { registerDataTransferRoutes };
