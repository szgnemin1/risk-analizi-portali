/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const ROOT_DIR = path.join(__dirname, '..');

function registerRiskReportRoutes(app, db, runtime) {
    const { PORT, safeAsciiFilename, calculateLegalQuotas } = runtime;

// 7. PRINT REPORTS: EXACT EXCEL RISK ASSESSMENT REPORT (4.0 Prosedür + 4. RD Toplam Matrisi + 4. RD Son Sayfa)

app.get('/api/companies/:id/reports/risk-assessment', (req, res) => {

    try {

        const companyId = req.params.id;

        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);

        if (!company) return res.status(404).send('Firma bulunamadı');



        const selectedLevel = req.query.level || 'ALL';

        const selectedActivity = req.query.activity || 'ALL';

        const limitParam = req.query.limit || 'all'; // Default 100 for instant, smooth rendering

        const isAll = limitParam === 'all';

        let pageSize = isAll ? 999999 : (parseInt(limitParam) || 100);

        if (pageSize < 1) pageSize = 100;

        let page = parseInt(req.query.page) || 1;

        if (page < 1) page = 1;

        const autoPrint = req.query.print === '1' || req.query.print === 'true';



        // Stats calculation

        const stats = { total: 0, very_high: 0, high: 0, medium: 0, low: 0 };

        const statRows = db.prepare('SELECT level, count(*) as count FROM company_risks WHERE company_id=? GROUP BY level').all(companyId);

        statRows.forEach(r => {

            const lvl = (r.level || '').toUpperCase();

            stats.total += r.count;

            if (lvl.includes('ÇOK') || lvl.includes('COK')) stats.very_high += r.count;

            else if (lvl.includes('YÜKSEK') || lvl.includes('YUKSEK')) stats.high += r.count;

            else if (lvl.includes('ORTA')) stats.medium += r.count;

            else if (lvl.includes('DÜŞÜK') || lvl.includes('DUSUK')) stats.low += r.count;

        });



        // Filter conditions

        let whereClauses = ['company_id=?'];

        let whereParams = [companyId];



        if (selectedLevel !== 'ALL') {

            if (selectedLevel.toUpperCase().includes('ÇOK') || selectedLevel.toUpperCase().includes('COK')) {

                whereClauses.push("(tr_norm(level) LIKE '%cok yuksek%' OR tr_norm(level) LIKE '%çok yüksek%')");

            } else if (selectedLevel.toUpperCase() === 'YÜKSEK' || selectedLevel.toUpperCase() === 'YUKSEK') {

                whereClauses.push("(tr_norm(level) = 'yuksek' OR tr_norm(level) = 'yüksek')");

            } else if (selectedLevel.toUpperCase() === 'ORTA') {

                whereClauses.push("tr_norm(level) = 'orta'");

            } else if (selectedLevel.toUpperCase().includes('DÜŞ') || selectedLevel.toUpperCase().includes('DUS')) {

                whereClauses.push("(tr_norm(level) LIKE '%dusuk%' OR tr_norm(level) LIKE '%düşük%')");

            }

        }



        if (selectedActivity !== 'ALL') {

            whereClauses.push('activity = ?');

            whereParams.push(selectedActivity);

        }



        const whereSql = whereClauses.join(' AND ');



        const totalCountRow = db.prepare(`SELECT count(*) as count FROM company_risks WHERE ${whereSql}`).get(...whereParams);

        const totalMatching = totalCountRow ? totalCountRow.count : 0;



        let totalPages = isAll ? 1 : Math.ceil(totalMatching / pageSize);

        if (totalPages < 1) totalPages = 1;

        if (page > totalPages) page = totalPages;



        const offset = (page - 1) * pageSize;



        let querySql = `SELECT * FROM company_risks WHERE ${whereSql} ORDER BY tr_norm(activity) ASC, tr_norm(COALESCE(sub_activity, activity)) ASC, id ASC`;

        let queryArgs = [...whereParams];

        if (!isAll) {

            querySql += ' LIMIT ? OFFSET ?';

            queryArgs.push(pageSize, offset);

        }



        const risks = db.prepare(querySql).all(...queryArgs);



        const todayStr = (company.revision_date && String(company.revision_date).trim())
            ? String(company.revision_date).trim()
            : (company.rd_realization_date || company.contract_date || '');

        const validityStr = company.rd_validity_date || '';

        const revNo = company.revision_no || '00';

        const sysOsgbRow = db.prepare("SELECT value FROM system_settings WHERE key = 'default_osgb_name'").get();
        const osgbName = company.osgb_name || (sysOsgbRow && sysOsgbRow.value) || 'CANKAYA ORTAK SAĞLIK GÜVENLİK BİRİMİ MÜHENDİSLİK EĞİTİM DANIŞMANLIK HİZMETLERİ SANAYİ VE TİCARET LİMİTED ŞİRKETİ';

        const addressStr = company.address_santiye || company.address_merkez || '-';

        const employerName = company.employer_name || company.name || '';

        const specialistName = company.specialist_name || '';

        const specialistCert = company.specialist_cert_no || '';

        const doctorName = company.doctor_name || '';

        const doctorCert = company.doctor_cert_no || '';



        const repEmployee = db.prepare("SELECT name_surname FROM employees WHERE company_id=? AND (emergency_role LIKE '%Temsilci%' OR job_title LIKE '%Temsilci%') LIMIT 1").get(companyId);

        const supportEmployee = db.prepare("SELECT name_surname FROM employees WHERE company_id=? AND (emergency_role LIKE '%Destek%' OR emergency_role LIKE '%Kurtarma%' OR emergency_role LIKE '%Söndürme%' OR emergency_role LIKE '%İlkyardım%') LIMIT 1").get(companyId);

        const calisanTemsilcisiName = company.employee_rep || (repEmployee ? repEmployee.name_surname : '');

        const destekElemaniName = company.support_staff || (supportEmployee ? supportEmployee.name_surname : '');
        const knowledgeableWorkerName = company.knowledgeable_worker || '';



        // 1. DYNAMIC CELL & COLUMN SIZING: Detect text lengths across all items and allocate optimal widths
        // Highly readable Tehlike, Risk, Önlem; Vertical Faaliyet & Etkilenen; Clean Olası Sonuç & Mevcut Önlem
        const TOTAL_W = 1044;
        const FIXED_COL_W = {
            num: 20,
            act: 24,
            sub_act: 26,
            aff: 24,
            cons: 46,
            exist: 46,
            cur_matrix: 28,
            prop_matrix: 28,
            resp: 78,
            final_matrix: 28
        };
        const fixed_sum = Object.values(FIXED_COL_W).reduce((a, b) => a + b, 0); // 348 px
        const AVAIL_COL_W = TOTAL_W - fixed_sum; // 1044 - 348 = 696 px

        const colBounds = {
            danger: { min: 150, max: 185, base: 164 },
            risk:   { min: 100, max: 130, base: 112 },
            rec:    { min: 380, max: 445, base: 420 },
        };

        const colTextLens = {
            danger: risks.map(r => (r.danger || '').length),
            risk:   risks.map(r => (r.risk_effect || '').length),
            rec:    risks.map(r => (r.recommended_measures || '').length),
        };

        const colScores = {};
        for (const k in colBounds) {
            const arr = colTextLens[k] || [];
            if (arr.length === 0) {
                colScores[k] = 1;
            } else {
                const sorted = [...arr].sort((a, b) => a - b);
                const avgL = arr.reduce((a, b) => a + b, 0) / arr.length;
                const p90L = sorted[Math.floor(sorted.length * 0.9)] || avgL;
                colScores[k] = Math.sqrt(avgL * 0.6 + p90L * 0.4);
            }
        }

        const totalScore = Object.values(colScores).reduce((a, b) => a + b, 0) || 1;
        const rawW = {};
        for (const k in colBounds) {
            const cfg = colBounds[k];
            const weight = colScores[k] / totalScore;
            rawW[k] = cfg.base + (weight - (1 / 3.0)) * 60;
            rawW[k] = Math.max(cfg.min, Math.min(cfg.max, rawW[k]));
        }

        const finalColW = {};
        for (const k in rawW) finalColW[k] = Math.round(rawW[k]);
        const sumDyn = Object.values(finalColW).reduce((a, b) => a + b, 0);
        finalColW.rec += (AVAIL_COL_W - sumDyn); // Ensure exact match to 728px

        const cw = {
            num: FIXED_COL_W.num,
            act: FIXED_COL_W.act,
            sub_act: FIXED_COL_W.sub_act,
            aff: FIXED_COL_W.aff,
            danger: finalColW.danger,
            risk: finalColW.risk,
            cons: FIXED_COL_W.cons,
            exist: FIXED_COL_W.exist,
            cur_matrix: FIXED_COL_W.cur_matrix,
            rec: finalColW.rec,
            prop_matrix: FIXED_COL_W.prop_matrix,
            resp: FIXED_COL_W.resp,
            final_matrix: FIXED_COL_W.final_matrix,
        };

        // Accurate characters per line per column for zero-overflow pagination:
        const cpl = {
            danger: Math.max(14, Math.floor((cw.danger - 10) / 5.2)),
            risk: Math.max(12, Math.floor((cw.risk - 8) / 5.0)),
            cons: Math.max(6, Math.floor((cw.cons - 4) / 4.6)),
            exist: Math.max(6, Math.floor((cw.exist - 4) / 4.6)),
            rec: Math.max(32, Math.floor((cw.rec - 12) / 5.0)),
            resp: Math.max(10, Math.floor((cw.resp - 6) / 4.6)),
        };

        // Smart packing of risks into discrete A4 Landscape sheets (Zero Signature Overflow)
        const sheets = [];
        let currentSheet = [];
        let currentHeight = 0;
        const MAX_ROW_HEIGHT = 485; // Safe A4 landscape tbody budget (198mm print height - thead - sig-table - legal-foot)

        risks.forEach((r, i) => {
            const rowIdx = offset + i + 1;
            const prob = Math.min(5, Math.max(1, parseInt(r.prob) || 3));
            const sev = Math.min(5, Math.max(1, parseInt(r.sev) || 3));
            const score = prob * sev;
            const prio = score > 24 ? 1 : (score > 14 ? 2 : (score > 7 ? 3 : (score > 1 ? 4 : 5)));
            const lvl = score > 24 ? 'ÇOK YÜKSEK' : (score > 14 ? 'YÜKSEK' : (score > 7 ? 'ORTA' : 'DÜŞÜK'));
            let badgeClass = 'b-green';
            if (score > 24) badgeClass = 'b-red';
            else if (score > 14) badgeClass = 'b-orange';
            else if (score > 7) badgeClass = 'b-yellow';

            const propProb = Math.min(5, Math.max(1, parseInt(r.target_prob) || Math.max(1, prob - 2)));
            const propSev = Math.min(5, Math.max(1, parseInt(r.target_sev) || sev));
            const propScore = propProb * propSev;
            const propPrio = propScore > 24 ? 1 : (propScore > 14 ? 2 : (propScore > 7 ? 3 : (propScore > 1 ? 4 : 5)));
            const propLvl = propScore > 24 ? 'ÇOK YÜKSEK' : (propScore > 14 ? 'YÜKSEK' : (propScore > 7 ? 'ORTA' : 'DÜŞÜK'));
            let propBadgeClass = 'b-green';
            if (propScore > 24) propBadgeClass = 'b-red';
            else if (propScore > 14) propBadgeClass = 'b-orange';
            else if (propScore > 7) propBadgeClass = 'b-yellow';

            // 3. Puanlama (Önlemler Alındıktan Sonraki Risk Değerlendirmesi / Sonuç Risk - Excel CD..CH)
            const finalProb = parseInt(r.final_prob) || 0;
            const finalSev = parseInt(r.final_sev) || 0;
            const finalScore = finalProb * finalSev;
            let finalHtml = '';
            if (finalScore > 0) {
                const finalLvl = finalScore > 24 ? 'ÇOK YÜKSEK' : (finalScore > 14 ? 'YÜKSEK' : (finalScore > 7 ? 'ORTA' : 'DÜŞÜK'));
                let fBadge = finalScore > 24 ? 'b-red' : (finalScore > 14 ? 'b-orange' : (finalScore > 7 ? 'b-yellow' : 'b-green'));
                finalHtml = `
                  <div class="m-box-compact">
                    <div class="m-calc-xs">İ:<strong>${finalProb}</strong> Ş:<strong>${finalSev}</strong></div>
                    <div class="m-badge-xs ${fBadge}">${finalScore}</div>
                    <div class="m-lvl-xs">${finalLvl}</div>
                  </div>`;
            } else {
                finalHtml = `
                  <div class="m-box-compact m-empty" style="color:#cbd5e1; font-size:12px; font-weight:700; line-height:30px;">
                    —
                  </div>`;
            }

            const existMeasure = (r.existing_measure || 'Yok').trim();
            const exLower = existMeasure.toLowerCase();
            const isBad = exLower.includes('yok') || exLower.includes('yetersiz') || exLower.includes('değil') || exLower.includes('degil');
            const statusTag = isBad 
                ? '<span class="tag-bad">Yetersiz</span>' 
                : '<span class="tag-ok">Uygun</span>';

            let autoTermin = '8-15 Gün';
            if (score > 24) autoTermin = '1-3 Gün';
            else if (score > 14) autoTermin = '4-7 Gün';
            else if (score > 7) autoTermin = '8-15 Gün';
            else autoTermin = 'Önlem Gerekmez';
            const deadlineStr = r.deadline || autoTermin;

            const act = r.activity || '-';
            const subAct = (r.sub_activity || r.activity || '-').trim();
            const danger = (r.danger || '-').trim();
            const risk = (r.risk_effect || '-').trim();
            const cons = (r.consequence || risk || 'Yaralanma, iş kaybı').trim();
            const rec = (r.recommended_measures || '-').trim();
            const resp = r.responsible || 'Şantiye Şefi';
            const affected = r.affected || 'Çalışanlar';
            const actualDateStr = (r.actual_completion_date && r.actual_completion_date.trim()) ? r.actual_completion_date.trim() : '-';
            const explanationStr = (r.explanation && r.explanation.trim()) ? r.explanation.trim() : '-';

            // Dynamic line estimation per cell given exact dynamic column widths:
            const lDanger = danger.split('\n').reduce((acc, l) => acc + Math.max(1, Math.ceil(l.length / cpl.danger)), 0);
            const lRisk = risk.split('\n').reduce((acc, l) => acc + Math.max(1, Math.ceil(l.length / cpl.risk)), 0);
            const lCons = cons.split('\n').reduce((acc, l) => acc + Math.max(1, Math.ceil(l.length / cpl.cons)), 0);
            const lRec = rec.split('\n').reduce((acc, l) => acc + Math.max(1, Math.ceil(l.length / cpl.rec)), 0);
            const lResp = Math.ceil(('Sorumlu: ' + resp).length / cpl.resp)
                        + Math.ceil(('Termin: ' + deadlineStr).length / cpl.resp)
                        + Math.ceil(('Gerçekleşme: ' + actualDateStr).length / cpl.resp)
                        + Math.ceil(('Açıklama: ' + explanationStr).length / cpl.resp);
            const totLines = Math.min(28, Math.max(lDanger, lRisk, lCons, lRec, lResp, 3));
            const rowHeight = Math.min(MAX_ROW_HEIGHT - 10, Math.max(46, 12 + totLines * 11.8));

            const rowHtml = `
            <tr class="r-row">
              <td class="c-num" style="width:${cw.num}px;">${rowIdx}</td>
              <td class="c-vcol" style="width:${cw.act}px;" title="${act}">
                <div class="v-text-wrap"><div class="v-text">${act}</div></div>
              </td>
              <td class="c-vcol" style="width:${cw.sub_act}px;" title="${subAct}">
                <div class="v-text-wrap"><div class="v-text" style="color: #000000; font-size: 7.8px;">${subAct}</div></div>
              </td>
              <td class="c-vcol" style="width:${cw.aff}px;" title="${affected}">
                <div class="v-text-wrap"><div class="v-text" style="color: #000000; font-size: 8.2px;">${affected}</div></div>
              </td>
              <td class="c-danger" style="width:${cw.danger}px;">
                <div class="danger-txt">${danger}</div>
              </td>
              <td class="c-risk" style="width:${cw.risk}px;">
                <div class="risk-txt">${risk}</div>
              </td>
              <td class="c-cons" style="width:${cw.cons}px;">
                <div class="cons-txt">${cons}</div>
              </td>
              <td class="c-exist" style="width:${cw.exist}px;">
                <div class="exist-val">${existMeasure}</div>
                <div class="exist-tag">${statusTag}</div>
              </td>
              <td class="c-matrix" style="width:${cw.cur_matrix}px;">
                <div class="m-box-compact">
                  <div class="m-calc-xs">İ:<strong>${prob}</strong> Ş:<strong>${sev}</strong></div>
                  <div class="m-badge-xs ${badgeClass}">${score}</div>
                  <div class="m-lvl-xs">${lvl}</div>
                </div>
              </td>
              <td class="c-rec" style="width:${cw.rec}px;">
                <div class="rec-body">${rec}</div>
              </td>
              <td class="c-matrix" style="width:${cw.prop_matrix}px;">
                <div class="m-box-compact">
                  <div class="m-calc-xs">İ:<strong>${propProb}</strong> Ş:<strong>${propSev}</strong></div>
                  <div class="m-badge-xs ${propBadgeClass}">${propScore}</div>
                  <div class="m-lvl-xs">${propLvl}</div>
                </div>
              </td>
              <td class="c-resp" style="width:${cw.resp}px;">
                <div class="resp-line"><span class="lbl-dim">Sorumlu:</span> <strong>${resp}</strong></div>
                <div class="resp-line"><span class="lbl-dim">Termin:</span> <strong class="term-hl">${deadlineStr}</strong></div>
                <div class="resp-line"><span class="lbl-dim">Gerçekleşme:</span> <span class="date-val">${actualDateStr}</span></div>
                <div class="resp-line"><span class="lbl-dim">Açıklama:</span> <span class="note-val">${explanationStr}</span></div>
              </td>
              <td class="c-matrix" style="width:${cw.final_matrix}px;">
                ${finalHtml}
              </td>
            </tr>`;

            if (currentHeight + rowHeight > MAX_ROW_HEIGHT && currentSheet.length >= 1) {
                sheets.push({ rows: currentSheet, hUsed: currentHeight });
                currentSheet = [rowHtml];
                currentHeight = rowHeight;
            } else {
                currentSheet.push(rowHtml);
                currentHeight += rowHeight;
            }
        });

        if (currentSheet.length > 0) {
            sheets.push({ rows: currentSheet, hUsed: currentHeight });
        }
        if (sheets.length === 0) {
            sheets.push({ rows: ['<tr><td colspan="13" style="text-align:center; padding: 35px; font-weight:bold; font-size:12px; color:#64748b;">Seçilen kriterlere uygun risk kaydı bulunamadı.</td></tr>'], hUsed: 50 });
        }
        const totalSheets = sheets.length;

        const startIdx = risks.length > 0 ? offset + 1 : 0;
        const endIdx = offset + risks.length;

        const sheetsHtml = sheets.map((sheetData, sheetIdx) => {
            const pageNum = sheetIdx + 1;
            const sheetRows = sheetData.rows;
            
            // Clean table without fake empty rows (prevents printer blank page overflow & trailing gaps)
            const emptyRows = '';

            return `
            <div class="rd-sheet">
              <div class="rd-table-wrap">
                <table class="rd-table">
                  <colgroup>
                    <col style="width: ${cw.num}px;">
                    <col style="width: ${cw.act}px;">
                    <col style="width: ${cw.sub_act}px;">
                    <col style="width: ${cw.aff}px;">
                    <col style="width: ${cw.danger}px;">
                    <col style="width: ${cw.risk}px;">
                    <col style="width: ${cw.cons}px;">
                    <col style="width: ${cw.exist}px;">
                    <col style="width: ${cw.cur_matrix}px;">
                    <col style="width: ${cw.rec}px;">
                    <col style="width: ${cw.prop_matrix}px;">
                    <col style="width: ${cw.resp}px;">
                    <col style="width: ${cw.final_matrix}px;">
                  </colgroup>
                  <thead>
                    <!-- ROW 1: FIRMA UNVANI, ISVEREN & BELGE BILGISI (FULL WIDTH FLEX) -->
                    <tr class="antet-r1">
                      <td colspan="13" class="antet-cell antet-title">
                        <div class="antet-flex">
                          <div class="antet-left">
                            <span class="lbl-red">İŞYERİ ÜNVANI:</span>
                            <span class="val-bold">${company.name}</span>
                          </div>
                          <div class="antet-right">
                            <span style="color:#1e3a8a; font-weight:800;">FORM NO:</span> <strong>4. RD TOPLAM RİSK DEĞERLENDİRME MATRİSİ</strong>
                          </div>
                        </div>
                      </td>
                    </tr>

                    <!-- ROW 2: OSGB, METOT & TARIHLER (FULL WIDTH FLEX - OSGB NAME REACHES ALL THE WAY TO DATES) -->
                    <tr class="antet-r2">
                      <td colspan="13" class="antet-cell antet-meta">
                        <div class="antet-flex">
                          <div class="antet-left">
                            <span class="lbl-red">FİRMA İSMİ (OSGB):</span> <strong>${osgbName}</strong> &nbsp;|&nbsp;
                            <span class="lbl-red">METOT:</span> <strong>5x5 L Tipi Matris (Olasılık x Şiddet)</strong>
                          </div>
                          <div class="antet-right">
                            <span class="lbl-red">GERÇEKLEŞME:</span> <strong>${todayStr}</strong> &nbsp;|&nbsp;
                            <span class="lbl-red">GEÇERLİLİK:</span> <strong>${validityStr}</strong> &nbsp;|&nbsp;
                            <span class="lbl-red">REVİZYON:</span> <strong>${revNo}</strong>
                          </div>
                        </div>
                      </td>
                    </tr>

                    <!-- ROW 3: NACE & ADRES (13) -->
                    <tr class="antet-r3">
                      <td colspan="13" class="antet-cell antet-meta" style="border-bottom: 2px solid #0f172a;">
                        <span class="lbl-red">NACE KODU / SGK NO / İŞYERİ ADRESİ:</span>
                        <strong>${company.nace_code || '-'} / ${company.sgk_sicil_no || '-'} / ${addressStr}</strong>
                      </td>
                    </tr>

                    <!-- GROUP HEADERS (9 + 3 + 1 = 13) - Perfectly Aligned: Sorumlu & Termin under Önerilen Durum -->
                    <tr>
                      <th colspan="9" class="th-grp grp-before">ÖNLEMLER ALINMADAN ÖNCEKİ MEVCUT RİSK DEĞERLENDİRMESİ</th>
                      <th colspan="3" class="th-grp grp-after">ÖNERİLEN DURUM RİSK DEĞERLENDİRMESİ</th>
                      <th colspan="1" class="th-grp grp-final" style="font-size: 5.5px; font-weight: 800; line-height: 1.05; padding: 1px 0;" title="ÖNLEMLER ALINDIKTAN SONRAKİ RİSK DEĞERLENDİRMESİ">ÖNLEM<br>SONRASI</th>
                    </tr>

                    <!-- COLUMN HEADERS (13 Columns) -->
                    <tr class="th-cols-row">
                      <th class="th-col" style="width:${cw.num}px;">NO</th>
                      <th class="th-col c-vcol-head" style="width:${cw.act}px;"><div class="v-text-head">FAALİYET</div></th>
                      <th class="th-col c-vcol-head" style="width:${cw.sub_act}px;"><div class="v-text-head" style="font-size: 6.8px;">ALT FAALİYET</div></th>
                      <th class="th-col c-vcol-head" style="width:${cw.aff}px;"><div class="v-text-head">ETKİLENEN</div></th>
                      <th class="th-col" style="width:${cw.danger}px;">TEHLİKE / BULGU</th>
                      <th class="th-col" style="width:${cw.risk}px;">RİSK / ZARAR</th>
                      <th class="th-col" style="width:${cw.cons}px; font-size: 6.8px; line-height: 1.05; padding: 1px 0;">OLASI<br>SONUÇ</th>
                      <th class="th-col" style="width:${cw.exist}px; font-size: 7px; line-height: 1.1; padding: 1px 0;">MEVCUT<br>ÖNLEM</th>
                      <th class="th-col th-col-score" style="width:${cw.cur_matrix}px; font-size: 6.5px; line-height: 1.05; padding: 1px 0;">MEVCUT<br>RİSK</th>
                      <th class="th-col" style="width:${cw.rec}px; font-size: 8.5px; font-weight: 800; letter-spacing: 0.2px;">ÖNERİLEN DÜZELTİCİ ÖNLEYİCİ KONTROL TEDBİRLERİ</th>
                      <th class="th-col th-col-score" style="width:${cw.prop_matrix}px; font-size: 6.5px; line-height: 1.05; padding: 1px 0;">HEDEF<br>RİSK</th>
                      <th class="th-col" style="width:${cw.resp}px; font-size: 6.8px; line-height: 1.1; padding: 1px 0;">SORUMLU & TERMİN<br><span style="font-size: 5.6px; color: #475569; font-weight: 700;">GERÇEKLEŞME & AÇIKLAMA</span></th>
                      <th class="th-col th-col-score" style="width:${cw.final_matrix}px; font-size: 6.5px; line-height: 1.05; padding: 1px 0;">SONUÇ<br>RİSK</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${sheetRows.join('')}
                    ${emptyRows}
                  </tbody>
                </table>
              </div>

              <!-- FOOTER SIGNATURES: 6 COLUMNS (NARROW: İŞVEREN, UZMAN, HEKİM | WIDE: TEMSİLCİ, DESTEK, BİLGİ SAHİBİ) - CLEAN PARAF / İMZA KUTULARI -->
              <table class="sig-table">
                <colgroup>
                  <col style="width: 12.6%;">
                  <col style="width: 12.6%;">
                  <col style="width: 12.6%;">
                  <col style="width: 20.7%;">
                  <col style="width: 20.7%;">
                  <col style="width: 20.8%;">
                </colgroup>
                <tbody>
                  <tr>
                    <td>
                      <div class="sig-box-inner">
                        <div class="sig-role">İŞVEREN / İŞVEREN VEKİLİ</div>
                        <div class="sig-space"></div>
                      </div>
                    </td>
                    <td>
                      <div class="sig-box-inner">
                        <div class="sig-role">İŞ GÜVENLİĞİ UZMANI</div>
                        <div class="sig-space"></div>
                      </div>
                    </td>
                    <td>
                      <div class="sig-box-inner">
                        <div class="sig-role">İŞYERİ HEKİMİ</div>
                        <div class="sig-space"></div>
                      </div>
                    </td>
                    <td>
                      <div class="sig-box-inner">
                        <div class="sig-role">ÇALIŞAN TEMSİLCİSİ/LERİ</div>
                        <div class="sig-space"></div>
                      </div>
                    </td>
                    <td>
                      <div class="sig-box-inner">
                        <div class="sig-role">DESTEK ELEMANI/LARI</div>
                        <div class="sig-space"></div>
                      </div>
                    </td>
                    <td>
                      <div class="sig-box-inner">
                        <div class="sig-role">BİLGİ SAHİBİ ÇALIŞAN/LAR</div>
                        <div class="sig-space"></div>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div class="legal-foot">
                <span class="lf-left">6331 Sayılı İş Sağlığı ve Güvenliği Kanunu & Risk Değerlendirmesi Yönetmeliği Madde 11 Uyarınca Onaylanmıştır.</span>
                <span class="lf-center">Sayfa: ${pageNum} / ${totalSheets}</span>
                <span class="lf-right">Firma: ${company.name} | Rev: ${revNo} | Tarih: ${todayStr}</span>
              </div>
            </div>
            `;
        }).join('');

        // Prosedür (6 Sayfa Dikey A4) ve Son Sayfa (1 Sayfa Yatay A4) dahil çıktı:
        const section = req.query.section || 'all'; // 'all', 'matrix', 'procedure'
        const isAutoPrint = autoPrint || req.query.autoprint === '1';
        const includeDocs = section !== 'matrix' && req.query.include_docs !== '0';
        let procedureHtml = '';
        let sonSayfaHtml = '';
        if (includeDocs && section !== 'matrix') {
            const procRow = db.prepare("SELECT content_html FROM risk_report_templates WHERE code='4.0_PROCEDURE'").get();
            if (procRow && procRow.content_html) {
                procedureHtml = replaceDocumentPlaceholders(procRow.content_html, company, db);
            }
        }
        if (section !== 'procedure') {
            const sonSayfaRow = db.prepare("SELECT content_html FROM risk_report_templates WHERE code='4.0_SON_SAYFA'").get();
            if (sonSayfaRow && sonSayfaRow.content_html) {
                sonSayfaHtml = replaceDocumentPlaceholders(sonSayfaRow.content_html, company, db);
            }
        }
        if (section === 'procedure') {
            sheetsHtml = '';
            sonSayfaHtml = '';
        }
        const totalCombinedPages = (section === 'procedure') ? 6 : (totalSheets + (section === 'matrix' ? 1 : (includeDocs ? 7 : 0)));
        const basePageRule = section === 'procedure' 
            ? 'size: 210mm 297mm !important; margin: 0 !important;' 
            : (section === 'matrix' ? 'size: 297mm 210mm !important; margin: 0 !important;' : 'margin: 0 !important;');

        let fullRiskHtml = `<!DOCTYPE html>
<html lang="tr">
<head>
    <meta charset="UTF-8">
    <title>Risk Değerlendirmesi Tam Raporu (Prosedür + Matris + Son Sayfa) - ${company.name}</title>
    <style>
        @page {
            ${basePageRule}
        }
        @page portrait_page {
            size: 210mm 297mm !important;
            margin: 0 !important;
        }
        @page landscape_page {
            size: 297mm 210mm !important;
            margin: 0 !important;
        }
        * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        body {
            font-family: Calibri, 'Segoe UI', Arial, sans-serif;
            margin: 0;
            padding: 0;
            background: #525659;
            color: #000000;
        }
        .page-wrapper {
            margin: 0 auto;
            padding: 10px 0 30px 0;
        }
        .adep-page-portrait {
            page: portrait_page !important;
            size: 210mm 297mm !important;
            width: 210mm !important;
            height: 297mm !important;
            max-height: 297mm;
            min-height: 297mm;
            background: #ffffff;
            margin: 0 auto 20px auto;
            padding: 9mm 10mm;
            box-shadow: 0 4px 14px rgba(0,0,0,0.3);
            border: 1px solid #94a3b8;
            page-break-after: always;
            break-after: page;
            page-break-inside: avoid;
            break-inside: avoid;
            overflow: hidden;
            position: relative;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
        }
        .rd-sheet {
            page: landscape_page !important;
            size: 297mm 210mm !important;
            width: 297mm !important;
            height: 210mm !important;
            max-height: 210mm;
            min-height: 210mm;
            margin: 0 auto 20px auto;
            padding: 6mm 9mm;
            background: #ffffff;
            box-shadow: 0 4px 14px rgba(0,0,0,0.3);
            border: 1px solid #94a3b8;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            page-break-after: always;
            break-after: page;
            page-break-inside: avoid;
            break-inside: avoid;
            overflow: hidden;
            position: relative;
        }
        .adep-page-landscape {
            page: landscape_page !important;
            width: 297mm !important;
            height: 210mm !important;
            max-height: 210mm !important;
            min-height: 210mm !important;
            background: #ffffff;
            margin: 0 auto 20px auto;
            padding: 9mm 10mm !important;
            box-shadow: 0 4px 14px rgba(0,0,0,0.3);
            border: 1px solid #94a3b8;
            page-break-after: avoid;
            break-after: avoid;
            page-break-inside: avoid;
            break-inside: avoid;
            overflow: hidden;
            position: relative;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
        }
        .page-wrapper > *:last-child {
            page-break-after: auto !important;
            break-after: auto !important;
            margin-bottom: 0;
        }

        /* TOOLBAR */
        .no-print-bar {
            position: sticky;
            top: 0;
            z-index: 1000;
            padding: 10px 18px;
            background: #0f172a;
            color: white;
            display: flex;
            justify-content: space-between;
            align-items: center;
            box-shadow: 0 4px 12px rgba(0,0,0,0.25);
            flex-wrap: wrap;
            gap: 10px;
        }
        .btn-print {
            padding: 7px 16px;
            background: #d97706;
            color: white;
            border: none;
            border-radius: 6px;
            font-weight: 700;
            font-size: 12px;
            cursor: pointer;
            transition: 0.2s;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            text-decoration: none;
        }
        .btn-print:hover { background: #b45309; }
        .btn-excel {
            padding: 7px 16px;
            background: #16a34a;
            color: white;
            border: none;
            border-radius: 6px;
            font-weight: 700;
            font-size: 12px;
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        .btn-excel:hover { background: #15803d; }
        .select-filter {
            background: #1e293b;
            color: #f8fafc;
            border: 1px solid #475569;
            padding: 6px 10px;
            border-radius: 6px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
        }
        .pag-btn {
            background: #1e293b;
            border: 1px solid #475569;
            color: white;
            font-size: 12px;
            cursor: pointer;
            padding: 5px 10px;
            border-radius: 5px;
            font-weight: 700;
        }
        .pag-btn:hover:not(:disabled) { background: #334155; }
        .pag-btn:disabled { opacity: 0.35; cursor: not-allowed; }

        /* TABLE WRAPPER & NATURAL ROW HEIGHT LAYOUT */
        .rd-table-wrap {
            flex: 1 1 auto;
            display: flex;
            flex-direction: column;
            min-height: 0;
            overflow: hidden;
        }
        .rd-table {
            border-collapse: collapse;
            width: 100%;
            height: auto;
            border: 1px solid #000000;
            table-layout: fixed;
        }
        .rd-table th, .rd-table td {
            border: 1px solid #000000;
            box-sizing: border-box;
            overflow-wrap: break-word;
            word-wrap: break-word;
            word-break: break-word;
        }

        /* ANTET */
        .antet-r1 { height: 20px; }
        .antet-r2 { height: 18px; }
        .antet-r3 { height: 18px; }
        .antet-cell { padding: 2px 6px; font-size: 9px; vertical-align: middle; }
        .antet-flex { display: flex; justify-content: space-between; align-items: center; gap: 12px; width: 100%; }
        .antet-left { flex: 1 1 auto; min-width: 0; }
        .antet-right { flex: 0 0 auto; white-space: nowrap; text-align: right; }
        .antet-title { background: #eff6ff !important; color: #000000; font-weight: 800; font-size: 10px; border-top: 2px solid #1e3a8a; border-bottom: 1.5px solid #1e3a8a; }
        .antet-meta { background: #ffffff !important; color: #000000; font-size: 8.5px; }
        .lbl-red { color: #dc2626; font-weight: 800; margin-right: 4px; }
        .val-bold { font-weight: 800; }

        /* HEADERS */
        .th-grp { font-size: 8.5px; font-weight: 800; text-align: center; padding: 2.5px; height: 17px; letter-spacing: 0.3px; }
        .grp-before { background: #f1f5f9 !important; color: #000000 !important; border-bottom: 2px solid #334155 !important; }
        .grp-after { background: #dbeafe !important; color: #1e3a8a !important; border-bottom: 2px solid #1d4ed8 !important; }
        .grp-final { background: #dcfce7 !important; color: #065f46 !important; border-bottom: 2px solid #047857 !important; }

        .th-cols-row { height: 44px; }
        .th-col { background: #f8fafc !important; color: #000000; font-size: 7.8px; font-weight: 800; text-align: center; vertical-align: middle; padding: 2px 1px; line-height: 1.15; }
        .th-col-score { background: #f1f5f9 !important; color: #000000; font-size: 6.5px !important; line-height: 1.05 !important; padding: 1px 0 !important; }
        .c-vcol-head { padding: 1px 0 !important; vertical-align: middle; }

        /* VERTICAL ROTATED 90 DEG CELLS (FAALİYET & ETKİLENEN) - IN-FLOW, CHROMIUM PRINT-SAFE */
        .c-vcol {
            padding: 2px 1px !important;
            text-align: center;
            vertical-align: middle;
            background: #ffffff;
        }
        .v-text-wrap {
            display: block;
            width: 100%;
            max-height: 42px;
            overflow: hidden;
            text-align: center;
            margin: 0 auto;
        }
        .v-text {
            writing-mode: vertical-rl;
            transform: rotate(180deg);
            font-size: 8.2px;
            font-weight: 700;
            color: #000000;
            display: inline-block;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-height: 42px;
            line-height: 1;
            vertical-align: middle;
            letter-spacing: 0.1px;
        }
        .v-text-head {
            writing-mode: vertical-rl;
            transform: rotate(180deg);
            font-size: 7.2px;
            font-weight: 800;
            color: #000000;
            display: inline-block;
            white-space: nowrap;
            margin: 0 auto;
            line-height: 1;
            letter-spacing: 0.3px;
            max-height: 40px;
        }

        /* ROWS & READABLE CELLS (+1px LARGER FONT, COMPACT LINE SPACING TO FILL PAGE CLEANLY) */
        .r-row { font-size: 9.5px; line-height: 1.20; }
        .c-num { text-align: center; font-weight: 700; vertical-align: middle; padding: 2px 1px; background: #ffffff; font-size: 9px; color: #000000; }

        /* 2. ALT FAALİYET (Yatay, Okunabilir) */
        .c-subact { vertical-align: top; padding: 2px 4px !important; font-size: 8.5px; line-height: 1.18; background: #ffffff; text-align: left; }
        .subact-txt { color: #000000; font-weight: 700; word-break: break-word; }

        /* 3. TEHLİKE / BULGU (High Contrast Bold) */
        .c-danger { vertical-align: top; padding: 2.5px 4.5px; font-size: 9px; line-height: 1.20; }
        .danger-txt { color: #b91c1c; font-weight: 800; word-break: break-word; }

        /* 4. RİSK / ZARAR */
        .c-risk { vertical-align: top; padding: 2.5px 4px; font-size: 8.8px; line-height: 1.18; }
        .risk-txt { color: #000000; font-weight: 700; word-break: break-word; }

        /* 5. OLASI SONUÇ */
        .c-cons { vertical-align: top; padding: 2.5px 2px !important; font-size: 8px; line-height: 1.15; text-align: center; }
        .cons-txt { color: #000000; font-weight: 600; word-break: break-word; overflow-wrap: break-word; }

        /* 6. MEVCUT ÖNLEM */
        .c-exist { vertical-align: top; padding: 2.5px 2px !important; text-align: center; font-size: 8.2px; line-height: 1.15; }
        .exist-val { font-weight: 700; color: #000000; line-height: 1.15; margin-bottom: 1px; font-size: 8.2px; word-break: break-word; }
        .exist-tag { margin-top: 1px; }
        .tag-bad { display: inline-block; background: #fee2e2; color: #991b1b; padding: 0.5px 3px; border-radius: 2px; font-weight: 800; font-size: 7.2px; border: 0.5px solid #f87171; }
        .tag-ok { display: inline-block; background: #dcfce7; color: #166534; padding: 0.5px 3px; border-radius: 2px; font-weight: 800; font-size: 7.2px; border: 0.5px solid #4ade80; }

        /* 7, 9, 12. PUANLAMA MATRIX CELLS (NO FLEX INSIDE TD - CHROMIUM PRINT-SAFE) */
        .c-matrix { vertical-align: middle; padding: 1px 0 !important; text-align: center; background: #ffffff; }
        .m-box-compact { display: block; text-align: center; padding: 1px 0; margin: 0 auto; width: 100%; }
        .m-calc-xs { font-size: 6.5px; color: #000000; font-weight: 700; line-height: 1; white-space: nowrap; }
        .m-badge-xs { display: inline-block; text-align: center; font-size: 8.8px; font-weight: 900; line-height: 12px; height: 13px; min-width: 20px; padding: 0 2px; border-radius: 2px; margin: 1px auto; }
        .m-lvl-xs { font-size: 5.6px; font-weight: 800; line-height: 1; text-transform: uppercase; letter-spacing: -0.2px; white-space: nowrap; color: #000000; }

        .b-yellow { background: #fef08a !important; color: #854d0e !important; border: 1px solid #eab308; }
        .b-green { background: #bbf7d0 !important; color: #166534 !important; border: 1px solid #22c55e; }
        .b-orange { background: #fed7aa !important; color: #9a3412 !important; border: 1px solid #f97316; }
        .b-red { background: #fecaca !important; color: #991b1b !important; border: 1px solid #ef4444; }
        .b-gray { background: #e2e8f0 !important; color: #64748b !important; border: 1px solid #cbd5e1; }

        /* 8. ÖNERİLEN ÖNLEMLER (Maximum Width & High Legibility) */
        .c-rec { vertical-align: top; padding: 2.5px 5px; font-size: 9.5px; line-height: 1.22; }
        .rec-body { color: #000000; font-weight: 500; }

        /* 10. SORUMLU, TERMİN, GERÇEKLEŞME & AÇIKLAMA */
        .c-resp { vertical-align: top; padding: 2px 3px; font-size: 7.8px; line-height: 1.15; }
        .resp-line { margin-bottom: 1px; white-space: normal; word-break: break-word; color: #000000; }
        .lbl-dim { color: #000000; font-size: 7px; font-weight: 600; margin-right: 2px; }
        .term-hl { color: #b91c1c; font-weight: 800; }
        .date-val { color: #065f46; font-weight: 700; }
        .note-val { color: #000000; font-style: italic; }

        /* EMPTY GRID ROWS (FOR CLEAN CONTINUOUS EXCEL GRID) */
        .r-row-empty td {
            height: 38px;
            background: #ffffff;
            color: #cbd5e1;
            text-align: center;
            vertical-align: middle;
        }

        /* FOOTER SIGNATURES: PINNED CLEANLY AT BOTTOM, ZERO OVERLAP WITH RISK ROWS */
        .sig-table {
            border-collapse: collapse;
            width: 100%;
            table-layout: fixed;
            border: 1px solid #000000;
            background: #fff;
            margin-top: auto;
            flex-shrink: 0;
        }
        .sig-table td {
            border: 1px solid #000000;
            padding: 2px 3px;
            text-align: center;
            vertical-align: top;
            height: 46px;
            box-sizing: border-box;
            overflow: hidden;
        }
        .sig-box-inner {
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            height: 100%;
            box-sizing: border-box;
        }
        .sig-role { font-weight: 800; font-size: 7.2px; color: #b91c1c; border-bottom: 1px solid #e2e8f0; padding-bottom: 1px; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .sig-name { font-weight: 700; font-size: 7px; color: #000000; margin: 1px 0 0 0; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .sig-sub { font-size: 6.5px; color: #000000; line-height: 1; }
        .sig-space { flex-grow: 1; min-height: 18px; }
        .sig-lbl { font-size: 6.5px; color: #64748b; font-style: italic; border-top: 1px dashed #cbd5e1; padding-top: 1px; font-weight: 600; line-height: 1; }
        .legal-foot { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px; font-size: 7.5px; color: #000000; margin-top: 2px; padding-top: 1px; font-weight: 600; flex-shrink: 0; }
        .legal-foot .lf-left { text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .legal-foot .lf-center { text-align: center; white-space: nowrap; font-weight: 800; font-size: 9px; color: #000; }
        .legal-foot .lf-right { text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

        @media print {
            @page {
                ${basePageRule}
            }
            @page portrait_page {
                size: 210mm 297mm !important;
                margin: 7mm 8mm !important;
            }
            @page landscape_page {
                size: 297mm 210mm !important;
                margin: 6mm 8mm !important;
            }
            html, body {
                background: #ffffff !important;
                margin: 0 !important;
                padding: 0 !important;
                width: auto !important;
                height: auto !important;
            }
            .no-print-bar {
                display: none !important;
            }
            .page-wrapper {
                margin: 0 !important;
                padding: 0 !important;
                width: auto !important;
                max-width: none !important;
            }
            * {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                box-shadow: none !important;
                text-shadow: none !important;
                filter: none !important;
            }
            .adep-page-portrait {
                page: portrait_page !important;
                margin: 0 !important;
                padding: 0 !important;
                border: none !important;
                box-shadow: none !important;
                width: 100% !important;
                height: 281mm !important;
                max-height: none !important;
                min-height: 281mm !important;
                box-sizing: border-box !important;
                page-break-before: auto !important;
                page-break-after: always !important;
                break-after: page !important;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
                overflow: visible !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
            }
            .rd-sheet {
                page: landscape_page !important;
                margin: 0 !important;
                padding: 0 !important;
                box-shadow: none !important;
                border: none !important;
                width: 100% !important;
                height: 196mm !important;
                max-height: 196mm !important;
                min-height: 196mm !important;
                box-sizing: border-box !important;
                page-break-before: auto !important;
                page-break-after: always !important;
                break-after: page !important;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
                overflow: hidden !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: flex-start !important;
            }
            .rd-table-wrap {
                flex: 1 1 auto !important;
                min-height: 0 !important;
                overflow: hidden !important;
            }
            .rd-table tr.r-row {
                break-inside: avoid !important;
                page-break-inside: avoid !important;
            }
            .adep-page-landscape {
                page: landscape_page !important;
                margin: 0 !important;
                padding: 0 !important;
                border: none !important;
                box-shadow: none !important;
                width: 100% !important;
                height: 196mm !important;
                max-height: none !important;
                min-height: 196mm !important;
                box-sizing: border-box !important;
                page-break-before: auto !important;
                page-break-after: avoid !important;
                break-after: avoid !important;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
                overflow: visible !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
            }
            .adep-page-landscape table td,
            .adep-page-landscape table th {
                padding-top: 1.5px !important;
                padding-bottom: 1.5px !important;
            }
            .page-wrapper > *:last-child {
                page-break-after: avoid !important;
                break-after: avoid !important;
            }
        }
    </style>
</head>
<body>
    <div class="no-print-bar">
        <div style="display: flex; flex-direction: column; gap: 3px;">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <span style="font-weight: 800; font-size: 14px; color: #f8fafc;">RİSK DEĞERLENDİRMESİ TAM RAPORU (PROSEDÜR + 4. RD TOPLAM MATRİS + SON SAYFA)</span>
                <span style="background: #2563eb; color: white; padding: 2px 8px; border-radius: 9999px; font-size: 10px; font-weight: 700;">Prosedür (6 Syf Dikey) + Matris (${totalSheets} Syf Yatay) + Son Sayfa (1 Syf Yatay) = ${totalCombinedPages} Sayfa</span>
            </div>
            <div style="font-size: 11px; color: #94a3b8;">
                <strong style="color: #f1f5f9;">${company.name}</strong> | 
                Toplam: <strong style="color: #f1f5f9;">${stats.total}</strong> risk | 
                Filtrelenen: <strong style="color: #38bdf8;">${totalMatching}</strong> risk | 
                Gösterilen: <strong style="color: #4ade80;">${startIdx} - ${endIdx}</strong>
            </div>
        </div>

        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <!-- Level Filter -->
            <select id="filterLevel" onchange="applyFilters()" class="select-filter" title="Risk Seviyesine Göre Filtrele">
                <option value="ALL" ${selectedLevel === 'ALL' ? 'selected' : ''}>Tüm Seviyeler (${stats.total})</option>
                <option value="ÇOK YÜKSEK" ${selectedLevel === 'ÇOK YÜKSEK' ? 'selected' : ''}>Çok Yüksek (${stats.very_high})</option>
                <option value="YÜKSEK" ${selectedLevel === 'YÜKSEK' ? 'selected' : ''}>Yüksek (${stats.high})</option>
                <option value="ORTA" ${selectedLevel === 'ORTA' ? 'selected' : ''}>Orta (${stats.medium})</option>
                <option value="DÜŞÜK" ${selectedLevel === 'DÜŞÜK' ? 'selected' : ''}>Düşük (${stats.low})</option>
            </select>

            <!-- Arkalı-Önlü Baskı Modu (Prosedür Tek Yüz + Matris Çift Yüz + Son Sayfa Ön Yüz) -->
            <label style="display:inline-flex; align-items:center; gap:5px; background:#1e293b; border:1px solid #475569; padding:5px 10px; border-radius:6px; font-size:11.5px; font-weight:700; color:#f1f5f9; cursor:pointer; user-select:none;" title="İşaretlediğinizde Prosedür tek yüz (arkası boş), Yatay Matris arkalı-önlü (arka yüzler otomatik 180° düzeltilmiş) ve Son Sayfa ön yüzde olacak şekilde tek PDF hazırlanır. Yazıcıda 'Çift Yüzlü → Uzun Kenardan Çevir' seçerek tek seferde basabilirsiniz.">
                <input type="checkbox" id="chkDuplexMode" onchange="syncPrintLinks()" style="accent-color:#10b981; width:14px; height:14px; cursor:pointer;">
                <span>Arkalı-Önlü Baskı</span>
            </label>

            <!-- Yazdır -->
            <button type="button" id="btnSmartPrint" onclick="handleSmartRiskPrint()" class="btn-print" style="background: #2563eb; color: white;" title="PDF oluşturup yazıcı penceresini aç">
                🖨️ Yazdır
            </button>

            <!-- PDF İndir -->
            <a id="btnSmartPdfDownload" href="/api/companies/${company.id}/reports/risk-assessment-download-pdf?limit=all&level=${encodeURIComponent(selectedLevel)}" class="btn-print" style="background: #dc2626; color: white; text-decoration: none;" title="PDF dosyasını indir">
                📥 PDF İndir
            </a>

            <!-- Excel İndir -->
            <a href="/api/companies/${company.id}/export/risk-excel" class="btn-excel" title="Orijinal Excel Dosyasını İndir">
                📊 Excel İndir
            </a>
        </div>
    </div>

    <!-- Yazdırma Hazırlık Bilgi Penceresi -->
    <div id="splitPrintModal" style="display:none; position:fixed; inset:0; background:rgba(15,23,42,0.72); z-index:9999; align-items:center; justify-content:center; padding:16px;">
        <div style="background:#0f172a; color:#f8fafc; border:1px solid #334155; border-radius:14px; max-width:440px; width:100%; padding:20px 22px; box-shadow:0 20px 50px rgba(0,0,0,0.5); font-family:Calibri,'Segoe UI',Arial,sans-serif;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <span style="font-size:15px; font-weight:800; color:#38bdf8;">🖨️ Yazdırma Hazırlanıyor</span>
                <button type="button" onclick="closeSplitPrintModal()" style="background:none; border:none; color:#94a3b8; font-size:20px; cursor:pointer; line-height:1;">&times;</button>
            </div>
            <p id="splitPrintStatus" style="font-size:12.5px; color:#cbd5e1; line-height:1.5; margin:0 0 12px 0;">
                PDF hazırlanıyor...
            </p>
            <div style="display:flex; gap:8px; justify-content:flex-end;">
                <button type="button" onclick="closeSplitPrintModal()" style="padding:7px 14px; background:#334155; color:#f8fafc; border:none; border-radius:7px; font-size:12px; font-weight:700; cursor:pointer;">Kapat</button>
            </div>
        </div>
    </div>

    <div class="page-wrapper">
        ${procedureHtml}
        ${sheetsHtml}
        ${sonSayfaHtml}
    </div>

    ${isAutoPrint ? '<script>window.onload = function() { setTimeout(function() { window.print(); }, 400); };</script>' : ''}
    <script>
        // AUTO-PAGINATION GUARD: Ensures ZERO rows ever overflow into the signature box in both screen & print PDF
        (function balanceRiskSheets() {
            const wrapper = document.querySelector('.page-wrapper');
            if (!wrapper) return;
            const sheets = Array.from(wrapper.querySelectorAll('.rd-sheet'));
            if (sheets.length === 0) return;

            // Collect all data rows across all sheets in original order
            const allRows = [];
            sheets.forEach(sh => {
                const tb = sh.querySelector('.rd-table tbody');
                if (tb) {
                    Array.from(tb.querySelectorAll('tr.r-row')).forEach(tr => allRows.push(tr));
                }
            });
            if (allRows.length === 0) return;

            // Clamp vertical text cells during measurement so rotated text NEVER inflates natural row height
            allRows.forEach(tr => {
                tr.querySelectorAll('.v-text-wrap, .v-text').forEach(el => {
                    el.style.maxHeight = '1px';
                });
            });

            // Measure exact print-safe budget on the first sheet
            // Print sheet is 196mm (~741px) minus safe vertical buffer = 720px inner height
            const templateSheet = sheets[0];
            const theadH = (templateSheet.querySelector('.rd-table thead')?.offsetHeight) || 126;
            const sigH = (templateSheet.querySelector('.sig-table')?.offsetHeight) || 48;
            const footH = (templateSheet.querySelector('.legal-foot')?.offsetHeight) || 14;
            const printInnerH = 720;
            const maxTbodyH = Math.max(440, printInnerH - theadH - sigH - footH - 12);

            // Measure every row's natural rendered height while still in DOM (without vertical text inflation)
            const rowHeights = allRows.map(tr => Math.ceil(tr.getBoundingClientRect().height || tr.offsetHeight || 46));

            // Pack rows into fresh pages strictly within maxTbodyH
            const pages = [];
            let cur = [];
            let curH = 0;
            for (let i = 0; i < allRows.length; i++) {
                const rh = rowHeights[i];
                if (cur.length > 0 && curH + rh > maxTbodyH) {
                    pages.push(cur);
                    cur = [allRows[i]];
                    curH = rh;
                } else {
                    cur.push(allRows[i]);
                    curH += rh;
                }
            }
            if (cur.length > 0) pages.push(cur);

            // Build clean sheet nodes using templateSheet clone
            const anchor = sheets[0];
            const templateClone = templateSheet.cloneNode(true);
            templateClone.querySelector('.rd-table tbody').innerHTML = '';

            // Remove old sheets (except anchor, which we replace after)
            for (let i = 1; i < sheets.length; i++) sheets[i].remove();

            const frag = document.createDocumentFragment();
            const totalP = pages.length;
            const builtSheets = [];
            pages.forEach((rowsArr, idx) => {
                const sh = templateClone.cloneNode(true);
                const tb = sh.querySelector('.rd-table tbody');
                rowsArr.forEach(tr => tb.appendChild(tr));
                const footSpans = sh.querySelectorAll('.legal-foot span');
                if (footSpans.length >= 2) {
                    footSpans[1].textContent = 'Sayfa: ' + (idx + 1) + ' / ' + totalP;
                }
                builtSheets.push(sh);
                frag.appendChild(sh);
            });
            anchor.parentNode.insertBefore(frag, anchor);
            anchor.remove();

            // Expand each vertical cell's max-height to fit its row's exact measured height minus padding
            builtSheets.forEach(sh => {
                sh.querySelectorAll('tr.r-row').forEach(tr => {
                    const h = Math.max(36, Math.floor(tr.getBoundingClientRect().height) - 6);
                    tr.querySelectorAll('.v-text-wrap, .v-text').forEach(el => {
                        el.style.maxHeight = h + 'px';
                    });
                });
            });
        })();

        document.title = '';

        window.addEventListener('beforeprint', function() {

            document.title = '';

        });

        window.addEventListener('afterprint', function() {

            document.title = '';

        });



        function syncPrintLinks() {
            const chk = document.getElementById('chkDuplexMode');
            const dl = document.getElementById('btnSmartPdfDownload');
            const lvl = encodeURIComponent(document.getElementById('filterLevel')?.value || '${selectedLevel}');
            if (!dl) return;
            const isDuplex = !!(chk && chk.checked);
            dl.href = '/api/companies/${company.id}/reports/risk-assessment-download-pdf?limit=all&level=' + lvl + (isDuplex ? '&duplex=1' : '');
            dl.innerHTML = isDuplex ? '📥 Arkalı-Önlü PDF İndir' : '📥 PDF İndir';
        }

        function closeSplitPrintModal() {
            const m = document.getElementById('splitPrintModal');
            if (m) m.style.display = 'none';
        }

        async function printPdfViaFreshFrame(pdfUrl, onDialogClosed) {
            const resp = await fetch(pdfUrl + (pdfUrl.includes('?') ? '&' : '?') + '_t=' + Date.now());
            if (!resp.ok) throw new Error('PDF oluşturulamadı (HTTP ' + resp.status + ')');
            const blob = await resp.blob();
            const blobUrl = URL.createObjectURL(blob);

            const oldFrame = document.getElementById('hiddenPrintFrame');
            if (oldFrame) oldFrame.remove();

            const frame = document.createElement('iframe');
            frame.id = 'hiddenPrintFrame';
            frame.style.cssText = 'position:fixed; right:0; bottom:0; width:1px; height:1px; border:0; opacity:0; pointer-events:none;';
            document.body.appendChild(frame);

            let finished = false;
            const finishOnce = () => {
                if (finished) return;
                finished = true;
                setTimeout(() => { try { URL.revokeObjectURL(blobUrl); } catch (_) {} }, 15000);
                if (onDialogClosed) onDialogClosed();
            };

            frame.onload = function () {
                setTimeout(function () {
                    try {
                        frame.contentWindow.addEventListener('afterprint', finishOnce, { once: true });
                        frame.contentWindow.focus();
                        frame.contentWindow.print();
                        setTimeout(finishOnce, 450);
                    } catch (e) {
                        window.open(pdfUrl, '_blank');
                        finishOnce();
                    }
                }, 400);
            };
            frame.src = blobUrl;
        }

        async function handleSmartRiskPrint() {
            const chk = document.getElementById('chkDuplexMode');
            const lvl = encodeURIComponent(document.getElementById('filterLevel')?.value || '${selectedLevel}');
            const isDuplex = !!(chk && chk.checked);
            const modal = document.getElementById('splitPrintModal');
            const statusEl = document.getElementById('splitPrintStatus');

            if (modal) modal.style.display = 'flex';
            if (statusEl) {
                statusEl.innerHTML = isDuplex
                    ? '⏳ <strong>Arkalı-Önlü Baskı PDF Dosyası</strong> hazırlanıyor...<br><span style="color:#94a3b8; font-size:11.5px;">Prosedür tek yüz, Yatay Matris arkalı-önlü (düz) ve Son Sayfa ön yüz olacak şekilde düzenlendi.<br>Yazıcı penceresinde <b>Çift Yüzlü → Uzun Kenardan Çevir</b> seçip tek seferde yazdırın.</span>'
                    : '⏳ <strong>Risk Analizi Tam PDF</strong> hazırlanıyor, yazıcı penceresi açılacak...';
            }

            try {
                const url = '/api/companies/${company.id}/reports/risk-assessment-download-pdf?inline=1&limit=all&level=' + lvl + (isDuplex ? '&duplex=1' : '');
                await printPdfViaFreshFrame(url, function () {
                    closeSplitPrintModal();
                });
            } catch (err) {
                if (statusEl) statusEl.innerHTML = '❌ Hata: ' + err.message;
            }
        }

        function applyFilters() {
            const lvl = document.getElementById('filterLevel').value;
            const url = new URL(window.location.href);
            url.searchParams.set('level', lvl);
            url.searchParams.set('limit', 'all');
            url.searchParams.set('page', '1');
            window.location.href = url.toString();
        }



        function goToPage(p) {

            const url = new URL(window.location.href);

            url.searchParams.set('page', p);

            window.location.href = url.toString();

        }



        function printAllRisks() {

            if (confirm('Dikkat: Tüm ${stats.total} madde (~350 sayfa) yüklenecektir. Bu işlem bilgisayarınızın hızına bağlı olarak birkaç saniye sürebilir. Devam etmek istiyor musunuz?')) {

                const url = new URL(window.location.href);

                url.searchParams.set('limit', 'all');

                url.searchParams.set('print', '1');

                window.location.href = url.toString();

            }

        }



        ${autoPrint ? `

        window.addEventListener('load', function() {

            setTimeout(function() {

                window.print();

            }, 600);

        });

        ` : ''}

    </script>

</body>

</html>`;



        res.send(fullRiskHtml);

    } catch (err) {

        res.status(500).send('Hata: ' + err.message);

    }

});



