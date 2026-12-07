// Issue #482 (Justin, Dec 3: "do not give cash options online") and #491 ("only i should be able to receive cash in person
// payments not my coaches"): on the roster, Paid cash at the door finds a wrestler in any family account, lists today's
// practices and extra practices with the server's price, then records the cash under the owner's name (the same offline
// payment as Cash received) and checks the wrestler in. Coaches can't. No "Pay at the academy: $X due" email is sent.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import path from 'node:path';
import {makeDb} from './fixtures/d1.mjs';

const {sqlite, DB} = makeDb();
const env = {DB, CHECKOUT_KINDS: '', STRIPE_TEST_WEBHOOK_SECRET: 'whsec_test'};
// owner, or a signed-in account {id, email}: a coach when their email is active on Coaches (the real lib/access-control.ts).
let actor = {kind: 'owner', id: 'owner-id'};
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const module = {exports: {}}; cache.set(file, module.exports);
  vm.runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText,
    {module, exports: module.exports, crypto, btoa, atob, TextEncoder, TextDecoder, Uint8Array, Intl, Date, URL, URLSearchParams, Response, Request, Headers, JSON, Math, Number, String, Array, Set, Map, Object, Promise, console, setTimeout,
      fetch: async () => { throw Error('no network in tests'); },
      require(name) {
        if (name === 'cloudflare:workers') return {env};
        if (name.endsWith('/account-auth')) return {appOrigin: () => 'https://swa.test', OWNER_EMAIL: 'owner@example.test', verifiedOwner: u => u?.email === 'owner@example.test',
          ownerIdentity: async () => ({owner: actor.kind === 'owner' ? {userId: actor.id} : null, headers: new Headers()}),
          verifiedAccount: async () => ({user: {id: actor.id, email: actor.email ?? actor.id + '@example.test', email_confirmed_at: 'y'}, headers: new Headers()}),
          sameOrigin: r => r.headers.get('origin') === new URL(r.url).origin, accountReply: (b, s = 200, h) => Response.json(b, {status: s, headers: h})};
        if (name.endsWith('/rate-limit')) return {rateLimited: async () => false};
        if (name.endsWith('/stripe-test')) return {storedStripeKeyFor: async () => null, stripeClientFor: () => null, stripeMode: () => 'test'};
        if (name.endsWith('/usaw-check')) return {checkCard: async () => ({outcome: 'unavailable', reason: 'not in tests'})};
        if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name + '.ts'));
        throw Error('unexpected import ' + name);
      }});
  return module.exports;
}

const ny = k => new Date(Date.now() + k * 86400000).toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
const today = ny(0), tomorrow = ny(1), yesterday = ny(-1);
const all = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => ({day, start: '18:00', end: '19:30'}));
const state = {programNamingVersion: 2,
  programs: [{id: 'Elementary', name: 'SWA Development', priceCents: 20000, walkInPriceCents: 3500}, {id: 'Intermediate', name: 'SWA Intermediate', priceCents: 20000, walkInPriceCents: 4000}, {id: 'Advanced', name: 'SWA Advanced', priceCents: 20000, walkInPriceCents: 4000}],
  seasons: [{program: 'Intermediate', start: ny(-30), end: ny(60), weekly: all, excludedDates: []}, {program: 'Elementary', start: ny(-30), end: ny(60), weekly: all, excludedDates: []}],
  events: [],
  extraPractices: [{id: 'fnl', name: 'Friday Night Live', dates: [today, tomorrow], enabled: true, start: '17:00', end: '18:00', memberCents: 1000, nonMemberCents: 2000}]};
sqlite.prepare("INSERT INTO academy_state VALUES ('academy',?,1,'o','x')").run(JSON.stringify(state));
const card = {usawNumber: 'TEST-1234', usawExpires: '2099-12-31'};
const families = {p1: [{id: 'w1', name: 'Jo One', grade: '8', ...card}], p2: [{id: 'w2', name: 'Kim Two', grade: '3', ...card}]};
for (const [u, wrestlers] of Object.entries(families)) {
  sqlite.prepare('INSERT INTO family_accounts VALUES (?,?,?,?,?)').run(u, u + '@example.test', JSON.stringify({parentName: 'Parent ' + u, phone: '555-01' + u.slice(1), wrestlers}), 1, 'x');
  for (const w of wrestlers) sqlite.prepare('INSERT INTO usaw_reviews VALUES (?,?,?,?,?,?,?,?)').run(u, w.id, 'TEST-1234', '2099-12-31', 'valid', '', 'owner-id', 'x');
}
// Coaches: Dana (SWA Intermediate, profile name "Coach Dana"), Eli (SWA Development, no profile), Blank (SWA Development,
// no name on Coaches), and Gwen, who was removed (active=0).
const staff = (email, name, programs, active = 1) => sqlite.prepare('INSERT INTO staff_access VALUES (?,?,?,?,?)').run(email, name, JSON.stringify(programs), active, 'x');
staff('dana@example.test', 'Dana Smith', ['Intermediate']); staff('eli@example.test', 'Eli Jones', ['Elementary']);
staff('blank@example.test', '', ['Elementary']); staff('gwen@example.test', 'Gwen Gone', ['Intermediate', 'Elementary'], 0);
sqlite.prepare("INSERT INTO coach_profiles VALUES ('dana@example.test','Coach Dana','','[]','',NULL,'x','dana-id')").run();
const coach = name => ({kind: 'user', id: name + '-id', email: name + '@example.test'});

