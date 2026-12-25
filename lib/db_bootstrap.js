/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { normalizeTr } = require('./runtime');
const { ensureNaceSeeded } = require('./nace_service');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'isg_database.db');
const BACKUPS_DIR = path.join(path.dirname(DB_PATH), 'backups');

const EXTRA_COMPANY_COLS = [
    'emergency_team_leader TEXT',
    'emergency_team_leader_phone TEXT',
    'surroundings_notes TEXT',
    'ct_announcement_date TEXT',
    'ct_validity_date TEXT',
    'rep5_name TEXT',
    'rep5_phone TEXT',
    'rep6_name TEXT',
    'rep6_phone TEXT',
    'emergency_ilkyardim_member4 TEXT',
    'emergency_ilkyardim_member5 TEXT',
    'emergency_ilkyardim_member6 TEXT',
    'emergency_sondurme_member4 TEXT',
    'emergency_sondurme_member5 TEXT',
    'emergency_sondurme_member6 TEXT',
    'emergency_kurtarma_member4 TEXT',
    'emergency_kurtarma_member5 TEXT',
    'emergency_kurtarma_member6 TEXT',
    'emergency_koruma_member4 TEXT',
    'emergency_koruma_member5 TEXT',
    'emergency_koruma_member6 TEXT',
    'ycp_custom_data TEXT',
    'yep_custom_data TEXT',
    'ydr_custom_data TEXT',
    'employee_count_child INTEGER DEFAULT 0',
    'created_by_user_id INTEGER',
];