// AYRI PROSEDÜR RAPORU (Kullanıcı ayrı ilgileneceğini belirttiği için bağımsız endpoint olarak tutuldu)


// REUSABLE DOCUMENT PLACEHOLDER REPLACER (ALL EXCEL FORMULAS & FIELDS)
function replaceDocumentPlaceholders(content, company, db) {
    if (!content) return '';
    const dateStr = (company.revision_date && String(company.revision_date).trim())
        ? String(company.revision_date).trim()
        : (company.rd_realization_date || company.contract_date || new Date().toLocaleDateString('tr-TR'));
    const adepTrainingDate = company.adep_training_date || dateStr;
    const rdTeamDate = company.rd_team_assignment_date || dateStr;
    const rdTrainingDate = company.rd_training_date || dateStr;
    const ctAssignmentDate = company.ct_assignment_date || dateStr;
    const emergencyTeamsDate = company.emergency_teams_assignment_date || dateStr;
    
    // Formula for validity (ANA BİLGİ GİRİŞİ L43): Çok Tehlikeli = +2 yrs, Tehlikeli = +4 yrs, Az Tehlikeli = +6 yrs
    let validityYears = 6;
    const hz = (company.hazard_class || '').toUpperCase();
    if (hz.includes('ÇOK') || hz.includes('COK')) validityYears = 2;
    else if (hz.includes('TEHLİKELİ') || hz.includes('TEHLIKELI')) validityYears = 4;
    
    const parts = dateStr.split('.');
    const autoExpiry = parts.length === 3 ? `${parts[0]}.${parts[1]}.${parseInt(parts[2]) + validityYears}` : '20.10.2028';
    const validityStr = company.rd_validity_date || autoExpiry;

    // Revision cascade formula (ANA BİLGİ GİRİŞİ R12 & S12 / P43)
    let revNo = company.revision_no || '00';
    if (!company.revision_no) {
        if ((company.revision_02_date || '').trim()) revNo = '02';
        else if ((company.revision_01_date || '').trim()) revNo = '01';
    }

    const addressStr = company.address_santiye || company.address_merkez || '-';
    const employerName = company.employer_name || company.name || 'İşveren Yetkilisi';

    // OSGB Uzman & Hekim Otomatik Sertifika Eşleştirme (ANA BİLGİ GİRİŞİ P1:S7 -> A14 & I14)
    const SPEC_CERT_MAP = {
        'Soner KAYA': 'İGU-32291',
        'Refi Adnan ŞIKCA': 'İGU-114734',
        'Saliha Vildan DOĞAN': 'İGU-306003',
        'Nurten HIDIROĞLU': 'İGU-61173',
        'Fatih ÖZTÜRK': 'İGU-414877',
        'Turgut AYHAN': 'İGU-278389'
    };
    const DOC_CERT_MAP = {
        'Metin EKİCİ': 'İH-272540',
        'Enis Behiç ŞIKCA': 'İH-101008',
        'Leyla Tekşan ÖZALP': 'İH-250649',
        'Çetin ALTUNTAŞ': 'İH-186520',
        'Çetin TURAN': 'İH-123969',
        'Tarık KARACA': 'İH-258882',
        'Tülay Şener ÖZVATAN': 'İH-428054'
    };

    const specialistName = (company.specialist_name || '').trim();
    const mappedSpecCert = specialistName ? SPEC_CERT_MAP[specialistName] : '';
    const specCertRaw = (company.specialist_cert_no || mappedSpecCert || '').trim();
    let specialistCert = specCertRaw;
    if (specCertRaw && !specCertRaw.toLowerCase().includes('belge') && !specCertRaw.toLowerCase().includes('sertifika')) {
        if (specCertRaw.toUpperCase().startsWith('İGU') || specCertRaw.toUpperCase().startsWith('IGU')) {
            specialistCert = `Belge No: ${specCertRaw}`;
        } else {
            specialistCert = `İGU Belge No: ${specCertRaw}`;
        }
    }
    
    const doctorName = (company.doctor_name || '').trim();
    const mappedDocCert = doctorName ? DOC_CERT_MAP[doctorName] : '';
    const docCertRaw = (company.doctor_cert_no || mappedDocCert || '').trim();
    let doctorCert = docCertRaw;
    if (docCertRaw && !docCertRaw.toLowerCase().includes('belge') && !docCertRaw.toLowerCase().includes('sertifika')) {
        if (docCertRaw.toUpperCase().startsWith('İH') || docCertRaw.toUpperCase().startsWith('IH')) {
            doctorCert = `Belge No: ${docCertRaw}`;
        } else {
            doctorCert = `İH Belge No: ${docCertRaw}`;
        }
    }
    const knowledgeableWorker = (company.knowledgeable_worker || '').trim();
    
    const osgbName = (company.osgb_name || '').trim();
    const phoneStr = (company.phone && company.phone !== '0') ? company.phone : '';
    const emailStr = (company.email && company.email !== '0') ? company.email : '';
    const hazardClass = company.hazard_class || 'Çok Tehlikeli';
    const specialistPhone = (company.specialist_phone || '').trim();
    const doctorPhone = (company.doctor_phone || '').trim();

    const emps = db.prepare("SELECT name_surname, job_title, emergency_role, is_representative FROM employees WHERE company_id=? ORDER BY row_order ASC").all(company.id);
    const empCount = parseInt(company.employee_count_total) || (emps.length > 0 ? emps.length : 0);
    const activityStr = (company.workplace_type || '').trim();

    // Firma Faaliyet & Çevre İşyerleri Paragrafı (ANA BİLGİ GİRİŞİ A46, P47, Q47, A48 -> 3.0!A301)
    const defaultExcelSurr = 'Burada mevcut acil durumlar dışında dışarıdan gelebilecek herhangi bir acildurum gerektirecek tehlikeler yoktur.Kayma, takılma, düşme ve trafik kazası için ilk yardımcı personel, acil durum ekibi ile kişiye olay yerinde müdahalede bulunmalı.aynı zamanda ileri tıbbi müdahale ve tedavi için 112 sağlık ekipleri ile iletişime geçilmelidir.';
    const surroundingsStr = (company.surroundings_notes || '').trim() || defaultExcelSurr;
    let companyActivityAndSurroundings = '';
    if (company.name) {
        if (activityStr) {
            companyActivityAndSurroundings = `${company.name} firması, ${activityStr} konusunda faaliyet göstermektedir. ${surroundingsStr}`;
        } else {
            companyActivityAndSurroundings = `${company.name} firması. ${surroundingsStr}`;
        }
    }

    // Representatives (Satır 40)
    const rep1 = String(company.rep1_name || company.employee_rep || (emps[0] ? emps[0].name_surname : '')).trim();
    const rep2 = empCount > 50 ? String(company.rep2_name || '').trim() : '';
    const rep3 = empCount > 100 ? String(company.rep3_name || '').trim() : '';
    const rep4 = empCount > 500 ? String(company.rep4_name || '').trim() : '';

    // Acil Durum Ekipler Lideri (ANA BİLGİ GİRİŞİ B50, C50 -> 3.0!I43, N43, I111)
    // Formula: =IF('ANA BİLGİ GİRİŞİ'!$B$50="", 'ANA BİLGİ GİRİŞİ'!D$40, 'ANA BİLGİ GİRİŞİ'!$B$50)
    const teamLeader = String(company.emergency_team_leader || '').trim() || rep1;
    const teamLeaderPhone = String(company.emergency_team_leader_phone || '').trim() || String(company.rep1_phone || '').trim();

    // Emergency team leaders & members (M1..M6)
    const ilkyardimLeader = String(company.emergency_ilkyardim_leader || '').trim();
    const ilkyardimM = [1, 2, 3, 4, 5, 6].map(i => String(company[`emergency_ilkyardim_member${i}`] || '').trim());

    const yanginLeader = String(company.emergency_sondurme_leader || '').trim();
    const yanginM = [1, 2, 3, 4, 5, 6].map(i => String(company[`emergency_sondurme_member${i}`] || '').trim());

    const kurtarmaLeader = String(company.emergency_kurtarma_leader || '').trim();
    const kurtarmaM = [1, 2, 3, 4, 5, 6].map(i => String(company[`emergency_kurtarma_member${i}`] || '').trim());

    // Koruma vs Destek Elemanı (Formula 3.0!A57, A59, A124, A126: <= 10 ise Destek Elemanı)
    let korumaHeaderTitle = 'KORUMA EKİBİ';
    let korumaTitle = 'Koruma Ekibi Ekip<br>Lideri';
    let korumaRoleTitle = 'Ekip Lideri';
    let korumaLeader = String(company.emergency_koruma_leader || '').trim();
    let korumaM = [1, 2, 3, 4, 5, 6].map(i => String(company[`emergency_koruma_member${i}`] || '').trim());

    if (empCount <= 10) {
        korumaHeaderTitle = 'DESTEK ELEMANI (<10 Kişi; Söndürme, Arama-Kurtarma-Tahliye, Koruma)';
        korumaTitle = 'Destek Elemanı';
        korumaRoleTitle = 'Destek Elemanı';
        korumaLeader = String(company.emergency_koruma_leader || company.support_staff || '').trim();
        korumaM = ['', '', '', '', '', ''];
    }

    const haberLeader = String(company.emergency_haberlesme_leader || '').trim();
    const kimyaLeader = String(company.emergency_kimyasal_leader || '').trim();

    let res = content
        .replace(/\{\{COMPANY_NAME\}\}/g, company.name || '')
        .replace(/\{\{OSGB_NAME\}\}/g, osgbName)
        .replace(/\{\{DATE\}\}/g, dateStr)
        .replace(/\{\{ADEP_TRAINING_DATE\}\}/g, adepTrainingDate)
        .replace(/\{\{RD_TEAM_DATE\}\}/g, rdTeamDate)
        .replace(/\{\{RD_TRAINING_DATE\}\}/g, rdTrainingDate)
        .replace(/\{\{CT_ASSIGNMENT_DATE\}\}/g, ctAssignmentDate)
        .replace(/\{\{EMERGENCY_TEAMS_DATE\}\}/g, emergencyTeamsDate)
        .replace(/\{\{REV_NO\}\}/g, revNo)
        .replace(/\{\{EXPIRY_DATE\}\}/g, validityStr)
        .replace(/\{\{HAZARD_CLASS\}\}/g, hazardClass)
        .replace(/\{\{DANGER_CLASS\}\}/g, hazardClass)
        .replace(/\{\{EMP_COUNT\}\}/g, empCount)
        .replace(/\{\{EMPLOYEE_COUNT\}\}/g, empCount)
        .replace(/\{\{SPECIALIST_NAME\}\}/g, specialistName)
        .replace(/\{\{SPECIALIST_CERT\}\}/g, specialistCert)
        .replace(/\{\{SPECIALIST_CERT_RAW\}\}/g, specCertRaw)
        .replace(/\{\{SPECIALIST_PHONE\}\}/g, specialistPhone)
        .replace(/\{\{DOCTOR_NAME\}\}/g, doctorName)
        .replace(/\{\{DOCTOR_CERT\}\}/g, doctorCert)
        .replace(/\{\{DOCTOR_CERT_RAW\}\}/g, docCertRaw)
        .replace(/\{\{DOCTOR_PHONE\}\}/g, doctorPhone)
        .replace(/\{\{COMPANY_NACE\}\}/g, company.nace_code || '')
        .replace(/\{\{NACE_CODE\}\}/g, company.nace_code || '')
        .replace(/\{\{ACTIVITY\}\}/g, activityStr)
        .replace(/\{\{SECTOR\}\}/g, activityStr)
        .replace(/\{\{COMPANY_ACTIVITY_AND_SURROUNDINGS\}\}/g, companyActivityAndSurroundings)
        .replace(/\{\{SURROUNDINGS_NOTES\}\}/g, surroundingsStr)
        .replace(/\{\{COMPANY_SGK\}\}/g, company.sgk_sicil_no || '')
        .replace(/\{\{SGK_NO\}\}/g, company.sgk_sicil_no || '')
        .replace(/\{\{COMPANY_ADDRESS\}\}/g, addressStr)
        .replace(/\{\{COMPANY_PHONE\}\}/g, phoneStr)
        .replace(/\{\{COMPANY_EMAIL\}\}/g, emailStr)
        .replace(/\{\{EMPLOYER_NAME\}\}/g, employerName)
        .replace(/\{\{REP_LEADER\}\}/g, rep1)
        .replace(/\{\{REP_1\}\}/g, rep1)
        .replace(/\{\{REP_2\}\}/g, rep2)
        .replace(/\{\{REP_3\}\}/g, rep3)
        .replace(/\{\{REP_4\}\}/g, rep4)
        .replace(/\{\{REP_1_ROLE\}\}/g, rep1 ? 'Çalışan Temsilcisi' : '')
        .replace(/\{\{REP_2_ROLE\}\}/g, rep2 ? 'Çalışan Temsilcisi' : '')
        .replace(/\{\{REP_3_ROLE\}\}/g, rep3 ? 'Çalışan Temsilcisi' : '')
        .replace(/\{\{REP_1_IMZA\}\}/g, rep1 ? 'İMZA' : '')
        .replace(/\{\{REP_2_IMZA\}\}/g, rep2 ? 'İMZA' : '')
        .replace(/\{\{REP_3_IMZA\}\}/g, rep3 ? 'İMZA' : '')
        .replace(/\{\{REP_MEMBER_1\}\}/g, rep2)
        .replace(/\{\{REP_MEMBER_2\}\}/g, rep3)
        .replace(/\{\{REP_MEMBER_3\}\}/g, rep4)
        .replace(/\{\{REP_NAME\}\}/g, rep1)
        .replace(/\{\{REP_PHONE_1\}\}/g, rep1 ? (company.rep1_phone || '') : '')
        .replace(/\{\{REP_PHONE_2\}\}/g, rep2 ? (company.rep2_phone || '') : '')
        .replace(/\{\{REP_PHONE_3\}\}/g, rep3 ? (company.rep3_phone || '') : '')
        .replace(/\{\{TEAM_LEADER\}\}/g, teamLeader)
        .replace(/\{\{TEAM_LEADER_PHONE\}\}/g, teamLeader ? teamLeaderPhone : '')
        .replace(/\{\{TEAM_LEADER_ROLE\}\}/g, teamLeader ? 'Ekipler Lideri' : '')
        .replace(/\{\{TEAM_LEADER_IMZA\}\}/g, teamLeader ? 'İMZA' : '')
        .replace(/\{\{DESTEK_ELEMANI\}\}/g, korumaLeader)
        .replace(/\{\{KORUMA_HEADER_TITLE\}\}/g, korumaHeaderTitle)
        .replace(/\{\{KORUMA_TITLE\}\}/g, korumaTitle)
        .replace(/\{\{KORUMA_LEADER\}\}/g, korumaLeader)
        .replace(/\{\{KORUMA_LEADER_ROLE\}\}/g, korumaLeader ? korumaRoleTitle : '')
        .replace(/\{\{KORUMA_LEADER_IMZA\}\}/g, korumaLeader ? 'İMZA' : '')
        .replace(/\{\{KORUMA_PHONE_LEADER\}\}/g, korumaLeader ? (company.emergency_koruma_phone || '') : '')
        .replace(/\{\{ILKYARDIM_LEADER\}\}/g, ilkyardimLeader)
        .replace(/\{\{ILKYARDIM_LEADER_ROLE\}\}/g, ilkyardimLeader ? 'Ekip Lideri' : '')
        .replace(/\{\{ILKYARDIM_LEADER_IMZA\}\}/g, ilkyardimLeader ? 'İMZA' : '')
        .replace(/\{\{ILKYARDIM_PHONE_LEADER\}\}/g, ilkyardimLeader ? (company.emergency_ilkyardim_phone || '') : '')
        .replace(/\{\{YANGIN_LEADER\}\}/g, yanginLeader)
        .replace(/\{\{YANGIN_LEADER_ROLE\}\}/g, yanginLeader ? 'Ekip Lideri' : '')
        .replace(/\{\{YANGIN_LEADER_IMZA\}\}/g, yanginLeader ? 'İMZA' : '')
        .replace(/\{\{YANGIN_PHONE_LEADER\}\}/g, yanginLeader ? (company.emergency_sondurme_phone || '') : '')
        .replace(/\{\{KURTARMA_LEADER\}\}/g, kurtarmaLeader)
        .replace(/\{\{KURTARMA_LEADER_ROLE\}\}/g, kurtarmaLeader ? 'Ekip Lideri' : '')
        .replace(/\{\{KURTARMA_LEADER_IMZA\}\}/g, kurtarmaLeader ? 'İMZA' : '')
        .replace(/\{\{KURTARMA_PHONE_LEADER\}\}/g, kurtarmaLeader ? (company.emergency_kurtarma_phone || '') : '')
        .replace(/\{\{HABER_LEADER\}\}/g, haberLeader)
        .replace(/\{\{HABER_LEADER_ROLE\}\}/g, haberLeader ? 'Ekip Lideri' : '')
        .replace(/\{\{HABER_LEADER_IMZA\}\}/g, haberLeader ? 'İMZA' : '')
        .replace(/\{\{HABER_PHONE_LEADER\}\}/g, haberLeader ? (company.emergency_haberlesme_phone || '') : '')
        .replace(/\{\{KIMYA_LEADER\}\}/g, kimyaLeader)
        .replace(/\{\{KIMYA_LEADER_ROLE\}\}/g, kimyaLeader ? 'Ekip Lideri' : '')
        .replace(/\{\{KIMYA_LEADER_IMZA\}\}/g, kimyaLeader ? 'İMZA' : '')
        .replace(/\{\{KIMYA_PHONE_LEADER\}\}/g, kimyaLeader ? (company.emergency_kimyasal_phone || '') : '');

    for (let i = 1; i <= 6; i++) {
        const km = korumaM[i - 1] || '';
        const im = ilkyardimM[i - 1] || '';
        const ym = yanginM[i - 1] || '';
        const krm = kurtarmaM[i - 1] || '';

        res = res
            .replace(new RegExp(`\\{\\{KORUMA_MEMBER_${i}\\}\\}`, 'g'), km)
            .replace(new RegExp(`\\{\\{KORUMA_M${i}\\}\\}`, 'g'), km)
            .replace(new RegExp(`\\{\\{KORUMA_M${i}_ROLE\\}\\}`, 'g'), km ? 'Ekip Üyesi' : '')
            .replace(new RegExp(`\\{\\{KORUMA_M${i}_IMZA\\}\\}`, 'g'), km ? 'İMZA' : '')
            .replace(new RegExp(`\\{\\{ILKYARDIM_MEMBER_${i}\\}\\}`, 'g'), im)
            .replace(new RegExp(`\\{\\{ILKYARDIM_M${i}\\}\\}`, 'g'), im)
            .replace(new RegExp(`\\{\\{ILKYARDIM_M${i}_ROLE\\}\\}`, 'g'), im ? 'Ekip Üyesi' : '')
            .replace(new RegExp(`\\{\\{ILKYARDIM_M${i}_IMZA\\}\\}`, 'g'), im ? 'İMZA' : '')
            .replace(new RegExp(`\\{\\{YANGIN_MEMBER_${i}\\}\\}`, 'g'), ym)
            .replace(new RegExp(`\\{\\{YANGIN_M${i}\\}\\}`, 'g'), ym)
            .replace(new RegExp(`\\{\\{YANGIN_M${i}_ROLE\\}\\}`, 'g'), ym ? 'Ekip Üyesi' : '')
            .replace(new RegExp(`\\{\\{YANGIN_M${i}_IMZA\\}\\}`, 'g'), ym ? 'İMZA' : '')
            .replace(new RegExp(`\\{\\{KURTARMA_MEMBER_${i}\\}\\}`, 'g'), krm)
            .replace(new RegExp(`\\{\\{KURTARMA_M${i}\\}\\}`, 'g'), krm)
            .replace(new RegExp(`\\{\\{KURTARMA_M${i}_ROLE\\}\\}`, 'g'), krm ? 'Ekip Üyesi' : '')
            .replace(new RegExp(`\\{\\{KURTARMA_M${i}_IMZA\\}\\}`, 'g'), krm ? 'İMZA' : '')
            .replace(new RegExp(`\\{\\{KORUMA_PHONE_${i}\\}\\}`, 'g'), '')
            .replace(new RegExp(`\\{\\{ILKYARDIM_PHONE_${i}\\}\\}`, 'g'), '')
            .replace(new RegExp(`\\{\\{YANGIN_PHONE_${i}\\}\\}`, 'g'), '')
            .replace(new RegExp(`\\{\\{KURTARMA_PHONE_${i}\\}\\}`, 'g'), '')
            .replace(new RegExp(`\\{\\{HABER_MEMBER_${i}\\}\\}`, 'g'), '')
            .replace(new RegExp(`\\{\\{HABER_PHONE_${i}\\}\\}`, 'g'), '')
            .replace(new RegExp(`\\{\\{KIMYA_MEMBER_${i}\\}\\}`, 'g'), '')
            .replace(new RegExp(`\\{\\{KIMYA_PHONE_${i}\\}\\}`, 'g'), '');
    }

    // Risk Değerlendirmesinin Yapılması / Yenilenmesi Nedenleri Tablosu (Yönetmelik Madde 12)
    const reasonDefs = [
        { id: '1', text: 'İşyerinin taşınması veya binalarda değişiklik yapılması' },
        { id: '2', text: 'İşyerinde uygulanan teknoloji, kullanılan madde ve ekipmanlarda değişiklikler meydana gelmesi' },
        { id: '3', text: 'Üretim yönteminde değişiklikler olması' },
        { id: '4', text: 'İş kazası, meslek hastalığı veya ramak kala olay meydana gelmesi' },
        { id: '5', text: 'Çalışma ortamına ait sınır değerlere ilişkin bir mevzuat değişikliği olması' },
        { id: '6', text: 'Çalışma ortamı ölçümü ve sağlık gözetim sonuçlarına göre gerekli görülmesi' },
        { id: '7', text: 'İşyeri dışından kaynaklanan ve işyerini etkileyebilecek yeni bir tehlikenin ortaya çıkması' },
        { id: '8', text: 'Daha önce Risk Değerlendirmesinin Yapılmamış olması' },
        { id: '9', text: 'Risk Analizi Geçerlilik Tarihinin Sona Ermesi' },
        { id: '10', text: 'İşyeri Teftişi Sonrası' }
    ];

    const selectedReasonIds = (company.risk_reasons || '8').split(',').map(s => s.trim()).filter(Boolean);

    let reasonsTableHtml = `
  <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #000; font-family: Arial, sans-serif; font-size: 6.8pt; margin-top: 2mm; margin-bottom: 2mm;">
    <thead>
      <tr style="background: #e2e8f0; font-weight: bold; text-align: center; height: 5mm;">
        <th colspan="3" style="border: 1px solid #000; padding: 2px 4px; font-size: 7.2pt; text-transform: uppercase; letter-spacing: 0.3px;">
          RİSK DEĞERLENDİRMESİNİN YAPILMASI / YENİLENMESİNİN NEDENLERİ (YÖNETMELİK MD. 12)
        </th>
      </tr>
      <tr style="background: #f1f5f9; font-weight: bold; font-size: 6.5pt; text-align: center; height: 4.2mm;">
        <th style="width: 26px; border: 1px solid #000; padding: 1px 2px;">NO</th>
        <th style="border: 1px solid #000; padding: 1px 4px; text-align: left;">RİSK DEĞERLENDİRMESİ GEREKÇESİ / NEDENİ</th>
        <th style="width: 48px; border: 1px solid #000; padding: 1px 2px;">DURUM</th>
      </tr>
    </thead>
    <tbody>
`;

    reasonDefs.forEach(item => {
        const isChecked = selectedReasonIds.includes(item.id);
        const rowBg = isChecked ? 'background: #fefce8;' : '';
        const textStyle = isChecked ? 'font-weight: bold; color: #000;' : 'color: #334155;';
        const statusHtml = isChecked 
            ? '<span style="font-weight: 900; font-size: 8.5pt; color: #15803d; line-height: 1;">&#10004;</span>' 
            : '<span style="color: #cbd5e1; font-size: 7pt;">&mdash;</span>';

        reasonsTableHtml += `
      <tr style="height: 3.6mm; ${rowBg}">
        <td style="border: 1px solid #000; text-align: center; font-weight: bold; padding: 1px;">${item.id}</td>
        <td style="border: 1px solid #000; padding: 1px 4px; ${textStyle}">${item.text}</td>
        <td style="border: 1px solid #000; text-align: center; padding: 1px;">${statusHtml}</td>
      </tr>`;
    });

    reasonsTableHtml += `
    </tbody>
  </table>
`;

    res = res.replace(/\{\{RISK_REASONS_TABLE\}\}/g, reasonsTableHtml);

    // =========================================================================
    // RİSK ANALİZİ VE DEĞERLENDİRMESİ EKİP ATAMA TABLOSU (EXCEL 4.0 R49:R88 BİREBİR)
    // =========================================================================
    const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rep5 = empCount > 1000 ? String(company.rep5_name || '').trim() : '';

    const personCells = (name, role, cert) => {
        const cleanName = String(name || '').trim();
        const cleanCert = String(cert || '').trim();
        if (!cleanName) {
            return `
        <td style="border: 1px solid #000; padding: 1px 3px; vertical-align: middle;">&nbsp;</td>
        <td style="border: 1px solid #000; padding: 1px; vertical-align: middle;">&nbsp;</td>`;
        }
        return `
        <td style="border: 1px solid #000; padding: 1px 3px; vertical-align: middle; line-height: 1.15;">
          <div style="font-weight: 700; font-size: 7.2pt; color: #000;">${escHtml(cleanName)}</div>
          ${cleanCert ? `<div style="font-size: 6pt; color: #333; font-weight: 400;">${escHtml(cleanCert)}</div>` : ''}
          <div style="font-size: 6.5pt; color: #111; border-top: 0.5px dotted #cbd5e1; margin-top: 1px; padding-top: 1px;">${escHtml(role)}</div>
        </td>
        <td style="border: 1px solid #000; padding: 1px; vertical-align: middle; font-size: 6.5pt; color: #555; font-weight: 600;">İMZA</td>`;
    };

    const verticalRedCell = (label, rowSpan) => `
      <td rowspan="${rowSpan}" style="width: 4.5%; background: #dc2626; color: #fff; font-weight: 800; font-size: 7.2pt; border: 1px solid #000; padding: 2px 1px; text-align: center; vertical-align: middle; letter-spacing: 0.2px;">
        <div style="writing-mode: vertical-rl; transform: rotate(180deg); margin: 0 auto; white-space: nowrap;">${escHtml(label)}</div>
      </td>`;

    const korumaLeaderRoleExcel = empCount <= 10 ? 'Destek Elemanı' : 'Koruma Ekibi Ekip Lideri';

    let ekipAtamaTableHtml = `
  <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #000; text-align: center; font-family: Arial, sans-serif; table-layout: fixed;">
    <colgroup>
      <col style="width: 4.5%;">
      <col style="width: 32.5%;">
      <col style="width: 13%;">
      <col style="width: 32.5%;">
      <col style="width: 13%;">
      <col style="width: 4.5%;">
    </colgroup>
    <!-- Başlık Satırı (Excel R49:R50) -->
    <tr style="height: 6.5mm; background: #e5e7eb; font-weight: 900; font-size: 9.5pt;">
      <td style="border: 1px solid #000; background: #e5e7eb;"></td>
      <td colspan="4" style="border: 1px solid #000; letter-spacing: 0.5px;">Adı Soyadı &nbsp;&nbsp;/&nbsp;&nbsp; Görevi &nbsp;&nbsp;/&nbsp;&nbsp; İmza</td>
      <td style="border: 1px solid #000; background: #e5e7eb;"></td>
    </tr>

    <!-- İş Güvenliği Uzmanı & İşyeri Hekimi (Excel R51:R52) -->
    <tr style="height: 11.5mm;">
      <td style="border: 1px solid #000; background: #f8fafc;"></td>
      ${personCells(specialistName, 'İş Güvenliği Uzmanı', specialistCert)}
      ${personCells(doctorName, 'İş yeri Hekimi', doctorCert)}
      <td style="border: 1px solid #000; background: #f8fafc;"></td>
    </tr>

    <!-- ÇALIŞAN TEMSİLCİLERİ (Excel R53:R58 - 3 satır çift sütun) -->
    <tr style="height: 9.5mm;">
      ${verticalRedCell('ÇALIŞAN TEMSİLCİLERİ', 3)}
      ${personCells(rep1, 'Çalışan Temsilcisi')}
      ${personCells(rep4, 'Çalışan Temsilcisi')}
      ${verticalRedCell('ÇALIŞAN TEMSİLCİLERİ', 3)}
    </tr>
    <tr style="height: 9.5mm;">
      ${personCells(rep2, 'Çalışan Temsilcisi')}
      ${personCells(rep5, 'Çalışan Temsilcisi')}
    </tr>
    <tr style="height: 9.5mm;">
      ${personCells(rep3, 'Çalışan Temsilcisi')}
      ${personCells('', '')}
    </tr>

    <!-- YANGIN SÖNDÜRME EKİBİ (Sol) & ARAMA-KURTARMA-TAHLİYE EKİBİ (Sağ) (Excel R59:R72 - 7 satır) -->
    <tr style="height: 9.2mm;">
      ${verticalRedCell('Yangın Söndürme Ekibi', 7)}
      ${personCells(yanginLeader, 'Yangın Söndürme Ekibi Ekip Lideri')}
      ${personCells(kurtarmaLeader, 'Arama-Kurtarma-Tahliye Ekibi Ekip Lideri')}
      ${verticalRedCell('Arama-Kurtarma-Tahliye Ekibi', 7)}
    </tr>
    ${[0, 1, 2, 3, 4, 5].map(idx => `
    <tr style="height: 9.2mm;">
      ${personCells(yanginM[idx], 'Yangın Söndürme Ekibi Ekip Üyesi')}
      ${personCells(kurtarmaM[idx], 'Arama-Kurtarma-Tahliye Ekibi Ekip Üyesi')}
    </tr>`).join('')}

    <!-- KORUMA DESTEK EKİBİ (Sol) & İLKYARDIM DESTEK EKİBİ (Sağ) (Excel R73:R86 - 7 satır) -->
    <tr style="height: 9.2mm;">
      ${verticalRedCell('Koruma Destek Ekibi', 7)}
      ${personCells(korumaLeader, korumaLeaderRoleExcel)}
      ${personCells(ilkyardimLeader, 'İlkyardım Ekibi Ekip Lideri')}
      ${verticalRedCell('İlkyardım Destek Ekibi', 7)}
    </tr>
    ${[0, 1, 2, 3, 4, 5].map(idx => `
    <tr style="height: 9.2mm;">
      ${personCells(korumaM[idx], 'Koruma Ekibi Ekip Üyesi')}
      ${personCells(ilkyardimM[idx], 'İlkyardım Ekibi Ekip Üyesi')}
    </tr>`).join('')}

    <!-- ALT TEBLİĞ EDEN İŞVEREN ONAY SATIRI (Excel R87:R88) -->
    <tr style="height: 13mm;">
      <td colspan="3" style="border: 1px solid #000; padding: 3px 6px; font-size: 7.3pt; line-height: 1.25; vertical-align: middle;">
        <div style="font-weight: 700; text-transform: uppercase;">${escHtml(company.name || '')}</div>
        <div>Tebliğ Eden</div>
        <div style="font-style: italic;">İşveren / İşveren Vekili</div>
      </td>
      <td style="border: 1px solid #000; font-weight: 800; font-size: 9pt; padding: 3px; vertical-align: middle;">
        ${escHtml(employerName)}
      </td>
      <td colspan="2" style="border: 1px solid #000; font-size: 7.5pt; color: #555; font-weight: 600; vertical-align: middle;">
        ${employerName ? 'İMZA' : ''}
      </td>
    </tr>
  </table>`;

    res = res.replace(/\{\{RD_EKIP_ATAMA_TABLE\}\}/g, ekipAtamaTableHtml);

    // Clean any remaining unreplaced placeholders
    res = res.replace(/\{\{[A-Z0-9_]+\}\}/g, '');

    return res;
}
// 1.1 RISK MATRIX REPORT (PURE LANDSCAPE A4)
app.get('/api/companies/:id/reports/risk-matrix', (req, res) => {
    const query = new URLSearchParams(req.query);
    query.set('section', 'matrix');
    res.redirect(`/api/companies/${req.params.id}/reports/risk-assessment?${query.toString()}`);
});

