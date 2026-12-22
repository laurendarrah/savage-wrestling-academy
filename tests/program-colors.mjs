// Program colors wherever a program is listed, and one selection look through registration (issue #596).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const helper = read('public/program-color.js');

// Every page that lists programs loads the shared helper before its own script and puts a program-colored dot or class
// beside the program's name.
const pages = {
  register: /class="swa-chip'\+pc\(p\.id\)\+'" data-pick-program=/,
  family: /pdot\(p\.id\)\+esc\(p\.name\)/,
  staff: /\$\{pdot\(v\)\}\$\{n\}<\/label>/,
  attendance: /programs\.map\(id=>pdot\(id\)\+esc\(programName\(id\)\)\)/,
  'coach-join': /programs\.map\(id=>pdot\(id\)\+esc\(programName\(id\)\)\)/,
  transfers: /\$\{pdot\(t\.from_program\)\}[\s\S]*\$\{pdot\(t\.to_program\)\}/,
  scholarships: /\$\{pdot\(a\.program\)\}\$\{esc\(names\[a\.program\]\)\}/,
  payments: /\$\{idot\(p\)\}\$\{esc\(p\.item\)\}/,
  memberships: /pdot\(m\.programId\)\+esc\(m\.program\|\|''\)/,
};
for (const [page, uses] of Object.entries(pages)) {
  const html = read(`app/${page}/screen.html`);
  const tag = html.indexOf('<script src="/program-color.js"></script>');
  assert.ok(tag > 0, `${page} loads program-color.js`);
  assert.ok(tag < html.search(/<script>(?!\s*<\/script>)/), `${page} loads it before its own script`);
  assert.match(html, uses, `${page} colors its program names`);
}

// The dot follows the program id, so a renamed program keeps its color; extra practices and events are the event gold.
const ctx = vm.createContext({});
vm.runInContext(helper, ctx);
const pdot = id => ctx.ProgramColor.dot({type: 'practice', program: id});
assert.match(pdot('Elementary'), /prog-development/);
assert.match(pdot('Intermediate'), /prog-intermediate/);
assert.match(pdot('Advanced'), /prog-advance/);
assert.match(pdot('Womens'), /prog-women/);
assert.match(ctx.ProgramColor.dot({type: 'live'}), /prog-event/);

// The memberships reply carries the program id beside its name, for the dot.
assert.match(read('lib/memberships.ts'), /programId: r\.program \?\? null/);

// One selection look through registration (Register and booking): a chosen button keeps its normal look and gets a
// green check (a white check in a green circle with a white edge), never a red or black fill, since black is SWA Black's
// color and red SWA Red's. The program buttons always wear their program's color.
const register = read('app/register/screen.html'), booking = read('app/booking/screen.html');
const css = html => html.match(/<style>[\s\S]*?<\/style>/g).join('');
const check = /\{content:'\\2713';display:inline-grid;[^}]*background:var\(--swa-ok\);color:#fff;[^}]*box-shadow:0 0 0 2px #fff;/;
for (const [name, html] of [['register', register], ['booking', booking]]) {
  const style = css(html);
  assert.match(style, new RegExp(String.raw`#wrestlerChips \.swa-chip\[aria-pressed=true\]::before[^{]*` + check.source), `${name}: chosen wrestler gets the green check`);
  assert.match(style, /#wrestlerChips \.swa-chip\[aria-pressed=true\],html body #wrestlerChips \.swa-chip\[aria-pressed=true\]:hover\{background:var\(--swa-surface\);color:var\(--swa-ink\)/, `${name}: chosen wrestler keeps its normal look`);
  assert.match(style, new RegExp(String.raw`\.pay-option:has\(input:checked\)::after` + check.source), `${name}: chosen way to pay gets the green check`);
  assert.match(style, /\.pay-option:has\(input:checked\)\{border-color:var\(--swa-line\);box-shadow:none\}/);
  assert.doesNotMatch(style, /\[aria-pressed=true\][^{]*\{[^}]*background:var\(--swa-(red|ink)\)/, `${name}: no red or black fill on a choice`);
  assert.doesNotMatch(style, /:checked\)\{[^}]*var\(--swa-red\)/, `${name}: no red on the chosen way to pay`);
}
const style = css(register);
for (const sel of [String.raw`#programChips \.swa-chip\[aria-pressed=true\]::before`, String.raw`#planSeg>button\[aria-pressed=true\]::before`, String.raw`\.practice\[aria-pressed=true\]::before`, String.raw`\.calendar-day\[aria-pressed=true\]::before`])
  assert.match(style, new RegExp(sel), `register: ${sel} gets the green check`);
assert.match(style, /#planSeg>button\[aria-pressed=true\],html body #planSeg>button\[aria-pressed=true\]:hover\{background:var\(--swa-surface\);color:var\(--swa-ink\)\}/);
assert.match(style, /#programChips \.swa-chip\.prog,html body #programChips \.swa-chip\.prog:hover\{background:var\(--prog-bg\);color:var\(--prog-ink\)/);
// Small text on a program-colored button is fully opaque (the chip's 80% opacity fell under 4.5:1 on gray and red).
assert.match(style, /#programChips \.swa-chip\.prog small\{color:var\(--prog-sub\);opacity:1\}/);
assert.match(style, /\.practice\.prog\{border-left:6px solid var\(--prog-line\)\}/);

console.log('Passed: program colors on every page that lists programs; one green-check selection look through registration.');
