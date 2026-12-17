'use strict';
// GRAM HTTP layer: auth, REST API, uploads, static files. No external dependencies.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const D = require('./db');
const { db, tx, nextCode, now, DAY, UPLOADS } = D;

const PUB = path.join(__dirname, '..', 'public', 'gram');
const SECRET = process.env.GRAM_SECRET || (D.get('secret') || (D.set('secret', crypto.randomBytes(32).toString('hex')), D.get('secret')));
const SECURE = process.env.NODE_ENV === 'production' || !!process.env.RAILWAY_ENVIRONMENT;
const q = (sql, ...p) => db.prepare(sql).all(...p);
const one = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
const rid = (r) => +r.lastInsertRowid;

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const bad = (m) => new HttpError(400, m), forbid = () => new HttpError(403, 'غير مسموح'), nf = (m) => new HttpError(404, m || 'غير موجود');

// ---------- sessions ----------
const b64 = (b) => Buffer.from(b).toString('base64url');
const sign = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function makeToken(uid) { const p = b64(JSON.stringify({ u: uid, e: now() + 14 * DAY })); return p + '.' + sign(p); }
function readToken(t) {
  if (!t) return null; const [p, s] = t.split('.'); if (!p || !s) return null;
  const a = Buffer.from(s), b = Buffer.from(sign(p)); if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const j = JSON.parse(Buffer.from(p, 'base64url').toString()); return j.e > now() ? j.u : null; } catch (_) { return null; }
}
const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((x) => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const tries = new Map();
function throttle(ip) { const t = now(), a = (tries.get(ip) || []).filter((x) => t - x < 300000); if (a.length >= 10) return false; a.push(t); tries.set(ip, a); return true; }
setInterval(() => { const t = now(); for (const [k, v] of tries) if (!v.some((x) => t - x < 300000)) tries.delete(k); }, 600000).unref();

// ---------- helpers ----------
const ADMIN = ['org_admin', 'branch_admin'];
const need = (u, ...roles) => { if (!u) throw new HttpError(401, 'سجّل الدخول'); if (roles.length && !roles.includes(u.role)) throw forbid(); };
// which branch does this request act on?
function branchOf(u, v) { if (u.role !== 'org_admin') return u.branch_id; const n = +v; return n || null; }
function branchReq(u, v) { const b = branchOf(u, v) || (u.role === 'org_admin' ? 1 : null); if (!b) throw bad('الفرع مطلوب'); return b; }
const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const str = (v, max = 400) => String(v == null ? '' : v).trim().slice(0, max);
const unitAr = { g: 'غ', ml: 'مل', pcs: 'قطعة' };
function range(qs) {
  const to = qs.to ? new Date(qs.to + 'T23:59:59.999Z').getTime() : now();
  const from = qs.from ? new Date(qs.from + 'T00:00:00Z').getTime() : to - 30 * DAY;
  return [from, to];
}
const page = (qs, d = 50) => { const l = Math.min(200, Math.max(1, +qs.limit || d)), o = Math.max(0, +qs.offset || 0); return [l, o]; };
const normAr = (s) => String(s || '').toLowerCase().replace(/[\u064B-\u065F\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}\s]/gu, ' ');
const stockQ = (branch) => `(select item_id, sum(qty) q from movements where voided=0 ${branch ? 'and branch_id=' + (+branch) : ''} group by item_id)`;

function readBody(req, max = 1e6) {
  return new Promise((res, rej) => {
    const ch = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { rej(new HttpError(413, 'الملف كبير')); req.destroy(); } else ch.push(c); });
    req.on('end', () => res(Buffer.concat(ch)));
    req.on('error', rej);
  });
}
async function json(req) { const b = await readBody(req); if (!b.length) return {}; try { return JSON.parse(b.toString('utf8')); } catch (_) { throw bad('JSON غير صالح'); } }

// ---------- handlers ----------
const R = []; // [method, regex, fn]
const route = (m, p, fn) => R.push([m, new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn]);

route('POST', '/login', async (c) => {
  if (!throttle(c.ip)) throw new HttpError(429, 'محاولات كثيرة، حاول بعد قليل');
  const b = await json(c.req), u = one('select * from users where username=? and active=1', str(b.username, 60).toLowerCase());
  if (!u || !D.checkPass(String(b.password || ''), u.pass)) throw new HttpError(401, 'اسم المستخدم أو كلمة المرور غير صحيحة');
  c.cookie = `gram_s=${makeToken(u.id)}; Path=/gram; HttpOnly; SameSite=Lax; Max-Age=${14 * 86400}${SECURE ? '; Secure' : ''}`;
  return me(u);
});
route('POST', '/logout', async (c) => { c.cookie = 'gram_s=; Path=/gram; HttpOnly; Max-Age=0'; return { ok: 1 }; });
function me(u) {
  const branches = u.role === 'org_admin' ? q('select * from branches') : q('select * from branches where id=?', u.branch_id);
  return { user: { id: u.id, name: u.name, username: u.username, role: u.role, branch_id: u.branch_id }, branches, locations: q('select * from locations order by branch_id, sort'), demo: process.env.GRAM_DEMO === '1' };
}
route('GET', '/me', async (c) => { need(c.u); return me(c.u); });
route('GET', '/summary', async (c) => {
  need(c.u); const b = branchOf(c.u, c.qs.branch), bw = b ? 'and branch_id=' + b : '';
  return {
    review: one(`select count(*) n from runs where status='pending_review' ${bw}`).n,
    open_runs: one(`select count(*) n from runs where status='open' ${bw}`).n,
    open_batches: one(`select count(*) n from batches where status='open' and qty>0 ${bw}`).n,
    expired: one(`select count(*) n from batches where status='open' and qty>0 and expires_at<? ${bw}`, now()).n,
    transfers: one(`select count(*) n from transfers where status in ('requested','sent')`).n,
    items: one("select count(*) n from items where active=1").n,
    po_waiting: one("select count(*) n from purchase_orders where status='sent'").n,
  };
});

