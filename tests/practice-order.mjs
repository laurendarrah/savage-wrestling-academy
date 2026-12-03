// Issue #463 (Justin, Dec 3: "on the calendar always show the earlier practice first"): on a day with several programs,
// the earliest practice comes first, on the public calendar and every page fed by registrationCatalog(), and on the
// owner calendar. Programs at the same time keep their usual order.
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
const {registrationCatalog} = load('lib/registration-catalog.ts');
const settings = load('lib/workspace/settings.ts'), programs = load('lib/workspace/programs.ts');

const academy = {...settings.emptyAcademy()};
settings.hydratePrograms(academy, programs.starterPrograms());
const term = (program, day, start, end) => ({season: 'Winter', program, start: '2027-01-04', end: '2027-01-31', weekly: [{day, start, end}]});
// Mondays: SWA Development at 6:00 PM, SWA Intermediate at 6:00 PM, SWA Advanced at 4:30 PM.
academy.seasons = [term('Elementary', 'Monday', '18:00', '19:00'), term('Intermediate', 'Monday', '18:00', '19:30'), term('Advanced', 'Monday', '16:30', '18:00')];
const day = registrationCatalog(plain(academy), '2027-01', '2027-01-01').practices.filter(p => p.date === '2027-01-04');
assert.deepEqual(plain(day.map(p => p.program + ' ' + p.start)), ['Advanced 16:30', 'Elementary 18:00', 'Intermediate 18:00'],
  'earliest first; the same time keeps program order');
const all = registrationCatalog(plain(academy), '2027-01', '2027-01-01').practices;
assert.deepEqual(plain(all.map(p => p.date)), plain(all.map(p => p.date)).sort(), 'still in date order through the month');

// The owner calendar's day list sorts the same way.
assert.match(read('app/portal.html'), /function dayPractices\(date\)\{return programs\.filter\(p=>calShown\(p\.id\)&&practiceSlot\(p,date\)\)\.map\([^\n]*\)\)\.sort\(\(a,b\)=>a\.slot\.start\.localeCompare\(b\.slot\.start\)\)\}/);
// The coach week already did (issue #189).
assert.match(read('app/coach/screen.html'), /items:items\.sort\(\(a,b\)=>\(a\.start\|\|'99'\)\.localeCompare\(b\.start\|\|'99'\)/);

console.log('Passed: each day lists the earliest practice first, on the public calendar, the pages that share its list, and the owner calendar.');
