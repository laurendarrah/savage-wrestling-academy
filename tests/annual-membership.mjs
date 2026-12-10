// The annual membership (issue #488): 12 months billed monthly, sold as a monthly membership with a 12-month
// commitment. It can be bought only in Stripe test mode until the owner opens it (ANNUAL_SALES=open) after the attorney's review.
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
const SECRET = 'whsec_annual_unit';
const env = {DB, STRIPE_CONFIG_ENCRYPTION_KEY: 'ef'.repeat(32), STRIPE_TEST_WEBHOOK_SECRET: SECRET, CHECKOUT_KINDS: ''};
const stripe = {sessions: [], updates: [], cancels: [], retrieves: 0, fail: false, n: 0};
function StripeMock() {
  return {
    checkout: {sessions: {create: async params => { const s = {id: 'cs_test_a' + ++stripe.n, url: 'https://checkout.stripe.test/m', livemode: false, params}; stripe.sessions.push(s); return s; }, expire: async () => ({})}},
    subscriptions: {
      retrieve: async id => { stripe.retrieves++; return {id, metadata: {}}; },
      update: async (id, params, opts) => { if (stripe.fail) throw new Error('Stripe down'); stripe.updates.push({id, params, opts}); return {id}; },
      cancel: async (id, params, opts) => { if (stripe.fail) throw new Error('Stripe down'); stripe.cancels.push({id, params, opts}); return {id, status: 'canceled'}; }
    }
  };
}
StripeMock.createFetchHttpClient = () => ({});
// Who is signed in, and whether the request came from the site itself.
let actor = {id: 'p1', email: 'pat@example.test'}, origin = true;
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
          verifiedAccount: async () => ({user: {id: actor.id, email: actor.email, email_confirmed_at: 'y'}, headers: new Headers()}),
          ownerIdentity: async () => actor.owner ? {owner: {userId: 'owner-id'}, user: {id: 'owner-id', email_confirmed_at: 'y'}, headers: new Headers()} : {owner: null, user: {id: actor.id, email: actor.email, email_confirmed_at: 'y'}, headers: new Headers()}, sameOrigin: () => origin, accountReply: (b, s = 200, h) => Response.json(b, {status: s, headers: h})};
        if (name.endsWith('/rate-limit')) return {rateLimited: async () => false};
        if (name.endsWith('/protected-page')) return {toSignIn: () => new Response('sign in', {status: 302})};
        if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name + '.ts'));
        throw Error('unexpected import ' + name);
      }});
  return module.exports;
}
const vault = load(path.resolve('lib/stripe-test.ts'));
const lib = load(path.resolve('lib/stripe-webhook.ts'));
const term = load(path.resolve('lib/membership-term.ts'));
const checkout = load(path.resolve('app/api/checkout/route.ts'));
const webhook = load(path.resolve('app/api/stripe-webhook/route.ts'));
const memberships = load(path.resolve('app/api/memberships/route.ts'));
const paymentsApi = load(path.resolve('app/api/payments/route.ts'));
const ordersApi = load(path.resolve('app/api/orders/route.ts'));
const annualLib = load(path.resolve('lib/annual-agreement.ts'));
const memberLib = load(path.resolve('lib/memberships.ts'));
const agreementPage = load(path.resolve('app/annual-agreement/route.ts'));

// --- The 12 months: payments on the start day, the last 11 months later, the end the day before a year later ---
assert.deepEqual({...annualLib.annualTerm('2027-01-15')}, {start: '2027-01-15', end: '2028-01-14', lastPayment: '2027-12-15', months: 12});
assert.deepEqual({...annualLib.annualTerm('2027-01-31')}, {start: '2027-01-31', end: '2028-01-30', lastPayment: '2027-12-31', months: 12});
assert.equal(annualLib.annualStopAt('2028-01-14'), Date.UTC(2028, 0, 14, 23) / 1000, 'Stripe stops it at 23:00 UTC on the last day');
assert.ok(annualLib.annualStopAt('2028-01-14') * 1000 < Date.parse('2028-01-15T05:00:00Z'), 'before the 13th payment would be due');