// 1. RISK PROCEDURE REPORT (6 PAGES DİKEY A4)
app.get('/api/companies/:id/reports/risk-procedure', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı');

        const procRow = db.prepare("SELECT content_html FROM risk_report_templates WHERE code='4.0_PROCEDURE'").get();
        if (!procRow) return res.status(404).send('Risk prosedürü şablonu bulunamadı');

        const renderedContent = replaceDocumentPlaceholders(procRow.content_html, company, db);

        const html = `
<!DOCTYPE html>
<html lang="tr">
<head>
    <meta charset="UTF-8">
    <title>Risk Değerlendirmesi Prosedürü (6 Sayfa Dikey) - ${company.name}</title>
    <style>
        @page {
            size: A4 portrait;
            margin: 0 !important;
        }
        * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        body {
            font-family: Arial, "Helvetica Neue", Helvetica, sans-serif;
            margin: 0;
            padding: 0;
            background: #525659;
            color: #000;
        }
        .page-wrapper {
            max-width: 210mm;
            margin: 20px auto;
        }
        .adep-page-portrait {
            width: 210mm;
            height: 297mm;
            max-height: 297mm;
            min-height: 297mm;
            background: #ffffff;
            margin: 0 auto 20px auto;
            padding: 6mm 7mm;
            box-shadow: 0 4px 14px rgba(0,0,0,0.3);
            border: 1px solid #94a3b8;
            page-break-after: always;
            page-break-inside: avoid;
            overflow: hidden;
            position: relative;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
        }
        .no-print-bar {
            position: sticky;
            top: 0;
            z-index: 1000;
            padding: 10px 18px;
            background: #0f172a;
            color: white;
            display: flex;
            justify-content: space-between;
            align-items: center;
            box-shadow: 0 4px 12px rgba(0,0,0,0.25);
        }
        .btn-print {
            padding: 6px 14px;
            background: #dc2626;
            color: white;
            border: none;
            border-radius: 6px;
            font-weight: 700;
            font-size: 12px;
            cursor: pointer;
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        @media print {
            @page {
                size: A4 portrait;
                margin: 7mm 8mm !important;
            }
            html, body {
                width: auto !important;
                height: auto !important;
                margin: 0 !important;
                padding: 0 !important;
                background: #ffffff !important;
            }
            .no-print-bar { display: none !important; }
            .page-wrapper { margin: 0 !important; padding: 0 !important; width: 100% !important; max-width: none !important; }
            * {
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
                box-shadow: none !important;
                text-shadow: none !important;
                filter: none !important;
            }
            .adep-page-portrait {
                margin: 0 !important;
                padding: 0 !important;
                border: none !important;
                box-shadow: none !important;
                width: 100% !important;
                height: 281mm !important;
                max-height: none !important;
                min-height: 281mm !important;
                box-sizing: border-box !important;
                page-break-before: auto !important;
                page-break-after: always !important;
                break-after: page !important;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
                overflow: visible !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
            }
            .adep-page-portrait:last-child {
                page-break-after: avoid !important;
                break-after: avoid !important;
            }
        }
    </style>
</head>
<body>
    <div class="no-print-bar">
        <div style="display: flex; align-items: center; gap: 10px;">
            <span style="font-weight: 800; font-size: 14px;">RİSK DEĞERLENDİRMESİ VE METODOLOJİSİ PROSEDÜRÜ (6 SAYFA DİKEY A4)</span>
            <span style="font-size: 11px; color: #94a3b8;">${company.name}</span>
        </div>
        <div style="display: flex; gap: 8px;">
            <a href="/api/companies/${company.id}/reports/risk-procedure-download-pdf" target="_blank" class="btn-print" style="background: #dc2626;" title="Resmi temiz PDF dosyasını doğrudan indir">
                PDF Olarak İndir
            </a>
            <button onclick="window.print()" class="btn-print" style="background: #2563eb;">
                Yazdır
            </button>
        </div>
    </div>

    <div class="page-wrapper">
        ${renderedContent}
    </div>
    ${req.query.autoprint === '1' ? '<script>window.onload = function() { setTimeout(function() { window.print(); }, 400); };</script>' : ''}
</body>
</html>
        `;
        res.send(html);
    } catch (err) {
        console.error('Risk procedure error:', err);
        res.status(500).send('Hata: ' + err.message);
    }
});

