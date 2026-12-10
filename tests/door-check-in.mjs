// Issue #473 (Justin, Dec 3: wrestlers sign in on an iPad at the door): the owner sets an iPad up and turns it off; the
// iPad checks wrestlers in under the roster's own rules. Since #479 (the same day: "rather using a camera ... just have the
// athlete type their name in and list their full name") it is name only, and the list shows full names and grades of
// wrestlers on today's roster, and nothing else.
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
const env = {DB};
let actor = {owner: true, id: 'owner-id'}, limited = false;
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const module = {exports: {}}; cache.set(file, module.exports);
  vm.runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText,
    {module, exports: module.exports, crypto, btoa, TextEncoder, Uint8Array, Intl, Date, URL, URLSearchParams, Response, Request, Headers, JSON, Math, Number, String, Array, Set, Map, Object, console,
      require(name) {
        if (name === 'cloudflare:workers') return {env};
        if (name.endsWith('/account-auth')) return {appOrigin: () => 'https://swa.test', securityHeaders: () => new Headers({'Cache-Control': 'private, no-store'}),
          ownerIdentity: async () => ({owner: actor.owner ? {userId: actor.id} : null, headers: new Headers()}),
          verifiedAccount: async () => ({user: actor.id ? {id: actor.id, email: actor.id + '@example.test', email_confirmed_at: 'y'} : null, headers: new Headers()}),
          sameOrigin: r => r.headers.get('origin') === new URL(r.url).origin, accountReply: (b, s = 200, h) => Response.json(b, {status: s, headers: h})};
        if (name.endsWith('/rate-limit')) return {rateLimited: async () => limited};
        if (name.endsWith('/access-control')) return {accountRole: async () => ({role: 'family', staff: null})};
        if (name.endsWith('/stripe-test')) return {storedStripeKeyFor: async () => null, stripeClientFor: () => null, stripeMode: () => 'test'};
        if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name + '.ts'));
        throw Error('unexpected import ' + name);
      }});
  return module.exports;
}

// ---------- Today's academy: one practice, three wrestlers ----------
const ny = k => new Date(Date.now() + k * 86400000).toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
const today = ny(0);
const all = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => ({day, start: '18:00', end: '19:30'}));
sqlite.prepare("INSERT INTO academy_state VALUES ('academy',?,1,'o','x')").run(JSON.stringify({programNamingVersion: 2,
  programs: [{id: 'Intermediate', name: 'SWA Intermediate', priceCents: 20000, walkInPriceCents: 4000}],
  seasons: [{program: 'Intermediate', start: ny(-30), end: ny(60), weekly: all, excludedDates: []}], events: []}));
const fam = (u, wrestlers) => sqlite.prepare('INSERT OR REPLACE INTO family_accounts VALUES (?,?,?,?,?)').run(u, u + '@example.test', JSON.stringify({parentName: 'Parent ' + u, phone: '555-0100', wrestlers}), 1, 'x');
fam('p1', [{id: 'w1', name: 'Sam Rivera', grade: '8', usawNumber: 'AB1234', usawExpires: '2099-12-31'}, {id: 'w2', name: 'Riley Rivera', grade: 'K', usawNumber: 'AB1235', usawExpires: '2099-12-31'}]);
fam('p2', [{id: 'w3', name: 'Samira Óneal', grade: '7', usawNumber: 'AB1236', usawExpires: '2099-12-31'}]);
const verify = (u, w, number) => sqlite.prepare("INSERT OR REPLACE INTO usaw_reviews(user_id,wrestler_id,number,expires,status,note,reviewed_by,reviewed_at) VALUES (?,?,?,'2099-12-31','valid','','owner-id','x')").run(u, w, number);
verify('p1', 'w1', 'AB1234');   // Sam: verified card. Samira's card is not verified yet. Riley is not registered today.
fam('p3', [{id: 'w9', name: 'Pat Kim', grade: '9', usawNumber: 'AB1239', usawExpires: '2099-12-31'}]); verify('p3', 'w9', 'AB1239');