// ----- items -----
route('GET', '/items', async (c) => {
  need(c.u); const [l, o] = page(c.qs), br = branchOf(c.u, c.qs.branch), w = ['i.active=1'], p = [];
  if (c.qs.kind) { w.push('i.kind=?'); p.push(c.qs.kind); }
  if (c.qs.supplier) { w.push('i.supplier_id=?'); p.push(+c.qs.supplier); }
  if (c.qs.q) { w.push('(i.name like ? or i.name_en like ?)'); p.push('%' + c.qs.q + '%', '%' + c.qs.q + '%'); }
  const where = w.join(' and ');
  const rows = q(`select i.*, s.name supplier, coalesce(st.q,0) stock from items i left join suppliers s on s.id=i.supplier_id left join ${stockQ(br)} st on st.item_id=i.id where ${where} order by i.kind, i.name limit ? offset ?`, ...p, l, o);
  return { rows, total: one(`select count(*) n from items i where ${where}`, ...p).n };
});
const itemBody = (b) => {
  const name = str(b.name, 120); if (!name) throw bad('الاسم مطلوب');
  const unit = ['g', 'ml', 'pcs'].includes(b.unit) ? b.unit : 'g';
  return { kind: b.kind === 'prep' ? 'prep' : 'raw', name, name_en: str(b.name_en, 120), unit, pack: str(b.pack, 120), pack_qty: Math.max(0, num(b.pack_qty, 1)) || 1, price: Math.max(0, num(b.price)), supplier_id: +b.supplier_id || null, category: str(b.category, 60), image: str(b.image, 200) || null, min_qty: Math.max(0, num(b.min_qty)), shelf_days: Math.max(0, Math.round(num(b.shelf_days, 2))), emoji: str(b.emoji, 8) };
};
const safeImg = (u) => (u && /^\/gram\/uploads\/[a-f0-9]{16,}\.(jpg|png|webp|gif)$/.test(u) ? u : null);
route('POST', '/items', async (c) => {
  need(c.u, ...ADMIN); const v = itemBody(await json(c.req)); v.image = safeImg(v.image);
  const id = rid(run('insert into items(kind,name,name_en,unit,pack,pack_qty,price,supplier_id,category,image,min_qty,shelf_days,emoji) values(?,?,?,?,?,?,?,?,?,?,?,?,?)', v.kind, v.name, v.name_en, v.unit, v.pack, v.pack_qty, v.price, v.supplier_id, v.category, v.image, v.min_qty, v.shelf_days, v.emoji));
  return one('select * from items where id=?', id);
});
route('PUT', '/items/:id', async (c) => {
  need(c.u, ...ADMIN); const v = itemBody(await json(c.req)); v.image = safeImg(v.image);
  if (!one('select 1 from items where id=?', +c.p.id)) throw nf();
  run('update items set kind=?,name=?,name_en=?,unit=?,pack=?,pack_qty=?,price=?,supplier_id=?,category=?,image=?,min_qty=?,shelf_days=?,emoji=? where id=?', v.kind, v.name, v.name_en, v.unit, v.pack, v.pack_qty, v.price, v.supplier_id, v.category, v.image, v.min_qty, v.shelf_days, v.emoji, +c.p.id);
  return one('select * from items where id=?', +c.p.id);
});
route('DELETE', '/items/:id', async (c) => { need(c.u, ...ADMIN); run('update items set active=0 where id=?', +c.p.id); return { ok: 1 }; });
route('GET', '/suppliers', async (c) => { need(c.u); return q('select s.*, (select count(*) from items where supplier_id=s.id and active=1) n from suppliers s where active=1 order by id'); });