// 2. RISK DEĞERLENDİRME SON SAYFA (HAZIRLAYANLAR - 1 SAYFA YATAY A4)
app.get('/api/companies/:id/reports/risk-son-sayfa', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı');

        const sonSayfaRow = db.prepare("SELECT content_html FROM risk_report_templates WHERE code='4.0_SON_SAYFA'").get();
        if (!sonSayfaRow) return res.status(404).send('Risk son sayfa şablonu bulunamadı');

        const renderedContent = replaceDocumentPlaceholders(sonSayfaRow.content_html, company, db);

        const html = `
<!DOCTYPE html>
<html lang="tr">
<head>
    <meta charset="UTF-8">
    <title>Risk Değerlendirmesi Son Sayfa (1 Sayfa Yatay A4) - ${company.name}</title>
    <style>
        @page {
            size: A4 landscape;
            margin: 0 !important;
        }
        * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        body {
            font-family: Arial, "Helvetica Neue", Helvetica, sans-serif;
            margin: 0;
            padding: 0;
            background: #525659;
            color: #000;
        }
        .page-wrapper {
            max-width: 297mm;
            margin: 20px auto;
        }
        .adep-page-landscape {
            width: 297mm;
            height: 210mm;
            max-height: 210mm;
            min-height: 210mm;
            background: #ffffff;
            margin: 0 auto 20px auto;
            padding: 6mm 7mm;
            box-shadow: 0 4px 14px rgba(0,0,0,0.3);
            border: 1px solid #94a3b8;
            page-break-after: always;
            page-break-inside: avoid;
            overflow: hidden;
            position: relative;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
        }
        .no-print-bar {
            position: sticky;
            top: 0;
            z-index: 1000;
            padding: 10px 18px;
            background: #0f172a;
            color: white;
            display: flex;
            justify-content: space-between;
            align-items: center;
            box-shadow: 0 4px 12px rgba(0,0,0,0.25);
        }
        .btn-print {
            padding: 6px 14px;
            background: #dc2626;
            color: white;
            border: none;
            border-radius: 6px;
            font-weight: 700;
            font-size: 12px;
            cursor: pointer;
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        @media print {
            @page {
                size: A4 landscape;
                margin: 0mm !important;
            }
            html, body {
                width: 297mm !important;
                height: 100% !important;
                margin: 0 !important;
                padding: 0 !important;
                background: #ffffff !important;
            }
            .no-print-bar { display: none !important; }
            .page-wrapper { margin: 0 !important; padding: 0 !important; width: 297mm !important; max-width: 297mm !important; }
            .adep-page-landscape {
                margin: 0 !important;
                padding: 6mm 7mm !important;
                border: none !important;
                box-shadow: none !important;
                width: 297mm !important;
                height: 198mm !important;
                max-height: 200mm !important;
                min-height: 194mm !important;
                page-break-before: auto !important;
                page-break-after: auto !important;
                break-after: auto !important;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
                overflow: hidden !important;
            }
        }
    </style>
</head>
<body>
    <div class="no-print-bar">
        <div style="display: flex; align-items: center; gap: 10px;">
            <span style="font-weight: 800; font-size: 14px;">RİSK DEĞERLENDİRME HAZIRLAYANLAR SON SAYFA (1 SAYFA YATAY A4)</span>
            <span style="font-size: 11px; color: #94a3b8;">${company.name}</span>
        </div>
        <div style="display: flex; gap: 8px;">
            <a href="/api/companies/${company.id}/reports/risk-son-sayfa-download-pdf" target="_blank" class="btn-print" style="background: #dc2626;" title="Resmi temiz yatay PDF dosyasını doğrudan indir">
                PDF Olarak İndir
            </a>
            <button onclick="window.print()" class="btn-print" style="background: #2563eb;">
                Yazdır
            </button>
        </div>
    </div>

    <div class="page-wrapper">
        ${renderedContent}
    </div>
</body>
</html>
        `;
        res.send(html);
    } catch (err) {
        console.error('Risk son sayfa error:', err);
        res.status(500).send('Hata: ' + err.message);
    }
});

