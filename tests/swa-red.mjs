// Issue #450 (Justin, Dec 2): a fourth program, SWA Red, women's freestyle. Decided: grades 7–12; girls only, with a new
// optional Girl / Boy field on each wrestler; no approval; SWA Red is red and camps, clinics, events and extra
// practices became gold. It starts hidden (on no public page, roster or booking) until the owner turns on "Show on the
// site" on Programs & pricing. The grade and girls rules are checked against the server in tests/workspace-modules.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const read = f => readFileSync(f, 'utf8');
const plain = v => JSON.parse(JSON.stringify(v));
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const module = {exports: {}}; cache.set(file, module.exports);
  vm.runInNewContext(ts.transpileModule(read(file), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText,
    {module, exports: module.exports, Intl, Date, JSON, Math, structuredClone, console,
      require(name) { if (name === 'cloudflare:workers') return {env: {}}; if (name.startsWith('.')) return load(path.join(path.dirname(file), name) + '.ts'); return {}; }});
  return module.exports;
}
const {programDetails, PROGRAM_IDS} = load('lib/program-names.ts');
const {registrationCatalog} = load('lib/registration-catalog.ts');
const {validFamily, cleanFamily} = load('lib/family-records.ts');
const {programFromForm} = load('lib/workspace/pricing.ts');
const {validState} = load('lib/academy-validation.ts');
const settings = load('lib/workspace/settings.ts'), programs = load('lib/workspace/programs.ts');

// ---------- The program ----------
assert.deepEqual(plain(PROGRAM_IDS), ['Elementary', 'Intermediate', 'Advanced', 'Womens']);
assert.equal(programDetails.Womens.name, 'SWA Red'); assert.equal(programDetails.Womens.grades, 'Grades 7–12 · Girls');
assert.match(programDetails.Womens.description, /^Women’s freestyle for girls in grades 7–12\./);

// ---------- Hidden until the owner shows it ----------
const academy = {...settings.emptyAcademy()};
settings.hydratePrograms(academy, programs.starterPrograms());
const red = academy.programs.find(p => p.id === 'Womens');
assert.equal(red.hidden, true, 'a new academy starts with SWA Red hidden');
assert.equal(validState(plain(academy)), true);
const ids = state => plain(registrationCatalog(state, '2026-12', '2026-12-02').programs.map(p => p.id));
assert.deepEqual(ids(academy), ['Elementary', 'Intermediate', 'Advanced'], 'hidden: on no public page, roster or booking');
red.hidden = false;
assert.deepEqual(ids(academy), ['Elementary', 'Intermediate', 'Advanced', 'Womens'], 'shown: families see it');
assert.equal(validState({...plain(academy), programs: plain(academy.programs).map(p => p.id === 'Womens' ? {...p, hidden: 'yes'} : p)}), false, 'hidden is true or false');
assert.equal(validState({...plain(academy), programs: plain(academy.programs).slice(0, 2)}), false, 'three or four programs, in order');
assert.deepEqual(plain(Object.keys(programDetails)), plain(PROGRAM_IDS), 'SWA Red comes after the other three in every list');
// A team code can cover SWA Red.
const code = programs => ({id: 'tc1', code: 'TEAM-RED', name: 'Team', percent: 10, active: true, programs});
assert.equal(validState({...plain(academy), teamCodes: [code(['Womens'])]}), true);
assert.equal(validState({...plain(academy), teamCodes: [code(['Elementary', 'Intermediate', 'Advanced', 'Womens'])]}), true);
assert.equal(validState({...plain(academy), teamCodes: [code(['Girls'])]}), false);
assert.match(read('app/api/staff/route.ts'), /p\.length<=PROGRAM_IDS\.length&&/, 'a coach can have all four programs');

// The Show on the site switch: only a card that offers it changes it.
const form = extra => ({name: 'SWA Red', grades: 'Grades 7–12 · Girls', description: 'x', price: '200.00', walkInPrice: '40.00', ...extra});
assert.equal(programFromForm({...red, hidden: true}, form({visibility: '1', shown: 'on'})).value.hidden, false, 'turned on');
assert.equal(programFromForm({...red, hidden: false}, form({visibility: '1'})).value.hidden, true, 'turned off');
assert.equal(programFromForm({...academy.programs[0]}, form({})).value.hidden, undefined, 'a form without the switch leaves it as it was');
assert.equal(programFromForm({...academy.programs[0]}, form({visibility: '1'})).value.hidden, true, 'any program can be hidden');
const portal = read('app/portal.html');
assert.match(portal, /'On the site: families see it on the welcome page, calendar and Choose training\. Untick it to hide it everywhere, rosters included\.'\}<\/p>`\}/);
// Issue #456 (Justin: "make all the programs with the check box to show on the site"): every program card has it.
assert.match(portal, /\$\{`<input type="hidden" name="visibility" value="1"><label class="check"><input type="checkbox" name="shown" \$\{p\.hidden\?'':'checked'\}> <span>Show on the site<\/span><\/label>/);

