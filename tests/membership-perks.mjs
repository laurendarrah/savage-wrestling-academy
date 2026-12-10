// Issue #485 (Justin, Dec 3): the SWA membership perks, in his words, on the welcome page and on Choose training. Since
// #488 (Justin, Dec 9) they are the annual membership's perks only: flexible training and walk-ins don't include them. Each perk is real on the site: Friday Night Live's $0 member price (#476), 10% off camps and
// clinics (lib/quotes.ts), the sibling discount (#486) and members-only camps and events (#487).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = f => readFileSync(f, 'utf8');
const perks = s => (s.match(/<ul class="perks">[\s\S]*?<\/ul>/) ?? [''])[0];
const welcome = read('app/welcome/screen.html'), register = read('app/register/screen.html');
const list = perks(register);
for (const item of [
  '<li><strong>FREE Friday Night Live</strong> – Additional live wrestling and competitive match experience at no extra cost.</li>',
  '<li><strong>10% Off Camps &amp; Clinics</strong> – Save on all SWA-hosted camps and clinics.</li>',
  '<li><strong>10% Sibling Discount</strong> – Receive a discount on each additional sibling’s annual membership.</li>',
  '<li><strong>Exclusive Members-Only Opportunities</strong> – Access to special training sessions, guest clinicians, events and other exclusive wrestling opportunities.</li>'])
  assert.ok(list.includes(item), item);
// The welcome page (issue #534) shows the perks inside the annual membership option, only once it is for sale.
assert.match(welcome, /<li>12-month commitment, billed monthly<\/li><li>Every scheduled practice in your program<\/li><li>Free Friday Night Live<\/li><li>10% off camps and clinics<\/li><li>10% sibling discount<\/li><li>Members-only opportunities<\/li>/);
assert.match(welcome, /if\(monthly\)cards\.push\('<article class="wcard option'\+\(annualOpen\?' is-featured':' is-soon'\)/, 'coming soon until the annual membership is for sale, then featured (#536)');
assert.doesNotMatch(welcome, /<h2 id="perksTitle">/, 'no standalone perks section');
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
