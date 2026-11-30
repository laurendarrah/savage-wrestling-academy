// Issue #427 (Justin's decision of Nov 30): a progress bar on every registration step's page (the family page, the
// waiver, the Parent Consent Form and Choose training) showing what is done and what is left, and "All steps complete —
// you're ready to train!" once everything is done, until the wrestler's first booked practice has passed. Runs
// lib/setup-progress.ts and GET /api/family?progress=1 against a database built from every migration, with the
// Supabase stand-in from tests/accounts.mjs, then the page script public/setup-progress.js in a sandbox. Everyone
// below is a made-up example.test family.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {load, request, sqlite, users} from './accounts.mjs';

const read = f => readFileSync(f, 'utf8');
const {setupProgress} = load('lib/setup-progress.ts');
const family = load('app/api/family/route.ts'), waiverApi = load('app/api/waiver/route.ts'), ownerApi = load('app/api/waivers/route.ts');
const reply = async r => ({status: r.status, body: await r.json()});
const now = new Date().toISOString();
const ny = k => new Date(Date.now() + k * 864e5).toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
const today = ny(0);
const TEXT = 'Test text for the automated check only. It is not a real document and is never shown to families. '.repeat(3);
const strokes = [[[0.1, 0.5], [0.3, 0.4], [0.5, 0.6]]];

users.pat = {id: 'pat-uuid', email: 'pat@example.test', email_confirmed_at: '2026-10-15'};
// Through JSON, so arrays made inside the module's sandbox compare as plain arrays.
const progress = async () => JSON.parse(JSON.stringify(await setupProgress('pat-uuid', today)));
const keys = p => p.steps.map(s => s.key + (s.done ? '✓' : ''));
const save = data => sqlite.prepare('INSERT OR REPLACE INTO family_accounts(user_id,email,payload,revision,updated_at) VALUES (?,?,?,1,?)')
  .run('pat-uuid', 'pat@example.test', JSON.stringify(data), now);

// ---------- A new account: nothing done, and no document steps while none is published ----------
let p = await progress();
assert.deepEqual(keys(p), ['details', 'wrestler', 'training']);
assert.equal(p.done, 0); assert.equal(p.total, 3); assert.equal(p.complete, false); assert.equal(p.show, true);
assert.equal(p.next.key, 'details');
assert.deepEqual(p.steps.map(s => s.href), ['/family#editor', '/family#editor', '/register']);

// The API answers the signed-in family only.
assert.equal((await family.GET(request('/api/family?progress=1'))).status, 401);
const api = await reply(await family.GET(request('/api/family?progress=1', 'GET', null, 'pat')));
assert.equal(api.status, 200); assert.deepEqual(api.body.steps.map(s => s.key), ['details', 'wrestler', 'training']);
assert.equal(api.body.data, undefined, 'the progress answer holds no profile');

// ---------- Details, then a wrestler with a card ----------
const kid = {id: 'p1', name: 'Pat Junior', grade: '5', usawNumber: 'AB1234', usawExpires: '2099-12-31'};
save({parentName: 'Pat Parent', phone: '555-0142', wrestlers: []});
assert.deepEqual(keys(await progress()), ['details✓', 'wrestler', 'training']);
save({parentName: 'Pat Parent', phone: '555-0142', wrestlers: [{...kid, usawExpires: ny(-1)}]});
assert.deepEqual(keys(await progress()), ['details✓', 'wrestler', 'training'], 'an expired card is not done');
save({parentName: 'Pat Parent', phone: '555-0142', wrestlers: [{...kid, usawNumber: ''}]});
assert.deepEqual(keys(await progress()), ['details✓', 'wrestler', 'training'], 'a missing card is not done');
save({parentName: 'Pat Parent', phone: '555-0142', wrestlers: [kid]});
assert.deepEqual(keys(await progress()), ['details✓', 'wrestler✓', 'training']);
// A card the USA Wrestling lookup could not find is not done (#202), and the owner's "valid" review settles it.
sqlite.prepare("INSERT INTO usaw_lookups(user_id,wrestler_id,number,expires,season,status,outcome,checked_at) VALUES ('pat-uuid','p1','AB1234','2099-12-31','2026-27','not_found','not_found',?)").run(now);
assert.deepEqual(keys(await progress()), ['details✓', 'wrestler', 'training'], 'a flagged card is not done');
sqlite.prepare("INSERT INTO usaw_reviews(user_id,wrestler_id,number,expires,status,note,reviewed_by,reviewed_at) VALUES ('pat-uuid','p1','AB1234','2099-12-31','valid','','owner',?)").run(now);
assert.deepEqual(keys(await progress()), ['details✓', 'wrestler✓', 'training'], 'a card the owner verified is done');
sqlite.prepare("DELETE FROM usaw_lookups WHERE user_id='pat-uuid'").run();

