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

// One selection look through registration: what is chosen is academy red, never black (SWA Black's color); a program
// button wears its program's color and, when chosen, a red ring and a check.
const register = read('app/register/screen.html'), booking = read('app/booking/screen.html');
for (const [name, html] of [['register', register], ['booking', booking]]) {
  assert.match(html, /#wrestlerChips \.swa-chip\[aria-pressed=true\]\{background:var\(--swa-red\)/, `${name}: chosen wrestler is red`);
  assert.match(html, /\.pay-option:has\(input:checked\)\{border-color:var\(--swa-red\)/, `${name}: chosen way to pay is red`);
  assert.doesNotMatch(html, /\.pay-option:has\(input:checked\)\{border-color:var\(--swa-ink\)/);
}
assert.match(register, /#planSeg>button\[aria-pressed=true\][^{]*\{background:var\(--swa-red\)/);
assert.match(register, /\.practice\[aria-pressed=true\]\{border-color:var\(--swa-red\);background:var\(--swa-red\)/);
assert.match(register, /\.calendar-day\[aria-pressed=true\]\{color:#fff;background:var\(--swa-red\)/);
assert.match(register, /#programChips \.swa-chip\.prog\{background:var\(--prog-bg\)/);
assert.match(register, /#programChips \.swa-chip\.prog\[aria-pressed=true\]\{box-shadow:[^}]*var\(--swa-red\)\}/);
assert.match(register, /#programChips \.swa-chip\.prog\[aria-pressed=true\]::before\{content:'\\2713'/);

console.log('Passed: program colors on every page that lists programs; one red selection look through registration.');
