// Issue #476 (Justin, Dec 3): Friday Night Live's member price is $0, and a member booking it got "This item has no
// amount to pay online". Decided: members book it free with one tap; non-members book and pay as before. A free booking
// is an ordinary booking with $0 to collect: on the roster, holding its place, cancellable, never "$0.00 due", never a
// Cash received, never marked paid and left out of Payments → Cash due.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import path from 'node:path';
import {makeDb} from './fixtures/d1.mjs';

const {sqlite, DB} = makeDb();
const env = {DB, CHECKOUT_KINDS: 'live', STRIPE_TEST_WEBHOOK_SECRET: 'whsec_test'};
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
        if (name.endsWith('/account-auth')) return {appOrigin: () => 'https://swa.test', OWNER_EMAIL: 'owner@example.test',
          ownerIdentity: async () => ({owner: actor.kind === 'owner' ? {userId: actor.id} : null, headers: new Headers()}),
          verifiedAccount: async () => ({user: {id: actor.id, email: actor.id + '@example.test', email_confirmed_at: 'y'}, headers: new Headers()}),
          sameOrigin: r => r.headers.get('origin') === new URL(r.url).origin, accountReply: (b, s = 200, h) => Response.json(b, {status: s, headers: h})};
        if (name.endsWith('/access-control')) return {accountRole: async () => actor.kind === 'coach'
          ? {role: 'coach', staff: {email: 'dana@example.test', name: 'Coach Dana', programs: ['Intermediate']}} : {role: actor.kind === 'owner' ? 'owner' : 'family', staff: null}};
        if (name.endsWith('/rate-limit')) return {rateLimited: async () => false};
        if (name.endsWith('/stripe-test')) return {storedStripeKeyFor: async () => 'rk_test_x', stripeClientFor: () => ({}), stripeMode: () => 'test'};
        if (name.endsWith('/usaw-check')) return {checkCard: async () => ({outcome: 'unavailable', reason: 'not in tests'})};
        if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name + '.ts'));
        throw Error('unexpected import ' + name);
      }});
  return module.exports;
}

const ny = k => new Date(Date.now() + k * 86400000).toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
const today = ny(0), friday = ny(2);
const all = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => ({day, start: '18:00', end: '19:30'}));
sqlite.prepare("INSERT INTO academy_state VALUES ('academy',?,1,'o','x')").run(JSON.stringify({programNamingVersion: 2,
  programs: [{id: 'Intermediate', name: 'SWA Intermediate', priceCents: 20000, walkInPriceCents: 4000}],
  seasons: [{program: 'Intermediate', start: ny(-30), end: ny(60), weekly: all, excludedDates: []}], events: [],
  // Free for members, $15.00 for everyone else.
  extraPractices: [{id: 'fnl', name: 'Friday Night Live', dates: [today, friday], enabled: true, start: '20:00', end: '21:00', memberCents: 0, nonMemberCents: 1500}]}));
const card = {usawNumber: 'TEST-1234', usawExpires: '2099-12-31'};
for (const [u, w, name] of [['p1', 'w1', 'Ryan Example'], ['p2', 'w2', 'Kim Example']]) {
  sqlite.prepare('INSERT INTO family_accounts VALUES (?,?,?,?,?)').run(u, u + '@example.test', JSON.stringify({parentName: 'Parent ' + u, phone: '555-0100', wrestlers: [{id: w, name, grade: '8', ...card}]}), 1, 'x');
  sqlite.prepare("INSERT INTO usaw_reviews VALUES (?,?,?,?,?,?,?,?)").run(u, w, 'TEST-1234', '2099-12-31', 'valid', '', 'owner-id', 'x');
}
// p1 is an annual member (a 12-month commitment, #488); p2 has flexible training (a monthly membership with no
// commitment), which has no perks, so p2 pays the non-member price.
sqlite.prepare(`INSERT INTO orders(id,user_id,email,wrestler_id,wrestler_name,kind,program,item_id,item_label,dates,base_cents,discount_cents,amount_cents,currency,pricing,terms_accepted,status,dedupe_key,livemode,created_at,updated_at,paid_at,term_start,term_end,source)
  VALUES ('member1','p1','p1@example.test','w1','Ryan Example','monthly','Intermediate','Intermediate','Membership','[]',20000,0,20000,'usd','{"commitment":{"months":12}}','{}','paid','m1',0,'x','x',?,?,?,'stripe')`).run(ny(-5) + 'T12:00:00Z', ny(-5), ny(300));
