// Issue #525 (Justin, Dec 7): one Record a payment slide-out on the roster, the dashboard (which opens it on Payments)
// and Payments. The block between the record-payment markers is the same on both pages, markup, styles and script, so
// the two can't drift apart again; and it works: find a wrestler, choose them, check the price, record.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const pages = ['app/payments/screen.html', 'app/roster/screen.html'].map(f => [f, readFileSync(f, 'utf8')]);
const block = (html, start, end) => { const a = html.indexOf(start), b = html.indexOf(end, a); assert.ok(a >= 0 && b > a, start); return html.slice(a, b + end.length); };
const parts = html => ({
  markup: block(html, '<!-- record-payment:start', '<!-- record-payment:end -->'),
  style: block(html, '/* record-payment:start', '/* record-payment:end */'),
  script: block(html, '// record-payment:start', '// record-payment:end'),
});
const [pay, roster] = pages.map(([, html]) => parts(html));
for (const k of ['markup', 'style', 'script']) assert.equal(roster[k], pay[k], `the ${k} of the slide-out is the same on the roster and Payments`);
for (const [f, html] of pages) {
  assert.equal(html.split('<!-- record-payment:start').length - 1, 1, f + ': one slide-out');
  assert.equal((html.match(/id="recordSheet"/g) || []).length, 1, f);
}
const {markup, script} = pay;
assert.match(markup, /<h2 id="recordTitle">Record a payment<\/h2>/);
assert.match(markup, /<label>Find a wrestler<input id="familySearch" type="search" placeholder="Wrestler or parent name, or email" autocomplete="off"><\/label>/);
assert.match(markup, /<select id="method"><option value="cash">Cash<\/option><option value="venmo">Venmo<\/option><option value="zelle">Zelle<\/option><option value="check">Check<\/option><option value="card-in-person">Card in person<\/option><option value="other">Other<\/option><\/select>/);
assert.match(markup, /<label class="check-now" id="checkInRow" hidden><input type="checkbox" id="checkInNow" checked> Check in now<\/label>/);
assert.doesNotMatch(markup, /<select id="family"|cash and Venmo are only taken here/, 'no family drop-down, no outdated wording');

// ---------- It works: from the roster, set to today's 6 PM SWA Intermediate practice ----------
const today = new Date().toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
const nodes = new Map(), calls = [], said = [];
const el = id => { if (!nodes.has(id)) nodes.set(id, {id, value: '', hidden: /^(recordSheet|previewBox|checkInRow|rpChosen|rpFor|rpMore)$/.test(id), innerHTML: '', textContent: '', disabled: false, checked: false, max: '', dataset: {}, focus() {}}); return nodes.get(id); };
const schedule = {programs: [{id: 'Intermediate', name: 'SWA Intermediate'}], practices: [{id: `Intermediate:${today}:18:00`, program: 'Intermediate', date: today, start: '18:00', end: '19:30'}], events: [], liveClasses: []};
let done = null;
const ctx = vm.createContext({Date, Intl, JSON, String, Number, Math, Promise, setTimeout: f => setImmediate(f), clearTimeout() {}, console,
  document: {getElementById: el, addEventListener() {}, activeElement: null}, $: el,
  money: c => '$' + (c / 100).toFixed(2), clock: t => t, esc: v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])),
  say: (t, k) => said.push([t, k]),
  call: async (url, body) => {
    calls.push({url, body});
    if (url.startsWith('/api/payments?families=1')) return {more: false, families: [{userId: 'u1', email: 'pat@example.test', parentName: 'Pat Example', wrestlers: [{id: 'w1', name: 'Sam Example', grade: '8'}, {id: 'w2', name: 'Kim Example', grade: '3'}]}]};
    if (url.startsWith('/api/public-schedule')) return schedule;
    if (body?.action === 'preview') return {item: 'SWA Intermediate walk-in', wrestler: 'Sam Example', dates: [today], listCents: 4000, suggestedCents: 4000, covers: null};
    if (body?.action === 'record') return {ok: true, orderId: 'o1', checkedIn: body.checkIn === true, checkInError: null};
    throw Error('unexpected ' + url);
  }});
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r)); };
vm.runInContext(script + `
function recordPaymentPrefill(){return {kind:'walkin',date:'${today}',program:'Intermediate',practiceId:'Intermediate:${today}:18:00',title:'SWA Intermediate 18:00'}}
async function recordPaymentDone(d){globalThis.done=d}`, ctx);
vm.runInContext('openRecord()', ctx); await settle();
assert.equal(el('recordSheet').hidden, false); assert.equal(el('rpFor').textContent, 'For SWA Intermediate 18:00 today');
// Find a wrestler: one button per matching wrestler, with grade and parent.
el('familySearch').value = 'sam'; el('familySearch').oninput(); await settle();
assert.match(el('rpMatches').innerHTML, /data-rp-user="u1" data-rp-wrestler="w1"><strong>Sam Example<\/strong><small>Grade 8 · Parent: Pat Example<\/small>/);
assert.doesNotMatch(el('rpMatches').innerHTML, /Kim Example/, 'only the wrestler who matches');
// Choosing them sets today's practice and checks the price: one tap left.
await vm.runInContext("chooseWrestler('u1','w1')", ctx); await settle();
assert.equal(el('rpChosenText').textContent, 'Sam Example · Grade 8 · Parent: Pat Example');
assert.equal(el('kind').value, 'walkin'); assert.equal(el('rpDate').value, today); assert.equal(el('practice').value, `Intermediate:${today}:18:00`);
assert.equal(el('previewBox').hidden, false, 'the price is checked'); assert.equal(el('amount').value, '40.00');
assert.equal(el('checkInRow').hidden, false); assert.equal(el('checkInNow').checked, true, 'Check in now, ticked, for today');
el('method').value = 'venmo';
await el('record').onclick(); await settle();
const rec = calls.find(c => c.body?.action === 'record').body;
assert.deepEqual([rec.userId, rec.wrestlerId, rec.kind, rec.practiceId, rec.amountCents, rec.method, rec.checkIn], ['u1', 'w1', 'walkin', `Intermediate:${today}:18:00`, 4000, 'venmo', true]);
assert.ok(!('cents' in rec) || rec.cents === undefined, 'no price of the browser’s own');
assert.deepEqual(said.at(-1), ['Payment recorded, and the wrestler is checked in.', 'ok']);
assert.equal(el('recordSheet').hidden, true, 'closed'); assert.equal(ctx.done?.orderId, 'o1', 'the page reloads');
// Change: back to Find a wrestler.
vm.runInContext("openRecord(null)", ctx); await settle();
assert.equal(el('rpFind').hidden, false); assert.equal(el('rpChosen').hidden, true); assert.equal(el('rpFor').hidden, true, 'from Payments: not set to a session');

console.log('Passed: one Record a payment slide-out, identical on the roster and Payments (markup, styles, script): Find a wrestler, today’s session filled in from the roster, the price checked, any method, Check in now, and the page reloads.');
