// Issue #486 (Justin, Dec 3: "10% Sibling Discount – Receive a membership discount for each additional sibling enrolled
// at SWA"): in one family account, a wrestler's monthly membership is 10% off while a brother or sister has an active
// full-price membership; not combined with a team code (the bigger discount applies). When the last full-price
// sibling's membership ends, the first discounted sibling goes back to the full price at their next payment.
import assert from 'node:assert/strict';
const stripeCalls = [];
const fakeStripe = {subscriptions: {
  retrieve: async id => { stripeCalls.push(['retrieve', id]); return {id, items: {data: [{id: 'si_' + id, price: {product: 'prod_' + id}}]}}; },
  update: async (id, body, opts) => { stripeCalls.push(['update', id, body, opts]); return {id}; }}};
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
        if (name.endsWith('/stripe-test')) return {storedStripeKeyFor: async () => 'rk_test_x', stripeClientFor: () => fakeStripe, stripeMode: () => 'test'};
        if (name.endsWith('/usaw-check')) return {checkCard: async () => ({outcome: 'unavailable', reason: 'not in tests'})};
        if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name + '.ts'));
        throw Error('unexpected import ' + name);
      }});
  return module.exports;
}

const ny = k => new Date(Date.now() + k * 86400000).toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
const today = ny(0), friday = ny(2);
const all = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => ({day, start: '18:00', end: '19:30'}));
const code = (c, percent) => ({id: 'tc-' + c, code: c, name: 'Team ' + c, percent, active: true, programs: ['Intermediate']});
sqlite.prepare("INSERT INTO academy_state VALUES ('academy',?,1,'o','x')").run(JSON.stringify({programNamingVersion: 2,
  programs: [{id: 'Intermediate', name: 'SWA Intermediate', priceCents: 20000, walkInPriceCents: 4000}],
  seasons: [{program: 'Intermediate', start: ny(-30), end: ny(60), weekly: all, excludedDates: []}], events: [], teamCodes: [code('BIG', 20), code('SMALL', 5)]}));
const card = {usawNumber: 'TEST-1234', usawExpires: '2099-12-31'};
const kids = [['w1', 'Ana Example'], ['w2', 'Ben Example'], ['w3', 'Cal Example']];
sqlite.prepare('INSERT INTO family_accounts VALUES (?,?,?,?,?)').run('p1', 'p1@example.test', JSON.stringify({parentName: 'Parent', phone: '555-0100', wrestlers: kids.map(([id, name]) => ({id, name, grade: '8', ...card}))}), 1, 'x');
for (const [w] of kids) sqlite.prepare("INSERT INTO usaw_reviews VALUES (?,?,?,?,?,?,?,?)").run('p1', w, 'TEST-1234', '2099-12-31', 'valid', '', 'owner-id', 'x');
let n = 0;
// Annual memberships (a 12-month commitment, #488) unless annual is false: only those count for the sibling discount.
const member = (w, name, pricing, termEnd = ny(25), annual = true) => {
  const id = 'm' + (++n);
  sqlite.prepare(`INSERT INTO orders(id,user_id,email,wrestler_id,wrestler_name,kind,program,item_id,item_label,dates,base_cents,discount_cents,amount_cents,currency,pricing,terms_accepted,status,dedupe_key,livemode,created_at,updated_at,paid_at,term_start,term_end,source)
    VALUES (?,'p1','p1@example.test',?,?,'monthly','Intermediate','Intermediate','Membership','[]',20000,?,?,'usd',?,'{}','paid',?,0,?,?,?,?,?,'stripe')`)
    .run(id, w, name, pricing.sibling ? 2000 : 0, pricing.sibling ? 18000 : 20000, JSON.stringify({plan: 'monthly', ...(annual ? {commitment: {months: 12}} : {}), ...pricing}), id, '2026-01-0' + n + 'T00:00:00Z', 'x', ny(-5) + 'T12:00:00Z', ny(-5), termEnd);
  sqlite.prepare("INSERT INTO subscriptions VALUES (?,?,'active',1,NULL,?,NULL,?,NULL,'x')").run(id, 'sub_' + id, ny(-5), termEnd);
  return id;
};
const quotes = load('lib/quotes.ts'), siblings = load('lib/siblings.ts');
const quote = (w, teamCode) => quotes.quoteMembership('p1', {wrestlerId: w, program: 'Intermediate', plan: 'monthly', ...(teamCode ? {teamCode} : {})});

