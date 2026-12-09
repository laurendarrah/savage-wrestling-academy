// Issue #487 (Justin, Dec 3: "Exclusive Members-Only Opportunities"): a camp or event can be marked Members only. Only a
// wrestler with an active membership can book it, online or recorded by the owner; everyone else is told it is for members.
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
const ev = (id, membersOnly) => ({id, name: id === 'mo' ? 'Guest clinician' : 'Open clinic', type: 'Clinic', dates: [ny(7)], price: 50, slots: 20, ...(membersOnly ? {membersOnly: true} : {})});
sqlite.prepare("INSERT INTO academy_state VALUES ('academy',?,1,'o','x')").run(JSON.stringify({programNamingVersion: 2,
  programs: [{id: 'Intermediate', name: 'SWA Intermediate', priceCents: 20000, walkInPriceCents: 4000}],
  seasons: [{program: 'Intermediate', start: ny(-30), end: ny(60), weekly: all, excludedDates: []}], events: [ev('mo', true), ev('open', false)]}));
const card = {usawNumber: 'TEST-1234', usawExpires: '2099-12-31'};
for (const [u, w, name] of [['p1', 'w1', 'Ryan Example'], ['p2', 'w2', 'Kim Example']]) {
  sqlite.prepare('INSERT INTO family_accounts VALUES (?,?,?,?,?)').run(u, u + '@example.test', JSON.stringify({parentName: 'Parent ' + u, phone: '555-0100', wrestlers: [{id: w, name, grade: '8', ...card}]}), 1, 'x');
  sqlite.prepare("INSERT INTO usaw_reviews VALUES (?,?,?,?,?,?,?,?)").run(u, w, 'TEST-1234', '2099-12-31', 'valid', '', 'owner-id', 'x');
}
// p1 is a member; p2 is not.
sqlite.prepare(`INSERT INTO orders(id,user_id,email,wrestler_id,wrestler_name,kind,program,item_id,item_label,dates,base_cents,discount_cents,amount_cents,currency,pricing,terms_accepted,status,dedupe_key,livemode,created_at,updated_at,paid_at,term_start,term_end,source)
  VALUES ('member1','p1','p1@example.test','w1','Ryan Example','monthly','Intermediate','Intermediate','Membership','[]',20000,0,20000,'usd','{"commitment":{"months":12}}','{}','paid','m1',0,'x','x',?,?,?,'stripe')`).run(ny(-5) + 'T12:00:00Z', ny(-5), ny(300));

const reviewApi = load('app/api/booking-review/route.ts'), payApi = load('app/api/payments/route.ts');
const publicSchedule = load('lib/public-schedule.ts');
const O = 'https://swa.test';
const send = async (route, url, body) => { const r = await route.POST(new Request(O + url, {method: 'POST', headers: {'content-type': 'application/json', origin: O}, body: JSON.stringify(body)})); return {status: r.status, body: await r.json()}; };

// The calendar says so.
const state = JSON.parse(sqlite.prepare("SELECT payload FROM academy_state").get().payload);
const evs = publicSchedule.publicSchedule(state, ny(7).slice(0, 7), today).events;
assert.equal(evs.find(e => e.id === 'mo').membersOnly, true); assert.equal(evs.find(e => e.id === 'open').membersOnly, false);

// A non-member is told it is for members, with nothing to pay or book.
actor = {kind: 'family', id: 'p2'};
let r = await send(reviewApi, '/api/booking-review', {type: 'event', id: 'mo', wrestlerId: 'w2'});
assert.equal(r.status, 403); assert.equal(r.body.error, 'Guest clinician is for SWA annual members only. Kim Example needs an active annual membership to sign up.'); assert.equal(r.body.membersOnly, true);
assert.equal((await send(reviewApi, '/api/booking-review', {type: 'event', id: 'open', wrestlerId: 'w2'})).status, 200, 'an open clinic is fine');
// A member books it (10% member discount for camps and clinics, as before).
actor = {kind: 'family', id: 'p1'};
r = await send(reviewApi, '/api/booking-review', {type: 'event', id: 'mo', wrestlerId: 'w1'});
assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.review.cents, 4500);
// The owner can't record a non-member into it either.
actor = {kind: 'owner', id: 'owner-id'};
r = await send(payApi, '/api/payments', {action: 'record', userId: 'p2', wrestlerId: 'w2', kind: 'event', eventId: 'mo', option: 'full', method: 'cash'});
assert.equal(r.status, 403); assert.match(r.body.error, /for SWA annual members only/);
assert.equal((await send(payApi, '/api/payments', {action: 'record', userId: 'p1', wrestlerId: 'w1', kind: 'event', eventId: 'mo', option: 'full', method: 'cash'})).status, 200, 'a member can be recorded');

// The pages.
const read = f => readFileSync(f, 'utf8');
assert.match(read('app/portal.html'), /<label class="check"><input type="checkbox" name="membersOnly" \$\{e\?\.membersOnly\?'checked':''\}> <span>Members only: only wrestlers with an active membership can sign up<\/span><\/label>/);
assert.match(read('app/portal.html'), /\$\{e\.membersOnly\?'<span class="pill">Members only<\/span>':''\}/);
assert.match(read('app/booking/screen.html'), /\(selected\.membersOnly\?' · Members only':''\)/);
assert.match(read('app/calendar/screen.html'), /e\.membersOnly\?'Members only':''/);

console.log('Passed: members-only camps and events: marked on the calendar and booking page; a non-member is refused online and on Payments; a member books at the member price.');