const today = new Date().toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
const t = annualLib.annualTerm(today);
sqlite.prepare('INSERT INTO academy_state VALUES (?,?,?,?,?)').run('academy', JSON.stringify({programNamingVersion: 2, programs: [{id: 'Intermediate', name: 'SWA Intermediate', priceCents: 20000, annualPriceCents: 18000}], seasons: []}), 1, 'o', today);
sqlite.prepare('INSERT INTO family_accounts VALUES (?,?,?,?,?)').run('p1', 'pat@example.test', JSON.stringify({parentName: 'Pat Example', phone: '', wrestlers: [
  {id: 'w1', name: 'Sam', grade: '8', usawNumber: 'TEST-1234', usawExpires: '2099-12-31'}]}), 1, today);
sqlite.prepare('INSERT INTO family_accounts VALUES (?,?,?,?,?)').run('p2', 'other@example.test', JSON.stringify({parentName: 'Other', phone: '', wrestlers: []}), 1, today);
sqlite.prepare("INSERT INTO integration_secrets VALUES ('stripe-test',?,?,?)").run(await vault.sealStripeKey('rk_test_' + 'a'.repeat(24)), 'o', today);
const post = async extra => {
  const r = await checkout.POST(new Request('https://a.test/api/checkout', {method: 'POST', headers: {'content-type': 'application/json', origin: 'https://a.test'},
    body: JSON.stringify({source: 'membership', program: 'Intermediate', plan: 'annual', wrestlerId: 'w1', acceptTerms: true, acknowledgeCommitment: true, signer: 'Pat Example', amountCents: 1, ...extra})}));
  return {status: r.status, body: await r.json()};
};

// --- Live mode, not opened: nobody can buy it ---
env.STRIPE_MODE = 'live';
let r = await post();
assert.equal(r.status, 400); assert.equal(r.body.error, 'The annual membership isn’t open yet. Choose month-to-month or a walk-in.');
delete env.STRIPE_MODE;

// --- Opened in live terms (ANNUAL_SALES=open) but monthly payment not open online: still not payable ---
env.ANNUAL_SALES = 'open';
r = await post();
assert.equal(r.status, 403, 'opening annual sales does not open online payment by itself'); assert.equal(stripe.sessions.length, 0);
delete env.ANNUAL_SALES;

// --- Test mode: the commitment box and a parent's typed name are both required ---
r = await post({acknowledgeCommitment: false});
assert.equal(r.status, 400); assert.equal(r.body.error, 'Tick the box to confirm you understand the 12-month commitment.');
r = await post({acknowledgeCommitment: 'yes'});
assert.equal(r.status, 400, 'only a real tick counts');
r = await post({signer: ' P '});
assert.equal(r.status, 400); assert.equal(r.body.error, 'Type your full name to sign the agreement.');
r = await post({signer: 'sam'});
assert.equal(r.status, 400); assert.match(r.body.error, /parent or guardian signs/);
r = await post({acceptTerms: false});
assert.equal(r.status, 400, 'the membership terms box still applies');
r = await post({teamCode: 'TEAM10'});
assert.equal(r.status, 400, 'team codes are for month-to-month, not annual');
assert.equal(stripe.sessions.length, 0, 'none of those reached Stripe');

