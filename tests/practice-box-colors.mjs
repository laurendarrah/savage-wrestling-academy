// Issue #435 (Justin, Dec 1): "any time you show the programs like this can you color code them white black and gray."
// Every practice box takes its program's color: the owner dashboard's and the coach home's Tonight on the mat, the
// family home's and a wrestler's Next up, and the entry pass. One helper (public/program-color.js) names the color, the
// shared stylesheet (public/savage.css) holds the colors, and each page only places the class. The welcome page's
// Coming up has done this since #425 (tests/welcome-page.mjs).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(f, 'utf8');
const sandbox = {};
vm.runInNewContext(read('public/program-color.js'), sandbox);
const {cls, name} = sandbox.ProgramColor;

// ---------- The helper ----------
assert.equal(cls({type: 'practice', program: 'Elementary'}), ' prog prog-development', 'SWA Development is white');
assert.equal(cls({type: 'practice', program: 'Intermediate'}), ' prog prog-intermediate', 'SWA Intermediate is gray');
assert.equal(cls({type: 'practice', program: 'Advanced'}), ' prog prog-advance', 'SWA Advanced is black');
assert.equal(cls({type: 'live', program: null}), ' prog prog-event', 'an extra practice is the event red');
assert.equal(cls({type: 'event'}), ' prog prog-event', 'a camp, clinic or event is the event red');
assert.equal(cls({type: 'lesson'}), '', 'a lesson keeps the box as it was');
assert.equal(cls({type: 'practice', program: 'Unknown'}), '', 'an unknown program gets no color');
assert.equal(cls({type: 'practice'}), '');
assert.equal(cls(null), ''); assert.equal(name(undefined), '');

// ---------- The colors: the shared tokens, the text in each color's own ink ----------
const css = read('public/savage.css');
for (const [k, sub] of [['development', 'var\\(--swa-muted\\)'], ['intermediate', '#FFFFFF'], ['advance', 'var\\(--swa-dark-muted\\)'], ['women', '#FFFFFF'], ['event', 'var\\(--swa-prog-event-ink\\)']])
  assert.match(css, new RegExp(`html body \\.prog-${k}\\{--prog-bg:var\\(--swa-prog-${k}\\);--prog-ink:var\\(--swa-prog-${k}-ink\\);--prog-sub:${sub};`), k + ' sets its fill, ink and detail color');
assert.match(css, /html body \.swa-practice\.prog\.prog\{background:var\(--prog-bg\);color:var\(--prog-ink\);border:1px solid var\(--prog-line\)\}/, 'the practice box takes the fill');
assert.match(css, /html body \.card\.dark \.swa-practice\.prog\.prog,html body \.dark \.swa-practice\.prog\.prog,html body \.swa-practice\.dark\.prog\.prog\{border-color:rgba\(255,255,255,\.35\)\}/, 'a light outline on dark cards keeps the black box visible');

// ---------- Each page loads the helper and places the class on its box ----------
const pages = {
  'app/family/screen.html': /<div class="swa-practice'\+\(globalThis\.ProgramColor\?ProgramColor\.cls\(next\):''\)\+'">/,
  'app/wrestler/screen.html': /<div class="swa-practice'\+\(globalThis\.ProgramColor\?ProgramColor\.cls\(n\):''\)\+'">/,
  'app/pass/screen.html': /<div class="swa-practice'\+\(globalThis\.ProgramColor\?ProgramColor\.cls\(n\):''\)\+'">/,
  'app/coach/screen.html': /<div class="session'\+\(globalThis\.ProgramColor\?ProgramColor\.cls\(\{type:s\.type,program:s\.program\}\):''\)\+'">/,
  'app/portal.html': /const cls=\(\(live\?'now':i===nextUp\?'next':''\)\+\(globalThis\.ProgramColor\?ProgramColor\.cls\(s\):''\)\)\.trim\(\);/,
};
for (const [file, box] of Object.entries(pages)) {
  const html = read(file);
  assert.equal((html.match(/<script src="\/program-color\.js"><\/script>/g) || []).length, 1, file + ' loads the helper once');
  assert.ok(html.indexOf('src="/program-color.js"') < html.indexOf('<script>'), file + ' loads it before the page script');
  assert.match(html, box, file + ' colors its practice box');
}

