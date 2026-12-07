// Issue #523 (Justin, Dec 7): once the site is live, test-mode payments stop counting. In live mode every Stripe order
// paid or pending in test mode is retired (canceled, marked testRetired) with its subscription; live and offline
// payments are untouched; nothing happens in test mode; and test-mode webhook events are ignored while live.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import path from 'node:path';
import {makeDb} from './fixtures/d1.mjs';

const {sqlite, DB} = makeDb();
const env = {DB, STRIPE_MODE: undefined};
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const module = {exports: {}}; cache.set(file, module.exports);
  vm.runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText,
    {module, exports: module.exports, crypto, Intl, Date, JSON, Math, Number, String, Array, Set, Map, Object, Promise, console,
      require(name) {
        if (name === 'cloudflare:workers') return {env};
        if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name + '.ts'));
        throw Error('unexpected import ' + name);
      }});
  return module.exports;
}

// A row with every NOT NULL column filled, then the given values.
function insert(table, values) {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all();
  const row = {};
  for (const c of cols) if (c.notnull && c.dflt_value === null) row[c.name] = c.type.toUpperCase().includes('INT') ? 0 : 'x';
  Object.assign(row, values);
  const keys = Object.keys(row);
  sqlite.prepare(`INSERT INTO ${table}(${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map(k => row[k]));
}
const order = (id, o) => insert('orders', {id, user_id: 'u1', email: 'pat@example.test', wrestler_id: 'w1', wrestler_name: 'Sam Example', kind: 'monthly', program: 'Intermediate',
  item_id: 'Intermediate', item_label: 'SWA Intermediate: monthly membership', dates: '[]', base_cents: 20000, discount_cents: 0, amount_cents: 20000, currency: 'usd',
  pricing: '{"method":"card"}', terms_accepted: '{}', dedupe_key: 'k-' + id, created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:00:00Z', ...o});
order('test-paid', {status: 'paid', livemode: 0, source: 'stripe'});
order('test-pending', {status: 'pending', livemode: 0, source: 'stripe', kind: 'walkin'});
order('test-refunded', {status: 'refunded', livemode: 0, source: 'stripe', kind: 'walkin'});
order('live-paid', {status: 'paid', livemode: 1, source: 'stripe'});
order('offline-paid', {status: 'paid', livemode: 0, source: 'offline', kind: 'walkin'});
insert('subscriptions', {order_id: 'test-paid', stripe_subscription_id: 'sub_test', status: 'active', payments_made: 1, payments_total: null, term_start: '2026-12-01', term_end: '2027-01-01', paid_through: '2027-01-01', cancel_at: null, updated_at: 'x'});
insert('subscriptions', {order_id: 'live-paid', stripe_subscription_id: 'sub_live', status: 'active', payments_made: 1, payments_total: null, term_start: '2026-12-01', term_end: '2027-01-01', paid_through: '2027-01-01', cancel_at: null, updated_at: 'x'});
const status = id => sqlite.prepare('SELECT status FROM orders WHERE id=?').get(id).status;
const sub = id => sqlite.prepare('SELECT status FROM subscriptions WHERE order_id=?').get(id).status;

const {retireTestOrders, retireTestOrdersOnce} = load('lib/test-orders.ts');
// Test mode: nothing changes.
assert.deepEqual({...(await retireTestOrders('2026-12-07'))}, {retired: 0});
await retireTestOrdersOnce();
assert.equal(status('test-paid'), 'paid'); assert.equal(sub('test-paid'), 'active');

// Live mode: the test-mode paid and pending orders stop counting, with the subscription; the rest stay as they were.
env.STRIPE_MODE = 'live';
assert.deepEqual({...(await retireTestOrders('2026-12-07'))}, {retired: 2});
assert.equal(status('test-paid'), 'canceled'); assert.equal(status('test-pending'), 'canceled'); assert.equal(sub('test-paid'), 'canceled');
assert.equal(JSON.parse(sqlite.prepare("SELECT pricing FROM orders WHERE id='test-paid'").get().pricing).testRetired, '2026-12-07', 'marked, not deleted');
assert.equal(JSON.parse(sqlite.prepare("SELECT pricing FROM orders WHERE id='test-paid'").get().pricing).method, 'card', 'the rest of the record is kept');
assert.equal(status('test-refunded'), 'refunded'); assert.equal(status('live-paid'), 'paid'); assert.equal(sub('live-paid'), 'active'); assert.equal(status('offline-paid'), 'paid');
assert.equal(sqlite.prepare("SELECT count(*) AS n FROM security_events WHERE action='test_orders_retired'").get().n, 1);
// Again: nothing left to do, and no second log line.
assert.deepEqual({...(await retireTestOrders('2026-12-08'))}, {retired: 0});
assert.equal(sqlite.prepare("SELECT count(*) AS n FROM security_events WHERE action='test_orders_retired'").get().n, 1);
// The dedupe key is free again: the same wrestler can sign up for real.
assert.equal(sqlite.prepare("SELECT count(*) AS n FROM orders WHERE dedupe_key='k-test-paid' AND status IN ('pending','paid')").get().n, 0);

// Wired in: before the first answer of each Worker start, and in the daily job.
const worker = readFileSync('build/worker.ts', 'utf8');
assert.match(worker, /await retireTestOrdersOnce\(\)\.catch\([\s\S]*?\);\n\s*let response = await handler\.fetch\(request, env, ctx\);/);
assert.match(worker, /retireTestOrdersOnce\(\)\.catch\(failed\("retire-test-orders"\)\)/);
// The webhook ignores test-mode events while live, after the signature and mode checks.
const hook = readFileSync('app/api/stripe-webhook/route.ts', 'utf8');
assert.match(hook, /if \(Boolean\(event\?\.livemode\) !== \(signedMode === 'live'\)\)[^\n]*\n[\s\S]*?if \(stripeMode\(\) === 'live' && signedMode === 'test'\) return Response\.json\(\{received: true, outcome: 'ignored:test-mode-while-live', duplicate: false\}\);\n  try \{\n    const result = await applyStripeEvent\(event\);/);

console.log('Passed: in live mode, test-mode paid and pending card orders (and their subscriptions) stop counting, marked and kept; live, offline and refunded ones are untouched; nothing changes in test mode; it runs at start and daily; test-mode webhook events are ignored while live.');
