// The annual membership (issue #488; Justin, Dec 9 and Dec 10): 12 months, billed monthly, no automatic renewal, with the
// member perks. Until the owner confirms the attorney's approval and opens annual sales, it can be bought only while
// Stripe is in test mode (lib/checkout-config.ts annualSales), and the agreement below is the DRAFT sent to the attorney.
// The family sees it before paying, ticks a separate box for the 12-month commitment and signs with their name; the
// signed text, its version and the amounts are kept on the order (terms_accepted).
import {membershipTerm, paidThroughAfter} from './membership-term';

export const ANNUAL_MONTHS = 12;
// Change the version whenever the wording changes: every signed order keeps the version it was signed under.
export const ANNUAL_AGREEMENT_VERSION = 'draft-2026-12-10';
export const ANNUAL_AGREEMENT_IS_DRAFT = true;

const money = (cents: number) => '$' + (cents / 100).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const longDate = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric'});

// The 12 months: payments on the start day each month, the last one 11 months after the first. The membership ends on
// the day before the same date a year later (membershipTerm), and the practices it covers run through then.
export function annualTerm(start: string) {
  const end = membershipTerm(start).end;
  return {start, end, lastPayment: paidThroughAfter(start, ANNUAL_MONTHS - 1), months: ANNUAL_MONTHS};
}

// When Stripe stops the subscription: 23:00 UTC on the membership's last day. That is after the 12th payment and always
// before the 13th, which would fall on the next day at the time of the first checkout. No proration, so nothing is credited.
export function annualStopAt(end: string) {
  const [y, m, d] = end.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d, 23) / 1000);
}

export type AnnualFacts = {wrestler: string; program: string; cents: number; start: string; discount?: string | null};

// The short summary shown above the agreement, in plain words.
export function annualSummary(f: AnnualFacts) {
  const t = annualTerm(f.start), total = f.cents * ANNUAL_MONTHS;
  return `${f.wrestler}’s ${f.program} annual membership: ${ANNUAL_MONTHS} monthly payments of ${money(f.cents)}${f.discount ? ` (${f.discount})` : ''}, ${money(total)} in all. `
    + `The first payment is today, ${longDate(t.start)}, and the last on ${longDate(t.lastPayment)}. The membership ends on ${longDate(t.end)} and does not renew by itself.`;
}

// The agreement the family signs (the draft for the attorney, issue #488). Plain text, one paragraph per line.
export function annualAgreement(f: AnnualFacts) {
  const t = annualTerm(f.start), total = f.cents * ANNUAL_MONTHS;
  return [
    ...(ANNUAL_AGREEMENT_IS_DRAFT ? ['DRAFT for attorney review. While Stripe is in test mode this agreement is for testing only and no real payment is taken.'] : []),
    `Savage Wrestling Academy: Annual Membership Agreement (version ${ANNUAL_AGREEMENT_VERSION}).`,
    `1. Membership. This agreement is for ${f.wrestler}’s membership in ${f.program}, between Savage Wrestling Academy and the parent or guardian who signs below.`,
    `2. Term. The membership starts on ${longDate(t.start)} and ends on ${longDate(t.end)}, 12 months later. It does not renew automatically. To continue after ${longDate(t.end)}, you sign a new agreement.`,
    `3. Price and payments. ${ANNUAL_MONTHS} monthly payments of ${money(f.cents)}${f.discount ? ` (${f.discount})` : ''}, ${money(total)} in all. The first is charged today and each later one on the same day of the month, the last on ${longDate(t.lastPayment)}. Monthly billing does not make this a month-to-month membership: you are agreeing to all ${ANNUAL_MONTHS} payments, subject to your cancellation rights.`,
    `4. Payment authorization. You authorize the Academy, through its payment processor Stripe, to charge the card you provide ${money(f.cents)} each month for ${ANNUAL_MONTHS} months.`,
    '5. What is included. Every regular scheduled practice in the program, and the annual member perks: free Friday Night Live, 10% off Academy camps and clinics, the sibling discount and members-only events. Private lessons and other events are separate purchases. Practice days and times may change between semesters.',
    '6. Attendance. Not attending practice does not end the membership or reduce the payments.',
    '7. Pauses. If the Academy pauses the membership, no payments are charged during the pause and the end date moves later by the paused time.',
    '8. Missed payments. If a payment fails, you will be emailed and the card retried. A failed payment does not cancel the membership or the remaining payments.',
    '9. Cancellation. Your cancellation rights are being finalized with the Academy’s attorney. To ask to cancel, contact the Academy.',
    '10. Electronic signature and records. You agree to sign electronically. A copy of this agreement is kept with your membership in your family account.'
  ];
}

// The separate, unticked acknowledgment the family must tick before paying.
export function annualAcknowledgment(f: AnnualFacts) {
  return `I understand this is a ${ANNUAL_MONTHS}-month commitment of ${ANNUAL_MONTHS} monthly payments totaling ${money(f.cents * ANNUAL_MONTHS)}, that monthly billing does not make it month to month, and that missed practices do not end it.`;
}

// The email after an annual membership's first payment (issue #488): the 12 payments, the total, the dates, that it
// doesn't renew by itself, how to ask to cancel, and where the signed agreement is. Also lands in the family's Messages.
export function annualWelcome(f: AnnualFacts & {origin: string; email: string; address: string; orderId: string; testOnly: boolean}) {
  const t = annualTerm(f.start), total = f.cents * ANNUAL_MONTHS;
  return {
    subject: `Your annual membership for ${f.wrestler}: please keep this email`,
    body: [
      ...(f.testOnly ? ['Test mode: this annual membership was paid with a Stripe test card. No real money was taken.'] : []),
      `This confirms ${f.wrestler}’s ${f.program} annual membership at Savage Wrestling Academy, which started on ${longDate(t.start)}. Please keep this email for your records.`,
      `Payments: ${ANNUAL_MONTHS} monthly payments of ${money(f.cents)}${f.discount ? ` (${f.discount})` : ''}, ${money(total)} in all. The first was charged on ${longDate(t.start)}; the last is on ${longDate(t.lastPayment)}.`,
      `It ends on ${longDate(t.end)} and does not renew by itself. Before then we’ll ask whether you’d like to renew for another year, switch to month-to-month, or let it end.`,
      `What it includes: every regular scheduled practice in ${f.program}, free Friday Night Live, 10% off academy camps and clinics, the sibling discount and members-only events.`,
      `Your signed agreement: ${f.origin}/annual-agreement?order=${f.orderId}`,
      `To ask to cancel, contact the academy: ${f.email}, or in person at ${f.address}. Your cancellation rights are in your signed agreement.`
    ].join('\n\n')
  };
}
