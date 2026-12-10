// Issue #485 (Justin, Dec 3): the SWA membership perks, in his words, on the welcome page and on Choose training. Since
// #488 (Justin, Dec 9) they are the annual membership's perks only: month-to-month and walk-ins don't include them. Each perk is real on the site: Friday Night Live's $0 member price (#476), 10% off camps and
// clinics (lib/quotes.ts), the sibling discount (#486) and members-only camps and events (#487).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = f => readFileSync(f, 'utf8');
const welcome = read('app/welcome/screen.html'), register = read('app/register/screen.html');
// Listed once (issue #540): in the annual membership option on the welcome page, marked coming soon until it is for sale,
// then featured (#536). Register says it in one line and links there.
assert.match(welcome, /<h3>Annual membership<\/h3><ul><li>12-month commitment, billed monthly<\/li><li>Every scheduled practice in your program<\/li><li>'\+esc\(fnl\)\+'<\/li><li>10% off camps and clinics<\/li><li>'\+esc\(sibling\)\+'<\/li><li>Members-only opportunities<\/li><\/ul>/);
assert.match(welcome, /const fnl='Free Friday Night Live'\+\(fnlCents\?' \(a '\+money\(fnlCents\)\+' value each time\)':''\);/, 'each perk says what it is worth (#540)');
assert.match(welcome, /if\(monthly\)cards\.push\('<article class="wcard option'\+\(annualOpen\?' is-featured':' is-soon'\)/, 'coming soon until the annual membership is for sale, then featured (#536)');
assert.doesNotMatch(welcome, /<h2 id="perksTitle">/, 'no standalone perks section');
assert.match(register, /<p><strong>Annual membership<\/strong> <span class="soon">\(coming soon\)<\/span> adds the member perks: free Friday Night Live, 10% off camps and clinics, a sibling discount and members-only events\. <a href="\/welcome#memberships" target="_blank" rel="noopener">See what each option includes<\/a>\.<\/p>/);
assert.doesNotMatch(register, /<ul class="perks">/, 'not a second full list on Choose training');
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
