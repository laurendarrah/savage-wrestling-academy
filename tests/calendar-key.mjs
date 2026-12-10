// Issue #464 (Justin, Dec 3: "make all practice calendars the same with the gold being camps, clinics events (Extra
// practices are included in that)"): every calendar's key calls gold "Camps, clinics & events", and camps, clinics,
// events and extra practices are all drawn in the gold event color (--swa-prog-event).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(f, 'utf8');
const portal = read('app/portal.html'), calendar = read('app/calendar/screen.html'), plans = read('app/practice-plans/screen.html');
const coach = read('app/coach/screen.html'), welcome = read('app/welcome/screen.html');

// ---------- One label ----------
assert.match(portal, /\['events','Camps, clinics & events','cal-special'\]/, 'owner calendar');
assert.match(calendar, /<button type="button" class="special" data-filter="extras" aria-pressed="false">Camps, clinics &amp; events<\/button>/, 'public calendar');
assert.match(plans, /<span><i class="p-extra"><\/i>Camps, clinics &amp; events/, 'coach practice-plans calendar');
for (const [name, page] of [['owner', portal], ['public', calendar], ['practice plans', plans]])
  assert.doesNotMatch(page, /Extra practices, camps &(amp;)? events/, `${name}: no other name for gold`);

// ---------- One gold ----------
assert.match(read('public/savage.css'), /--swa-prog-event:#E3A21A; --swa-prog-event-ink:#18191C;/);
// Owner calendar: events and extra practices share the day panel row and the month-grid card.
assert.match(portal, /\.cal-special\{--c:var\(--swa-prog-event\)\}/);
assert.match(portal, /\.evbar\{display:block;padding:6px 8px;border-radius:6px;background:var\(--swa-prog-event\);color:var\(--swa-prog-event-ink\)/);
assert.match(portal, /kind:'live',id:p\.id/, 'extra practices are in the owner calendar’s gold list');
// Public calendar: camps, events and extra practices are all "slot special".
assert.match(calendar, /\.slot\.special\{background:var\(--swa-prog-event\);color:var\(--swa-prog-event-ink\);border-color:var\(--swa-prog-event\)\}/);
assert.match(calendar, /<span>Extra practice<\/span>','slot special'\)/);
assert.match(calendar, /<span>\$\{esc\(e\.type\)\}\$\{e\.membersOnly\?' · Members only':''\}\$\{e\.full\?' · Full':''\}<\/span>`,'slot special'\)/);
// Coach practice-plans month and coach home week: both kinds are p-extra, which is gold.
assert.match(plans, /html body \.cal \.p-extra,\.cal-key \.p-extra\{background:var\(--swa-prog-event\);border-color:var\(--swa-prog-event\);color:var\(--swa-prog-event-ink\)\}/);
assert.match(plans, /if\(item\.kind!=='practice'\)return '<div class="cal-item p-extra">'/);
assert.match(coach, /\.witem\.p-extra\{background:var\(--swa-prog-event,#E3A21A\);border-color:var\(--swa-prog-event,#E3A21A\)/);
assert.match(coach, /title:l\.name\+' \(extra practice\)',cls:'p-extra'\}/);
// Family and welcome lists: ProgramColor gives events and extra practices the same gold class.
const sandbox = {}; vm.runInNewContext(read('public/program-color.js'), sandbox);
assert.equal(sandbox.ProgramColor.cls({type: 'event'}), sandbox.ProgramColor.cls({type: 'live'}));
assert.match(sandbox.ProgramColor.cls({type: 'live'}), /prog-event/);
assert.match(welcome, /\.event \.tag\{background:var\(--swa-prog-event,#E7B416\);color:var\(--swa-prog-event-ink,#141416\)\}/, 'the welcome page’s events and extra practices are gold too (#534)');

console.log('Passed: every calendar keys gold as Camps, clinics & events, and camps, clinics, events and extra practices are all gold.');