const door = load(path.resolve('app/api/door/route.ts'));
const payments = load(path.resolve('app/api/payments/route.ts'));
const lib = load(path.resolve('lib/door.ts'));
const O = 'https://a.test';
let cookie = '';
const call = async (method, body, {origin = O, query = '', jar = cookie} = {}) => {
  const headers = {'content-type': 'application/json', origin}; if (jar) headers.cookie = jar;
  const r = await door[method](new Request(O + '/api/door' + query, method === 'GET' ? {headers: jar ? {cookie: jar} : {}} : {method, headers, body: JSON.stringify(body)}));
  return {status: r.status, body: await r.json(), setCookie: r.headers.get('set-cookie')};
};
const as = who => { actor = who === 'owner' ? {owner: true, id: 'owner-id'} : who === 'nobody' ? {owner: false, id: null} : {owner: false, id: who}; };
as('owner');
// Sam and Samira have paid walk-ins today.
for (const [userId, wrestlerId] of [['p1', 'w1'], ['p2', 'w3']]) assert.equal((await payments.POST(new Request(O + '/x', {method: 'POST', headers: {'content-type': 'application/json', origin: O},
  body: JSON.stringify({action: 'record', userId, wrestlerId, kind: 'walkin', program: 'Intermediate', date: today, practiceId: `Intermediate:${today}:18:00`, method: 'cash'})}))).status, 200);

// ---------- Nobody: not set up ----------
as('nobody');
let r = await call('GET');
assert.equal(r.status, 403); assert.equal(r.body.mode, 'none');
assert.equal((await call('POST', {action: 'search', q: 'sam'})).status, 403, 'no device key: no search');
assert.equal((await call('POST', {action: 'enable'})).status, 403, 'only the owner sets an iPad up');

// ---------- The owner sets this iPad up ----------
as('owner');
r = await call('GET');
assert.equal(r.body.mode, 'manage'); assert.deepEqual(r.body.devices, []); assert.equal(r.body.thisDevice, null);
assert.equal((await call('POST', {action: 'enable', name: 'Front door'}, {origin: 'https://evil.test'})).status, 403, 'same origin only');
r = await call('POST', {action: 'enable', name: '  Front   door  '});
assert.equal(r.status, 200); assert.equal(r.body.device.name, 'Front door');
const m = r.setCookie.match(/^__Host-swa-door=([0-9a-f]{64}); Path=\/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict$/);
assert.ok(m, 'an HttpOnly, Secure, SameSite=Strict device key for 400 days: ' + r.setCookie);
const token = m[1], deviceId = r.body.device.id;
const stored = sqlite.prepare('SELECT * FROM door_devices').all();
assert.equal(stored.length, 1); assert.notEqual(stored[0].token_hash, token, 'only the hash is kept'); assert.match(stored[0].token_hash, /^[0-9a-f]{64}$/);
assert.deepEqual(sqlite.prepare("SELECT action,target FROM security_events WHERE action LIKE 'door_%'").all().map(e => e.action), ['door_checkin_enabled']);
cookie = '__Host-swa-door=' + token;
// The owner on this iPad sees the check-in screen, or the setup screen with ?manage=1.
assert.equal((await call('GET')).body.mode, 'kiosk');
r = await call('GET', null, {query: '?manage=1'});
assert.equal(r.body.mode, 'manage'); assert.equal(r.body.thisDevice, deviceId);

// ---------- The check-in iPad, nobody signed in ----------
as('nobody');
r = await call('GET');
assert.equal(r.body.mode, 'kiosk'); assert.equal(r.body.device.name, 'Front door'); assert.equal(r.body.today, today);
assert.match(r.setCookie, /^__Host-swa-door=[0-9a-f]{64};/, 'using the iPad renews its key');
assert.equal((await call('GET', null, {jar: '__Host-swa-door=' + 'f'.repeat(64)})).status, 403, 'a made-up key is nobody');

// Search: today's roster only, 2 letters at least, first name and last initial, nothing about the family.
assert.deepEqual((await call('POST', {action: 'search', q: 's'})).body.matches, []);
r = await call('POST', {action: 'search', q: 'sa'});
assert.deepEqual(r.body.matches.map(x => x.label), ['Sam Rivera', 'Samira Óneal'], 'full names (#479); Riley is not on today’s roster');
assert.deepEqual(Object.keys(r.body.matches[0]).sort(), ['checkedIn', 'grade', 'label', 'sessions', 'userId', 'wrestlerId']);
assert.deepEqual(r.body.matches[0].sessions, ['SWA Intermediate 6:00 PM'], 'the program and time they are checking in to (#479)');
assert.equal(r.body.matches[0].grade, 'Grade 8');
const text = JSON.stringify(r.body);
for (const secret of ['@', '555', 'Parent', 'AB1234', 'Riley']) assert.ok(!text.includes(secret), 'the iPad never sees ' + secret);
assert.deepEqual((await call('POST', {action: 'search', q: 'riv'})).body.matches.map(x => x.label), ['Sam Rivera'], 'last names match too');
assert.deepEqual((await call('POST', {action: 'search', q: 'oneal'})).body.matches.map(x => x.label), ['Samira Óneal'], 'accents do not matter');
assert.deepEqual((await call('POST', {action: 'search', q: 'sam riv'})).body.matches.map(x => x.label), ['Sam Rivera']);
assert.deepEqual((await call('POST', {action: 'search', q: 'zz'})).body.matches, []);

