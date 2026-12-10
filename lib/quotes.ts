// Server-side prices for every purchasable item. The registration and booking review screens and
// Stripe checkout all use these functions, so a family is always charged exactly what they reviewed.
// The browser never supplies an amount.
import {annualAcknowledgment, annualAgreement, annualSummary, annualTerm, ANNUAL_AGREEMENT_IS_DRAFT, ANNUAL_AGREEMENT_VERSION, ANNUAL_MONTHS} from './annual-agreement';
import {annualSales} from './checkout-config';
import {env} from 'cloudflare:workers';
import {teamCodeDiscount} from './academy-validation';
import {familyProfile, checkCompetitionAccess} from './program-approval';
import {registrationCatalog} from './registration-catalog';
import {hasScholarship} from './scholarships';
import {fridayLiveSchedule} from './friday-live';
import {publicSchedule, academyToday} from './public-schedule';
import {eventSlots, seatsLeft} from './capacity';
import {cardProblem} from './usaw';
import {dayDate, dayTime} from './datetime';
import {waiverProblem} from './waivers';
import {lessonOpening, lessonSettings, lessonHolders, mayJoin} from './lessons';
import {PROGRAM_ON} from './transfers';
import {NOT_FROZEN} from './freeze-dates';
import {renewalDisclosure} from './membership-renewal';
import {PROGRAM_IDS} from './program-names';

// No 'annual': a membership paid upfront for the year is not sold (decision Q9 in #197, issue #210). Orders of that
// kind made before then still count as memberships below and in the roster, transfers and family history.
export type ChargeKind = 'walkin' | 'monthly' | 'event' | 'live' | 'lesson';
export type Charge = {
  kind: ChargeKind;
  program: string | null;
  itemId: string;
  itemLabel: string;
  dates: string[];
  baseCents: number;
  discountCents: number;
  amountCents: number;
  pricing: Record<string, unknown>;
  dedupeKey: string;
};
export type Quote =
  | {ok: true; review: Record<string, unknown>; charge: Charge | null; wrestler: {id: string; name: string}}
  | {ok: false; status: number; error: string; extra?: Record<string, unknown>};

// ownerRecording: the owner is recording a payment taken at the academy, so a private lesson group needs no invite code.
// cashMonth (issue #451): the owner records a month of membership paid at the academy. A month already running doesn't
// stop it: the new month starts where the paid one ends (lib/offline-payments.ts cashMonthTerm).
export type QuoteOptions = {checkoutKinds?: ReadonlySet<string>; ownerRecording?: boolean; cashMonth?: boolean};
// The review wording depends on whether this kind of purchase can be paid online yet.
const tail = (opts: QuoteOptions | undefined, kind: ChargeKind | null) =>
  kind && opts?.checkoutKinds?.has(kind)
    ? ' Continue to secure checkout to complete registration.'
    : ' Online payment isn’t open yet. To book, pay the academy; your spot is confirmed once the academy records your payment.';
const fail = (status: number, error: string, extra?: Record<string, unknown>): Quote => ({ok: false, status, error, ...(extra ? {extra} : {})});

async function academyState(): Promise<any> {
  const row = await env.DB!.prepare("SELECT payload FROM academy_state WHERE id='academy'").first<{payload: string}>();
  return row ? JSON.parse(row.payload) : {};
}

// A paused monthly membership (#313) for this wrestler in this program: the family restarts it with a new sign-up.
export async function pausedMembership(userId: string, wrestlerId: string, program: string) {
  return await env.DB!.prepare(`SELECT o.id FROM orders o JOIN subscriptions s ON s.order_id=o.id
    WHERE o.user_id=? AND o.wrestler_id=? AND o.program=? AND o.kind='monthly' AND o.status='paid' AND s.status='paused' ORDER BY o.created_at DESC LIMIT 1`)
    .bind(userId, wrestlerId, program).first<{id: string}>();
}

