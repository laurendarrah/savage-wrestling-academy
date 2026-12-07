// Issue #521: small fixes from Justin's launch test pass (Dec 4–7).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = f => readFileSync(f, 'utf8');

// Phone numbers: a 10-digit US number (or 11 digits starting with 1) reads (570) 709-9105; anything else as typed.
const mod = {exports: {}};
vm.runInNewContext(ts.transpileModule(read('lib/phone.ts'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {module: mod, exports: mod.exports});
const {displayPhone} = mod.exports;
for (const [given, shown] of [['5705550100', '(570) 555-0100'], ['570-555-0100', '(570) 555-0100'], ['(570) 555 0100', '(570) 555-0100'], ['1 570 555 0100', '(570) 555-0100'],
  ['+1 (570) 555-0100', '(570) 555-0100'], ['555-0100', '555-0100'], ['+44 20 7946 0958', '+44 20 7946 0958'], ['', ''], [undefined, ''], [' 631.555.0188 ', '(631) 555-0188']])
  assert.equal(displayPhone(given), shown, String(given));
// The family home's own copy agrees with lib/phone.ts.
const family = read('app/family/screen.html');
const phoneText = vm.runInNewContext('(' + family.match(/const phoneText=(v=>\{[\s\S]*?\});\nfunction contactRows/)[1] + ')');
for (const given of ['5705550100', '1 570 555 0100', '555-0100', '+44 20 7946 0958', '']) assert.equal(phoneText(given), displayPhone(given), given);
assert.match(family, /row\('Parent',\[profile\.parentName,phoneText\(profile\.phone\)\]/);
assert.match(family, /emergency=\[profile\.emergencyContactName,phoneText\(profile\.emergencyContactPhone\)\]/);
const accounts = read('app/accounts/route.ts');
assert.match(accounts, /import \{ displayPhone \} from '\.\.\/\.\.\/lib\/phone';/);
assert.match(accounts, /\$\{family\.phone\?' · '\+escape\(displayPhone\(family\.phone\)\):''\}/);
assert.match(accounts, /emergency=\[family\.emergencyContactName,displayPhone\(family\.emergencyContactPhone\)\]/);

// Friday Night Live reads "Free for members" in the owner workspace when its member price is $0, as on the family side.
const portal = read('app/portal.html');
assert.match(portal, /nextLive\.memberCents!=null\?' · '\+\(nextLive\.memberCents===0\?'Free for members':usd\(nextLive\.memberCents\)\+' members'\):''/, 'the dashboard’s Coming up');
assert.match(portal, /sub:\(p\.memberCents===0\?'Free for members':formatPrice\(p\.memberCents\)\+' members'\)\+' \/ '\+formatPrice\(p\.nonMemberCents\)\+' non-members'/, 'the owner calendar');
assert.match(portal, /\$\{p\.memberCents===0\?'Free for members':formatPrice\(p\.memberCents\)\+' members'\} \/ \$\{formatPrice\(p\.nonMemberCents\)\} non-members<\/p>/, 'the extra practice list');
assert.doesNotMatch(portal, /is not included in monthly memberships/);

console.log('Passed: phone numbers read (570) 555-0100 on Families and the family home (as typed otherwise), and Friday Night Live reads Free for members in the owner workspace.');