sqlite.prepare(`INSERT INTO orders(id,user_id,email,wrestler_id,wrestler_name,kind,program,item_id,item_label,dates,base_cents,discount_cents,amount_cents,currency,pricing,terms_accepted,status,dedupe_key,livemode,created_at,updated_at,paid_at,term_start,term_end,source)
  VALUES ('flex2','p2','p2@example.test','w2','Kim Example','monthly','Intermediate','Intermediate','Membership','[]',20000,0,20000,'usd','{"plan":"monthly"}','{}','paid','f2',0,'x','x',?,?,?,'stripe')`).run(ny(-5) + 'T12:00:00Z', ny(-5), ny(300));

const reviewApi = load('app/api/booking-review/route.ts'), cashApi = load('app/api/cash-bookings/route.ts'), checkoutApi = load('app/api/checkout/route.ts'), rosterApi = load('app/api/roster/route.ts');
const cash = load('lib/cash-bookings.ts'), roster = load('lib/roster.ts'), view = load('lib/wrestler-view.ts');
const O = 'https://swa.test';
const send = async (route, url, body) => { const r = await route.POST(new Request(O + url, {method: 'POST', headers: {'content-type': 'application/json', origin: O}, body: JSON.stringify(body)})); return {status: r.status, body: await r.json()}; };
const fam = id => { actor = {kind: 'family', id}; };
const fnl = (wrestlerId, date = friday) => ({type: 'live', id: 'fnl', date, wrestlerId});

// ---------- The review: free for the member, priced for everyone else ----------
fam('p1');
let r = await send(reviewApi, '/api/booking-review', fnl('w1'));
assert.equal(r.status, 200);
assert.equal(r.body.free, true); assert.equal(r.body.paymentsEnabled, false, 'never Pay online for $0, even with online payment open'); assert.equal(r.body.cashEnabled, true);
assert.equal(r.body.review.cents, 0); assert.equal(r.body.review.message, 'Free for annual members: book to save your spot. There’s nothing to pay.');
fam('p2');
r = await send(reviewApi, '/api/booking-review', fnl('w2'));
assert.equal(r.body.free, false); assert.equal(r.body.paymentsEnabled, true, 'flexible training pays online as before'); assert.equal(r.body.review.cents, 1500, 'flexible training pays the non-member price (#488)');

// Online checkout says to book instead (the old dead end, in plain words).
fam('p1');
r = await send(checkoutApi, '/api/checkout', {source: 'booking', ...fnl('w1'), acceptTerms: true});
assert.equal(r.status, 400); assert.equal(r.body.error, 'This is free, so there is nothing to pay online. Go back and choose Book.');

// ---------- Book: one tap, nothing to pay ----------
r = await send(cashApi, '/api/cash-bookings', {action: 'book', source: 'booking', ...fnl('w1')});
assert.equal(r.status, 200, JSON.stringify(r.body));
const booked = r.body.booking;
assert.equal(booked.free, true); assert.equal(booked.amountCents, 0); assert.equal(booked.label, 'Booked · free');
const stored = sqlite.prepare('SELECT * FROM cash_bookings WHERE id=?').get(booked.id);
assert.equal(stored.status, 'due'); assert.equal(stored.amount_cents, 0); assert.equal(stored.order_id, null, 'never an order: nothing was paid');
assert.equal(sqlite.prepare("SELECT count(*) AS n FROM orders WHERE kind='live'").get().n, 0);
const mail = sqlite.prepare("SELECT body FROM notifications WHERE kind='cash_booking'").get();
assert.match(mail.body, /Ryan Example is booked for Friday Night Live on .*\. It’s free: there is nothing to pay\. To cancel, use your family account before it starts\./);
assert.doesNotMatch(mail.body, /\$0\.00/);
assert.equal((await send(cashApi, '/api/cash-bookings', {action: 'book', source: 'booking', ...fnl('w1')})).status, 409, 'once per wrestler and date');