// ---------- Girl / Boy on a wrestler ----------
const profile = gender => ({parentName: 'Pat', phone: '555-0150', wrestlers: [{id: 'w1', name: 'Sam', grade: '9', usawNumber: '', usawExpires: '', ...(gender === undefined ? {} : {gender})}]});
for (const g of [undefined, '', 'girl', 'boy']) assert.equal(validFamily(profile(g)), true, `gender ${JSON.stringify(g)} is fine`);
for (const g of ['Girl', 'other', 1]) assert.equal(validFamily(profile(g)), false, `gender ${JSON.stringify(g)} is refused`);
assert.equal(cleanFamily(profile('girl')).wrestlers[0].gender, 'girl'); assert.equal('gender' in cleanFamily(profile('')).wrestlers[0], false, 'nothing saved when left blank');
const family = read('app/family/screen.html');
assert.match(family, /<label>Girl or boy<select id="gender\$\{i\}"><option value="">Choose<\/option><option value="girl" \$\{w\.gender==='girl'\?'selected':''\}>Girl<\/option><option value="boy" \$\{w\.gender==='boy'\?'selected':''\}>Boy<\/option><\/select><small class="muted">Optional\. Needed for SWA Red, women’s freestyle\.<\/small><\/label>/);
assert.match(family, /gender:\(document\.getElementById\('gender'\+i\)\|\|\{\}\)\.value\|\|''/);
// Choose training says so before the server would refuse it.
const register = read('app/register/screen.html');
assert.match(register, /notGirl=!!w&&p\?\.id==='Womens'&&!wrongGrade&&w\.gender!=='girl'/);
assert.match(register, /'SWA Red is women’s freestyle, for girls\. If '\+w\.name\+' is a girl, mark Girl on '\+w\.name\+' in My family, then come back\.'/);

// ---------- Colors: SWA Red red, events gold ----------
const css = read('public/savage.css');
assert.match(css, /--swa-prog-women:#C4222C; --swa-prog-women-ink:#FFFFFF;\n  --swa-prog-event:#E3A21A; --swa-prog-event-ink:#18191C;/);
const sandbox = {}; vm.runInNewContext(read('public/program-color.js'), sandbox);
assert.equal(sandbox.ProgramColor.cls({type: 'practice', program: 'Womens'}), ' prog prog-women');
assert.match(read('app/calendar/screen.html'), /const color=id=>id==='Womens'\?'women':/);
assert.match(portal, /function calendarProgramColor\(id\)\{return id==='Womens'\?'cal-women':/);
assert.match(read('app/practice-plans/screen.html'), /html body \.cal \.p-Womens,\.cal-key \.p-Womens\{background:var\(--swa-prog-women\)/);
assert.match(read('app/coach/screen.html'), /\.witem\.p-Womens\{background:var\(--swa-prog-women,#c4222c\)/);
assert.match(read('app/welcome/screen.html'), /const PROG_CLASS=\{Elementary:'development',Intermediate:'intermediate',Advanced:'advance',Womens:'women'\};/);
// Issue #454 (Justin: "put the programs in a line of 4"): on a wide screen the programs are one row, however many.
assert.match(read('app/welcome/screen.html'), /@media \(min-width:760px\)\{\.compare-switch\{display:none\}html body \.compare\{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:minmax\(0,1fr\)\}/);
assert.match(portal, /\.cols\.programs-row\{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:minmax\(0,1fr\)\}\.programs-row \.pair\{grid-template-columns:minmax\(0,1fr\)\}\}/, 'four across, the two prices stack so they fit');
assert.match(portal, /`<div class="cols programs-row">\$\{programs\.map\(/);
// Coaches can be given SWA Red.
assert.match(read('app/staff/screen.html'), /\['Advanced','SWA Advanced'\],\['Womens','SWA Red'\]\]/);
assert.ok(load('lib/coach-invites.ts').PROGRAM_IDS.includes('Womens'));

console.log('Passed: SWA Red, women’s freestyle: grades 7–12, girls, hidden until shown on the site, the Girl or boy field, Choose training’s note, red with events in gold, and coaches can teach it.');
