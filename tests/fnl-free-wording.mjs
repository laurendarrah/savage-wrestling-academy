// Issue #494 (Justin, Dec 4): "members should be able to attend friday night live for free, non-members should pay".
// Since #488 (Justin, Dec 9) the perks are for annual members only: Friday Night Live is free for annual members, and
// flexible training (the monthly membership with no commitment) and walk-ins pay for each date. Every place a family
// reads says so, and nothing calls Friday Night Live free for plain "members" any more.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = f => readFileSync(f, 'utf8');
const files = ['lib/membership-renewal.ts', 'lib/quotes.ts', 'app/family/screen.html', 'app/booking/screen.html', 'app/membership-terms/screen.html', 'app/register/screen.html', 'app/help/screen.html', 'app/welcome/screen.html'];
for (const f of files) {
  const s = read(f);
  assert.doesNotMatch(s, /Free for members|free for members/, `${f}: Friday Night Live is free for annual members, not every member`);
  assert.doesNotMatch(s, /not included in memberships/i, `${f}: no "not included in memberships"`);
  assert.doesNotMatch(s, /including members/, `${f}: no "including members"`);
}

// The confirmation email after a flexible training sign-up: no perks.
assert.match(read('lib/membership-renewal.ts'), /A month-to-month membership doesn’t include the annual member perks: Friday Night Live \(book each date ahead on the calendar\), camps, clinics and private lessons are separate purchases\./);
// The family page: the membership card's perks line (annual or flexible) and the Purchases note.
const family = read('app/family/screen.html');
assert.match(family, /const perks=m\.kind==='annual'\|\|m\.commitment\?'Friday Night Live is free for annual members; camps and clinics are 10% off; private lessons are separate purchases\.':'Month-to-month doesn’t include the annual member perks: Friday Night Live, camps, clinics and private lessons are separate purchases\.'/);
assert.match(family, /Friday Night Live is booked one date at a time: free for annual members, paid each date otherwise\./);
// The terms page.
assert.match(read('app/membership-terms/screen.html'), /Free Friday Night Live, 10% off camps and clinics, the sibling discount and members-only events are perks of the annual membership; the month-to-month membership doesn’t include them\./);
// The booking page shows "Free for annual members" when the member price is $0, and the prices otherwise.
const booking = read('app/booking/screen.html');
assert.match(booking, /\(selected\.memberCents===0\?'Free for annual members':money\(selected\.memberCents\)\+' annual members'\)\+' \/ '\+money\(selected\.nonMemberCents\)\+' everyone else\. Book each date ahead\.'/);
assert.match(booking, /r\.memberCents===0\?'An annual membership perk · Everyone else pays for each date':'Booked one date at a time'/);
// The review tells everyone else that it is free for annual members and the regular price applies.
assert.match(read('lib/quotes.ts'), /: session\.memberCents === 0 \? `\$\{session\.name\} is free for annual members\. \$\{w\.name\} doesn’t have an active annual membership, so the regular price applies\.`/);
// The owner's editor says to keep Friday Night Live's member price at $0, and who pays the non-member price.
assert.match(read('app/portal.html'), /Friday Night Live is free for annual members \(an annual membership perk\): keep its member price at \$0\. Month-to-month and walk-ins pay the non-member price\./);

console.log('Passed: Friday Night Live reads free for annual members and paid for flexible training and walk-ins everywhere a family looks, and the owner is told to keep its member price at $0.');
