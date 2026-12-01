// Issue #437 (Justin's decisions of Dec 1): the owner's Attendance page. For each member, the practices of their program
// attended and missed; a member is expected at every practice of their program while a membership or scholarship
// covers the day, days off don't count, walk-ins and camps are left out, and a practice counts once it is over. The
// period is a semester (the current one by default), all semesters added up, or a month. Runs the real library and API
// against a database built from every migration, with the Supabase stand-in from tests/accounts.mjs. Everyone below is a
// made-up example.test family.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {load, request, sqlite, users} from './accounts.mjs';

const {attendanceReport, semesters} = load('lib/attendance-report.ts');
const payments = load('app/api/payments/route.ts');
const plain = v => JSON.parse(JSON.stringify(v));
const report = async (range, now = '12:00') => plain(await attendanceReport(range, ny(0), now));
const get = (path, who) => payments.GET(request(path, 'GET', null, who)).then(async r => ({status: r.status, body: await r.json()}));
const ny = k => new Date(Date.now() + k * 864e5).toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
const now = new Date().toISOString();
const range = (a, b, skip = []) => { const out = []; for (let k = a; k <= b; k++) if (!skip.includes(k)) out.push(ny(k)); return out; };

// Two programs on one semester (the current one), with a day off three days ago; an older semester for SWA Gray.
const all = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => ({day, start: '18:00', end: '19:30'}));
sqlite.prepare("INSERT OR REPLACE INTO academy_state(id,payload,revision,updated_by,updated_at) VALUES ('academy',?,1,'owner',?)").run(JSON.stringify({programNamingVersion: 2,
  programs: [{id: 'Intermediate', name: 'SWA Intermediate', priceCents: 20000, walkInPriceCents: 4000}, {id: 'Advanced', name: 'SWA Advanced', priceCents: 20000, walkInPriceCents: 4000}],
  seasons: [{program: 'Intermediate', start: ny(-40), end: ny(60), weekly: all, excludedDates: [ny(-3)]}, {program: 'Advanced', start: ny(-40), end: ny(60), weekly: all, excludedDates: [ny(-3)]},
    {program: 'Intermediate', start: ny(-200), end: ny(-120), weekly: all, excludedDates: []}]}), now);

// The Rivera family: Rio has a monthly SWA Gray membership from 10 days ago; Ash has an SWA Black scholarship from 5 days
// ago; Wes only bought a walk-in.
users.rivera = {id: 'rivera-uuid', email: 'rivera@example.test', email_confirmed_at: '2026-10-15'};
sqlite.prepare('INSERT INTO family_accounts(user_id,email,payload,revision,updated_at) VALUES (?,?,?,1,?)').run('rivera-uuid', 'rivera@example.test',
  JSON.stringify({parentName: 'Robin Rivera', phone: '555-0150', wrestlers: [{id: 'rio', name: 'Rio Rivera', grade: '8'}, {id: 'ash', name: 'Ash Rivera', grade: '10'}, {id: 'wes', name: 'Wes Rivera', grade: '9'}]}), now);
const order = (id, wrestler, kind, program, termStart, termEnd, dates = '[]') => sqlite.prepare(`INSERT INTO orders(id,user_id,email,wrestler_id,wrestler_name,kind,program,item_id,item_label,dates,base_cents,discount_cents,amount_cents,currency,pricing,terms_accepted,status,dedupe_key,livemode,created_at,updated_at,term_start,term_end)
  VALUES (?,'rivera-uuid','rivera@example.test',?,?,?,?,?,?,?,20000,0,20000,'usd','{}',1,'paid',?,0,?,?,?,?)`).run(id, wrestler, wrestler, kind, program, kind, kind, dates, id, now, now, termStart, termEnd);
order('m-rio', 'rio', 'monthly', 'Intermediate', ny(-10), ny(20));
order('w-wes', 'wes', 'walkin', 'Intermediate', null, null, JSON.stringify([ny(-2)]));
sqlite.prepare(`INSERT INTO scholarship_awards(id,token_hash,recipient_email,wrestler_name,program,reference_cents,terms_text,status,user_id,wrestler_id,accepted_at,expires_at,created_at,created_by)
  VALUES ('s-ash','h','rivera@example.test','Ash Rivera','Advanced',20000,'Test terms','active','rivera-uuid','ash',?,?,?,'owner')`).run(ny(-5) + 'T15:00:00Z', ny(30), now);
const checkIn = (wrestler, program, day) => sqlite.prepare("INSERT INTO attendance(id,session_key,session_date,user_id,wrestler_id,wrestler_name,source,checked_in_at,checked_in_by) VALUES (?,?,?,'rivera-uuid',?,?,'membership',?,'coach')")
  .run(`a-${wrestler}-${day}`, `practice:${program}:${day}:18:00`, day, wrestler, wrestler, now);
checkIn('rio', 'Intermediate', ny(-9)); checkIn('rio', 'Intermediate', ny(-8));
checkIn('ash', 'Advanced', ny(-4));
checkIn('wes', 'Intermediate', ny(-2));

// ---------- The semesters ----------
const list = plain(semesters({seasons: [{start: ny(-40), end: ny(60)}, {start: ny(-40), end: ny(60)}, {start: ny(-200), end: ny(-120)}, {start: ny(5), end: ny(90)}]}, ny(0)));
assert.deepEqual(list.map(s => [s.start, s.current]), [[ny(-40), true], [ny(-200), false]], 'one per start and end, started by today, newest first');