app.get('/api/companies/:id/reports/risk-assessment-download-pdf', async (req, res) => {
    try {
        const companyId = req.params.id;
        const limit = req.query.limit || 'all';
        const level = req.query.level || 'ALL';
        const section = (req.query.section || 'all').toLowerCase(); // 'all', 'matrix', 'procedure'
        const isDuplex = req.query.duplex === '1' || req.query.duplex === 'true';
        const isInline = req.query.inline === '1' || req.query.inline === 'true';

        const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı.');

        const timestamp = Date.now();
        const procPdf = path.join(os.tmpdir(), `risk_proc_${companyId}_${timestamp}.pdf`);
        const matrixPdf = path.join(os.tmpdir(), `risk_matrix_${companyId}_${timestamp}.pdf`);
        const mergedPdf = path.join(os.tmpdir(), `risk_analizi_${companyId}_${timestamp}.pdf`);
        const edgePath = runtime.resolveBrowserPath();
        const mergeScript = path.join(ROOT_DIR, 'merge_pdfs.py');

        const procUrl = `http://127.0.0.1:${PORT}/api/companies/${companyId}/reports/risk-procedure`;
        const matrixUrl = `http://127.0.0.1:${PORT}/api/companies/${companyId}/reports/risk-assessment?section=matrix&limit=${limit}&level=${encodeURIComponent(level)}`;

        const renderPart = (url, outFile) => new Promise((resolve, reject) => {
            const args = [
                '--headless',
                '--disable-gpu',
                '--no-first-run',
                '--no-pdf-header-footer',
                '--run-all-compositor-stages-before-draw',
                `--print-to-pdf=${outFile}`,
                url
            ];
            execFile(edgePath, (process.platform === 'win32' ? args : ['--no-sandbox', '--disable-dev-shm-usage', ...args]), { timeout: 45000 }, (error, stdout, stderr) => {
                if (error || !fs.existsSync(outFile)) {
                    return reject(new Error(error ? error.message : stderr));
                }
                resolve(outFile);
            });
        });

        const partsToMerge = [];
        if (section === 'procedure') {
            await renderPart(procUrl, procPdf);
            partsToMerge.push(procPdf);
        } else if (section === 'matrix') {
            await renderPart(matrixUrl, matrixPdf);
            partsToMerge.push(matrixPdf);
        } else {
            // Sequential Edge headless calls prevent Windows profile lock contention
            await renderPart(procUrl, procPdf);
            await renderPart(matrixUrl, matrixPdf);
            partsToMerge.push(procPdf, matrixPdf);
        }

        const mergeArgs = (isDuplex && section === 'all')
            ? [mergeScript, '--duplex', mergedPdf, procPdf, matrixPdf]
            : [mergeScript, mergedPdf, ...partsToMerge];

        await new Promise((resolve, reject) => {
            execFile(runtime.PYTHON_BIN, mergeArgs, {
                timeout: 45000,
                env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }
            }, (err, stdout, stderr) => {
                if (err || !fs.existsSync(mergedPdf)) {
                    return reject(new Error(err ? err.message : stderr));
                }
                resolve();
            });
        });

        const cleanCompName = safeAsciiFilename(company ? company.name : 'Sirket');
        const suffix = isDuplex ? '_ArkaliOnlu' : (section === 'matrix' ? '_Matris' : (section === 'procedure' ? '_Prosedur' : ''));
        const outputFilename = `Risk_Analizi${suffix}_${cleanCompName}.pdf`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `${isInline ? 'inline' : 'attachment'}; filename="${outputFilename}"`);

        const fileStream = fs.createReadStream(mergedPdf);
        fileStream.pipe(res);
        fileStream.on('close', () => {
            setTimeout(() => {
                [procPdf, matrixPdf, mergedPdf].forEach(f => {
                    try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (e) {}
                });
            }, 5000);
        });
    } catch (err) {
        console.error('PDF export error:', err);
        res.status(500).send('PDF oluşturulurken bir hata meydana geldi: ' + err.message);
    }
});