const SCHEMA_DDLS = [
    `CREATE TABLE IF NOT EXISTS adep_modules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL,
        title TEXT NOT NULL,
        is_procedure BOOLEAN DEFAULT 0,
        order_num INTEGER DEFAULT 0,
        content_html TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS annual_company_directory (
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
    )`,
    `CREATE TABLE IF NOT EXISTS annual_evaluations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_by_user_id INTEGER,
        company_name TEXT NOT NULL,
        sgk_sicil_no TEXT,
        nace_code TEXT,
        address TEXT,
        phone TEXT,
        email TEXT,
        hazard_class TEXT DEFAULT 'Çok Tehlikeli',
        emp_male INTEGER DEFAULT 0,
        emp_female INTEGER DEFAULT 0,
        emp_young INTEGER DEFAULT 0,
        emp_child INTEGER DEFAULT 0,
        emp_total INTEGER DEFAULT 0,
        work_year INTEGER DEFAULT 2026,
        eval_year INTEGER DEFAULT 2025,
        eval_prep_date TEXT,
        ycp_prep_date TEXT,
        igu_name TEXT,
        igu_cert_no TEXT,
        ih_name TEXT,
        ih_cert_no TEXT,
        employer_rep TEXT,
        checks_json TEXT,
        ydr_rows_json TEXT,
        ycp_rows_json TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        completed INTEGER DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS companies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        sgk_sicil_no TEXT,
        tax_office TEXT,
        tax_no TEXT,
        nace_code TEXT,
        hazard_class TEXT,
        workplace_type TEXT DEFAULT 'İşyeri',
        address_merkez TEXT,
        address_santiye TEXT,
        phone TEXT,
        email TEXT,
        employer_name TEXT,
        isg_katip_approval_date TEXT,
        contract_date TEXT,
        revision_no TEXT DEFAULT '00',
        revision_date TEXT,
        rd_validity_date TEXT,
        active_year INTEGER DEFAULT 2026,
        specialist_name TEXT,
        specialist_cert_no TEXT,
        specialist_phone TEXT,
        doctor_name TEXT,
        doctor_cert_no TEXT,
        doctor_phone TEXT,
        dsp_name TEXT,
        dsp_cert_no TEXT,
        dsp_phone TEXT,
        employee_count_male INTEGER DEFAULT 0,
        employee_count_female INTEGER DEFAULT 0,
        employee_count_young INTEGER DEFAULT 0,
        employee_count_total INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        employee_rep TEXT,
        support_staff TEXT,
        osgb_name TEXT DEFAULT 'CANKAYA OSGB',
        emergency_sondurme_leader TEXT,
        emergency_kurtarma_leader TEXT,
        emergency_ilkyardim_leader TEXT,
        emergency_koruma_leader TEXT,
        revision_01_date TEXT,
        revision_02_date TEXT,
        rd_realization_date TEXT,
        ct_assignment_date TEXT,
        rd_team_assignment_date TEXT,
        emergency_teams_assignment_date TEXT,
        rd_training_date TEXT,
        adep_training_date TEXT,
        osgb_cert_no TEXT,
        osgb_tax_office TEXT,
        osgb_phone TEXT,
        osgb_email TEXT,
        osgb_address TEXT,
        sgk_coordinator TEXT,
        employee_count_disabled INTEGER DEFAULT 0,
        rep1_name TEXT,
        rep1_phone TEXT,
        rep2_name TEXT,
        rep2_phone TEXT,
        rep3_name TEXT,
        rep3_phone TEXT,
        rep4_name TEXT,
        rep4_phone TEXT,
        emergency_ilkyardim_phone TEXT,
        emergency_ilkyardim_member1 TEXT,
        emergency_ilkyardim_member2 TEXT,
        emergency_ilkyardim_member3 TEXT,
        emergency_sondurme_phone TEXT,
        emergency_sondurme_member1 TEXT,
        emergency_sondurme_member2 TEXT,
        emergency_sondurme_member3 TEXT,
        emergency_kurtarma_phone TEXT,
        emergency_kurtarma_member1 TEXT,
        emergency_kurtarma_member2 TEXT,
        emergency_kurtarma_member3 TEXT,
        emergency_koruma_phone TEXT,
        emergency_koruma_member1 TEXT,
        emergency_koruma_member2 TEXT,
        emergency_koruma_member3 TEXT,
        emergency_haberlesme_leader TEXT,
        emergency_haberlesme_phone TEXT,
        emergency_kimyasal_leader TEXT,
        emergency_kimyasal_phone TEXT,
        knowledgeable_worker TEXT,
        risk_reasons TEXT DEFAULT '8',
        emergency_team_leader TEXT,
        emergency_team_leader_phone TEXT,
        surroundings_notes TEXT,
        ct_announcement_date TEXT,
        ct_validity_date TEXT,
        rep5_name TEXT,
        rep5_phone TEXT,
        rep6_name TEXT,
        rep6_phone TEXT,
        emergency_ilkyardim_member4 TEXT,
        emergency_ilkyardim_member5 TEXT,
        emergency_ilkyardim_member6 TEXT,
        emergency_sondurme_member4 TEXT,
        emergency_sondurme_member5 TEXT,
        emergency_sondurme_member6 TEXT,
        emergency_kurtarma_member4 TEXT,
        emergency_kurtarma_member5 TEXT,
        emergency_kurtarma_member6 TEXT,
        emergency_koruma_member4 TEXT,
        emergency_koruma_member5 TEXT,
        emergency_koruma_member6 TEXT,
        ycp_custom_data TEXT,
        yep_custom_data TEXT,
        created_by_user_id INTEGER,
        ydr_custom_data TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS company_adep_selections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
        module_code TEXT NOT NULL,
        is_selected BOOLEAN DEFAULT 1
    )`,
    `CREATE TABLE IF NOT EXISTS company_risks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
        library_risk_id INTEGER REFERENCES risk_library(id),
        activity TEXT,
        sub_activity TEXT,
        danger TEXT,
        risk_effect TEXT,
        consequence TEXT,
        affected TEXT,
        existing_measure TEXT,
        prob INTEGER DEFAULT 1,
        sev INTEGER DEFAULT 1,
        score INTEGER DEFAULT 1,
        priority INTEGER DEFAULT 5,
        level TEXT,
        recommended_measures TEXT,
        target_prob INTEGER DEFAULT 1,
        target_sev INTEGER DEFAULT 1,
        target_score INTEGER DEFAULT 1,
        target_priority INTEGER DEFAULT 5,
        target_level TEXT,
        responsible TEXT,
        deadline TEXT,
        actual_completion_date TEXT,
        status TEXT DEFAULT 'Açık',
        final_prob INTEGER DEFAULT 0,
        final_sev INTEGER DEFAULT 0,
        final_score INTEGER DEFAULT 0,
        final_priority INTEGER DEFAULT 0,
        final_level TEXT DEFAULT '',
        explanation TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS employees (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
        row_order INTEGER,
        tc_no TEXT,
        name_surname TEXT NOT NULL,
        job_title TEXT,
        hire_date TEXT,
        leave_date TEXT,
        is_active BOOLEAN DEFAULT 1,
        isg_training_date TEXT,
        isg_training_expiry TEXT,
        health_report_date TEXT,
        health_report_expiry TEXT,
        emergency_role TEXT,
        is_representative BOOLEAN DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS nace_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL,
        description TEXT NOT NULL,
        hazard_class TEXT,
        level INTEGER,
        is_leaf BOOLEAN DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS pending_library_risks (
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
    )`,
    `CREATE TABLE IF NOT EXISTS procedure_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        content_html TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS risk_library (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        original_row INTEGER,
        activity TEXT,
        sub_activity TEXT,
        danger TEXT,
        risk_effect TEXT,
        consequence TEXT,
        affected TEXT,
        existing_measure TEXT,
        initial_prob INTEGER DEFAULT 1,
        initial_sev INTEGER DEFAULT 1,
        initial_score INTEGER DEFAULT 1,
        initial_priority INTEGER DEFAULT 5,
        initial_level TEXT,
        recommended_measures TEXT,
        target_prob INTEGER DEFAULT 1,
        target_sev INTEGER DEFAULT 1,
        target_score INTEGER DEFAULT 1,
        target_priority INTEGER DEFAULT 5,
        target_level TEXT,
        continuity TEXT,
        responsible TEXT,
        deadline TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS risk_report_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE,
        title TEXT,
        content_html TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS sector_packages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        created_by_user_id INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS sector_package_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        package_id INTEGER NOT NULL,
        library_risk_id INTEGER NOT NULL,
        UNIQUE(package_id, library_risk_id),
        FOREIGN KEY (package_id) REFERENCES sector_packages(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('admin', 'user', 'author')),
        is_active INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        is_on_vacation INTEGER DEFAULT 0,
        vacation_start TEXT,
        vacation_end TEXT,
        igu_cert_no TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        expires_at DATETIME NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS vacation_change_requests (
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
    )`,
];