// ---------- The current semester ----------
let r = await report('current');
assert.equal(r.kind, 'semester'); assert.equal(r.range, 'semester:' + ny(-40)); assert.equal(r.from, ny(-40)); assert.equal(r.to, ny(60));
assert.deepEqual(r.members.map(m => m.name), ['Rio Rivera', 'Ash Rivera'], 'members only (no walk-in), lowest attendance first');
const rio = r.members[0], ash = r.members[1];
assert.deepEqual(rio.practices.map(p => p.date), range(-10, -1, [-3]), 'every SWA Gray practice from the membership start to yesterday, without the day off; today’s is not over');
assert.deepEqual([rio.attended, rio.missed, rio.total, rio.percent], [2, 7, 9, 22]);
assert.deepEqual(rio.practices.filter(p => p.attended).map(p => p.date), [ny(-9), ny(-8)]);
assert.deepEqual(rio.programs, ['Intermediate']);
assert.deepEqual(ash.practices.map(p => p.date), range(-5, -1, [-3]), 'the scholarship from the day it was accepted');
assert.deepEqual([ash.attended, ash.missed, ash.percent], [1, 3, 25]);
assert.deepEqual(r.totals, {attended: 3, missed: 10, total: 13, percent: 23});
assert.deepEqual(r.semesters.map(s => s.start), [ny(-40), ny(-200)]);
// Today's practice counts once it is over.
r = await report('current', '20:00');
assert.equal(r.members.find(m => m.name === 'Rio Rivera').total, 10, 'today’s practice is over at 8 PM');
assert.equal(r.members.find(m => m.name === 'Rio Rivera').practices.at(-1).date, ny(0));

// ---------- All semesters, an older semester and a month ----------
r = await report('all');
assert.equal(r.kind, 'all'); assert.equal(r.from, ny(-200)); assert.equal(r.to, ny(0)); assert.equal(r.label, 'All semesters');
assert.deepEqual(r.totals, {attended: 3, missed: 10, total: 13, percent: 23}, 'no membership in the older semester, so the same practices');
r = await report('semester:' + ny(-200));
assert.equal(r.kind, 'semester'); assert.deepEqual(r.members, [], 'nobody was a member then');
assert.equal(await attendanceReport('semester:2001-01-01', ny(0)), null, 'an unknown semester');
const month = ny(-9).slice(0, 7);
r = await report(month);
assert.equal(r.kind, 'month'); assert.equal(r.from, month + '-01');
assert.deepEqual(r.members.find(m => m.name === 'Rio Rivera').practices.map(p => p.date), range(-10, -1, [-3]).filter(d => d.startsWith(month)));
assert.equal(await attendanceReport('2026-13', ny(0)), null); assert.equal(await attendanceReport('everything', ny(0)), null);

// ---------- The API: owner only; the list without each practice, one member with them ----------
assert.equal((await get('/api/payments?attendance=current', 'alice')).status, 403, 'not for families');
let api = await get('/api/payments?attendance=current', 'owner');
assert.equal(api.status, 200); assert.equal(api.body.members.length, 2);
assert.ok(api.body.members.every(m => !('practices' in m)), 'the list leaves out each practice');
api = await get('/api/payments?attendance=current&wrestler=' + encodeURIComponent('rivera-uuid|rio'), 'owner');
assert.equal(api.body.members.length, 1); assert.equal(api.body.members[0].practices.length, 9);
assert.equal((await get('/api/payments?attendance=current&wrestler=nobody', 'owner')).status, 404);
assert.equal((await get('/api/payments?attendance=bogus', 'owner')).status, 400);

// ---------- The page ----------
const html = readFileSync('app/attendance/screen.html', 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const els = {};
const el = id => els[id] ??= {id, value: '', innerHTML: '', textContent: '', hidden: false, set onchange(f) {}, set oninput(f) {}, set onclick(f) {}};
const ctx = vm.createContext({document: {getElementById: el}, location: {search: '', pathname: '/attendance'}, history: {replaceState() {}}, URLSearchParams, Intl, Date, JSON, encodeURIComponent,
  fetch: async () => ({ok: true, status: 200, json: async () => plain({...(await attendanceReport('current', ny(0), '12:00')), members: (await attendanceReport('current', ny(0), '12:00')).members.map(({practices, ...m}) => m)})})});
vm.runInContext(script, ctx);
await new Promise(r => setTimeout(r, 20));
assert.equal(el('pct').textContent, '23%');
assert.equal(el('pctText').textContent, 'attended · 3 practices of 13 · 10 missed');
assert.match(el('rows').innerHTML, /<strong>Rio Rivera<\/strong><small>Robin Rivera<\/small><\/td><td>SWA Intermediate<\/td><td class="num" data-label="Attended">2<\/td><td class="num" data-label="Missed">7<\/td>/);
assert.match(el('rows').innerHTML, /role="img" aria-label="22% attended: 2 of 9 practices, 7 missed"/, 'the bar says its numbers');
assert.match(el('range').innerHTML, /<optgroup label="Semesters"><option value="semester:[\d-]+">[^<]+ \(current\)<\/option><option value="semester:[\d-]+">[^<]+<\/option><option value="all">All semesters<\/option><\/optgroup><optgroup label="Months">/);
assert.equal((el('range').innerHTML.match(/<option value="\d{4}-\d{2}">/g) || []).length, 12, 'the last twelve months');
el('q').value = 'ash'; vm.runInContext('render()', ctx);
assert.doesNotMatch(el('rows').innerHTML, /Rio Rivera/); assert.match(el('rows').innerHTML, /Ash Rivera/);
el('q').value = 'nobody'; vm.runInContext('render()', ctx);
assert.equal(el('empty').hidden, false); assert.equal(el('empty').textContent, 'No member matches.');

console.log('Passed: attendance for members by semester, all semesters and month: every practice of their program while covered, days off left out, walk-ins left out, a practice counted once over; owner-only API; the page’s figures, bars and filters.');
