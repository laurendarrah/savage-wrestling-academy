// Issue #485 (Justin, Dec 3): the SWA membership perks, in his words, on the welcome page and on Choose training. Since
// #488 (Justin, Dec 9) they are the annual membership's perks only: flexible training and walk-ins don't include them. Each perk is real on the site: Friday Night Live's $0 member price (#476), 10% off camps and
// clinics (lib/quotes.ts), the sibling discount (#486) and members-only camps and events (#487).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = f => readFileSync(f, 'utf8');
const perks = s => (s.match(/<ul class="perks">[\s\S]*?<\/ul>/) ?? [''])[0];
const welcome = read('app/welcome/screen.html'), register = read('app/register/screen.html');
const list = perks(welcome);
for (const item of [
  '<li><strong>FREE Friday Night Live</strong> – Additional live wrestling and competitive match experience at no extra cost.</li>',
  '<li><strong>10% Off Camps &amp; Clinics</strong> – Save on all SWA-hosted camps and clinics.</li>',
  '<li><strong>10% Sibling Discount</strong> – Receive a discount on each additional sibling’s annual membership.</li>',
  '<li><strong>Exclusive Members-Only Opportunities</strong> – Access to special training sessions, guest clinicians, events and other exclusive wrestling opportunities.</li>'])
  assert.ok(list.includes(item), item);
assert.equal(perks(register), list, 'the same list on Choose training');
assert.match(welcome, /<h2 id="optionsTitle">Ways to train<\/h2><ul class="perks options"><li><strong>Annual membership<\/strong> – 12 months, billed monthly\. Every practice in your program, plus the member perks below\. <span class="soon" data-annual-soon>Coming soon\.<\/span><\/li><li><strong>Flexible training<\/strong> – Billed monthly with no commitment: cancel future months anytime\. Every practice in your program, without the member perks\.<\/li><li><strong>Walk-in<\/strong>/);
assert.match(welcome, /<h2 id="perksTitle">Annual membership perks<\/h2><p>Being a member of Savage Wrestling Academy comes with more than just world-class wrestling instruction\. Annual members receive the following exclusive benefits:<\/p>/);
assert.match(register, /<strong>Annual membership perks<\/strong> <span class="soon">\(annual membership coming soon\)<\/span>\. Flexible training and walk-ins don’t include them\./);
assert.match(register, /Extra practices such as Friday Night Live are booked one date at a time; Friday Night Live is free for annual members\./);
// Each perk is backed by the site.
const quotes = read('lib/quotes.ts');
assert.match(quotes, /member && \(event\.type === 'Camp' \|\| event\.type === 'Clinic'\)/, '10% off camps and clinics');
assert.match(quotes, /export const SIBLING_PERCENT = 10;/);
assert.match(quotes, /if \(event\.membersOnly && !member\) return fail\(403,/);
// Annual only (#488): the perks and the sibling discount look for an annual membership (a 12-month commitment, or the
// old upfront year), never a flexible training membership.
assert.match(quotes, /export const ANNUAL_SQL = \(t = ''\) => `\(\$\{t\}kind='annual' OR \(\$\{t\}kind='monthly' AND json_extract\(\$\{t\}pricing,'\$\.commitment\.months'\) IS NOT NULL\)\)`;/);
assert.match(quotes, /return \(await hasScholarship\(userId, wrestlerId\)\) \|\| await annualMembership\(userId, wrestlerId, today\);/);
assert.match(read('lib/siblings.ts'), /status='paid' AND \$\{ANNUAL_SQL\(\)\} AND term_start/);

console.log('Passed: the annual membership perks, in Justin’s words, on the welcome page and Choose training, each backed by the site, for annual members only.');
