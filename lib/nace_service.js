/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
const fs = require('fs');
const path = require('path');
const { normalizeTr } = require('./runtime');

const NACE_SEED_PATH = path.join(__dirname, '..', 'data', 'nace_codes.json');

function normalizeHazardClass(val) {
    const clean = String(val == null ? '' : val).replace(/\*/g, '').trim();
    if (!clean) return '';
    const norm = normalizeTr(clean);
    if (norm === 'az tehlikeli') return 'Az Tehlikeli';
    if (norm === 'tehlikeli') return 'Tehlikeli';
    if (norm === 'cok tehlikeli') return 'Çok Tehlikeli';
    return '';
}

function normalizeNaceDigits(val) {
    return String(val == null ? '' : val).replace(/[^0-9]/g, '');
}

function ensureNaceSeeded(dbInstance) {
    dbInstance.exec('CREATE INDEX IF NOT EXISTS idx_nace_code ON nace_codes(code)');

    const countRow = dbInstance.prepare('SELECT COUNT(*) as c FROM nace_codes').get();
    if (countRow && countRow.c === 0 && fs.existsSync(NACE_SEED_PATH)) {
        const raw = fs.readFileSync(NACE_SEED_PATH, 'utf8');
        const records = JSON.parse(raw);
        if (Array.isArray(records) && records.length > 0) {
            const ins = dbInstance.prepare(`
                INSERT INTO nace_codes (code, description, hazard_class, level, is_leaf)
                VALUES (?, ?, ?, ?, ?)
            `);
            const tx = dbInstance.transaction((rows) => {
                for (const r of rows) {
                    ins.run(
                        String(r.code || '').trim(),
                        String(r.description || '').trim(),
                        normalizeHazardClass(r.hazard_class),
                        r.level == null ? null : r.level,
                        r.is_leaf ? 1 : 0
                    );
                }
            });
            tx(records);
            console.log(`[NACE] Seeded ${records.length} canonical NACE records from data/nace_codes.json`);
        }
        return;
    }

    // Normalize any legacy/dirty hazard_class values in-place (targeted, no-op once clean)
    const dirtyRows = dbInstance.prepare(`
        SELECT DISTINCT hazard_class FROM nace_codes
        WHERE hazard_class IS NOT NULL
          AND hazard_class NOT IN ('', 'Az Tehlikeli', 'Tehlikeli', 'Çok Tehlikeli')
    `).all();

    if (dirtyRows.length > 0) {
        const upd = dbInstance.prepare('UPDATE nace_codes SET hazard_class = ? WHERE hazard_class = ?');
        const tx = dbInstance.transaction((rows) => {
            for (const r of rows) {
                upd.run(normalizeHazardClass(r.hazard_class), r.hazard_class);
            }
        });
        tx(dirtyRows);
        console.log(`[NACE] Normalized ${dirtyRows.length} legacy hazard_class variant(s).`);
    }
}

function searchNace(db, query, limit = 20) {
    const q = String(query || '').trim();
    if (!q) return [];
    const safeLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
    const qDigits = normalizeNaceDigits(q);
    const qNorm = normalizeTr(q);

    let rows;
    if (qDigits.length >= 1 && /^[\d.\s]+$/.test(q)) {
        rows = db.prepare(`
            SELECT id, code, description, hazard_class, is_leaf
            FROM nace_codes
            WHERE REPLACE(code, '.', '') LIKE ? OR code LIKE ?
            ORDER BY
                CASE
                    WHEN REPLACE(code, '.', '') = ? THEN 0
                    WHEN REPLACE(code, '.', '') LIKE ? THEN 1
                    ELSE 2
                END ASC,
                is_leaf DESC,
                code ASC
            LIMIT ?
        `).all(`%${qDigits}%`, `%${q}%`, qDigits, `${qDigits}%`, safeLimit);
    } else {
        rows = db.prepare(`
            SELECT id, code, description, hazard_class, is_leaf
            FROM nace_codes
            WHERE code LIKE ? OR tr_norm(description) LIKE ?
            ORDER BY
                CASE
                    WHEN code = ? THEN 0
                    WHEN tr_norm(description) LIKE ? THEN 1
                    ELSE 2
                END ASC,
                is_leaf DESC,
                code ASC
            LIMIT ?
        `).all(`%${q}%`, `%${qNorm}%`, q, `${qNorm}%`, safeLimit);
    }

    return rows.map((r) => ({
        id: r.id,
        code: r.code,
        description: r.description,
        hazard_class: normalizeHazardClass(r.hazard_class),
        is_leaf: r.is_leaf,
    }));
}

function lookupNaceByCode(db, code) {
    const clean = String(code || '').trim();
    if (!clean) return null;
    const digits = normalizeNaceDigits(clean);

    const row = db.prepare(`
        SELECT id, code, description, hazard_class, is_leaf
        FROM nace_codes
        WHERE code = ? OR (? != '' AND REPLACE(code, '.', '') = ?)
        ORDER BY
            CASE WHEN code = ? THEN 0 ELSE 1 END ASC,
            is_leaf DESC
        LIMIT 1
    `).get(clean, digits, digits, clean);

    if (!row) return null;
    return {
        id: row.id,
        code: row.code,
        description: row.description,
        hazard_class: normalizeHazardClass(row.hazard_class),
        is_leaf: row.is_leaf,
    };
}

module.exports = {
    NACE_SEED_PATH,
    normalizeHazardClass,
    normalizeNaceDigits,
    ensureNaceSeeded,
    searchNace,
    lookupNaceByCode,
};
