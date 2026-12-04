// Issue #494 (Justin, Dec 4): "members should be able to attend friday night live for free, non-members should pay".
// Members book it free since #476 (its member price is $0) and it is a listed perk (#485). Nothing a family reads may
// still call it a separate purchase for members.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = f => readFileSync(f, 'utf8');
const files = ['lib/membership-renewal.ts', 'lib/quotes.ts', 'app/family/screen.html', 'app/booking/screen.html', 'app/membership-terms/screen.html'];
for (const f of files) {
  const s = read(f);
  assert.doesNotMatch(s, /Friday Night Live(, camps| are)[^.;]{0,80}separate purchase/, `${f}: Friday Night Live is not a separate purchase for members`);
  assert.doesNotMatch(s, /not included in memberships/i, `${f}: no "not included in memberships"`);
  assert.doesNotMatch(s, /including members/, `${f}: no "including members"`);
}

// The confirmation email after sign-up.
assert.match(read('lib/membership-renewal.ts'), /Friday Night Live is free for members: book each date ahead on the calendar\. Camps, clinics and private lessons are separate purchases, with 10% off camps and clinics for members\./);
// The family page: the membership card (three states) and the Purchases note.
const family = read('app/family/screen.html');
assert.equal(family.split('Friday Night Live is free for members; camps, clinics and private lessons are separate purchases.').length - 1, 3);
assert.match(family, /Friday Night Live is free for members \(book each date ahead\); non-members pay for each date\./);
// The terms page.
assert.match(read('app/membership-terms/screen.html'), /Friday Night Live is free for members\. Camps, clinics and private lessons are separate purchases, with 10% off camps and clinics for members\./);
// The booking page shows "Free for members" when the member price is $0, and the price otherwise.
const booking = read('app/booking/screen.html');
assert.match(booking, /\(selected\.memberCents===0\?'Free for members':money\(selected\.memberCents\)\+' members'\)\+' \/ '\+money\(selected\.nonMemberCents\)\+' non-members\. Book each date ahead\.'/);
assert.match(booking, /r\.memberCents===0\?'A membership perk · Non-members pay for each date':'Booked one date at a time'/);
// The review tells a non-member that it is free for members and the non-member price applies.
assert.match(read('lib/quotes.ts'), /: session\.memberCents === 0 \? `\$\{session\.name\} is free for members\. \$\{w\.name\} doesn’t have an active membership, so the non-member price applies\.`/);
// The owner's editor says to keep Friday Night Live's member price at $0.
assert.match(read('app/portal.html'), /Friday Night Live is free for members \(a membership perk\): keep its member price at \$0\./);

console.log('Passed: Friday Night Live reads free for members and paid for non-members everywhere a family looks, and the owner is told to keep its member price at $0.');
