/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile, execFileSync } = require('child_process');
const { PYTHON_BIN } = require('./lib/runtime');
const {
    registerOfficeFeatureRoutes,
    createVacationInterceptMiddleware,
    expireVacationsIfNeeded
} = require('./office_features_routes');

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || !storedHash.includes(':')) return false;
    const [salt, keyHex] = storedHash.split(':');
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
}

function parseCookies(cookieHeader) {
    const out = {};
    if (!cookieHeader) return out;
    cookieHeader.split(';').forEach(pair => {
        const idx = pair.indexOf('=');
        if (idx > -1) {
            const k = pair.slice(0, idx).trim();
            const v = decodeURIComponent(pair.slice(idx + 1).trim());
            out[k] = v;
        }
    });
    return out;
}

function calcLMatrix(probVal, sevVal, targetProbVal, targetSevVal, customDeadline) {
    const prob = Math.max(1, Math.min(5, parseInt(probVal) || 3));
    const sev = Math.max(1, Math.min(5, parseInt(sevVal) || 4));
    const score = prob * sev;
    const priority = score >= 25 ? 1 : (score >= 15 ? 2 : (score >= 8 ? 3 : (score >= 2 ? 4 : 5)));
    const level = score >= 25 ? 'Çok Yüksek' : (score >= 15 ? 'Yüksek' : (score >= 8 ? 'Orta' : 'Düşük'));

    const tProb = Math.max(1, Math.min(5, parseInt(targetProbVal) || Math.max(1, prob - 2)));
    const tSev = Math.max(1, Math.min(5, parseInt(targetSevVal) || sev));
    const tScore = tProb * tSev;
    const tPriority = tScore >= 25 ? 1 : (tScore >= 15 ? 2 : (tScore >= 8 ? 3 : (tScore >= 2 ? 4 : 5)));
    const tLevel = tScore >= 25 ? 'Çok Yüksek' : (tScore >= 15 ? 'Yüksek' : (tScore >= 8 ? 'Orta' : 'Düşük'));

    let deadline = (customDeadline || '').trim();
    if (!deadline || deadline === 'EN KISA ZAMANDA') {
        deadline = score >= 25 ? 'HEMEN / 1-3 GÜN' : (score >= 15 ? 'EN KISA ZAMANDA / 4-7 GÜN' : (score >= 8 ? '8-15 GÜN' : 'ÖNLEM ALMAYA GEREK YOK'));
    }

    return { prob, sev, score, priority, level, tProb, tSev, tScore, tPriority, tLevel, deadline };
}

