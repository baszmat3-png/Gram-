'use strict';
// Shared + mobile views: cook, prep, run flow, stock, count, barcode/batch, remain, log, receive, queue, transfers.
(() => {
  const { $, $$, esc, t } = G;
  G.sub = G.sub || {}; G.inp = G.inp || {};
  const ADM = ['org_admin', 'branch_admin'];
  const pg = (title, body, back, actions = '') => `<div class="mpage"><div class="phead">${back ? `<button class="sq" data-go="${back}">${G.S.lang === 'en' ? '←' : '→'}</button>` : ''}<h1>${title}</h1><span class="sp"></span>${actions}</div>${body}</div>`;
  const nv = (n) => String(Math.round(n * 1000) / 1000);
  const nm = (x) => (G.S.lang === 'en' && x.name_en) || x.name;
  const RC = { open: ['', t('قيد التنفيذ', 'In progress')], approved: ['ok', t('مكتمل', 'Done')], pending_review: ['warn', t('بانتظار المراجعة', 'Awaiting review')], discarded: ['bad', t('مرفوض', 'Discarded')] };
  const stat = (s) => `<span class="pill ${RC[s]?.[0] || ''}">${RC[s]?.[1] || s}</span>`;

  // ================= COOK (today's tasks) =================
  G.route('/cook', async () => {
    const d = await G.get('/tasks');
    const card = (r) => `<a class="task" href="#/run/${r.id}"><span class="tm">${G.img(r.image, r.emoji)}</span><div class="grow"><b>${esc(nm(r))}</b><small>${t('الهدف', 'Target')}: <span class="ltr">${G.num(r.target)}</span> ${G.unit(r.unit)}${r.status !== 'open' ? ` · ${t('الفعلي', 'Actual')}: <span class="ltr">${G.num(r.actual)}</span>` : ''}</small></div>${stat(r.status)}</a>`;
    return pg(t('طبخ اليوم', "Today's cooking"),
      `${d.open_old_n ? `<div class="alert warn">⚠ ${t(`${d.open_old_n} دفعات مفتوحة من أيام سابقة`, `${d.open_old_n} open batches from previous days`)}</div>${d.open_old.map(card).join('')}` : ''}
      <div class="lbl s">${t('مهام اليوم', 'Today')}</div>${d.today.length ? d.today.map(card).join('') : G.empty(t('لا توجد مهام اليوم — ابدأ دفعة جديدة', 'No tasks yet — start a new batch'), '🍳')}
      <a class="lnk" href="#/queue">${t('مهام سابقة', 'Previous tasks')} <b class="ltr">${d.previous}</b> ›</a><button class="fab" data-go="/prep" aria-label="+">+</button>`);
  });

  // ================= PREP (recipe picker) =================
  G.route('/prep', async () => {
    const rs = await G.api('GET', '/recipes');
    return pg(t('اختر وصفة', 'Choose a recipe'), `<input class="inp" placeholder="${t('ابحث…', 'Search…')}" data-inp="prep-q"><div class="rgrid" id="rg">${rs.map((r) => `<a class="rcard" data-n="${esc((r.name + ' ' + (r.name_en || '')).toLowerCase())}" href="#/run/new/${r.id}">${G.img(r.item_image || r.image, r.emoji, 'cover')}<b>${esc(nm(r))}</b><small>${r.station ? esc(r.station) + ' · ' : ''}<span class="ltr">${G.num(r.yield_qty)}</span> ${G.unit(r.yield_unit)}</small></a>`).join('')}</div>`, '/cook');
  });
  G.inp['prep-q'] = (el) => { const v = el.value.toLowerCase().trim(); $$('#rg .rcard').forEach((c) => { c.style.display = !v || c.dataset.n.includes(v) ? '' : 'none'; }); };

  // ================= RUN FLOW =================
  const RS = (G.RS = { ing: {}, steps: {} });
  G.route('/run/new/:rid', async (p) => {
    const r = await G.api('GET', '/recipes/' + p.rid); RS.recipe = r;
    return pg(t('الكمية', 'Quantity'), `<div class="card center">${G.img(r.item_image || r.image, r.emoji, 'big')}<h2>${esc(nm(r))}</h2><p class="mut">${t('كم تريد أن تنتج؟', 'How much do you want to make?')}</p>
      <div class="qrow"><button class="sq lg" data-act="q-step" data-d="-1">−</button><input class="inp qbig ltr" id="tq" type="number" inputmode="decimal" value="${r.yield_qty}" min="0" step="any"><button class="sq lg" data-act="q-step" data-d="1">+</button></div>
      <div class="mut">${G.unit(r.yield_unit)} · ${t('الوصفة الأساسية', 'base recipe')}: <span class="ltr">${G.num(r.yield_qty)}</span></div>
      <button class="btn primary lg block" data-act="run-start" style="margin-top:18px">${t('ابدأ الطبخ', 'Start cooking')}</button></div>`, '/prep');
  });
  G.act['q-step'] = (el) => { const i = $('#tq'), base = RS.recipe.yield_qty, st = base >= 1000 ? 500 : base >= 100 ? 50 : 1; i.value = Math.max(st, Math.round((+i.value || 0) + el.dataset.d * st)); };
  G.act['run-start'] = async () => { const v = +$('#tq').value; if (!(v > 0)) return G.toast(t('أدخل كمية صحيحة', 'Enter a valid quantity'), 'err'); const r = await G.api('POST', '/runs', { recipe_id: RS.recipe.id, target: v, branch_id: G.br() || 1 }); G.go('/run/' + r.id); };

  G.route('/run/:id', async (p) => {
    const r = await G.api('GET', '/runs/' + p.id);
    if (r.status !== 'open') return doneView(r);
    const rc = r.recipe; RS.run = r; RS.rc = rc; RS.adj = 1; RS.ing = {}; RS.steps = {}; RS.actual = r.target; RS.stage = 'cook';
    return { html: cookHTML(), after: () => {} };
  });
  const scaleOf = () => RS.run.scale * RS.adj;
  function cookHTML() {
    const r = RS.run, rc = RS.rc;
    return pg(esc(nm(rc)), `<div class="card"><div class="row"><span class="tm lg">${G.img(rc.item_image || rc.image, rc.emoji)}</span><div class="grow"><b>${t('الكمية المستهدفة', 'Target')}</b><div class="big ltr">${G.num(r.target)} <small>${G.unit(rc.yield_unit)}</small></div></div><button class="btn sm ghost" data-act="run-cancel">${t('إلغاء', 'Cancel')}</button></div></div>
      <div class="lbl s">${t('المكونات', 'Ingredients')} <small class="mut">${t('عدّل أي كمية ليُعاد حساب الباقي', 'edit any amount — others rescale')}</small></div>
      <div class="card ings">${rc.ings.map((g) => `<div class="ing"><span class="tm sm">${G.img(g.image, g.emoji)}</span><span class="grow">${esc(nm(g))}</span><input class="inp amt ltr" type="number" inputmode="decimal" step="any" data-inp="ing" data-id="${g.item_id}" data-base="${g.amount}" value="${nv(g.amount * RS.run.scale)}"><span class="u">${G.unit(g.unit)}</span></div>`).join('')}</div>
      <div class="lbl s">${t('الخطوات', 'Steps')}</div>
      ${rc.steps.map((s, i) => `<div class="step" id="st${i}"><div class="sn"><b>${i + 1}</b><small>${t('من', 'of')} ${rc.steps.length}</small></div><div class="grow">${s.image ? `<img class="simg" src="${esc(s.image)}" alt="" loading="lazy" data-act="zoom">` : ''}<p>${esc((G.S.lang === 'en' && s.text_en) || s.text)}</p></div><label class="chk"><input type="checkbox" data-chg="step-chk" data-i="${i}"><span></span></label></div>`).join('') || `<div class="empty">${t('لا توجد خطوات لهذه الوصفة', 'No steps')}</div>`}
      <div class="stickybar"><button class="btn primary lg block" data-act="run-next">${t('إكمال الكل والمتابعة', 'Complete all & continue')}</button></div>`, '/cook');
  }
  G.inp['ing'] = (el) => {
    const base = +el.dataset.base, v = parseFloat(el.value); if (!(v > 0)) return;
    RS.adj = v / (base * RS.run.scale); const k = RS.run.scale * RS.adj;
    $$('[data-inp=ing]').forEach((i) => { if (i !== el) i.value = nv(+i.dataset.base * k); });
  };
  G.act['step-chk'] = (el) => { el.closest('.step').classList.toggle('done', el.checked); };
  G.act.zoom = (el) => { const m = G.modal(`<img src="${esc(el.src)}" style="width:100%;display:block;border-radius:12px">`, 'sm'); };
  G.act['run-cancel'] = async () => { if (!(await G.confirm(t('إلغاء هذه المهمة؟', 'Cancel this task?')))) return; await G.api('POST', `/runs/${RS.run.id}/cancel`, {}); G.go('/cook'); };
  G.act['run-next'] = async () => {
    const undone = $$('.step input:not(:checked)').length;
    if (undone && !(await G.confirm(t(`لم تؤكد ${undone} خطوات. المتابعة؟`, `${undone} steps not ticked. Continue?`), t('متابعة', 'Continue')))) return;
    RS.ing = {}; $$('[data-inp=ing]').forEach((i) => { RS.ing[i.dataset.id] = +i.value; });
    $('#content').innerHTML = outHTML();
  };
  function outHTML() {
    const rc = RS.rc, r = RS.run;
    return pg(t('الكمية الناتجة', 'Output'), `<div class="card center"><h2>${esc(nm(rc))}</h2><p class="mut">${t('كم أنتجت فعلياً؟', 'How much did you actually produce?')}</p>
      <div class="qrow"><input class="inp qbig ltr" id="act" type="number" inputmode="decimal" step="any" value="${RS.actual}"></div><div class="mut">${G.unit(rc.yield_unit)} · ${t('المستهدف', 'target')} <span class="ltr">${G.num(r.target)}</span></div>
      <button class="btn primary lg block" data-act="run-out" style="margin-top:18px">${t('التالي', 'Next')}</button></div>`);
  }
  G.act['run-out'] = () => {
    const v = +$('#act').value; if (!(v >= 0) || $('#act').value === '') return G.toast(t('أدخل الكمية', 'Enter the quantity'), 'err');
    RS.actual = v; if (v < RS.run.target * 0.995) { RS.reason = ''; $('#content').innerHTML = reasonHTML(); } else submitRun();
  };
  function reasonHTML() {
    const R = G.REASON(), ic = { materials_short: '📉', production_short: '🍳', waste: '🗑', recipe_change: '📝', measure_fix: '⚖', other: '⋯' };
    const miss = RS.run.target - RS.actual, pc = (miss / RS.run.target) * 100;
    return pg(t('سبب النقص', 'Reason for shortfall'), `<div class="alert warn">${t('الناتج أقل من المستهدف', 'Output below target')}: <b class="ltr">${G.num(RS.actual)}</b> / <b class="ltr">${G.num(RS.run.target)}</b> (−${pc.toFixed(1)}%)</div>
      <div class="reasons">${Object.entries(R).map(([k, v]) => `<button class="reason" data-act="reason" data-k="${k}"><i>${ic[k]}</i>${v}</button>`).join('')}</div>
      <label class="lbl">${t('ملاحظة (اختياري)', 'Note (optional)')}</label><textarea class="inp" id="rnote" rows="2" maxlength="300"></textarea>
      <div class="stickybar"><button class="btn primary lg block" id="rnext" data-act="run-submit" disabled>${t('التالي', 'Next')}</button></div>`);
  }
  G.act.reason = (el) => { RS.reason = el.dataset.k; $$('.reason').forEach((b) => b.classList.toggle('on', b === el)); $('#rnext').disabled = false; };
  G.act['run-submit'] = () => submitRun();
  async function submitRun() {
    const body = { actual: RS.actual, ing: RS.ing, reason: RS.reason, note: $('#rnote')?.value || '' };
    try { const o = await G.api('POST', `/runs/${RS.run.id}/finish`, body); G.go('/run/' + RS.run.id); } catch (_) {}
  }
  function doneView(r) {
    const b = r.batch, rc = r.recipe;
    return pg(t('تم', 'Done'), `<div class="card center"><div class="okmark">✓</div><h2>${esc(nm(rc))}</h2><div class="big ltr">${G.num(r.actual)} <small>${G.unit(rc.yield_unit)}</small></div>${stat(r.status)}
      ${b ? `<div class="label"><div class="lt">${esc(nm(rc))}</div>${G.barcode(b.code)}<div class="lc ltr">${b.code}</div><small>${t('أُنتج', 'Produced')} ${G.date(b.produced_at)} · ${t('ينتهي', 'Expires')} ${G.date(b.expires_at, false)}</small></div><div class="row center"><button class="btn" data-act="print-label" data-code="${b.code}">🖨 ${t('طباعة الملصق', 'Print label')}</button><button class="btn" data-go="/b/${b.code}">${t('فتح الحاوية', 'Open container')}</button></div>` : ''}
      <button class="btn primary block" data-go="/cook" style="margin-top:14px">${t('رجوع للمهام', 'Back to tasks')}</button></div>`, '/cook');
  }
  G.act['print-label'] = async (el) => {
    const b = await G.api('GET', '/batches/' + el.dataset.code);
    let pa = $('#printarea'); if (!pa) { pa = document.createElement('div'); pa.id = 'printarea'; document.body.appendChild(pa); }
    pa.innerHTML = `<div class="lab"><b>${esc(nm(b))}</b>${G.barcode(b.code, 60)}<div class="ltr">${b.code}</div><small>${G.date(b.produced_at)} → ${G.date(b.expires_at, false)}</small></div>`; setTimeout(() => window.print(), 80);
  };

  // ================= STOCK =================
  G.route('/stock', async () => {
    const ls = await G.get('/locations/stock'), all = G.S.user.role === 'org_admin' && !G.br();
    if (all) return pg(t('المخزون حسب الفرع', 'Stock by branch'), `<div class="empty">${t('اختر فرعاً من القائمة العلوية لعرض مخزونه', 'Pick a branch from the top bar')}</div>`) ;
    const rows = await G.api('GET', '/stock' + G.qs({ limit: 300 }));
    return { html: pg(t('المخزون', 'Stock') + ` — ${esc(G.branchName(G.br()))}`, `<div class="locs">${ls.map((l) => `<div class="loc"><b>${esc((G.S.lang === 'en' && l.name_en) || l.name)}</b><small>${l.items} ${t('صنف', 'items')}</small></div>`).join('')}</div>
      <div class="row"><input class="inp grow" placeholder="${t('ابحث…', 'Search…')}" data-inp="stock-q"><select class="inp" data-chg="stock-kind" style="width:auto"><option value="">${t('الكل', 'All')}</option><option value="raw">${t('مواد خام', 'Raw')}</option><option value="prep">${t('محضّرة', 'Prepared')}</option></select></div><div id="stl">${stockList(rows)}</div>`, ''), after: () => { ST.rows = rows; } };
  });
  const ST = {};
  function stockList(d) {
    const b = G.br() || d.branches[0], k = 'b' + b;
    return `<div class="tbw"><table class="tbl"><thead><tr><th></th><th>${t('الصنف', 'Item')}</th><th>${t('الكمية', 'Qty')}</th></tr></thead><tbody>${d.rows.map((r) => { const v = r[k]; return `<tr><td class="w40"><span class="tm sm">${G.img(r.image, r.emoji)}</span></td><td>${esc(nm(r))}${r.kind === 'prep' ? ` <span class="pill">${t('محضّر', 'prep')}</span>` : ''}</td><td class="${v <= (r.min_qty || 0) && r.min_qty ? 'neg' : ''}">${G.qty(v, r.unit)}</td></tr>`; }).join('') || `<tr><td colspan="3">${G.empty(t('لا نتائج', 'No results'))}</td></tr>`}</tbody></table></div>`;
  }
  const stockReload = async () => { const d = await G.api('GET', '/stock' + G.qs({ limit: 300, q: ST.q, kind: ST.kind })); $('#stl').innerHTML = stockList(d); };
  G.inp['stock-q'] = G.debounce((el) => { ST.q = el.value; stockReload(); });
  G.act['stock-kind'] = (el) => { ST.kind = el.value; stockReload(); };

  // ================= COUNT =================
  G.route('/count', async () => {
    if (G.S.user.role === 'org_admin' && !G.br()) return pg(t('الجرد', 'Inventory count'), `<div class="empty">${t('اختر فرعاً من القائمة العلوية', 'Pick a branch from the top bar')}</div>`);
    const ls = await G.get('/counts/locations');
    return pg(t('الجرد', 'Inventory count'), `<p class="mut">${t('اختر موقع التخزين الذي تريد جرده', 'Choose a storage location to count')}</p>${ls.map((l) => `<button class="rowcard" data-act="count-open" data-loc="${l.id}"><span class="tm">🗄</span><div class="grow"><b>${esc((G.S.lang === 'en' && l.name_en) || l.name)}</b><small>${l.n} ${t('صنف', 'items')}${l.last_closed ? ` · ${t('آخر جرد', 'last')} ${G.ago(l.last_closed)}` : ''}</small></div>${l.open_count ? G.pill(t('جارٍ', 'open'), 'warn') : ''}<span>›</span></button>`).join('')}`);
  });
  G.act['count-open'] = async (el) => { const c = await G.api('POST', '/counts', { location_id: +el.dataset.loc }); G.go('/count/' + c.id); };
  G.route('/count/:id', async (p) => {
    const c = await G.api('GET', '/counts/' + p.id);
    return pg(`${t('جرد', 'Count')} — ${esc(c.location)}`, `<div class="progress"><i style="width:${(c.done / Math.max(1, c.items.length)) * 100}%"></i></div><p class="mut">${c.done}/${c.items.length}</p>
      ${c.items.map((x) => { const diff = x.counted != null ? x.counted - x.expected : null; return `<div class="cnt ${x.counted != null ? 'done' : ''}"><span class="tm sm">${G.img(x.image, x.emoji)}</span><div class="grow"><b>${esc(nm(x))}</b><small>${t('المتوقع', 'Expected')} <span class="ltr">${G.num(x.expected)}</span> ${G.unit(x.unit)}${diff != null && Math.abs(diff) > 1e-9 ? ` · <b class="${diff < 0 ? 'neg' : 'pos'} ltr">${diff > 0 ? '+' : ''}${G.num(diff)}</b>` : ''}</small></div><input class="inp amt ltr" type="number" inputmode="decimal" step="any" placeholder="—" value="${x.counted ?? ''}" data-chg="count-line" data-cid="${c.id}" data-item="${x.item_id}"></div>`; }).join('') || G.empty(t('لا أصناف في هذا الموقع', 'No items here'))}
      ${c.status === 'open' ? `<div class="stickybar"><button class="btn primary lg block" data-act="count-close" data-cid="${c.id}">${t('إنهاء الجرد وتطبيق الفروقات', 'Finish & apply differences')}</button></div>` : G.pill(t('مغلق', 'Closed'))}`, '/count');
  });
  G.act['count-line'] = async (el) => { if (el.value === '') return; try { await G.api('POST', `/counts/${el.dataset.cid}/line`, { item_id: +el.dataset.item, counted: +el.value }); el.closest('.cnt').classList.add('done'); } catch (_) {} };
  G.act['count-close'] = async (el) => { if (!(await G.confirm(t('سيتم تعديل المخزون حسب العدّ الفعلي. متأكد؟', 'Stock will be adjusted to your counts. Sure?'), t('إنهاء', 'Finish')))) return; await G.api('POST', `/counts/${el.dataset.cid}/close`, {}); G.toast(t('تم الجرد', 'Count saved')); G.go('/count'); };

  // ================= BARCODE / BATCH =================
  G.route('/barcode', () => ({ html: pg(t('مسح الباركود', 'Scan barcode'), `<div class="scanbox" id="sb"><div class="reticle"></div><div class="nocam">${t('الكاميرا غير متاحة — أدخل الرمز يدوياً', 'Camera unavailable — enter code manually')}</div></div>
    <form class="row" data-sub="code"><input class="inp ltr grow" name="code" placeholder="B-000629" autocomplete="off" autocapitalize="characters"><button class="btn primary">${t('فتح', 'Open')}</button></form>
    <a class="lnk" href="#/remain">${t('ما الذي ما زال خارج المخزن؟', "What's still out?")} ›</a>`), after: async () => { const s = await G.scanner($('#sb'), (c) => G.go('/b/' + encodeURIComponent(c))); G.cleanup.push(() => s.fn()); } }));
  G.sub.code = (f) => { const v = f.code.value.trim(); if (v) G.go('/b/' + encodeURIComponent(v)); };

  const B = {};
  G.route('/b/:code', async (p) => {
    const b = await G.api('GET', '/batches/' + encodeURIComponent(p.code)); B.b = b;
    const st = b.status === 'discarded' ? ['bad', t('ملغاة', 'Discarded')] : b.expired ? ['bad', t('منتهية', 'Expired')] : b.qty <= 0 ? ['', t('فارغة', 'Empty')] : ['ok', t('صالحة', 'Fresh')];
    return pg(esc(nm(b)), `<div class="card center"><span class="tm lg">${G.img(b.image, b.emoji)}</span><div class="ltr code">${b.code}</div>${G.pill(st[1], st[0])}
      <div class="big ltr">${G.num(b.qty)} <small>/ ${G.num(b.qty0)} ${G.unit(b.unit)}</small></div><small class="mut">${t('أُنتجت', 'Produced')} ${G.date(b.produced_at)} · ${t('تنتهي', 'Expires')} ${G.date(b.expires_at, false)}</small></div>
      ${b.older_open ? `<div class="alert warn">⚠ ${t(`توجد حاوية أقدم مفتوحة (${b.older_open.code}) — استخدمها أولاً`, `An older open container exists (${b.older_open.code}) — use it first`)} <a href="#/b/${b.older_open.code}">${t('فتحها', 'Open')}</a></div>` : ''}
      ${b.status !== 'discarded' ? `<div class="lbl s">${t('ماذا ستفعل بها؟', 'What will you do?')}</div><div class="acts3"><button class="act" data-act="b-do" data-t="withdraw" ${b.qty <= 0 ? 'disabled' : ''}><i>↗</i>${t('سحب', 'Withdraw')}</button><button class="act" data-act="b-do" data-t="return" ${b.qty >= b.qty0 ? 'disabled' : ''}><i>↩</i>${t('إرجاع', 'Return')}</button><button class="act" data-act="b-do" data-t="waste" ${b.qty <= 0 ? 'disabled' : ''}><i>🗑</i>${t('هدر', 'Waste')}</button></div>` : ''}
      <div class="row center"><button class="btn sm ghost" data-act="print-label" data-code="${b.code}">🖨 ${t('طباعة ملصق', 'Print label')}</button></div>`, '/barcode');
  });
  G.act['b-do'] = (el) => {
    const b = B.b, ty = el.dataset.t, max = ty === 'return' ? b.qty0 - b.qty : b.qty, T = { withdraw: t('سحب', 'Withdraw'), return: t('إرجاع', 'Return'), waste: t('هدر', 'Waste') }[ty];
    const m = G.modal(`<form class="mb" data-sub="b-go"><h3>${T} — ${esc(nm(b))}</h3><div class="qrow"><button type="button" class="sq lg" data-act="bq" data-d="-1">−</button><input class="inp qbig ltr" name="qty" type="number" step="any" inputmode="decimal" value="${nv(Math.min(max, ty === 'withdraw' ? Math.max(1, max / 4) : max))}" max="${max}"><button type="button" class="sq lg" data-act="bq" data-d="1">+</button></div><small class="mut">${t('الحد الأقصى', 'Max')} <span class="ltr">${G.num(max)}</span> ${G.unit(b.unit)}</small>
      ${ty === 'waste' ? `<label class="lbl">${t('السبب', 'Reason')}</label><select class="inp" name="reason"><option value="expired">${t('منتهية', 'Expired')}</option><option value="spoiled">${t('تالفة', 'Spoiled')}</option><option value="spill">${t('انسكاب', 'Spill')}</option><option value="other">${t('أخرى', 'Other')}</option></select>` : ''}
      ${ty === 'withdraw' && b.older_open ? `<div class="alert warn">${t('توجد حاوية أقدم. هل تريد السحب من هذه على أي حال؟', 'An older container exists. Withdraw from this one anyway?')}</div>` : ''}
      <input type="hidden" name="type" value="${ty}"><div class="row end" style="margin-top:14px"><button type="button" class="btn" data-act="x-close">${t('إلغاء', 'Cancel')}</button><button class="btn primary">${ty === 'withdraw' && b.older_open ? t('خذ هذه على أي حال', 'Take this anyway') : t('تأكيد', 'Confirm')}</button></div></form>`, 'sm');
  };
  G.act.bq = (el) => { const i = el.closest('form').qty, st = Math.max(1, Math.pow(10, Math.floor(Math.log10(Math.max(1, B.b.qty0))) - 1)); i.value = Math.max(0, +i.value + el.dataset.d * st); };
  G.act['x-close'] = (el) => el.closest('.overlay').close();
  G.sub['b-go'] = async (f) => {
    const o = G.form(f); if (B.b.expired && o.type === 'withdraw') { if (!(await G.confirm(t('هذه الحاوية منتهية الصلاحية. السحب على أي حال؟', 'Container expired. Withdraw anyway?')))) return; o.confirm_expired = true; }
    try { await G.api('POST', `/batches/${B.b.code}/action`, o); f.closest('.overlay').close(); G.toast(t('تم', 'Done')); G.render(); } catch (_) {}
  };

  // ================= REMAIN / LOG =================
  G.route('/remain', async () => {
    const r = await G.get('/outstanding');
    return pg(t('ما زال خارج المخزن', 'Still out'), r.map((x) => `<a class="rowcard" href="#/b/${x.code}"><span class="tm">${G.img(x.image, x.emoji)}</span><div class="grow"><b>${esc(x.name)}</b><small class="ltr">${x.code}</small></div><span>${G.qty(x.qty, x.unit)}</span></a>`).join('') || G.empty(t('كل شيء في مكانه', 'Everything is back'), '✓'), '/barcode');
  });
  G.route('/log', async () => {
    const r = await G.get('/scans'), A = { withdraw: t('سحب', 'Withdraw'), return: t('إرجاع', 'Return'), waste: t('هدر', 'Waste') };
    return pg(t('سجل المسح', 'Scan log'), `<div class="tbw"><table class="tbl"><thead><tr><th>${t('الوقت', 'Time')}</th><th>${t('الرمز', 'Code')}</th><th>${t('الإجراء', 'Action')}</th><th>${t('الكمية', 'Qty')}</th><th>${t('المستخدم', 'User')}</th></tr></thead><tbody>${r.map((s) => `<tr><td>${G.date(s.ts)}</td><td class="ltr"><a href="#/b/${s.code}">${s.code}</a></td><td>${A[s.action] || s.action}</td><td>${G.qty(s.qty, s.unit)}</td><td>${esc(s.user || '')}</td></tr>`).join('') || `<tr><td colspan="5">${G.empty(t('لا سجلات', 'No scans'))}</td></tr>`}</tbody></table></div>`);
  });

  // ================= RECEIVE =================
  G.route('/recv', async () => {
    const pos = (await G.api('GET', '/purchase-orders')).filter((p) => p.status === 'sent');
    return pg(t('الاستلام', 'Receiving'), `${pos.length ? `<div class="lbl s">${t('أوامر الشراء المنتظرة', 'Orders waiting')}</div>` : ''}${pos.map((p) => `<div class="rowcard"><span class="tm">📥</span><div class="grow"><b class="ltr">${p.code}</b><small>${esc(p.supplier)} · ${p.lines} ${t('صنف', 'lines')}</small></div><button class="btn sm primary" data-act="po-recv" data-id="${p.id}">${t('استلام', 'Receive')}</button></div>`).join('') || G.empty(t('لا أوامر شراء بانتظار الاستلام', 'No purchase orders waiting'), '📭')}
      <a class="lnk" href="#/transfers">${t('تحويلات واردة', 'Incoming transfers')} ›</a>`);
  });
  G.act['po-recv'] = async (el) => { if (!(await G.confirm(t('تأكيد استلام كل أصناف أمر الشراء؟', 'Confirm receiving all lines?'), t('استلام', 'Receive')))) return; await G.api('POST', `/purchase-orders/${el.dataset.id}/receive`, {}); G.toast(t('تم الاستلام', 'Received')); G.render(); };

  // ================= QUEUE =================
  G.route('/queue', async () => {
    const [runs, pos, tr] = await Promise.all([G.get('/runs', { status: 'open' }), G.api('GET', '/purchase-orders'), G.api('GET', '/transfers')]);
    const sp = pos.filter((p) => p.status === 'sent'), tt = tr.filter((x) => x.status !== 'received');
    return pg(t('الطابور', 'Queue'), `<div class="lbl s">${t('طبخ مفتوح', 'Open cooking')} (${runs.length})</div>${runs.map((r) => `<a class="rowcard" href="#/run/${r.id}"><span class="tm">${G.img(r.image, r.emoji)}</span><div class="grow"><b>${esc(nm(r))}</b><small>${G.ago(r.started_at)}</small></div><span>›</span></a>`).join('') || `<p class="mut">—</p>`}
      <div class="lbl s">${t('أوامر شراء', 'Purchase orders')} (${sp.length})</div>${sp.map((p) => `<div class="rowcard"><span class="tm">🧾</span><div class="grow"><b class="ltr">${p.code}</b><small>${esc(p.supplier)}</small></div></div>`).join('') || `<p class="mut">—</p>`}
      <div class="lbl s">${t('تحويلات', 'Transfers')} (${tt.length})</div>${tt.map((x) => `<a class="rowcard" href="#/transfer/${x.code}"><span class="tm">⇄</span><div class="grow"><b class="ltr">${x.code}</b><small>${esc(x.from_name)} → ${esc(x.to_name)}</small></div>${tpill(x.status)}</a>`).join('') || `<p class="mut">—</p>`}`);
  });

  // ================= TRANSFERS =================
  const TS = () => ({ requested: [t('مطلوب', 'Requested'), 'warn'], sent: [t('مُرسل', 'Sent'), ''], received: [t('مستلم', 'Received'), 'ok'] });
  const tpill = (s) => G.pill(TS()[s]?.[0] || s, TS()[s]?.[1] || '');
  G.route('/transfers', async () => {
    const r = await G.api('GET', '/transfers');
    return pg(t('التحويلات', 'Transfers'), `${r.map((x) => `<a class="rowcard" href="#/transfer/${x.code}"><span class="tm">⇄</span><div class="grow"><b class="ltr">${x.code}</b><small>${esc(x.from_name)} → ${esc(x.to_name)} · ${x.n} ${t('أصناف', 'items')} · ${G.date(x.created_at, false)}</small></div>${tpill(x.status)}</a>`).join('') || G.empty(t('لا تحويلات', 'No transfers'), '⇄')}<button class="fab" data-act="tr-new" aria-label="+">+</button>`);
  });
  G.route('/transfer/:code', async (p) => {
    const x = await G.api('GET', '/transfers/' + p.code), E = { requested: t('طُلب', 'Requested'), sent: t('أُرسل', 'Sent'), received: t('استُلم', 'Received') };
    const myTo = G.S.user.role === 'org_admin' || G.S.user.branch_id === x.to_branch, myFrom = G.S.user.role === 'org_admin' || G.S.user.branch_id === x.from_branch;
    return { html: pg(`<span class="ltr">${x.code}</span>`, `<div class="card"><div class="row"><b>${esc(x.from_name)} → ${esc(x.to_name)}</b><span class="sp"></span>${tpill(x.status)}</div></div>
      <div class="tbw"><table class="tbl"><thead><tr><th>${t('الصنف', 'Item')}</th><th>${t('المطلوب', 'Req.')}</th><th>${t('المُرسل', 'Sent')}</th><th>${t('المستلم', 'Recv.')}</th></tr></thead><tbody>${x.lines.map((l) => `<tr><td>${esc(l.name)}</td><td>${G.qty(l.requested || l.sent, l.unit)}</td><td>${x.status === 'requested' && myFrom ? `<input class="inp amt ltr" type="number" step="any" data-tl="s" data-id="${l.id}" value="${l.requested}">` : l.sent != null ? G.qty(l.sent, l.unit) : '—'}</td><td>${x.status === 'sent' && myTo ? `<input class="inp amt ltr" type="number" step="any" data-tl="r" data-id="${l.id}" value="${l.sent}">` : l.received != null ? G.qty(l.received, l.unit) : '—'}</td></tr>`).join('')}</tbody></table></div>
      ${x.status === 'requested' && myFrom ? `<button class="btn primary block lg" data-act="tr-send" data-code="${x.code}">${t('إرسال', 'Send')}</button>` : ''}${x.status === 'sent' && myTo ? `<button class="btn primary block lg" data-act="tr-recv" data-code="${x.code}">${t('تأكيد الاستلام', 'Confirm receipt')}</button>` : ''}
      <div class="lbl s">${t('من ومتى', 'Who & when')}</div><div class="tl">${x.events.map((e) => `<div><i></i><b>${E[e.kind] || e.kind}</b><small>${esc(e.user || '')} · ${G.date(e.ts)}</small></div>`).join('')}</div>`, '/transfers') };
  });
  const collect = (k) => { const o = {}; $$(`[data-tl=${k}]`).forEach((i) => { o[i.dataset.id] = +i.value; }); return o; };
  G.act['tr-send'] = async (el) => { await G.api('POST', `/transfers/${el.dataset.code}/send`, { sent: collect('s') }); G.toast(t('تم الإرسال', 'Sent')); G.render(); };
  G.act['tr-recv'] = async (el) => { await G.api('POST', `/transfers/${el.dataset.code}/receive`, { received: collect('r') }); G.toast(t('تم الاستلام', 'Received')); G.render(); };
  G.act['tr-new'] = async () => {
    const items = (await G.api('GET', '/items' + G.qs({ kind: 'raw', limit: 400 }))).rows || [], me = G.br() || 1, others = G.S.branches.filter((b) => b.id !== me);
    G.modal(`<form class="mb" data-sub="tr-go"><h3>${t('طلب تحويل جديد', 'New transfer request')}</h3><label class="lbl">${t('من فرع', 'From branch')}</label><select class="inp" name="from_branch">${others.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select>
      <label class="lbl">${t('الصنف', 'Item')}</label><select class="inp" name="item_id">${items.map((i) => `<option value="${i.id}">${esc(i.name)} (${G.unit(i.unit)})</option>`).join('')}</select><label class="lbl">${t('الكمية', 'Quantity')}</label><input class="inp ltr" name="qty" type="number" step="any" min="0" required>
      <div class="row end" style="margin-top:14px"><button type="button" class="btn" data-act="x-close">${t('إلغاء', 'Cancel')}</button><button class="btn primary">${t('طلب', 'Request')}</button></div></form>`, 'sm');
  };
  G.sub['tr-go'] = async (f) => { const o = G.form(f); try { const r = await G.api('POST', '/transfers', { from_branch: +o.from_branch, to_branch: G.br() || 1, lines: [{ item_id: +o.item_id, qty: +o.qty }] }); f.closest('.overlay').close(); G.go('/transfer/' + r.code); } catch (_) {} };
})();
