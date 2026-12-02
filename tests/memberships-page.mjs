// Issue #413: the owner's Memberships page. Every running monthly membership in one list, filtered by state and
// searched by name, with Cancel membership only where it can be done, sending the same action as Payments. No general
// pause (Justin, Nov 24); a freeze since Dec 2, for any reason, up to 3 months (issue #443, tests/membership-freeze.mjs). The page's inline script is run here because the typecheck does not cover it.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const src = readFileSync('app/memberships/screen.html', 'utf8');
const m = (o) => ({orderId: 'o' + Math.random().toString(36).slice(2, 8), wrestler: 'Sam Example', parent: 'Pat Example', email: 'pat@example.test', program: 'SWA Intermediate', amountCents: 20000,
  startedOn: '2026-10-05', paidThrough: '2026-12-05', endsOn: null, state: 'active', canCancel: true, plan: 'monthly', livemode: true, ...o});
const list = [m({orderId: 'a1'}), m({orderId: 'p1', wrestler: 'Jo <b>Two</b>', parent: 'Riley Parent', email: 'riley@example.test', state: 'past_due'}),
  m({orderId: 'z1', wrestler: 'Zed Paused', state: 'paused', canCancel: false}), m({orderId: 'e1', wrestler: 'Eli Ending', state: 'ending', canCancel: false, endsOn: '2026-12-05', livemode: false})];
const nodes = new Map(), el = id => { if (!nodes.has(id)) nodes.set(id, {id, value: id === 'show' ? 'all' : '', hidden: false, innerHTML: '', textContent: ''}); return nodes.get(id); };
const calls = [], confirmed = [], opened = [];
let cancelReply = {status: 200, body: {ok: true, endsOn: '2026-12-05', wrestler: 'Sam Example'}};
const ctx = vm.createContext({document: {getElementById: el, querySelectorAll: () => []}, Intl, Date, JSON, Promise, Error, String, Object, Array, Number, console,
  confirm: text => { confirmed.push(text); return true; }, SwaDelete: {open: (box, opts) => { box.hidden = false; opened.push({box, opts}); }},
  fetch: async (url, o) => { const body = o?.body ? JSON.parse(o.body) : null; calls.push({url, body}); const r = body ? cancelReply : {status: 200, body: {memberships: list}}; return {ok: r.status === 200, status: r.status, json: async () => r.body}; }});
vm.runInContext(src.match(/<script>([\s\S]*)<\/script>/)[1], ctx);
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); };
await settle();

assert.equal(calls[0].url, '/api/payments?memberships=1');
const rows = el('rows').innerHTML;
assert.equal((rows.match(/<tr>/g) || []).length, 4);
assert.equal((rows.match(/data-cancel=/g) || []).length, 2, 'Cancel only on active and payment-failed memberships');
assert.match(rows, /data-cancel="a1"/); assert.match(rows, /data-cancel="p1"/); assert.doesNotMatch(rows, /data-cancel="z1"|data-cancel="e1"/);
assert.match(rows, /Jo &lt;b&gt;Two&lt;\/b&gt;/, 'names are escaped');
assert.match(rows, /<span class="state paused">Paused<\/span><small>The family restarts it from their account<\/small>/);
assert.match(rows, /<span class="state ending">Canceled<\/span><small>Ends Dec 5, 2026<\/small>/);
assert.match(rows, /<span class="state past_due">Card payment failed<\/span><small>Stripe is retrying the card<\/small>/);
assert.match(rows, /Eli Ending<\/strong><span class="test">Test<\/span>/, 'a test-mode membership says so');
assert.match(rows, /<td class="money">\$200\.00<\/td>/);
assert.equal(el('counts').textContent, '4 running · 1 active · 1 card failed · 1 paused · 1 canceled, still running');
// No separate pause (Justin, Nov 24); a freeze for any reason, up to 3 months (Justin, Dec 2, issue #443; tests/membership-freeze.mjs).
assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\//g, ''), /data-pause|>Pause\b|Pause membership/i, 'no general pause button');
assert.match(src, />Freeze membership<\/button>/, 'the row button says Freeze membership (#449)');
 assert.doesNotMatch(src, /doctor|injur/i, 'any reason: no injury wording');

// Filter and search.
el('show').value = 'paused'; vm.runInContext('render()', ctx);
assert.equal((el('rows').innerHTML.match(/<tr>/g) || []).length, 1); assert.match(el('rows').innerHTML, /Zed Paused/);
el('show').value = 'all'; el('q').value = 'riley@'; vm.runInContext('render()', ctx);
assert.equal((el('rows').innerHTML.match(/<tr>/g) || []).length, 1, 'search covers the parent and email'); assert.match(el('rows').innerHTML, /Jo &lt;b&gt;Two/);
el('q').value = 'nobody'; vm.runInContext('render()', ctx); assert.equal(el('empty').hidden, false);
el('q').value = '';