function openDatabase() {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const instance = new Database(DB_PATH);
    instance.pragma('journal_mode = WAL');
    instance.pragma('synchronous = NORMAL');
    instance.function('tr_norm', normalizeTr);

    for (const ddl of SCHEMA_DDLS) {
        instance.exec(ddl);
    }

    for (const colDef of EXTRA_COMPANY_COLS) {
        try {
            instance.prepare(`ALTER TABLE companies ADD COLUMN ${colDef}`).run();
        } catch (_) {
            // Column already exists
        }
    }

    ensureNaceSeeded(instance);

    return instance;
}

let currentDb = openDatabase();

const db = new Proxy({}, {
    get(_target, prop) {
        const val = currentDb[prop];
        return typeof val === 'function' ? val.bind(currentDb) : val;
    },
    set(_target, prop, value) {
        currentDb[prop] = value;
        return true;
    }
});

async function reloadDbFromFile(uploadedTempPath) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const backupFile = `pre_import_${ts}.db`;
    const backupPath = path.join(BACKUPS_DIR, backupFile);

    if (fs.existsSync(DB_PATH)) {
        await currentDb.backup(backupPath);
    }

    currentDb.close();

    for (const suffix of ['-wal', '-shm']) {
        const sidecar = DB_PATH + suffix;
        if (fs.existsSync(sidecar)) {
            try { fs.unlinkSync(sidecar); } catch (_) {}
        }
    }

    fs.copyFileSync(uploadedTempPath, DB_PATH);
    currentDb = openDatabase();

    return { backupFile, backupPath };
}

module.exports = {
    db,
    DB_PATH,
    BACKUPS_DIR,
    reloadDbFromFile,
};