const cashApi = load('app/api/cash-bookings/route.ts'), payApi = load('app/api/payments/route.ts'), rosterApi = load('app/api/roster/route.ts'), ordersApi = load('app/api/orders/route.ts');
const cash = load('lib/cash-bookings.ts'), roster = load('lib/roster.ts'), financials = load('lib/financials.ts'), collectors = load('lib/collectors.ts');
const O = 'https://swa.test';
const send = async (route, url, body) => { const r = await route.POST(new Request(O + url, {method: 'POST', headers: {'content-type': 'application/json', origin: O}, body: JSON.stringify(body)})); return {status: r.status, body: await r.json()}; };
const as = a => { actor = a; };
const door = body => send(rosterApi, '/api/roster', body);

// ---------- A coach can't take cash (#491) ----------
as(coach('dana'));
for (const body of [{action: 'door-find', q: 'jo'}, {action: 'door-options', userId: 'p1', wrestlerId: 'w1'}, {action: 'door-cash', userId: 'p1', wrestlerId: 'w1', sessionKey: `practice:Intermediate:${today}:18:00`}]) {
  const r = await door(body); assert.equal(r.status, 403, body.action); assert.equal(r.body.error, 'Only the academy owner takes cash payments.');
}

// ---------- The owner finds Jo ----------
as({kind: 'owner', id: 'owner-id'});
assert.deepEqual((await door({action: 'door-find', q: 'j'})).body.matches, [], 'two letters at least');
let r = await door({action: 'door-find', q: 'jo'});
assert.equal(r.status, 200);
assert.equal(JSON.stringify(r.body.matches), JSON.stringify([{userId: 'p1', wrestlerId: 'w1', name: 'Jo One', grade: 'Grade 8', parent: 'Parent p1'}]), 'name, grade and parent only');
assert.equal((await door({action: 'door-find', q: 'two'})).body.matches[0].name, 'Kim Two', 'any family account, by first or last name');

// Today's sessions, priced by the server: Friday Night Live and SWA Intermediate for Jo; SWA Development isn't his grade.
r = await door({action: 'door-options', userId: 'p1', wrestlerId: 'w1'});
const opt = title => r.body.options.find(o => o.title.startsWith(title));
assert.equal(opt('Friday Night Live 5:00 PM').cents, 2000); assert.equal(opt('SWA Intermediate 6:00 PM').cents, 4000);
assert.ok(opt('SWA Development').note, 'not his grade: why, and no button');

