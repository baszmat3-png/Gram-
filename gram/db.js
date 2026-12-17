'use strict';
// GRAM database layer: SQLite (node:sqlite, built into Node >= 22.5), WAL mode, seeded demo data.
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..');
const GDIR = path.join(DATA_DIR, 'gram-data');
const UPLOADS = path.join(GDIR, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });
const db = new DatabaseSync(path.join(GDIR, 'gram.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');

db.exec(`
create table if not exists meta(k text primary key, v text);
create table if not exists branches(id integer primary key, name text not null, name_en text);
create table if not exists locations(id integer primary key, branch_id integer not null, name text not null, name_en text, sort integer default 0);
create table if not exists users(id integer primary key, username text unique not null, name text not null, role text not null, branch_id integer, pass text not null, active integer default 1);
create table if not exists suppliers(id integer primary key, code text, name text not null, phone text, active integer default 1);
create table if not exists items(id integer primary key, kind text not null default 'raw', name text not null, name_en text, unit text not null default 'g', pack text, pack_qty real default 1, price real default 0, supplier_id integer, category text, image text, min_qty real default 0, shelf_days integer default 2, emoji text, active integer default 1);
create index if not exists ix_items_sup on items(supplier_id);
create table if not exists recipes(id integer primary key, item_id integer not null, name text not null, name_en text, yield_qty real not null, yield_unit text not null, container text, container_qty real, station text, image text, active integer default 1);
create table if not exists recipe_ing(id integer primary key, recipe_id integer not null, item_id integer not null, amount real not null, sort integer default 0);
create index if not exists ix_ri_r on recipe_ing(recipe_id);
create table if not exists recipe_steps(id integer primary key, recipe_id integer not null, idx integer not null, text text, text_en text, image text);
create index if not exists ix_rs_r on recipe_steps(recipe_id);
create table if not exists batches(id integer primary key, code text unique, item_id integer not null, branch_id integer not null, location_id integer, qty0 real not null, qty real not null, status text default 'open', produced_at integer, expires_at integer, opened_at integer, run_id integer);
create index if not exists ix_b_branch on batches(branch_id, status);
create table if not exists movements(id integer primary key, ts integer not null, branch_id integer, location_id integer, item_id integer not null, batch_id integer, kind text not null, qty real not null, value real default 0, user_id integer, ref text, note text, voided integer default 0);
create index if not exists ix_m_item on movements(item_id, ts);
create index if not exists ix_m_kind on movements(kind, ts);
create index if not exists ix_m_branch on movements(branch_id, ts);
create table if not exists purchase_orders(id integer primary key, code text unique, supplier_id integer not null, branch_id integer, status text default 'draft', notes text, total real default 0, created_by integer, created_at integer, sent_at integer, received_at integer);
create table if not exists po_lines(id integer primary key, po_id integer not null, item_id integer not null, packs real not null, price real not null);
create index if not exists ix_pol on po_lines(po_id);
create table if not exists transfers(id integer primary key, code text unique, from_branch integer, to_branch integer, status text default 'requested', created_at integer);
create table if not exists transfer_lines(id integer primary key, transfer_id integer not null, item_id integer not null, requested real, sent real, received real);
create table if not exists transfer_events(id integer primary key, transfer_id integer not null, kind text, user_id integer, ts integer);
create table if not exists runs(id integer primary key, code text, recipe_id integer not null, branch_id integer not null, plan_date text, target real, actual real, scale real default 1, status text default 'planned', reason text, note text, ing_json text, user_id integer, started_at integer, finished_at integer, batch_id integer, reviewed_by integer, reviewed_at integer);
create index if not exists ix_runs on runs(branch_id, status, plan_date);
create table if not exists counts(id integer primary key, branch_id integer, location_id integer, status text default 'open', created_by integer, created_at integer, closed_at integer);
create table if not exists count_lines(id integer primary key, count_id integer not null, item_id integer not null, counted real, expected real, unique(count_id,item_id));
create table if not exists scans(id integer primary key, ts integer, user_id integer, branch_id integer, code text, action text, item_id integer, qty real);
create table if not exists chat_log(id integer primary key, user_id integer, ts integer, q text, a text);
`);

const now = () => Date.now();
const DAY = 86400000;
const get = (k) => db.prepare('select v from meta where k=?').get(k)?.v;
const set = (k, v) => db.prepare('insert into meta(k,v) values(?,?) on conflict(k) do update set v=excluded.v').run(k, String(v));
const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch (_) {} throw e; } };
const nextCode = (prefix, key) => { const n = +(get(key) || 0) + 1; set(key, n); return prefix + String(n).padStart(6, '0'); };

