/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
/**
 * office_features.js
 * Frontend logic for the 7 internal OSGB office features:
 * 1. Vacation Mode & Delegated Change Approvals (Tatildeyim Modu)
 * 2. Sector Risk Packages (Author CRUD + Specialist 1-Click Import)
 * 3. Step 3 Pre-Export Mevzuat & Readiness Check
 * 4. Admin Daily & Manual Database Backups
 * 5. Admin Company Ownership Transfer between Specialists
 * 6. Dashboard Validity / Expiry Warnings & Filter
 * 7. One-Click New Revision (Rev. 00 -> Rev. 01)
 */

(function () {
    // Intercept JSON responses that return { queued_for_owner_approval: true }
    const prevFetch = window.fetch.bind(window);
    window.fetch = async function (input, init) {
        const res = await prevFetch(input, init);
        try {
            const ct = res.headers.get('content-type') || '';
            if (res.ok && ct.includes('application/json')) {
                const cloned = res.clone();
                const data = await cloned.json().catch(() => null);
                if (data && data.queued_for_owner_approval) {
                    showOfficeToast('📩 ' + (data.message || 'Değişiklik firmanın asıl uzmanının onayına gönderildi.'));
                }
            }
        } catch (_) {}
        return res;
    };

    function showOfficeToast(msg) {
        let el = document.getElementById('officeFeatureToast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'officeFeatureToast';
            el.className = 'fixed bottom-5 right-5 z-[9999] max-w-md px-4 py-3 rounded-xl bg-amber-600 text-white text-xs font-black shadow-2xl border border-amber-400 transition-opacity duration-300';
            document.body.appendChild(el);
        }
        el.textContent = msg;
        el.style.opacity = '1';
        el.classList.remove('hidden');
        clearTimeout(el._timer);
        el._timer = setTimeout(() => {
            el.style.opacity = '0';
            setTimeout(() => el.classList.add('hidden'), 300);
        }, 4500);
    }

    function esc(s) {
        return String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    // =========================================================================
    // 1. VACATION MODE & PENDING APPROVALS (TATİLDEYİM MODU)
    // =========================================================================
    window.syncVacationUI = function (user) {
        const btn = document.getElementById('btnSidebarVacationMode');
        const badge = document.getElementById('sidebarVacationBadge');
        const label = document.getElementById('sidebarVacationLabel');
        const approvalsSec = document.getElementById('vacationApprovalsSection');

        if (!user || user.role !== 'user') {
            if (btn) btn.classList.add('hidden');
            if (approvalsSec) approvalsSec.classList.add('hidden');
            return;
        }

        if (btn) btn.classList.remove('hidden');
        const onVac = !!user.is_on_vacation;
        if (badge) badge.classList.toggle('hidden', !onVac);
        if (label) {
            label.textContent = onVac ? `Tatilde (${user.vacation_end || ''})` : 'Tatil Modu';
        }
        if (approvalsSec) {
            approvalsSec.classList.toggle('hidden', !onVac);
        }
        const datesEl = document.getElementById('vacationActiveDatesText');
        if (datesEl && onVac) {
            datesEl.textContent = `${user.vacation_start || ''} ➔ ${user.vacation_end || ''}`;
        }
        if (onVac) {
            window.loadVacationPendingChanges();
        }
    };

    window.openVacationModal = function () {
        const u = window.currentUser || {};
        const today = new Date().toISOString().slice(0, 10);
        const startIn = document.getElementById('vacStartInput');
        const endIn = document.getElementById('vacEndInput');
        const statusBox = document.getElementById('vacCurrentStatusBox');
        const btnOff = document.getElementById('btnVacDisable');

        if (startIn) startIn.value = u.vacation_start || today;
        if (endIn) endIn.value = u.vacation_end || today;

        if (u.is_on_vacation) {
            if (statusBox) statusBox.innerHTML = `<strong>Durum:</strong> 🏖️ Tatildeyim Modu <strong>AÇIK</strong> (${esc(u.vacation_start)} – ${esc(u.vacation_end)})`;
            if (btnOff) btnOff.classList.remove('hidden');
        } else {
            if (statusBox) statusBox.innerHTML = `<strong>Durum:</strong> Kapalı (Dosyalarınız sadece size görünür).`;
            if (btnOff) btnOff.classList.add('hidden');
        }
        document.getElementById('vacationModal')?.classList.remove('hidden');
    };

    window.closeVacationModal = function () {
        document.getElementById('vacationModal')?.classList.add('hidden');
    };

    window.submitVacationMode = async function (enable) {
        const startDate = document.getElementById('vacStartInput')?.value || '';
        const endDate = document.getElementById('vacEndInput')?.value || '';
        if (enable && (!startDate || !endDate)) {
            return alert('Lütfen başlangıç ve bitiş tarihlerini seçiniz.');
        }
        try {
            const res = await fetch('/api/auth/vacation', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    is_on_vacation: enable,
                    vacation_start: startDate,
                    vacation_end: endDate
                })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'İşlem başarısız');
            if (window.currentUser) {
                window.currentUser.is_on_vacation = !!data.is_on_vacation;
                window.currentUser.vacation_start = data.vacation_start || '';
                window.currentUser.vacation_end = data.vacation_end || '';
            }
            window.syncVacationUI(window.currentUser);
            window.closeVacationModal();
            alert('✅ ' + data.message);
        } catch (err) {
            alert('❌ ' + err.message);
        }
    };

    window.loadVacationPendingChanges = async function () {
        const container = document.getElementById('vacationPendingListContainer');
        const badge = document.getElementById('vacationPendingCountBadge');
        if (!container) return;
        try {
            const res = await fetch('/api/vacation/pending-changes');
            if (!res.ok) return;
            const data = await res.json();
            const sec = document.getElementById('vacationApprovalsSection');
            if (!data.is_on_vacation) {
                if (sec) sec.classList.add('hidden');
                return;
            }
            const items = data.items || [];
            if (badge) badge.textContent = items.length;
            if (items.length === 0) {
                container.innerHTML = `<div class="p-3 rounded-xl bg-[#111218] border border-[#262a36] text-[11px]">Şu anda vekil uzmanlardan gelen bekleyen değişiklik talebi yok.</div>`;
                return;
            }
            container.innerHTML = items.map(it => `
                <div class="p-3 rounded-xl bg-[#111218] border border-[#262a36] flex items-center justify-between gap-3 flex-wrap">
                    <div class="space-y-0.5">
                        <div class="font-extrabold text-xs">${esc(it.company_name || 'Firma #' + it.company_id)} — <span class="font-normal">${esc(it.summary || it.change_type)}</span></div>
                        <div class="text-[10px]">Vekil Uzman: <strong>${esc(it.requester_name)}</strong> • ${esc(it.created_at || '')}</div>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <button onclick="approveVacationChange(${it.id})" class="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold">Onayla</button>
                        <button onclick="rejectVacationChange(${it.id})" class="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold">Reddet</button>
                    </div>
                </div>
            `).join('');
        } catch (_) {}
    };

    window.approveVacationChange = async function (reqId) {
        try {
            const res = await fetch(`/api/vacation/pending-changes/${reqId}/approve`, { method: 'POST' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Onay hatası');
            showOfficeToast('✅ ' + data.message);
            await window.loadVacationPendingChanges();
            if (typeof loadCompanies === 'function') loadCompanies();
        } catch (err) {
            alert('❌ ' + err.message);
        }
    };

    window.rejectVacationChange = async function (reqId) {
        try {
            const res = await fetch(`/api/vacation/pending-changes/${reqId}/reject`, { method: 'POST' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Red hatası');
            showOfficeToast('Değişiklik talebi reddedildi.');
            await window.loadVacationPendingChanges();
        } catch (err) {
            alert('❌ ' + err.message);
        }
    };


    // =========================================================================
    // 3. STEP 3 READINESS & MEVZUAT CHECK
    // =========================================================================
    window.loadReadinessCheck = async function (compId) {
        const strip = document.getElementById('readinessCheckStrip');
        if (!strip || !compId) return;
        try {
            const res = await fetch(`/api/companies/${compId}/readiness-check`);
            if (!res.ok) return;
            const data = await res.json();
            strip.classList.remove('hidden');
            if (data.ready) {
                strip.className = 'rounded-2xl border border-emerald-500/40 bg-[#0c0d11] p-3 text-xs flex items-center justify-between';
                strip.innerHTML = `<div class="font-bold flex items-center gap-2"><i class="fa-solid fa-circle-check text-emerald-400"></i> <span>Tüm mevzuat bilgileri, ekip kontenjanları ve risk matrisi eksiksiz (${data.risk_count} madde). Baskıya hazır.</span></div>`;
            } else {
                strip.className = 'rounded-2xl border border-amber-500/50 bg-[#0c0d11] p-3.5 text-xs space-y-2';
                const listHtml = (data.issues || []).map(iss => `
                    <div class="flex items-center justify-between gap-2 py-1 border-b border-[#1f222c] last:border-b-0">
                        <span>${iss.severity === 'error' ? '🔴' : '🟡'} ${esc(iss.text)}</span>
                        <button onclick="switchTab('${iss.step}')" class="px-2.5 py-0.5 bg-[#191c24] border border-[#343949] rounded text-[10px] font-bold">
                            ${iss.step === 'risks' ? '2. Adıma Git' : '1. Adıma Git'} ➔
                        </button>
                    </div>
                `).join('');
                strip.innerHTML = `
                    <div class="font-extrabold flex items-center gap-2"><i class="fa-solid fa-triangle-exclamation"></i> <span>Çıktı Öncesi Eksik Kontrolü (${data.issues.length} Uyarı)</span></div>
                    <div>${listHtml}</div>
                `;
            }
        } catch (_) {}
    };

    // =========================================================================
    // 4. ADMIN BACKUPS
    // =========================================================================
    window.loadAdminBackups = async function () {
        if (typeof window.loadSystemOsgbDefaults === 'function') {
            window.loadSystemOsgbDefaults();
        }
        const tbody = document.getElementById('adminBackupsTableBody');
        if (!tbody) return;
        try {
            const res = await fetch('/api/admin/backups');
            if (!res.ok) return;
            const files = await res.json();
            if (!Array.isArray(files) || files.length === 0) {
                tbody.innerHTML = `<tr><td colspan="4" class="p-4 text-center">Henüz yedek dosyası yok.</td></tr>`;
                return;
            }
            tbody.innerHTML = files.map(f => `
                <tr>
                    <td class="p-2.5 font-mono font-bold">${esc(f.filename)}</td>
                    <td class="p-2.5">${new Date(f.created_at).toLocaleString('tr-TR')}</td>
                    <td class="p-2.5 font-mono">${f.size_mb} MB</td>
                    <td class="p-2.5 text-right">
                        <a href="/api/admin/backups/download/${encodeURIComponent(f.filename)}" class="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1">
                            <i class="fa-solid fa-download"></i><span>İndir</span>
                        </a>
                    </td>
                </tr>
            `).join('');
        } catch (_) {}
    };

    window.adminCreateBackupNow = async function () {
        const btn = document.getElementById('btnAdminBackupNow');
        if (btn) btn.disabled = true;
        try {
            const res = await fetch('/api/admin/backups/now', { method: 'POST' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Yedek alınamadı');
            alert('✅ ' + data.message);
            await window.loadAdminBackups();
        } catch (err) {
            alert('❌ ' + err.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    };

    // =========================================================================
    // 5. ADMIN COMPANY OWNERSHIP TRANSFER
    // =========================================================================
    let adminSpecialistUsersCache = [];

    window.loadAdminCompaniesOwnership = async function () {
        const tbody = document.getElementById('adminCompaniesTransferBody');
        if (!tbody) return;
        try {
            const [uRes, cRes] = await Promise.all([
                fetch('/api/admin/users'),
                fetch('/api/admin/companies-ownership')
            ]);
            if (!uRes.ok || !cRes.ok) return;
            const users = await uRes.json();
            const comps = await cRes.json();
            adminSpecialistUsersCache = (users || []).filter(u => u.role === 'user' && u.is_active);

            const opts = `<option value="">Uzman Seçiniz...</option>` +
                adminSpecialistUsersCache.map(u => `<option value="${u.id}">${esc(u.full_name)} (${esc(u.username)})</option>`).join('');
            const fromSel = document.getElementById('adminTransferFromUser');
            const toSel = document.getElementById('adminTransferToUser');
            if (fromSel) fromSel.innerHTML = opts;
            if (toSel) toSel.innerHTML = opts;

            if (!Array.isArray(comps) || comps.length === 0) {
                tbody.innerHTML = `<tr><td colspan="3" class="p-4 text-center">Kayıtlı firma yok.</td></tr>`;
                return;
            }
            tbody.innerHTML = comps.map(c => `
                <tr>
                    <td class="p-2.5 font-bold">${esc(c.name)} <span class="text-[10px] font-mono">(Rev ${esc(c.revision_no || '00')})</span></td>
                    <td class="p-2.5">${esc(c.owner_name || 'Atanmamış')}</td>
                    <td class="p-2.5 text-right whitespace-nowrap">
                        <div class="inline-flex items-center gap-1.5">
                            <select id="trSel_${c.id}" class="rounded px-2 py-1 text-[11px]">${opts}</select>
                            <button onclick="adminTransferSingleCompany(${c.id})" class="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold">Devret</button>
                        </div>
                    </td>
                </tr>
            `).join('');
        } catch (_) {}
    };

    window.adminTransferSingleCompany = async function (companyId) {
        const targetId = document.getElementById(`trSel_${companyId}`)?.value;
        if (!targetId) return alert('Lütfen hedef uzmanı seçiniz.');
        const res = await fetch('/api/admin/companies/transfer', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ company_ids: [companyId], target_user_id: parseInt(targetId, 10) })
        });
        const data = await res.json();
        if (!res.ok) return alert('❌ ' + (data.error || 'Devir başarısız'));
        alert('✅ ' + data.message);
        window.loadAdminCompaniesOwnership();
    };

    window.adminTransferAllFromUser = async function () {
        const fromId = document.getElementById('adminTransferFromUser')?.value;
        const toId = document.getElementById('adminTransferToUser')?.value;
        if (!fromId || !toId) return alert('Lütfen kaynak ve hedef uzmanı seçiniz.');
        if (!confirm('Kaynak uzmanın TÜM firmaları hedef uzmana devredilecek. Onaylıyor musunuz?')) return;
        const res = await fetch('/api/admin/companies/transfer', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ from_user_id: parseInt(fromId, 10), target_user_id: parseInt(toId, 10) })
        });
        const data = await res.json();
        if (!res.ok) return alert('❌ ' + (data.error || 'Devir başarısız'));
        alert('✅ ' + data.message);
        window.loadAdminCompaniesOwnership();
    };

    // =========================================================================
    // 6. VALIDITY / EXPIRY CALCULATION & FILTER
    // =========================================================================
    window.expiringOnlyFilter = false;

    window.getValidityDaysRemaining = function (c) {
        const str = (c && c.rd_validity_date || '').trim();
        if (!str) return null;
        let d = null;
        if (str.includes('.')) {
            const p = str.split('.');
            if (p.length === 3) d = new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));
        } else if (str.includes('-')) {
            const p = str.split('-');
            if (p.length === 3) d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
        }
        if (!d || isNaN(d.getTime())) return null;
        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        return Math.round((d.getTime() - todayStart.getTime()) / 86400000);
    };

    window.toggleExpiringFilter = function () {
        window.expiringOnlyFilter = !window.expiringOnlyFilter;
        const btn = document.getElementById('btnFilterExpiring');
        if (btn) {
            btn.classList.toggle('border-amber-500', window.expiringOnlyFilter);
            btn.classList.toggle('bg-amber-600', window.expiringOnlyFilter);
        }
        if (typeof renderCompanyList === 'function') renderCompanyList();
    };

    // =========================================================================
    // 7. ONE-CLICK NEW REVISION (REV. 00 -> REV. 01)
    // =========================================================================
    window.createCompanyNewRevision = async function (compId, compName, curRev) {
        const nextRev = String((parseInt(String(curRev || '0').replace(/\D/g, ''), 10) || 0) + 1).padStart(2, '0');
        if (!confirm(`"${compName}" için yeni revizyon (Rev. ${nextRev}) oluşturulsun mu?\n\nEski revizyon (Rev. ${curRev || '00'}) silinmeden korunacaktır.`)) return;
        try {
            const res = await fetch(`/api/companies/${compId}/new-revision`, { method: 'POST' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Revizyon oluşturulamadı');
            alert('✅ ' + data.message);
            if (typeof loadCompanies === 'function') await loadCompanies();
        } catch (err) {
            alert('❌ ' + err.message);
        }
    };

    // =========================================================================
    // 8. SYSTEM OSGB SETTINGS (ADMIN EDIT + GLOBAL DEFAULTS)
    // =========================================================================
    window.loadSystemOsgbDefaults = async function () {
        try {
            const res = await fetch('/api/settings/osgb');
            if (!res.ok) return;
            const d = await res.json();
            if (!d || !d.osgb_name) return;
            window.__DEFAULT_OSGB_NAME = d.osgb_name;
            window.__DEFAULT_OSGB_CERT = d.osgb_cert_no || '';

            const admName = document.getElementById('admOsgbName');
            const admCert = document.getElementById('admOsgbCert');
            if (admName) admName.value = d.osgb_name;
            if (admCert) admCert.value = d.osgb_cert_no || '';

            const abName = document.getElementById('abOsgbName');
            const abCert = document.getElementById('abOsgbCert');
            if (abName && !window.currentEditingCompanyId) abName.value = d.osgb_name;
            if (abCert && !window.currentEditingCompanyId) abCert.value = d.osgb_cert_no || '';

            const banner = document.getElementById('abOsgbBannerText');
            if (banner) {
                const certPart = d.osgb_cert_no ? ` (${escapeHtml(d.osgb_cert_no)})` : '';
                banner.innerHTML = `<strong>Yetkili OSGB:</strong> ${escapeHtml(d.osgb_name)}${certPart}`;
            }
        } catch (_) {}
    };

    window.adminSaveOsgbSettings = async function () {
        const osgb_name = (document.getElementById('admOsgbName')?.value || '').trim();
        const osgb_cert_no = (document.getElementById('admOsgbCert')?.value || '').trim();
        const apply_to_existing = !!document.getElementById('admOsgbApplyAll')?.checked;
        if (!osgb_name) return alert('Lütfen OSGB firma ünvanını giriniz.');

        const btn = document.getElementById('btnAdminSaveOsgb');
        const origHtml = btn ? btn.innerHTML : '';
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Kaydediliyor...</span>'; }
        try {
            const res = await fetch('/api/admin/settings/osgb', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ osgb_name, osgb_cert_no, apply_to_existing })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'OSGB bilgisi kaydedilemedi');
            alert('✅ ' + data.message);
            await window.loadSystemOsgbDefaults();
            if (apply_to_existing && typeof loadCompanies === 'function') {
                await loadCompanies();
            }
        } catch (err) {
            alert('❌ ' + err.message);
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = origHtml; }
        }
    };

    // Load OSGB defaults shortly after auth initializes
    setTimeout(() => { window.loadSystemOsgbDefaults(); }, 900);
})();