// ----- uploads -----
route('POST', '/upload', async (c) => {
  need(c.u, ...ADMIN); const b = await readBody(c.req, 6e6);
  let ext = null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ext = 'jpg';
  else if (b.slice(0, 4).toString('hex') === '89504e47') ext = 'png';
  else if (b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') ext = 'webp';
  else if (b.slice(0, 4).toString() === 'GIF8') ext = 'gif';
  if (!ext) throw bad('صيغة الصورة غير مدعومة (JPG/PNG/WEBP/GIF)');
  const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
  fs.writeFileSync(path.join(UPLOADS, name), b);
  return { url: '/gram/uploads/' + name };
});

// ----- stock / batches -----
route('GET', '/stock', async (c) => {
  need(c.u); const [l, o] = page(c.qs, 100), w = ['i.active=1'], p = [];
  if (c.qs.kind) { w.push('i.kind=?'); p.push(c.qs.kind); }
  if (c.qs.q) { w.push('i.name like ?'); p.push('%' + c.qs.q + '%'); }
  const brs = c.u.role === 'org_admin' ? q('select id from branches') : [{ id: c.u.branch_id }];
  const cols = brs.map((b) => `coalesce((select sum(qty) from movements where voided=0 and item_id=i.id and branch_id=${b.id}),0) b${b.id}`).join(',');
  const rows = q(`select i.id,i.name,i.name_en,i.unit,i.kind,i.image,i.emoji,i.min_qty,${cols} from items i where ${w.join(' and ')} order by i.kind,i.name limit ? offset ?`, ...p, l, o);
  return { rows, branches: brs.map((b) => b.id), total: one(`select count(*) n from items i where ${w.join(' and ')}`, ...p).n };
});
route('GET', '/locations/stock', async (c) => {
  need(c.u); const b = branchReq(c.u, c.qs.branch);
  return q(`select l.id,l.name,l.name_en,(select count(*) from items where active=1) total_items, coalesce((select count(distinct item_id) from movements where voided=0 and location_id=l.id),0) items from locations l where l.branch_id=? order by l.sort`, b);
});
route('GET', '/batches', async (c) => {
  need(c.u); const b = branchOf(c.u, c.qs.branch), w = ['1=1'], p = [];
  if (b) { w.push('b.branch_id=?'); p.push(b); }
  if (c.qs.status) { w.push('b.status=?'); p.push(c.qs.status); }
  if (c.qs.item) { w.push('b.item_id=?'); p.push(+c.qs.item); }
  return q(`select b.*, i.name, i.name_en, i.unit, i.image, i.emoji, l.name location from batches b join items i on i.id=b.item_id left join locations l on l.id=b.location_id where ${w.join(' and ')} order by b.produced_at desc limit 200`, ...p);
});
const batchCode = (v) => { const m = String(v).toUpperCase().match(/(\d{1,9})/); return m ? 'B-' + m[1].padStart(6, '0') : null; };
function batchFull(code, u) {
  const b = one('select b.*, i.name, i.name_en, i.unit, i.image, i.emoji from batches b join items i on i.id=b.item_id where b.code=?', code);
  if (!b || (u.role !== 'org_admin' && b.branch_id !== u.branch_id)) return null;
  b.expired = b.status !== 'discarded' && b.expires_at && b.expires_at < now();
  b.older_open = one("select code, produced_at from batches where item_id=? and branch_id=? and status='open' and qty>0 and id<>? and produced_at<? order by produced_at limit 1", b.item_id, b.branch_id, b.id, b.produced_at) || null;
  return b;
}
route('GET', '/batches/:code', async (c) => { need(c.u); const code = batchCode(c.p.code); const b = code && batchFull(code, c.u); if (!b) throw nf('لم يتم العثور على الحاوية'); return b; });
route('POST', '/batches/:code/action', async (c) => {
  need(c.u); const b = await json(c.req), code = batchCode(c.p.code);
  return tx(() => {
    const x = code && batchFull(code, c.u); if (!x) throw nf('لم يتم العثور على الحاوية');
    const type = b.type; let qty = num(b.qty);
    if (!['withdraw', 'return', 'waste'].includes(type)) throw bad('إجراء غير معروف');
    if (type === 'return') { if (qty <= 0 || qty > x.qty0 - x.qty + 1e-9) throw bad('كمية الإرجاع غير صالحة'); }
    else { if (qty <= 0 || qty > x.qty + 1e-9) throw bad('الكمية أكبر من المتوفر'); }
    if (x.status === 'discarded') throw bad('هذه الحاوية ملغاة');
    if (type === 'withdraw' && x.expired && !b.confirm_expired) throw bad('الحاوية منتهية الصلاحية');
    const nq = type === 'return' ? x.qty + qty : x.qty - qty, st = nq <= 1e-9 ? 'empty' : 'open';
    run('update batches set qty=?, status=?, opened_at=coalesce(opened_at,?) where id=?', nq, st, now(), x.id);
    run('insert into movements(ts,branch_id,location_id,item_id,batch_id,kind,qty,value,user_id,ref,note) values(?,?,?,?,?,?,?,?,?,?,?)', now(), x.branch_id, x.location_id, x.item_id, x.id, type, type === 'return' ? qty : -qty, 0, c.u.id, type === 'waste' ? str(b.reason, 60) || 'other' : null, str(b.note, 200) || null);
    run('insert into scans(ts,user_id,branch_id,code,action,item_id,qty) values(?,?,?,?,?,?,?)', now(), c.u.id, x.branch_id, x.code, type, x.item_id, qty);
    return batchFull(code, c.u);
  });
});
route('GET', '/outstanding', async (c) => {
  need(c.u); const b = branchReq(c.u, c.qs.branch);
  return q("select b.code, b.qty, b.qty0, b.opened_at, b.expires_at, i.name, i.unit, i.emoji, i.image from batches b join items i on i.id=b.item_id where b.branch_id=? and b.status='open' and b.qty>0 and b.qty<b.qty0 order by b.opened_at", b);
});
route('GET', '/scans', async (c) => {
  need(c.u); const [l, o] = page(c.qs, 50), b = branchOf(c.u, c.qs.branch);
  return q(`select s.*, i.name, i.unit, u.name user from scans s left join items i on i.id=s.item_id left join users u on u.id=s.user_id ${b ? 'where s.branch_id=' + b : ''} order by s.ts desc limit ? offset ?`, l, o);
});

// ----- recipes -----
route('GET', '/recipes', async (c) => {
  need(c.u);
  return q('select r.*, i.emoji, i.image item_image, i.shelf_days, (select count(*) from recipe_steps where recipe_id=r.id) steps from recipes r join items i on i.id=r.item_id where r.active=1 order by r.name');
});
function recipeFull(id) {
  const r = one('select r.*, i.emoji, i.shelf_days, i.image item_image from recipes r join items i on i.id=r.item_id where r.id=?', id); if (!r) return null;
  r.ings = q('select ri.id, ri.item_id, ri.amount, i.name, i.name_en, i.unit, i.image, i.emoji, i.price, i.pack_qty from recipe_ing ri join items i on i.id=ri.item_id where ri.recipe_id=? order by ri.sort, ri.id', id);
  r.steps = q('select idx, text, text_en, image from recipe_steps where recipe_id=? order by idx', id);
  return r;
}
route('GET', '/recipes/:id', async (c) => { need(c.u); const r = recipeFull(+c.p.id); if (!r) throw nf(); return r; });
function saveRecipe(id, b) {
  const name = str(b.name, 120); if (!name) throw bad('اسم الوصفة مطلوب');
  const yq = num(b.yield_qty); if (yq <= 0) throw bad('كمية الإنتاج مطلوبة');
  const unit = ['g', 'ml', 'pcs'].includes(b.yield_unit) ? b.yield_unit : 'g';
  return tx(() => {
    let r = id ? one('select * from recipes where id=?', id) : null;
    if (id && !r) throw nf();
    let itemId;
    if (!r) {
      itemId = rid(run("insert into items(kind,name,name_en,unit,pack,pack_qty,category,image,emoji,shelf_days) values('prep',?,?,?,?,?,'PREP',?,?,?)", name, str(b.name_en), unit, str(b.container) || 'عبوة', num(b.container_qty, yq) || yq, safeImg(b.image), str(b.emoji, 8) || '🍲', Math.round(num(b.shelf_days, 2))));
      id = rid(run('insert into recipes(item_id,name,name_en,yield_qty,yield_unit,container,container_qty,station,image) values(?,?,?,?,?,?,?,?,?)', itemId, name, str(b.name_en), yq, unit, str(b.container) || 'عبوة', num(b.container_qty, yq) || yq, str(b.station, 80), safeImg(b.image)));
    } else {
      itemId = r.item_id;
      run('update recipes set name=?,name_en=?,yield_qty=?,yield_unit=?,container=?,container_qty=?,station=?,image=? where id=?', name, str(b.name_en), yq, unit, str(b.container) || 'عبوة', num(b.container_qty, yq) || yq, str(b.station, 80), safeImg(b.image), id);
      run('update items set name=?,name_en=?,unit=?,image=?,emoji=?,shelf_days=? where id=?', name, str(b.name_en), unit, safeImg(b.image), str(b.emoji, 8) || '🍲', Math.round(num(b.shelf_days, 2)), itemId);
      run('delete from recipe_ing where recipe_id=?', id); run('delete from recipe_steps where recipe_id=?', id);
    }
    (b.ings || []).forEach((g, i) => { if (+g.item_id && num(g.amount) > 0 && one('select 1 from items where id=?', +g.item_id)) run('insert into recipe_ing(recipe_id,item_id,amount,sort) values(?,?,?,?)', id, +g.item_id, num(g.amount), i); });
    (b.steps || []).forEach((s, i) => { if (str(s.text) || str(s.text_en)) run('insert into recipe_steps(recipe_id,idx,text,text_en,image) values(?,?,?,?,?)', id, i + 1, str(s.text, 1000), str(s.text_en, 1000), safeImg(s.image)); });
    return recipeFull(id);
  });
}
route('POST', '/recipes', async (c) => { need(c.u, ...ADMIN); return saveRecipe(0, await json(c.req)); });
route('PUT', '/recipes/:id', async (c) => { need(c.u, ...ADMIN); return saveRecipe(+c.p.id, await json(c.req)); });
route('DELETE', '/recipes/:id', async (c) => { need(c.u, ...ADMIN); run('update recipes set active=0 where id=?', +c.p.id); return { ok: 1 }; });

// ----- production runs -----
const REASONS = ['materials_short', 'production_short', 'waste', 'recipe_change', 'measure_fix', 'other'];
route('GET', '/tasks', async (c) => {
  need(c.u); const b = branchReq(c.u, c.qs.branch), today = new Date().toISOString().slice(0, 10);
  const sel = 'select r.*, rc.name, rc.name_en, rc.station, rc.yield_unit unit, i.emoji, i.image from runs r join recipes rc on rc.id=r.recipe_id join items i on i.id=rc.item_id';
  return {
    today: q(`${sel} where r.branch_id=? and r.plan_date=? and r.status<>'cancelled' order by r.id desc`, b, today),
    open_old: q(`${sel} where r.branch_id=? and r.status='open' and r.plan_date<? order by r.plan_date`, b, today),
    previous: one("select count(*) n from runs where branch_id=? and status in ('approved','discarded') and plan_date<?", b, today).n,
    open_old_n: one("select count(*) n from runs where branch_id=? and status='open' and plan_date<?", b, today).n,
  };
});
route('GET', '/runs', async (c) => {
  need(c.u); const b = branchOf(c.u, c.qs.branch), w = ['1=1'], p = [];
  if (b) { w.push('r.branch_id=?'); p.push(b); }
  if (c.qs.status) { w.push('r.status=?'); p.push(c.qs.status); }
  const [l, o] = page(c.qs, 50);
  return q(`select r.*, rc.name, rc.name_en, rc.yield_unit unit, i.emoji, i.image, u.name user from runs r join recipes rc on rc.id=r.recipe_id join items i on i.id=rc.item_id left join users u on u.id=r.user_id where ${w.join(' and ')} order by r.id desc limit ? offset ?`, ...p, l, o);
});
route('GET', '/runs/:id', async (c) => {
  need(c.u); const r = one('select * from runs where id=?', +c.p.id); if (!r || (c.u.role !== 'org_admin' && r.branch_id !== c.u.branch_id)) throw nf();
  r.recipe = recipeFull(r.recipe_id); if (r.batch_id) r.batch = one('select * from batches where id=?', r.batch_id); return r;
});
route('POST', '/runs', async (c) => { // start a run from a recipe
  need(c.u); const b = await json(c.req), br = branchReq(c.u, b.branch_id), rc = one('select * from recipes where id=?', +b.recipe_id);
  if (!rc) throw nf('الوصفة غير موجودة'); const target = num(b.target, rc.yield_qty); if (target <= 0) throw bad('الكمية غير صالحة');
  const id = rid(run("insert into runs(code,recipe_id,branch_id,plan_date,target,scale,status,user_id,started_at) values(?,?,?,?,?,?,?,?,?)", nextCode('R-', 'seq_run'), rc.id, br, new Date().toISOString().slice(0, 10), target, target / rc.yield_qty, 'open', c.u.id, now()));
  return one('select * from runs where id=?', id);
});
route('POST', '/runs/:id/finish', async (c) => {
  need(c.u); const b = await json(c.req);
  return tx(() => {
    const r = one('select * from runs where id=?', +c.p.id); if (!r || (c.u.role !== 'org_admin' && r.branch_id !== c.u.branch_id)) throw nf();
    if (r.status !== 'open') throw bad('هذه المهمة مكتملة بالفعل');
    const rc = recipeFull(r.recipe_id), actual = num(b.actual, -1); if (actual < 0) throw bad('أدخل الكمية الناتجة');
    const short = actual < r.target * 0.995, reason = str(b.reason, 30);
    if (short && !REASONS.includes(reason)) throw bad('اختر سبب النقص');
    const scale = r.target / rc.yield_qty, ing = b.ing && typeof b.ing === 'object' ? b.ing : {};
    const loc = one("select id from locations where branch_id=? order by sort limit 1", r.branch_id).id;
    // consume raw materials (as actually weighed if supplied)
    for (const g of rc.ings) {
      const used = num(ing[g.item_id], g.amount * scale); if (used <= 0) continue;
      run("insert into movements(ts,branch_id,location_id,item_id,kind,qty,value,user_id,ref) values(?,?,?,?,'consume',?,?,?,?)", now(), r.branch_id, loc, g.item_id, -used, used / g.pack_qty * g.price, c.u.id, r.code);
    }
    const code = nextCode('B-', 'seq_batch'), shelf = (rc.shelf_days || 2) * DAY;
    const bid = rid(run("insert into batches(code,item_id,branch_id,location_id,qty0,qty,status,produced_at,expires_at,run_id) values(?,?,?,?,?,?,?,?,?,?)", code, rc.item_id, r.branch_id, loc, actual, actual, 'open', now(), now() + shelf, r.id));
    run("insert into movements(ts,branch_id,location_id,item_id,batch_id,kind,qty,value,user_id,ref) values(?,?,?,?,?,'produce',?,0,?,?)", now(), r.branch_id, loc, rc.item_id, bid, actual, c.u.id, r.code);
    run('update runs set status=?, actual=?, reason=?, note=?, ing_json=?, finished_at=?, batch_id=?, user_id=? where id=?', short ? 'pending_review' : 'approved', actual, short ? reason : null, str(b.note, 400) || null, JSON.stringify(ing), now(), bid, c.u.id, r.id);
    return { run: one('select * from runs where id=?', r.id), batch: one('select * from batches where id=?', bid), item: one('select name,unit,emoji from items where id=?', rc.item_id) };
  });
});
route('POST', '/runs/:id/review', async (c) => {
  need(c.u, ...ADMIN); const b = await json(c.req);
  return tx(() => {
    const r = one('select * from runs where id=?', +c.p.id); if (!r || (c.u.role !== 'org_admin' && r.branch_id !== c.u.branch_id)) throw nf();
    if (r.status !== 'pending_review') throw bad('لا تنتظر المراجعة');
    if (b.approve) run("update runs set status='approved', reviewed_by=?, reviewed_at=? where id=?", c.u.id, now(), r.id);
    else {
      run("update runs set status='discarded', reviewed_by=?, reviewed_at=? where id=?", c.u.id, now(), r.id);
      if (r.batch_id) { run("update batches set status='discarded', qty=0 where id=?", r.batch_id); run('update movements set voided=1 where batch_id=? and kind=?', r.batch_id, 'produce'); }
    }
    return { ok: 1 };
  });
});
route('POST', '/runs/:id/cancel', async (c) => { need(c.u); run("update runs set status='cancelled' where id=? and status='open'", +c.p.id); return { ok: 1 }; });
route('GET', '/review', async (c) => {
  need(c.u, ...ADMIN); const b = branchOf(c.u, c.qs.branch);
  const items = q(`select r.*, rc.name, rc.name_en, rc.yield_unit unit, i.emoji, i.image, u.name user from runs r join recipes rc on rc.id=r.recipe_id join items i on i.id=rc.item_id left join users u on u.id=r.user_id where r.status='pending_review' ${b ? 'and r.branch_id=' + b : ''} order by r.finished_at desc`);
  const stale = q(`select r.*, rc.name, rc.name_en, i.emoji, i.image from runs r join recipes rc on rc.id=r.recipe_id join items i on i.id=rc.item_id where r.status='open' and r.plan_date<? ${b ? 'and r.branch_id=' + b : ''} order by r.plan_date`, new Date().toISOString().slice(0, 10));
  return { items, stale };
});

// ----- purchase orders -----
route('GET', '/purchase-orders', async (c) => {
  need(c.u); const [l, o] = page(c.qs, 50);
  return q('select p.*, s.name supplier, (select count(*) from po_lines where po_id=p.id) lines from purchase_orders p join suppliers s on s.id=p.supplier_id order by p.id desc limit ? offset ?', l, o);
});
route('GET', '/purchase-orders/:id', async (c) => {
  need(c.u); const p = one('select p.*, s.name supplier from purchase_orders p join suppliers s on s.id=p.supplier_id where p.id=?', +c.p.id); if (!p) throw nf();
  p.lines = q('select l.*, i.name, i.pack, i.emoji, i.image from po_lines l join items i on i.id=l.item_id where l.po_id=?', p.id); return p;
});
route('POST', '/purchase-orders', async (c) => {
  need(c.u, ...ADMIN); const b = await json(c.req);
  return tx(() => {
    const sup = one('select * from suppliers where id=?', +b.supplier_id); if (!sup) throw bad('اختر موّرداً');
    const lines = (b.lines || []).map((x) => ({ item_id: +x.item_id, packs: num(x.packs) })).filter((x) => x.packs > 0);
    if (!lines.length) throw bad('أضف صنفاً واحداً على الأقل');
    let total = 0; const rows = lines.map((x) => { const it = one('select id,price,supplier_id from items where id=? and active=1', x.item_id); if (!it || it.supplier_id !== sup.id) throw bad('صنف غير تابع لهذا الموّرد'); total += it.price * x.packs; return { ...x, price: it.price }; });
    const send = b.status === 'sent', id = rid(run('insert into purchase_orders(code,supplier_id,branch_id,status,notes,total,created_by,created_at,sent_at) values(?,?,?,?,?,?,?,?,?)', nextCode('PO-', 'seq_po'), sup.id, branchReq(c.u, b.branch_id), send ? 'sent' : 'draft', str(b.notes, 600), total, c.u.id, now(), send ? now() : null));
    rows.forEach((x) => run('insert into po_lines(po_id,item_id,packs,price) values(?,?,?,?)', id, x.item_id, x.packs, x.price));
    return one('select * from purchase_orders where id=?', id);
  });
});
route('POST', '/purchase-orders/:id/send', async (c) => { need(c.u, ...ADMIN); run("update purchase_orders set status='sent', sent_at=? where id=? and status='draft'", now(), +c.p.id); return { ok: 1 }; });
route('POST', '/purchase-orders/:id/receive', async (c) => {
  need(c.u); return tx(() => {
    const p = one('select * from purchase_orders where id=?', +c.p.id); if (!p) throw nf(); if (p.status === 'received') throw bad('تم الاستلام مسبقاً');
    const loc = one("select id from locations where branch_id=? and name='المخزن الجاف'", p.branch_id || 1)?.id;
    for (const l of q('select l.*, i.pack_qty from po_lines l join items i on i.id=l.item_id where po_id=?', p.id))
      run("insert into movements(ts,branch_id,location_id,item_id,kind,qty,value,user_id,ref) values(?,?,?,?,'receive',?,?,?,?)", now(), p.branch_id || 1, loc, l.item_id, l.packs * l.pack_qty, l.packs * l.price, c.u.id, 'PO:' + p.code);
    run("update purchase_orders set status='received', received_at=? where id=?", now(), p.id); return { ok: 1 };
  });
});
route('DELETE', '/purchase-orders/:id', async (c) => { need(c.u, ...ADMIN); run("update purchase_orders set status='cancelled' where id=? and status in ('draft','sent')", +c.p.id); return { ok: 1 }; });

// ----- transfers -----
route('GET', '/transfers', async (c) => {
  need(c.u); const b = c.u.role === 'org_admin' ? null : c.u.branch_id;
  return q(`select t.*, f.name from_name, o.name to_name, (select count(*) from transfer_lines where transfer_id=t.id) n from transfers t join branches f on f.id=t.from_branch join branches o on o.id=t.to_branch ${b ? 'where t.from_branch=' + b + ' or t.to_branch=' + b : ''} order by t.id desc limit 100`);
});
route('GET', '/transfers/:code', async (c) => {
  need(c.u); const t = one('select t.*, f.name from_name, o.name to_name from transfers t join branches f on f.id=t.from_branch join branches o on o.id=t.to_branch where t.code=?', c.p.code); if (!t) throw nf();
  t.lines = q('select l.*, i.name, i.unit from transfer_lines l join items i on i.id=l.item_id where transfer_id=?', t.id);
  t.events = q('select e.*, u.name user from transfer_events e left join users u on u.id=e.user_id where transfer_id=? order by ts', t.id); return t;
});
route('POST', '/transfers', async (c) => {
  need(c.u); const b = await json(c.req);
  return tx(() => {
    const from = +b.from_branch || c.u.branch_id || 1, to = +b.to_branch; if (!to || to === from) throw bad('اختر فرعاً مختلفاً');
    const lines = (b.lines || []).filter((x) => +x.item_id && num(x.qty) > 0); if (!lines.length) throw bad('أضف صنفاً');
    const id = rid(run('insert into transfers(code,from_branch,to_branch,status,created_at) values(?,?,?,?,?)', nextCode('T-', 'seq_transfer'), from, to, 'requested', now()));
    lines.forEach((x) => run('insert into transfer_lines(transfer_id,item_id,requested) values(?,?,?)', id, +x.item_id, num(x.qty)));
    run('insert into transfer_events(transfer_id,kind,user_id,ts) values(?,?,?,?)', id, 'requested', c.u.id, now());
    return one('select * from transfers where id=?', id);
  });
});
route('POST', '/transfers/:code/send', async (c) => {
  need(c.u); const b = await json(c.req);
  return tx(() => {
    const t = one('select * from transfers where code=?', c.p.code); if (!t || t.status !== 'requested') throw bad('لا يمكن الإرسال');
    for (const l of q('select * from transfer_lines where transfer_id=?', t.id)) {
      const qty = num(b.sent?.[l.id], l.requested); run('update transfer_lines set sent=? where id=?', qty, l.id);
      const loc = one('select id from locations where branch_id=? order by sort limit 1', t.from_branch).id;
      run("insert into movements(ts,branch_id,location_id,item_id,kind,qty,user_id,ref) values(?,?,?,?,'transfer_out',?,?,?)", now(), t.from_branch, loc, l.item_id, -qty, c.u.id, t.code);
    }
    run("update transfers set status='sent' where id=?", t.id); run('insert into transfer_events(transfer_id,kind,user_id,ts) values(?,?,?,?)', t.id, 'sent', c.u.id, now()); return { ok: 1 };
  });
});
route('POST', '/transfers/:code/receive', async (c) => {
  need(c.u); const b = await json(c.req);
  return tx(() => {
    const t = one('select * from transfers where code=?', c.p.code); if (!t || t.status !== 'sent') throw bad('لا يمكن الاستلام');
    for (const l of q('select * from transfer_lines where transfer_id=?', t.id)) {
      const qty = num(b.received?.[l.id], l.sent); run('update transfer_lines set received=? where id=?', qty, l.id);
      const loc = one('select id from locations where branch_id=? order by sort limit 1', t.to_branch).id;
      run("insert into movements(ts,branch_id,location_id,item_id,kind,qty,user_id,ref) values(?,?,?,?,'transfer_in',?,?,?)", now(), t.to_branch, loc, l.item_id, qty, c.u.id, t.code);
    }
    run("update transfers set status='received' where id=?", t.id); run('insert into transfer_events(transfer_id,kind,user_id,ts) values(?,?,?,?)', t.id, 'received', c.u.id, now()); return { ok: 1 };
  });
});

// ----- inventory counts -----
route('GET', '/counts/locations', async (c) => {
  need(c.u); const b = branchReq(c.u, c.qs.branch);
  return q(`select l.id,l.name,l.name_en,(select count(distinct m.item_id) from movements m where m.location_id=l.id and m.voided=0) n, (select id from counts where location_id=l.id and status='open' order by id desc limit 1) open_count, (select closed_at from counts where location_id=l.id and status='closed' order by id desc limit 1) last_closed from locations l where l.branch_id=? order by l.sort`, b);
});
route('POST', '/counts', async (c) => {
  need(c.u); const b = await json(c.req), loc = one('select * from locations where id=?', +b.location_id); if (!loc) throw nf();
  if (c.u.role !== 'org_admin' && loc.branch_id !== c.u.branch_id) throw forbid();
  let cnt = one("select * from counts where location_id=? and status='open'", loc.id);
  if (!cnt) cnt = one('select * from counts where id=?', rid(run('insert into counts(branch_id,location_id,created_by,created_at) values(?,?,?,?)', loc.branch_id, loc.id, c.u.id, now())));
  return countFull(cnt.id);
});
function countFull(id) {
  const cnt = one('select c.*, l.name location from counts c join locations l on l.id=c.location_id where c.id=?', id); if (!cnt) return null;
  cnt.items = q(`select i.id item_id, i.name, i.name_en, i.unit, i.image, i.emoji, i.pack_qty, coalesce((select sum(qty) from movements where voided=0 and item_id=i.id and location_id=?),0) expected, cl.counted from items i left join count_lines cl on cl.item_id=i.id and cl.count_id=? where i.active=1 and exists(select 1 from movements m where m.item_id=i.id and m.location_id=? and m.voided=0) order by i.name`, cnt.location_id, id, cnt.location_id);
  cnt.done = cnt.items.filter((x) => x.counted != null).length; return cnt;
}
route('GET', '/counts/:id', async (c) => { need(c.u); const x = countFull(+c.p.id); if (!x) throw nf(); return x; });
route('POST', '/counts/:id/line', async (c) => {
  need(c.u); const b = await json(c.req), cnt = one("select * from counts where id=? and status='open'", +c.p.id); if (!cnt) throw nf('الجرد مغلق');
  const exp = one('select coalesce(sum(qty),0) q from movements where voided=0 and item_id=? and location_id=?', +b.item_id, cnt.location_id).q, v = num(b.counted, -1); if (v < 0) throw bad('عدد غير صالح');
  run('insert into count_lines(count_id,item_id,counted,expected) values(?,?,?,?) on conflict(count_id,item_id) do update set counted=excluded.counted, expected=excluded.expected', cnt.id, +b.item_id, v, exp); return { ok: 1 };
});
route('POST', '/counts/:id/close', async (c) => {
  need(c.u); return tx(() => {
    const cnt = one("select * from counts where id=? and status='open'", +c.p.id); if (!cnt) throw nf('الجرد مغلق');
    for (const l of q('select * from count_lines where count_id=?', cnt.id)) { const d = l.counted - l.expected; if (Math.abs(d) > 1e-9) run("insert into movements(ts,branch_id,location_id,item_id,kind,qty,user_id,ref) values(?,?,?,?,'count_adj',?,?,?)", now(), cnt.branch_id, cnt.location_id, l.item_id, d, c.u.id, 'COUNT:' + cnt.id); }
    run("update counts set status='closed', closed_at=? where id=?", now(), cnt.id); return { ok: 1 };
  });
});

// ----- reports -----
route('GET', '/reports/purchases', async (c) => {
  need(c.u, ...ADMIN); const [from, to] = range(c.qs), b = branchOf(c.u, c.qs.branch), w = ["m.kind='receive'", "m.ref<>'OPENING'", 'm.voided=0', 'm.ts>=?', 'm.ts<=?'], p = [from, to];
  if (b) { w.push('m.branch_id=?'); p.push(b); } if (c.qs.supplier) { w.push('i.supplier_id=?'); p.push(+c.qs.supplier); }
  const W = w.join(' and ');
  const rows = c.qs.group === 'receipt'
    ? q(`select m.ts, m.ref, s.name supplier, i.name, i.unit, m.qty, m.value from movements m join items i on i.id=m.item_id left join suppliers s on s.id=i.supplier_id where ${W} order by m.ts desc limit 500`, ...p)
    : q(`select s.id supplier_id, s.name supplier, i.name, i.unit, sum(m.qty) qty, count(*) receipts, sum(m.value) value, sum(m.value)/sum(m.qty) avg_cost, (select m2.value/m2.qty from movements m2 where m2.item_id=i.id and m2.kind='receive' and m2.ref<>'OPENING' and m2.voided=0 order by m2.ts desc, m2.id desc limit 1) last_cost, sum(case when m.ref like 'PO:%' then 1 else 0 end) po_n, sum(case when m.ref like 'PO:%' then 0 else 1 end) delivery_n from movements m join items i on i.id=m.item_id left join suppliers s on s.id=i.supplier_id where ${W} group by i.id order by s.id, i.name limit 500`, ...p);
  const k = one(`select count(*) n, coalesce(sum(m.value),0) value, coalesce(sum(m.qty),0) qty from movements m join items i on i.id=m.item_id where ${W}`, ...p);
  return { rows, kpi: k, from, to };
});
route('GET', '/reports/withdrawals', async (c) => {
  need(c.u, ...ADMIN); const [from, to] = range(c.qs), b = branchOf(c.u, c.qs.branch), w = ["m.kind in ('withdraw','return')", 'm.ts>=?', 'm.ts<=?'], p = [from, to];
  if (b) { w.push('m.branch_id=?'); p.push(b); } if (c.qs.q) { w.push('i.name like ?'); p.push('%' + c.qs.q + '%'); }
  const rows = q(`select i.id item_id, i.name, i.unit, sum(case when m.kind='withdraw' and m.voided=0 then -m.qty else 0 end) withdrawn, sum(case when m.kind='withdraw' and m.voided=0 then 1 else 0 end) w_n, sum(case when m.kind='return' and m.voided=0 then m.qty else 0 end) returned, sum(case when m.kind='return' and m.voided=0 then 1 else 0 end) r_n, sum(case when m.voided=1 then 1 else 0 end) cancelled from movements m join items i on i.id=m.item_id where ${w.join(' and ')} group by i.id order by withdrawn desc`, ...p);
  return { rows, kpi: { withdrawals: rows.reduce((a, r) => a + r.w_n, 0), returns: rows.reduce((a, r) => a + r.r_n, 0), cancelled: rows.reduce((a, r) => a + r.cancelled, 0) }, from, to };
});
route('GET', '/reports/waste', async (c) => {
  need(c.u, ...ADMIN); const [from, to] = range(c.qs), b = branchOf(c.u, c.qs.branch), p = [from, to]; if (b) p.push(b);
  const rows = q(`select i.name, i.unit, coalesce(m.ref,'other') reason, sum(-m.qty) qty, count(*) n, sum(-m.qty*case when i.pack_qty>0 then i.price/i.pack_qty else 0 end) value from movements m join items i on i.id=m.item_id where m.kind='waste' and m.voided=0 and m.ts>=? and m.ts<=? ${b ? 'and m.branch_id=?' : ''} group by i.id, reason order by qty desc`, ...p);
  return { rows, from, to };
});
route('GET', '/reports/production', async (c) => {
  need(c.u, ...ADMIN); const [from, to] = range(c.qs), b = branchOf(c.u, c.qs.branch), p = [from, to]; if (b) p.push(b);
  const rows = q(`select rc.name, rc.yield_unit unit, count(*) runs, sum(r.target) target, sum(r.actual) actual, sum(case when r.status='pending_review' then 1 else 0 end) pending, sum(case when r.status='discarded' then 1 else 0 end) discarded from runs r join recipes rc on rc.id=r.recipe_id where r.actual is not null and r.finished_at>=? and r.finished_at<=? ${b ? 'and r.branch_id=?' : ''} group by rc.id order by runs desc`, ...p);
  return { rows, from, to };
});
route('GET', '/reports/ledger', async (c) => {
  need(c.u, ...ADMIN); const [from, to] = range(c.qs), b = branchOf(c.u, c.qs.branch), w = ['m.ts>=?', 'm.ts<=?'], p = [from, to];
  if (b) { w.push('m.branch_id=?'); p.push(b); } if (c.qs.item) { w.push('m.item_id=?'); p.push(+c.qs.item); }
  const [l, o] = page(c.qs, 100);
  return { rows: q(`select m.id, m.ts, m.kind, m.qty, m.ref, m.voided, i.name, i.unit, b.code batch, u.name user from movements m join items i on i.id=m.item_id left join batches b on b.id=m.batch_id left join users u on u.id=m.user_id where ${w.join(' and ')} order by m.ts desc, m.id desc limit ? offset ?`, ...p, l, o), total: one(`select count(*) n from movements m where ${w.join(' and ')}`, ...p).n };
});

// ----- team -----
route('GET', '/team', async (c) => { need(c.u, ...ADMIN); return q('select u.id,u.username,u.name,u.role,u.branch_id,u.active,b.name branch from users u left join branches b on b.id=u.branch_id order by u.id'); });
route('POST', '/team', async (c) => {
  need(c.u, 'org_admin'); const b = await json(c.req), un = str(b.username, 40).toLowerCase(), pw = String(b.password || '');
  if (!/^[a-z0-9._-]{3,}$/.test(un)) throw bad('اسم مستخدم غير صالح'); if (pw.length < 6) throw bad('كلمة المرور قصيرة');
  if (one('select 1 from users where username=?', un)) throw bad('اسم المستخدم مستخدم مسبقاً');
  const role = ['org_admin', 'branch_admin', 'staff'].includes(b.role) ? b.role : 'staff';
  return { id: rid(run('insert into users(username,name,role,branch_id,pass) values(?,?,?,?,?)', un, str(b.name, 80) || un, role, role === 'org_admin' ? null : +b.branch_id || 1, D.hashPass(pw))) };
});
route('POST', '/team/:id/toggle', async (c) => { need(c.u, 'org_admin'); if (+c.p.id === c.u.id) throw bad('لا يمكنك تعطيل نفسك'); run('update users set active=1-active where id=?', +c.p.id); return { ok: 1 }; });
route('POST', '/password', async (c) => {
  need(c.u); const b = await json(c.req), u = one('select * from users where id=?', c.u.id);
  if (!D.checkPass(String(b.old || ''), u.pass)) throw bad('كلمة المرور الحالية غير صحيحة'); if (String(b.new || '').length < 6) throw bad('كلمة المرور الجديدة قصيرة');
  run('update users set pass=? where id=?', D.hashPass(String(b.new)), u.id); return { ok: 1 };
});

// ----- assistant (rule-based analytics over the ledger; no external AI) -----
route('POST', '/chat', async (c) => {
  need(c.u, ...ADMIN); const b = await json(c.req), text = str(b.q, 300); if (!text) throw bad('اكتب سؤالاً');
  const s = normAr(text), br = branchOf(c.u, b.branch);
  let days = 30; const mm = s.match(/(\d+)\s*(يوم|ايام|day)/);
  if (mm) days = +mm[1]; else if (/اليوم|today/.test(s)) days = 1; else if (/اسبوع|week/.test(s)) days = 7; else if (/سنه|عام|year/.test(s)) days = 365; else if (/شهر|month/.test(s)) days = 30;
  const label = days === 1 ? 'اليوم' : days === 7 ? 'آخر 7 أيام' : days === 30 ? 'آخر 30 يوماً' : days === 365 ? 'آخر سنة' : `آخر ${days} يوماً`;
  const from = now() - days * DAY;
  const all = q('select id,name,name_en,unit,kind from items where active=1');
  const qw = new Set(s.split(/\s+/).filter((w) => w.length > 2));
  let best = null, bs = 0;
  for (const it of all) for (const nm of [it.name, it.name_en]) {
    const ws = normAr(nm).split(/\s+/).filter((w) => w.length > 2); if (!ws.length) continue;
    const hit = ws.filter((w) => qw.has(w) || [...qw].some((x) => x.length > 3 && w.length > 3 && (x.startsWith(w) || w.startsWith(x))));
    const score = hit.reduce((a, w) => a + w.length, 0) * (hit.length / ws.length);
    if (hit.length && hit.length / ws.length >= 0.5 && score > bs) { best = it; bs = score; }
  }
  const fmtQ = (v, u) => `${(+v).toLocaleString('en', { maximumFractionDigits: 3 })} ${unitAr[u] || u}`;
  const bw = br ? ' and branch_id=' + br : '';
  let a;
  if (/هدر|اتلاف|رمين|waste|تالف/.test(s)) {
    const r = best ? one(`select coalesce(sum(-qty),0) q, count(*) n from movements where item_id=? and kind='waste' and voided=0 and ts>=? ${bw}`, best.id, from) : one(`select coalesce(sum(-qty),0) q, count(*) n from movements where kind='waste' and voided=0 and ts>=? ${bw}`, from);
    a = { text: best ? `**${best.name}** — ${label}: تم إتلاف **${fmtQ(r.q, best.unit)}** في ${r.n} عملية.` : `${label}: ${r.n} عملية إتلاف مسجّلة.`, link: '#/reports/waste' };
  } else if (/شراء|اشتر|مشتريات|تكلف|purchase|bought|استلام/.test(s)) {
    const r = best ? one(`select coalesce(sum(qty),0) q, coalesce(sum(value),0) v, count(*) n from movements where item_id=? and kind='receive' and ref<>'OPENING' and voided=0 and ts>=? ${bw}`, best.id, from) : one(`select coalesce(sum(qty),0) q, coalesce(sum(value),0) v, count(*) n from movements where kind='receive' and ref<>'OPENING' and voided=0 and ts>=? ${bw}`, from);
    a = { text: best ? `**${best.name}** — ${label}: تم استلام **${fmtQ(r.q, best.unit)}** بقيمة **${r.v.toFixed(2)} AED** (${r.n} استلام).` : `${label}: ${r.n} بنداً مستلماً بقيمة **${r.v.toFixed(2)} AED**.`, link: '#/reports/purchases' };
  } else if (/مخزون|رصيد|متوفر|عندنا|stock|باقي/.test(s) && best) {
    const r = one(`select coalesce(sum(qty),0) q from movements where item_id=? and voided=0 ${bw}`, best.id);
    a = { text: `الرصيد الحالي من **${best.name}**: **${fmtQ(r.q, best.unit)}**.`, link: '#/stock' };
  } else if (best) {
    const r = one(`select coalesce(sum(-qty),0) q, count(*) n from movements where item_id=? and kind='withdraw' and voided=0 and ts>=? ${bw}`, best.id, from);
    const c2 = one(`select coalesce(sum(-qty),0) q from movements where item_id=? and kind='consume' and voided=0 and ts>=? ${bw}`, best.id, from);
    a = { text: `**${best.name}** — ${label}: ` + (r.n ? `تم سحب **${fmtQ(r.q, best.unit)}** من المخزن إلى المطبخ عبر **${r.n}** ${r.n === 1 ? 'سحب' : r.n === 2 ? 'سحبين' : 'سحوبات'}` : 'لا توجد سحوبات') + (c2.q ? `، واستُهلك **${fmtQ(c2.q, best.unit)}** في الإنتاج.` : '.'), link: '#/reports/withdrawals' };
  } else if (/مراجع|اعتماد|review/.test(s)) {
    const n = one(`select count(*) n from runs where status='pending_review' ${bw}`).n; a = { text: `يوجد **${n}** عنصر بانتظار المراجعة.`, link: '#/review' };
  } else a = { text: 'يمكنني الإجابة من بيانات النظام: جرّب مثلاً «كم brisket burger تم استخدامه خلال آخر شهر» أو «ما مشتريات الزعتر هذا الأسبوع» أو «كم الهدر في حمص بالطحينة» أو «رصيد لبنة».', link: null };
  run('insert into chat_log(user_id,ts,q,a) values(?,?,?,?)', c.u.id, now(), text, a.text);
  return a;
});

// ---------- static + dispatcher ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const zcache = new Map();
function sendRaw(req, res, code, body, type, headers = {}) {
  const h = { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY', ...headers };
  if (body.length > 800 && /text|json|javascript|svg/.test(type) && /gzip/.test(req.headers['accept-encoding'] || '')) { body = zlib.gzipSync(body); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
  h['Content-Length'] = body.length; res.writeHead(code, h); res.end(body);
}
function serveStatic(req, res, rel, dir, cache) {
  let f = path.normalize(path.join(dir, rel)); if (!f.startsWith(dir)) return false;
  try { const st = fs.statSync(f); if (st.isDirectory()) f = path.join(f, 'index.html'); } catch (_) { return false; }
  let st; try { st = fs.statSync(f); } catch (_) { return false; }
  const etag = '"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
  if (req.headers['if-none-match'] === etag) { res.writeHead(304); res.end(); return true; }
  const ext = path.extname(f).toLowerCase(), type = (MIME[ext] || 'application/octet-stream') + (/text|javascript|json|svg/.test(MIME[ext] || '') ? '; charset=utf-8' : '');
  sendRaw(req, res, 200, fs.readFileSync(f), type, { ETag: etag, 'Cache-Control': cache });
  return true;
}
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'";

async function handle(req, res) {
  const url = new URL(req.url, 'http://x'), p = url.pathname.replace(/\/+$/, '') || '/';
  if (p !== '/gram' && !p.startsWith('/gram/')) return false;
  const sub = p.slice(5) || '/';
  try {
    if (sub.startsWith('/api/')) {
      const rp = sub.slice(4), c = { req, qs: Object.fromEntries(url.searchParams), ip: req.socket.remoteAddress || '', cookie: null, u: null };
      const uid = readToken(cookies(req).gram_s); if (uid) c.u = one('select * from users where id=? and active=1', uid) || null;
      if (req.method !== 'GET' && req.method !== 'HEAD' && !/application\/json|image\//.test(req.headers['content-type'] || '') && !/\/(logout)$/.test(rp)) throw bad('نوع المحتوى غير مدعوم');
      for (const [m, re, fn] of R) {
        if (m !== req.method) continue; const mt = re.exec(rp); if (!mt) continue;
        c.p = mt.groups || {}; const out = await fn(c);
        const body = Buffer.from(JSON.stringify(out)), h = { 'Cache-Control': 'no-store' }; if (c.cookie) h['Set-Cookie'] = c.cookie;
        sendRaw(req, res, 200, body, 'application/json; charset=utf-8', h); return true;
      }
      throw nf('المسار غير موجود');
    }
    if (sub.startsWith('/uploads/')) { if (serveStatic(req, res, sub.slice(9), UPLOADS, 'public, max-age=2592000, immutable')) return true; return send404(req, res); }
    if (sub === '/' || sub === '') { const f = path.join(PUB, 'index.html'); sendRaw(req, res, 200, fs.readFileSync(f), 'text/html; charset=utf-8', { 'Cache-Control': 'no-cache', 'Content-Security-Policy': CSP }); return true; }
    if (serveStatic(req, res, sub.slice(1), PUB, 'no-cache')) return true;
    return send404(req, res);
  } catch (e) {
    const code = e instanceof HttpError ? e.code : 500; if (code === 500) console.error('[gram]', e);
    try { sendRaw(req, res, code, Buffer.from(JSON.stringify({ error: code === 500 ? 'خطأ في الخادم' : e.message })), 'application/json; charset=utf-8', { 'Cache-Control': 'no-store' }); } catch (_) {}
    return true;
  }
}
function send404(req, res) { sendRaw(req, res, 404, Buffer.from('Not found'), 'text/plain; charset=utf-8'); return true; }

module.exports = { handle };