// A wrestler counts as a member when they hold an active scholarship or a paid membership whose term covers today.
// 'annual' is kept here so a membership paid upfront before #210 still counts until its term ends.
// practicing: only a membership the wrestler can practice under that day, so not one frozen (issue #443).
// A frozen membership is still the wrestler's membership: it still stops a second sign-up and keeps member prices.
export async function paidMembership(userId: string, wrestlerId: string, today: string, program?: string, practicing = false) {
  const row = await env.DB!.prepare(
    `SELECT id, kind, program, term_start, term_end FROM orders
     WHERE user_id=? AND wrestler_id=? AND status='paid' AND kind IN ('annual','monthly')
       AND term_start<=? AND term_end>=? ${program ? `AND ${PROGRAM_ON}=?` : ''} ${practicing ? `AND ${NOT_FROZEN('orders')}` : ''}
     ORDER BY term_end DESC LIMIT 1`
  ).bind(...[userId, wrestlerId, today, today, ...(program ? [today, program] : []), ...(practicing ? [today, today] : [])]).first<{id: string; kind: string; program: string; term_start: string; term_end: string}>();
  return row ?? null;
}
// Annual membership (issue #488; Justin, Dec 9): 12 months, billed monthly. It is a monthly membership whose pricing
// carries a `commitment`; a membership paid upfront for the year before #210 ('annual') counts too. Month-to-month
// (month to month, no commitment) is a monthly membership without one. Pass the orders table's alias, if any.
export const ANNUAL_SQL = (t = '') => `(${t}kind='annual' OR (${t}kind='monthly' AND json_extract(${t}pricing,'$.commitment.months') IS NOT NULL))`;
// Sibling discount (issue #486; Justin, Dec 3: "10% Sibling Discount – Receive a membership discount for each additional
// sibling enrolled at SWA"). Annual memberships only (issue #488; Justin, Dec 9): a wrestler signing up for an annual
// membership while a brother or sister in the same family account has an active full-price annual membership gets 10%
// off, for as long as a full-price sibling stays active (lib/siblings.ts keeps that true later). Month-to-month has no
// sibling discount. Not combined with a team code: the bigger discount applies.
export const SIBLING_PERCENT = 10;
export async function fullPriceSibling(userId: string, wrestlerId: string, today: string) {
  return !!(await env.DB!.prepare(`SELECT 1 FROM orders WHERE user_id=? AND wrestler_id<>? AND status='paid' AND ${ANNUAL_SQL()}
    AND term_start<=? AND term_end>=? AND COALESCE(json_extract(pricing,'$.sibling'),0)=0 LIMIT 1`).bind(userId, wrestlerId, today, today).first());
}
// The member perks (issue #488; Justin, Dec 9): Friday Night Live free, 10% off camps and clinics, members-only events.
// Only an active annual membership whose paid term covers today, or an active scholarship (which keeps the perks it had
// until Justin decides otherwise on #488). Month-to-month and walk-ins pay the non-member prices. A paused annual
// membership is still the wrestler's membership and keeps member prices.
export async function annualMembership(userId: string, wrestlerId: string, today: string) {
  return !!(await env.DB!.prepare(`SELECT 1 FROM orders WHERE user_id=? AND wrestler_id=? AND status='paid' AND ${ANNUAL_SQL()}
    AND term_start<=? AND term_end>=? LIMIT 1`).bind(userId, wrestlerId, today, today).first());
}
export async function isMember(userId: string, wrestlerId: string, today: string) {
  return (await hasScholarship(userId, wrestlerId)) || await annualMembership(userId, wrestlerId, today);
}

