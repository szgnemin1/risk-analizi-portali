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
    // 2. SECTOR RISK PACKAGES (AUTHOR + SPECIALIST)
    // =========================================================================
    let authorSelectedPkgId = null;

    window.loadAuthorSectorPackages = async function () {
        const listEl = document.getElementById('authorPackagesList');
        if (!listEl) return;
        try {
            const [pkgRes, actRes] = await Promise.all([
                fetch('/api/author/sector-packages'),
                fetch('/api/library/activities')
            ]);
            const pkgs = await pkgRes.json();
            const acts = actRes.ok ? await actRes.json() : [];

            const actSel = document.getElementById('authorPkgActivitySelect');
            if (actSel && Array.isArray(acts)) {
                actSel.innerHTML = `<option value="">Faaliyet Alanı Seçiniz...</option>` +
                    acts.map(a => {
                        const name = typeof a === 'string' ? a : (a.activity || a.name || '');
                        return `<option value="${esc(name)}">${esc(name)}</option>`;
                    }).join('');
            }

            if (!Array.isArray(pkgs) || pkgs.length === 0) {
                listEl.innerHTML = `<div class="p-3 text-center text-[11px]">Henüz sektör paketi oluşturulmamış.</div>`;
                return;
            }
            listEl.innerHTML = pkgs.map(p => `
                <div onclick="authorSelectPackage(${p.id}, '${esc(p.name).replace(/'/g, "\\'")}')" class="p-2.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition ${authorSelectedPkgId === p.id ? 'border-indigo-500 bg-[#191c24]' : 'border-[#262a36] bg-[#111218] hover:bg-[#191c24]'}">
                    <div>
                        <div class="font-extrabold text-xs">${esc(p.name)}</div>
                        <div class="text-[10px]">${p.item_count || 0} madde</div>
                    </div>
                    <button onclick="event.stopPropagation(); authorDeleteSectorPackage(${p.id})" class="p-1 text-rose-400 hover:bg-rose-600 rounded" title="Paketi Sil"><i class="fa-solid fa-trash-can text-[11px]"></i></button>
                </div>
            `).join('');
        } catch (err) {
            console.error(err);
        }
    };

    window.authorCreateSectorPackage = async function () {
        const name = (document.getElementById('newPkgName')?.value || '').trim();
        const description = (document.getElementById('newPkgDesc')?.value || '').trim();
        if (!name) return alert('Lütfen paket adı giriniz.');
        try {
            const res = await fetch('/api/author/sector-packages', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, description })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Oluşturulamadı');
            document.getElementById('newPkgName').value = '';
            document.getElementById('newPkgDesc').value = '';
            authorSelectedPkgId = data.id;
            await window.loadAuthorSectorPackages();
            window.authorSelectPackage(data.id, name);
        } catch (err) {
            alert('❌ ' + err.message);
        }
    };

    window.authorDeleteSectorPackage = async function (id) {
        if (!confirm('Bu sektör paketini silmek istediğinize emin misiniz?')) return;
        await fetch(`/api/author/sector-packages/${id}`, { method: 'DELETE' });
        if (authorSelectedPkgId === id) {
            authorSelectedPkgId = null;
            document.getElementById('authorPkgAddControls')?.classList.add('hidden');
            document.getElementById('authorPkgItemsBody').innerHTML = '';
        }
        window.loadAuthorSectorPackages();
    };

    window.authorSelectPackage = async function (id, name) {
        authorSelectedPkgId = id;
        const titleEl = document.getElementById('authorSelectedPkgTitle');
        if (titleEl) titleEl.textContent = `📦 ${name}`;
        document.getElementById('authorPkgAddControls')?.classList.remove('hidden');
        try {
            const res = await fetch(`/api/author/sector-packages/${id}/items`);
            const items = await res.json();
            const cntEl = document.getElementById('authorSelectedPkgCount');
            if (cntEl) cntEl.textContent = `${items.length} madde`;
            const tbody = document.getElementById('authorPkgItemsBody');
            if (!tbody) return;
            if (items.length === 0) {
                tbody.innerHTML = `<tr><td colspan="3" class="p-4 text-center">Bu pakette henüz madde yok. Yukarıdan bir faaliyet seçip ekleyin.</td></tr>`;
            } else {
                tbody.innerHTML = items.map(it => `
                    <tr>
                        <td class="p-2 font-bold">${esc(it.activity)}<div class="text-[10px] font-normal">${esc(it.sub_activity || '')}</div></td>
                        <td class="p-2">${esc(it.danger)}</td>
                        <td class="p-2 text-right">
                            <button onclick="authorRemovePkgItem(${id}, ${it.item_id}, '${esc(name).replace(/'/g, "\\'")}')" class="px-2 py-0.5 bg-rose-600 text-white rounded text-[10px]">Çıkar</button>
                        </td>
                    </tr>
                `).join('');
            }
            window.loadAuthorSectorPackages();
        } catch (_) {}
    };

    window.authorAddActivityToPackage = async function () {
        if (!authorSelectedPkgId) return;
        const act = document.getElementById('authorPkgActivitySelect')?.value || '';
        if (!act) return alert('Lütfen bir faaliyet alanı seçiniz.');
        const res = await fetch(`/api/author/sector-packages/${authorSelectedPkgId}/items`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ activity: act })
        });
        const data = await res.json();
        if (!res.ok) return alert('❌ ' + (data.error || 'Hata'));
        showOfficeToast('✅ ' + data.message);
        const title = (document.getElementById('authorSelectedPkgTitle')?.textContent || '').replace(/^📦\s*/, '');
        window.authorSelectPackage(authorSelectedPkgId, title);
    };

    window.authorRemovePkgItem = async function (pkgId, itemId, pkgName) {
        await fetch(`/api/author/sector-packages/${pkgId}/items/${itemId}`, { method: 'DELETE' });
        window.authorSelectPackage(pkgId, pkgName);
    };

    function getCurrentCompanyId() {
        if (typeof activeCompanyId !== 'undefined' && activeCompanyId) return activeCompanyId;
        if (window.activeCompanyId) return window.activeCompanyId;
        const sel = document.getElementById('activeCompanySelect');
        if (sel && sel.value) return parseInt(sel.value, 10) || null;
        return null;
    }

    let sectorModalActivitiesCache = [];

    window.openSectorPackageImportModal = async function () {
        const compId = getCurrentCompanyId();
        if (!compId) return alert('Lütfen önce Ana Ekrandan bir firma seçiniz.');
        const listEl = document.getElementById('sectorPackageImportList');
        if (!listEl) return;
        listEl.innerHTML = '<div class="p-6 text-center"><i class="fa-solid fa-spinner fa-spin mr-1"></i> Sektör paketleri ve faaliyetler yükleniyor...</div>';
        document.getElementById('sectorPackageImportModal')?.classList.remove('hidden');
        try {
            let matchedPkg = null;
            let companyNace = '';
            try {
                const compRes = await fetch(`/api/companies/${compId}`);
                if (compRes.ok) {
                    const compData = await compRes.json();
                    companyNace = (compData.nace_code || '').trim();
                    if (companyNace) {
                        const mRes = await fetch(`/api/sector-packages/match?nace=${encodeURIComponent(companyNace)}`);
                        if (mRes.ok) {
                            const mData = await mRes.json();
                            if (mData.matched && mData.package) matchedPkg = mData.package;
                        }
                    }
                }
            } catch (_) {}

            const [pkgRes, actRes] = await Promise.all([
                fetch('/api/sector-packages'),
                fetch('/api/library/activities')
            ]);
            const pkgs = pkgRes.ok ? await pkgRes.json() : [];
            const actsRaw = actRes.ok ? await actRes.json() : [];
            sectorModalActivitiesCache = (Array.isArray(actsRaw) ? actsRaw : []).map(a => ({
                name: typeof a === 'string' ? a : (a.activity || a.name || ''),
                count: typeof a === 'object' ? (a.count || a.total || '') : ''
            })).filter(a => a.name);

            let html = '';

            // 0. Prominently Highlighted NACE Matched Package (if found)
            if (matchedPkg) {
                html += `
                    <div class="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950 via-indigo-950 to-[#111218] border-2 border-emerald-500 shadow-xl flex items-center justify-between gap-3 mb-3">
                        <div>
                            <div class="flex items-center gap-2">
                                <span class="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-emerald-500 text-slate-950 flex items-center gap-1">
                                    <i class="fa-solid fa-star"></i> NACE Kodunuza Özel Önerilen Paket
                                </span>
                                <span class="text-[10px] font-mono text-emerald-300 font-bold">NACE: ${esc(companyNace)}</span>
                            </div>
                            <div class="font-black text-sm text-white mt-1">📦 ${esc(matchedPkg.name)}</div>
                            <div class="text-[11px] text-slate-300 mt-0.5">${esc(matchedPkg.description || '')} • <strong class="text-emerald-400">${matchedPkg.item_count} risk maddesi</strong> (Acil Durumlar + İşin Riskleri)</div>
                        </div>
                        <button onclick="importSectorPackageToCompany(${matchedPkg.id})" class="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl text-xs whitespace-nowrap shadow-lg flex items-center gap-1.5 transition transform hover:scale-105">
                            <i class="fa-solid fa-cloud-arrow-down text-sm"></i> Matrise Ön Yükle
                        </button>
                    </div>
                `;
            }

            // 1. Author's Custom Sector Packages
            html += `<div class="space-y-2 pb-3 border-b border-[#262a36]">
                <div class="text-[11px] font-black uppercase tracking-wider">📦 Tüm Hazır Sektör Paketleri (${pkgs.length} Sektör)</div>`;
            if (Array.isArray(pkgs) && pkgs.length > 0) {
                html += pkgs.map(p => `
                    <div class="p-2.5 rounded-xl bg-[#111218] border border-[#262a36] flex items-center justify-between gap-3">
                        <div>
                            <div class="font-extrabold text-xs">${esc(p.name)}</div>
                            <div class="text-[11px]">${esc(p.description || 'Hazır Sektör Paketi')} • <strong>${p.item_count} madde</strong></div>
                        </div>
                        <button onclick="importSectorPackageToCompany(${p.id})" class="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-black whitespace-nowrap">Matrise Yükle</button>
                    </div>
                `).join('');
            } else {
                html += `<div class="p-2.5 rounded-xl bg-[#111218] border border-[#262a36] text-[11px]">Yazar tarafından özel paket eklenmemiş. Aşağıdan istediğiniz sektör/faaliyet gruplarını seçip tek tıkla matrise yükleyebilirsiniz.</div>`;
            }
            html += `</div>`;

            // 2. Direct Sector / Activity Group Multi-Select Import
            html += `<div class="space-y-2 pt-3">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                    <div class="text-[11px] font-black uppercase tracking-wider">🏭 Sektöre / Faaliyete Göre Hızlı Toplu Yükle</div>
                    <button onclick="importSelectedSectorActivities()" id="btnImportSectorActs" class="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-black">Seçilen Sektörleri Yükle</button>
                </div>
                <input type="text" id="sectorActSearchInput" oninput="filterSectorModalActivities()" placeholder="Sektör veya faaliyet ara (Örn: Tekstil, Ofis, Elektrik, İnşaat, Depo)..." class="w-full rounded-lg p-2 text-xs">
                <div id="sectorActCheckboxList" class="max-h-56 overflow-y-auto space-y-1 border border-[#262a36] rounded-xl p-2 bg-[#050507]"></div>
            </div>`;

            listEl.innerHTML = html;
            window.filterSectorModalActivities();
        } catch (err) {
            listEl.innerHTML = `<div class="p-4 text-center">Hata: ${esc(err.message)}</div>`;
        }
    };

    window.filterSectorModalActivities = function () {
        const box = document.getElementById('sectorActCheckboxList');
        if (!box) return;
        const q = (document.getElementById('sectorActSearchInput')?.value || '').trim().toLocaleLowerCase('tr-TR');
        const list = sectorModalActivitiesCache.filter(a => !q || a.name.toLocaleLowerCase('tr-TR').includes(q));
        if (list.length === 0) {
            box.innerHTML = `<div class="p-3 text-center text-[11px]">Eşleşen sektör / faaliyet bulunamadı.</div>`;
            return;
        }
        box.innerHTML = list.map(a => `
            <label class="flex items-center justify-between gap-2 p-1.5 rounded-lg hover:bg-[#191c24] cursor-pointer text-xs">
                <span class="flex items-center gap-2">
                    <input type="checkbox" class="sector-act-cb w-4 h-4 rounded" value="${esc(a.name)}">
                    <span class="font-bold">${esc(a.name)}</span>
                </span>
                ${a.count ? `<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#111218] border border-[#262a36]">${a.count} madde</span>` : ''}
            </label>
        `).join('');
    };

    window.importSelectedSectorActivities = async function () {
        const compId = getCurrentCompanyId();
        if (!compId) return;
        const checked = Array.from(document.querySelectorAll('.sector-act-cb:checked')).map(cb => cb.value);
        if (checked.length === 0) return alert('Lütfen en az bir sektör / faaliyet işaretleyiniz.');
        const btn = document.getElementById('btnImportSectorActs');
        if (btn) btn.disabled = true;
        try {
            const res = await fetch(`/api/companies/${compId}/risks/import-activities`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ activities: checked })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Yüklenemedi');
            window.closeSectorPackageImportModal();
            if (!data.queued_for_owner_approval) {
                alert('✅ ' + data.message);
                if (typeof loadCompanyRisks === 'function') loadCompanyRisks();
            }
        } catch (err) {
            alert('❌ ' + err.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    };

    window.closeSectorPackageImportModal = function () {
        document.getElementById('sectorPackageImportModal')?.classList.add('hidden');
    };

    window.importSectorPackageToCompany = async function (packageId) {
        const compId = getCurrentCompanyId();
        if (!compId) return alert('Lütfen önce bir firma seçiniz.');
        try {
            const res = await fetch(`/api/companies/${compId}/risks/import-package`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ package_id: packageId })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Yüklenemedi');
            window.closeSectorPackageImportModal();
            if (!data.queued_for_owner_approval) {
                alert('✅ ' + data.message);
                if (typeof loadCompanyRisks === 'function') loadCompanyRisks();
            }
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
