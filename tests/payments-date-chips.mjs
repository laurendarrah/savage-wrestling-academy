// The Payments page's This month and Today chips (issue #429). On the 1st of a month the two cover the same dates; the
// one chosen last is the one pressed, so choosing Today shows today's payments instead of turning both chips off and
// clearing the dates (which is what it did before). Runs the page's own chip code in a sandbox with the date fixed.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const script = readFileSync('app/payments/screen.html', 'utf8').match(/<script>([\s\S]*?)<\/script>/g).map(s => s.slice(8, -9)).join('\n');
const start = script.indexOf('const monthStart='), end = script.indexOf('for(const id in chips)$(id).onclick');
assert.ok(start > 0 && end > start, 'the chip code is on the page');
const chipCode = script.slice(start, end);

function page(day) {
  const els = {};
  const el = id => els[id] ??= {id, value: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }};
  const ctx = vm.createContext({$: el, today: () => day, loadPayments: async () => vm.runInContext('syncChips()', ctx), say() {}});
  vm.runInContext(chipCode, ctx);
  // As the page starts: This month.
  el('from').value = day.slice(0, 8) + '01'; el('to').value = day; vm.runInContext('syncChips()', ctx);
  const pressed = () => ['thisMonth', 'today'].filter(id => el(id).attrs['aria-pressed'] === 'true');
  const click = id => vm.runInContext(`chip(${JSON.stringify(id)})`, ctx);
  return {el, pressed, click};
}

// The 1st of the month: the same dates, one chip pressed at a time.
let p = page('2026-12-01');
assert.deepEqual(p.pressed(), ['thisMonth'], 'the page opens on This month only');
p.click('today');
assert.deepEqual(p.pressed(), ['today'], 'Today is pressed after choosing it');
assert.equal(p.el('from').value, '2026-12-01'); assert.equal(p.el('to').value, '2026-12-01');
p.click('thisMonth');
assert.deepEqual(p.pressed(), ['thisMonth']);
p.click('thisMonth');
assert.deepEqual(p.pressed(), [], 'choosing the pressed chip again turns it off');
assert.equal(p.el('from').value, ''); assert.equal(p.el('to').value, '');
p.click('today'); p.click('today');
assert.deepEqual(p.pressed(), []); assert.equal(p.el('from').value, '');

// Any other day: the ranges differ and behave as before.
p = page('2026-12-15');
assert.deepEqual(p.pressed(), ['thisMonth']);
p.click('today');
assert.deepEqual(p.pressed(), ['today']); assert.equal(p.el('from').value, '2026-12-15');
p.click('thisMonth');
assert.deepEqual(p.pressed(), ['thisMonth']); assert.equal(p.el('from').value, '2026-12-01');
p.click('today'); p.click('today');
assert.deepEqual(p.pressed(), []);

console.log('Passed: Payments This month and Today chips, on the 1st of a month and on any other day.');