// Check in by name.
const sam = {userId: 'p1', wrestlerId: 'w1'};
r = await call('POST', {action: 'checkin', ...sam});
assert.deepEqual([r.body.result, r.body.name, r.body.session], ['in', 'Sam', 'SWA Intermediate 6:00 PM']);
const row = sqlite.prepare('SELECT * FROM attendance WHERE user_id=? AND wrestler_id=?').get('p1', 'w1');
assert.equal(row.checked_in_by, 'door:' + deviceId, 'recorded as checked in by this iPad'); assert.equal(row.session_date, today);
r = await call('POST', {action: 'checkin', ...sam});
assert.equal(r.body.result, 'already'); assert.equal(r.body.at, row.checked_in_at);
assert.equal((await call('POST', {action: 'search', q: 'sam r'})).body.matches[0].checkedIn, true);
assert.ok(sqlite.prepare('SELECT last_used_at FROM door_devices WHERE id=?').get(deviceId).last_used_at, 'last use is kept for the owner');

// Held back: Samira's card is not verified. She is told to see a coach, with the reason, and is not checked in.
r = await call('POST', {action: 'checkin', userId: 'p2', wrestlerId: 'w3'});
assert.equal(r.body.result, 'blocked'); assert.equal(r.body.name, 'Samira');
assert.equal(r.body.message, 'Please see a coach before you go on the mat: your USA Wrestling card needs attention.');
assert.equal(sqlite.prepare('SELECT count(*) AS n FROM attendance WHERE wrestler_id=?').get('w3').n, 0);
// Not on today's roster, or made up.
assert.equal((await call('POST', {action: 'checkin', userId: 'p1', wrestlerId: 'w2'})).body.result, 'not-today');
assert.equal((await call('POST', {action: 'checkin', userId: 'p9', wrestlerId: 'w9'})).body.result, 'not-today');
assert.equal((await call('POST', {action: 'checkin', userId: '', wrestlerId: 'w1'})).body.result, 'not-today');

// Once her card is verified, Samira checks in by name. The door has no pass scan any more (#479).
verify('p2', 'w3', 'AB1236');
r = await call('POST', {action: 'checkin', userId: 'p2', wrestlerId: 'w3'});
assert.deepEqual([r.body.result, r.body.name], ['in', 'Samira']);
assert.equal((await call('POST', {action: 'scan', code: 'SWA1:' + 'x'.repeat(32)})).status, 400, 'no pass scan at the door');

// Cash first (#481): Pat booked today's walk-in to pay cash at the academy. The iPad sends him to a coach to pay; once
// the coach taps Cash received, he checks in at the iPad.
const rosterApi = load(path.resolve('app/api/roster/route.ts'));
const post = async (route, body) => { const res = await route.POST(new Request(O + '/x', {method: 'POST', headers: {'content-type': 'application/json', origin: O}, body: JSON.stringify(body)})); return {status: res.status, body: await res.json()}; };
as('p3');
// (A booking to pay cash made before families lost the cash option online, issue #482.)
const patBooked = await load(path.resolve('lib/cash-bookings.ts')).bookCash({id: 'p3', email: 'p3@example.test'}, {action: 'book', source: 'membership', plan: 'walkin', wrestlerId: 'w9', program: 'Intermediate', date: today, practiceId: `Intermediate:${today}:18:00`});
assert.equal(patBooked.status, 200, JSON.stringify(patBooked));
const patBooking = {body: {booking: patBooked.booking}};
as('nobody');
r = await call('POST', {action: 'checkin', userId: 'p3', wrestlerId: 'w9'});
assert.deepEqual([r.body.result, r.body.name, r.body.session], ['pay-first', 'Pat', 'SWA Intermediate 6:00 PM']);
assert.equal(r.body.message, 'Please pay $40.00 cash at the academy, then check in.');
assert.equal(sqlite.prepare("SELECT count(*) AS n FROM attendance WHERE wrestler_id='w9'").get().n, 0, 'not checked in while cash is due');
as('owner');
assert.equal((await post(rosterApi, {action: 'cash', date: today, bookingId: patBooking.body.booking.id})).status, 200, 'the coach takes the cash');
as('nobody');
r = await call('POST', {action: 'checkin', userId: 'p3', wrestlerId: 'w9'});
assert.deepEqual([r.body.result, r.body.name], ['in', 'Pat'], 'paid: in at the iPad');
// Busy iPad: rate limits answer kindly.
limited = true;
assert.equal((await call('POST', {action: 'search', q: 'sam'})).status, 429);
assert.equal((await call('POST', {action: 'checkin', ...sam})).status, 429);
limited = false;
// A check-in iPad cannot set itself up again or turn iPads off.
assert.equal((await call('POST', {action: 'disable', id: deviceId})).status, 403);

