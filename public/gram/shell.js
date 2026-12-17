'use strict';
// App shells (desktop admin + mobile staff), login, boot.
(() => {
  const { $, $$, esc, t } = G;
  const ADMIN = ['org_admin', 'branch_admin'];

  // ---------- login ----------
  function loginView() {
    G.applyTheme();
    $('#app').innerHTML = `<div class="login"><svg id="scene" viewBox="0 0 1200 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true"></svg><div class="login-shade"></div>
    <div class="login-card"><div class="logo"><small>YABA</small>GRAM</div><p class="mut">${t('نظام إدارة المطاعم والمخزون والإنتاج', 'Restaurant inventory & production platform')}</p>
    <form id="lf"><label class="lbl">${t('اسم المستخدم', 'Username')}</label><input class="inp" name="username" autocomplete="username" autocapitalize="off" required autofocus>
    <label class="lbl">${t('كلمة المرور', 'Password')}</label><input class="inp" name="password" type="password" autocomplete="current-password" required>
    <div id="lerr" class="err"></div><button class="btn primary block lg" id="lb">${t('دخول', 'Sign in')}</button></form>
    ${G.S.demo ? `<div class="hint">${t('حسابات تجريبية', 'Demo accounts')}: hana · manager · chef</div>` : ''}
    <div class="row center" style="margin-top:14px"><button class="btn ghost sm" data-act="lang">${G.S.lang === 'en' ? 'العربية' : 'English'}</button><button class="btn ghost sm" data-act="theme">${G.S.dark ? '☀' : '☾'}</button></div></div></div>`;
    GScene.attach($('#scene'));
    $('#lf').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = G.form(e.target), b = $('#lb'); b.disabled = true; $('#lerr').textContent = '';
      try { const me = await G.api('POST', '/login', f, { quiet: true, noAuth: true }); GScene.stop(); init(me); }
      catch (er) { $('#lerr').textContent = er.message; b.disabled = false; }
    });
  }

  function init(me) {
    G.S.user = me.user; G.S.branches = me.branches; G.S.locations = me.locations; G.S.demo = me.demo;
    G.S.branch = me.user.role === 'org_admin' ? 0 : me.user.branch_id; G._frame = null;
    G.applyTheme();
    if (!location.hash || location.hash === '#/') location.hash = me.user.role === 'staff' ? '#/cook' : '#/home';
    G.render();
  }
  G.boot = async () => {
    G.applyTheme();
    try { const me = await G.api('GET', '/me', undefined, { quiet: true, noAuth: true }); init(me); }
    catch (_) { G.S.demo = false; loginView(); }
  };

  // ---------- navigation model ----------
  const NAV = () => [
    { id: 'home', ico: '⌂', label: t('الرئيسية', 'Home'), href: '/home', m: ['/home'] },
    { id: 'review', ico: '☑', label: t('للمراجعة', 'To review'), href: '/review', m: ['/review'], badge: 'review' },
    { grp: 'inv', ico: '🏪', label: t('مخزن جرام', 'Inventory'), items: [
      { label: t('العناصر', 'Items'), href: '/items', m: ['/items'] },
      { label: t('الجرد', 'Counts'), href: '/count', m: ['/count'] },
      { label: t('التحويلات', 'Transfers'), href: '/transfers', m: ['/transfers', '/transfer'] },
      { label: t('المخزون حسب الفرع', 'Stock by branch'), href: '/stock', m: ['/stock'] },
      { label: t('أمر شراء جديد', 'New purchase order'), href: '/po', m: ['/po', '/pos'] },
      { label: t('التقارير', 'Reports'), href: '/reports', m: ['/reports'] },
    ] },
    { grp: 'kit', ico: '👨‍🍳', label: t('مطبخ جرام', 'Kitchen'), items: [
      { label: t('الوصفات', 'Recipes'), href: '/recipes', m: ['/recipes'] },
      { label: t('عمليات الإنتاج', 'Production runs'), href: '/runs', m: ['/runs'] },
    ] },
    { id: 'queue', ico: '☰', label: t('طابور جرام', 'Queue'), href: '/queue', m: ['/queue'] },
    { grp: 'gram', ico: '✦', label: t('جرام', 'GRAM'), items: [
      { label: t('الفريق', 'Team'), href: '/team', m: ['/team'] },
      { label: t('الطابعات والملصقات', 'Printers & labels'), href: '/labels', m: ['/labels'] },
      { label: t('الإعدادات', 'Settings'), href: '/settings', m: ['/settings'] },
    ] },
  ];
  const on = (path, m) => (m || []).some((x) => path === x || path.startsWith(x + '/'));
  G.openGroups = G.openGroups || { inv: true, kit: true, gram: true };

  function sideHTML(path) {
    const u = G.S.user;
    let s = `<div class="org"><i>G</i><div><b>GRAM Admin <span class="tag">${t('تطوير', 'DEV')}</span></b><small>TANNOUR &amp; THYME</small></div></div><div class="lbl s">${t('المنظمة', 'Organisation')}</div><nav class="nav">`;
    for (const n of NAV()) {
      if (!n.grp) { s += `<a href="#${n.href}" class="${on(path, n.m) ? 'on' : ''}"><span class="ico">${n.ico}</span>${n.label}${n.badge && G.S.sum[n.badge] ? `<span class="badge">${G.S.sum[n.badge]}</span>` : ''}</a>`; continue; }
      const act = n.items.some((i) => on(path, i.m)), open = G.openGroups[n.grp] || act;
      s += `<button data-act="grp" data-g="${n.grp}" class="${act ? 'on' : ''}"><span class="ico">${n.ico}</span>${n.label}<span class="chev ${open ? 'o' : ''}">‹</span></button><div class="sub ${open ? 'o' : ''}">${n.items.map((i) => `<a href="#${i.href}" class="${on(path, i.m) ? 'on' : ''}">${i.label}</a>`).join('')}</div>`;
    }
    s += `</nav><div class="nav sec"><a href="#/cook" data-act="open-m"><span class="ico">↗</span>${t('فتح تطبيقات المطبخ', 'Open kitchen apps')}</a><a href="#/guide" class="${path === '/guide' ? 'on' : ''}"><span class="ico">📖</span>${t('الأدلة', 'Guides')}</a></div>
    <div class="me"><div class="av">${esc(u.name.split(' ').map((x) => x[0]).join('').slice(0, 2))}</div><div><b>${esc(u.name)}</b><small>${u.role === 'org_admin' ? 'ORG ADMIN' : 'BRANCH ADMIN'}</small></div><button class="ib" data-act="logout" title="${t('خروج', 'Sign out')}">⏻</button></div>`;
    return s;
  }
  G.act.grp = (el) => { const g = el.dataset.g; G.openGroups[g] = !G.openGroups[g]; el.classList.toggle('o'); el.nextElementSibling.classList.toggle('o', G.openGroups[g]); el.querySelector('.chev').classList.toggle('o', G.openGroups[g]); };
  G.act['open-m'] = () => { G.ls('gram.shell', 'm'); };
  G.act['open-d'] = () => { G.ls('gram.shell', 'd'); G.go('/home'); };
  G.act['side'] = () => { $('#dshell')?.classList.toggle('drawer'); };
  G.act['branch'] = (el) => { G.S.branch = +el.value; G.render(); };

  function topHTML(path) {
    const u = G.S.user, home = path === '/home';
    return `<button class="ib mobile-only" data-act="side">☰</button>
    ${u.role === 'org_admin' ? `<select class="pill sel" data-chg="branch"><option value="0">${t('كل الفروع', 'All branches')}</option>${G.S.branches.map((b) => `<option value="${b.id}" ${b.id === G.S.branch ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>` : `<span class="pill">${esc(G.branchName(u.branch_id))}</span>`}
    ${home ? `<button class="pill ghost" data-act="chat-new">⟲ ${t('محادثة جديدة', 'New chat')}</button><button class="pill ghost" data-go="/runs">▯ ${t('المسودات', 'Drafts')}</button>` : ''}
    <span class="sp"></span><button class="pill ok" data-act="support">☏ ${t('الدعم عبر واتساب', 'WhatsApp support')}</button>
    <button class="ib" data-go="/review" title="${t('للمراجعة', 'Review')}">🔔${G.S.sum.review ? `<span class="dot">${G.S.sum.review}</span>` : ''}</button>
    <button class="ib" data-act="lang">${G.S.lang === 'en' ? 'ع' : 'EN'}</button><button class="ib" data-act="theme">${G.S.dark ? '☀' : '☾'}</button><div class="av sm">${esc(G.S.user.name[0])}</div>`;
  }
  G.act.support = () => G.toast(t('اربط رقم واتساب الدعم من الإعدادات', 'Set the support WhatsApp number in Settings'));

  const MTABS = () => {
    const a = G.S.user.role !== 'staff';
    return [['cook', t('الطبخ', 'Cook'), '👨‍🍳', ['/cook', '/run']], ['prep', t('التحضير', 'Prep'), '📦', ['/prep']], ['stock', t('المخزن', 'Stock'), '🗄', ['/stock']], ['count', t('الجرد', 'Count'), '🔢', ['/count']], ['barcode', t('باركود', 'Barcode'), '⌗', ['/barcode']], ...(a ? [['review', t('الإشراف', 'Review'), '✅', ['/review']]] : []), ['log', t('سجل المسح', 'Scan log'), '🕘', ['/log']], ['recv', t('الاستلام', 'Receive'), '📥', ['/recv']], ['queue', t('الطابور', 'Queue'), '☰', ['/queue']], ['transfers', t('التحويلات', 'Transfers'), '⇄', ['/transfers', '/transfer']]];
  };

  G.shell = async (mobile, route, path) => {
    const frame = mobile ? 'm' : 'd';
    G.applyTheme();
    if (G._frame !== frame || !$('#content')) {
      G._frame = frame;
      $('#app').innerHTML = mobile
        ? `<div id="mshell"><header class="mtop" id="mtop"></header><main id="content" class="m"></main><nav class="mtabs" id="mtabs"></nav></div>`
        : `<div id="dshell"><div class="panel"><header class="top" id="top"></header><div class="banner"><span>⚗ ${t('بيئة اختبار — البيانات تجريبية', 'Test environment — demo data')}</span></div><div class="branchbar" id="bbar"></div><main id="content"></main></div><aside id="side"></aside><div id="bd" data-act="side"></div></div>`;
    }
    if (mobile) {
      const u = G.S.user;
      $('#mtop').innerHTML = `<i class="g">G</i><b class="bn">${esc(G.branchName(G.br() || 1).replace(/^Tannour & Thyme\s*/, ""))}</b><span class="tag" title="TEST">${t('اختبار', 'TEST')}</span><span class="sp"></span>${u.role !== 'staff' ? `<button class="ib" data-act="open-d" aria-label="dashboard">⌂</button>` : ''}<button class="ib" data-act="lang">${G.S.lang === 'en' ? 'ع' : 'EN'}</button><button class="ib" data-act="theme">${G.S.dark ? '☀' : '☾'}</button><button class="ib" data-act="logout" aria-label="logout">⏻</button>`;
      const at = MTABS();
      $('#mtabs').innerHTML = at.map((x) => `<a href="#/${x[0] === 'cook' ? 'cook' : x[0]}" class="${on(path, x[3]) ? 'on' : ''}"><span>${x[2]}</span>${x[1]}${x[0] === 'review' && G.S.sum.review ? `<em>${G.S.sum.review}</em>` : ''}</a>`).join('');
      $('#mtabs .on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    } else {
      $('#side').innerHTML = sideHTML(path); $('#top').innerHTML = topHTML(path);
      const bb = $('#bbar'); const b = G.S.user.role === 'org_admin' ? G.S.branch : G.S.user.branch_id;
      bb.style.display = b ? 'flex' : 'none'; bb.innerHTML = b ? `<span>◉ ${t('العرض بصفته مدير فرع', 'Viewing as branch manager')} — ${esc(G.branchName(b))}</span>${G.S.user.role === 'org_admin' ? `<button class="btn sm" data-act="exit-branch">× ${t('خروج', 'Exit')}</button>` : ''}` : '';
      $('#dshell').classList.remove('drawer');
    }
    // refresh badge counts (non-blocking)
    G.get('/summary', {}).then((s) => { const old = JSON.stringify(G.S.sum); G.S.sum = s; if (JSON.stringify(s) !== old) { const bd = $('#side .badge'); if (!mobile) { $('#side').innerHTML = sideHTML(path); $('#top').innerHTML = topHTML(path); } else $('#mtabs').innerHTML = MTABS().map((x) => `<a href="#/${x[0]}" class="${on(path, x[3]) ? 'on' : ''}"><span>${x[2]}</span>${x[1]}${x[0] === 'review' && s.review ? `<em>${s.review}</em>` : ''}</a>`).join(''); } }).catch(() => {});
  };
  G.act['exit-branch'] = () => { G.S.branch = 0; G.render(); };

  // default route access
  G.defaultRoute = () => (G.S.user.role === 'staff' ? '/cook' : '/home');
  addEventListener('DOMContentLoaded', () => G.boot());
})();
