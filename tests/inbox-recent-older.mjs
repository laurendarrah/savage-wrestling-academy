// Issue #500 (Justin, Dec 4): "in messages and notifications on the family page, can you create a scrolling bar or recent
// message and old message so they dont just stay forever and keep building on the screen." On /inbox, read notices and
// announcements older than 30 days fold under a closed "Older …" line, and the Notices lists and the conversation each
// scroll in their own box, the conversation at its newest message. Nothing is deleted.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const html = readFileSync('app/inbox/screen.html', 'utf8');
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
const NOW = Date.parse('2026-12-04T17:00:00Z'), daysAgo = n => new Date(NOW - n * 864e5).toISOString();

function inbox(data) {
  const nodes = new Map();
  const el = id => { if (!nodes.has(id)) nodes.set(id, {id, hidden: false, innerHTML: '', textContent: '', value: '', disabled: false, scrollTop: -1, scrollHeight: 900}); return nodes.get(id); };
  class FixedDate extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } }
  const ctx = vm.createContext({Date: FixedDate, JSON, Promise, String, encodeURIComponent, globalThis: {}, location: {href: ''},
    document: {getElementById: el, querySelectorAll: () => []},
    fetch: async url => ({ok: true, status: 200, json: async () => url.includes('more=thread') ? {thread: [{from: 'academy', body: 'Earliest', at: daysAgo(90)}], threadEarlier: null} : data})});
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
  return {el, ctx};
}

const notice = (id, days, read) => ({id, subject: 'Notice ' + id, body: 'Body ' + id, at: daysAgo(days), read});
const {el, ctx} = inbox({
  unread: 1,
  announcements: [{id: 'a1', subject: 'Spring schedule', body: 'News', sentAt: daysAgo(3), read: true}, {id: 'a2', subject: 'Summer camp', body: 'Old news', sentAt: daysAgo(200), read: true}],
  notices: [notice('n1', 2, false), notice('n2', 10, true), notice('n3', 45, true), notice('n4', 120, false), notice('n5', 300, true)],
  thread: [{from: 'you', body: 'Hi', at: daysAgo(40)}, {from: 'academy', body: 'Hello', at: daysAgo(1)}], threadEarlier: 'c1'});
await settle();

// Notices: unread or from the last 30 days first; the rest under a closed "Older notices (N)". An old unread one stays.
const notices = el('notices').innerHTML;
const order = [...notices.matchAll(/data-notice="(n\d)"/g)].map(m => m[1]);
assert.deepEqual(order, ['n1', 'n2', 'n4', 'n3', 'n5'], 'recent (and unread) first, then the older ones');
assert.match(notices, /data-notice="n4"[\s\S]*<details class="older"><summary>Older notices \(2\)<\/summary><details data-notice="n3"[\s\S]*data-notice="n5"[\s\S]*<\/details><\/details>$/);
assert.doesNotMatch(notices, /<details class="older" open/, 'Older starts closed');
assert.match(notices, /^<details data-notice="n1" open>/, 'the newest unread one still opens by itself');
// Announcements the same way.
assert.match(el('announcements').innerHTML, /^<details data-id="a1"[\s\S]*<details class="older"><summary>Older announcements \(1\)<\/summary><details data-id="a2"/);
// Everything old and read: still listed, all under Older, nothing removed.
vm.runInContext(`render({unread:0,announcements:[],notices:[{id:'x1',subject:'S',body:'B',at:'2026-01-02T12:00:00Z',read:true}],thread:[]})`, ctx);
assert.match(el('notices').innerHTML, /^<details class="older"><summary>Older notices \(1\)<\/summary><details data-notice="x1" open>/);

// Scrolling boxes: the Notices lists and the conversation.
assert.match(html, /<h2 id="inboxHeading" class="swa-label">Notices<\/h2><div class="scrollbox" id="noticesScroll"><section id="announcementsBox"[\s\S]*data-more="notices">Show older notices<\/button><\/div><\/section><\/div><\/div>/);
assert.match(html, /<div id="thread" class="scrollbox"><\/div>/);
assert.match(html, /\.scrollbox\{max-height:min\(60vh,560px\);overflow-y:auto;overscroll-behavior:contain;/);
// The conversation opens at the newest message; "Show earlier messages" keeps the reader at the top.
vm.runInContext(`render({unread:0,announcements:[],notices:[],thread:[{from:'you',body:'Hi',at:'2026-12-01T12:00:00Z'}],threadEarlier:'c1'})`, ctx);
assert.equal(el('thread').scrollTop, 900, 'scrolled to the newest');
await vm.runInContext(`more('thread')`, ctx); await settle();
assert.match(el('thread').innerHTML, /^<div class="msg academy">Earliest/);
assert.equal(el('thread').scrollTop, 0, 'earlier messages: at the top');

console.log('Passed: Messages shows recent notices and announcements first with older ones under a closed "Older (N)", nothing removed, and the Notices and the conversation scroll in their own boxes, the conversation at its newest message.');
