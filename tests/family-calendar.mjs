// Issue #497 (Justin, Dec 4): "when i'm in my family account ... when you go to calendar the headers disappear (pass and
// messages) can you make it so it stays on the same page but the calendar comes up." The family's Calendar is
// /family/calendar: the same calendar, inside the account (page-chrome.mjs checks its header and tabs). The public
// /calendar is unchanged.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(f, 'utf8');

// The route: a signed-in account only, the calendar's own page.
const route = read('app/family/calendar/route.ts');
assert.match(route, /^import html from '\.\.\/\.\.\/calendar\/screen\.html\?raw';/);
assert.match(route, /if\(!auth\.user\?\.email_confirmed_at\)\{auth\.headers\.set\('Location','\/login'\);return new Response\(null,\{status:303/, 'signed out goes to sign in');

// Every family page's calendar link stays inside the account.
for (const f of ['app/family/screen.html', 'app/register/screen.html', 'app/booking/screen.html', 'app/wrestler/screen.html'])
  assert.doesNotMatch(read(f), /href="\/calendar[#"?]|href='\/calendar'|\.href='\/calendar'/, `${f} links to /family/calendar`);
assert.match(read('app/family/screen.html'), /more\.href='\/family\/calendar';/);

// The calendar page itself: inside the account there is no "Join the academy", and Programs opens the family home's
// Programs card. On the public calendar nothing changes.
const html = read('app/calendar/screen.html');
function run(pathname) {
  const nodes = new Map(), links = [{href: '/welcome#programs', setAttribute(k, v) { this[k] = v; }}];
  const el = id => { if (id === 'heading' && pathname !== '/calendar') return null; if (!nodes.has(id)) nodes.set(id, {id, hidden: false, innerHTML: '', textContent: '', value: '', style: {}, dataset: {}, classList: {add() {}, remove() {}, toggle() {}}, addEventListener() {}, setAttribute() {}, querySelectorAll: () => []}); return nodes.get(id); };
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  // Only the opening lines matter here: run up to the first use of the colors.
  const head = code.slice(0, code.indexOf('const color='));
  vm.runInNewContext(head, {URLSearchParams, String, location: {search: '', pathname}, document: {getElementById: el, querySelectorAll: sel => sel === 'a[href="/welcome#programs"]' ? links : []}});
  return {join: el('join').hidden, doors: el('doors').hidden, programs: links[0].href};
}
assert.deepEqual(run('/family/calendar'), {join: true, doors: true, programs: '/family#programs'}, 'inside the account: no Join box and no row of buttons (#510)');
assert.deepEqual(run('/calendar'), {join: false, doors: false, programs: '/welcome#programs'}, 'the public calendar is unchanged');

console.log('Passed: the family’s Calendar opens inside the account (signed in only), every family page links there, and it has no Join box and sends Programs to the family home.');
