// Issue #482 (Justin, Dec 3: "do not give cash options online"; asked how cash is then taken, he chose coaches and the
// owner recording it at the door): on the roster, Paid cash at the door finds a wrestler in any family account, lists
// today's sessions this person can take cash for with the server's price, then records the cash under their name (the
// same offline payment as Cash received) and checks the wrestler in. No "Pay at the academy: $X due" email is sent.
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

// ---------- Coach Dana (SWA Intermediate) finds Jo ----------
as(coach('dana'));
assert.deepEqual((await door({action: 'door-find', q: 'j'})).body.matches, [], 'two letters at least');
let r = await door({action: 'door-find', q: 'jo'});
assert.equal(r.status, 200);
assert.equal(JSON.stringify(r.body.matches), JSON.stringify([{userId: 'p1', wrestlerId: 'w1', name: 'Jo One', grade: 'Grade 8', parent: 'Parent p1'}]), 'name, grade and parent only');
assert.equal((await door({action: 'door-find', q: 'two'})).body.matches[0].name, 'Kim Two', 'any family account, by first or last name');

// Today's sessions Dana can take cash for, priced by the server: her program's practice and Friday Night Live.
r = await door({action: 'door-options', userId: 'p1', wrestlerId: 'w1'});
assert.equal(JSON.stringify(r.body.options.map(o => [o.title, o.cents, o.note])),
  JSON.stringify([['Friday Night Live 5:00 PM', 2000, ''], ['SWA Intermediate 6:00 PM', 4000, '']]), 'no SWA Development practice: not hers');

// ---------- Record the cash and check in ----------
const key = r.body.options.find(o => o.title.startsWith('SWA Intermediate')).key;
r = await door({action: 'door-cash', userId: 'p1', wrestlerId: 'w1', sessionKey: key});
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(JSON.stringify([r.body.doorCash.cents, r.body.doorCash.wrestler, r.body.doorCash.checkedIn, r.body.doorCash.session]), JSON.stringify([4000, 'Jo One', true, 'SWA Intermediate 6:00 PM']));
const order = sqlite.prepare('SELECT * FROM orders WHERE id=?').get(r.body.doorCash.orderId);
assert.equal(order.status, 'paid'); assert.equal(order.source, 'offline'); assert.equal(order.amount_cents, 4000); assert.equal(order.kind, 'walkin');
assert.equal(sqlite.prepare("SELECT status FROM cash_bookings WHERE wrestler_id='w1'").get().status, 'paid', 'the same booking-and-Cash-received records');
const entry = r.body.sessions.find(s => s.key === key).entries.find(e => e.name === 'Jo One');
assert.ok(entry.checkedInAt, 'checked in'); assert.equal(entry.cash.collectedBy, 'Coach Dana', 'recorded under the coach’s name');
assert.equal(sqlite.prepare("SELECT count(*) AS n FROM notifications WHERE kind='cash_booking'").get().n, 0, 'no "Pay at the academy: $X due" email');
// Once is enough.
assert.equal((await door({action: 'door-cash', userId: 'p1', wrestlerId: 'w1', sessionKey: key})).status, 409, 'not twice');
r = await door({action: 'door-options', userId: 'p1', wrestlerId: 'w1'});
assert.equal(r.body.options.find(o => o.key === key).note, 'Already on this roster.');

// ---------- Reach: a coach takes cash only for their own programs' practices and extra practices ----------
const devKey = `practice:Elementary:${today}:18:00`;
assert.equal((await door({action: 'door-cash', userId: 'p2', wrestlerId: 'w2', sessionKey: devKey})).status, 404, 'not another program’s practice');
as({kind: 'owner', id: 'owner-id'});
r = await door({action: 'door-options', userId: 'p2', wrestlerId: 'w2'});
assert.ok(r.body.options.some(o => o.key === devKey && o.cents === 3500), 'the owner can take any practice');
r = await door({action: 'door-cash', userId: 'p2', wrestlerId: 'w2', sessionKey: `live:fnl:${today}`});
assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.doorCash.cents, 2000); assert.equal(r.body.doorCash.checkedIn, true);
// A made-up wrestler, a made-up family, a bad request.
assert.equal((await door({action: 'door-cash', userId: 'p9', wrestlerId: 'w9', sessionKey: devKey})).status, 404);
assert.equal((await door({action: 'door-cash', userId: 'p1', wrestlerId: 'w9', sessionKey: devKey})).status, 404);
assert.equal((await door({action: 'door-cash', userId: 7})).status, 400);

// ---------- Families can't book cash on the site ----------
as({kind: 'user', id: 'p1', email: 'p1@example.test'});
r = await send(cashApi, '/api/cash-bookings', {action: 'book', source: 'booking', type: 'live', id: 'fnl', date: tomorrow, wrestlerId: 'w1'});
assert.equal(r.status, 409); assert.equal(r.body.error, 'Pay online to book this. To pay cash instead, pay a coach at the academy.');

// ---------- The roster page ----------
const page = readFileSync('app/roster/screen.html', 'utf8');
assert.match(page, /<button type="button" id="doorCashStart" class="scan">Cash at door<\/button>/);
assert.match(page, /<section id="doorCash" hidden aria-labelledby="dcTitle"><div class="session-head"><h2 id="dcTitle">Paid cash at the door<\/h2>/);
assert.match(page, /\$\('doorCashStart'\)\.hidden=\$\('doorCashDock'\)\.hidden=none\|\|data\.date!==data\.today;/, 'today only');
assert.match(page, /call\('\/api\/roster',\{action:'door-cash',userId:dcPick\.userId,wrestlerId:dcPick\.wrestlerId,sessionKey:b\.dataset\.dcSession\}\)/, 'the price is never sent');

console.log('Passed: Paid cash at the door: staff find a wrestler, see today’s sessions with the server’s price, record the cash under their name and check them in; coaches only for their programs and extra practices; families get no cash option online.');
