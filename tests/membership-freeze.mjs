// Issue #443 (Justin, Dec 2): freeze a membership, for any reason, when a family asks; up to 3 months; owner only; no
// doctor's note. No payments while frozen; the freeze starts right away and the days left in the paid month are given
// back after it. Runs lib/membership-freeze.ts, the payments API, the roster, a wrestler's sessions, booking, attendance
// and the Stripe webhook against a database built from every migration, with Stripe stood in for. Everyone below is a
// made-up example.test family.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHmac} from 'node:crypto';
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
const SECRET = 'whsec_freeze_unit';
const env = {DB, STRIPE_CONFIG_ENCRYPTION_KEY: 'ef'.repeat(32), STRIPE_TEST_WEBHOOK_SECRET: SECRET, CHECKOUT_KINDS: 'monthly'};
const stripe = {updates: [], fail: false};
function StripeMock() {
  return {subscriptions: {
    update: async (id, params, opts) => { if (stripe.fail) throw new Error('Stripe down'); stripe.updates.push({id, params, opts}); return {id}; },
    cancel: async id => ({id, status: 'canceled'}), retrieve: async id => ({id, metadata: {}})}};
}
StripeMock.createFetchHttpClient = () => ({});
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const module = {exports: {}}; cache.set(file, module.exports);
  vm.runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true}}).outputText,
    {module, exports: module.exports, crypto, TextEncoder, TextDecoder, Uint8Array, Intl, Date, URL, Response, Request, Headers, JSON, Math, Number, String, Array, Set, Map, Object, Promise, console,
      require(name) {
        if (name === 'cloudflare:workers') return {env};
        if (name === 'stripe') return StripeMock;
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
const vault = load(path.resolve('lib/stripe-test.ts'));
const freezeLib = load(path.resolve('lib/membership-freeze.ts'));
const {ownerMemberships} = load(path.resolve('lib/memberships.ts'));
const roster = load(path.resolve('lib/roster.ts'));
const {upcomingFor} = load(path.resolve('lib/wrestler-view.ts'));
const {paidMembership} = load(path.resolve('lib/quotes.ts'));
const {attendanceReport} = load(path.resolve('lib/attendance-report.ts'));
const paymentsApi = load(path.resolve('app/api/payments/route.ts'));
const webhook = load(path.resolve('app/api/stripe-webhook/route.ts'));
const {paidThroughAfter} = load(path.resolve('lib/membership-term.ts'));

const ny = k => new Date(Date.now() + k * 864e5).toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
const today = ny(0), at = new Date().toISOString();
const all = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => ({day, start: '18:00', end: '19:30'}));
sqlite.prepare('INSERT INTO academy_state VALUES (?,?,?,?,?)').run('academy', JSON.stringify({programNamingVersion: 2, programs: [{id: 'Intermediate', name: 'SWA Intermediate', priceCents: 20000}],
  seasons: [{program: 'Intermediate', start: ny(-60), end: ny(150), weekly: all, excludedDates: []}]}), 1, 'o', today);
sqlite.prepare('INSERT INTO family_accounts VALUES (?,?,?,?,?)').run('p1', 'pat@example.test', JSON.stringify({parentName: 'Pat Example', phone: '555-0101', wrestlers: [
  {id: 'w1', name: 'Sam', grade: '8'}, {id: 'w2', name: 'Jo', grade: '9'}, {id: 'w3', name: 'Lee', grade: '9'}, {id: 'w4', name: 'Kai', grade: '9'}]}), 1, today);
sqlite.prepare("INSERT INTO integration_secrets VALUES ('stripe-test',?,?,?)").run(await vault.sealStripeKey('rk_test_' + 'f'.repeat(24)), 'o', today);
const order = (id, wrestler, start, end) => sqlite.prepare(`INSERT INTO orders(id,user_id,email,wrestler_id,wrestler_name,kind,program,item_id,item_label,dates,base_cents,discount_cents,amount_cents,currency,pricing,terms_accepted,status,dedupe_key,livemode,created_at,updated_at,paid_at,term_start,term_end)
  VALUES (?,'p1','pat@example.test',?,?,'monthly','Intermediate','monthly','SWA Intermediate: monthly membership','[]',20000,0,20000,'usd','{}',1,'paid',?,0,?,?,?,?,?)`).run(id, wrestler, NAMES[wrestler], id, at, at, at, start, end);
const NAMES = {w1: 'Sam', w2: 'Jo', w3: 'Lee', w4: 'Kai'};
const subscription = (orderId, subId, status, paidThrough, cancelAt = null) => sqlite.prepare("INSERT INTO subscriptions(order_id,stripe_subscription_id,status,payments_made,payments_total,term_start,term_end,paid_through,cancel_at,updated_at) VALUES (?,?,?,1,NULL,?,NULL,?,?,?)")
  .run(orderId, subId, status, ny(-10), paidThrough, cancelAt, at);
// Sam: billed by Stripe, started 10 days ago, paid through 20 days from now. Jo: paid at the academy through 25 days from
// now. Lee: the last card payment failed. Kai: canceled, still running to the end of the paid month.
order('m-sam', 'w1', ny(-10), ny(20)); subscription('m-sam', 'sub_sam', 'active', ny(20));
order('m-jo', 'w2', ny(-5), ny(25));
order('m-lee', 'w3', ny(-10), ny(27)); subscription('m-lee', 'sub_lee', 'past_due', ny(20));
order('m-kai', 'w4', ny(-10), ny(20)); subscription('m-kai', 'sub_kai', 'active', ny(20), ny(20));
const row = id => sqlite.prepare('SELECT * FROM orders WHERE id=?').get(id);
const sub = id => sqlite.prepare('SELECT * FROM subscriptions WHERE order_id=?').get(id);
const freezeRow = id => sqlite.prepare('SELECT * FROM membership_freezes WHERE order_id=? ORDER BY created_at DESC,rowid DESC').get(id);
const post = body => paymentsApi.POST(new Request('https://a.test/api/payments', {method: 'POST', headers: {'content-type': 'application/json', origin: 'https://a.test'}, body: JSON.stringify(body)})).then(async r => ({status: r.status, body: await r.json()}));
const freeze = (orderId, backOn, confirm = 'freeze') => post({action: 'membership-freeze', orderId, backOn, confirm});
const change = (orderId, backOn) => post({action: 'membership-freeze-change', orderId, backOn});
const onRoster = async (date, wrestlerId) => (await roster.rosterFor(date, {role: 'owner'})).some(s => s.type === 'practice' && s.entries.some(e => e.wrestlerId === wrestlerId));

// ---------- Dates ----------
assert.equal(freezeLib.addMonths('2026-12-02', 3), '2027-03-02'); assert.equal(freezeLib.addMonths('2026-11-30', 3), '2027-02-28', 'a day the month lacks is its last day');
assert.equal(freezeLib.daysBetween('2026-12-02', '2026-12-22'), 20); assert.equal(freezeLib.addDays('2027-02-27', 2), '2027-03-01');

// ---------- What can't be frozen ----------
// Typed FREEZE first (issue #458), in any capitals; nothing changes without it.
for (const word of [null, '', 'DELETE', 'freez', 'freeze now']) {
  const refused = await freeze('m-sam', ny(30), word);
  assert.equal(refused.status, 400); assert.equal(refused.body.error, 'Type FREEZE to confirm, then try again.');
}
assert.equal((await post({action: 'membership-freeze', orderId: 'm-sam', backOn: ny(30)})).body.error, 'Type FREEZE to confirm, then try again.', 'no word at all');
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM membership_freezes').get().n, 0, 'nothing frozen without the word');
assert.equal((await freeze('m-sam', today)).status, 400, 'the day back is after today');
assert.match((await freeze('m-sam', freezeLib.addDays(freezeLib.addMonths(today, 3), 1))).body.error, /up to 3 months/);
assert.equal((await freeze('nope', ny(30))).status, 404);
assert.match((await freeze('m-lee', ny(30))).body.error, /card payment failed/, 'not while a card payment is failing');
assert.match((await freeze('m-kai', ny(30))).body.error, /canceled/, 'not a canceled membership');
stripe.fail = true;
assert.equal((await freeze('m-sam', ny(30))).status, 502, 'Stripe down: nothing changes');
assert.equal(freezeRow('m-sam'), undefined); assert.equal(sub('m-sam').paid_through, ny(20));
stripe.fail = false;
assert.equal(stripe.updates.length, 0);

// ---------- Freezing Sam (Stripe): from today, back in 30 days; the 20 paid days are given back after ----------
assert.ok(await onRoster(today, 'w1'), 'on the roster before the freeze');
let r = await freeze('m-sam', ny(30));
assert.equal(r.status, 200);
assert.deepEqual(r.body.freeze, {startDate: today, endDate: ny(30), resumeOn: ny(50), owedDays: 20});
const u = stripe.updates.at(-1);
assert.equal(u.id, 'sub_sam'); assert.equal(u.params.trial_end, Math.floor(Date.parse(ny(50) + 'T17:00:00Z') / 1000), 'the next charge moves to the resume day');
assert.equal(u.params.proration_behavior, 'none'); assert.match(u.opts.idempotencyKey, /^freeze-/);
let f = freezeRow('m-sam');
assert.deepEqual([f.start_date, f.end_date, f.owed_days, f.resume_on, f.payments_at_freeze, f.approved_by], [today, ny(30), 20, ny(50), 1, 'owner-id']);
assert.equal(row('m-sam').term_end, ny(50)); assert.equal(sub('m-sam').paid_through, ny(50));
assert.ok(sqlite.prepare("SELECT 1 FROM security_events WHERE action='membership_frozen' AND target LIKE 'm-sam %'").get(), 'in the security log');
const mail = sqlite.prepare("SELECT * FROM notifications WHERE kind='membership_frozen'").get();
assert.match(mail.subject, /Sam's membership is frozen/); assert.doesNotMatch(mail.body, /injur|doctor/i, 'a freeze for any reason');
assert.equal((await freeze('m-sam', ny(40))).status, 409, 'already frozen: change the day instead');

// While frozen: off the roster, no member sessions, a walk-in isn't "covered", nothing counted as missed.
assert.equal(await onRoster(today, 'w1'), false, 'off the roster today');
assert.equal(await onRoster(ny(29), 'w1'), false, 'and the day before the day back');
assert.ok(await onRoster(ny(30), 'w1'), 'back on the day back');
assert.ok(await onRoster(ny(49), 'w1'), 'and through the days owed');
const sessions = plain(await upcomingFor('p1', 'w1', today, 40)).filter(s => s.type === 'practice');
assert.equal(sessions[0].date, ny(30), 'Sam’s first practice is the day back');
assert.ok(await paidMembership('p1', 'w1', today, 'Intermediate'), 'still Sam’s membership: no second sign-up');
assert.equal(await paidMembership('p1', 'w1', today, 'Intermediate', true), null, 'but it doesn’t cover a practice today');
const report = plain(await attendanceReport(today.slice(0, 7), today, '23:59'));
const samRow = report.members.find(m => m.wrestlerId === 'w1');
assert.ok(!samRow || samRow.practices.every(p => p.date < today), 'frozen days are not expected, so not missed');

// The Memberships page
let list = plain(await ownerMemberships(today)).memberships;
const sam = list.find(m => m.orderId === 'm-sam');
assert.equal(sam.state, 'frozen'); assert.deepEqual(sam.freeze, {startDate: today, endDate: ny(30), resumeOn: ny(50)}); assert.equal(sam.latestBack, freezeLib.addMonths(today, 3), 'up to 3 months from the start');
assert.equal(sam.canFreeze, false); assert.equal(sam.canCancel, true);
const jo = list.find(m => m.orderId === 'm-jo');
assert.deepEqual([jo.plan, jo.state, jo.canFreeze, jo.canCancel, jo.paidThrough], ['academy', 'active', true, false, ny(25)], 'a membership paid at the academy is listed and can be frozen');
assert.equal(list.find(m => m.orderId === 'm-lee').canFreeze, false);

// ---------- Changing the day back ----------
assert.match((await change('m-sam', freezeLib.addDays(freezeLib.addMonths(today, 3), 1))).body.error, /up to 3 months/, 'up to 3 months from the start');
r = await change('m-sam', ny(10));
assert.deepEqual(r.body.freeze, {startDate: today, endDate: ny(10), resumeOn: ny(30), owedDays: 20}, 'sooner: the owed days move with it');
assert.equal(stripe.updates.at(-1).params.trial_end, Math.floor(Date.parse(ny(30) + 'T17:00:00Z') / 1000));
assert.equal(row('m-sam').term_end, ny(30)); assert.ok(await onRoster(ny(10), 'w1')); assert.equal(await onRoster(ny(9), 'w1'), false);
// Ending it now: back today, nothing was frozen after all, and the paid-through day is where it was.
r = await change('m-sam', today);
assert.deepEqual(r.body.freeze, {startDate: today, endDate: today, resumeOn: ny(20), owedDays: 20});
assert.ok(await onRoster(today, 'w1'), 'back on the roster now');
assert.equal(sub('m-sam').paid_through, ny(20));
assert.ok(sqlite.prepare("SELECT 1 FROM security_events WHERE action='membership_unfrozen'").get());
assert.equal((await change('m-sam', ny(5))).status, 404, 'no freeze left to change');

// ---------- Jo, paid at the academy: only the dates move, nothing goes to Stripe ----------
const before = stripe.updates.length;
r = await freeze('m-jo', ny(14));
assert.deepEqual(r.body.freeze, {startDate: today, endDate: ny(14), resumeOn: ny(39), owedDays: 25});
assert.equal(stripe.updates.length, before, 'no Stripe call');
assert.equal(row('m-jo').term_end, ny(39)); assert.equal(freezeRow('m-jo').payments_at_freeze, null);
assert.equal(await onRoster(ny(1), 'w2'), false); assert.ok(await onRoster(ny(14), 'w2'));

// ---------- The first payment after a freeze covers a month from the new billing day ----------
order('m-ana', 'w1', ny(-40), ny(-10));
subscription('m-ana', 'sub_ana', 'active', ny(-10));
sqlite.prepare("INSERT INTO membership_freezes(id,order_id,start_date,end_date,owed_days,resume_on,payments_at_freeze,approved_by,created_at,updated_at) VALUES ('fz-old','m-ana',?,?,5,?,1,'owner-id',?,?)")
  .run(ny(-40), ny(-20), ny(-15), at, at);
const sign = raw => { const t = Math.floor(Date.now() / 1000); return `t=${t},v1=${createHmac('sha256', SECRET).update(`${t}.${raw}`).digest('hex')}`; };
const raw = JSON.stringify({id: 'evt_after_freeze', type: 'invoice.paid', livemode: false, data: {object: {id: 'in_after', billing_reason: 'subscription_cycle', amount_paid: 20000, parent: {subscription_details: {subscription: 'sub_ana'}}}}});
const w = await webhook.POST(new Request('https://a.test/api/stripe-webhook', {method: 'POST', headers: {'stripe-signature': sign(raw)}, body: raw}));
assert.equal(w.status, 200);
assert.equal(sub('m-ana').paid_through, paidThroughAfter(ny(-15), 1), 'a month from the resume day, not from the start');
assert.equal(row('m-ana').term_end, paidThroughAfter(ny(-15), 1));

// ---------- The page sends the right actions ----------
const page = readFileSync('app/memberships/screen.html', 'utf8');
assert.match(page, /action:change\?'membership-freeze-change':'membership-freeze'/);
assert.match(page, /\{action:'membership-freeze-change',orderId:id,backOn:today\}/, 'End freeze now');
assert.doesNotMatch(page, /noteSeen|doctor/, 'no doctor’s note to confirm');

console.log('Passed: freeze for any reason, up to 3 months, from today with the paid days given back; Stripe’s next charge moved (none for one paid at the academy); off the roster, sessions, walk-in cover and attendance while frozen; change or end it; the first payment after counts from the new billing day; the Memberships page.');