// ---------- The roster: booked, nothing to collect ----------
r = await send(cashApi, '/api/cash-bookings', {action: 'book', source: 'booking', ...fnl('w1', today)});
assert.equal(r.status, 200);
const todayBooking = r.body.booking;
const session = (await roster.rosterFor(today, {role: 'owner'})).find(s => s.type === 'live');
const e = session.entries.find(x => x.name === 'Ryan Example');
assert.equal(JSON.stringify(e.sources), JSON.stringify(['Booked free'])); assert.equal(e.cash, null, 'no "$0.00 due" and no Cash received');
actor = {kind: 'owner', id: 'owner-id'};
r = await send(rosterApi, '/api/roster', {action: 'cash', date: today, bookingId: todayBooking.id});
assert.equal(r.status, 409); assert.equal(r.body.error, 'This booking is free, so there is nothing to collect.');
// Check-in works as for any booking.
r = await send(rosterApi, '/api/roster', {action: 'checkin', date: today, sessionKey: session.key, userId: 'p1', wrestlerId: 'w1'});
assert.equal(r.status, 200, JSON.stringify(r.body));

// ---------- Payments → Cash due leaves free bookings out ----------
fam('p2');
// A non-member can't book it to pay cash on the site (issue #482); one made before that is still on Cash due.
assert.equal((await send(cashApi, '/api/cash-bookings', {action: 'book', source: 'booking', ...fnl('w2')})).status, 409, 'no cash option online');
assert.equal((await cash.bookCash({id: 'p2', email: 'p2@example.test'}, {action: 'book', source: 'booking', ...fnl('w2')})).booking.amountCents, 1500);
const due = await cash.unpaidCashBookings();
assert.equal(due.count, 1); assert.equal(due.dueCents, 1500);
assert.deepEqual(due.bookings.map(b => b.wrestler), ['Kim Example']);

// ---------- The family's view ----------
fam('p1');
const list = await cash.familyCashBookings('p1');
assert.ok(list.every(b => b.free && b.label === 'Booked · free'));
const up = (await view.upcomingFor('p1', 'w1', today, 7)).filter(u => /Friday Night Live/.test(u.title));
assert.ok(up.length >= 1 && up.every(u => u.why === 'Registered' && u.dueCents === undefined), 'the wrestler view says Registered, not Pay at the academy: ' + JSON.stringify(up));
// Cancel works as for any booking.
r = await send(cashApi, '/api/cash-bookings', {action: 'cancel', id: booked.id});
assert.equal(r.status, 200); assert.equal(sqlite.prepare('SELECT status FROM cash_bookings WHERE id=?').get(booked.id).status, 'canceled');

// ---------- The pages ----------
const booking = readFileSync('app/booking/screen.html', 'utf8'), family = readFileSync('app/family/screen.html', 'utf8');
assert.match(booking, /showPay\(!!d\.paymentsEnabled,!!d\.cashEnabled,r\.cents,!!d\.free\);/);
assert.match(booking, /\$\('payChoice'\)\.hidden=!payCash\|\|payFree;\$\('cashButton'\)\.textContent=payFree\?'Book':'Confirm booking';/, 'one button, Book');
assert.match(booking, /\(r\.cents===0\?'Free':money\(r\.cents\)\)/, 'the receipt says Free, not $0.00');
assert.match(booking, /b\.free\?'It’s free: there’s nothing to pay\./);
assert.match(family, /if\(b\.free\)return `<tr><td><strong>\$\{esc\(b\.item\)\}<\/strong>[\s\S]*?<span class="pill ok">Booked<\/span><small>Free: nothing to pay\./);

console.log('Passed: free bookings: a member books Friday Night Live at $0 with one tap, nothing to pay or collect, on the roster as booked, and left out of Cash due.');