// Memberships and walk-ins for the three programs. Mirrors the original /api/registration review rules.
// A membership is month to month (decided Nov 13, 2026 on #2, issue #314): the program's monthly price, with a team
// code's discount, charged every month until canceled. A wrestler moving to another program keeps that price.
export async function quoteMembership(userId: string, input: any, opts?: QuoteOptions): Promise<Quote> {
  // The annual membership (issue #488): 12 months billed monthly, for sale once opened, and in test mode until then. A
  // year paid upfront is never offered (#210).
  if (input?.plan === 'annual' && annualSales() === 'closed') return fail(400, 'The annual membership isn’t open yet. Choose month-to-month or a walk-in.');
  if (!input || typeof input.wrestlerId !== 'string' || !(PROGRAM_IDS as readonly string[]).includes(input.program) || !['monthly', 'walkin', 'annual'].includes(input.plan))
    return fail(400, 'Choose a saved wrestler, program, and plan.');
  const profile = await familyProfile(userId), w = profile?.wrestlers.find(w => w.id === input.wrestlerId);
  if (!w) return fail(404, 'Saved wrestler not found in your family account.');
  const blocked = await checkCompetitionAccess(userId, input.program, w);
  if (blocked) return fail(403, blocked);
  if (await hasScholarship(userId, w.id, input.program))
    return fail(409, 'This wrestler already has an active scholarship in this program. Regular scheduled practices are included. View the scholarship in your family account.');
  const today = academyToday();
  const date = typeof input.date === 'string' ? input.date : '';
  if (input.plan === 'walkin' && (!/^\d{4}-(0[1-9]|1[0-2])-\d\d$/.test(date) || date < today)) return fail(400, 'Choose an upcoming scheduled practice.');
  const state = await academyState();
  const catalog = registrationCatalog(state, input.plan === 'walkin' ? date.slice(0, 7) : today.slice(0, 7), today);
  const p = catalog.programs.find((p: any) => p.id === input.program);
  if (!p) return fail(409, 'This program is no longer available. Refresh your options.');
  const practice = input.plan === 'walkin' ? catalog.practices.find(s => s.program === input.program && s.date === date && s.id === input.practiceId) : null;
  if (input.plan === 'walkin' && !practice) return fail(409, 'This practice changed or is unavailable. Refresh the schedule.');
  const membership = input.plan !== 'walkin';
  // The annual membership is a monthly membership with a 12-month commitment (#488); month-to-month has none.
  const commitment = input.plan === 'annual';
  // A paused membership (#313) is restarted with a new sign-up from today, with no back pay, even on its last paid day.
  const paused = membership ? await pausedMembership(userId, w.id, p.id) : null;
  const active = membership ? await paidMembership(userId, w.id, today, p.id) : null;
  if (active && active.id !== paused?.id && !opts?.cashMonth)
    return fail(409, 'This wrestler already has an active paid membership in this program. View it in your family account.');
  // A member is never charged for a practice the membership already covers (issue #272): the same check stops a
  // walk-in at the academy (lib/offline-payments.ts) and a cash booking (lib/cash-bookings.ts).
  if (!membership && await paidMembership(userId, w.id, date, p.id, true))
    return fail(409, `${w.name}'s membership already covers ${p.name} practices on ${dayDate(date)}, so there is nothing to pay for this walk-in. Just come to practice.`);
  // Decision #67: no booking without a USA Wrestling card valid on the session date (membership: purchase date).
  const card = await cardProblem(userId, w, [input.plan === 'walkin' ? date : today]);
  if (card) return fail(403, card, {usawRequired: true});
  const waiver = await waiverProblem(userId, w, [input.plan === 'walkin' ? date : today]);
  if (waiver) return fail(403, waiver, {waiverRequired: true});
  // Annual: the owner's annual price per month (#540), else the monthly price.
  const baseCents = input.plan === 'walkin' ? p.walkInCents : commitment ? p.annualMonthlyCents : p.monthlyCents;
  const coded = teamCodeDiscount(state.teamCodes ?? [], input.teamCode, p.id, input.plan, baseCents);
  if ('error' in coded) return fail(400, coded.error);
  let pricing = coded, sibling: {percent: number; cents: number} | null = null;
  if (membership && commitment && baseCents !== null && coded.cents !== null && await fullPriceSibling(userId, w.id, today)) {
    const off = Math.round(baseCents * SIBLING_PERCENT / 100);
    if (baseCents - off < coded.cents) { sibling = {percent: SIBLING_PERCENT, cents: off}; pricing = {cents: baseCents - off, discount: null}; }
  }
  // Annual (#488): the 12 months, the total and the agreement the family signs before paying.
  const annual = commitment && pricing.cents !== null ? (() => {
    const facts = {wrestler: w.name, program: p.name, cents: pricing.cents!, start: today, discount: sibling ? `${sibling.percent}% sibling discount` : null};
    return {...annualTerm(today), totalCents: pricing.cents! * ANNUAL_MONTHS, version: ANNUAL_AGREEMENT_VERSION, draft: ANNUAL_AGREEMENT_IS_DRAFT, testOnly: annualSales() !== 'open',
      summary: annualSummary(facts), agreement: annualAgreement(facts), acknowledgment: annualAcknowledgment(facts)};
  })() : null;
  const review = {
    wrestlerName: w.name, grade: w.grade, programName: p.name, programId: p.id, plan: input.plan, baseCents,
    cents: pricing.cents, discount: pricing.discount, sibling, practice,
    // The automatic-renewal terms shown beside the consent tick (NY GBL §527-a), and the first billing day: today.
    renewal: membership ? (commitment ? 'annual' : 'monthly') : null, termsStatus: membership ? (commitment ? 'draft' : 'final') : null, termsUrl: membership && !commitment ? '/membership-terms' : null,
    billingStart: membership ? today : null, restart: !!paused, annual,
    renewalTerms: membership && !commitment && pricing.cents !== null ? renewalDisclosure({wrestler: w.name, program: p.name, cents: pricing.cents, start: today}) : null
  };
  let charge: Charge | null = null;
  if (baseCents !== null && pricing.cents !== null) {
    // An annual membership is charged as a monthly membership whose pricing carries the commitment (ANNUAL_SQL).
    const kind: ChargeKind = commitment ? 'monthly' : input.plan;
    charge = {
      kind, program: p.id,
      itemId: kind === 'walkin' ? String(practice!.id) : p.id,
      itemLabel: kind === 'walkin' ? `${p.name} walk-in` : commitment ? `${p.name}: annual membership` : `${p.name}: monthly membership`,
      dates: kind === 'walkin' ? [date] : [],
      baseCents, discountCents: baseCents - pricing.cents, amountCents: pricing.cents,
      pricing: {plan: commitment ? 'annual' : kind, teamCode: sibling ? null : input.teamCode ? String(input.teamCode).trim().toUpperCase() : null, discount: pricing.discount ?? null, ...(sibling ? {sibling: true} : {}),
        ...(annual ? {commitment: {months: ANNUAL_MONTHS, start: annual.start, end: annual.end, lastPayment: annual.lastPayment, totalCents: annual.totalCents, version: annual.version}} : {})},
      dedupeKey: [userId, w.id, kind, p.id, kind === 'walkin' ? date : today].join('|')
    };
  }
  return {ok: true, review, charge, wrestler: {id: w.id, name: w.name}};
}

