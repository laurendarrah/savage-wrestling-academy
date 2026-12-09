// Issue #451 (Justin, Dec 2): "can we add a way to accept cash payments for the month." Decided: the owner records it
// on Payments (not coaches); it covers a month from the day received, like a card membership; paid again before it ends,
// the new month starts where the paid one ends; 3 days before the last month ends the family gets an email and
// Memberships shows it as due. Runs the payments API, lib/offline-payments.ts, the roster, Memberships, the daily
// reminders and a freeze against a database built from every migration. Everyone below is a made-up example.test family.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import vm from 'node:vm';
import ts from 'typescript';
import path from 'node:path';

const sqlite = new DatabaseSync(':memory:');
for (const f of readdirSync('drizzle').filter(f => f.endsWith('.sql') && !f.includes('_starter_')).sort()) sqlite.exec(readFileSync('drizzle/' + f, 'utf8'));
const DB = {
  prepare(sql) { let a = []; return {bind(...v) { a = v; return this; }, async first() { return sqlite.prepare(sql).get(...a) ?? null; }, async all() { return {results: sqlite.prepare(sql).all(...a)}; }, async run() { return {meta: sqlite.prepare(sql).run(...a)}; },
    _execute() { const s = sqlite.prepare(sql); return s.columns().length ? {results: s.all(...a)} : {results: [], meta: s.run(...a)}; }}; },
  async batch(list) { sqlite.exec('BEGIN'); try { const r = list.map(s => s._execute()); sqlite.exec('COMMIT'); return r; } catch (e) { sqlite.exec('ROLLBACK'); throw e; } }
};
const env = {DB, STRIPE_CONFIG_ENCRYPTION_KEY: 'ef'.repeat(32)};
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const module = {exports: {}}; cache.set(file, module.exports);
  vm.runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true}}).outputText,
    {module, exports: module.exports, crypto, TextEncoder, TextDecoder, Uint8Array, Intl, Date, URL, Response, Request, Headers, JSON, Math, Number, String, Array, Set, Map, Object, Promise, console,
      require(name) {
        if (name === 'cloudflare:workers') return {env};
        if (name === 'stripe') return function () { throw Error('no Stripe call for a month paid at the academy'); };
        if (name.endsWith('/account-auth')) return {appOrigin: () => 'https://swa.test', OWNER_EMAIL: 'owner@example.test',
          verifiedAccount: async () => ({user: {id: 'p1', email: 'pat@example.test', email_confirmed_at: 'y'}, headers: new Headers()}),
          ownerIdentity: async () => ({owner: {userId: 'owner-id'}, user: {id: 'owner-id'}, headers: new Headers()}), sameOrigin: () => true, accountReply: (b, s = 200, h) => Response.json(b, {status: s, headers: h})};
        if (name.endsWith('/rate-limit')) return {rateLimited: async () => false};
        if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name + '.ts'));
        throw Error('unexpected import ' + name);
      }});
  return module.exports;
}
const plain = v => JSON.parse(JSON.stringify(v));
const paymentsApi = load(path.resolve('app/api/payments/route.ts'));
const roster = load(path.resolve('lib/roster.ts'));
const {ownerMemberships} = load(path.resolve('lib/memberships.ts'));
const notify = load(path.resolve('lib/notify.ts'));
const {paidThroughAfter} = load(path.resolve('lib/membership-term.ts'));
const {OFFLINE_KINDS} = load(path.resolve('lib/offline-payments.ts'));

const ny = k => new Date(Date.now() + k * 864e5).toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
const today = ny(0), at = new Date().toISOString();
const all = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => ({day, start: '18:00', end: '19:30'}));
sqlite.prepare('INSERT INTO academy_state VALUES (?,?,?,?,?)').run('academy', JSON.stringify({programNamingVersion: 2,
  programs: [{id: 'Intermediate', name: 'SWA Intermediate', priceCents: 20000, walkInPriceCents: 4000}],
  seasons: [{program: 'Intermediate', start: ny(-60), end: ny(200), weekly: all, excludedDates: []}]}), 1, 'o', today);
const NAMES = {w1: 'Sam', w2: 'Jo', w3: 'Lee', w4: 'Kai', w5: 'Ash', w6: 'Bo'};
sqlite.prepare('INSERT INTO family_accounts VALUES (?,?,?,?,?)').run('p1', 'pat@example.test', JSON.stringify({parentName: 'Pat Example', phone: '555-0101',
  wrestlers: Object.entries(NAMES).map(([id, name]) => ({id, name, grade: '8', usawNumber: 'TEST-1234', usawExpires: '2099-12-31'}))}), 1, today);
const order = (id, wrestler, start, end, source = 'stripe') => sqlite.prepare(`INSERT INTO orders(id,user_id,email,wrestler_id,wrestler_name,kind,program,item_id,item_label,dates,base_cents,discount_cents,amount_cents,currency,pricing,terms_accepted,status,dedupe_key,livemode,created_at,updated_at,paid_at,term_start,term_end,source)
  VALUES (?,'p1','pat@example.test',?,?,'monthly','Intermediate','Intermediate','SWA Intermediate: monthly membership','[]',20000,0,20000,'usd','{}',1,'paid',?,0,?,?,?,?,?,?)`).run(id, wrestler, NAMES[wrestler], id, at, at, at, start, end, source);