// ---------- The waiver and the Parent Consent Form count once published ----------
assert.equal((await reply(await ownerApi.POST(request('/api/waivers', 'POST', {action: 'publish', title: 'Participation waiver', body: TEXT}, 'owner')))).status, 200);
assert.equal((await reply(await ownerApi.POST(request('/api/waivers', 'POST', {action: 'publish', kind: 'parent_consent', title: 'Parent Consent Form', body: TEXT}, 'owner')))).status, 200);
p = await progress();
assert.deepEqual(keys(p), ['details✓', 'wrestler✓', 'waiver', 'consent', 'training']);
assert.equal(p.next.key, 'waiver'); assert.equal(p.next.href, '/waiver');
const version = kind => sqlite.prepare('SELECT id FROM waiver_versions WHERE kind=? AND retired_at IS NULL').get(kind).id;
const sign = kind => waiverApi.POST(request('/api/waiver', 'POST', {kind, versionId: version(kind), wrestlerId: 'p1', signer: 'Pat Parent', accepted: true, electronicConsent: true, signature: {method: 'drawn', strokes}}, 'pat')).then(reply);
assert.equal((await sign('waiver')).status, 200);
assert.deepEqual(keys(await progress()), ['details✓', 'wrestler✓', 'waiver✓', 'consent', 'training']);
assert.equal((await sign('parent_consent')).status, 200);
p = await progress();
assert.deepEqual(keys(p), ['details✓', 'wrestler✓', 'waiver✓', 'consent✓', 'training']);
assert.equal(p.next.key, 'training'); assert.equal(p.complete, false);

// A second wrestler with nothing signed takes the documents back to "to do".
save({parentName: 'Pat Parent', phone: '555-0142', wrestlers: [kid, {...kid, id: 'p2', name: 'Sam Junior'}]});
assert.deepEqual(keys(await progress()), ['details✓', 'wrestler✓', 'waiver', 'consent', 'training'], 'nothing is signed for the second wrestler');
save({parentName: 'Pat Parent', phone: '555-0142', wrestlers: [kid]});

// ---------- Choose training, then the complete message until the first practice has passed ----------
const cash = (id, date, status = 'due') => sqlite.prepare(`INSERT INTO cash_bookings(id,user_id,email,wrestler_id,wrestler_name,kind,program,item_id,item_label,session_date,start_time,end_time,base_cents,discount_cents,amount_cents,pricing,dedupe_key,status,created_at,updated_at)
  VALUES (?,'pat-uuid','pat@example.test','p1','Pat Junior','walkin','Elementary','walkin','Walk-in practice',?,'17:30','19:00',4000,0,4000,'{}',?,?,?,?)`).run(id, date, id, status, now, now);
cash('c-future', ny(3));
p = await progress();
assert.equal(p.complete, true); assert.equal(p.done, 5); assert.equal(p.next, null);
assert.equal(p.show, true, 'complete, and the practice is still ahead');
cash('c-today', today);
assert.equal((await progress()).show, true, 'the practice is today: the message stays through the day');
sqlite.prepare("UPDATE cash_bookings SET status='canceled' WHERE user_id='pat-uuid'").run();
assert.equal((await progress()).complete, false, 'a canceled booking is not training');
cash('c-past', ny(-1), 'paid');
p = await progress();
assert.equal(p.complete, true); assert.equal(p.show, false, 'the first practice has passed: nothing shows');
sqlite.prepare("DELETE FROM cash_bookings WHERE user_id='pat-uuid'").run();

// A paid monthly membership counts from its first day; a check-in ends the message whatever the dates say.
const order = (id, termStart, status = 'paid') => sqlite.prepare(`INSERT INTO orders(id,user_id,email,wrestler_id,wrestler_name,kind,program,item_id,item_label,dates,base_cents,discount_cents,amount_cents,currency,pricing,terms_accepted,status,dedupe_key,livemode,created_at,updated_at,term_start)
  VALUES (?,'pat-uuid','pat@example.test','p1','Pat Junior','monthly','Elementary','monthly','Monthly membership','[]',20000,0,20000,'usd','{}',1,?,?,0,?,?,?)`).run(id, status, id, now, now, termStart);