function registerAuthAndAuthorRoutes(app, db, normalizeTr) {
    // 1. Initialize Tables
    db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            full_name TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('admin', 'user', 'author')),
            igu_cert_no TEXT,
            is_active INTEGER DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            expires_at DATETIME NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS pending_library_risks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            company_id INTEGER,
            company_name TEXT,
            submitted_by_user_id INTEGER,
            submitted_by_name TEXT,
            activity TEXT NOT NULL,
            sub_activity TEXT,
            danger TEXT NOT NULL,
            risk_effect TEXT,
            consequence TEXT,
            affected TEXT,
            existing_measure TEXT,
            initial_prob INTEGER DEFAULT 3,
            initial_sev INTEGER DEFAULT 4,
            initial_score INTEGER DEFAULT 12,
            initial_priority INTEGER DEFAULT 3,
            initial_level TEXT DEFAULT 'Orta',
            recommended_measures TEXT NOT NULL,
            target_prob INTEGER DEFAULT 1,
            target_sev INTEGER DEFAULT 4,
            target_score INTEGER DEFAULT 4,
            target_priority INTEGER DEFAULT 4,
            target_level TEXT DEFAULT 'Düşük',
            responsible TEXT,
            deadline TEXT,
            status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
            review_note TEXT,
            reviewed_by TEXT,
            reviewed_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    `);

    // 2. Seed Default Users if empty
    const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
    if (userCount === 0) {
        const insUser = db.prepare('INSERT INTO users (username, password_hash, full_name, role, is_active) VALUES (?, ?, ?, ?, 1)');
        insUser.run('admin', hashPassword('admin123'), 'Sistem Yöneticisi', 'admin');
        insUser.run('yazar', hashPassword('yazar123'), 'Kütüphane Yazarı', 'author');
        insUser.run('uzman1', hashPassword('uzman123'), 'İSG Uzmanı 1', 'user');
        console.log('Varsayılan kullanıcı hesapları oluşturuldu: admin, yazar, uzman1');
    }

    // 3. Helper to resolve user from request
    function resolveSessionUser(req) {
        let token = null;
        const authHeader = req.headers.authorization || '';
        if (authHeader.startsWith('Bearer ')) {
            token = authHeader.slice(7).trim();
        }
        if (!token && req.headers.cookie) {
            const cookies = parseCookies(req.headers.cookie);
            if (cookies.isg_session) token = cookies.isg_session;
        }
        if (!token && req.query && req.query.token) {
            token = String(req.query.token).trim();
        }
        if (!token) return null;

        const row = db.prepare(`
            SELECT s.token, s.expires_at, u.id, u.username, u.full_name, u.role, u.igu_cert_no, u.is_active
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ? AND u.is_active = 1 AND datetime(s.expires_at) > datetime('now')
        `).get(token);

        if (!row) return null;
        return {
            id: row.id,
            username: row.username,
            full_name: row.full_name,
            role: row.role,
            igu_cert_no: row.igu_cert_no || null,
            token: row.token
        };
    }

    // 4. Global Auth Middleware for /api/*
    app.use('/api', (req, res, next) => {
        const publicPaths = ['/auth/login', '/auth/logout', '/auth/me'];
        if (publicPaths.includes(req.path)) {
            req.user = resolveSessionUser(req);
            return next();
        }
        // Allow internal headless Edge PDF renderer on localhost to render HTML report views
        const remoteIp = req.ip || req.connection?.remoteAddress || '';
        const isLocalhost = remoteIp === '127.0.0.1' || remoteIp === '::1' || remoteIp === '::ffff:127.0.0.1';
        const ua = String(req.headers['user-agent'] || '');
        if (isLocalhost && req.method === 'GET' && (/^\/companies\/\d+\/reports\//.test(req.path) || /^\/annual-evals\/\d+\/reports\//.test(req.path)) && ua.includes('Headless')) {
            return next();
        }
        const user = resolveSessionUser(req);
        if (!user) {
            return res.status(401).json({ error: 'Oturum açmanız gerekiyor.', code: 'UNAUTHORIZED' });
        }
        // Strict Backend Role Isolation: admin and author cannot access specialist company/risk analysis routes
        const isSpecialistPath = req.path.startsWith('/companies') || req.path.startsWith('/company-risks') || req.path.startsWith('/employees') || req.path.startsWith('/adep-modules');
        if (isSpecialistPath && user.role !== 'user') {
            return res.status(403).json({ error: 'Bu alan sadece İSG Uzmanı (normal kullanıcı) yetkisine açıktır.' });
        }
        req.user = user;
        next();
    });

    // 4b. Vacation Mode Write-Interception Middleware (queues covering specialist's edits for real owner approval)
    app.use('/api', createVacationInterceptMiddleware(db));

    function requireRole(...roles) {
        return (req, res, next) => {
            if (!req.user) {
                return res.status(401).json({ error: 'Oturum açmanız gerekiyor.' });
            }
            if (!roles.includes(req.user.role)) {
                return res.status(403).json({ error: 'Bu işlem için yetkiniz bulunmamaktadır.' });
            }
            next();
        };
    }

    // ==========================================
    // AUTH ENDPOINTS
    // ==========================================
    app.post('/api/auth/login', (req, res) => {
        try {
            const username = (req.body.username || '').trim().toLowerCase();
            const password = req.body.password || '';
            if (!username || !password) {
                return res.status(400).json({ error: 'Kullanıcı adı ve şifre zorunludur.' });
            }
            const user = db.prepare('SELECT * FROM users WHERE LOWER(username) = ?').get(username);
            if (!user || !verifyPassword(password, user.password_hash)) {
                return res.status(401).json({ error: 'Kullanıcı adı veya şifre hatalı.' });
            }
            if (!user.is_active) {
                return res.status(403).json({ error: 'Bu hesap yönetici tarafından pasife alınmıştır.' });
            }

            const token = crypto.randomBytes(32).toString('hex');
            db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+7 days'))").run(token, user.id);

            const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
            res.setHeader('Set-Cookie', `isg_session=${encodeURIComponent(token)}; Path=/; Max-Age=${7 * 86400}; SameSite=Lax; HttpOnly${isHttps ? '; Secure' : ''}`);
            res.json({
                success: true,
                token,
                user: {
                    id: user.id,
                    username: user.username,
                    full_name: user.full_name,
                    role: user.role
                }
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.post('/api/auth/logout', (req, res) => {
        try {
            if (req.user && req.user.token) {
                db.prepare('DELETE FROM sessions WHERE token = ?').run(req.user.token);
            }
            const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
            res.setHeader('Set-Cookie', `isg_session=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly${isHttps ? '; Secure' : ''}`);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.get('/api/auth/me', (req, res) => {
        if (!req.user) {
            return res.json({ authenticated: false, user: null });
        }
        expireVacationsIfNeeded(db);
        const uRow = db.prepare('SELECT is_on_vacation, vacation_start, vacation_end FROM users WHERE id = ?').get(req.user.id) || {};
        let pendingCount = 0;
        let vacationPendingCount = 0;
        if (req.user.role === 'author') {
            pendingCount = db.prepare("SELECT COUNT(*) as c FROM pending_library_risks WHERE status = 'pending'").get().c;
        } else if (req.user.role === 'user' && uRow.is_on_vacation) {
            vacationPendingCount = db.prepare("SELECT COUNT(*) as c FROM vacation_change_requests WHERE owner_user_id = ? AND status = 'pending'").get(req.user.id).c;
        }
        res.json({
            authenticated: true,
            user: {
                id: req.user.id,
                username: req.user.username,
                full_name: req.user.full_name,
                role: req.user.role,
                is_on_vacation: !!uRow.is_on_vacation,
                vacation_start: uRow.vacation_start || '',
                vacation_end: uRow.vacation_end || ''
            },
            pendingCount,
            vacationPendingCount
        });
    });

    // ==========================================
    // ADMIN PANEL ENDPOINTS (ONLY 'admin')
    // ==========================================
    app.get('/api/admin/users', requireRole('admin'), (req, res) => {
        try {
            const rows = db.prepare('SELECT id, username, full_name, role, is_active, created_at FROM users ORDER BY id ASC').all();
            res.json(rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.post('/api/admin/users', requireRole('admin'), (req, res) => {
        try {
            const username = (req.body.username || '').trim().toLowerCase();
            const password = (req.body.password || '').trim();
            const fullName = (req.body.full_name || '').trim();
            const role = (req.body.role || 'user').trim();

            if (!username || username.length < 3) {
                return res.status(400).json({ error: 'Kullanıcı adı en az 3 karakter olmalıdır.' });
            }
            if (!password || password.length < 4) {
                return res.status(400).json({ error: 'Şifre en az 4 karakter olmalıdır.' });
            }
            if (!fullName) {
                return res.status(400).json({ error: 'Ad Soyad zorunludur.' });
            }
            if (!['admin', 'user', 'author'].includes(role)) {
                return res.status(400).json({ error: 'Geçersiz rol.' });
            }

            const exists = db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(username);
            if (exists) {
                return res.status(409).json({ error: 'Bu kullanıcı adı zaten kayıtlı.' });
            }

            const info = db.prepare('INSERT INTO users (username, password_hash, full_name, role, is_active) VALUES (?, ?, ?, ?, 1)')
                .run(username, hashPassword(password), fullName, role);

            res.status(201).json({
                success: true,
                id: info.lastInsertRowid,
                message: 'Kullanıcı hesabı başarıyla oluşturuldu.'
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.put('/api/admin/users/:id', requireRole('admin'), (req, res) => {
        try {
            const targetId = parseInt(req.params.id);
            const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
            if (!existing) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });

            const fullName = (req.body.full_name !== undefined ? req.body.full_name : existing.full_name).trim();
            const role = req.body.role !== undefined ? req.body.role : existing.role;
            const isActive = req.body.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;
            const newPassword = (req.body.password || '').trim();

            if (!['admin', 'user', 'author'].includes(role)) {
                return res.status(400).json({ error: 'Geçersiz rol.' });
            }
            if (targetId === req.user.id && (!isActive || role !== 'admin')) {
                return res.status(400).json({ error: 'Kendi admin yetkinizi veya hesabınızı pasife alamazsınız.' });
            }

            if (newPassword) {
                if (newPassword.length < 4) return res.status(400).json({ error: 'Yeni şifre en az 4 karakter olmalıdır.' });
                db.prepare('UPDATE users SET full_name=?, role=?, is_active=?, password_hash=? WHERE id=?')
                    .run(fullName, role, isActive, hashPassword(newPassword), targetId);
            } else {
                db.prepare('UPDATE users SET full_name=?, role=?, is_active=? WHERE id=?')
                    .run(fullName, role, isActive, targetId);
            }

            if (!isActive) {
                db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
            }

            res.json({ success: true, message: 'Kullanıcı güncellendi.' });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.delete('/api/admin/users/:id', requireRole('admin'), (req, res) => {
        try {
            const targetId = parseInt(req.params.id);
            if (targetId === req.user.id) {
                return res.status(400).json({ error: 'Kendi hesabınızı silemezsiniz.' });
            }
            db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
            db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
            res.json({ success: true, message: 'Kullanıcı silindi.' });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // ==========================================
    // AUTHOR (YAZAR) PANEL ENDPOINTS (ONLY 'author')
    // ==========================================
    function libraryDuplicateExists(activity, subActivity, danger) {
        const row = db.prepare(`
            SELECT id FROM risk_library
            WHERE tr_norm(activity) = ? AND tr_norm(COALESCE(sub_activity, activity)) = ? AND tr_norm(danger) = ?
            LIMIT 1
        `).get(normalizeTr(activity), normalizeTr(subActivity || activity), normalizeTr(danger));
        return !!row;
    }

    const insertLibraryStmt = db.prepare(`
        INSERT INTO risk_library (
            activity, sub_activity, danger, risk_effect, consequence, affected,
            existing_measure, initial_prob, initial_sev, initial_score, initial_priority, initial_level,
            recommended_measures, target_prob, target_sev, target_score, target_priority, target_level,
            responsible, deadline
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const getLibraryByIdStmt = db.prepare('SELECT * FROM risk_library WHERE id = ? LIMIT 1');

    const findLibraryByKeyStmt = db.prepare(`
        SELECT * FROM risk_library
        WHERE tr_norm(activity) = ? AND tr_norm(COALESCE(NULLIF(sub_activity, ''), activity)) = ? AND tr_norm(danger) = ?
        LIMIT 1
    `);

    const updateLibraryStmt = db.prepare(`
        UPDATE risk_library SET
            activity = ?, sub_activity = ?, danger = ?, risk_effect = ?, consequence = ?, affected = ?,
            existing_measure = ?, initial_prob = ?, initial_sev = ?, initial_score = ?, initial_priority = ?, initial_level = ?,
            recommended_measures = ?, target_prob = ?, target_sev = ?, target_score = ?, target_priority = ?, target_level = ?,
            responsible = ?, deadline = ?
        WHERE id = ?
    `);

    const deleteLibraryByIdStmt = db.prepare('DELETE FROM risk_library WHERE id = ?');
    const clearCompanyRiskLibraryRefStmt = db.prepare('UPDATE company_risks SET library_risk_id = NULL WHERE library_risk_id = ?');
    const deletePackageItemLibraryRefStmt = db.prepare('DELETE FROM sector_package_items WHERE library_risk_id = ?');

    function normCmp(val) {
        return String(val == null ? '' : val).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    }

    function normNumCmp(val) {
        if (val == null || val === '') return null;
        const n = Number(val);
        return Number.isFinite(n) ? n : null;
    }

    function isLibraryRowChanged(existing, it) {
        const exSub = normCmp(existing.sub_activity) || normCmp(existing.activity);
        const inSub = normCmp(it.sub_activity) || normCmp(it.activity);
        if (normCmp(existing.activity) !== normCmp(it.activity)) return true;
        if (exSub !== inSub) return true;
        if (normCmp(existing.danger) !== normCmp(it.danger)) return true;
        if (normCmp(existing.risk_effect) !== normCmp(it.risk_effect)) return true;
        if (normCmp(existing.consequence) !== normCmp(it.consequence)) return true;
        if (normCmp(existing.affected) !== normCmp(it.affected)) return true;
        if (normCmp(existing.existing_measure) !== normCmp(it.existing_measure)) return true;
        if (normNumCmp(existing.initial_prob) !== normNumCmp(it.initial_prob)) return true;
        if (normNumCmp(existing.initial_sev) !== normNumCmp(it.initial_sev)) return true;
        if (normCmp(existing.recommended_measures) !== normCmp(it.recommended_measures)) return true;
        if (normNumCmp(existing.target_prob) !== normNumCmp(it.target_prob)) return true;
        if (normNumCmp(existing.target_sev) !== normNumCmp(it.target_sev)) return true;
        if (normCmp(existing.responsible) !== normCmp(it.responsible)) return true;
        if (normCmp(existing.deadline) !== normCmp(it.deadline)) return true;
        return false;
    }

    function createPreBulkUpdateBackup(prefix = 'isg_pre_bulk_update') {
        const dbFilePath = (db && db.name) ? db.name : path.join(__dirname, 'isg_database.db');
        if (!dbFilePath || dbFilePath === ':memory:' || !fs.existsSync(dbFilePath)) return null;
        const backupsDir = path.join(path.dirname(dbFilePath), 'backups');
        fs.mkdirSync(backupsDir, { recursive: true });
        try { db.pragma('wal_checkpoint(PASSIVE)'); } catch (_) {}
        const d = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
        const backupFile = `${prefix}_${stamp}.db`;
        fs.copyFileSync(dbFilePath, path.join(backupsDir, backupFile));
        return backupFile;
    }

    app.get('/api/author/stats', requireRole('author'), (req, res) => {
        try {
            const pending = db.prepare("SELECT COUNT(*) as c FROM pending_library_risks WHERE status = 'pending'").get().c;
            const approved = db.prepare("SELECT COUNT(*) as c FROM pending_library_risks WHERE status = 'approved'").get().c;
            const rejected = db.prepare("SELECT COUNT(*) as c FROM pending_library_risks WHERE status = 'rejected'").get().c;
            const totalLibrary = db.prepare('SELECT COUNT(*) as c FROM risk_library').get().c;
            res.json({ pending, approved, rejected, totalLibrary });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.get('/api/author/pending-risks', requireRole('author'), (req, res) => {
        try {
            const status = (req.query.status || 'pending').trim();
            let rows;
            if (status === 'all') {
                rows = db.prepare('SELECT * FROM pending_library_risks ORDER BY CASE status WHEN \'pending\' THEN 0 ELSE 1 END, id DESC').all();
            } else {
                rows = db.prepare('SELECT * FROM pending_library_risks WHERE status = ? ORDER BY id DESC').all(status);
            }
            res.json(rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.put('/api/author/pending-risks/:id', requireRole('author'), (req, res) => {
        try {
            const id = parseInt(req.params.id);
            const existing = db.prepare('SELECT * FROM pending_library_risks WHERE id = ?').get(id);
            if (!existing) return res.status(404).json({ error: 'Kayıt bulunamadı.' });

            const b = req.body || {};
            const activity = (b.activity !== undefined ? b.activity : existing.activity).trim();
            const subActivity = (b.sub_activity !== undefined ? b.sub_activity : existing.sub_activity || activity).trim();
            const danger = (b.danger !== undefined ? b.danger : existing.danger).trim();
            const measures = (b.recommended_measures !== undefined ? b.recommended_measures : existing.recommended_measures).trim();

            if (!activity || !danger || !measures) {
                return res.status(400).json({ error: 'Faaliyet, Tehlike ve Önerilen Önlemler boş bırakılamaz.' });
            }

            const calc = calcLMatrix(
                b.initial_prob ?? existing.initial_prob,
                b.initial_sev ?? existing.initial_sev,
                b.target_prob ?? existing.target_prob,
                b.target_sev ?? existing.target_sev,
                b.deadline ?? existing.deadline
            );

            db.prepare(`
                UPDATE pending_library_risks SET
                    activity=?, sub_activity=?, danger=?, risk_effect=?, consequence=?, affected=?,
                    existing_measure=?, initial_prob=?, initial_sev=?, initial_score=?, initial_priority=?, initial_level=?,
                    recommended_measures=?, target_prob=?, target_sev=?, target_score=?, target_priority=?, target_level=?,
                    responsible=?, deadline=?, review_note=?
                WHERE id=?
            `).run(
                activity, subActivity, danger,
                b.risk_effect ?? existing.risk_effect ?? '-',
                b.consequence ?? existing.consequence ?? '-',
                b.affected ?? existing.affected ?? 'Çalışanlar',
                b.existing_measure ?? existing.existing_measure ?? 'Yok',
                calc.prob, calc.sev, calc.score, calc.priority, calc.level,
                measures,
                calc.tProb, calc.tSev, calc.tScore, calc.tPriority, calc.tLevel,
                b.responsible ?? existing.responsible ?? 'İşveren Vekili, İş Güvenliği Uzmanı',
                calc.deadline,
                b.review_note ?? existing.review_note ?? '',
                id
            );

            res.json({ success: true, message: 'Taslak güncellendi.' });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.post('/api/author/pending-risks/:id/approve', requireRole('author'), (req, res) => {
        try {
            const id = parseInt(req.params.id);
            const existing = db.prepare('SELECT * FROM pending_library_risks WHERE id = ?').get(id);
            if (!existing) return res.status(404).json({ error: 'Kayıt bulunamadı.' });
            if (existing.status === 'approved') {
                return res.status(400).json({ error: 'Bu madde zaten onaylanıp kütüphaneye eklenmiş.' });
            }

            const b = req.body || {};
            const activity = (b.activity !== undefined ? b.activity : existing.activity).trim();
            const subActivity = (b.sub_activity !== undefined ? b.sub_activity : existing.sub_activity || activity).trim();
            const danger = (b.danger !== undefined ? b.danger : existing.danger).trim();
            const measures = (b.recommended_measures !== undefined ? b.recommended_measures : existing.recommended_measures).trim();

            if (!activity || !danger || !measures) {
                return res.status(400).json({ error: 'Faaliyet, Tehlike ve Önerilen Önlemler zorunludur.' });
            }

            const calc = calcLMatrix(
                b.initial_prob ?? existing.initial_prob,
                b.initial_sev ?? existing.initial_sev,
                b.target_prob ?? existing.target_prob,
                b.target_sev ?? existing.target_sev,
                b.deadline ?? existing.deadline
            );

            const isDup = libraryDuplicateExists(activity, subActivity, danger);
            let newLibId = null;

            const tx = db.transaction(() => {
                if (!isDup) {
                    const info = insertLibraryStmt.run(
                        activity, subActivity, danger,
                        b.risk_effect ?? existing.risk_effect ?? '-',
                        b.consequence ?? existing.consequence ?? '-',
                        b.affected ?? existing.affected ?? 'Çalışanlar',
                        b.existing_measure ?? existing.existing_measure ?? 'Yok',
                        calc.prob, calc.sev, calc.score, calc.priority, calc.level,
                        measures,
                        calc.tProb, calc.tSev, calc.tScore, calc.tPriority, calc.tLevel,
                        b.responsible ?? existing.responsible ?? 'İşveren Vekili, İş Güvenliği Uzmanı',
                        calc.deadline
                    );
                    newLibId = info.lastInsertRowid;
                }

                db.prepare(`
                    UPDATE pending_library_risks SET
                        activity=?, sub_activity=?, danger=?, risk_effect=?, consequence=?, affected=?,
                        existing_measure=?, initial_prob=?, initial_sev=?, initial_score=?, initial_priority=?, initial_level=?,
                        recommended_measures=?, target_prob=?, target_sev=?, target_score=?, target_priority=?, target_level=?,
                        responsible=?, deadline=?, status='approved', review_note=?, reviewed_by=?, reviewed_at=CURRENT_TIMESTAMP
                    WHERE id=?
                `).run(
                    activity, subActivity, danger,
                    b.risk_effect ?? existing.risk_effect ?? '-',
                    b.consequence ?? existing.consequence ?? '-',
                    b.affected ?? existing.affected ?? 'Çalışanlar',
                    b.existing_measure ?? existing.existing_measure ?? 'Yok',
                    calc.prob, calc.sev, calc.score, calc.priority, calc.level,
                    measures,
                    calc.tProb, calc.tSev, calc.tScore, calc.tPriority, calc.tLevel,
                    b.responsible ?? existing.responsible ?? 'İşveren Vekili, İş Güvenliği Uzmanı',
                    calc.deadline,
                    b.review_note || (isDup ? 'Kütüphanede zaten mevcut olduğu için mükerrer eklenmedi.' : 'Onaylandı ve kütüphaneye eklendi.'),
                    req.user.full_name,
                    id
                );
            });
            tx();

            res.json({
                success: true,
                library_id: newLibId,
                duplicate: isDup,
                message: isDup
                    ? 'Onaylandı (ancak aynı madde kütüphanede zaten mevcut olduğu için tekrar eklenmedi).'
                    : 'Madde onaylandı ve Risk Analizi Kütüphanesine eklendi!'
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.post('/api/author/pending-risks/:id/reject', requireRole('author'), (req, res) => {
        try {
            const id = parseInt(req.params.id);
            const note = (req.body && req.body.review_note) || 'Yazar tarafından reddedildi.';
            db.prepare("UPDATE pending_library_risks SET status='rejected', review_note=?, reviewed_by=?, reviewed_at=CURRENT_TIMESTAMP WHERE id=?")
                .run(note, req.user.full_name, id);
            res.json({ success: true, message: 'Öneri reddedildi.' });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Direct Single Add to Risk Library (ONLY Author)
    app.post('/api/author/library', requireRole('author'), (req, res) => {
        try {
            const b = req.body || {};
            const activity = (b.activity || '').trim();
            const subActivity = (b.sub_activity || activity).trim();
            const danger = (b.danger || '').trim();
            const measures = (b.recommended_measures || '').trim();

            if (!activity || !danger || !measures) {
                return res.status(400).json({ error: 'Faaliyet, Tehlike ve Önerilen Önlemler zorunludur.' });
            }

            if (libraryDuplicateExists(activity, subActivity, danger)) {
                return res.status(409).json({ error: 'Bu Faaliyet + Alt Faaliyet + Tehlike kaydı kütüphanede zaten mevcut!' });
            }

            const calc = calcLMatrix(b.initial_prob, b.initial_sev, b.target_prob, b.target_sev, b.deadline);
            const info = insertLibraryStmt.run(
                activity, subActivity, danger,
                (b.risk_effect || '-').trim(),
                (b.consequence || b.risk_effect || '-').trim(),
                (b.affected || 'Çalışanlar').trim(),
                (b.existing_measure || 'Yok').trim(),
                calc.prob, calc.sev, calc.score, calc.priority, calc.level,
                measures,
                calc.tProb, calc.tSev, calc.tScore, calc.tPriority, calc.tLevel,
                (b.responsible || 'İşveren Vekili, İş Güvenliği Uzmanı').trim(),
                calc.deadline
            );

            res.status(201).json({
                success: true,
                id: info.lastInsertRowid,
                message: 'Yeni risk maddesi kütüphaneye başarıyla eklendi!'
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Download Excel Template for Bulk Import (ONLY Author)
    app.get('/api/author/template', requireRole('author'), (req, res) => {
        const tmpFile = path.join(os.tmpdir(), `risk_kutuphane_sablon_${Date.now()}.xlsx`);
        try {
            const helperPath = path.join(__dirname, 'library_excel_helper.py');
            execFileSync(PYTHON_BIN, [helperPath, '--template', tmpFile], { encoding: 'utf8', timeout: 15000, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
            res.download(tmpFile, 'Ornek_Risk_Kutuphanesi_Sablonu.xlsx', () => {
                try { fs.unlinkSync(tmpFile); } catch (_) {}
            });
        } catch (err) {
            try { fs.unlinkSync(tmpFile); } catch (_) {}
            const msg = err && err.code === 'ENOENT'
                ? 'Python 3 bulunamadı. Sunucuda Python 3 kurup "Add Python to PATH" seçeneğini işaretleyin (veya .env dosyasına PYTHON_BIN=C:\\...\\python.exe ekleyin).'
                : err.message;
            res.status(500).json({ error: 'Şablon oluşturulamadı: ' + msg });
        }
    });

    // Export ALL Active Risk Library Items to Excel (.xlsx) (Author & Admin, READ-ONLY)
    app.get('/api/author/export-library', requireRole('author', 'admin'), (req, res) => {
        const tmpFile = path.join(os.tmpdir(), `aktif_risk_kutuphanesi_${Date.now()}.xlsx`);
        const helperPath = path.join(__dirname, 'library_excel_helper.py');
        const dbFilePath = (db && db.name) ? db.name : path.join(__dirname, 'isg_database.db');
        const todayStr = new Date().toISOString().slice(0, 10);

        execFile(
            PYTHON_BIN,
            [helperPath, '--export', tmpFile, dbFilePath],
            { timeout: 60000, maxBuffer: 20 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } },
            (err) => {
                if (err || !fs.existsSync(tmpFile)) {
                    try { fs.unlinkSync(tmpFile); } catch (_) {}
                    const msg = err && err.code === 'ENOENT'
                        ? 'Python 3 bulunamadı. Sunucuda Python 3 kurup "Add Python to PATH" seçeneğini işaretleyin (veya .env dosyasına PYTHON_BIN=C:\\...\\python.exe ekleyin).'
                        : (err ? err.message : 'Excel dosyası üretilemedi.');
                    return res.status(500).json({ error: 'Aktif maddeler dışa aktarılamadı: ' + msg });
                }
                res.download(tmpFile, `Aktif_Risk_Kutuphanesi_${todayStr}.xlsx`, () => {
                    try { fs.unlinkSync(tmpFile); } catch (_) {}
                });
            }
        );
    });

    // Bulk Import / Round-Trip Update / Full Replace Excel/CSV into Risk Library (ONLY Author)
    app.post('/api/author/bulk-import', requireRole('author'), (req, res) => {
        const { filename, base64Data } = req.body || {};
        const reqMode = req.body && req.body.mode;
        const mode = reqMode === 'replace_all'
            ? 'replace_all'
            : (reqMode === 'upsert' ? 'upsert' : 'insert_only');
        if (!filename || !base64Data) {
            return res.status(400).json({ error: 'Dosya verisi eksik.' });
        }
        const ext = path.extname(filename).toLowerCase();
        if (!['.xlsx', '.csv'].includes(ext)) {
            return res.status(400).json({ error: 'Sadece .xlsx (Excel) veya .csv dosyaları desteklenmektedir.' });
        }

        const tmpFile = path.join(os.tmpdir(), `bulk_lib_${Date.now()}${ext}`);
        try {
            const cleanB64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
            fs.writeFileSync(tmpFile, Buffer.from(cleanB64, 'base64'));

            const helperPath = path.join(__dirname, 'library_excel_helper.py');
            const isRawMode = mode === 'upsert' || mode === 'replace_all';
            const parseArgs = isRawMode
                ? [helperPath, '--parse', tmpFile, '--raw']
                : [helperPath, '--parse', tmpFile];
            const out = execFileSync(
                PYTHON_BIN,
                parseArgs,
                { encoding: 'utf8', timeout: 60000, maxBuffer: 50 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } }
            );
            const parsed = JSON.parse(out);
            if (!parsed.success) {
                throw new Error(parsed.error || 'Dosya okunamadı');
            }

            let inserted = 0;
            let updated = 0;
            let deleted = 0;
            let skippedUnchanged = 0;
            let skippedDuplicate = 0;
            let skippedInvalid = parsed.skipped_invalid || 0;
            let backupFile = null;
            const items = parsed.items || [];

            if (mode === 'replace_all' && items.length === 0) {
                return res.status(400).json({ error: 'Dosyada geçerli risk maddesi bulunamadı; mevcut kütüphane silinmedi.' });
            }

            if (isRawMode && items.length > 0) {
                backupFile = createPreBulkUpdateBackup(mode === 'replace_all' ? 'isg_pre_bulk_replace' : 'isg_pre_bulk_update');
            }

            // Build in-memory lookup Set once for O(N) duplicate checking in insert_only mode
            const existingKeySet = mode === 'insert_only'
                ? new Set(
                    db.prepare('SELECT activity, sub_activity, danger FROM risk_library').all()
                        .map((r) => `${normalizeTr(r.activity)}||${normalizeTr(r.sub_activity || r.activity)}||${normalizeTr(r.danger)}`)
                )
                : null;

            const tx = db.transaction(() => {
                const keptIds = mode === 'replace_all' ? new Set() : null;

                for (const it of items) {
                    if (mode === 'upsert' || mode === 'replace_all') {
                        let existing = null;
                        const recId = parseInt(it.id, 10);
                        if (Number.isInteger(recId) && recId > 0) {
                            existing = getLibraryByIdStmt.get(recId) || null;
                        }
                        if (!existing) {
                            existing = findLibraryByKeyStmt.get(
                                normalizeTr(it.activity),
                                normalizeTr(it.sub_activity || it.activity),
                                normalizeTr(it.danger)
                            ) || null;
                        }
                        if (existing) {
                            if (keptIds) {
                                if (keptIds.has(existing.id)) {
                                    skippedDuplicate++;
                                    continue;
                                }
                                keptIds.add(existing.id);
                            }
                            if (!isLibraryRowChanged(existing, it)) {
                                skippedUnchanged++;
                                continue;
                            }
                            const probIn = it.initial_prob != null ? it.initial_prob : (existing.initial_prob || 3);
                            const sevIn = it.initial_sev != null ? it.initial_sev : (existing.initial_sev || 4);
                            const tProbIn = it.target_prob != null ? it.target_prob : (existing.target_prob || Math.max(1, probIn - 2));
                            const tSevIn = it.target_sev != null ? it.target_sev : (existing.target_sev || sevIn);
                            const calc = calcLMatrix(probIn, sevIn, tProbIn, tSevIn, it.deadline);
                            updateLibraryStmt.run(
                                it.activity, it.sub_activity, it.danger,
                                it.risk_effect, it.consequence, it.affected,
                                it.existing_measure,
                                calc.prob, calc.sev, calc.score, calc.priority, calc.level,
                                it.recommended_measures,
                                calc.tProb, calc.tSev, calc.tScore, calc.tPriority, calc.tLevel,
                                it.responsible, it.deadline || calc.deadline,
                                existing.id
                            );
                            updated++;
                            continue;
                        }
                        if (!normCmp(it.activity) || !normCmp(it.danger) || !normCmp(it.recommended_measures)) {
                            skippedInvalid++;
                            continue;
                        }
                        const calc = calcLMatrix(it.initial_prob, it.initial_sev, it.target_prob, it.target_sev, it.deadline);
                        const info = insertLibraryStmt.run(
                            it.activity, it.sub_activity, it.danger,
                            it.risk_effect || '-', it.consequence || it.risk_effect || '-', it.affected || 'Çalışanlar',
                            it.existing_measure || 'Yok',
                            calc.prob, calc.sev, calc.score, calc.priority, calc.level,
                            it.recommended_measures,
                            calc.tProb, calc.tSev, calc.tScore, calc.tPriority, calc.tLevel,
                            it.responsible || 'İşveren Vekili, İş Güvenliği Uzmanı', calc.deadline
                        );
                        if (keptIds) keptIds.add(Number(info.lastInsertRowid));
                        inserted++;
                        continue;
                    }

                    const dupKey = `${normalizeTr(it.activity)}||${normalizeTr(it.sub_activity || it.activity)}||${normalizeTr(it.danger)}`;
                    if (existingKeySet.has(dupKey)) {
                        skippedDuplicate++;
                        continue;
                    }
                    const calc = calcLMatrix(it.initial_prob, it.initial_sev, it.target_prob, it.target_sev, it.deadline);
                    insertLibraryStmt.run(
                        it.activity, it.sub_activity, it.danger,
                        it.risk_effect, it.consequence, it.affected,
                        it.existing_measure,
                        calc.prob, calc.sev, calc.score, calc.priority, calc.level,
                        it.recommended_measures,
                        calc.tProb, calc.tSev, calc.tScore, calc.tPriority, calc.tLevel,
                        it.responsible, calc.deadline
                    );
                    existingKeySet.add(dupKey);
                    inserted++;
                }

                if (mode === 'replace_all') {
                    if (!keptIds || keptIds.size === 0) {
                        const emptyErr = new Error('Dosyada geçerli risk maddesi bulunamadı; mevcut kütüphane silinmedi.');
                        emptyErr.statusCode = 400;
                        throw emptyErr;
                    }
                    const allIds = db.prepare('SELECT id FROM risk_library').all().map((r) => r.id);
                    for (const id of allIds) {
                        if (!keptIds.has(id)) {
                            clearCompanyRiskLibraryRefStmt.run(id);
                            deletePackageItemLibraryRefStmt.run(id);
                            deleteLibraryByIdStmt.run(id);
                            deleted++;
                        }
                    }
                }
            });
            tx();

            const totalLibrary = db.prepare('SELECT COUNT(*) as c FROM risk_library').get().c;
            const message = mode === 'replace_all'
                ? `Kütüphane tamamen güncellendi: ${deleted} eski madde silindi, ${updated} madde güncellendi, ${inserted} yeni madde eklendi.${skippedUnchanged > 0 ? ` (${skippedUnchanged} değişiklik olmayan madde atlandı)` : ''}`
                : (mode === 'upsert'
                    ? `${updated} madde güncellendi, ${inserted} yeni madde eklendi.${skippedUnchanged > 0 ? ` (${skippedUnchanged} değişiklik olmayan madde atlandı)` : ''}`
                    : `${inserted} yeni madde kütüphaneye eklendi.${skippedDuplicate > 0 ? ` (${skippedDuplicate} mükerrer madde atlandı)` : ''}`);

            res.json({
                success: true,
                mode,
                inserted,
                updated,
                deleted,
                skipped_unchanged: skippedUnchanged,
                skipped_duplicate: skippedDuplicate,
                skipped_invalid: skippedInvalid,
                total_library: totalLibrary,
                backup_file: backupFile,
                message
            });
        } catch (err) {
            if (err && err.statusCode === 400) {
                return res.status(400).json({ error: err.message });
            }
            const msg = err && err.code === 'ENOENT'
                ? 'Python 3 bulunamadı. Sunucuda Python 3 kurup "Add Python to PATH" seçeneğini işaretleyin (veya .env dosyasına PYTHON_BIN=C:\\...\\python.exe ekleyin).'
                : err.message;
            res.status(500).json({ error: 'Toplu yükleme hatası: ' + msg });
        } finally {
            try { fs.unlinkSync(tmpFile); } catch (_) {}
        }
    });

    // Helper for server.js when a normal user adds a custom risk item
    function submitPendingLibraryRisk(companyId, payload, user) {
        if (!user || user.role !== 'user') return null;
        const comp = db.prepare('SELECT name FROM companies WHERE id = ?').get(companyId);
        const activity = (payload.activity || 'Genel').trim();
        const subActivity = (payload.sub_activity || activity).trim();
        const danger = (payload.danger || '').trim();
        const measures = (payload.recommended_measures || '').trim();
        if (!danger || !measures) return null;

        const calc = calcLMatrix(payload.prob, payload.sev, payload.target_prob, payload.target_sev, payload.deadline);
        const info = db.prepare(`
            INSERT INTO pending_library_risks (
                company_id, company_name, submitted_by_user_id, submitted_by_name,
                activity, sub_activity, danger, risk_effect, consequence, affected,
                existing_measure, initial_prob, initial_sev, initial_score, initial_priority, initial_level,
                recommended_measures, target_prob, target_sev, target_score, target_priority, target_level,
                responsible, deadline, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
        `).run(
            companyId,
            comp ? comp.name : '',
            user.id,
            user.full_name || user.username,
            activity, subActivity, danger,
            payload.risk_effect || '-',
            payload.consequence || payload.risk_effect || '-',
            payload.affected || 'Çalışanlar',
            payload.existing_measure || 'Yok',
            calc.prob, calc.sev, calc.score, calc.priority, calc.level,
            measures,
            calc.tProb, calc.tSev, calc.tScore, calc.tPriority, calc.tLevel,
            payload.responsible || 'İşveren Vekili, İş Güvenliği Uzmanı',
            calc.deadline
        );
        return info.lastInsertRowid;
    }

    // Register office internal features (Vacation Mode, Sector Packages, Daily Backup, Admin Transfer)
    registerOfficeFeatureRoutes(app, db, normalizeTr, requireRole, calcLMatrix);

    return { submitPendingLibraryRisk, requireRole };
}

module.exports = { registerAuthAndAuthorRoutes };
