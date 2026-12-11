// Issue #540 (Justin, Dec 10: "can we still list it and I can just make it the same price"): Programs & pricing has an
// Annual price per month next to the monthly and walk-in prices. Empty means the same as the monthly price. The server
// checks it, the change log names it, the public data carries it, and the welcome page's annual line shows it.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = f => readFileSync(f, 'utf8');
function load(file, deps = {}) {
  const module = {exports: {}};
  const out = ts.transpileModule(read(file), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}}).outputText;
  vm.runInNewContext(out, {module, exports: module.exports, Intl, Date, URL, require: name => {
    if (name in deps) return deps[name];
    if (name.startsWith('./')) return load('lib/' + (file.startsWith('lib/workspace/') ? 'workspace/' : '') + name.slice(2) + '.ts');
    if (name.startsWith('../')) return load('lib/' + name.slice(3) + '.ts');
    throw Error('unexpected ' + name);
  }});
  return module.exports;
}

// The form: empty is the monthly price (nothing saved); a price is saved in cents; a bad one is refused.
const {programFromForm} = load('lib/workspace/pricing.ts');
const saved = {id: 'Intermediate', name: 'SWA Intermediate', grades: 'Grades 7–12', description: '', priceCents: 20000, walkInPriceCents: 4000};
const form = extra => ({name: 'SWA Intermediate', grades: 'Grades 7–12', description: '', price: '200.00', walkInPrice: '40.00', annualPrice: '', ...extra});
assert.equal(programFromForm(saved, form()).value.annualPriceCents, undefined, 'empty: the monthly price');
assert.equal(programFromForm(saved, form({annualPrice: '180.00'})).value.annualPriceCents, 18000);
assert.equal(programFromForm(saved, form({annualPrice: '-1'})).error, 'Enter a valid annual price.');
const {annualPrice, ...old} = form(); assert.equal(programFromForm(saved, old).value.annualPriceCents, undefined, 'an older form without the box');

// The owner's box, with its hint.
const portal = read('app/portal.html');
assert.match(portal, /<label>Annual price per month \(\$\)<input name="annualPrice" type="number"[^>]*value="\$\{p\.annualPriceCents===undefined\?'':W\.dollarsText\(p\.annualPriceCents\)\}" placeholder="\$\{W\.dollarsText\(p\.priceCents\)\}"/);
assert.match(portal, /Annual price: what the annual membership \(coming soon\) costs each month\. Leave it empty to use the monthly price\./);

// The server refuses a bad saved value, like the other prices.
const validation = read('lib/academy-validation.ts');
assert.match(validation, /p\.annualPriceCents!==undefined&&\(!Number\.isInteger\(p\.annualPriceCents\)\|\|p\.annualPriceCents<0\|\|p\.annualPriceCents>1000000\)\)\) return false;/);
// The change log names it.
assert.match(read('lib/academy-changes.ts'), /`\$\{p\.name\} annual \$\{money\(was\.annualPriceCents \?\? was\.priceCents\)\} → \$\{money\(p\.annualPriceCents \?\? p\.priceCents\)\} a month`/);

// The public data: the owner's annual price, else the monthly price.
const {registrationCatalog} = load('lib/registration-catalog.ts');
const state = {programNamingVersion: 2, programs: [{...saved, annualPriceCents: 18000}, {id: 'Elementary', name: 'SWA Development', grades: 'Grades K–6', description: '', priceCents: 20000}], seasons: []};
const programs = registrationCatalog(state, '2026-12', '2026-12-10').programs;
assert.deepEqual(programs.map(p => [p.id, p.monthlyCents, p.annualMonthlyCents]), [['Intermediate', 20000, 18000], ['Elementary', 20000, 20000]]);

// The welcome page's annual line uses it.
assert.match(read('app/welcome/screen.html'), /\(p\.annualMonthlyCents\?\?p\.monthlyCents\)!=null\?\['Savage Annual Membership',money\(p\.annualMonthlyCents\?\?p\.monthlyCents\)\+'\/month',!annualOpen\]:null/);

console.log('Passed: Programs & pricing has an annual price per month (empty: the monthly price), checked by the server, named in the change log, in the public data, and on the welcome page.');

// Issue #552 (Justin, Dec 11): on Programs & pricing the prices read walk-in, monthly, annual, and so does the Publish
// confirmation.
{
  const portal = readFileSync('app/portal.html', 'utf8');
  const walk = portal.indexOf('<label>Walk-in price ($)<input name="walkInPrice"'), month = portal.indexOf('<label>Monthly price ($)<input name="price"'), year = portal.indexOf('<label>Annual price per month ($)<input name="annualPrice"');
  assert.ok(walk > 0 && walk < month && month < year, 'walk-in, then monthly, then annual');
  assert.match(portal, /<div class="pair"><label>Walk-in price \(\$\)<input name="walkInPrice"/);
  assert.match(portal, /formatPrice\(p\.walkInPriceCents\)\+' walk-in, '\)\+formatPrice\(p\.priceCents\)\+' a month'\+\(p\.annualPriceCents==null\?'':', '\+formatPrice\(p\.annualPriceCents\)\+' a month annual'\)/, 'the Publish confirmation lists them in the same order');
  console.log('Passed: Programs & pricing lists the walk-in, monthly and annual prices in that order (#552).');
}
