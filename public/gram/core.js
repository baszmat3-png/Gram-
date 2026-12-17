'use strict';
// GRAM core: state, API client, i18n, router, UI helpers.
(() => {
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (_) {} return null; };
  const G = (window.G = { S: { user: null, branches: [], locations: [], branch: 0, lang: ls('gram.lang') || 'ar', dark: ls('gram.dark') === '1', demo: false, sum: {} }, act: {}, routes: [], ls });
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  G.$ = $; G.$$ = $$;
  G.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const esc = G.esc;
  G.t = (ar, en) => (G.S.lang === 'en' && en ? en : ar);
  const t = G.t;
  G.fmt = (n, d = 2) => (+n || 0).toLocaleString('en', { minimumFractionDigits: d, maximumFractionDigits: d });
  G.num = (n, d = 3) => (+n || 0).toLocaleString('en', { maximumFractionDigits: d });
  G.unit = (u) => ({ g: t('غ', 'g'), ml: t('مل', 'ml'), pcs: t('قطعة', 'pcs') }[u] || u || '');
  G.qty = (n, u) => `<span class="ltr">${G.num(n)}</span> ${G.unit(u)}`;
  G.date = (ts, withTime = true) => { if (!ts) return '—'; const d = new Date(ts); const o = { day: 'numeric', month: 'short', year: 'numeric' }; if (withTime) { o.hour = '2-digit'; o.minute = '2-digit'; } return d.toLocaleString(G.S.lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', o); };
  G.ago = (ts) => { const d = Math.floor((Date.now() - ts) / 86400000); return d <= 0 ? t('اليوم', 'today') : t(`قبل ${d} يوماً`, `${d}d ago`); };
  G.ymd = (ts) => new Date(ts).toISOString().slice(0, 10);
  G.branchName = (id) => G.S.branches.find((b) => b.id === +id)?.name || '';

  // ---------- API ----------
  G.api = async (method, path, body, opts = {}) => {
    const init = { method, headers: {}, credentials: 'same-origin' };
    if (body instanceof Blob) { init.body = body; init.headers['Content-Type'] = body.type; }
    else if (body !== undefined) { init.body = JSON.stringify(body); init.headers['Content-Type'] = 'application/json'; }
    let r; try { r = await fetch('/gram/api' + path, init); } catch (_) { const e = new Error(t('تعذّر الاتصال بالخادم', 'Cannot reach the server')); if (!opts.quiet) G.toast(e.message, 'err'); throw e; }
    let j = {}; try { j = await r.json(); } catch (_) {}
    if (r.status === 401 && !opts.noAuth) { G.S.user = null; G.boot(); throw new Error('401'); }
    if (!r.ok) { const e = new Error(j.error || 'Error'); e.status = r.status; if (!opts.quiet) G.toast(e.message, 'err'); throw e; }
    return j;
  };
  const qs = (o) => { const p = new URLSearchParams(); for (const k in o) if (o[k] !== undefined && o[k] !== null && o[k] !== '' && o[k] !== 0) p.set(k, o[k]); const s = p.toString(); return s ? '?' + s : ''; };
  G.qs = qs;
  G.br = () => (G.S.user && G.S.user.role === 'org_admin' ? G.S.branch : G.S.user?.branch_id) || 0;
  G.get = (path, params = {}) => G.api('GET', path + qs({ branch: G.br(), ...params }));

  // ---------- UI helpers ----------
  G.toast = (msg, kind = 'ok') => {
    let box = $('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
    const el = document.createElement('div'); el.className = 'toast ' + kind; el.textContent = msg; box.appendChild(el);
    setTimeout(() => el.classList.add('out'), 2600); setTimeout(() => el.remove(), 3000);
  };
  G.modal = (html, cls = '') => {
    const o = document.createElement('div'); o.className = 'overlay'; o.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(o); document.body.classList.add('noscroll');
    const close = () => { o.remove(); if (!$('.overlay')) document.body.classList.remove('noscroll'); };
    o.addEventListener('mousedown', (e) => { if (e.target === o && !cls.includes('sticky')) close(); });
    o.close = close; return o;
  };
  G.confirm = (msg, okLabel) => new Promise((res) => {
    const m = G.modal(`<div class="mb"><p style="font-size:16px;margin:6px 0 18px">${esc(msg)}</p><div class="row end"><button class="btn" data-x="0">${t('إلغاء', 'Cancel')}</button><button class="btn danger" data-x="1">${esc(okLabel || t('تأكيد', 'Confirm'))}</button></div></div>`, 'sm');
    m.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (b) { m.close(); res(b.dataset.x === '1'); } });
  });
  G.prompt = (title, value = '', type = 'text') => new Promise((res) => {
    const m = G.modal(`<div class="mb"><label class="lbl">${esc(title)}</label><input id="pr" class="inp" type="${type}" value="${esc(value)}"><div class="row end" style="margin-top:14px"><button class="btn" data-x="0">${t('إلغاء', 'Cancel')}</button><button class="btn primary" data-x="1">${t('حفظ', 'Save')}</button></div></div>`, 'sm');
    const i = $('#pr', m); i.focus(); i.select();
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { m.close(); res(i.value); } });
    m.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (b) { const v = i.value; m.close(); res(b.dataset.x === '1' ? v : null); } });
  });
  G.img = (url, emoji, cls = '') => url ? `<img class="im ${cls}" src="${esc(url)}" alt="" loading="lazy">` : `<span class="im ph ${cls}">${esc(emoji || '▣')}</span>`;
  G.pill = (txt, kind = '') => `<span class="pill ${kind}">${txt}</span>`;
  G.empty = (txt, ico = '◌') => `<div class="empty"><div class="ei">${ico}</div>${esc(txt)}</div>`;
  G.spinner = () => '<div class="spin"></div>';
  G.form = (root) => { const o = {}; $$('[name]', root).forEach((e) => { o[e.name] = e.type === 'checkbox' ? e.checked : e.value; }); return o; };
  G.debounce = (fn, ms = 250) => { let h; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; };

  // image pick -> resize -> upload
  G.pickImage = () => new Promise((res) => {
    const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.style.display = 'none'; document.body.appendChild(f);
    f.addEventListener('change', async () => {
      const file = f.files[0]; f.remove(); if (!file) return res(null);
      try {
        G.toast(t('جارٍ رفع الصورة…', 'Uploading…'));
        const blob = await shrink(file); const out = await G.api('POST', '/upload', blob); res(out.url);
      } catch (e) { res(null); }
    });
    f.addEventListener('cancel', () => { f.remove(); res(null); }); f.click();
  });
  async function shrink(file, max = 1400) {
    if (file.type === 'image/gif' || file.size < 250000 && /png|webp|jpeg/.test(file.type)) return file;
    const url = URL.createObjectURL(file); const img = await new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    return await new Promise((r) => c.toBlob((b) => r(b), 'image/jpeg', 0.86));
  }
  // image field widget:  <div class="imgfield" data-name="image" data-url="..." data-emoji="🍲">
  G.imgField = (name, url, emoji) => `<div class="imgfield" data-img-field="${name}"><input type="hidden" name="${name}" value="${esc(url || '')}"><div class="imgbox">${G.img(url, emoji, 'big')}</div><div class="col"><button type="button" class="btn sm" data-act="img-pick">${t('اختيار صورة', 'Choose photo')}</button>${url ? `<button type="button" class="btn sm ghost" data-act="img-clear">${t('إزالة', 'Remove')}</button>` : ''}</div></div>`;
  G.act['img-pick'] = async (el) => { const w = el.closest('[data-img-field]'); const u = await G.pickImage(); if (!u) return; $('input', w).value = u; $('.imgbox', w).innerHTML = G.img(u, '', 'big'); };
  G.act['img-clear'] = (el) => { const w = el.closest('[data-img-field]'); $('input', w).value = ''; $('.imgbox', w).innerHTML = G.img('', '▣', 'big'); el.remove(); };

  // ---------- code39 barcode (SVG) ----------
  const C39 = { '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn', K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '*': 'nwnnwnwnn' };
  G.barcode = (text, h = 54) => {
    const s = '*' + String(text).toUpperCase().replace(/[^0-9A-Z-]/g, '') + '*'; let x = 0, bars = '';
    for (const ch of s) { const p = C39[ch]; for (let i = 0; i < 9; i++) { const w = p[i] === 'w' ? 3 : 1; if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="${h}"/>`; x += w; } x += 1; }
    return `<svg class="bc" viewBox="0 0 ${x} ${h}" preserveAspectRatio="none" style="height:${h}px" fill="#000">${bars}</svg>`;
  };

  // ---------- camera scanner ----------
  G.scanner = async (box, onCode) => {
    const supported = 'BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia;
    const stop = { fn: () => {} };
    if (!supported) { box.dataset.nocam = '1'; return stop; }
    let stream, alive = true;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }); } catch (_) { box.dataset.nocam = '1'; return stop; }
    const v = document.createElement('video'); v.setAttribute('playsinline', ''); v.muted = true; v.srcObject = stream; v.className = 'camv'; box.prepend(v); await v.play().catch(() => {});
    const det = new BarcodeDetector({ formats: ['code_39', 'code_128', 'qr_code', 'ean_13'] });
    stop.fn = () => { alive = false; stream.getTracks().forEach((x) => x.stop()); };
    (async function loop() { while (alive) { try { const r = await det.detect(v); if (r[0]) { const c = r[0].rawValue; stop.fn(); onCode(c); return; } } catch (_) {} await new Promise((r) => setTimeout(r, 250)); } })();
    return stop;
  };

  // ---------- router ----------
  G.route = (pattern, handler, opts = {}) => { const keys = []; const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$'); G.routes.push({ re, keys, handler, ...opts }); };
  G.go = (h) => { if (location.hash === '#' + h) G.render(); else location.hash = h; };
  G.cleanup = [];
  G.render = async () => {
    if (!G.S.user) return;
    G.cleanup.splice(0).forEach((f) => { try { f(); } catch (_) {} });
    const h = location.hash.slice(1) || '/home', path = h.split('?')[0];
    let r = G.routes.find((x) => x.re.test(path));
    if (!r) { location.hash = '#/home'; return; }
    const m = r.re.exec(path), params = {}; r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
    if (r.roles && !r.roles.includes(G.S.user.role)) { G.toast(t('غير مسموح', 'Not allowed'), 'err'); location.hash = '#/home'; return; }
    const mobile = G.useMobile(r);
    G.shell(mobile, r, path);
    const box = $('#content'); box.innerHTML = G.spinner();
    const token = (G._tok = (G._tok || 0) + 1);
    try {
      const out = await r.handler(params, path); if (token !== G._tok) return;
      const html = typeof out === 'string' ? out : out.html; box.innerHTML = html; box.scrollTop = 0; window.scrollTo(0, 0);
      if (out && out.after) out.after(box);
    } catch (e) { if (token === G._tok && e.message !== '401') box.innerHTML = G.empty(e.message, '⚠'); }
  };
  G.useMobile = (r) => G.S.user.role === 'staff' || r.mobile === true || (r.mobile !== false && G.ls('gram.shell') === 'm');
  G.reload = () => G.render();

  // ---------- events ----------
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]'); if (a && G.act[a.dataset.act]) { e.preventDefault(); const r = G.act[a.dataset.act](a, e); if (r && r.catch) r.catch(() => {}); return; }
    const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); G.go(g.dataset.go); }
  });
  document.addEventListener('change', (e) => { const a = e.target.closest('[data-chg]'); if (a && G.act[a.dataset.chg]) G.act[a.dataset.chg](a, e); });
  addEventListener('hashchange', () => G.render());

  G.applyTheme = () => { const d = document.documentElement; d.classList.toggle('dark', G.S.dark); d.lang = G.S.lang; d.dir = G.S.lang === 'en' ? 'ltr' : 'rtl'; };
  G.act['theme'] = () => { G.S.dark = !G.S.dark; ls('gram.dark', G.S.dark ? '1' : '0'); G.applyTheme(); G.render(); };
  G.act['lang'] = () => { G.S.lang = G.S.lang === 'en' ? 'ar' : 'en'; ls('gram.lang', G.S.lang); G.applyTheme(); G.render(); };
  G.act['logout'] = async () => { await G.api('POST', '/logout', {}, { noAuth: true }); G.S.user = null; location.hash = ''; G.boot(); };
})();
