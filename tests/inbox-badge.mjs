// Issue #440 (Justin, Dec 1): when the academy sends a family a message, a red badge by Messages says so, on every family
// page: the phone tab bar's Messages tab and the top bar's Messages link on a desk. public/inbox-badge.js fills both from
// GET /api/inbox?count=1; reading on Messages clears it. Runs the real route against a database built from every
// migration, with the Supabase stand-in from tests/accounts.mjs, then the script in a sandbox. Test data only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {load, request, sqlite} from './accounts.mjs';

const inbox = load('app/api/inbox/route.ts');
const {decoratePage} = load('lib/page-chrome.ts');
const count = async who => { const r = await inbox.GET(request('/api/inbox?count=1', 'GET', null, who)); return {status: r.status, body: await r.json()}; };
const now = new Date().toISOString();

// ---------- The count ----------
assert.equal((await count('')).status, 401, 'signed in only');
assert.deepEqual((await count('alice')).body, {unread: 0}, 'the count alone, nothing else');
sqlite.prepare("INSERT INTO family_messages(id,user_id,sender_role,body,created_at,email_status) VALUES ('m1','alice-uuid','owner','Practice moved to 6:30 tonight.',?,'sent')").run(now);
sqlite.prepare("INSERT INTO family_messages(id,user_id,sender_role,body,created_at,email_status) VALUES ('m2','alice-uuid','family','Thanks!',?,'sent')").run(now);
sqlite.prepare("INSERT INTO notifications(id,user_id,email,kind,subject,body,dedupe_key,created_at,email_status) VALUES ('n1','alice-uuid','alice@example.test','booking','Booked','b','k1',?,'sent')").run(now);
assert.deepEqual((await count('alice')).body, {unread: 2}, 'the academy’s message and the notice; the family’s own message is not unread for them');
assert.deepEqual((await count('bob')).body, {unread: 0}, 'one family’s messages never count for another');
await inbox.POST(request('/api/inbox', 'POST', {action: 'read', all: true}, 'alice'));
assert.deepEqual((await count('alice')).body, {unread: 0}, 'reading clears it');

// ---------- Where the badges and the script go ----------
const page = '<!doctype html><html><head><title>x</title></head><body><main>x</main></body></html>';
for (const path of ['/family', '/register', '/inbox', '/pass', '/wrestler', '/waiver']) {
  const out = decoratePage(page, path);
  assert.match(out, /<a href="\/inbox"[^>]*>Messages<span class="swa-bar__badge" data-inbox-badge hidden><\/span><\/a>/, path + ': the top bar badge');
  assert.match(out, /<span class="swa-tabs__badge" id="inboxBadge" data-inbox-badge hidden><\/span>/, path + ': the tab bar badge');
  assert.equal((out.match(/<script src="\/inbox-badge\.js" defer><\/script>/g) || []).length, 1, path + ': the script once');
}
for (const path of ['/coach', '/welcome', '/calendar', '/login']) assert.doesNotMatch(decoratePage(page, path), /inbox-badge|data-inbox-badge/, path + ' is not a family page');
assert.match(readFileSync('public/savage.css', 'utf8'), /\.swa-bar__badge\{[^}]*background:var\(--swa-red\);color:#FFFFFF;/, 'red, like the tab bar’s');

// ---------- The script ----------
const badges = [{innerHTML: '', hidden: true}, {innerHTML: '', hidden: true}];
const listeners = {}; let asked = 0, reply = {unread: 3};
const ctx = {document: {readyState: 'complete', visibilityState: 'visible', querySelectorAll: () => badges, addEventListener: (e, f) => { listeners[e] = f; }},
  fetch: async url => { asked++; assert.equal(url, '/api/inbox?count=1'); return {ok: true, json: async () => reply}; }, setInterval() {}};
ctx.globalThis = ctx;
vm.runInNewContext(readFileSync('public/inbox-badge.js', 'utf8'), ctx);
await new Promise(r => setTimeout(r, 10));
assert.equal(asked, 1, 'asks when the page opens');
assert.deepEqual(badges.map(b => [b.innerHTML, b.hidden]), [['3<span class="swa-sr"> new</span>', false], ['3<span class="swa-sr"> new</span>', false]], 'both badges: the count, "new" for screen readers');
ctx.InboxBadge.set(14); assert.equal(badges[0].innerHTML, '14<span class="swa-sr"> new</span>', 'the exact number; the badge widens');
ctx.InboxBadge.set(0); assert.deepEqual(badges.map(b => [b.innerHTML, b.hidden]), [['', true], ['', true]], 'nothing unread: no badge');
reply = {unread: 1}; listeners.visibilitychange(); await new Promise(r => setTimeout(r, 10));
assert.equal(asked, 2, 'asks again when the page comes back into view'); assert.equal(badges[1].hidden, false);

// ---------- The Messages page and the family home keep it current ----------
const inboxPage = readFileSync('app/inbox/screen.html', 'utf8');
assert.match(inboxPage, /function render\(d,earlier=false\)\{\n box=d;\n if\(typeof d\.unread==='number'&&globalThis\.InboxBadge\)InboxBadge\.set\(d\.unread\);/);
assert.match(inboxPage, /function showMarkAll\(d\)\{[^\n]*InboxBadge\.set\(d\.unread\)\}/, 'opening a message or Mark all as read clears it at once');
assert.match(readFileSync('app/family/screen.html', 'utf8'), /if\(r\.ok&&globalThis\.InboxBadge\)InboxBadge\.set\(d\.unread\)/);

console.log('Passed: the Messages badge on every family page (tab bar and top bar), its count from /api/inbox?count=1 for the signed-in family only, cleared on reading and refreshed when the page comes back.');