// EXPORT CLEAN OFFICIAL RISK PROCEDURE AS VECTOR PDF


// EXPORT CLEAN OFFICIAL RISK PROCEDURE AS VECTOR PDF (6 PAGES DİKEY A4)
app.get('/api/companies/:id/reports/risk-procedure-download-pdf', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı.');
        
        const timestamp = Date.now();
        const tempPdf = path.join(os.tmpdir(), `risk_prosedur_${companyId}_${timestamp}.pdf`);
        const edgePath = runtime.resolveBrowserPath();
        const reportUrl = `http://localhost:${PORT}/api/companies/${companyId}/reports/risk-procedure`;
        
        const args = [
            '--headless',
            '--no-pdf-header-footer',
            '--run-all-compositor-stages-before-draw',
            `--print-to-pdf=${tempPdf}`,
            reportUrl
        ];
        
        execFile(edgePath, (process.platform === 'win32' ? args : ['--no-sandbox', '--disable-dev-shm-usage', ...args]), { timeout: 40000 }, (error, stdout, stderr) => {
            if (error || !fs.existsSync(tempPdf)) {
                console.error('Procedure PDF export error:', error || stderr);
                return res.status(500).send('Prosedür PDF oluşturulurken hata meydana geldi: ' + (error ? error.message : stderr));
            }
            
            const cleanCompName = safeAsciiFilename(company ? company.name : 'Sirket');
            const outputFilename = `Risk_Proseduru_${cleanCompName}.pdf`;
            
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);
            
            const fileStream = fs.createReadStream(tempPdf);
            fileStream.pipe(res);
            fileStream.on('close', () => {
                setTimeout(() => {
                    try { fs.unlinkSync(tempPdf); } catch (e) {}
                }, 5000);
            });
        });
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});