// --- Checkout: the annual price each month, the agreement kept with the order ---
r = await post({teamCode: undefined, signer: '  Pat   Example '});
assert.equal(r.status, 200); assert.equal(r.body.amountCents, 18000, 'the owner’s annual price per month');
const orderId = r.body.orderId;
const params = stripe.sessions[0].params;
assert.equal(params.mode, 'subscription');
assert.equal(params.line_items[0].price_data.unit_amount, 18000);
assert.equal(params.line_items[0].price_data.recurring.interval, 'month');
assert.equal(params.line_items[0].price_data.product_data.name, 'SWA Intermediate: annual membership');
const order = () => sqlite.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
const sub = () => sqlite.prepare('SELECT * FROM subscriptions WHERE order_id=?').get(orderId);
assert.equal(order().kind, 'monthly'); assert.equal(order().amount_cents, 18000); assert.equal(order().livemode, 0);
const pricing = JSON.parse(order().pricing);
assert.equal(pricing.plan, 'annual');
assert.deepEqual(pricing.commitment, {months: 12, start: today, end: t.end, lastPayment: t.lastPayment, totalCents: 216000, version: annualLib.ANNUAL_AGREEMENT_VERSION});
const signed = JSON.parse(order().terms_accepted).agreement;
assert.equal(signed.agreement, 'annual'); assert.equal(signed.signer, 'Pat Example', 'spaces tidied');
assert.equal(signed.version, annualLib.ANNUAL_AGREEMENT_VERSION); assert.equal(signed.draft, true);
assert.equal(signed.months, 12); assert.equal(signed.monthlyCents, 18000); assert.equal(signed.totalCents, 216000);
assert.ok(Array.isArray(signed.text) && signed.text.some(p => p.includes('12 monthly payments of $180.00')), 'the agreement as shown is kept');
assert.match(signed.acknowledgment, /12-month commitment of 12 monthly payments totaling \$2,160\.00/);
assert.match(JSON.parse(order().terms_accepted).url, /annual-agreement/);
assert.equal(params.subscription_data.cancel_at, undefined, 'the end is set once the first payment goes through');

// --- The first payment: 12 payments, the end date, and Stripe told when to stop ---
const sign = raw => { const ts_ = Math.floor(Date.now() / 1000); return `t=${ts_},v1=${createHmac('sha256', SECRET).update(`${ts_}.${raw}`).digest('hex')}`; };
let ev = 0;
const deliver = async (type, object, id = 'evt_a' + ++ev) => {
  const raw = JSON.stringify({id, type, livemode: false, data: {object}});
  const res = await webhook.POST(new Request('https://a.test/api/stripe-webhook', {method: 'POST', headers: {'stripe-signature': sign(raw)}, body: raw}));
  return {status: res.status, body: await res.json(), id};
};
const completed = {id: order().stripe_session_id, mode: 'subscription', client_reference_id: orderId, metadata: {order_id: orderId}, amount_total: 18000, currency: 'usd', livemode: false, payment_status: 'paid', subscription: 'sub_a1'};
let w = await deliver('checkout.session.completed', completed, 'evt_complete');
assert.equal(w.status, 200); assert.equal(w.body.outcome, 'paid');
assert.equal(sub().payments_total, 12); assert.equal(sub().payments_made, 1); assert.equal(sub().term_end, t.end); assert.equal(sub().cancel_at, t.end);
assert.equal(order().term_end, lib.paidThroughAfter(today, 1));
assert.deepEqual(JSON.parse(JSON.stringify(stripe.updates.at(-1))), {id: 'sub_a1', params: {cancel_at: annualLib.annualStopAt(t.end), proration_behavior: 'none', metadata: {annual_end: t.end}}, opts: {idempotencyKey: `annual-end-${orderId}-${t.end}`}});
const started = sqlite.prepare("SELECT * FROM notifications WHERE kind='membership_started'").all();
assert.equal(started.length, 1);
assert.match(started[0].body, /annual/i); assert.match(started[0].body, /12/);
assert.equal((await deliver('checkout.session.completed', completed, 'evt_complete')).body.duplicate, true);

// --- The signed agreement: the family who signed it and the owner, nobody else ---
const page = async (id = orderId) => agreementPage.GET(new Request('https://a.test/annual-agreement?order=' + id));
let p = await page();
assert.equal(p.status, 200); let html = await p.text();
assert.match(html, /Pat Example, parent or guardian of Sam/); assert.match(html, /Draft agreement/);
actor = {id: 'p2', email: 'other@example.test'};
assert.equal((await page()).status, 404, 'another family gets not found');
actor = {owner: true};
assert.equal((await page()).status, 200, 'the owner can open it');
actor = {id: 'p1', email: 'pat@example.test'};
assert.equal((await page('not-an-order')).status, 404);