// Camps, clinics, events, Friday Night Live and private lessons. Mirrors the original /api/booking-review rules,
// with one change: a paid membership now qualifies for member pricing, not only an active scholarship.
export async function quoteBooking(userId: string, input: any, opts?: QuoteOptions): Promise<Quote> {
  if (!input || typeof input.wrestlerId !== 'string' || !['lesson', 'event', 'live'].includes(input.type)) return fail(400, 'Choose a saved wrestler and offering.');
  const family = await familyProfile(userId), w = family?.wrestlers.find(w => w.id === input.wrestlerId);
  if (!w) return fail(404, 'Saved wrestler not found in your account.');
  const today = academyToday();
  const member = await isMember(userId, w.id, today);
  const state = await academyState();
  const catalog = publicSchedule(state, today.slice(0, 7), today);
  const wrestler = {id: w.id, name: w.name};
  if (input.type === 'live') {
    if (typeof input.date !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(input.date) || input.date < today) return fail(400, 'Choose an upcoming practice date.');
    const session = fridayLiveSchedule(state, input.date.slice(0, 7), today).find(s => s.date === input.date && s.id === input.id);
    if (!session) return fail(409, 'This practice is no longer available on that date.');
    const card = await cardProblem(userId, w, [session.date]);
    if (card) return fail(403, card, {usawRequired: true});
    const waiver = await waiverProblem(userId, w, [session.date]);
    if (waiver) return fail(403, waiver, {waiverRequired: true});
    const cents = member ? session.memberCents : session.nonMemberCents;
    const review = {
      type: 'live', title: session.name, wrestler: w.name, dates: [session.date], start: session.start, end: session.end,
      cents, memberEligible: member, memberCents: session.memberCents, nonMemberCents: session.nonMemberCents, includedInMembership: false, status: 'registration_review',
      // No cash option online (#482): while online payment is closed, the family pays at the academy (the owner, #491).
      // Free for annual members (issue #476; annual only since #488): book to save the spot; nothing to pay, online or at the door.
      message: cents === 0 ? (member ? 'Free for annual members: book to save your spot. There’s nothing to pay.' : 'This one is free: book to save your spot. There’s nothing to pay.')
        : (member ? 'Your annual membership is active, so the member price applies to this extra practice.'
          : session.memberCents === 0 ? `${session.name} is free for annual members. ${w.name} doesn’t have an active annual membership, so the regular price applies.`
          : 'Annual members pay the member price. The regular price applies.')
        + (opts?.checkoutKinds?.has('live') ? tail(opts, 'live') : ' Online payment isn’t open yet. Come to the academy and pay in cash.')
    };
    const charge: Charge | null = cents === null || cents === undefined ? null : {
      kind: 'live', program: null, itemId: String(session.id), itemLabel: `${session.name} on ${dayDate(session.date)}`, dates: [session.date],
      baseCents: session.nonMemberCents ?? cents, discountCents: (session.nonMemberCents ?? cents) - cents, amountCents: cents,
      pricing: {member, memberCents: session.memberCents, nonMemberCents: session.nonMemberCents},
      dedupeKey: [userId, w.id, 'live', session.id, session.date].join('|')
    };
    return {ok: true, review, charge, wrestler};
  }
  if (input.type === 'lesson') {
    // Without a chosen opening this is an inquiry, as before. With one, it is a booking for this one wrestler at the
    // owner's per-wrestler price (issues #70, #177).
    if (input.openingId === undefined || input.openingId === null || input.openingId === '') {
      const format = catalog.privateFormats.find(p => p.id === input.format);
      if (!format) return fail(400, 'Choose an available lesson format.');
      const card = await cardProblem(userId, w, [today]);
      if (card) return fail(403, card, {usawRequired: true});
      const waiver = await waiverProblem(userId, w, [today]);
      if (waiver) return fail(403, waiver, {waiverRequired: true});
      return {ok: true, wrestler, charge: null, review: {type: 'lesson', title: format.name, wrestler: w.name, cents: null, status: 'inquiry_review', message: 'The academy will confirm the coach, date and price with you. Nothing is reserved or charged yet.'}};
    }
    const opening = await lessonOpening(input.openingId, today);
    // A private group is only for its organiser, families with its invite link, and the owner recording a payment.
    // Anyone else is told the same as for a time that does not exist.
    if (!opening || (!opts?.ownerRecording && !mayJoin(opening, userId, input.invite))) return fail(409, 'This lesson time is no longer available. Choose another time.');
    // An ordinary open time is a one-on-one; a partner or small group on it starts with a family's request.
    const format = catalog.privateFormats.find(p => p.id === (opening.format ?? 'one-on-one'))!;
    if (input.format !== undefined && input.format !== null && input.format !== '' && input.format !== format.id)
      return fail(409, opening.format ? `This time is a ${format.name.toLowerCase()}.` : 'To book a partner or small-group lesson at this time, ask for a private group first.');
    const card = await cardProblem(userId, w, [opening.date]);
    if (card) return fail(403, card, {usawRequired: true});
    const waiver = await waiverProblem(userId, w, [opening.date]);
    if (waiver) return fail(403, waiver, {waiverRequired: true});
    const price = (await lessonSettings()).prices[format.id];
    if (typeof price !== 'number') return fail(409, `${format.name}s are not open for online booking yet. Contact the academy to arrange one.`);
    const holders = (await lessonHolders([opening.id])).get(opening.id)!;
    if (holders.some(h => h.userId === userId && h.wrestlerId === w.id)) return fail(409, `${w.name} is already booked into this lesson. Check your family account.`);
    const left = await seatsLeft(opening.id, [opening.date], opening.capacity, 'lesson', {userId, wrestlerId: w.id});
    if (left <= 0) return fail(409, opening.capacity > 1 ? 'This lesson is full. Choose another time.' : 'Another family just booked this lesson time. Choose another time.');
    const group = opening.closed ? 'family' : opening.capacity > 1 ? 'coach' : null;
    const label = `${format.name} with ${opening.coach}, ${dayTime(opening.date, opening.start)}`;
    const review = {type: 'lesson', title: format.name, wrestler: w.name, coach: opening.coach, dates: [opening.date], start: opening.start, end: opening.end, cents: price, perWrestler: true,
      capacity: opening.capacity, spotsLeft: left, group, status: 'registration_review',
      // With lesson checkout closed, the lesson page itself says how to pay, so the review adds nothing.
      message: opts?.checkoutKinds?.has('lesson') ? 'Once you continue to checkout, this spot is held for you for 30 minutes while you pay.' : ''};
    const charge: Charge = {
      kind: 'lesson', program: null, itemId: opening.id, itemLabel: label, dates: [opening.date], baseCents: price, discountCents: 0, amountCents: price,
      pricing: {format: format.id, formatName: format.name, coachEmail: opening.coachEmail, coachName: opening.coach, start: opening.start, end: opening.end, slots: opening.capacity, group, perWrestler: true},
      dedupeKey: [userId, w.id, 'lesson', opening.id].join('|')
    };
    return {ok: true, review, charge, wrestler};
  }
  const event = catalog.events.find((e: any) => e.id === input.id);
  if (!event) return fail(409, 'This event is archived or no longer available.');
  // Members only (issue #487; Justin, Dec 3: "Exclusive Members-Only Opportunities"): an active membership is needed.
  if (event.membersOnly && !member) return fail(403, `${event.name} is for SWA annual members only. ${w.name} needs an active annual membership to sign up.`, {membersOnly: true});
  // A full event is simply full: there are no waitlists (decision Q10 in #197, issue #210).
  const fullError = () => fail(409, 'This event is full.');
  const option = input.option || 'full';
  if (option !== 'full' && (event.type !== 'Camp' || event.dayCents === null || !event.dates.includes(option) || option < today)) return fail(400, 'Choose an available camp day.');
  if (option === 'full' && event.dates[0] < today) return fail(409, 'This event has already started. Choose a future single camp day if offered, or contact the academy.');
  const eventDates = option === 'full' ? event.dates : [option];
  if (event.full) return fullError();
  const card = await cardProblem(userId, w, eventDates);
  if (card) return fail(403, card, {usawRequired: true});
  const waiver = await waiverProblem(userId, w, eventDates);
  if (waiver) return fail(403, waiver, {waiverRequired: true});
  const slots = eventSlots(state, event.id);
  const left = slots === null ? null : await seatsLeft(event.id, eventDates, slots, 'event', {userId, wrestlerId: w.id});
  if (left !== null && left <= 0) return fullError();
  const baseCents = option === 'full' ? event.cents : event.dayCents;
  // 10% off camps and clinics for members (Justin's perks, Dec 3, issue #485: "10% Off Camps & Clinics"; camps only before).
  const memberDiscount = member && (event.type === 'Camp' || event.type === 'Clinic') && baseCents !== null ? Math.round(baseCents * .1) : 0;
  const review = {
    type: 'event', title: event.name, wrestler: w.name, dates: option === 'full' ? event.dates : [option], baseCents,
    // Times of the chosen days, for the review only (issue #189). Days without one show "Time to be announced".
    schedule: (event.schedule ?? []).filter((x: any) => eventDates.includes(x.date)),
    cents: baseCents === null ? null : baseCents - memberDiscount, memberDiscountCents: memberDiscount, seatsLeft: left, status: 'registration_review',
    // No cash option online (#482): while online payment is closed, the family pays a coach at the academy.
    message: (memberDiscount ? 'Your annual membership is active, so the 10% member discount for camps and clinics is applied.' : 'The price shown is the full price for this event.')
      + (baseCents !== null && !opts?.checkoutKinds?.has('event') ? ' Online payment isn’t open yet. Come to the academy and pay in cash.' : tail(opts, baseCents === null ? null : 'event'))
  };
  const charge: Charge | null = baseCents === null ? null : {
    kind: 'event', program: null, itemId: String(event.id), itemLabel: option === 'full' ? String(event.name) : `${event.name} on ${dayDate(option)}`,
    dates: option === 'full' ? event.dates : [option], baseCents, discountCents: memberDiscount, amountCents: baseCents - memberDiscount,
    pricing: {member, option, eventType: event.type, slots}, dedupeKey: [userId, w.id, 'event', event.id, option].join('|')
  };
  return {ok: true, review, charge, wrestler};
}