// EXPORT CLEAN OFFICIAL RISK SON SAYFA AS VECTOR PDF (1 PAGE YATAY A4)
app.get('/api/companies/:id/reports/risk-son-sayfa-download-pdf', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı.');
        
        const timestamp = Date.now();
        const tempPdf = path.join(os.tmpdir(), `risk_son_sayfa_${companyId}_${timestamp}.pdf`);
        const edgePath = runtime.resolveBrowserPath();
        const reportUrl = `http://localhost:${PORT}/api/companies/${companyId}/reports/risk-son-sayfa`;
        
        const args = [
            '--headless',
            '--no-pdf-header-footer',
            '--run-all-compositor-stages-before-draw',
            `--print-to-pdf=${tempPdf}`,
            reportUrl
        ];
        
        execFile(edgePath, (process.platform === 'win32' ? args : ['--no-sandbox', '--disable-dev-shm-usage', ...args]), { timeout: 40000 }, (error, stdout, stderr) => {
            if (error || !fs.existsSync(tempPdf)) {
                console.error('Son sayfa PDF export error:', error || stderr);
                return res.status(500).send('Son sayfa PDF oluşturulurken hata meydana geldi: ' + (error ? error.message : stderr));
            }
            
            const cleanCompName = safeAsciiFilename(company ? company.name : 'Sirket');
            const outputFilename = `Risk_Son_Sayfa_${cleanCompName}.pdf`;
            
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);
            
            const fileStream = fs.createReadStream(tempPdf);
            fileStream.pipe(res);
            fileStream.on('close', () => {
                setTimeout(() => {
                    try { fs.unlinkSync(tempPdf); } catch (e) {}
                }, 5000);
            });
        });
    } catch (err) {
        res.status(500).send('Hata: ' + err.message);
    }
});