// ---------- At sign-up ----------
let q = await quote('w2');
assert.equal(q.ok, true); assert.equal(q.charge.amountCents, 20000, 'no sibling member yet: full price'); assert.equal(q.review.sibling, null);
// A flexible training sibling (no commitment) doesn't count (#488).
const flex = member('w3', 'Cal Example', {}, ny(25), false);
assert.equal(await quotes.fullPriceSibling('p1', 'w2', today), false, 'a flexible training sibling is not a full-price annual member');
sqlite.prepare('DELETE FROM subscriptions WHERE order_id=?').run(flex); sqlite.prepare('DELETE FROM orders WHERE id=?').run(flex);
const ana = member('w1', 'Ana Example', {});
assert.equal(await quotes.fullPriceSibling('p1', 'w2', today), true, 'Ana is a full-price annual member');
// The sibling discount is for annual memberships only (#488): Ben's flexible training is the full price, even with Ana a
// full-price annual member. A team code still applies. (The annual sign-up's sibling discount is tested with annual.)
q = await quote('w2');
assert.equal(q.charge.amountCents, 20000, 'flexible training: no sibling discount'); assert.equal(q.review.sibling, null); assert.ok(!q.charge.pricing.sibling);
q = await quote('w2', 'SMALL');
assert.equal(q.charge.amountCents, 19000, 'a team code still applies to flexible training'); assert.equal(q.charge.pricing.teamCode, 'SMALL');
// A walk-in is not a membership: no sibling discount.
assert.equal((await quotes.quoteMembership('p1', {wrestlerId: 'w2', program: 'Intermediate', plan: 'walkin', date: ny(1), practiceId: `Intermediate:${ny(1)}:18:00`})).charge.amountCents, 4000);
// Ben and Cal both join at 10% off; a discounted sibling doesn't count as full price for the next one.
const ben = member('w2', 'Ben Example', {sibling: true}), cal = member('w3', 'Cal Example', {sibling: true});
assert.equal(await quotes.fullPriceSibling('p1', 'w3', today), true, 'Ana is full price');

// ---------- Later: the full-price sibling's membership ends ----------
let run = await siblings.reviewSiblingDiscounts(today);
assert.equal(JSON.stringify(run), JSON.stringify({ended: [], failed: []}), 'Ana is still a full-price member: nothing changes');
sqlite.prepare("UPDATE orders SET term_end=? WHERE id=?").run(ny(-1), ana);
run = await siblings.reviewSiblingDiscounts(today);
assert.equal(JSON.stringify(run.ended), JSON.stringify([ben]), 'Ben, the first discounted, goes back to full price; Cal keeps 10% off (Ben is full price now)');
const update = stripeCalls.find(c => c[0] === 'update');
assert.equal(update[1], 'sub_' + ben);
assert.equal(JSON.stringify(update[2].items), JSON.stringify([{id: 'si_sub_' + ben, price_data: {currency: 'usd', product: 'prod_sub_' + ben, unit_amount: 20000, recurring: {interval: 'month'}}}]));
assert.equal(update[2].proration_behavior, 'none', 'from the next payment, no proration'); assert.equal(update[3].idempotencyKey, 'sibling-ended:' + ben);
const benPricing = JSON.parse(sqlite.prepare('SELECT pricing FROM orders WHERE id=?').get(ben).pricing);
assert.equal(benPricing.sibling, false); assert.equal(benPricing.siblingEndedOn, today);
assert.equal(JSON.parse(sqlite.prepare('SELECT pricing FROM orders WHERE id=?').get(cal).pricing).sibling, true);
const told = sqlite.prepare("SELECT subject,body FROM notifications WHERE kind='sibling_discount_ended'").all();
assert.equal(told.length, 1); assert.equal(told[0].subject, "Ben Example's sibling discount has ended");
assert.match(told[0].body, /That membership has ended, so Ben Example's membership is \$200\.00 a month from the next payment\./);
// Again: nothing more changes.
const calls = stripeCalls.length;
run = await siblings.reviewSiblingDiscounts(today);
assert.equal(run.ended.length, 0); assert.equal(stripeCalls.length, calls);

// ---------- The pages and the daily job ----------
assert.match(readFileSync('app/register/screen.html', 'utf8'), /if\(d\.sibling\)lines\.push\(row\('Sibling discount',d\.sibling\.percent\+'% off'/);
assert.match(readFileSync('build/worker.ts', 'utf8'), /reviewSiblingDiscounts\(\)\.then\(/);

console.log('Passed: sibling discount (annual memberships only, #488): only a full-price annual sibling counts, flexible training gets none, and back to full price (at Stripe, with a notice) once no full-price sibling is left.');