const subscription = (orderId, subId, paidThrough, cancelAt = null) => sqlite.prepare("INSERT INTO subscriptions(order_id,stripe_subscription_id,status,payments_made,payments_total,term_start,term_end,paid_through,cancel_at,updated_at) VALUES (?,?,'active',1,NULL,?,NULL,?,?,?)")
  .run(orderId, subId, ny(-10), paidThrough, cancelAt, at);
// Lee pays by card online every month. Kai's card membership is canceled and runs to the end of the paid month.
order('m-lee', 'w3', ny(-10), ny(20)); subscription('m-lee', 'sub_lee', ny(20));
order('m-kai', 'w4', ny(-10), ny(20)); subscription('m-kai', 'sub_kai', ny(20), ny(20));
const row = id => sqlite.prepare('SELECT * FROM orders WHERE id=?').get(id);
const post = body => paymentsApi.POST(new Request('https://a.test/api/payments', {method: 'POST', headers: {'content-type': 'application/json', origin: 'https://a.test'}, body: JSON.stringify(body)}))
  .then(async r => ({status: r.status, body: await r.json()}));
const month = (wrestlerId, extra = {}) => ({userId: 'p1', wrestlerId, kind: 'monthly', program: 'Intermediate', ...extra});
const preview = (w, extra) => post({action: 'preview', ...month(w, extra)});
const record = (w, extra) => post({action: 'record', method: 'cash', ...month(w, extra)});
const onRoster = async (date, wrestlerId) => (await roster.rosterFor(date, {role: 'owner'})).some(s => s.type === 'practice' && s.entries.some(e => e.wrestlerId === wrestlerId));

assert.ok(OFFLINE_KINDS.includes('monthly'), 'a month of membership can be recorded');

// ---------- Sam: a month from the day received ----------
let r = await preview('w1');
assert.equal(r.status, 200);
assert.equal(r.body.item, 'SWA Intermediate: monthly membership'); assert.equal(r.body.listCents, 20000);
assert.deepEqual(r.body.covers, {from: today, to: paidThroughAfter(today, 1), after: false});
assert.equal((await record('w1', {amountCents: 20001})).status, 400, 'not more than the listed price');
assert.equal((await record('w1', {paidOn: ny(1)})).status, 400, 'not a day still to come');
r = await record('w1');
assert.equal(r.status, 200);
const first = row(r.body.orderId);
// Lee and Kai (the family's other wrestlers) pay full price, but a cash month is flexible training: the sibling discount
// is for annual memberships only (issue #488), so Ash's month is the full price.
assert.deepEqual([first.kind, first.source, first.status, first.term_start, first.term_end, first.amount_cents], ['monthly', 'offline', 'paid', today, paidThroughAfter(today, 1), 20000]);
assert.equal(JSON.parse(first.pricing).method, 'cash');
const receipt = sqlite.prepare("SELECT * FROM notifications WHERE kind='payment_recorded' AND dedupe_key=?").get('payment:' + first.id);
assert.match(receipt.body, /It covers .+ through .+\. It now shows in your family account\./, 'the family’s receipt says what the month covers');
assert.ok(await onRoster(today, 'w1')); assert.ok(await onRoster(first.term_end, 'w1'), 'on the roster through the next payment day, as with a card');
assert.equal(await onRoster(ny(40), 'w1'), false, 'not after it');

// Paid again before it ends: the next month starts where this one ends.
r = await preview('w1');
assert.deepEqual(r.body.covers, {from: first.term_end, to: paidThroughAfter(first.term_end, 1), after: true});
r = await record('w1', {method: 'venmo'});
const second = row(r.body.orderId);
assert.deepEqual([second.term_start, second.term_end], [first.term_end, paidThroughAfter(first.term_end, 1)]);
assert.ok(await onRoster(ny(40), 'w1'), 'the second month continues with no gap');
// A mistake is voided as any payment at the academy; the next month recorded starts where the paid one ends again.
assert.equal((await post({action: 'void', orderId: second.id, reason: 'entered twice', confirm: 'VOID'})).status, 200);
assert.equal((await preview('w1')).body.covers.from, first.term_end);
r = await record('w1');
const third = row(r.body.orderId);
assert.equal(third.term_start, first.term_end, 'voided months don’t count');

// Jo paid three days ago and it was recorded today: the month runs from the day received.
r = await record('w2', {paidOn: ny(-3)});
assert.deepEqual([row(r.body.orderId).term_start, row(r.body.orderId).term_end], [ny(-3), paidThroughAfter(ny(-3), 1)]);

// ---------- Card memberships ----------
r = await preview('w3');
assert.equal(r.status, 409); assert.match(r.body.error, /paid by card online every month\. To switch to cash, cancel it on Memberships/);
r = await preview('w4');
assert.deepEqual(r.body.covers, {from: ny(20), to: paidThroughAfter(ny(20), 1), after: true}, 'a canceled card membership: cash picks up where it ends');