// ---------- Record the cash and check in ----------
const key = opt('SWA Intermediate').key;
r = await door({action: 'door-cash', userId: 'p1', wrestlerId: 'w1', sessionKey: key});
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(JSON.stringify([r.body.doorCash.cents, r.body.doorCash.wrestler, r.body.doorCash.checkedIn, r.body.doorCash.session]), JSON.stringify([4000, 'Jo One', true, 'SWA Intermediate 6:00 PM']));
const order = sqlite.prepare('SELECT * FROM orders WHERE id=?').get(r.body.doorCash.orderId);
assert.equal(order.status, 'paid'); assert.equal(order.source, 'offline'); assert.equal(order.amount_cents, 4000); assert.equal(order.kind, 'walkin');
assert.equal(sqlite.prepare("SELECT status FROM cash_bookings WHERE wrestler_id='w1'").get().status, 'paid', 'the same booking-and-Cash-received records');
assert.ok(r.body.sessions.find(s => s.key === key).entries.find(e => e.name === 'Jo One').checkedInAt, 'checked in');
assert.equal(sqlite.prepare("SELECT count(*) AS n FROM notifications WHERE kind='cash_booking'").get().n, 0, 'no "Pay at the academy: $X due" email');
assert.equal((await door({action: 'door-cash', userId: 'p1', wrestlerId: 'w1', sessionKey: key})).status, 409, 'not twice');
assert.equal((await door({action: 'door-options', userId: 'p1', wrestlerId: 'w1'})).body.options.find(o => o.key === key).note, 'Already on this roster.');
// Record a payment (#519): any method, and Check in now can be left unticked.
assert.equal((await door({action: 'door-cash', userId: 'p2', wrestlerId: 'w2', sessionKey: `live:fnl:${today}`, method: 'bitcoin'})).body.error, 'Choose how they paid: cash, Venmo, Zelle, check, card in person or other.');
r = await door({action: 'door-cash', userId: 'p2', wrestlerId: 'w2', sessionKey: `live:fnl:${today}`, method: 'zelle', checkIn: false});
assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.doorCash.cents, 2000); assert.equal(r.body.doorCash.checkedIn, false); assert.equal(r.body.doorCash.method, 'zelle');
const zelle = JSON.parse(sqlite.prepare('SELECT pricing FROM orders WHERE id=?').get(r.body.doorCash.orderId).pricing);
assert.equal(zelle.method, 'zelle'); assert.equal(zelle.note, 'Paid by Zelle at the academy');
assert.ok(!r.body.sessions.find(s => s.key === `live:fnl:${today}`).entries.find(e => e.wrestlerId === 'w2')?.checkedInAt, 'on the roster, not checked in');
// Check in now from Payments (#519): today's walk-in or extra practice checks the wrestler in; other days have nothing to check in to.
{
  const {checkInRecorded} = load('lib/door-cash.ts');
  assert.equal((await checkInRecorded({kind: 'live', userId: 'p2', wrestlerId: 'w2', liveId: 'fnl', date: tomorrow}, {role: 'owner'}, 'owner-id', today)).status, 400, 'not today');
  assert.equal((await checkInRecorded({kind: 'event', userId: 'p2', wrestlerId: 'w2', date: today}, {role: 'owner'}, 'owner-id', today)).status, 400, 'a camp has no check-in here');
  assert.equal((await checkInRecorded({kind: 'live', userId: 'p2', wrestlerId: 'w2', liveId: 'fnl', date: today}, {role: 'owner'}, 'owner-id', today)).status, 200);
  assert.ok(sqlite.prepare(`SELECT 1 FROM attendance WHERE wrestler_id='w2'`).get(), 'checked in');
}
// A made-up wrestler, a made-up family, a bad request.
const devKey = `practice:Elementary:${today}:18:00`;
assert.equal((await door({action: 'door-cash', userId: 'p9', wrestlerId: 'w9', sessionKey: devKey})).status, 404);
assert.equal((await door({action: 'door-cash', userId: 'p1', wrestlerId: 'w9', sessionKey: devKey})).status, 404);
assert.equal((await door({action: 'door-cash', userId: 7})).status, 400);

// ---------- Families can't book cash on the site ----------
as({kind: 'user', id: 'p1', email: 'p1@example.test'});
r = await send(cashApi, '/api/cash-bookings', {action: 'book', source: 'booking', type: 'live', id: 'fnl', date: tomorrow, wrestlerId: 'w1'});
assert.equal(r.status, 409); assert.equal(r.body.error, 'Pay online to book this. To pay cash instead, pay at the academy.');

// ---------- The roster page ----------
const page = readFileSync('app/roster/screen.html', 'utf8');
assert.match(page, /<button type="button" id="doorCashStart" class="scan" hidden>Record a payment<\/button>/, "hidden until the roster says the owner is signed in, so a coach never sees it");
// One name everywhere (#519): Record a payment, with how they paid and Check in now (ticked).
// One Record a payment slide-out (#525): the roster's buttons open the same slide-out as Payments, set to the session on screen.
assert.match(page, /<div class="sheet-back" id="recordSheet" hidden><section class="sheet" role="dialog" aria-modal="true" aria-labelledby="recordTitle"><div class="sheet-head"><h2 id="recordTitle">Record a payment<\/h2>/);
assert.doesNotMatch(page, /id="doorCash"|id="dcFind"|>Cash at door<|>Paid cash at the door</);
assert.match(page, /\$\('doorCashStart'\)\.onclick=\$\('doorCashDock'\)\.onclick=\(\)=>openRecord\(\);/);
assert.match(page, /if\(p\[0\]==='practice'\)return \{kind:'walkin',date:data\.today,program:p\[1\],practiceId:p\.slice\(1\)\.join\(':'\),title\};/, 'a practice: today\'s walk-in at that practice');
assert.match(page, /if\(p\[0\]==='live'\)return \{kind:'live',date:data\.today,liveId:p\[1\],title\};return null\}/, 'an extra practice');
assert.match(page, /async function recordPaymentDone\(\)\{await load\(data\?\.date\)\}/, 'the roster reloads after recording');
assert.match(page, /\$\('doorCashStart'\)\.hidden=\$\('doorCashDock'\)\.hidden=none\|\|data\.date!==data\.today\|\|data\.role!=='owner';/, 'today only, owner only');

console.log('Passed: Record a payment at the door: the owner finds a wrestler, sees today’s sessions with the server’s price, records the payment by any method and checks them in (or not); coaches can’t take cash; families get no cash option online.');
