/* Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez. */
(function () {
    const QUICK_TAGS = [
        'Elektrik Panosu',
        'Yüksekte Çalışma',
        'Kaynak / Taşlama',
        'Forklift / Depo',
        'Mutfak / Fritöz',
        'Kimyasal / Boya',
        'Basınçlı Kap / Kompresör',
        'Ofis / Ekranlı Araç',
        'İnşaat / İskele'
    ];

    let wizardCompanyId = null;
    let wizardCompanyMeta = null;
    let wizardItems = [];
    let wizardSelectedIds = new Set();

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function ensureModalDom() {
        let modal = document.getElementById('bilgeWizardModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'bilgeWizardModal';
        modal.className = 'fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[80] hidden flex items-center justify-center p-3 sm:p-5';
        modal.innerHTML = `
            <div class="bg-white rounded-3xl shadow-2xl border border-purple-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
                <!-- Header -->
                <div class="bg-gradient-to-r from-purple-700 via-indigo-700 to-slate-900 text-white px-6 py-4 flex items-center justify-between gap-3">
                    <div class="flex items-center gap-3 min-w-0">
                        <div class="w-10 h-10 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center text-lg shrink-0">
                            <i class="fa-solid fa-wand-magic-sparkles"></i>
                        </div>
                        <div class="min-w-0">
                            <h3 class="font-black text-base tracking-tight truncate">Bilge AI — Firma Risk Asistanı</h3>
                            <p id="bilgeWizardCompMeta" class="text-[11px] text-purple-100 truncate">Firmayı kısaca anlatın, onaylı kütüphaneden uygun riskleri sizin için seçeyim.</p>
                        </div>
                    </div>
                    <button type="button" onclick="closeBilgeWizard()" class="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition shrink-0" title="Kapat">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <!-- Body -->
                <div class="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
                    <!-- STEP A: Describe Company -->
                    <div id="bilgeWizardStepA" class="space-y-4">
                        <div class="p-3.5 rounded-2xl bg-purple-50 border border-purple-200 text-xs text-purple-950 flex items-start gap-2.5">
                            <i class="fa-solid fa-circle-info text-purple-600 mt-0.5"></i>
                            <div>
                                <strong>Nasıl çalışır?</strong> İşyerinde yapılan işleri, kullanılan makineleri, kimyasalları veya ortamı günlük dille yazın. Bilge AI yalnızca <strong>onaylı risk kütüphanemizden</strong> en yakın maddeleri çeker; onayınızdan sonra matrise aktarılır ve dilediğiniz gibi ekleyip çıkarabilirsiniz.
                            </div>
                        </div>

                        <div>
                            <label for="bilgeCompanyDesc" class="block text-xs font-black text-slate-800 mb-1.5">
                                Firmayı ve işyerini kısaca anlatın
                            </label>
                            <textarea id="bilgeCompanyDesc" rows="5"
                                class="w-full rounded-2xl border-2 border-slate-200 focus:border-purple-500 focus:ring-2 focus:ring-purple-200 p-3.5 text-sm text-slate-900 leading-relaxed outline-none transition"
                                placeholder="Örn: 2 katlı oto tamir atölyesi. Araç kaldırma liftleri, kompresör, kaynak makinesi, boya kabini ve 12 çalışan var. Yağ ve tiner depolanıyor..."></textarea>
                        </div>

                        <div class="space-y-1.5">
                            <div class="text-[11px] font-bold text-slate-500">Hızlı etiket ekle:</div>
                            <div id="bilgeQuickTags" class="flex flex-wrap gap-1.5"></div>
                        </div>

                        <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <label class="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                                <input type="checkbox" id="bilgeIncludeEmergency" checked class="w-4 h-4 rounded accent-purple-600">
                                <span>Temel Acil Durum maddelerini de dahil et</span>
                            </label>
                            <div class="flex items-center gap-2 text-xs">
                                <span class="font-bold text-slate-600">Öneri sayısı:</span>
                                <select id="bilgeRecommendLimit" class="rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800">
                                    <option value="15">15 madde</option>
                                    <option value="30" selected>30 madde</option>
                                    <option value="45">45 madde</option>
                                    <option value="60">60 madde</option>
                                </select>
                            </div>
                        </div>

                        <div id="bilgeWizardErrorBox" class="hidden p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold"></div>
                    </div>

                    <!-- STEP B: Review Recommended Risks -->
                    <div id="bilgeWizardStepB" class="hidden space-y-3">
                        <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs">
                            <div class="flex items-center gap-2 flex-wrap">
                                <span id="bilgeResultSummary" class="font-extrabold text-slate-800"></span>
                                <span id="bilgeSelectedSummary" class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 font-black">Seçili: 0 / 0</span>
                            </div>
                            <div class="flex items-center gap-3 font-bold">
                                <button type="button" onclick="bilgeToggleAllRecommended(true)" class="text-emerald-700 hover:underline">Tümünü Seç</button>
                                <span class="text-slate-300">|</span>
                                <button type="button" onclick="bilgeToggleAllRecommended(false)" class="text-slate-500 hover:underline">Temizle</button>
                            </div>
                        </div>

                        <div id="bilgeRecommendedList" class="divide-y divide-slate-200 border border-slate-200 rounded-2xl bg-white overflow-hidden"></div>
                    </div>
                </div>

                <!-- Footer -->
                <div class="border-t border-slate-200 bg-slate-50 px-6 py-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div id="bilgeFooterLeft" class="flex items-center gap-2">
                        <button type="button" id="bilgeSkipBtn" onclick="closeBilgeWizard()" class="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700 transition">
                            Atla, Kendim Seçeceğim
                        </button>
                        <button type="button" id="bilgeBackBtn" onclick="bilgeBackToDescribe()" class="hidden px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700 transition">
                            ← Açıklamayı Düzenle
                        </button>
                    </div>
                    <div class="flex items-center gap-2">
                        <button type="button" id="bilgeFindBtn" onclick="runBilgeCompanyRecommend()" class="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black shadow-md shadow-purple-600/25 transition inline-flex items-center gap-1.5">
                            <i class="fa-solid fa-wand-magic-sparkles"></i>
                            <span>Bilge AI ile Riskleri Bul</span>
                        </button>
                        <button type="button" id="bilgeApplyBtn" onclick="applyBilgeRecommendedRisks()" class="hidden px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-md shadow-emerald-600/25 transition inline-flex items-center gap-1.5 disabled:opacity-40">
                            <i class="fa-solid fa-check"></i>
                            <span id="bilgeApplyBtnLabel">Seçilenleri Risk Matrisine Ekle</span>
                        </button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        const tagsWrap = modal.querySelector('#bilgeQuickTags');
        QUICK_TAGS.forEach(tag => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'px-2.5 py-1 rounded-full bg-white hover:bg-purple-100 border border-purple-200 text-purple-800 text-[11px] font-bold transition';
            btn.textContent = '+ ' + tag;
            btn.onclick = () => {
                const ta = document.getElementById('bilgeCompanyDesc');
                if (!ta) return;
                const cur = ta.value.trim();
                if (!cur.toLowerCase().includes(tag.toLowerCase())) {
                    ta.value = cur ? `${cur}, ${tag}` : tag;
                }
                ta.focus();
            };
            tagsWrap.appendChild(btn);
        });

        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeBilgeWizard();
        });

        return modal;
    }

    function showStep(step) {
        const isStepB = step === 'B';
        document.getElementById('bilgeWizardStepA')?.classList.toggle('hidden', isStepB);
        document.getElementById('bilgeWizardStepB')?.classList.toggle('hidden', !isStepB);
        document.getElementById('bilgeSkipBtn')?.classList.toggle('hidden', isStepB);
        document.getElementById('bilgeBackBtn')?.classList.toggle('hidden', !isStepB);
        document.getElementById('bilgeFindBtn')?.classList.toggle('hidden', isStepB);
        document.getElementById('bilgeApplyBtn')?.classList.toggle('hidden', !isStepB);
    }

    function updateSelectedCounters() {
        const total = wizardItems.length;
        const count = wizardSelectedIds.size;
        const selSum = document.getElementById('bilgeSelectedSummary');
        if (selSum) selSum.textContent = `Seçili: ${count} / ${total}`;
        const applyBtn = document.getElementById('bilgeApplyBtn');
        const applyLabel = document.getElementById('bilgeApplyBtnLabel');
        if (applyBtn) applyBtn.disabled = count === 0;
        if (applyLabel) applyLabel.textContent = `Seçilen ${count} Maddeyi Risk Matrisine Ekle`;
    }

    function renderRecommendedList() {
        const wrap = document.getElementById('bilgeRecommendedList');
        if (!wrap) return;
        if (wizardItems.length === 0) {
            wrap.innerHTML = `<div class="p-8 text-center text-sm text-slate-500 font-semibold">Bu açıklama için eklenecek yeni risk maddesi bulunamadı. Açıklamayı biraz daha detaylandırabilirsiniz.</div>`;
            updateSelectedCounters();
            return;
        }
        wrap.innerHTML = '';
        wizardItems.forEach(it => {
            const score = it.initial_score || 15;
            const badgeClass = score > 24 ? 'badge-red' : (score > 14 ? 'badge-orange' : (score > 7 ? 'badge-yellow' : 'badge-green'));
            const checked = wizardSelectedIds.has(it.id);
            const subLabel = it.sub_activity && it.sub_activity !== it.activity ? ` › ${it.sub_activity}` : '';
            const simBadge = it.is_emergency_default
                ? `<span class="px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-black">Acil Durum</span>`
                : `<span class="px-1.5 py-0.5 rounded-md bg-purple-100 text-purple-800 border border-purple-200 text-[10px] font-black">%${it.similarity_pct || 0} Uyum</span>`;

            const row = document.createElement('div');
            row.className = `p-3.5 flex items-start gap-3 cursor-pointer hover:bg-emerald-50/40 transition ${checked ? 'bg-emerald-50/50' : ''}`;
            row.innerHTML = `
                <input type="checkbox" value="${it.id}" ${checked ? 'checked' : ''} class="bilge-rec-chk w-4 h-4 mt-1 rounded accent-emerald-600 cursor-pointer shrink-0">
                <div class="flex-1 min-w-0 space-y-1">
                    <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold">${esc(it.activity || '-')}${esc(subLabel)}</span>
                        ${simBadge}
                    </div>
                    <div class="text-sm font-bold text-slate-900 leading-snug">${esc(it.danger || '-')}</div>
                    <div class="text-xs text-slate-600 leading-snug"><strong class="text-slate-700">Risk:</strong> ${esc(it.risk_effect || '-')}</div>
                    <div class="text-xs text-slate-600 leading-snug line-clamp-2"><strong class="text-slate-700">Önlem:</strong> ${esc(it.recommended_measures || '-')}</div>
                </div>
                <div class="shrink-0 flex flex-col items-center justify-center pl-2">
                    <span class="inline-flex items-center justify-center min-w-[34px] px-2 py-1 rounded-full text-white text-xs font-black ${badgeClass}">${score}</span>
                    <span class="text-[9px] text-slate-400 font-bold mt-0.5">Skor</span>
                </div>
            `;

            const chk = row.querySelector('.bilge-rec-chk');
            const syncRow = () => {
                if (chk.checked) wizardSelectedIds.add(it.id);
                else wizardSelectedIds.delete(it.id);
                row.classList.toggle('bg-emerald-50/50', chk.checked);
                updateSelectedCounters();
            };
            chk.addEventListener('change', syncRow);
            row.addEventListener('click', (e) => {
                if (e.target.closest('input')) return;
                chk.checked = !chk.checked;
                syncRow();
            });

            wrap.appendChild(row);
        });
        updateSelectedCounters();
    }

    async function openBilgeCompanyWizard(compIdArg) {
        const cid = parseInt(compIdArg || window.activeCompanyId || 0, 10) || 0;
        if (!cid) {
            alert('Lütfen önce bir firma seçiniz veya 1. Adımdan firma kaydediniz.');
            return;
        }
        wizardCompanyId = cid;
        wizardItems = [];
        wizardSelectedIds.clear();

        const modal = ensureModalDom();
        const errBox = document.getElementById('bilgeWizardErrorBox');
        if (errBox) { errBox.classList.add('hidden'); errBox.textContent = ''; }
        showStep('A');
        modal.classList.remove('hidden');

        // Load company metadata for display & default description hint
        try {
            const cRes = await fetch(`/api/companies/${cid}`);
            if (cRes.ok) {
                wizardCompanyMeta = await cRes.json();
                const parts = [
                    wizardCompanyMeta.name || '',
                    wizardCompanyMeta.nace_code ? `NACE: ${wizardCompanyMeta.nace_code}` : '',
                    wizardCompanyMeta.hazard_class || ''
                ].filter(Boolean);
                const metaEl = document.getElementById('bilgeWizardCompMeta');
                if (metaEl) metaEl.textContent = parts.join(' • ');
                const ta = document.getElementById('bilgeCompanyDesc');
                if (ta && !ta.value.trim() && wizardCompanyMeta.workplace_type) {
                    ta.value = wizardCompanyMeta.workplace_type;
                }
            }
        } catch (_) {}

        setTimeout(() => document.getElementById('bilgeCompanyDesc')?.focus(), 80);
    }

    async function maybeOpenBilgeWizardAfterStep1(compIdArg) {
        try {
            const res = await fetch('/api/bilge/status');
            if (!res.ok) return;
            const st = await res.json();
            if (st && st.available && st.ready) {
                await openBilgeCompanyWizard(compIdArg);
            }
        } catch (_) {
            // Silent no-op when Bilge AI microservice is offline
        }
    }

    function closeBilgeWizard() {
        const modal = document.getElementById('bilgeWizardModal');
        if (modal) modal.classList.add('hidden');
    }

    function bilgeBackToDescribe() {
        showStep('A');
    }

    function bilgeToggleAllRecommended(checked) {
        wizardSelectedIds.clear();
        if (checked) wizardItems.forEach(it => wizardSelectedIds.add(it.id));
        document.querySelectorAll('#bilgeRecommendedList .bilge-rec-chk').forEach(chk => {
            chk.checked = checked;
            chk.closest('div')?.classList.toggle('bg-emerald-50/50', checked);
        });
        updateSelectedCounters();
    }

    async function runBilgeCompanyRecommend() {
        const ta = document.getElementById('bilgeCompanyDesc');
        const errBox = document.getElementById('bilgeWizardErrorBox');
        const findBtn = document.getElementById('bilgeFindBtn');
        const desc = (ta ? ta.value : '').trim();
        if (desc.length < 5) {
            if (errBox) {
                errBox.textContent = 'Lütfen firmayı ve yapılan işleri birkaç kelimeyle anlatın (en az 5 karakter).';
                errBox.classList.remove('hidden');
            }
            ta?.focus();
            return;
        }

        const limit = parseInt(document.getElementById('bilgeRecommendLimit')?.value || '30', 10) || 30;
        const includeEmergency = !!document.getElementById('bilgeIncludeEmergency')?.checked;

        if (errBox) errBox.classList.add('hidden');
        if (findBtn) {
            findBtn.disabled = true;
            findBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Bilge AI analiz ediyor...</span>';
        }

        try {
            const res = await fetch('/api/bilge/recommend-company', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    companyId: wizardCompanyId || 0,
                    description: desc,
                    limit,
                    includeEmergency
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                if (errBox) {
                    errBox.textContent = data.error || 'Bilge AI servisi şu an yanıt vermiyor. "Atla, Kendim Seçeceğim" ile devam edebilirsiniz.';
                    errBox.classList.remove('hidden');
                }
                return;
            }
            wizardItems = Array.isArray(data.items) ? data.items : [];
            wizardSelectedIds = new Set(wizardItems.map(it => it.id));
            const sumEl = document.getElementById('bilgeResultSummary');
            if (sumEl) {
                sumEl.textContent = `Bilge AI ${wizardItems.length} uygun madde buldu (${data.elapsed_ms || 0} ms)`;
            }
            renderRecommendedList();
            showStep('B');
        } catch (err) {
            if (errBox) {
                errBox.textContent = 'Bağlantı hatası: ' + err.message;
                errBox.classList.remove('hidden');
            }
        } finally {
            if (findBtn) {
                findBtn.disabled = false;
                findBtn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> <span>Bilge AI ile Riskleri Bul</span>';
            }
        }
    }

    async function applyBilgeRecommendedRisks() {
        const ids = Array.from(wizardSelectedIds);
        if (!wizardCompanyId || ids.length === 0) return;
        const applyBtn = document.getElementById('bilgeApplyBtn');
        if (applyBtn) {
            applyBtn.disabled = true;
            applyBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Ekleniyor...</span>';
        }
        try {
            const res = await fetch(`/api/companies/${wizardCompanyId}/risks/import-batch`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(ids)
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Aktarım başarısız');

            closeBilgeWizard();
            if (typeof window.switchRiskSubTab === 'function') window.switchRiskSubTab('active');
            if (typeof window.loadCompanyRisks === 'function') await window.loadCompanyRisks();
            if (typeof window.showOfficeToast === 'function') {
                window.showOfficeToast(`Bilge AI: ${data.inserted != null ? data.inserted : ids.length} madde risk matrisine eklendi!`);
            }
        } catch (err) {
            alert('Hata: ' + err.message);
        } finally {
            if (applyBtn) {
                applyBtn.disabled = false;
                applyBtn.innerHTML = '<i class="fa-solid fa-check"></i> <span id="bilgeApplyBtnLabel">Seçilenleri Risk Matrisine Ekle</span>';
            }
        }
    }

    window.openBilgeCompanyWizard = openBilgeCompanyWizard;
    window.maybeOpenBilgeWizardAfterStep1 = maybeOpenBilgeWizardAfterStep1;
    window.closeBilgeWizard = closeBilgeWizard;
    window.bilgeBackToDescribe = bilgeBackToDescribe;
    window.bilgeToggleAllRecommended = bilgeToggleAllRecommended;
    window.runBilgeCompanyRecommend = runBilgeCompanyRecommend;
    window.applyBilgeRecommendedRisks = applyBilgeRecommendedRisks;
})();