// ---------- Memberships: one row per membership, Due 3 days before ----------
order('m-ash', 'w5', ny(-28), ny(2), 'offline');                       // Ash: ends in 2 days, nothing after
order('m-bo', 'w6', ny(-29), ny(1), 'offline'); order('m-bo2', 'w6', ny(1), ny(31), 'offline');   // Bo: paid ahead
let list = plain(await ownerMemberships(today)).memberships;
const sam = list.filter(m => m.wrestler === 'Sam');
assert.equal(sam.length, 1, 'Sam’s months are one membership');
assert.deepEqual([sam[0].orderId, sam[0].plan, sam[0].startedOn, sam[0].paidThrough, sam[0].due, sam[0].paidAhead, sam[0].canFreeze], [first.id, 'academy', today, third.term_end, false, true, true]);
const ash = list.find(m => m.wrestler === 'Ash'), bo = list.find(m => m.wrestler === 'Bo');
assert.deepEqual([ash.due, ash.paidThrough], [true, ny(2)]);
assert.deepEqual([bo.due, bo.paidThrough, bo.orderId], [false, ny(31), 'm-bo']);
assert.equal(list.find(m => m.wrestler === 'Lee').due, undefined, 'a card membership renews by itself');

// ---------- The reminder: once, 3 days before, only when nothing is paid after ----------
assert.equal(await notify.cashMonthsDue(today), 1);
const due = sqlite.prepare("SELECT * FROM notifications WHERE kind='cash_month_due'").all();
assert.equal(due.length, 1); assert.equal(due[0].dedupe_key, `cash-month-due:m-ash:${ny(2)}`);
assert.match(due[0].subject, /^Ash's next month is due /);
assert.match(due[0].body, /^Ash's SWA Intermediate: monthly membership, paid at the academy, runs through .+\. Please pay the next month at the academy by then so Ash stays on the practice roster\.$/);
assert.equal(await notify.cashMonthsDue(today), 0, 'not sent twice');
assert.equal(await notify.cashMonthsDue(ny(-1)), 0, 'Ash was already reminded; nobody else is in the window');
assert.match(readFileSync('lib/notify.ts', 'utf8'), /return saved \+ await cashMonthsDue\(today\);/, 'part of the morning reminders');

// ---------- A freeze moves the months paid ahead with it ----------
const before = row(third.id);
r = await post({action: 'membership-freeze', orderId: first.id, backOn: ny(10), confirm: 'FREEZE'});
assert.equal(r.status, 200);
const owed = r.body.freeze.owedDays, resume = r.body.freeze.resumeOn;
assert.equal(row(first.id).term_end, resume);
const moved = row(third.id), by = Math.round((Date.parse(resume) - Date.parse(first.term_end)) / 864e5);
assert.deepEqual([moved.term_start, moved.term_end], [resume, new Date(Date.parse(before.term_end + 'T12:00:00Z') + by * 864e5).toISOString().slice(0, 10)], 'the next month follows on from the new paid-through day');
assert.equal(owed, Math.round((Date.parse(first.term_end) - Date.parse(today)) / 864e5));
r = await post({action: 'membership-freeze-change', orderId: first.id, backOn: today});
assert.equal(r.status, 200, 'end the freeze now');
assert.deepEqual([row(first.id).term_end, row(third.id).term_start, row(third.id).term_end], [first.term_end, before.term_start, before.term_end], 'and everything is back where it was');

// ---------- The pages ----------
const payments = readFileSync('app/payments/screen.html', 'utf8');
assert.match(payments, /<option value="walkin">Walk-in practice<\/option><option value="monthly">Monthly membership<\/option>/);
assert.match(payments, /\$\('programLabel'\)\.hidden=k!=='walkin'&&k!=='monthly';/);
assert.match(payments, /A month of membership paid here covers a month from the day received, or from the end of the month already paid\./);
assert.match(payments, /function coversText\(c\)\{return c\?' · covers '\+esc\(rpLongDate\(c\.from\)\)\+' through '\+esc\(rpLongDate\(c\.to\)\)\+\(c\.after\?', after the month already paid':''\):''\}/);
assert.match(payments, /\$\('paidOn'\)\.onchange=\(\)=>\{recheckCovers\(\)\};/, 'changing the date received rechecks the month');
const memberships = readFileSync('app/memberships/screen.html', 'utf8');
assert.match(memberships, /esc\(m\.due\?'Due '\+shortDate\(m\.paidThrough\):STATE\[m\.state\]\|\|m\.state\)/);
assert.match(memberships, /'Paid at the academy'\+\(m\.due\?' · record the next month on Payments':m\.paidAhead\?' · next month paid ahead':''\)/);

console.log('Passed: a month of membership paid in cash: a month from the day received, the next one from where the paid one ends, voided months don’t count, card memberships refused until canceled, one row on Memberships with Due 3 days before, one reminder email, and a freeze moves the months paid ahead.');