function hashPass(p) { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + crypto.scryptSync(p, salt, 32).toString('hex'); }
function checkPass(p, h) { const [salt, k] = String(h).split(':'); if (!salt || !k) return false; const x = crypto.scryptSync(p, salt, 32); const y = Buffer.from(k, 'hex'); return x.length === y.length && crypto.timingSafeEqual(x, y); }

// "Carton of 6 x 2.2 kg tins" -> {qty:13200, unit:'g'}
function parsePack(s) {
  s = String(s || '');
  let m = s.match(/(?:(\d+(?:\.\d+)?)\s*x\s*)?(\d+(?:\.\d+)?)\s*(kg|g|ml|l)\b/i);
  if (m) {
    const n = m[1] ? +m[1] : 1, v = +m[2], u = m[3].toLowerCase();
    if (u === 'kg') return { qty: n * v * 1000, unit: 'g' };
    if (u === 'g') return { qty: n * v, unit: 'g' };
    if (u === 'l') return { qty: n * v * 1000, unit: 'ml' };
    return { qty: n * v, unit: 'ml' };
  }
  m = s.match(/(\d+)\s*pcs/i);
  if (m) return { qty: +m[1], unit: 'pcs' };
  return { qty: 1, unit: 'pcs' };
}

function seed() {
  if (get('seeded')) return;
  const cat = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed-catalog.json'), 'utf8'));
  const T = now();
  tx(() => {
    const ib = db.prepare('insert into branches(name,name_en) values(?,?)');
    ib.run('Tannour & Thyme Jumeirah', 'Tannour & Thyme Jumeirah'); ib.run('Tannour & Thyme Marina Walk', 'Tannour & Thyme Marina Walk');
    const il = db.prepare('insert into locations(branch_id,name,name_en,sort) values(?,?,?,?)');
    for (const b of [1, 2]) { il.run(b, 'الثلاجة', 'Fridge', 1); il.run(b, 'المخزن الجاف', 'Dry store', 2); il.run(b, 'خط التقديم', 'Service line', 3); }
    const pw = process.env.GRAM_SEED_PASSWORD || 'gram1234';
    const iu = db.prepare('insert into users(username,name,role,branch_id,pass) values(?,?,?,?,?)');
    iu.run('hana', 'Hana Al Mansoori', 'org_admin', null, hashPass(pw));
    iu.run('manager', 'Omar Khalid', 'branch_admin', 1, hashPass(pw));
    iu.run('chef', 'Layla Hassan', 'staff', 1, hashPass(pw));
    // suppliers + catalog
    const isup = db.prepare('insert into suppliers(code,name) values(?,?)');
    const supId = {};
    for (const s of cat.SUP) supId[s[0]] = +isup.run(s[0], s[1]).lastInsertRowid;
    const ii = db.prepare('insert into items(kind,name,unit,pack,pack_qty,price,supplier_id,category,emoji) values(?,?,?,?,?,?,?,?,?)');
    const itemId = {};
    for (const code of Object.keys(cat.ITEMS)) for (const it of cat.ITEMS[code]) {
      const p = parsePack(it[2]);
      itemId[it[0] + '|' + code] = +ii.run('raw', it[0], p.unit, it[2], p.qty, it[1], supId[code], code, it[3]).lastInsertRowid;
    }
    const raw = (name) => { const k = Object.keys(itemId).find((x) => x.startsWith(name + '|')); if (!k) throw new Error('seed: missing raw ' + name); return itemId[k]; };
    // prepared products + recipes
    const ir = db.prepare('insert into recipes(item_id,name,name_en,yield_qty,yield_unit,container,container_qty,station) values(?,?,?,?,?,?,?,?)');
    const iri = db.prepare('insert into recipe_ing(recipe_id,item_id,amount,sort) values(?,?,?,?)');
    const irs = db.prepare('insert into recipe_steps(recipe_id,idx,text,text_en) values(?,?,?,?)');
    const prep = (name, en, unit, yq, cont, cq, station, ings, steps, shelf, emoji) => {
      const pid = +ii.run('prep', name, unit, cont, cq, 0, null, 'PREP', emoji || '🍲').lastInsertRowid;
      db.prepare('update items set name_en=?, shelf_days=? where id=?').run(en, shelf || 2, pid);
      const rid = +ir.run(pid, name, en, yq, unit, cont, cq, station).lastInsertRowid;
      ings.forEach((g, i) => iri.run(rid, raw(g[0]), g[1], i));
      steps.forEach((s, i) => irs.run(rid, i + 1, s[0], s[1]));
      return { pid, rid };
    };
    const generic = (n) => [['زِن المكوّنات بالميزان.', 'Weigh all ingredients on the scale.'], ['اخلط أو اطبخ حسب الوصفة.', 'Mix or cook according to the recipe.'], ['وزّع في العبوات وضع الملصق مع تاريخ الانتهاء.', 'Portion into containers and label with the use-by date.']];
    const brisketSteps = [
      ['اغسل يديك وارتدِ القفازات والمريول.', 'Wash your hands and put on gloves and an apron.'],
      ['نظّف المنضدة والميزان وعقّمهما.', 'Clean and sanitise the bench and the scale.'],
      ['اسحب البريسكت من الثلاجة وتأكد من الملصق وتاريخ الانتهاء.', 'Take the brisket from the fridge and check the label and use-by date.'],
      ['قصّ الدهون الزائدة وقطّع اللحم إلى مكعبات 3 سم.', 'Trim excess fat and cut the meat into 3 cm cubes.'],
      ['زِن البريسكت المقطّع بالضبط حسب الكمية المطلوبة.', 'Weigh the trimmed brisket to the exact amount required.'],
      ['أضف الملح والفلفل الأسود فوق اللحم.', 'Add the salt and black pepper over the meat.'],
      ['افرم اللحم مرة واحدة بشفرة 8 ملم مع إبقائه بارداً.', 'Grind the meat once through the 8 mm plate, keeping it cold.'],
      ['اخلط بلطف لمدة 30 ثانية فقط ولا تعجن اللحم.', 'Mix gently for 30 seconds only; do not overwork the meat.'],
      ['شكّل البيتيز بوزن 190 غ لكل قطعة.', 'Portion and shape patties at 190 g each.'],
      ['ضع ورق الزبدة بين الطبقات داخل صينية GN.', 'Layer patties with baking paper in a GN tray.'],
      ['غطِّ الصينية وضع ملصقاً بالاسم والتاريخ وتاريخ الانتهاء (يومان). خزّنها عند 0 إلى 2 °م على أخفض رف.', 'Cover the tray and label it with the name, the date and the use-by date (2 days). Store at 0 to 2 °C on the lowest shelf.'],
      ['اغسل وشطف وعقّم أجزاء الفرّامة والأوعية والمنضدة. جفّفها وضعها في مكانها. امسح الميزان.', 'Wash, rinse and sanitise the grinder parts, the bowls and the bench. Dry them and put them away. Wipe down the scale.'],
    ];
    const P = {};
    P.brisket = prep('Brisket burger patties', 'Brisket burger patties', 'pcs', 32, 'GN', 32, 'التحضير والجزارة', [['لحم بقري مفروم', 6500], ['ملح بحري ناعم', 60], ['فلفل أسود مطحون', 21]], brisketSteps, 2, '🍔');
    P.cheese = prep('خلطة جبنة', 'Cheese mix', 'g', 5000, 'GN', 5000, 'التحضير', [['جبنة موزاريلا', 3000], ['جبنة فيتا', 1500], ['بقدونس', 500]], generic(), 3, '🧀');
    P.shawarma = prep('Chicken shawarma plate', 'Chicken shawarma plate', 'pcs', 20, 'GN', 20, 'الطبخ', [['صدر دجاج', 4000], ['لبن زبادي', 1000], ['بهارات سبع', 80]], generic(), 2, '🌯');
    P.brine = prep('محلول تتبيل (برين)', 'Brine', 'ml', 5000, 'GN', 5000, 'التحضير', [['ملح بحري ناعم', 250], ['سكر أبيض', 120], ['خل أبيض', 200]], generic(), 5, '🫗');
    const more = [
      ['أرز بالشعيرية', 'Vermicelli rice', 'pcs', 8, [['أرز بسمتي', 3000], ['شعيرية', 400], ['زبدة', 200]], 3, '🍚'],
      ['بسبوسة', 'Basbousa', 'pcs', 7, [['سكر أبيض', 800], ['زبدة', 300], ['حليب كامل الدسم', 1000]], 3, '🍰'],
      ['تتبيلة الفتوش', 'Fattoush dressing', 'ml', 3000, [['زيت زيتون بكر ممتاز', 600], ['دبس رمان', 300], ['ليمون', 500]], 4, '🥗'],
      ['توم (صلصة الثوم)', 'Toum (garlic sauce)', 'ml', 2000, [['ثوم', 800], ['زيت دوار الشمس', 1200], ['ليمون', 200]], 4, '🧄'],
      ['حمص بالطحينة', 'Hummus with tahini', 'g', 6000, [['حمص حب', 2500], ['طحينة', 800], ['ليمون', 300]], 3, '🥣'],
      ['حمص باللحمة', 'Hummus with meat', 'g', 10000, [['حمص حب', 2500], ['لحم ضأن مفروم', 1500], ['صنوبر', 100]], 2, '🥘'],
      ['حمص مسلوق', 'Boiled chickpeas', 'g', 8000, [['حمص حب', 3000]], 3, '🫘'],
      ['خلطة زعتر بالزيت', 'Za’atar & oil mix', 'g', 3000, [['زعتر مشكل', 1500], ['زيت زيتون بكر ممتاز', 1000]], 7, '🌿'],
      ['خلطة كفتة ضأن', 'Lamb kofta mix', 'g', 9000, [['لحم ضأن مفروم', 6000], ['بقدونس', 400], ['بصل أصفر', 600], ['بهارات سبع', 60]], 2, '🍢'],
      ['تبولة', 'Tabbouleh', 'g', 4000, [['بقدونس', 1500], ['طماطم', 1000], ['برغل خشن', 300]], 1, '🥬'],
      ['متبل باذنجان', 'Moutabal', 'g', 4000, [['باذنجان', 3000], ['طحينة', 500], ['ليمون', 150]], 3, '🍆'],
      ['لبنة بالثوم', 'Garlic labneh', 'g', 5000, [['لبنة', 4500], ['ثوم', 120]], 4, '🥛'],
      ['شوربة عدس', 'Lentil soup', 'ml', 10000, [['عدس أحمر', 2000], ['بصل أصفر', 800], ['كمون مطحون', 30]], 3, '🍜'],
      ['صلصة طحينة', 'Tahini sauce', 'ml', 4000, [['طحينة', 1500], ['ليمون', 400]], 5, '🥣'],
      ['عجينة الفطائر', 'Pastry dough', 'g', 8000, [['دقيق أبيض', 5000], ['خميرة فورية', 60], ['زيت زيتون بكر ممتاز', 300]], 1, '🥖'],
      ['مخلل الخيار', 'Pickled cucumber', 'g', 5000, [['خيار', 4000], ['خل أبيض', 500], ['ملح بحري ناعم', 100]], 14, '🥒'],
      ['صلصة الطماطم', 'Tomato sauce', 'ml', 6000, [['معجون طماطم', 3000], ['ثوم', 100], ['زيت دوار الشمس', 300]], 5, '🍅'],
      ['ماء الورد بالسكر (قطر)', 'Sugar syrup', 'ml', 4000, [['سكر أبيض', 2500], ['ماء زهر', 100]], 10, '🍯'],
    ];
    for (const m of more) prep(m[0], m[1], m[2], m[3], 'عبوة', m[3], 'التحضير', m[4], generic(), m[5], m[6]);
    // fix: drop empty ingredient rows (defensive)
    db.exec('delete from recipe_ing where item_id not in (select id from items)');

    const loc = (b, n) => db.prepare('select id from locations where branch_id=? and name=?').get(b, n).id;
    const iM = db.prepare('insert into movements(ts,branch_id,location_id,item_id,batch_id,kind,qty,value,user_id,ref,note) values(?,?,?,?,?,?,?,?,?,?,?)');
    const iB = db.prepare('insert into batches(code,item_id,branch_id,location_id,qty0,qty,status,produced_at,expires_at,opened_at) values(?,?,?,?,?,?,?,?,?,?)');
    // purchases (as in the report screenshots), received 3 days ago into the dry store
    const recTs = T - 3 * DAY;
    for (const r of cat.PUR) {
      const row = db.prepare('select id,pack_qty,price from items where name=? and supplier_id=?').get(r[1], supId[r[0]]);
      if (!row) continue;
      iM.run(recTs, 1, loc(1, 'المخزن الجاف'), row.id, null, 'receive', r[2], r[4], 1, 'DELIVERY', null);
    }
    // opening stock of other raw items so stock pages are populated
    const rawAll = db.prepare("select id,pack_qty,price from items where kind='raw'").all();
    for (const it of rawAll) {
      if (db.prepare("select 1 from movements where item_id=? and kind='receive'").get(it.id)) continue;
      iM.run(T - 10 * DAY, 1, loc(1, 'المخزن الجاف'), it.id, null, 'receive', it.pack_qty * 2, it.price * 2, 1, 'OPENING', null);
    }
    // batches
    const bk = P.brisket.pid;
    const b1 = +iB.run('B-000611', bk, 1, loc(1, 'الثلاجة'), 32, 20, 'open', T - 4 * DAY, T - 2 * DAY, T - 4 * DAY + 3600000).lastInsertRowid;
    const b2 = +iB.run('B-000629', bk, 1, loc(1, 'الثلاجة'), 32, 32, 'open', T - 3600000 * 5, T + 2 * DAY, null).lastInsertRowid;
    const ar = db.prepare("select id from items where name='أرز بالشعيرية'").get().id;
    iB.run('B-000100', ar, 1, loc(1, 'الثلاجة'), 8, 0, 'expired', T - 10 * DAY, T - 7 * DAY, null);
    set('seq_batch', 629);
    iM.run(T - 4 * DAY, 1, loc(1, 'الثلاجة'), bk, b1, 'produce', 32, 0, 3, 'RUN', null);
    iM.run(T - 3600000 * 5, 1, loc(1, 'الثلاجة'), bk, b2, 'produce', 32, 0, 3, 'RUN', null);
    iM.run(T - 3 * DAY, 1, loc(1, 'الثلاجة'), bk, b1, 'withdraw', -12, 0, 3, null, null);
    iM.run(T - 2 * DAY, 1, loc(1, 'الثلاجة'), bk, b1, 'withdraw', -28, 0, 3, null, null);
    const hh = db.prepare("select id from items where name='حمص بالطحينة'").get().id;
    const hb = +iB.run('B-000501', hh, 1, loc(1, 'الثلاجة'), 6000, 3900, 'open', T - 2 * DAY, T + DAY, null).lastInsertRowid;
    iM.run(T - 2 * DAY, 1, loc(1, 'الثلاجة'), hh, hb, 'produce', 6000, 0, 3, 'RUN', null);
    iM.run(T - DAY, 1, loc(1, 'الثلاجة'), hh, hb, 'withdraw', -2100, 0, 3, null, null);
    // transfers T-000001..3  Marina Walk -> Jumeirah, brisket 50 pcs, received
    const it = db.prepare('insert into transfers(code,from_branch,to_branch,status,created_at) values(?,?,?,?,?)');
    const itl = db.prepare('insert into transfer_lines(transfer_id,item_id,requested,sent,received) values(?,?,?,?,?)');
    const ite = db.prepare('insert into transfer_events(transfer_id,kind,user_id,ts) values(?,?,?,?)');
    for (let i = 1; i <= 3; i++) {
      const tid = +it.run('T-00000' + i, 2, 1, 'received', T - DAY).lastInsertRowid;
      itl.run(tid, bk, null, 50, 50);
      if (i === 2) { itl.run(tid, hh, null, 3, 3); itl.run(tid, ar, null, 2, 2); }
      ['requested', 'sent', 'received'].forEach((k, j) => ite.run(tid, k, 1, T - DAY + j * 60000));
    }
    set('seq_transfer', 3);
    // runs: today completed (pending review) + older open + materials shortfall
    const day = new Date(T).toISOString().slice(0, 10);
    const ru = db.prepare('insert into runs(code,recipe_id,branch_id,plan_date,target,actual,scale,status,reason,note,ing_json,user_id,started_at,finished_at,batch_id) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    ru.run('R-000001', P.brisket.rid, 1, day, 34.954, 32, 1.0923, 'pending_review', 'production_short', null, null, 3, T - 3600000 * 6, T - 3600000 * 5, b2);
    ru.run('R-000002', P.cheese.rid, 1, day, 5900, 5000, 1.18, 'pending_review', 'materials_short', null, null, 3, T - 3600000 * 4, T - 3600000 * 3, null);
    const toum = db.prepare("select r.id from recipes r where r.name='توم (صلصة الثوم)'").get().id;
    const lent = db.prepare("select r.id from recipes r where r.name='شوربة عدس'").get().id;
    ru.run('R-000003', toum, 1, new Date(T - 37 * DAY).toISOString().slice(0, 10), 2000, null, 1, 'open', null, null, null, 3, T - 37 * DAY, null, null);
    ru.run('R-000004', lent, 1, new Date(T - 36 * DAY).toISOString().slice(0, 10), 10000, null, 1, 'open', null, null, null, 3, T - 36 * DAY, null, null);
    set('seq_run', 4);
    // 11 previous completed tasks
    for (let i = 0; i < 11; i++) ru.run('R-0001' + String(i).padStart(2, '0'), P.shawarma.rid, 1, new Date(T - (i + 2) * DAY).toISOString().slice(0, 10), 20, 20, 1, 'approved', null, null, null, 3, T - (i + 2) * DAY, T - (i + 2) * DAY + 3600000, null);
    // previous waste sample
    iM.run(T - 10 * DAY, 1, loc(1, 'الثلاجة'), ar, null, 'produce', 8, 0, 3, 'R-000000', null);
    iM.run(T - 5 * DAY, 1, loc(1, 'الثلاجة'), ar, null, 'waste', -8, 0, 3, 'expired', null);
    set('seeded', 1);
  });
}
seed();
// If GRAM_SEED_PASSWORD is set/changed after first seed, re-apply it to the three seed accounts.
(() => {
  const pw = process.env.GRAM_SEED_PASSWORD; if (!pw) return;
  const mark = crypto.createHash('sha256').update('gram-pw:' + pw).digest('hex');
  if (get('seed_pw_mark') === mark) return;
  for (const u of ['hana', 'manager', 'chef']) db.prepare('update users set pass=? where username=?').run(hashPass(pw), u);
  set('seed_pw_mark', mark);
})();

module.exports = { db, get, set, tx, nextCode, hashPass, checkPass, parsePack, now, DAY, UPLOADS, GDIR };