order('o-open', ny(5), 'pending');
assert.equal((await progress()).complete, false, 'an unpaid order is not training');
order('o-paid', ny(5));
p = await progress();
assert.equal(p.complete, true); assert.equal(p.show, true);
sqlite.prepare("INSERT INTO attendance(id,session_key,session_date,user_id,wrestler_id,wrestler_name,source,checked_in_at,checked_in_by) VALUES ('a1','Elementary:x',?,'pat-uuid','p1','Pat Junior','membership',?,'coach')").run(today, now);
assert.equal((await progress()).show, false, 'checked in: the first practice has happened');

// ---------- The page script ----------
const sandbox = {};
vm.runInNewContext(read('public/setup-progress.js'), sandbox);
const SP = sandbox.SetupProgress;
const steps = done => ['details', 'wrestler', 'waiver', 'consent', 'training'].map((key, i) => ({key, title: ['Your details', 'Wrestler and USA Wrestling card', 'Sign the waiver', 'Sign the Parent Consent Form', 'Choose <training>'][i], done: i < done, href: ['/family#editor', '/family#editor', '/waiver', '/consent', '/register'][i]}));
let html = SP.html({steps: steps(2), show: true}, '/waiver');
assert.match(html, /Registration <span class="sp-count">2 of 5 done<\/span>/);
assert.match(html, /role="progressbar"[^>]*aria-valuenow="2"[^>]*aria-valuetext="2 of 5 steps done"><span style="width:40%">/);
assert.equal((html.match(/class="sp-done"/g) || []).length, 2);
assert.match(html, /<li class="sp-current" aria-current="step"><span class="sp-step">/, 'the page you are on is the current step, not a link');
assert.match(html, /<a class="sp-step" href="\/consent">/, 'other steps link to their page');
assert.match(html, /Choose &lt;training&gt;/, 'titles are escaped');
assert.match(html, /— still to do/); assert.match(html, /— done/);
assert.doesNotMatch(html, /All steps complete/);
html = SP.html({steps: steps(5), show: true}, '/register');
assert.match(html, /All steps complete — you’re ready to train!/);
assert.match(html, /width:100%/);
assert.doesNotMatch(html, /sp-current/);
assert.equal(SP.html({steps: steps(5), show: false}, '/register'), '', 'after the first practice nothing is drawn');
assert.equal(SP.html(null, '/register'), '');
const box = {innerHTML: 'x', hidden: false, classList: {on: null, toggle(c, v) { this.on = v; }}};
SP.draw(box, {steps: steps(5), show: true}, '/waiver');
assert.equal(box.hidden, false); assert.equal(box.classList.on, true);
SP.draw(box, {steps: steps(5), show: false}, '/waiver');
assert.equal(box.hidden, true); assert.equal(box.innerHTML, '');

// ---------- Where the bar goes ----------
const waiverPage = read('app/waiver/screen.html'), registerPage = read('app/register/screen.html'), familyPage = read('app/family/screen.html');
for (const [name, page] of [['waiver and consent', waiverPage], ['Choose training', registerPage]]) {
  assert.match(page, /<div id="setupProgress" hidden><\/div>/, name + ' has a place for the bar');
  assert.match(page, /<script src="\/setup-progress.js"><\/script>/, name + ' loads the bar');
  assert.match(page, /SetupProgress\.refresh\(\)/, name + ' redraws the bar after a signature or a booking');
}
assert.match(read('app/consent/route.ts'), /from '\.\.\/waiver\/screen\.html\?raw'/, 'the Parent Consent Form is the waiver page');
assert.match(read('public/setup-progress.js'), /const PAGES = \['\/family', '\/waiver', '\/consent', '\/register'\]/, 'no bar for a coach signing their contract');
// The family page's own "Get set up" card shows the complete message instead of hiding, until the first practice.
assert.match(familyPage, /\$\('start'\)\.hidden=!left&&!progressShow;/);
assert.match(familyPage, /'All steps complete — you’re ready to train!'/);
assert.match(familyPage, /fetch\('\/api\/family\?progress=1'/);
assert.match(familyPage, /loadSchedule\(\);loadProgress\(\);/, 'asked on load');
assert.match(familyPage, /loadNextUp\(\);loadProgress\(\)\}catch\(error\)/, 'and again after saving');

console.log('Passed: registration progress steps (details, card, published documents, training), the complete message until the first practice, the API, the bar script, and its place on each step page.');
