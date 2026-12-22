/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

function resolvePythonBin() {
    if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
    const venvPython = process.platform === 'win32'
        ? path.join(__dirname, '..', '.venv', 'Scripts', 'python.exe')
        : path.join(__dirname, '..', '.venv', 'bin', 'python');
    try {
        if (fs.existsSync(venvPython)) return venvPython;
    } catch (_) {}
    return process.platform === 'win32' ? 'python' : 'python3';
}

const PYTHON_BIN = resolvePythonBin();

function resolveBrowserPath() {
    const candidates = [
        process.env.CHROME_PATH,
        process.env.EDGE_PATH,
        // Windows Edge / Chrome
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        // Linux Chromium / Chrome
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
    ].filter(Boolean);

    for (const p of candidates) {
        try {
            if (fs.existsSync(p)) return p;
        } catch (_) {}
    }
    return null;
}

function getBrowserArgs(outFile, url) {
    const args = [];
    if (process.platform !== 'win32') {
        args.push('--no-sandbox', '--disable-dev-shm-usage');
    }
    args.push(
        '--headless',
        '--disable-gpu',
        '--no-first-run',
        '--no-pdf-header-footer',
        '--run-all-compositor-stages-before-draw',
        `--print-to-pdf=${outFile}`,
        url
    );
    return args;
}

function renderHtmlToPdf(url, outFile, timeoutMs = 45000) {
    return new Promise((resolve, reject) => {
        const browserPath = resolveBrowserPath();
        if (!browserPath) {
            return reject(new Error('Headless Chromium/Edge bulunamadı. CHROME_PATH ortam değişkenini ayarlayın.'));
        }
        execFile(browserPath, getBrowserArgs(outFile, url), { timeout: timeoutMs }, (error, stdout, stderr) => {
            if (error || !fs.existsSync(outFile)) {
                return reject(new Error(error ? error.message : String(stderr || 'PDF oluşturulamadı.')));
            }
            resolve(outFile);
        });
    });
}

function renderEdgePdf(reportUrl, prefix, filenameBase, res) {
    const tempPdf = path.join(os.tmpdir(), `${prefix}_${Date.now()}.pdf`);
    const browserPath = resolveBrowserPath();
    if (!browserPath) {
        return res.status(500).send('Headless Chromium/Edge bulunamadı.');
    }
    execFile(browserPath, getBrowserArgs(tempPdf, reportUrl), { timeout: 45000 }, (error) => {
        if (error || !fs.existsSync(tempPdf)) {
            return res.status(500).send('PDF oluşturma hatası.');
        }
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeAsciiFilename(filenameBase)}.pdf"`);
        res.sendFile(tempPdf, () => {
            try { fs.unlinkSync(tempPdf); } catch (_) {}
        });
    });
}

function runPython(args, opts = {}) {
    return new Promise((resolve, reject) => {
        const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', ...(opts.env || {}) };
        execFile(PYTHON_BIN, args, { timeout: opts.timeout || 60000, maxBuffer: opts.maxBuffer || 50 * 1024 * 1024, env }, (err, stdout, stderr) => {
            if (err) return reject(err);
            resolve({ stdout, stderr });
        });
    });
}

function normalizeTr(str) {
    if (!str) return '';
    return str.toString()
        .toLocaleLowerCase('tr-TR')
        .replace(/ı/g, 'i')
        .replace(/ğ/g, 'g')
        .replace(/ü/g, 'u')
        .replace(/ş/g, 's')
        .replace(/ö/g, 'o')
        .replace(/ç/g, 'c');
}

function safeAsciiFilename(str) {
    if (!str) return 'Sirket';
    const trMap = { 'ç':'c', 'Ç':'C', 'ğ':'g', 'Ğ':'G', 'ı':'i', 'I':'I', 'İ':'I', 'ö':'o', 'Ö':'O', 'ş':'s', 'Ş':'S', 'ü':'u', 'Ü':'U' };
    return str.toString().split('').map(c => trMap[c] || c).join('').replace(/[^a-zA-Z0-9_]/g, '_').substring(0, 30);
}

function calculateLegalQuotas(empCount, hazardClass) {
    const hazard = (hazardClass || 'Tehlikeli').trim();
    const count = parseInt(empCount) || 0;

    let repCount = 0;
    if (count > 0) {
        if (count <= 50) repCount = 1;
        else if (count <= 100) repCount = 2;
        else if (count <= 500) repCount = 3;
        else if (count <= 1000) repCount = 4;
        else if (count <= 2001) repCount = 5;
        else repCount = 6;
    }

    let ilkyardim = 0;
    if (count > 0) {
        if (count < 10) ilkyardim = 1;
        else if (hazard.includes('Çok') || hazard.includes('Cok')) ilkyardim = Math.max(1, Math.floor(count / 10));
        else if (hazard === 'Tehlikeli') ilkyardim = Math.max(1, Math.floor(count / 15));
        else ilkyardim = Math.max(1, Math.floor(count / 20));
    }

    let sondurme = 0, kurtarma = 0, koruma = 0;
    if (count > 0) {
        if (count <= 10) {
            sondurme = 1; kurtarma = 1; koruma = 1;
        } else if (hazard.includes('Çok') || hazard.includes('Cok')) {
            const q = Math.max(1, Math.floor(count / 30));
            sondurme = q; kurtarma = q; koruma = q;
        } else if (hazard === 'Tehlikeli') {
            const q = Math.max(1, Math.floor(count / 40));
            sondurme = q; kurtarma = q; koruma = q;
        } else {
            const q = Math.max(1, Math.floor(count / 50));
            sondurme = q; kurtarma = q; koruma = q;
        }
    }

    const tamZamanliIgu = count > 1000 ? Math.ceil(count / 1000) : 0;

    return {
        calisan_temsilcisi: repCount,
        ilkyardim,
        sondurme,
        kurtarma,
        koruma,
        tam_zamanli_igu: tamZamanliIgu,
        toplam_destek_elemani: count <= 10 ? (ilkyardim + 1) : (ilkyardim + sondurme + kurtarma + koruma)
    };
}

module.exports = {
    PYTHON_BIN,
    resolveBrowserPath,
    getBrowserArgs,
    renderHtmlToPdf,
    renderEdgePdf,
    runPython,
    normalizeTr,
    safeAsciiFilename,
    calculateLegalQuotas,
};
