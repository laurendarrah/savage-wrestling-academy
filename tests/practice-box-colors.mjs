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
for (const [k, sub] of [['development', 'var\\(--swa-muted\\)'], ['intermediate', '#FFFFFF'], ['advance', 'var\\(--swa-dark-muted\\)'], ['event', '#FFFFFF']])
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

console.log('Passed: practice boxes in their program colors on the dashboard, coach home, family Next up, wrestler page and entry pass, from one helper and the shared tokens.');