// --- The family's view: 12 payments and the end ---
const view = await (await ordersApi.GET(new Request('https://a.test/api/orders?order=' + orderId))).json();
assert.equal(JSON.parse(view.order.commitment).months, 12); assert.equal(view.order.agreement_signer, 'Pat Example');

// --- The family can't cancel online; the 12th payment completes it on its last day ---
const cancel = await memberLib.cancelMembership(orderId, {userId: 'p1', role: 'family'});
assert.equal(cancel.status, 409); assert.match(cancel.error, /can’t be canceled online/);
assert.equal(sub().cancel_at, t.end, 'nothing changed');
const invoice = () => ({id: 'in_a' + ++ev, billing_reason: 'subscription_cycle', amount_paid: 18000, parent: {subscription_details: {subscription: 'sub_a1'}}});
for (let i = 2; i <= 11; i++) assert.equal((await deliver('invoice.paid', invoice())).body.outcome, `installment-${i}`);
assert.equal(order().term_end, lib.paidThroughAfter(today, 11));
assert.equal((await deliver('invoice.paid', invoice())).body.outcome, 'installment-12');
assert.equal(sub().payments_made, 12); assert.equal(sub().payments_total, 12);
assert.equal(order().term_end, t.end, 'on the roster through the agreement’s last day, not past it');
w = await deliver('customer.subscription.deleted', {id: 'sub_a1', status: 'canceled', cancellation_details: {reason: 'cancellation_requested'}});
assert.equal(w.body.outcome, 'subscription-completed'); assert.equal(sub().status, 'completed'); assert.equal(order().term_end, t.end);

// --- Stripe down at the first payment: the daily job sets the end later, once ---
sqlite.prepare('INSERT INTO family_accounts VALUES (?,?,?,?,?)').run('p3', 'kim@example.test', JSON.stringify({parentName: 'Kim Example', phone: '', wrestlers: [
  {id: 'w3', name: 'Lee', grade: '9', usawNumber: 'TEST-9999', usawExpires: '2099-12-31'}]}), 1, today);
actor = {id: 'p3', email: 'kim@example.test'};
r = await post({wrestlerId: 'w3', signer: 'Kim Example'});
assert.equal(r.status, 200);
const second = r.body.orderId, secondSession = sqlite.prepare('SELECT stripe_session_id s FROM orders WHERE id=?').get(second).s;
stripe.fail = true;
w = await deliver('checkout.session.completed', {id: secondSession, mode: 'subscription', client_reference_id: second, metadata: {order_id: second}, amount_total: 18000, currency: 'usd', livemode: false, payment_status: 'paid', subscription: 'sub_a2'});
assert.equal(w.body.outcome, 'paid', 'the payment is recorded even if Stripe can’t be told the end yet');
const sub2 = () => sqlite.prepare('SELECT * FROM subscriptions WHERE order_id=?').get(second);
assert.equal(sub2().payments_total, 12); assert.equal(sub2().cancel_at, null);
assert.deepEqual({...(await lib.setAnnualEnds())}, {checked: 1, set: 0}, 'still down: tried again tomorrow');
stripe.fail = false;
assert.deepEqual({...(await lib.setAnnualEnds())}, {checked: 1, set: 1});
assert.equal(sub2().cancel_at, t.end); assert.equal(stripe.updates.at(-1).opts.idempotencyKey, `annual-end-${second}-${t.end}`);
assert.deepEqual({...(await lib.setAnnualEnds())}, {checked: 0, set: 0}, 'nothing left to set');

// --- Month-to-month is unchanged: no 12-payment total and nothing set at Stripe ---
assert.equal(sqlite.prepare("SELECT count(*) n FROM subscriptions WHERE payments_total IS NULL").get().n, 0);

console.log('Annual membership tests passed: test mode only, commitment box and signature, the signed agreement kept and shown, 12 payments, the end set at Stripe (and retried), no online cancel, completed on its last day.');
