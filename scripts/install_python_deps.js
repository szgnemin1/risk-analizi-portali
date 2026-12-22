/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const REQ_FILE = path.join(ROOT_DIR, 'requirements.txt');
const VENV_DIR = path.join(ROOT_DIR, '.venv');
const VENV_PYTHON = process.platform === 'win32'
    ? path.join(VENV_DIR, 'Scripts', 'python.exe')
    : path.join(VENV_DIR, 'bin', 'python');

function runCheck(cmd, baseArgs, extraArgs, stdio = 'pipe') {
    const res = spawnSync(cmd, [...baseArgs, ...extraArgs], {
        cwd: ROOT_DIR,
        stdio,
        encoding: 'utf8',
    });
    return res.status === 0 && !res.error;
}

function probeRealPython(cmd, baseArgs = []) {
    try {
        const res = spawnSync(cmd, [...baseArgs, '-c', 'import sys; print(sys.executable)'], {
            cwd: ROOT_DIR,
            encoding: 'utf8',
            timeout: 5000,
        });
        if (res.status !== 0 || res.error) return null;
        const exe = (res.stdout || '').trim();
        if (!exe) return null;
        if (process.platform === 'win32' && /\\WindowsApps\\python/i.test(exe)) return null;
        return exe;
    } catch (_) {
        return null;
    }
}

function scanWindowsPythonDirs() {
    const found = [];
    const bases = [
        process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Python') : null,
        path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Python'),
        'C:\\',
        'C:\\Program Files',
        'C:\\Program Files (x86)',
    ].filter(Boolean);

    for (const base of bases) {
        try {
            if (!fs.existsSync(base)) continue;
            const entries = fs.readdirSync(base, { withFileTypes: true })
                .filter(d => d.isDirectory() && /^Python3\d+$/i.test(d.name))
                .map(d => d.name)
                .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
            for (const dir of entries) {
                const cand = path.join(base, dir, 'python.exe');
                if (fs.existsSync(cand)) found.push(cand);
            }
        } catch (_) {}
    }
    return [...new Set(found)];
}

function findPython() {
    const candidates = [];
    if (process.env.PYTHON_BIN) {
        candidates.push({ cmd: process.env.PYTHON_BIN, baseArgs: [] });
    }
    if (fs.existsSync(VENV_PYTHON)) {
        candidates.push({ cmd: VENV_PYTHON, baseArgs: [] });
    }
    if (process.platform === 'win32') {
        candidates.push(
            { cmd: 'python', baseArgs: [] },
            { cmd: 'py', baseArgs: ['-3'] },
            { cmd: 'python3', baseArgs: [] }
        );
        for (const p of scanWindowsPythonDirs()) {
            candidates.push({ cmd: p, baseArgs: [] });
        }
    } else {
        candidates.push(
            { cmd: 'python3', baseArgs: [] },
            { cmd: 'python', baseArgs: [] }
        );
    }

    for (const c of candidates) {
        const realExe = probeRealPython(c.cmd, c.baseArgs);
        if (realExe) {
            return { cmd: realExe, baseArgs: [] };
        }
    }
    return null;
}

function hasRequiredPackages(py) {
    return runCheck(py.cmd, py.baseArgs, ['-c', 'import openpyxl, fitz']);
}

function main() {
    if (process.env.SKIP_PYTHON_INSTALL === '1') {
        console.log('[python-deps] SKIP_PYTHON_INSTALL=1 oldugu icin atlandi.');
        return;
    }

    if (!fs.existsSync(REQ_FILE)) {
        console.log('[python-deps] requirements.txt bulunamadi, atlaniyor.');
        return;
    }

    const py = findPython();
    if (!py) {
        console.warn('[UYARI] Python bulunamadı; Excel/PDF özellikleri için Python 3 kurup \'npm run install:python\' çalıştırın.');
        return;
    }

    if (hasRequiredPackages(py)) {
        console.log(`[python-deps] Python kutuphaneleri zaten kurulu (openpyxl, PyMuPDF) -> ${py.cmd}`);
        return;
    }

    console.log(`[python-deps] Gerekli Python kutuphaneleri kuruluyor (${REQ_FILE})...`);

    // 1) Proje icindeki izole .venv ortamini dene (Ubuntu 24.04 PEP 668 uyumlu)
    let venvReady = fs.existsSync(VENV_PYTHON);
    if (!venvReady) {
        console.log('[python-deps] Yerel .venv ortami olusturuluyor...');
        venvReady = runCheck(py.cmd, py.baseArgs, ['-m', 'venv', VENV_DIR], 'inherit');
    }

    if (venvReady && fs.existsSync(VENV_PYTHON)) {
        const venvPy = { cmd: VENV_PYTHON, baseArgs: [] };
        runCheck(venvPy.cmd, [], ['-m', 'pip', 'install', '--upgrade', 'pip'], 'pipe');
        if (runCheck(venvPy.cmd, [], ['-m', 'pip', 'install', '-r', REQ_FILE], 'inherit') && hasRequiredPackages(venvPy)) {
            console.log(`[python-deps] Kurulum basarili (.venv): ${VENV_PYTHON}`);
            return;
        }
        console.warn('[python-deps] .venv kurulumu basarisiz oldu, sistem pip deneniyor...');
    } else {
        console.warn('[python-deps] .venv olusturulamadi (Linux icin python3-venv gerekebilir), sistem pip deneniyor...');
    }

    // 2) Sistem / kullanici pip yedek yontemleri
    const attempts = [
        ['-m', 'pip', 'install', '--break-system-packages', '-r', REQ_FILE],
        ['-m', 'pip', 'install', '--user', '-r', REQ_FILE],
        ['-m', 'pip', 'install', '-r', REQ_FILE],
    ];

    for (const args of attempts) {
        if (runCheck(py.cmd, py.baseArgs, args, 'inherit') && hasRequiredPackages(py)) {
            console.log(`[python-deps] Kurulum basarili (openpyxl, PyMuPDF) -> ${py.cmd}`);
            return;
        }
    }

    console.warn('[UYARI] Python kutuphaneleri otomatik kurulamadi. Lutfen manuel calistirin:');
    console.warn(`  ${py.cmd} -m pip install -r requirements.txt`);
}

main();
