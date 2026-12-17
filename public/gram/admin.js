'use strict';
// Desktop admin views: home/chat, items, recipes, runs, purchase orders, reports, team, labels, settings.
(() => {
  const { $, $$, esc, t, fmt } = G;
  const ADM = ['org_admin', 'branch_admin'];
  G.sub = G.sub || {}; G.inp = G.inp || {};
  document.addEventListener('submit', (e) => { const f = e.target.closest('[data-sub]'); if (f && G.sub[f.dataset.sub]) { e.preventDefault(); G.sub[f.dataset.sub](f, e); } });
  document.addEventListener('input', (e) => { const a = e.target.closest('[data-inp]'); if (a && G.inp[a.dataset.inp]) G.inp[a.dataset.inp](a, e); });
  const head = (title, actions = '', back = '') => `<div class="phead">${back ? `<button class="sq" data-go="${back}">${G.S.lang === 'en' ? '←' : '→'}</button>` : ''}<h1>${title}</h1><span class="sp"></span>${actions}</div>`;
  const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const kpi = (ico, label, val, sub = '') => `<div class="kpi"><i>${ico}</i><div><small>${label}</small><b class="ltr">${val}</b>${sub ? `<small>${sub}</small>` : ''}</div></div>`;
  const csv = (name, head, rows) => { const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"'; const txt = '\ufeff' + [head, ...rows].map((r) => r.map(q).join(',')).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const defRange = () => ({ from: G.ymd(Date.now() - 30 * 864e5), to: G.ymd(Date.now()) });
  const dateFilters = (r, key) => `<label class="flt">${t('من', 'From')} <input type="date" data-inp="${key}-from" value="${r.from}"></label><label class="flt">${t('إلى', 'To')} <input type="date" data-inp="${key}-to" value="${r.to}"></label>`;

  // =============== HOME (assistant) ===============
  G.chat = G.chat || [];
  const sugg = () => [t('كم brisket burger تم استخدامه خلال آخر شهر', 'How much brisket burger was used in the last month'), t('كم تكلّفت المشتريات هذا الأسبوع', 'What did we spend on purchases this week'), t('كم الهدر في أرز بالشعيرية', 'How much vermicelli rice was wasted'), t('ما رصيد لبنة', 'Stock of labneh')];
  G.route('/home', async () => {
    const s = await G.get('/summary'); G.S.sum = s;
    const msgs = G.chat.map((m) => m.u ? `<div class="msg me">${esc(m.u)}</div>` : `<div class="msg ai">${m.busy ? `<div class="th">${t('التفكير', 'Thinking')} ›</div><span class="spin sm"></span> ${t('جارٍ إعداد العرض…', 'Preparing…')}` : md(m.a ?? m.text) + (m.link ? `<div style="margin-top:10px"><button class="btn sm" data-go="${m.link.slice(1)}">${t('فتح التقرير', 'Open report')} ←</button></div>` : '')}</div>`).join('');
    return { html: `<div class="chatw">${G.chat.length ? `<div class="msgs" id="msgs">${msgs}</div>` : `<div class="hero"><div class="logo"><small>YABA</small>GRAM</div><p>${t(`أهلاً بعودتك يا ${esc(G.S.user.name.split(' ')[0])}. ماذا تود أن تفعل اليوم؟`, `Welcome back, ${esc(G.S.user.name.split(' ')[0])}. What would you like to do today?`)}</p>
      <div class="kpis">${kpi('☑', t('بانتظار المراجعة', 'Awaiting review'), s.review)}${kpi('▤', t('حاويات مفتوحة', 'Open containers'), s.open_batches, s.expired ? t(`${s.expired} منتهية`, `${s.expired} expired`) : '')}${kpi('⇄', t('تحويلات جارية', 'Active transfers'), s.transfers)}${kpi('🧾', t('أوامر شراء مرسلة', 'POs sent'), s.po_waiting)}</div>
      <div class="chips">${sugg().map((x) => `<button class="chip" data-act="chat-ask" data-q="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`}
      <form class="chatin" data-sub="chat"><input name="q" id="chq" placeholder="${t('اكتب إلى GRAM…', 'Ask GRAM…')}" autocomplete="off" maxlength="300"><button class="send" id="chs" disabled>↑</button></form></div>`, after: () => { const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight; $('#chq')?.focus(); } };
  }, { roles: ADM, mobile: false });
  document.addEventListener('input', (e) => { if (e.target.id === 'chq') $('#chs').disabled = !e.target.value.trim(); });
  async function ask(q) {
    G.chat.push({ u: q }); G.chat.push({ busy: 1 }); G.render();
    try { const a = await G.api('POST', '/chat', { q, branch: G.br() }); G.chat[G.chat.length - 1] = a; } catch (e) { G.chat[G.chat.length - 1] = { a: e.message }; }
    G.render();
  }
  G.sub.chat = (f) => { const q = f.q.value.trim(); if (q) ask(q); };
  G.act['chat-ask'] = (el) => ask(el.dataset.q);
  G.act['chat-new'] = () => { G.chat = []; G.render(); };

  // =============== REVIEW ===============
  const REASON = () => ({ materials_short: t('نقص بالمواد', 'Short on materials'), production_short: t('نقص بالإنتاج', 'Production shortfall'), waste: t('هدر', 'Waste'), recipe_change: t('تغيير بالوصفة', 'Recipe change'), measure_fix: t('تصحيح بالقياس', 'Measurement fix'), other: t('سبب آخر', 'Other') });
  G.REASON = REASON;
  G.route('/review', async () => {
    const d = await G.get('/review'), R = REASON();
    const card = (r) => { const diff = r.target ? ((r.actual - r.target) / r.target) * 100 : 0; return `<div class="card rv"><div class="row">${G.img(r.image, r.emoji, 'sm')}<div class="grow"><b>${esc(r.name)}</b><small class="mut">${esc(r.user || '')} · ${G.date(r.finished_at)}</small></div></div>
      <div class="cmp bad"><div><small>${t('الهدف', 'Target')}</small><b class="ltr">${G.num(r.target)} ${G.unit(r.unit)}</b></div><div><small>${t('الفعلي', 'Actual')}</small><b class="ltr">${G.num(r.actual)} ${G.unit(r.unit)} ↓</b></div><div><small>${t('الفرق', 'Diff')}</small><b class="ltr">${diff.toFixed(1)}%</b></div></div>
      <div class="kv"><small>${t('السبب', 'Reason')}</small><b>${esc(R[r.reason] || r.reason || '—')}</b></div>${r.note ? `<div class="kv"><small>${t('ملاحظة', 'Note')}</small><span>${esc(r.note)}</span></div>` : ''}
      <div class="row"><button class="btn primary grow" data-act="rv-ok" data-id="${r.id}">${t('اعتماد', 'Approve')} ✓</button><button class="btn grow" data-act="rv-no" data-id="${r.id}">🗑 ${t('إهدار', 'Discard')}</button></div></div>`; };
    return `${head(t('للمراجعة', 'Needs review'))}<div class="grid2">${d.items.map(card).join('') || G.empty(t('لا شيء بانتظار المراجعة', 'Nothing to review'), '✓')}</div>
      <h3 class="sec">${t('لم تكتمل', 'Not completed')}</h3><div class="card">${d.stale.length ? `<div class="mut" style="margin-bottom:8px">${t(`${d.stale.length} دفعة ما زالت مفتوحة من أيام سابقة. أكملها أو ألغها.`, `${d.stale.length} batches from earlier days are still open. Finish or cancel them.`)}</div>` + d.stale.map((r) => `<div class="row li">${G.img(r.image, r.emoji, 'xs')}<div class="grow"><b>${esc(r.name)}</b><small class="mut">${G.date(r.started_at, false)} · ${G.ago(r.started_at)}</small></div><button class="btn sm" data-act="run-cancel" data-id="${r.id}">${t('إلغاء', 'Cancel')}</button></div>`).join('') : `<span class="mut">${t('لا توجد دفعات معلّقة', 'No open batches')}</span>`}</div>`;
  }, { roles: ADM });
  G.act['rv-ok'] = async (el) => { await G.api('POST', `/runs/${el.dataset.id}/review`, { approve: true }); G.toast(t('تم الاعتماد', 'Approved')); G.render(); };
  G.act['rv-no'] = async (el) => { if (!(await G.confirm(t('إهدار هذه الدفعة؟ ستُلغى الحاوية.', 'Discard this batch? The container will be voided.'), t('إهدار', 'Discard')))) return; await G.api('POST', `/runs/${el.dataset.id}/review`, { approve: false }); G.toast(t('تم الإهدار', 'Discarded')); G.render(); };
  G.act['run-cancel'] = async (el) => { await G.api('POST', `/runs/${el.dataset.id}/cancel`, {}); G.render(); };

  // =============== ITEMS ===============
  const IV = { q: '', kind: '', sup: '', off: 0 }; let sups = null;
  const KIND = () => ({ raw: t('مادة خام', 'Raw'), prep: t('محضّر', 'Prepared') });
  async function loadSups() { return sups || (sups = await G.api('GET', '/suppliers')); }
  G.route('/items', async () => {
    const S = await loadSups();
    return { html: `${head(t('العناصر', 'Items'), `<button class="btn primary" data-act="item-edit" data-id="0">＋ ${t('عنصر جديد', 'New item')}</button>`)}<div class="filters"><div class="srch grow">⌕<input data-inp="items-q" placeholder="${t('ابحث عن عنصر', 'Search items')}" value="${esc(IV.q)}"></div>
      <select class="pill sel" data-chg="items-kind"><option value="">${t('كل الأنواع', 'All types')}</option><option value="raw" ${IV.kind === 'raw' ? 'selected' : ''}>${t('مواد خام', 'Raw')}</option><option value="prep" ${IV.kind === 'prep' ? 'selected' : ''}>${t('محضّرة', 'Prepared')}</option></select>
      <select class="pill sel" data-chg="items-sup"><option value="">${t('كل الموّردين', 'All suppliers')}</option>${S.map((s) => `<option value="${s.id}" ${IV.sup == s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div><div id="itbl"></div>`, after: loadItems };
  }, { roles: ADM, mobile: false });
  G.inp['items-q'] = G.debounce((el) => { IV.q = el.value; IV.off = 0; loadItems(); });
  G.act['items-kind'] = (el) => { IV.kind = el.value; IV.off = 0; loadItems(); };
  G.act['items-sup'] = (el) => { IV.sup = el.value; IV.off = 0; loadItems(); };
  async function loadItems() {
    const box = $('#itbl'); if (!box) return;
    const d = await G.get('/items', { q: IV.q, kind: IV.kind, supplier: IV.sup, limit: 50, offset: IV.off }), K = KIND();
    box.innerHTML = `<div class="tbw"><table><thead><tr><th></th><th>${t('الاسم', 'Name')}</th><th>${t('النوع', 'Type')}</th><th>${t('الموّرد', 'Supplier')}</th><th>${t('العبوة', 'Pack')}</th><th class="n">${t('السعر', 'Price')}</th><th class="n">${t('المخزون', 'Stock')}</th><th></th></tr></thead><tbody>${d.rows.map((r) => `<tr><td>${G.img(r.image, r.emoji, 'xs')}</td><td><b>${esc(r.name)}</b>${r.name_en ? `<div class="mut s ltr">${esc(r.name_en)}</div>` : ''}</td><td>${G.pill(K[r.kind], r.kind === 'prep' ? 'b' : '')}</td><td>${esc(r.supplier || '—')}</td><td class="mut ltr">${esc(r.pack || '—')}</td><td class="n">${r.price ? fmt(r.price) + ' AED' : '—'}</td><td class="n ${r.min_qty && r.stock < r.min_qty ? 'low' : ''}">${G.qty(r.stock, r.unit)}</td><td><button class="btn sm" data-act="item-edit" data-id="${r.id}">${t('تعديل', 'Edit')}</button></td></tr>`).join('') || `<tr><td colspan="8">${G.empty(t('لا نتائج', 'No results'))}</td></tr>`}</tbody></table></div>${pager(d.total, IV.off, 50, 'items-pg')}`;
  }
  const pager = (total, off, lim, act) => total > lim ? `<div class="pager"><button class="btn sm" data-act="${act}" data-o="${Math.max(0, off - lim)}" ${off ? '' : 'disabled'}>‹</button><span>${off + 1}–${Math.min(total, off + lim)} / ${total}</span><button class="btn sm" data-act="${act}" data-o="${off + lim}" ${off + lim < total ? '' : 'disabled'}>›</button></div>` : '';
  G.act['items-pg'] = (el) => { IV.off = +el.dataset.o; loadItems(); };
  G.act['item-edit'] = async (el) => {
    const id = +el.dataset.id, S = await loadSups(); let it = { kind: 'raw', unit: 'g', pack_qty: 1, price: 0, shelf_days: 2 };
    if (id) it = (await G.api('GET', '/items?limit=1&q=' + encodeURIComponent(el.closest('tr').querySelector('b').textContent))).rows.find((x) => x.id === id) || it;
    const m = G.modal(`<form data-sub="item-save" class="mb"><h2>${id ? t('تعديل العنصر', 'Edit item') : t('عنصر جديد', 'New item')}</h2><input type="hidden" name="id" value="${id}">
      <div class="g2"><div><label class="lbl">${t('الاسم', 'Name')}</label><input class="inp" name="name" required value="${esc(it.name)}"></div><div><label class="lbl">${t('الاسم بالإنجليزية', 'English name')}</label><input class="inp ltr" name="name_en" value="${esc(it.name_en)}"></div>
      <div><label class="lbl">${t('النوع', 'Type')}</label><select class="inp" name="kind"><option value="raw" ${it.kind === 'raw' ? 'selected' : ''}>${t('مادة خام', 'Raw')}</option><option value="prep" ${it.kind === 'prep' ? 'selected' : ''}>${t('محضّر', 'Prepared')}</option></select></div>
      <div><label class="lbl">${t('الوحدة الأساسية', 'Base unit')}</label><select class="inp" name="unit">${['g', 'ml', 'pcs'].map((u) => `<option value="${u}" ${it.unit === u ? 'selected' : ''}>${G.unit(u)}</option>`).join('')}</select></div>
      <div><label class="lbl">${t('الموّرد', 'Supplier')}</label><select class="inp" name="supplier_id"><option value="">—</option>${S.map((s) => `<option value="${s.id}" ${it.supplier_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
      <div><label class="lbl">${t('وصف العبوة', 'Pack description')}</label><input class="inp ltr" name="pack" value="${esc(it.pack)}" placeholder="Carton of 6 x 2 kg"></div>
      <div><label class="lbl">${t('كمية العبوة (بالوحدة الأساسية)', 'Pack quantity (base units)')}</label><input class="inp ltr" name="pack_qty" type="number" step="any" min="0" value="${it.pack_qty}"></div>
      <div><label class="lbl">${t('سعر العبوة (AED)', 'Pack price (AED)')}</label><input class="inp ltr" name="price" type="number" step="any" min="0" value="${it.price}"></div>
      <div><label class="lbl">${t('حد إعادة الطلب', 'Reorder level')}</label><input class="inp ltr" name="min_qty" type="number" step="any" min="0" value="${it.min_qty || 0}"></div>
      <div><label class="lbl">${t('أيام الصلاحية', 'Shelf days')}</label><input class="inp ltr" name="shelf_days" type="number" min="0" value="${it.shelf_days ?? 2}"></div>
      <div><label class="lbl">${t('رمز تعبيري', 'Emoji')}</label><input class="inp" name="emoji" maxlength="4" value="${esc(it.emoji || '')}"></div></div>
      <label class="lbl">${t('الصورة', 'Photo')}</label>${G.imgField('image', it.image, it.emoji)}
      <div class="row end" style="margin-top:16px">${id ? `<button type="button" class="btn danger ghost" data-act="item-del" data-id="${id}">${t('حذف', 'Delete')}</button>` : ''}<span class="grow"></span><button type="button" class="btn" data-act="mclose">${t('إلغاء', 'Cancel')}</button><button class="btn primary">${t('حفظ', 'Save')}</button></div></form>`, 'md');
  };
  G.act.mclose = (el) => el.closest('.overlay').close();
  G.sub['item-save'] = async (f) => { const b = G.form(f), id = +b.id; try { await G.api(id ? 'PUT' : 'POST', '/items' + (id ? '/' + id : ''), b); f.closest('.overlay').close(); G.toast(t('تم الحفظ', 'Saved')); loadItems(); } catch (_) {} };
  G.act['item-del'] = async (el) => { if (!(await G.confirm(t('حذف هذا العنصر؟', 'Delete this item?')))) return; await G.api('DELETE', '/items/' + el.dataset.id); el.closest('.overlay').close(); loadItems(); };

  // =============== RECIPES ===============
  G.route('/recipes', async () => {
    const rs = await G.api('GET', '/recipes');
    return `${head(t('الوصفات', 'Recipes'), `<button class="btn primary" data-go="/recipes/new">＋ ${t('وصفة جديدة', 'New recipe')}</button>`)}<div class="rgrid">${rs.map((r) => `<a class="rcard" href="#/recipes/${r.id}">${G.img(r.image || r.item_image, r.emoji, 'cover')}<div class="rb"><b>${esc(r.name)}</b><small class="mut">${G.num(r.yield_qty)} ${G.unit(r.yield_unit)} · ${r.steps} ${t('خطوة', 'steps')}</small>${r.station ? `<span class="pill">${esc(r.station)}</span>` : ''}</div></a>`).join('')}</div>`;
  }, { roles: ADM, mobile: false });
  let rawItems = null;
  async function loadRaw() { return rawItems || (rawItems = (await G.api('GET', '/items?kind=raw&limit=200')).rows); }
  const ingRow = (raws, g = {}) => `<div class="irow" data-row="ing"><select class="inp" name="item_id">${raws.map((i) => `<option value="${i.id}" data-unit="${i.unit}" ${g.item_id === i.id ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select><input class="inp ltr" name="amount" type="number" step="any" min="0" placeholder="0" value="${g.amount ?? ''}"><span class="u mut">${G.unit(raws.find((i) => i.id === g.item_id)?.unit || raws[0]?.unit)}</span><button type="button" class="ib" data-act="row-del">✕</button></div>`;
  const stepRow = (s = {}) => `<div class="srow" data-row="step"><div class="sn">•</div><div class="grow"><textarea class="inp" name="text" rows="2" placeholder="${t('نص الخطوة بالعربية', 'Step text (Arabic)')}">${esc(s.text || '')}</textarea><textarea class="inp ltr" name="text_en" rows="2" placeholder="Step text (English)">${esc(s.text_en || '')}</textarea></div><div class="simg">${G.imgField('image', s.image, '📷')}</div><div class="col"><button type="button" class="ib" data-act="row-up">↑</button><button type="button" class="ib" data-act="row-down">↓</button><button type="button" class="ib" data-act="row-del">✕</button></div></div>`;
  G.route('/recipes/:id', async (p) => {
    const raws = await loadRaw(); const r = p.id === 'new' ? { name: '', yield_qty: 1000, yield_unit: 'g', container: 'GN', ings: [], steps: [], emoji: '🍲', shelf_days: 2 } : await G.api('GET', '/recipes/' + p.id);
    const cost = r.ings.reduce((a, g) => a + (g.amount / g.pack_qty) * g.price, 0);
    return { html: `${head(p.id === 'new' ? t('وصفة جديدة', 'New recipe') : esc(r.name), p.id !== 'new' ? `<span class="pill">${t('التكلفة', 'Cost')}: <b class="ltr">${fmt(cost)} AED</b></span><button class="btn danger ghost" data-act="rec-del" data-id="${r.id}">${t('حذف', 'Delete')}</button>` : '', '/recipes')}
    <form id="rf" data-sub="recipe-save" class="card"><input type="hidden" name="id" value="${p.id === 'new' ? '' : r.id}"><div class="g3"><div><label class="lbl">${t('اسم الوصفة', 'Recipe name')}</label><input class="inp" name="name" required value="${esc(r.name)}"></div><div><label class="lbl">${t('الاسم بالإنجليزية', 'English name')}</label><input class="inp ltr" name="name_en" value="${esc(r.name_en || '')}"></div><div><label class="lbl">${t('القسم / المحطة', 'Station')}</label><input class="inp" name="station" value="${esc(r.station || '')}"></div>
      <div><label class="lbl">${t('كمية الإنتاج', 'Yield')}</label><input class="inp ltr" name="yield_qty" type="number" step="any" min="0" required value="${r.yield_qty}"></div><div><label class="lbl">${t('الوحدة', 'Unit')}</label><select class="inp" name="yield_unit">${['g', 'ml', 'pcs'].map((u) => `<option value="${u}" ${r.yield_unit === u ? 'selected' : ''}>${G.unit(u)}</option>`).join('')}</select></div><div><label class="lbl">${t('أيام الصلاحية', 'Shelf days')}</label><input class="inp ltr" name="shelf_days" type="number" min="0" value="${r.shelf_days ?? 2}"></div>
      <div><label class="lbl">${t('نوع العبوة', 'Container')}</label><input class="inp" name="container" value="${esc(r.container || '')}"></div><div><label class="lbl">${t('رمز تعبيري', 'Emoji')}</label><input class="inp" name="emoji" maxlength="4" value="${esc(r.emoji || '')}"></div><div><label class="lbl">${t('صورة المنتج', 'Product photo')}</label>${G.imgField('image', r.image || r.item_image, r.emoji)}</div></div>
      <h3 class="sec">${t('المكوّنات (للكمية أعلاه)', 'Ingredients (for the yield above)')}</h3><div id="ings">${r.ings.map((g) => ingRow(raws, g)).join('')}</div><button type="button" class="btn sm" data-act="ing-add">＋ ${t('مكوّن', 'Ingredient')}</button>
      <h3 class="sec">${t('خطوات التحضير (مع صور)', 'Steps (with photos)')}</h3><div id="stps">${r.steps.map(stepRow).join('')}</div><button type="button" class="btn sm" data-act="step-add">＋ ${t('خطوة', 'Step')}</button>
      <div class="row end" style="margin-top:20px"><button type="button" class="btn" data-go="/recipes">${t('إلغاء', 'Cancel')}</button><button class="btn primary lg">${t('حفظ الوصفة', 'Save recipe')}</button></div></form>`, after: (box) => { box._raws = raws; } };
  }, { roles: ADM, mobile: false });
  G.act['ing-add'] = () => { $('#ings').insertAdjacentHTML('beforeend', ingRow(rawItems)); };
  G.act['step-add'] = () => { $('#stps').insertAdjacentHTML('beforeend', stepRow()); };
  G.act['row-del'] = (el) => el.closest('[data-row]').remove();
  G.act['row-up'] = (el) => { const r = el.closest('[data-row]'); if (r.previousElementSibling) r.parentNode.insertBefore(r, r.previousElementSibling); };
  G.act['row-down'] = (el) => { const r = el.closest('[data-row]'); if (r.nextElementSibling) r.parentNode.insertBefore(r.nextElementSibling, r); };
  document.addEventListener('change', (e) => { if (e.target.name === 'item_id') { const o = e.target.selectedOptions[0]; const u = e.target.closest('.irow')?.querySelector('.u'); if (u && o) u.textContent = G.unit(o.dataset.unit); } });
  G.sub['recipe-save'] = async (f) => {
    const b = G.form(f); const id = +b.id;
    b.ings = $$('[data-row=ing]', f).map((r) => ({ item_id: +r.querySelector('[name=item_id]').value, amount: +r.querySelector('[name=amount]').value }));
    b.steps = $$('[data-row=step]', f).map((r) => ({ text: r.querySelector('[name=text]').value, text_en: r.querySelector('[name=text_en]').value, image: r.querySelector('[name=image]').value }));
    try { const out = await G.api(id ? 'PUT' : 'POST', '/recipes' + (id ? '/' + id : ''), b); G.toast(t('تم حفظ الوصفة', 'Recipe saved')); location.hash = '#/recipes/' + out.id; } catch (_) {}
  };
  G.act['rec-del'] = async (el) => { if (!(await G.confirm(t('حذف الوصفة؟', 'Delete this recipe?')))) return; await G.api('DELETE', '/recipes/' + el.dataset.id); G.go('/recipes'); };

  // =============== RUNS ===============
  G.route('/runs', async () => {
    const rs = await G.get('/runs', { limit: 100 }), R = REASON(), ST = { open: t('جارية', 'In progress'), pending_review: t('بانتظار المراجعة', 'Pending review'), approved: t('معتمدة', 'Approved'), discarded: t('مُهدرة', 'Discarded'), cancelled: t('ملغاة', 'Cancelled'), planned: t('مخططة', 'Planned') }, K = { open: 'b', pending_review: 'warn', approved: 'ok', discarded: 'red' };
    return `${head(t('عمليات الإنتاج', 'Production runs'))}<div class="tbw"><table><thead><tr><th></th><th>${t('الوصفة', 'Recipe')}</th><th>${t('التاريخ', 'Date')}</th><th class="n">${t('الهدف', 'Target')}</th><th class="n">${t('الفعلي', 'Actual')}</th><th>${t('الحالة', 'Status')}</th><th>${t('السبب', 'Reason')}</th><th>${t('المنفّذ', 'By')}</th></tr></thead><tbody>${rs.map((r) => `<tr><td>${G.img(r.image, r.emoji, 'xs')}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.plan_date)}</td><td class="n">${G.qty(r.target, r.unit)}</td><td class="n">${r.actual == null ? '—' : G.qty(r.actual, r.unit)}</td><td>${G.pill(ST[r.status] || r.status, K[r.status])}</td><td>${esc(R[r.reason] || '')}</td><td>${esc(r.user || '')}</td></tr>`).join('')}</tbody></table></div>`;
  }, { roles: ADM, mobile: false });

  // =============== STOCK (shared by both shells) in ops.js ===============

  // =============== PURCHASE ORDERS ===============
  const POST = () => ({ draft: t('مسودة', 'Draft'), sent: t('مُرسل', 'Sent'), received: t('مستلم', 'Received'), cancelled: t('ملغى', 'Cancelled') });
  G.route('/pos', posPage, { roles: ADM, mobile: false });
  G.route('/po', async () => { const h = await posPage(); return { html: h, after: () => openPO() }; }, { roles: ADM, mobile: false });
  async function posPage() {
    const ps = await G.api('GET', '/purchase-orders'), S = POST();
    return `${head(t('أوامر الشراء', 'Purchase orders'), `<button class="btn primary" data-act="po-new">＋ ${t('أمر شراء', 'New PO')}</button>`)}<div class="tbw"><table><thead><tr><th>${t('الرقم', 'No.')}</th><th>${t('الموّرد', 'Supplier')}</th><th>${t('التاريخ', 'Date')}</th><th class="n">${t('بنود', 'Lines')}</th><th class="n">${t('الإجمالي', 'Total')}</th><th>${t('الحالة', 'Status')}</th><th></th></tr></thead><tbody>${ps.map((p) => `<tr><td class="ltr"><b>${p.code}</b></td><td>${esc(p.supplier)}</td><td>${G.date(p.created_at)}</td><td class="n">${p.lines}</td><td class="n">${fmt(p.total)} AED</td><td>${G.pill(S[p.status], { sent: 'b', received: 'ok', draft: '', cancelled: 'red' }[p.status])}</td><td class="act">${p.status === 'draft' ? `<button class="btn sm" data-act="po-send" data-id="${p.id}">${t('إرسال', 'Send')}</button>` : ''}${p.status === 'sent' ? `<button class="btn sm primary" data-act="po-recv" data-id="${p.id}">${t('استلام', 'Receive')}</button>` : ''}${['draft', 'sent'].includes(p.status) ? `<button class="btn sm ghost" data-act="po-cancel" data-id="${p.id}">✕</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="7">${G.empty(t('لا توجد أوامر شراء', 'No purchase orders'))}</td></tr>`}</tbody></table></div>`;
  }
  G.act['po-new'] = () => openPO();
  G.act['po-send'] = async (el) => { await G.api('POST', `/purchase-orders/${el.dataset.id}/send`, {}); G.toast(t('تم الإرسال', 'Sent')); G.render(); };
  G.act['po-recv'] = async (el) => { if (!(await G.confirm(t('تأكيد استلام كامل الطلب إلى المخزن؟', 'Receive the whole order into stock?'), t('استلام', 'Receive')))) return; await G.api('POST', `/purchase-orders/${el.dataset.id}/receive`, {}); G.toast(t('تم الاستلام', 'Received')); G.render(); };
  G.act['po-cancel'] = async (el) => { if (!(await G.confirm(t('إلغاء الطلب؟', 'Cancel this order?')))) return; await G.api('DELETE', '/purchase-orders/' + el.dataset.id); G.render(); };
  const PO = { sup: null, items: [], cart: {}, q: '', sort: 'az', only: false, notes: '', el: null };
  async function openPO() {
    if (PO.el) PO.el.close(); Object.assign(PO, { sup: null, items: [], cart: {}, q: '', sort: 'az', only: false, notes: '' });
    PO.el = G.modal('<div class="mod-body"></div>', 'full sticky'); PO.el.addEventListener('mousedown', () => {}); drawPO();
  }
  async function drawPO() {
    const el = PO.el; if (!el) return; const root = $('.modal', el), S = await loadSups();
    const hd = `<div class="mh"><button class="sq" data-act="po-close">✕</button><div class="grow"><h2>${t('إنشاء أمر شراء', 'Create purchase order')}</h2><small class="mut">${t('أرسله إلى الموّرد الآن، أو احفظه كمسودة وأرسله لاحقاً.', 'Send it to the supplier now, or save a draft and send later.')}</small></div></div>`;
    if (!PO.sup) {
      const list = S.filter((s) => s.name.toLowerCase().includes(PO.q.toLowerCase()));
      root.innerHTML = `${hd}<div class="mb scroll"><h3>${t('اختر موّردك', 'Choose a supplier')}</h3><small class="mut">${t('اختر موّرداً أولاً — تأتي البنود من كتالوجه.', 'Pick a supplier first — items come from their catalogue.')}</small><div class="srch" style="margin:12px 0">⌕<input id="posq" data-inp="po-q" placeholder="${t('ابحث عن موّرد', 'Search suppliers')}" value="${esc(PO.q)}"></div><div class="supgrid">${list.map((s) => `<button class="sc" data-act="po-sup" data-id="${s.id}"><i>${esc(s.code)}</i><div><b class="ltr">${esc(s.name)}</b><small class="mut">${s.n} ${t('عنصراً', 'items')}</small></div></button>`).join('')}</div></div>`;
      const i = $('#posq', el); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } return;
    }
    const sup = S.find((s) => s.id === PO.sup); let items = PO.items.filter((i) => i.name.includes(PO.q) && (!PO.only || PO.cart[i.id] > 0));
    items.sort((a, b) => PO.sort === 'az' ? a.name.localeCompare(b.name, 'ar') : PO.sort === 'lo' ? a.price - b.price : b.price - a.price);
    const lines = PO.items.filter((i) => PO.cart[i.id] > 0), total = lines.reduce((a, i) => a + i.price * PO.cart[i.id], 0);
    root.innerHTML = `${hd}<div class="mb scroll"><div class="pocols"><div><div class="row"><b>${esc(sup.name)}</b><button class="btn sm" data-act="po-change">${t('تغيير', 'Change')}</button></div>
      <label class="lbl">${t('ملاحظات', 'Notes')}</label><textarea class="inp" id="ponotes" data-inp="po-notes" placeholder="${t('مثال: التسليم قبل الساعة 10 صباحاً', 'e.g. Deliver before 10 am')}">${esc(PO.notes)}</textarea>
      <div class="row wrap"><div class="srch grow">⌕<input id="posq" data-inp="po-q" placeholder="${t('ابحث في الكتالوج', 'Search catalogue')}" value="${esc(PO.q)}"></div><select class="pill sel" data-chg="po-sort"><option value="az" ${PO.sort === 'az' ? 'selected' : ''}>${t('الاسم أ-ي', 'Name A-Z')}</option><option value="lo" ${PO.sort === 'lo' ? 'selected' : ''}>${t('السعر: الأقل', 'Price: low')}</option><option value="hi" ${PO.sort === 'hi' ? 'selected' : ''}>${t('السعر: الأعلى', 'Price: high')}</option></select><select class="pill sel" data-chg="po-only"><option value="0">${t('كل المنتجات', 'All products')}</option><option value="1" ${PO.only ? 'selected' : ''}>${t('المختارة فقط', 'Selected only')}</option></select><span class="pill ltr">${items.length} / ${PO.items.length}</span></div>
      <div class="pgrid">${items.map((i) => { const q = PO.cart[i.id] || 0; return `<div class="pc ${q ? 'sel' : ''}">${q ? `<span class="bd">${q} ✓</span>` : ''}${G.img(i.image, i.emoji, 'cover')}<div class="pb"><b>${esc(i.name)}</b><div class="pr ltr">${fmt(i.price)}<sup>AED</sup></div><div class="pk ltr">${esc(i.pack)}</div><div class="qt"><button class="pl" data-act="po-add" data-id="${i.id}">+</button><span>${q}</span><button class="mn" data-act="po-sub" data-id="${i.id}" ${q ? '' : 'disabled'}>−</button></div></div></div>`; }).join('')}</div></div>
      <aside class="cart"><div class="row"><b>${t('في هذا الطلب', 'In this order')}</b><span class="pill">${lines.length ? lines.length + ' ' + t('عناصر', 'items') : t('لا عناصر', 'No items')}</span></div>${lines.length ? lines.map((i) => `<div class="cl"><button class="ib" data-act="po-del" data-id="${i.id}">🗑</button><div class="am ltr">AED ${fmt(i.price * PO.cart[i.id])}</div><div class="grow"><b>${esc(i.name)}</b><small class="mut ltr">${esc(i.pack)} × ${PO.cart[i.id]}</small></div>${G.img(i.image, i.emoji, 'xs')}</div>`).join('') : `<div class="empty">${t('لم تتم إضافة أي منتج بعد', 'Nothing added yet')}</div>`}</aside></div></div>
      <div class="mf"><span class="grow"></span><b class="ltr">AED ${fmt(total)}</b><button class="btn" data-act="po-save" data-st="draft" ${lines.length ? '' : 'disabled'}>${t('حفظ كمسودة', 'Save draft')}</button><button class="btn primary" data-act="po-save" data-st="sent" ${lines.length ? '' : 'disabled'}>${t('إرسال إلى الموّرد', 'Send to supplier')} ➤</button></div>`;
    const i = $('#posq', el); if (i && PO._f) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }
  G.act['po-close'] = () => { PO.el.close(); PO.el = null; if (location.hash === '#/po') location.hash = '#/pos'; };
  G.act['po-sup'] = async (el) => { PO.sup = +el.dataset.id; PO.q = ''; PO.cart = {}; PO.items = (await G.api('GET', `/items?supplier=${PO.sup}&limit=200`)).rows; PO._f = 0; drawPO(); };
  G.act['po-change'] = () => { PO.sup = null; PO.q = ''; drawPO(); };
  G.act['po-add'] = (el) => { const i = +el.dataset.id; PO.cart[i] = (PO.cart[i] || 0) + 1; drawPO(); };
  G.act['po-sub'] = (el) => { const i = +el.dataset.id; PO.cart[i] = Math.max(0, (PO.cart[i] || 0) - 1); drawPO(); };
  G.act['po-del'] = (el) => { delete PO.cart[+el.dataset.id]; drawPO(); };
  G.act['po-sort'] = (el) => { PO.sort = el.value; drawPO(); };
  G.act['po-only'] = (el) => { PO.only = el.value === '1'; drawPO(); };
  G.inp['po-q'] = (el) => { PO.q = el.value; PO._f = 1; drawPO(); };
  G.inp['po-notes'] = (el) => { PO.notes = el.value; };
  G.act['po-save'] = async (el) => {
    const lines = Object.entries(PO.cart).filter((e) => e[1] > 0).map(([id, packs]) => ({ item_id: +id, packs }));
    try { await G.api('POST', '/purchase-orders', { supplier_id: PO.sup, branch_id: G.br() || 1, notes: PO.notes, status: el.dataset.st, lines }); G.toast(el.dataset.st === 'sent' ? t('تم إرسال أمر الشراء', 'Order sent') : t('تم حفظ المسودة', 'Draft saved')); PO.el.close(); PO.el = null; G.go('/pos'); } catch (_) {}
  };

  // =============== REPORTS ===============
  G.route('/reports', () => {
    const c = (ttl, d, h) => `<a class="rp" href="#${h}"><b>${ttl}</b><p>${d}</p><span class="btn sm">${t('فتح', 'Open')} ←</span></a>`;
    return `${head(t('التقارير', 'Reports'))}<h3 class="sec">${t('المخزن', 'Inventory')}</h3><div class="cards">${c(t('تتبع حركة المخزون', 'Stock ledger'), t('ماذا حدث لهذا الصنف بين التاريخين، بترتيب زمني؟', 'What happened to an item between two dates, in order?'), '/reports/ledger')}${c(t('المشتريات حسب الموّرد والصنف', 'Purchases by supplier & item'), t('ماذا استلمنا ومن من، وكم من كل صنف، وكم كلّف؟', 'What we received, from whom, how much and at what cost.'), '/reports/purchases')}</div>
    <h3 class="sec">${t('المطبخ', 'Kitchen')}</h3><div class="cards">${c(t('السحب والإرجاع', 'Withdrawals & returns'), t('ما الذي خرج من المخزن إلى المطبخ، وكم من كل صنف، وما الذي عاد؟', 'What left stock for the kitchen, how much, and what came back.'), '/reports/withdrawals')}${c(t('الهدر حسب الصنف والسبب', 'Waste by item & reason'), t('ماذا رُمي، وكم، ولماذا؟', 'What was thrown away, how much and why.'), '/reports/waste')}${c(t('الإنتاج حسب الوصفة', 'Production by recipe'), t('ماذا خُطط وماذا أُنتج؟', 'What was planned vs produced.'), '/reports/production')}</div>`;
  }, { roles: ADM, mobile: false });
  const RV = { purchases: { ...defRange(), supplier: '', group: 'item' }, withdrawals: { ...defRange(), q: '' }, waste: defRange(), production: defRange(), ledger: { ...defRange(), item: '' } };
  for (const k of Object.keys(RV)) { G.inp[k + '-from'] = (el) => { RV[k].from = el.value; loadReport(k); }; G.inp[k + '-to'] = (el) => { RV[k].to = el.value; loadReport(k); }; }
  G.act['rv-sup'] = (el) => { RV.purchases.supplier = el.value; loadReport('purchases'); };
  G.act['rv-group'] = (el) => { RV.purchases.group = el.value; loadReport('purchases'); };
  G.inp['wd-q'] = G.debounce((el) => { RV.withdrawals.q = el.value; loadReport('withdrawals'); });
  const rpage = (key, title, extra = '') => ({ html: `${head(title, key === 'purchases' ? `<button class="btn" data-act="csv-purchases">⇩ CSV</button><button class="btn primary" data-act="po-new">＋ ${t('أمر شراء', 'PO')}</button>` : `<button class="btn" data-act="csv-${key}">⇩ CSV</button>`, '/reports')}<div class="filters">${dateFilters(RV[key], key)}${extra}<span class="pill">${t('الفرع', 'Branch')}: <b>${esc(G.br() ? G.branchName(G.br()) : t('كل الفروع', 'All branches'))}</b></span></div><div id="rbox">${G.spinner()}</div>`, after: () => loadReport(key) });
  G.route('/reports/purchases', async () => { const S = await loadSups(); return rpage('purchases', t('المشتريات حسب الموّرد والصنف', 'Purchases by supplier & item'), `<label class="flt">${t('تجميع', 'Group')} <select data-chg="rv-group"><option value="item" ${RV.purchases.group === 'item' ? 'selected' : ''}>${t('الموّرد والصنف', 'Supplier & item')}</option><option value="receipt" ${RV.purchases.group === 'receipt' ? 'selected' : ''}>${t('الاستلام', 'Receipt')}</option></select></label><label class="flt">${t('الموّرد', 'Supplier')} <select data-chg="rv-sup"><option value="">${t('الكل', 'All')}</option>${S.map((s) => `<option value="${s.id}" ${RV.purchases.supplier == s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>`); }, { roles: ADM, mobile: false });
  G.route('/reports/withdrawals', () => rpage('withdrawals', t('السحب والإرجاع', 'Withdrawals & returns'), `<div class="srch">⌕<input data-inp="wd-q" placeholder="${t('ابحث عن صنف', 'Search item')}" value="${esc(RV.withdrawals.q)}"></div>`), { roles: ADM, mobile: false });
  G.route('/reports/waste', () => rpage('waste', t('الهدر حسب الصنف والسبب', 'Waste by item & reason')), { roles: ADM, mobile: false });
  G.route('/reports/production', () => rpage('production', t('الإنتاج حسب الوصفة', 'Production by recipe')), { roles: ADM, mobile: false });
  G.route('/reports/ledger', () => rpage('ledger', t('تتبع حركة المخزون', 'Stock ledger')), { roles: ADM, mobile: false });
  let LAST = {};
  async function loadReport(k) {
    const box = $('#rbox'); if (!box) return; const r = RV[k], p = { from: r.from, to: r.to, supplier: r.supplier, group: r.group, q: r.q, item: r.item };
    let d; try { d = await G.get('/reports/' + k, p); } catch (_) { return; } if (!$('#rbox')) return; LAST[k] = d;
    const W = { withdrawals: t('ماذا خرج', ''), }, L = { receive: t('استلام', 'Receive'), consume: t('استهلاك', 'Consume'), produce: t('إنتاج', 'Produce'), withdraw: t('سحب', 'Withdraw'), return: t('إرجاع', 'Return'), waste: t('إتلاف', 'Waste'), transfer_in: t('تحويل وارد', 'Transfer in'), transfer_out: t('تحويل صادر', 'Transfer out'), count_adj: t('تسوية جرد', 'Count adj.') }, RS = REASON();
    if (k === 'purchases') {
      box.innerHTML = `<div class="kpis">${kpi('▤', t('الاستلامات', 'Receipts'), d.kpi.n)}${kpi('◎', t('القيمة', 'Value'), 'AED ' + fmt(d.kpi.value))}${kpi('⚖', t('الكمية', 'Quantity'), G.num(d.kpi.qty))}</div><div class="tbw"><table>${r.group === 'receipt'
        ? `<thead><tr><th>${t('الاستلام', 'Receipt')}</th><th>${t('الموّرد', 'Supplier')}</th><th>${t('الصنف', 'Item')}</th><th class="n">${t('الكمية', 'Qty')}</th><th class="n">${t('القيمة', 'Value')}</th></tr></thead><tbody>${d.rows.map((x) => `<tr><td><b>${x.ref.startsWith('PO:') ? x.ref.slice(3) : t('توصيل', 'Delivery')}</b><div class="mut s">${G.date(x.ts)}</div></td><td>${esc(x.supplier || '')}</td><td>${esc(x.name)}</td><td class="n">${G.qty(x.qty, x.unit)}</td><td class="n">${fmt(x.value)} AED</td></tr>`).join('')}</tbody>`
        : `<thead><tr><th>${t('الموّرد', 'Supplier')}</th><th>${t('الصنف', 'Item')}</th><th class="n">${t('الكمية', 'Qty')}</th><th class="n">${t('الاستلامات', 'Receipts')}</th><th class="n">${t('القيمة', 'Value')}</th><th class="n">${t('متوسط التكلفة للوحدة', 'Avg unit cost')}</th><th class="n">${t('آخر تكلفة', 'Last cost')}</th><th>${t('المصادر', 'Sources')}</th></tr></thead><tbody>${d.rows.map((x) => `<tr><td><a class="lnk">${esc(x.supplier || '—')}</a></td><td>${esc(x.name)}</td><td class="n">${G.qty(x.qty, x.unit)}</td><td class="n">${x.receipts}</td><td class="n">${fmt(x.value)} AED</td><td class="n">${(+x.avg_cost).toFixed(4)}</td><td class="n">${(+x.last_cost).toFixed(4)}</td><td class="mut">${t('توصيل', 'Delivery')} ${x.delivery_n} · ${t('أمر شراء', 'PO')} ${x.po_n}</td></tr>`).join('')}</tbody>`}</table>${d.rows.length ? '' : G.empty(t('لا توجد بيانات في هذه الفترة', 'No data in this period'))}</div>`;
    } else if (k === 'withdrawals') {
      box.innerHTML = `<div class="kpis">${kpi('⬡', t('السحوبات', 'Withdrawals'), d.kpi.withdrawals)}${kpi('⬡', t('الإرجاعات', 'Returns'), d.kpi.returns)}${kpi('↺', t('الملغاة', 'Cancelled'), d.kpi.cancelled)}</div><div class="tbw"><table><thead><tr><th>${t('الصنف', 'Item')}</th><th class="n">${t('المسحوب', 'Withdrawn')}</th><th class="n">${t('المرجع', 'Returned')}</th><th class="n">${t('الصافي', 'Net')}</th><th class="n">${t('نسبة المرجع', 'Return %')}</th><th class="n">${t('الملغى', 'Cancelled')}</th></tr></thead><tbody>${d.rows.map((x, i) => `<tr class="${i === 0 ? 'hl' : ''}"><td><a class="lnk">${esc(x.name)}</a></td><td class="n">${G.qty(x.withdrawn, x.unit)}<div class="mut s">${x.w_n}×</div></td><td class="n">${G.qty(x.returned, x.unit)}<div class="mut s">${x.r_n}×</div></td><td class="n">${G.qty(x.withdrawn - x.returned, x.unit)}</td><td class="n">${x.withdrawn ? ((x.returned / x.withdrawn) * 100).toFixed(1) : '0.0'}%</td><td class="n">${x.cancelled}</td></tr>`).join('')}</tbody></table>${d.rows.length ? '' : G.empty(t('لا توجد بيانات', 'No data'))}</div>`;
    } else if (k === 'waste') {
      box.innerHTML = `<div class="tbw"><table><thead><tr><th>${t('الصنف', 'Item')}</th><th>${t('السبب', 'Reason')}</th><th class="n">${t('الكمية', 'Qty')}</th><th class="n">${t('العمليات', 'Events')}</th><th class="n">${t('القيمة التقديرية', 'Est. value')}</th></tr></thead><tbody>${d.rows.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(RS[x.reason] || (x.reason === 'expired' ? t('منتهي الصلاحية', 'Expired') : x.reason))}</td><td class="n">${G.qty(x.qty, x.unit)}</td><td class="n">${x.n}</td><td class="n">${fmt(x.value)} AED</td></tr>`).join('')}</tbody></table>${d.rows.length ? '' : G.empty(t('لا هدر مسجّل', 'No waste recorded'))}</div>`;
    } else if (k === 'production') {
      box.innerHTML = `<div class="tbw"><table><thead><tr><th>${t('الوصفة', 'Recipe')}</th><th class="n">${t('العمليات', 'Runs')}</th><th class="n">${t('الهدف', 'Target')}</th><th class="n">${t('الفعلي', 'Actual')}</th><th class="n">${t('الكفاءة', 'Yield %')}</th><th class="n">${t('بالانتظار', 'Pending')}</th><th class="n">${t('مُهدرة', 'Discarded')}</th></tr></thead><tbody>${d.rows.map((x) => `<tr><td>${esc(x.name)}</td><td class="n">${x.runs}</td><td class="n">${G.qty(x.target, x.unit)}</td><td class="n">${G.qty(x.actual, x.unit)}</td><td class="n">${x.target ? ((x.actual / x.target) * 100).toFixed(1) : '—'}%</td><td class="n">${x.pending}</td><td class="n">${x.discarded}</td></tr>`).join('')}</tbody></table>${d.rows.length ? '' : G.empty(t('لا بيانات', 'No data'))}</div>`;
    } else if (k === 'ledger') {
      box.innerHTML = `<div class="tbw"><table><thead><tr><th>${t('الوقت', 'Time')}</th><th>${t('الحركة', 'Type')}</th><th>${t('الصنف', 'Item')}</th><th class="n">${t('الكمية', 'Qty')}</th><th>${t('الحاوية', 'Batch')}</th><th>${t('المرجع', 'Ref')}</th><th>${t('المستخدم', 'User')}</th></tr></thead><tbody>${d.rows.map((x) => `<tr class="${x.voided ? 'void' : ''}"><td>${G.date(x.ts)}</td><td>${G.pill(L[x.kind] || x.kind, x.qty < 0 ? 'warn' : 'ok')}</td><td>${esc(x.name)}</td><td class="n ${x.qty < 0 ? 'neg' : 'pos'}">${x.qty > 0 ? '+' : ''}${G.num(x.qty)} ${G.unit(x.unit)}</td><td class="ltr">${esc(x.batch || '')}</td><td class="mut s">${esc(x.ref || '')}</td><td>${esc(x.user || '')}</td></tr>`).join('')}</tbody></table>${d.total > d.rows.length ? `<div class="mut" style="padding:10px">${t('عرض أحدث', 'Showing latest')} ${d.rows.length} ${t('من', 'of')} ${d.total}</div>` : ''}</div>`;
    }
  }
  const exp = { purchases: () => { const d = LAST.purchases; if (!d) return; csv('purchases.csv', ['supplier', 'item', 'qty', 'receipts', 'value_aed'], d.rows.map((x) => [x.supplier, x.name, x.qty, x.receipts ?? 1, x.value])); }, withdrawals: () => { const d = LAST.withdrawals; if (d) csv('withdrawals.csv', ['item', 'withdrawn', 'returned', 'cancelled'], d.rows.map((x) => [x.name, x.withdrawn, x.returned, x.cancelled])); }, waste: () => { const d = LAST.waste; if (d) csv('waste.csv', ['item', 'reason', 'qty', 'events'], d.rows.map((x) => [x.name, x.reason, x.qty, x.n])); }, production: () => { const d = LAST.production; if (d) csv('production.csv', ['recipe', 'runs', 'target', 'actual'], d.rows.map((x) => [x.name, x.runs, x.target, x.actual])); }, ledger: () => { const d = LAST.ledger; if (d) csv('ledger.csv', ['time', 'type', 'item', 'qty', 'batch', 'ref'], d.rows.map((x) => [new Date(x.ts).toISOString(), x.kind, x.name, x.qty, x.batch, x.ref])); } };
  for (const k in exp) G.act['csv-' + k] = exp[k];

  // =============== TEAM ===============
  G.route('/team', async () => {
    const us = await G.api('GET', '/team'), RL = { org_admin: t('مدير المنظمة', 'Org admin'), branch_admin: t('مدير فرع', 'Branch admin'), staff: t('موظف', 'Staff') };
    return `${head(t('الفريق', 'Team'), G.S.user.role === 'org_admin' ? `<button class="btn primary" data-act="user-new">＋ ${t('مستخدم', 'User')}</button>` : '')}<div class="tbw"><table><thead><tr><th>${t('الاسم', 'Name')}</th><th>${t('المستخدم', 'Username')}</th><th>${t('الدور', 'Role')}</th><th>${t('الفرع', 'Branch')}</th><th>${t('الحالة', 'Status')}</th><th></th></tr></thead><tbody>${us.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td class="ltr">${esc(u.username)}</td><td>${RL[u.role]}</td><td>${esc(u.branch || '—')}</td><td>${G.pill(u.active ? t('نشط', 'Active') : t('معطّل', 'Disabled'), u.active ? 'ok' : 'red')}</td><td>${G.S.user.role === 'org_admin' && u.id !== G.S.user.id ? `<button class="btn sm" data-act="user-toggle" data-id="${u.id}">${u.active ? t('تعطيل', 'Disable') : t('تفعيل', 'Enable')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  }, { roles: ADM, mobile: false });
  G.act['user-toggle'] = async (el) => { await G.api('POST', `/team/${el.dataset.id}/toggle`, {}); G.render(); };
  G.act['user-new'] = () => G.modal(`<form class="mb" data-sub="user-save"><h2>${t('مستخدم جديد', 'New user')}</h2><label class="lbl">${t('الاسم', 'Name')}</label><input class="inp" name="name" required><label class="lbl">${t('اسم المستخدم', 'Username')}</label><input class="inp ltr" name="username" required pattern="[A-Za-z0-9._-]{3,}"><label class="lbl">${t('كلمة المرور (6 أحرف على الأقل)', 'Password (min 6)')}</label><input class="inp ltr" name="password" type="password" minlength="6" required><label class="lbl">${t('الدور', 'Role')}</label><select class="inp" name="role"><option value="staff">${t('موظف', 'Staff')}</option><option value="branch_admin">${t('مدير فرع', 'Branch admin')}</option><option value="org_admin">${t('مدير المنظمة', 'Org admin')}</option></select><label class="lbl">${t('الفرع', 'Branch')}</label><select class="inp" name="branch_id">${G.S.branches.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select><div class="row end" style="margin-top:14px"><button type="button" class="btn" data-act="mclose">${t('إلغاء', 'Cancel')}</button><button class="btn primary">${t('إنشاء', 'Create')}</button></div></form>`, 'sm');
  G.sub['user-save'] = async (f) => { try { await G.api('POST', '/team', G.form(f)); f.closest('.overlay').close(); G.toast(t('تم الإنشاء', 'Created')); G.render(); } catch (_) {} };

  // =============== LABELS ===============
  G.route('/labels', async () => {
    const bs = await G.get('/batches', { status: 'open' });
    return `${head(t('الطابعات والملصقات', 'Printers & labels'))}<div class="note">${t('اختر حاوية لطباعة ملصقها (باركود Code 39 يُقرأ بكاميرا تطبيق الفرع). يمكن للمتصفح الطباعة على أي طابعة متصلة بالجهاز، ومنها طابعات الملصقات الحرارية.', 'Pick a container to print its label (Code 39 barcode, readable by the branch app camera). The browser prints to any printer connected to this device, including thermal label printers.')}</div><div class="tbw"><table><thead><tr><th></th><th>${t('الحاوية', 'Container')}</th><th>${t('الصنف', 'Item')}</th><th class="n">${t('المتبقي', 'Left')}</th><th>${t('ينتهي', 'Expires')}</th><th></th></tr></thead><tbody>${bs.map((b) => `<tr><td>${G.img(b.image, b.emoji, 'xs')}</td><td class="ltr"><b>${b.code}</b></td><td>${esc(b.name)}</td><td class="n">${G.qty(b.qty, b.unit)}</td><td class="${b.expires_at < Date.now() ? 'low' : ''}">${G.date(b.expires_at, false)}</td><td><button class="btn sm" data-act="label-print" data-code="${b.code}">🖨 ${t('طباعة', 'Print')}</button></td></tr>`).join('')}</tbody></table></div>`;
  }, { roles: ADM, mobile: false });
  G.printLabel = async (code) => {
    const b = await G.api('GET', '/batches/' + code); let pa = $('#printarea'); if (!pa) { pa = document.createElement('div'); pa.id = 'printarea'; document.body.appendChild(pa); }
    pa.innerHTML = `<div class="lab"><div class="ln">${esc(b.name)}</div><div class="lq">${G.num(b.qty0)} ${G.unit(b.unit)}</div>${G.barcode(b.code)}<div class="lc">${b.code}</div><div class="ld"><span>${t('أُنتج', 'Made')}: ${G.date(b.produced_at, false)}</span><span>${t('ينتهي', 'Use by')}: <b>${G.date(b.expires_at, false)}</b></span></div></div>`;
    setTimeout(() => window.print(), 150);
  };
  G.act['label-print'] = (el) => G.printLabel(el.dataset.code);

  // =============== SETTINGS / GUIDE ===============
  G.route('/settings', () => {
    const u = G.S.user;
    return `${head(t('الإعدادات', 'Settings'))}<div class="grid2"><div class="card"><h3>${t('الحساب', 'Account')}</h3><div class="kv"><small>${t('الاسم', 'Name')}</small><b>${esc(u.name)}</b></div><div class="kv"><small>${t('المستخدم', 'Username')}</small><b class="ltr">${esc(u.username)}</b></div>
      <form data-sub="pw"><label class="lbl">${t('كلمة المرور الحالية', 'Current password')}</label><input class="inp ltr" name="old" type="password" required><label class="lbl">${t('كلمة المرور الجديدة', 'New password')}</label><input class="inp ltr" name="new" type="password" minlength="6" required><button class="btn primary" style="margin-top:12px">${t('تغيير كلمة المرور', 'Change password')}</button></form></div>
      <div class="card"><h3>${t('التفضيلات', 'Preferences')}</h3><div class="row"><span class="grow">${t('اللغة', 'Language')}</span><button class="btn" data-act="lang">${G.S.lang === 'en' ? 'العربية' : 'English'}</button></div><div class="row" style="margin-top:10px"><span class="grow">${t('الوضع الداكن', 'Dark mode')}</span><button class="btn" data-act="theme">${G.S.dark ? '☀' : '☾'}</button></div>
      <label class="lbl" style="margin-top:14px">${t('رقم واتساب الدعم (بصيغة دولية)', 'Support WhatsApp number (international)')}</label><input class="inp ltr" id="wa" value="${esc(G.ls('gram.wa') || '')}" placeholder="9715xxxxxxx" data-inp="wa"></div></div>`;
  }, { roles: ADM, mobile: false });
  G.inp.wa = (el) => G.ls('gram.wa', el.value.replace(/\D/g, ''));
  G.act.support = () => { const n = G.ls('gram.wa'); if (n) window.open('https://wa.me/' + n, '_blank', 'noopener'); else G.toast(t('أضف رقم الدعم من الإعدادات', 'Add the support number in Settings')); };
  G.sub.pw = async (f) => { try { await G.api('POST', '/password', G.form(f)); G.toast(t('تم تغيير كلمة المرور', 'Password changed')); f.reset(); } catch (_) {} };
  G.route('/guide', () => `${head(t('الأدلة', 'Guides'))}<div class="grid2">${[[t('الإنتاج', 'Production'), t('من تطبيق الفرع: الطبخ ← + ← اختر وصفة ← حدّد الكمية ← أكمل الخطوات ← أدخل الكمية الناتجة. أي نقص عن الهدف يحتاج سبباً ويذهب للمراجعة.', 'In the branch app: Cook → + → pick a recipe → set quantity → finish the steps → enter the output. Any shortfall needs a reason and goes to review.')], [t('الباركود', 'Barcodes'), t('كل دفعة منتجة تحصل على رمز B-000000. امسحه بالكاميرا أو اكتبه، ثم اسحب أو أرجع أو أتلف.', 'Every produced batch gets a B-000000 code. Scan or type it, then withdraw, return or waste.')], [t('الجرد', 'Counts'), t('اختر موقعاً، امسح أو اعدّ كل صنف، ثم أنهِ الجرد لتسوية الفروقات تلقائياً.', 'Pick a location, count each item, then finish to post differences automatically.')], [t('الصور', 'Photos'), t('أضف صوراً للمنتجات والوصفات وكل خطوة من شاشة العناصر والوصفات.', 'Add photos to products, recipes and each step from Items and Recipes.')]].map((g) => `<div class="card"><h3>${g[0]}</h3><p>${g[1]}</p></div>`).join('')}</div>`, { mobile: false });
})();