// Cancel: what will happen, then type CANCEL MEMBERSHIP (issue #447), the same as on Payments; the result shows on the row.
assert.match(rows, /data-cancel="a1">Cancel membership<\/button><\/div><div class="del-box" id="cancel-a1" hidden><\/div>/);
vm.runInContext("cancel('a1')", ctx);
assert.equal(confirmed.length, 0, 'no yes/no question any more');
assert.equal(opened[0].box, el('cancel-a1')); assert.equal(opened[0].opts.word, 'CANCEL MEMBERSHIP'); assert.equal(opened[0].opts.label, 'Cancel membership');
assert.equal(opened[0].opts.warning, 'This cancels Sam Example’s monthly membership for the family. No more charges. Sam Example stays on the roster through the end of the paid month, and the family gets an email.');
await opened[0].opts.run('CANCEL MEMBERSHIP'); await settle();
assert.deepEqual(calls.find(c => c.body).body, {action: 'membership-cancel', orderId: 'a1', confirm: 'CANCEL MEMBERSHIP'});
assert.equal(calls.at(-1).url, '/api/payments?memberships=1', 'the list reloads after canceling');
assert.match(el('rows').innerHTML, /<span class="result" role="status">Canceled\. Sam Example can practice through Dec 5, 2026\.<\/span>/);
// A refusal is shown on the row, in the server's words.
cancelReply = {status: 409, body: {error: 'This membership is already canceled.'}};
vm.runInContext("cancel('p1')", ctx);
await assert.rejects(opened[1].opts.run('cancel membership'), /This membership is already canceled\./, 'the box shows the server’s refusal');

// Payments cancels the same way: the typed box under its button, the same phrase, the phrase sent to the server.
const payments = readFileSync('app/payments/screen.html', 'utf8');
assert.match(payments, /data-cancel-membership="\$\{esc\(p\.id\)\}">Cancel membership<\/button><div class="del-box" id="cm-\$\{esc\(p\.id\)\}" hidden><\/div>/);
assert.match(payments, /SwaDelete\.open\(box,\{word:'CANCEL MEMBERSHIP',label:'Cancel membership',keep:'Keep membership'/); assert.match(payments, /\{action:'membership-cancel',orderId:id,confirm:typed\}/);
assert.doesNotMatch(payments, /confirm\('Cancel '/, 'no yes/no question there either');
for (const page of [src, payments]) assert.ok(page.indexOf('<script src="/delete-confirm.js"></script>') > 0 && page.indexOf('<script src="/delete-confirm.js"></script>') < page.indexOf('<script>'), 'the box script loads first');

// The page is in the owner navigation, right under Payments, and is an owner page.
assert.match(readFileSync('lib/owner-nav.ts', 'utf8'), /\{href: '\/payments'[^\n]*\n\s*\{href: '\/memberships', label: 'Memberships'/);
assert.match(readFileSync('app/memberships/route.ts', 'utf8'), /ownerPage\(request, html\)/);

// Type FREEZE to freeze (issue #458): the form asks for it, its button starts off, and nothing is sent without it.
assert.match(src, /<label>Type FREEZE to confirm<input name="confirm" class="freeze-word" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" required><\/label><div class="actions"><button type="submit" class="sm primary" disabled>Freeze membership<\/button>/);
{
  const form = word => ({dataset: {freeze: 'a1'}, elements: {backOn: {value: '2027-01-05'}, confirm: {value: word}}, querySelector: () => ({disabled: false})});
  const before = calls.length;
  ctx.f = form('freez'); await vm.runInContext('freeze(f)', ctx); await settle();
  assert.equal(calls.length, before, 'no word, nothing sent');
  cancelReply = {status: 200, body: {ok: true, wrestler: 'Sam Example', freeze: {startDate: '2026-12-02', endDate: '2027-01-05', resumeOn: '2027-01-08'}}};
  ctx.f = form(' Freeze '); await vm.runInContext('freeze(f)', ctx); await settle();
  assert.deepEqual(calls[before].body, {action: 'membership-freeze', orderId: 'a1', backOn: '2027-01-05', confirm: ' Freeze '}, 'the word goes to the server, which checks it again');
  assert.equal(vm.runInContext("typedFreeze('FREEZE')&&typedFreeze('freeze')&&!typedFreeze('free')", ctx), true);
  cancelReply = {status: 200, body: {ok: true, endsOn: '2026-12-05', wrestler: 'Sam Example'}};
}

console.log('Memberships page (#413): every running membership with its state, Cancel only where it applies, the same confirmation and action as Payments, results on the row, filter and search, escaped names, test-mode marked, no general pause, owner-only page under Payments.');
