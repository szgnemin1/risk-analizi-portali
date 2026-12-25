/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
/**
 * auth_admin_author.js
 * Multi-User Authentication, Role-Based UI, Admin User Management Panel,
 * and Author (Yazar) Library Approval + Single Add + Bulk Excel/CSV Import Panel.
 */

(function () {
    window.currentUser = null;
    let authToken = localStorage.getItem('isg_auth_token') || '';
    let authorPendingItems = [];
    let authorCurrentStatusFilter = 'pending';

    // 1. Patch global window.fetch so every /api call carries Bearer token & handles 401
    const originalFetch = window.fetch.bind(window);
    window.fetch = async function (input, init = {}) {
        const url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        if (url.startsWith('/api') || url.includes('/api/')) {
            const headers = new Headers(init.headers || {});
            const tok = localStorage.getItem('isg_auth_token') || '';
            if (tok && !headers.has('Authorization')) {
                headers.set('Authorization', `Bearer ${tok}`);
            }
            init = { ...init, headers };
        }
        const res = await originalFetch(input, init);
        if (res.status === 401 && !url.includes('/api/auth/login') && !url.includes('/api/auth/me')) {
            showLoginOverlay('Oturum süreniz doldu, lütfen tekrar giriş yapınız.');
        }
        return res;
    };

    // 2. Helper: Show / Hide Login Overlay
    function showLoginOverlay(msg = '') {
        const ov = document.getElementById('loginOverlay');
        if (ov) ov.classList.remove('hidden');
        const errEl = document.getElementById('loginErrorMsg');
        if (errEl) {
            if (msg) {
                errEl.innerText = msg;
                errEl.classList.remove('hidden');
            } else {
                errEl.classList.add('hidden');
            }
        }
    }

    function hideLoginOverlay() {
        const ov = document.getElementById('loginOverlay');
        if (ov) ov.classList.add('hidden');
    }

    // 3. Apply Role-Based UI Visibility
    function applyRoleUI(user, pendingCount = 0) {
        window.currentUser = user;
        const nameEl = document.getElementById('headerUserFullName');
        const roleBadge = document.getElementById('headerUserRoleBadge');
        const userBox = document.getElementById('headerUserBox');

        if (userBox) userBox.classList.remove('hidden');
        if (nameEl) nameEl.innerText = user.full_name || user.username;

        const roleMeta = {
            admin: { label: '👑 Admin', cls: 'bg-rose-100 text-rose-800 border-rose-300' },
            author: { label: '✍️ Yazar (Kütüphane)', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
            user: { label: '👷 İSG Uzmanı', cls: 'bg-indigo-100 text-indigo-800 border-indigo-300' }
        };
        const meta = roleMeta[user.role] || roleMeta.user;
        if (roleBadge) {
            roleBadge.innerText = meta.label;
            roleBadge.className = `px-2 py-0.5 rounded-full text-[10px] font-black border ${meta.cls}`;
        }

        // Strict Role-Based Workspace Isolation:
        // Admin -> ONLY Admin Panel | Author -> ONLY Author Panel | User -> ONLY Expert Workspace
        const isExpert = user.role === 'user';
        const expertSidebarNav = document.getElementById('expertSidebarNav');
        const expertHeaderActions = document.getElementById('expertHeaderActions');
        const activeCompanyBadge = document.getElementById('activeCompanyBadge');
        const slimRail = document.getElementById('expertSlimStepRail');

        if (expertSidebarNav) expertSidebarNav.classList.toggle('hidden', !isExpert);
        if (expertHeaderActions) expertHeaderActions.classList.toggle('hidden', !isExpert);
        if (activeCompanyBadge && !isExpert) activeCompanyBadge.classList.add('hidden');
        if (slimRail && !isExpert) slimRail.classList.add('hidden');

        // Sidebar role buttons
        const navAdmin = document.getElementById('nav-admin');
        const navAuthor = document.getElementById('nav-author');
        if (navAdmin) navAdmin.classList.toggle('hidden', user.role !== 'admin');
        if (navAuthor) navAuthor.classList.toggle('hidden', user.role !== 'author');

        updateAuthorPendingBadge(pendingCount);

        // Custom risk modal notice for normal users
        const crNotice = document.getElementById('crUserApprovalNotice');
        if (crNotice) {
            crNotice.classList.toggle('hidden', user.role !== 'user');
        }

        // Sync Vacation Mode UI
        if (typeof window.syncVacationUI === 'function') window.syncVacationUI(user);

        // Default landing tab by role
        if (user.role === 'admin') {
            if (typeof switchTab === 'function') switchTab('admin');
            loadAdminUsers();
            if (typeof window.loadAdminCompaniesOwnership === 'function') window.loadAdminCompaniesOwnership();
            if (typeof window.loadAdminBackups === 'function') window.loadAdminBackups();
        } else if (user.role === 'author') {
            if (typeof switchTab === 'function') switchTab('author');
            loadAuthorDashboard();
        } else {
            if (typeof switchTab === 'function') switchTab('dashboard');
            if (typeof initApp === 'function') initApp();
        }
    }

    function updateAuthorPendingBadge(count) {
        const b = document.getElementById('authorNavPendingBadge');
        if (!b) return;
        if (count > 0) {
            b.innerText = count;
            b.classList.remove('hidden');
        } else {
            b.classList.add('hidden');
        }
    }

    // 4. Check Session on Page Load
    async function checkAuthSession() {
        try {
            const res = await fetch('/api/auth/me');
            const data = await res.json();
            if (data && data.authenticated && data.user) {
                hideLoginOverlay();
                applyRoleUI(data.user, data.pendingCount || 0);
            } else {
                showLoginOverlay();
            }
        } catch (err) {
            showLoginOverlay('Sunucuya bağlanılamadı.');
        }
    }

    // 5. Login & Logout Handlers
    async function submitLoginForm(event) {
        if (event) event.preventDefault();
        const u = (document.getElementById('loginUsername')?.value || '').trim();
        const p = document.getElementById('loginPassword')?.value || '';
        const errEl = document.getElementById('loginErrorMsg');
        const btn = document.getElementById('loginSubmitBtn');

        if (!u || !p) {
            if (errEl) { errEl.innerText = 'Lütfen kullanıcı adı ve şifrenizi giriniz.'; errEl.classList.remove('hidden'); }
            return;
        }
        if (errEl) errEl.classList.add('hidden');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Giriş yapılıyor...'; }

        try {
            const res = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: u, password: p })
            });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'Giriş başarısız.');
            }
            authToken = data.token;
            localStorage.setItem('isg_auth_token', authToken);
            document.cookie = `isg_session=${encodeURIComponent(authToken)}; Path=/; Max-Age=${7 * 86400}; SameSite=Lax`;

            hideLoginOverlay();
            document.getElementById('loginPassword').value = '';

            // Refresh /me to get pending count too
            const meRes = await fetch('/api/auth/me');
            const meData = await meRes.json();
            applyRoleUI(meData.user || data.user, meData.pendingCount || 0);
        } catch (err) {
            if (errEl) {
                errEl.innerText = err.message;
                errEl.classList.remove('hidden');
            }
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-right-to-bracket mr-1"></i> Giriş Yap'; }
        }
    }

    async function logoutUser() {
        try {
            await fetch('/api/auth/logout', { method: 'POST' });
        } catch (_) {}
        localStorage.removeItem('isg_auth_token');
        document.cookie = 'isg_session=; Path=/; Max-Age=0; SameSite=Lax';
        window.currentUser = null;
        window.location.reload();
    }

    // ==========================================
    // ADMIN PANEL FUNCTIONS
    // ==========================================
    async function loadAdminUsers() {
        loadAdminDataStatus();
        const tbody = document.getElementById('adminUsersTableBody');
        if (!tbody) return;
        tbody.innerHTML = '<tr><td colspan="6" class="p-6 text-center text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-1"></i> Kullanıcılar yükleniyor...</td></tr>';
        try {
            const res = await fetch('/api/admin/users');
            if (!res.ok) throw new Error('Yetkisiz erişim');
            const users = await res.json();
            const countEl = document.getElementById('adminTotalUsersBadge');
            if (countEl) countEl.innerText = `${users.length} Kullanıcı`;

            const roleLabels = {
                admin: '<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold text-[10px]">👑 Admin</span>',
                author: '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">✍️ Yazar (Kütüphane)</span>',
                user: '<span class="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-bold text-[10px]">👷 İSG Uzmanı</span>'
            };

            tbody.innerHTML = users.map(u => {
                const isSelf = window.currentUser && u.id === window.currentUser.id;
                const statusBadge = u.is_active
                    ? '<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold text-[10px]">Aktif</span>'
                    : '<span class="px-2 py-0.5 rounded bg-slate-200 text-slate-600 font-bold text-[10px]">Pasif</span>';
                return `
                    <tr class="hover:bg-slate-50 transition">
                        <td class="p-2.5 font-mono text-slate-500">#${u.id}</td>
                        <td class="p-2.5 font-bold text-slate-900">${escapeHtmlSafe(u.full_name)}</td>
                        <td class="p-2.5 font-mono text-indigo-700 font-semibold">${escapeHtmlSafe(u.username)}</td>
                        <td class="p-2.5">${roleLabels[u.role] || u.role}</td>
                        <td class="p-2.5">${statusBadge}</td>
                        <td class="p-2.5 text-right space-x-1 whitespace-nowrap">
                            <button onclick="adminResetPassword(${u.id}, '${escapeHtmlSafe(u.username)}')" class="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[11px] font-bold" title="Şifre Değiştir"><i class="fa-solid fa-key"></i> Şifre</button>
                            ${!isSelf ? `
                                <button onclick="adminToggleUserActive(${u.id}, ${u.is_active ? 0 : 1})" class="px-2 py-1 ${u.is_active ? 'bg-amber-50 hover:bg-amber-100 text-amber-700' : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'} rounded text-[11px] font-bold">${u.is_active ? 'Pasife Al' : 'Aktif Et'}</button>
                                <button onclick="adminDeleteUser(${u.id}, '${escapeHtmlSafe(u.username)}')" class="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded text-[11px] font-bold"><i class="fa-solid fa-trash"></i></button>
                            ` : '<span class="text-[10px] text-slate-400 italic px-2">(Aktif Oturum)</span>'}
                        </td>
                    </tr>
                `;
            }).join('');
        } catch (err) {
            tbody.innerHTML = `<tr><td colspan="6" class="p-6 text-center text-rose-600 font-bold">${err.message}</td></tr>`;
        }
    }

    async function adminCreateUser(event) {
        if (event) event.preventDefault();
        const full_name = (document.getElementById('admFullName')?.value || '').trim();
        const username = (document.getElementById('admUsername')?.value || '').trim();
        const password = (document.getElementById('admPassword')?.value || '').trim();
        const role = document.getElementById('admRole')?.value || 'user';

        if (!full_name || !username || !password) {
            return alert('Lütfen Ad Soyad, Kullanıcı Adı ve Şifre alanlarını doldurunuz.');
        }

        try {
            const res = await fetch('/api/admin/users', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ full_name, username, password, role })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Oluşturulamadı');

            document.getElementById('admFullName').value = '';
            document.getElementById('admUsername').value = '';
            document.getElementById('admPassword').value = '';
            alert(`✅ ${data.message}`);
            loadAdminUsers();
        } catch (err) {
            alert('Hata: ' + err.message);
        }
    }

    async function adminToggleUserActive(id, newActive) {
        try {
            const res = await fetch(`/api/admin/users/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ is_active: !!newActive })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Güncellenemedi');
            loadAdminUsers();
        } catch (err) {
            alert('Hata: ' + err.message);
        }
    }

    async function adminResetPassword(id, username) {
        const np = prompt(`"${username}" kullanıcısı için yeni şifreyi giriniz (en az 4 karakter):`);
        if (!np) return;
        try {
            const res = await fetch(`/api/admin/users/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: np })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Güncellenemedi');
            alert('✅ Şifre başarıyla güncellendi.');
        } catch (err) {
            alert('Hata: ' + err.message);
        }
    }

    async function adminDeleteUser(id, username) {
        if (!confirm(`"${username}" kullanıcısını kalıcı olarak silmek istiyor musunuz?`)) return;
        try {
            const res = await fetch(`/api/admin/users/${id}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Silinemedi');
            loadAdminUsers();
        } catch (err) {
            alert('Hata: ' + err.message);
        }
    }

    // ==========================================
    // AUTHOR (YAZAR) PANEL FUNCTIONS
    // ==========================================
    async function loadAuthorDashboard() {
        await Promise.all([loadAuthorStats(), loadAuthorPendingRisks(authorCurrentStatusFilter)]);
    }

    function switchAuthorSubTab(sub) {
        ['pending', 'add', 'bulk', 'packages'].forEach(k => {
            const panel = document.getElementById(`authorSub-${k}`);
            const btn = document.getElementById(`authorSubBtn-${k}`);
            if (panel) panel.classList.toggle('hidden', k !== sub);
            if (btn) {
                if (k === sub) {
                    btn.className = 'px-4 py-2 rounded-xl text-xs font-black bg-amber-600 text-white shadow-sm flex items-center gap-1.5 transition';
                } else {
                    btn.className = 'px-4 py-2 rounded-xl text-xs font-bold bg-white text-slate-600 hover:bg-slate-100 border border-slate-200 flex items-center gap-1.5 transition';
                }
            }
        });
        if (sub === 'pending') loadAuthorPendingRisks(authorCurrentStatusFilter);
        if (sub === 'packages' && typeof window.loadAuthorSectorPackages === 'function') window.loadAuthorSectorPackages();
    }

    async function loadAuthorStats() {
        try {
            const res = await fetch('/api/author/stats');
            if (!res.ok) return;
            const s = await res.json();
            const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
            setTxt('authorStatPending', s.pending);
            setTxt('authorStatApproved', s.approved);
            setTxt('authorStatRejected', s.rejected);
            setTxt('authorStatTotalLib', (s.totalLibrary || 0).toLocaleString('tr-TR'));
            updateAuthorPendingBadge(s.pending);
        } catch (_) {}
    }

    async function loadAuthorPendingRisks(status = 'pending') {
        authorCurrentStatusFilter = status;
        const tbody = document.getElementById('authorPendingTableBody');
        if (!tbody) return;
        tbody.innerHTML = '<tr><td colspan="7" class="p-6 text-center text-slate-400"><i class="fa-solid fa-spinner fa-spin mr-1"></i> Yükleniyor...</td></tr>';

        try {
            const res = await fetch(`/api/author/pending-risks?status=${encodeURIComponent(status)}`);
            if (!res.ok) throw new Error('Yetkisiz erişim');
            authorPendingItems = await res.json();

            if (authorPendingItems.length === 0) {
                tbody.innerHTML = '<tr><td colspan="7" class="p-8 text-center text-slate-400 font-semibold">Bu kategoride kayıt bulunmamaktadır.</td></tr>';
                return;
            }

            tbody.innerHTML = authorPendingItems.map(it => {
                const stBadge = it.status === 'pending'
                    ? '<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">⏳ Bekliyor</span>'
                    : (it.status === 'approved'
                        ? '<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">✅ Onaylandı</span>'
                        : '<span class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[10px]">❌ Reddedildi</span>');

                return `
                    <tr class="hover:bg-amber-50/40 transition">
                        <td class="p-2.5">
                            <div class="font-bold text-slate-800 text-xs">${escapeHtmlSafe(it.submitted_by_name || '-')}</div>
                            <div class="text-[10px] text-slate-500">${escapeHtmlSafe(it.company_name || '')}</div>
                        </td>
                        <td class="p-2.5">
                            <div class="font-bold text-slate-900 text-xs">${escapeHtmlSafe(it.activity)}</div>
                            <div class="text-[10px] text-slate-500">${escapeHtmlSafe(it.sub_activity || it.activity)}</div>
                        </td>
                        <td class="p-2.5 font-semibold text-slate-900 text-xs max-w-xs">${escapeHtmlSafe(it.danger)}</td>
                        <td class="p-2.5 text-slate-700 text-[11px] max-w-sm">${escapeHtmlSafe(it.recommended_measures)}</td>
                        <td class="p-2.5 text-center font-black"><span class="px-2 py-0.5 rounded-full bg-slate-800 text-white text-[10px]">${it.initial_score}</span></td>
                        <td class="p-2.5 text-center">${stBadge}</td>
                        <td class="p-2.5 text-right whitespace-nowrap space-x-1">
                            ${it.status === 'pending' ? `
                                <button onclick="openAuthorReviewModal(${it.id})" class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold shadow-2xs"><i class="fa-solid fa-pen-to-square mr-1"></i>Düzenle & Onayla</button>
                                <button onclick="rejectPendingRisk(${it.id})" class="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold">Reddet</button>
                            ` : `<span class="text-[10px] text-slate-400">${escapeHtmlSafe(it.reviewed_by || '')}</span>`}
                        </td>
                    </tr>
                `;
            }).join('');
        } catch (err) {
            tbody.innerHTML = `<tr><td colspan="7" class="p-6 text-center text-rose-600 font-bold">${err.message}</td></tr>`;
        }
    }

    function openAuthorReviewModal(id) {
        const it = authorPendingItems.find(x => x.id === id);
        if (!it) return;
        document.getElementById('arPendingId').value = it.id;
        document.getElementById('arActivity').value = it.activity || '';
        document.getElementById('arSubActivity').value = it.sub_activity || it.activity || '';
        document.getElementById('arDanger').value = it.danger || '';
        document.getElementById('arRiskEffect').value = it.risk_effect || '';
        document.getElementById('arConsequence').value = it.consequence || '';
        document.getElementById('arAffected').value = it.affected || 'Çalışanlar';
        document.getElementById('arExistingMeasure').value = it.existing_measure || 'Yok';
        document.getElementById('arProb').value = it.initial_prob || 3;
        document.getElementById('arSev').value = it.initial_sev || 4;
        document.getElementById('arTargetProb').value = it.target_prob || 1;
        document.getElementById('arTargetSev').value = it.target_sev || 4;
        document.getElementById('arMeasures').value = it.recommended_measures || '';
        document.getElementById('arResponsible').value = it.responsible || 'İşveren Vekili, İş Güvenliği Uzmanı';
        document.getElementById('arDeadline').value = it.deadline || '';
        document.getElementById('arSubmittedByInfo').innerText = `Gönderen: ${it.submitted_by_name || '-'} (${it.company_name || 'Firma'})`;
        document.getElementById('authorReviewModal').classList.remove('hidden');
    }

    function closeAuthorReviewModal() {
        document.getElementById('authorReviewModal')?.classList.add('hidden');
    }

    async function approveAuthorReviewModal() {
        const id = document.getElementById('arPendingId').value;
        const payload = {
            activity: document.getElementById('arActivity').value.trim(),
            sub_activity: document.getElementById('arSubActivity').value.trim(),
            danger: document.getElementById('arDanger').value.trim(),
            risk_effect: document.getElementById('arRiskEffect').value.trim(),
            consequence: document.getElementById('arConsequence').value.trim(),
            affected: document.getElementById('arAffected').value.trim(),
            existing_measure: document.getElementById('arExistingMeasure').value.trim(),
            initial_prob: parseInt(document.getElementById('arProb').value),
            initial_sev: parseInt(document.getElementById('arSev').value),
            target_prob: parseInt(document.getElementById('arTargetProb').value),
            target_sev: parseInt(document.getElementById('arTargetSev').value),
            recommended_measures: document.getElementById('arMeasures').value.trim(),
            responsible: document.getElementById('arResponsible').value.trim(),
            deadline: document.getElementById('arDeadline').value.trim()
        };

        try {
            const res = await fetch(`/api/author/pending-risks/${id}/approve`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Onaylanamadı');
            closeAuthorReviewModal();
            alert(`✅ ${data.message}`);
            loadAuthorDashboard();
        } catch (err) {
            alert('Hata: ' + err.message);
        }
    }

    async function rejectPendingRisk(id) {
        const note = prompt('Reddetme gerekçesi (opsiyonel):', 'Uygun değil / mükerrer');
        if (note === null) return;
        try {
            const res = await fetch(`/api/author/pending-risks/${id}/reject`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ review_note: note })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Reddedilemedi');
            loadAuthorDashboard();
        } catch (err) {
            alert('Hata: ' + err.message);
        }
    }

    async function authorAddDirectLibraryItem(event) {
        if (event) event.preventDefault();
        const payload = {
            activity: document.getElementById('alActivity').value.trim(),
            sub_activity: document.getElementById('alSubActivity').value.trim(),
            danger: document.getElementById('alDanger').value.trim(),
            risk_effect: document.getElementById('alRiskEffect').value.trim(),
            consequence: document.getElementById('alConsequence').value.trim(),
            affected: document.getElementById('alAffected').value.trim(),
            existing_measure: document.getElementById('alExistingMeasure').value.trim(),
            initial_prob: parseInt(document.getElementById('alProb').value),
            initial_sev: parseInt(document.getElementById('alSev').value),
            target_prob: parseInt(document.getElementById('alTargetProb').value),
            target_sev: parseInt(document.getElementById('alTargetSev').value),
            recommended_measures: document.getElementById('alMeasures').value.trim(),
            responsible: document.getElementById('alResponsible').value.trim(),
            deadline: document.getElementById('alDeadline').value.trim()
        };

        if (!payload.activity || !payload.danger || !payload.recommended_measures) {
            return alert('Faaliyet, Tehlike ve Önerilen Önlemler zorunludur.');
        }

        try {
            const res = await fetch('/api/author/library', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Eklenemedi');

            alert(`✅ ${data.message}`);
            document.getElementById('authorDirectAddForm')?.reset();
            loadAuthorStats();
            if (typeof window.loadStats === 'function') window.loadStats();
            if (typeof window.loadActivities === 'function') window.loadActivities();
        } catch (err) {
            alert('Hata: ' + err.message);
        }
    }

    function downloadAuthorExcelTemplate() {
        const tok = localStorage.getItem('isg_auth_token') || '';
        window.open(`/api/author/template?token=${encodeURIComponent(tok)}`, '_blank');
    }

    function downloadActiveLibraryExcel() {
        const tok = localStorage.getItem('isg_auth_token') || '';
        window.open(`/api/author/export-library?token=${encodeURIComponent(tok)}`, '_blank');
    }

    async function uploadAuthorBulkFile() {
        const input = document.getElementById('authorBulkFileInput');
        const resultBox = document.getElementById('authorBulkResultBox');
        const btn = document.getElementById('authorBulkUploadBtn');

        if (!input || !input.files || input.files.length === 0) {
            return alert('Lütfen doldurduğunuz .xlsx veya .csv dosyasını seçiniz.');
        }
        const file = input.files[0];
        const modeEl = document.querySelector('input[name="authorBulkMode"]:checked');
        const rawMode = modeEl ? modeEl.value : 'insert_only';
        const mode = rawMode === 'replace_all' ? 'replace_all' : (rawMode === 'upsert' ? 'upsert' : 'insert_only');

        if (mode === 'replace_all') {
            const ok = window.confirm(
                `DİKKAT! "${file.name}" dosyası ile KÜTÜPHANE TAMAMEN DEĞİŞTİRİLECEK!\n\n` +
                `• İşlem öncesi otomatik veritabanı yedeği alınır.\n` +
                `• Bu dosyada YER ALMAYAN tüm eski kütüphane maddeleri SİLİNECEKTİR.\n` +
                `• Yalnızca bu dosyadaki maddeler aktif kütüphanede kalacaktır.\n` +
                `• Daha önce oluşturulmuş firma risk raporları etkilenmez.\n\nDevam etmek istediğinize emin misiniz?`
            );
            if (!ok) return;
        } else if (mode === 'upsert') {
            const ok = window.confirm(
                `"${file.name}" dosyası ile MEVCUT MADDELER GÜNCELLENECEK.\n\n` +
                `• İşlem öncesi otomatik veritabanı yedeği alınır.\n` +
                `• Kayıt ID (veya Faaliyet + Alt Faaliyet + Tehlike) eşleşen ve değişen maddeler güncellenir.\n` +
                `• Değişmeyen maddeler atlanır.\n` +
                `• Kayıt ID'si boş olan satırlar yeni madde olarak eklenir.\n` +
                `• Hiçbir madde silinmez.\n\nDevam edilsin mi?`
            );
            if (!ok) return;
        }

        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Yükleniyor ve işleniyor...'; }
        if (resultBox) resultBox.classList.add('hidden');

        try {
            const base64Data = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });

            const res = await fetch('/api/author/bulk-import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ filename: file.name, base64Data, mode })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Yükleme başarısız');

            if (resultBox) {
                resultBox.className = 'p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs space-y-1';
                const heading = data.mode === 'replace_all'
                    ? 'Kütüphane Tamamen Güncellendi (Eski Veriler Silindi)!'
                    : (data.mode === 'upsert' ? 'Toplu Güncelleme Tamamlandı!' : 'Toplu Yükleme Tamamlandı!');
                const extraRows = data.mode === 'replace_all'
                    ? `
                        <div>• <strong>Silinen Eski Madde:</strong> ${data.deleted || 0}</div>
                        <div>• <strong>Güncellenen Madde:</strong> ${data.updated || 0}</div>
                        <div>• <strong>Değişiklik Olmayan (Atlanan):</strong> ${data.skipped_unchanged || 0}</div>
                        <div>• <strong>Eklenen Yeni Madde:</strong> ${data.inserted || 0}</div>
                        ${data.backup_file ? `<div>• <strong>Otomatik Yedek:</strong> <code>${escapeHtmlSafe(data.backup_file)}</code></div>` : ''}
                    `
                    : (data.mode === 'upsert'
                        ? `
                            <div>• <strong>Güncellenen Madde:</strong> ${data.updated || 0}</div>
                            <div>• <strong>Değişiklik Olmayan (Atlanan):</strong> ${data.skipped_unchanged || 0}</div>
                            <div>• <strong>Eklenen Yeni Madde:</strong> ${data.inserted || 0}</div>
                            ${data.backup_file ? `<div>• <strong>Otomatik Yedek:</strong> <code>${escapeHtmlSafe(data.backup_file)}</code></div>` : ''}
                        `
                        : `
                            <div>• <strong>Eklenen Yeni Madde:</strong> ${data.inserted || 0}</div>
                            <div>• <strong>Mükerrer Olduğu İçin Atlanan:</strong> ${data.skipped_duplicate || 0}</div>
                        `);
                resultBox.innerHTML = `
                    <div class="font-black text-sm text-emerald-800"><i class="fa-solid fa-circle-check mr-1"></i> ${heading}</div>
                    ${extraRows}
                    <div>• <strong>Eksik Alan Sebebiyle Atlanan:</strong> ${data.skipped_invalid || 0}</div>
                    <div>• <strong>Güncel Toplam Kütüphane:</strong> ${(data.total_library || 0).toLocaleString('tr-TR')} madde</div>
                `;
                resultBox.classList.remove('hidden');
            }
            input.value = '';
            loadAuthorStats();
            if (typeof window.loadStats === 'function') window.loadStats();
            if (typeof window.loadActivities === 'function') window.loadActivities();
        } catch (err) {
            if (resultBox) {
                resultBox.className = 'p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold';
                resultBox.innerText = '❌ Hata: ' + err.message;
                resultBox.classList.remove('hidden');
            }
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up mr-1"></i> Toplu Olarak Kütüphaneye Yükle'; }
        }
    }

    function escapeHtmlSafe(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function showAdminDataMsg(text, ok) {
        const el = document.getElementById('adminDataMsg');
        if (!el) return;
        el.className = 'p-3 rounded-xl text-xs font-bold ' + (ok
            ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
            : 'bg-rose-50 border border-rose-200 text-rose-800');
        el.textContent = text;
        el.classList.remove('hidden');
    }

    async function loadAdminDataStatus() {
        try {
            const res = await fetch('/api/admin/data/status');
            if (!res.ok) return;
            const d = await res.json();
            const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
            setTxt('adcSize', d.dbSizeMb ?? '-');
            setTxt('adcUsers', d.counts?.users ?? '-');
            setTxt('adcCompanies', d.counts?.companies ?? '-');
            setTxt('adcLib', d.counts?.risk_library ?? '-');
            setTxt('adcDir', d.counts?.annual_company_directory ?? '-');
        } catch (_) {}
    }

    function adminDownloadFullDb() {
        const a = document.createElement('a');
        a.href = '/api/admin/data/export-db';
        a.download = '';
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    function readFileAsBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Dosya okunamadı.'));
            reader.readAsDataURL(file);
        });
    }

    async function adminUploadFullDb() {
        const input = document.getElementById('adminDbUploadInput');
        const btn = document.getElementById('btnAdminUploadDb');
        if (!input || !input.files || !input.files[0]) {
            showAdminDataMsg('Lütfen önce bir .db dosyası seçin.', false);
            return;
        }
        const file = input.files[0];
        if (!confirm(`"${file.name}" veritabanı yüklenecek ve mevcut verilerin yerini alacak.\n(Mevcut veritabanı otomatik yedeklenir.)\n\nDevam edilsin mi?`)) {
            return;
        }
        btn.disabled = true;
        const oldTxt = btn.innerHTML;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Yükleniyor...';
        try {
            const base64 = await readFileAsBase64(file);
            const res = await fetch('/api/admin/data/import-db', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ filename: file.name, base64 })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Yükleme başarısız.');
            showAdminDataMsg(
                `Veritabanı başarıyla yüklendi (${data.counts?.companies ?? 0} firma, ${data.counts?.risk_library ?? 0} kütüphane riski). Eski yedek: ${data.backupFile}. Sayfa yenileniyor...`,
                true
            );
            loadAdminDataStatus();
            input.value = '';
            setTimeout(() => window.location.reload(), 1800);
        } catch (err) {
            showAdminDataMsg('Hata: ' + err.message, false);
        } finally {
            btn.disabled = false;
            btn.innerHTML = oldTxt;
        }
    }

    async function adminUploadDirectoryExcel() {
        const input = document.getElementById('adminDirExcelInput');
        const btn = document.getElementById('btnAdminUploadDir');
        if (!input || !input.files || !input.files[0]) {
            showAdminDataMsg('Lütfen önce bir Excel (.xlsx) dosyası seçin.', false);
            return;
        }
        const file = input.files[0];
        btn.disabled = true;
        const oldTxt = btn.innerHTML;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Aktarılıyor...';
        try {
            const dataUrl = await readFileAsBase64(file);
            const b64 = String(dataUrl).includes(',') ? String(dataUrl).split(',').pop() : dataUrl;
            const res = await fetch('/api/annual-directory/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ file_base64: b64 })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Excel aktarılamadı.');
            showAdminDataMsg(`Firma rehberi güncellendi: ${data.imported ?? 0} kayıt işlendi (Toplam: ${data.total ?? 0}).`, true);
            loadAdminDataStatus();
            input.value = '';
        } catch (err) {
            showAdminDataMsg('Hata: ' + err.message, false);
        } finally {
            btn.disabled = false;
            btn.innerHTML = oldTxt;
        }
    }

    // Expose globals
    window.loadAdminDataStatus = loadAdminDataStatus;
    window.adminDownloadFullDb = adminDownloadFullDb;
    window.adminUploadFullDb = adminUploadFullDb;
    window.adminUploadDirectoryExcel = adminUploadDirectoryExcel;
    window.submitLoginForm = submitLoginForm;
    window.logoutUser = logoutUser;
    window.loadAdminUsers = loadAdminUsers;
    window.adminCreateUser = adminCreateUser;
    window.adminToggleUserActive = adminToggleUserActive;
    window.adminResetPassword = adminResetPassword;
    window.adminDeleteUser = adminDeleteUser;
    window.loadAuthorDashboard = loadAuthorDashboard;
    window.switchAuthorSubTab = switchAuthorSubTab;
    window.loadAuthorPendingRisks = loadAuthorPendingRisks;
    window.openAuthorReviewModal = openAuthorReviewModal;
    window.closeAuthorReviewModal = closeAuthorReviewModal;
    window.approveAuthorReviewModal = approveAuthorReviewModal;
    window.rejectPendingRisk = rejectPendingRisk;
    window.authorAddDirectLibraryItem = authorAddDirectLibraryItem;
    window.downloadAuthorExcelTemplate = downloadAuthorExcelTemplate;
    window.downloadActiveLibraryExcel = downloadActiveLibraryExcel;
    window.uploadAuthorBulkFile = uploadAuthorBulkFile;

    // Boot auth check on DOM ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', checkAuthSession);
    } else {
        checkAuthSession();
    }
})();
