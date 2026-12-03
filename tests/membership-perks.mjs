// Issue #485 (Justin, Dec 3): the SWA membership perks, in his words, on the welcome page and under the monthly membership
// on Choose training. Each perk is real on the site: Friday Night Live's $0 member price (#476), 10% off camps and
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
  '<li><strong>10% Sibling Discount</strong> – Receive a membership discount for each additional sibling enrolled at SWA.</li>',
  '<li><strong>Exclusive Members-Only Opportunities</strong> – Access to special training sessions, guest clinicians, events and other exclusive wrestling opportunities.</li>'])
  assert.ok(list.includes(item), item);
assert.equal(perks(register), list, 'the same list on Choose training');
assert.match(welcome, /<section class="plain" aria-labelledby="perksTitle"><h2 id="perksTitle">Membership perks<\/h2><p>Being a member of Savage Wrestling Academy comes with more than just world-class wrestling instruction\. All active SWA members receive the following exclusive benefits:<\/p>/);
assert.match(register, /Extra practices such as Friday Night Live are booked one date at a time: free for members\./);
// Each perk is backed by the site.
const quotes = read('lib/quotes.ts');
assert.match(quotes, /member && \(event\.type === 'Camp' \|\| event\.type === 'Clinic'\)/, '10% off camps and clinics');
assert.match(quotes, /export const SIBLING_PERCENT = 10;/);
assert.match(quotes, /if \(event\.membersOnly && !member\) return fail\(403,/);

console.log('Passed: the membership perks, in Justin’s words, on the welcome page and Choose training, each backed by the site.');