// ---------- The owner turns it off ----------
as('owner');
r = await call('POST', {action: 'disable', id: deviceId});
assert.equal(r.status, 200); assert.deepEqual(r.body.devices, []);
assert.equal(r.setCookie, '__Host-swa-door=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict', 'turned off from this iPad: its key is cleared too');
assert.equal((await call('POST', {action: 'disable', id: deviceId})).status, 404);
assert.deepEqual(sqlite.prepare("SELECT action FROM security_events WHERE action LIKE 'door_%' ORDER BY created_at,rowid").all().map(e => e.action), ['door_checkin_enabled', 'door_checkin_disabled']);
as('nobody');
assert.equal((await call('GET')).status, 403, 'off at once');
assert.equal((await call('POST', {action: 'checkin', ...sam})).status, 403);
// Setting up again replaces this iPad's old key.
as('owner');
r = await call('POST', {action: 'enable'});
assert.equal(r.body.device.name, 'Door iPad', 'a name is optional');

// ---------- Names ----------
assert.equal(lib.firstName('Sam Rivera'), 'Sam'); assert.equal(lib.shortName, undefined, 'no first-name-and-initial list any more');
assert.equal(lib.nameMatches('Mary-Kate O’Neil', 'kate'), true); assert.equal(lib.nameMatches('Mary-Kate O’Neil', 'neil'), true);
assert.equal(lib.nameMatches('Sam Rivera', 'am'), false, 'from the start of a name only');
assert.equal(lib.cleanDeviceName('x'.repeat(80)).length, 60);

// ---------- The pages ----------
const page = readFileSync('app/door/screen.html', 'utf8');
assert.doesNotMatch(page, /getUserMedia|jsqr|<video/i, 'no camera on the check-in screen (#479)');
assert.match(page, /esc\(\[m\.grade,\.\.\.\(m\.sessions\|\|\[\]\),m\.checkedIn\?'Checked in ✓':''\]\.filter\(Boolean\)\.join\(' · '\)\)/, 'each name shows its program and time');
assert.match(page, /<h2>Type your name<\/h2><p class="sub">Then tap your name in the list\.<\/p>/);
assert.match(page, /<input id="name" type="text" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false"/);
assert.doesNotMatch(page, /parentName|phone|email|allergies/i, 'the check-in screen never draws family details');
assert.match(readFileSync('lib/page-chrome.ts', 'utf8'), /const SKIP = new Set\(\['\/', '\/scholarship-agreement', '\/annual-agreement', '\/waiver-copy', '\/door'\]\);/, 'no menu on the check-in screen');
assert.match(readFileSync('app/roster/screen.html', 'utf8'), /<a href="\/door" id="doorLink" class="quiet" hidden>Door check-in iPad<\/a>/);
assert.match(readFileSync('app/roster/screen.html', 'utf8'), /\$\('doorLink'\)\.hidden=data\.role!=='owner'/, 'the link is for the owner');
const pass = readFileSync('app/pass/screen.html', 'utf8');
assert.match(pass, /data-print="\$\{esc\(p\.wrestlerId\)\}">Print this pass<\/button>/);
assert.match(pass, /@media print\{body \*\{visibility:hidden\}html body \.pass\.printing,html body \.pass\.printing \*\{visibility:visible\}/, 'prints just that pass');

console.log('Passed: door check-in: the owner sets an iPad up and turns it off; the iPad checks wrestlers in by name under the roster’s rules, showing only the full names on today’s roster.');