// The dashboard: the fill and its ink, and the red bar still marks what is on now or next.
const portal = read('app/portal.html');
assert.match(portal, /\.tl li\.prog\{background:var\(--prog-bg\);border-color:rgba\(255,255,255,\.35\);box-shadow:none\}\.tl li\.prog\.next,\.tl li\.prog\.now\{box-shadow:inset 6px 0 0 var\(--swa-red\)\}/);
assert.match(portal, /\.tl li\.prog \.w b,\.tl li\.prog \.t,\.tl li\.prog \.r b,\.tl li\.prog \.on\{color:var\(--prog-ink\)\}\.tl li\.prog \.w small,\.tl li\.prog \.r\{color:var\(--prog-sub\)\}/);
assert.match(portal, /return `<li\$\{cls\?` class="\$\{cls\}"`:''\}>/, 'no empty class attribute');
// The coach home: the same fill and ink.
const coach = read('app/coach/screen.html');
assert.match(coach, /\.session\.prog\{background:var\(--prog-bg\);border:1px solid rgba\(255,255,255,\.35\)\}/);
assert.match(coach, /\.session\.prog \.name,\.session\.prog \.time,\.session\.prog \.count b\{color:var\(--prog-ink\)\}\.session\.prog \.count\{color:var\(--prog-sub\)\}/);

// ---------- Issue #439: the rest of the practice displays ----------
const {fromKey, dot} = sandbox.ProgramColor;
assert.deepEqual(JSON.parse(JSON.stringify(fromKey('practice:Advanced:2026-12-01:19:30'))), {type: 'practice', program: 'Advanced'}, 'a practice key names its program');
assert.equal(cls(fromKey('live:fnl:2026-12-04')), ' prog prog-event'); assert.equal(cls(fromKey('event:camp:2026-12-11')), ' prog prog-event');
assert.equal(fromKey('lesson:x'), null); assert.equal(fromKey(null), null); assert.equal(cls(fromKey('')), '');
assert.equal(dot({type: 'practice', program: 'Elementary'}), '<i class="prog-dot prog-development" aria-hidden="true"></i>', 'a dot is decoration; the name beside it says the program');
assert.equal(dot({type: 'lesson'}), '');
assert.match(css, /html body \.prog-dot\{[^}]*background:var\(--prog-bg\);box-shadow:0 0 0 1\.5px currentColor\}/, 'the dot keeps a ring so a white or red dot shows on any background');

// Check-in: each session's tab and box in its program's color, the open tab marked along its bottom edge.
const roster = read('app/roster/screen.html');
assert.ok(roster.indexOf('<script src="/program-color.js"></script>') > -1 && roster.indexOf('<script src="/program-color.js"></script>') < roster.indexOf('const progCls='));
assert.match(roster, /role="tab" class="seg\$\{progCls\(s\)\}"/); assert.match(roster, /<div class="session-head\$\{progCls\(s\)\}"><h2>/);
assert.match(roster, /\.sessions__in button\.seg\.prog,body\[data-swa-page="\/roster"\] \.session-head\.prog\{background:var\(--prog-bg\);border:1px solid var\(--prog-line\);color:var\(--prog-sub\)\}/);
assert.match(roster, /button\.seg\.prog\[aria-selected=true\]\{[^}]*box-shadow:inset 0 -6px 0 var\(--swa-red\)\}/, 'the open tab is still marked');
assert.match(roster, /button\.seg\.prog\.prog-women\[aria-selected=true\]\{box-shadow:inset 0 -6px 0 #FFFFFF\}/, 'in white on the SWA Red tab (events are gold since #450)');

// The coach's clock: the On the clock box in its program's color, a dot on each Clock in button.
const clockBox = {ProgramColor: sandbox.ProgramColor, hoursText: m => m + ' min', document: {head: {appendChild() {}}, createElement: () => ({}), querySelectorAll: () => [], addEventListener() {}}};
clockBox.globalThis = clockBox; clockBox.window = clockBox;
vm.runInNewContext(read('public/coach-clock.js'), clockBox);
const {html: clockHtml} = clockBox.CoachClock;
const on = clockHtml({open: {id: 'e1', clockIn: new Date().toISOString(), inTime: '18:00', dutyLabel: 'Head coach', session: {key: 'practice:Advanced:2026-12-01:19:30', title: 'SWA Advanced', start: '19:30', end: '21:00'}}}, 'head', {now: Date.now()});
assert.match(on, /<div class="cc-on prog prog-advance"><p class="cc-eyebrow">Clocked in<\/p>/);
const off = clockHtml({choices: [{key: 'practice:Elementary:2026-12-01:18:00', title: 'SWA Development', start: '18:00', end: '19:30'}, {key: 'live:fnl:2026-12-01', title: 'Friday Night Live', start: '16:00', end: '17:00'}]}, 'head');
// Each Clock in button is filled with its program's color, not the red action color (Justin, Dec 1).
assert.match(off, /<button type="button" class="cc-big primary prog prog-development" data-cc="in" data-session="practice:Elementary:2026-12-01:18:00">Clock in<small>SWA Development/);
assert.match(off, /<button type="button" class="cc-big prog prog-event" data-cc="in" data-session="live:fnl:2026-12-01">Clock in<small>Friday Night Live/);
assert.match(off, /<button type="button" class="cc-other" data-cc="in" data-session="">Clock in without a practice<\/button>/, 'no practice, no color');
assert.match(read('public/coach-clock.js'), /\[data-coach-clock\] \.cc-big\.prog small\{opacity:1\}/, 'the line under Clock in stays solid: white at 92% on the event red is under 4.5:1');
assert.match(read('public/coach-clock.js'), /html body \[data-coach-clock\] \.cc-big\.prog,html body \[data-coach-clock\] \.cc-big\.prog:hover\{background:var\(--prog-bg\);color:var\(--prog-ink\);border:1px solid var\(--prog-line\);box-shadow:none\}/);
assert.match(clockHtml({open: {id: 'e2', clockIn: new Date().toISOString(), inTime: '18:00', dutyLabel: 'Head coach', session: null}}, 'head', {now: Date.now()}), /<div class="cc-on">/, 'no practice, no color');
assert.match(read('public/coach-clock.js'), /\[data-coach-clock\] \.cc-on\.prog\{background:var\(--prog-bg\);border:1px solid var\(--prog-line\);border-radius:8px;padding:10px 14px\}/);
assert.match(read('app/coach/screen.html'), /html body #clockCard \.cc-on\.prog,html body #clockCard \.cc-big\.prog\{background:var\(--prog-bg\);border:1px solid rgba\(255,255,255,\.35\)\}/);

// Lists of sessions: a dot beside the practice on the family home, a wrestler's page and the hours pages.
for (const [file, pattern] of [['app/family/screen.html', /<div class="t">'\+\(globalThis\.ProgramColor\?ProgramColor\.dot\(x\):''\)\+esc\(sessionName\(x\)\)/],
  ['app/wrestler/screen.html', /<div class="t">'\+\(globalThis\.ProgramColor\?ProgramColor\.dot\(u\):''\)\+esc\(u\.title\)/],
  ['app/coach-time/screen.html', /\(globalThis\.ProgramColor\?ProgramColor\.dot\(ProgramColor\.fromKey\(s\.session\.key\)\):''\)\+esc\(s\.session\.title\)/],
  ['app/timesheets/screen.html', /\(globalThis\.ProgramColor\?ProgramColor\.dot\(ProgramColor\.fromKey\(s\.session\.key\)\):''\)\+esc\(s\.session\.title\)/]]) {
  const page = read(file);
  assert.match(page, pattern, file + ' puts the dot beside the practice');
  assert.equal((page.match(/<script src="\/program-color\.js"><\/script>/g) || []).length, 1, file + ' loads the helper once');
}
assert.ok(read('app/coach-time/screen.html').indexOf('/program-color.js') < read('app/coach-time/screen.html').indexOf('/coach-clock.js'), 'before the clock that uses it');

console.log('Passed: practice boxes in their program colors on the dashboard, coach home, family Next up, wrestler page and entry pass; check-in tabs and boxes, the coach clock, and dots in session lists (#439); from one helper and the shared tokens.');