// Export Excel: Risk (Non-blocking async execFile)
app.get('/api/companies/:id/export/risk-excel', (req, res) => {
    try {
        const companyId = req.params.id;
        const company = db.prepare('SELECT * FROM companies WHERE id=?').get(companyId);
        if (!company) return res.status(404).send('Firma bulunamadı');

        const cleanCompName = safeAsciiFilename(company ? company.name : 'Sirket');
        const outputFilename = `Risk_Analizi_${cleanCompName}.xlsx`;
        const outputPath = path.join(ROOT_DIR, 'public', outputFilename);
        const pyScript = path.join(ROOT_DIR, 'export_risk_workbook.py');

        // Run python generator asynchronously
        const pyEnv = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
        execFile(runtime.PYTHON_BIN, [pyScript, companyId, outputPath], { timeout: 60000, env: pyEnv }, (error, stdout, stderr) => {
            if (error || !fs.existsSync(outputPath)) {
                console.error('Risk Excel error:', error || stderr);
                return res.status(500).send('Risk Analizi Excel dosyası oluşturulamadı: ' + (error ? error.message : stderr));
            }

            res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

            const stream = fs.createReadStream(outputPath);
            stream.pipe(res);
            stream.on('end', () => {
                setTimeout(() => {
                    try { fs.unlinkSync(outputPath); } catch(e){}
                }, 5000);
            });
        });
    } catch (err) {
        res.status(500).send('Excel oluşturulurken hata: ' + err.message);
    }
});

// ADEP Report: EXACT EXCEL SHEETS RENDERING (A4 DİKEY FORMAT)


    return { replaceDocumentPlaceholders };
}

module.exports = { registerRiskReportRoutes };
