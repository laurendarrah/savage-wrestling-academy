// Freezing a membership (issue #443). Justin, Dec 2: a freeze for any reason ("there doesn't have to be anything for
// injury just an overall freeze if someone wants to"), up to 3 months (FREEZE_MONTHS, "lets do the 3 month recommend
// freeze"), done by the owner when a family asks; no doctor's note. The freeze starts right away, no payments are taken
// while frozen, and the days left in the month already paid for are given back after it, so the family loses nothing.
//   - A freeze runs from today (start_date) to the day the wrestler is back (end_date): frozen on start_date and every
//     day before end_date. The wrestler is off the roster for those days and they are not counted as missed.
//   - owed_days = the paid-through day minus today. resume_on = end_date + owed_days: the wrestler is covered again from
//     end_date, and the next payment is on resume_on (the paid-through day is the next billing day, as everywhere:
//     lib/membership-term.ts). The order's term_end and, for a Stripe membership, the subscription's paid_through
//     become resume_on.
//   - A monthly membership billed by Stripe: the next charge moves to resume_on (trial_end, no proration), so Stripe
//     charges nothing until then and monthly from that day. The renewal webhook (lib/stripe-webhook.ts) counts the
//     months after a freeze from resume_on, using payments_at_freeze.
//   - A membership paid at the academy (cash or check, monthly or upfront): only the dates move; nothing is charged.
//   - Changing the back day (sooner, or later up to 3 months from the start) or ending the freeze now moves end_date
//     and resume_on together; the owed days stay the same.
//   - A membership whose card payment failed, that is paused or canceled, or that isn't covering today can't be frozen.
// Owner only. Every freeze and change is in the security log and the family gets an email.
import {env} from 'cloudflare:workers';
import {academyToday} from './public-schedule';
import {storedStripeKeyFor, stripeClientFor} from './stripe-test';
import {noticeMembershipFrozen, quietly} from './notify';
import {annualStopAt} from './annual-agreement';

export const FREEZE_MONTHS = 3;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ms = (d: string) => Date.parse(d + 'T12:00:00Z');
export const addDays = (d: string, n: number) => new Date(ms(d) + n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86400000);
// The same date a number of months later; a day the month doesn't have is its last day (Mar 31 + 3 months is Jun 30).
export function addMonths(d: string, n: number) {
  const [y, m, day] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last), 12)).toISOString().slice(0, 10);
}
const validDay = (d: unknown): d is string => typeof d === 'string' && DAY.test(d) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
// Stripe bills on resume_on during the academy's day (noon in New York, well inside the day either side of DST).
const billingInstant = (d: string) => Math.floor(Date.parse(d + 'T17:00:00Z') / 1000);

export type Freeze = {id: string; order_id: string; start_date: string; end_date: string; owed_days: number; resume_on: string; payments_at_freeze: number | null};
export {frozenOn, NOT_FROZEN} from './freeze-dates';

type Row = {id: string; user_id: string; wrestler_id: string; program: string | null; wrestler_name: string; kind: string; term_start: string | null; term_end: string | null; livemode: number;
  sub_id: string | null; sub_status: string | null; paid_through: string | null; cancel_at: string | null; payments_total: number | null; payments_made: number | null; annual_end: string | null};
async function membership(orderId: string) {
  return env.DB!.prepare(`SELECT o.id,o.user_id,o.wrestler_id,o.program,o.wrestler_name,o.kind,o.term_start,o.term_end,o.livemode,s.stripe_subscription_id AS sub_id,s.status AS sub_status,s.paid_through,s.cancel_at,
      s.payments_total,s.payments_made,CASE WHEN s.payments_total IS NOT NULL THEN s.term_end END AS annual_end FROM orders o LEFT JOIN subscriptions s ON s.order_id=o.id WHERE o.id=? AND o.status='paid' AND o.kind IN ('monthly','annual')`).bind(orderId).first<Row>();
}
export async function currentFreeze(orderId: string, today = academyToday()) {
  return env.DB!.prepare('SELECT id,order_id,start_date,end_date,owed_days,resume_on,payments_at_freeze FROM membership_freezes WHERE order_id=? AND end_date>? ORDER BY start_date DESC LIMIT 1')
    .bind(orderId, today).first<Freeze>();
}

// Months paid at the academy after this one (issue #451: a family can pay the next month before this one ends). They
// move with the freeze, by the same number of days as the paid-through day, so they still follow on with no gap.
async function laterMonths(m: Row, after: string, by: number, at: string) {
  if (m.sub_id || !by) return [];
  const rows = (await env.DB!.prepare(`SELECT id,term_start,term_end FROM orders WHERE user_id=? AND wrestler_id=? AND program IS ? AND id<>? AND status='paid' AND kind IN ('monthly','annual') AND term_start>=?`)
    .bind(m.user_id, m.wrestler_id, m.program, m.id, after).all<{id: string; term_start: string; term_end: string}>()).results;
  return rows.map(r => env.DB!.prepare('UPDATE orders SET term_start=?,term_end=?,updated_at=? WHERE id=?').bind(addDays(r.term_start, by), addDays(r.term_end, by), at, r.id));
}

// The latest day back: 3 months from the day the freeze started.
export const latestBack = (start: string) => addMonths(start, FREEZE_MONTHS);
const tooLong = (start: string, back: string) => back > latestBack(start) ? `A freeze can last up to ${FREEZE_MONTHS} months: choose a day back by ${latestBack(start)}.` : null;
type Result = {status: number; error?: string; freeze?: {startDate: string; endDate: string; resumeOn: string; owedDays: number}; wrestler?: string};
// Moves the next Stripe charge to resume_on. Returns an error message, or null when it worked or there is no Stripe.
// An annual membership (issue #488) ends later by the paused time, so it still gets its 12 payments: Stripe's stop date
// moves with the next charge, in the same call.
async function moveCharge(m: Row, resumeOn: string, key: string, annualEnd: string | null = null): Promise<string | null> {
  if (!m.sub_id) return null;
  const mode = m.livemode ? 'live' : 'test';
  const secret = await storedStripeKeyFor(mode);
  if (!secret) return 'Stripe isn’t connected right now, so nothing changed. Please try again in a few minutes.';
  try {
    const stripe: any = stripeClientFor(mode, secret);
    await stripe.subscriptions.update(m.sub_id, {trial_end: billingInstant(resumeOn), proration_behavior: 'none', metadata: {frozen_by_academy: 'yes', next_charge: resumeOn, ...(annualEnd ? {annual_end: annualEnd} : {})}, ...(annualEnd ? {cancel_at: annualStopAt(annualEnd)} : {})}, {idempotencyKey: key});
    return null;
  } catch {
    return 'Stripe didn’t answer, so nothing changed. Please try again in a minute.';
  }
}

export async function freezeMembership(input: any, ownerId: string, today = academyToday()): Promise<Result> {
  if (typeof input?.orderId !== 'string' || !/^[\w-]{1,64}$/.test(input.orderId)) return {status: 400, error: 'Choose a membership.'};
  const back = input.backOn;
  if (!validDay(back) || back <= today) return {status: 400, error: 'Choose the day the wrestler is back, after today.'};
  const m = await membership(input.orderId);
  if (!m) return {status: 404, error: 'Membership not found.'};
  if (m.sub_id) {
    if (m.sub_status === 'past_due') return {status: 409, error: 'The last card payment failed, so this membership can’t be frozen until the family updates the card.'};
    if (m.sub_status !== 'active') return {status: 409, error: 'This membership isn’t running, so there is nothing to freeze.'};
    if (m.payments_total === null && m.cancel_at) return {status: 409, error: 'This membership is canceled and ends at the end of the paid month, so it can’t be frozen.'};
  }
  const paidEnd = m.sub_id ? m.paid_through : m.term_end;
  if (!m.term_start || !paidEnd || m.term_start > today || paidEnd < today) return {status: 409, error: 'This membership doesn’t cover today, so there is nothing to freeze.'};
  if (await currentFreeze(m.id, today)) return {status: 409, error: 'This membership is already frozen. Change the day the wrestler is back instead.'};
  const owed = Math.max(0, daysBetween(today, paidEnd)), resumeOn = addDays(back, owed), id = crypto.randomUUID(), at = new Date().toISOString();
  const tooFar = tooLong(today, back);
  if (tooFar) return {status: 400, error: tooFar};
  const annualEnd = m.sub_id && m.annual_end ? addDays(m.annual_end, daysBetween(paidEnd, resumeOn)) : null;
  const failed = await moveCharge(m, resumeOn, `freeze-${id}`, annualEnd);
  if (failed) return {status: 502, error: failed};
  const later = await laterMonths(m, paidEnd, daysBetween(paidEnd, resumeOn), at);
  await env.DB!.batch([
    ...later,
    env.DB!.prepare('INSERT INTO membership_freezes(id,order_id,start_date,end_date,owed_days,resume_on,payments_at_freeze,approved_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(id, m.id, today, back, owed, resumeOn, m.sub_id ? m.payments_made : null, ownerId, at, at),
    env.DB!.prepare('UPDATE orders SET term_end=?,updated_at=? WHERE id=?').bind(resumeOn, at, m.id),
    ...(m.sub_id ? [env.DB!.prepare('UPDATE subscriptions SET paid_through=?,updated_at=? WHERE order_id=?').bind(resumeOn, at, m.id)] : []),
    ...(annualEnd ? [env.DB!.prepare('UPDATE subscriptions SET term_end=?,cancel_at=?,updated_at=? WHERE order_id=?').bind(annualEnd, annualEnd, at, m.id)] : []),
    env.DB!.prepare('INSERT INTO security_events(id,actor,action,target,created_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), ownerId, 'membership_frozen', `${m.id} ${today}..${back} owed ${owed}`, at),
  ]);
  await quietly(() => noticeMembershipFrozen(m.id, {startDate: today, endDate: back, resumeOn, charged: !!m.sub_id}));
  return {status: 200, freeze: {startDate: today, endDate: back, resumeOn, owedDays: owed}, wrestler: m.wrestler_name};
}

// A new back day for the current freeze: today ends it now; later is allowed up to 3 months from its start.
export async function changeFreeze(input: any, ownerId: string, today = academyToday()): Promise<Result> {
  if (typeof input?.orderId !== 'string' || !/^[\w-]{1,64}$/.test(input.orderId)) return {status: 400, error: 'Choose a membership.'};
  const back = input.backOn;
  if (!validDay(back) || back < today) return {status: 400, error: 'Choose today or a later day.'};
  const m = await membership(input.orderId);
  const f = m ? await currentFreeze(m.id, today) : null;
  if (!m || !f) return {status: 404, error: 'This membership isn’t frozen.'};
  if (m.sub_id && !['active', 'past_due'].includes(m.sub_status ?? '')) return {status: 409, error: 'This membership has ended.'};
  // Ending on the day it started leaves nothing frozen: it simply didn't happen.
  const endDate = back <= f.start_date ? f.start_date : back, resumeOn = addDays(endDate, f.owed_days), at = new Date().toISOString();
  const tooFar = tooLong(f.start_date, endDate);
  if (tooFar) return {status: 400, error: tooFar};
  const annualEnd = m.sub_id && m.annual_end ? addDays(m.annual_end, daysBetween(f.resume_on, resumeOn)) : null;
  const failed = await moveCharge(m, resumeOn, `freeze-${f.id}-${endDate}`, annualEnd);
  if (failed) return {status: 502, error: failed};
  const later = await laterMonths(m, f.resume_on, daysBetween(f.resume_on, resumeOn), at);
  await env.DB!.batch([
    ...later,
    env.DB!.prepare('UPDATE membership_freezes SET end_date=?,resume_on=?,updated_at=? WHERE id=?').bind(endDate, resumeOn, at, f.id),
    env.DB!.prepare('UPDATE orders SET term_end=?,updated_at=? WHERE id=?').bind(resumeOn, at, m.id),
    ...(m.sub_id ? [env.DB!.prepare('UPDATE subscriptions SET paid_through=?,updated_at=? WHERE order_id=?').bind(resumeOn, at, m.id)] : []),
    ...(annualEnd ? [env.DB!.prepare('UPDATE subscriptions SET term_end=?,cancel_at=?,updated_at=? WHERE order_id=?').bind(annualEnd, annualEnd, at, m.id)] : []),
    env.DB!.prepare('INSERT INTO security_events(id,actor,action,target,created_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), ownerId, endDate <= today ? 'membership_unfrozen' : 'membership_freeze_changed', `${m.id} ${f.start_date}..${endDate}`, at),
  ]);
  await quietly(() => noticeMembershipFrozen(m.id, {startDate: f.start_date, endDate, resumeOn, charged: !!m.sub_id, changed: true}));
  return {status: 200, freeze: {startDate: f.start_date, endDate, resumeOn, owedDays: f.owed_days}, wrestler: m.wrestler_name};
}

// Every freeze still to come or running, by order, for the owner's Memberships page.
export async function runningFreezes(today = academyToday()) {
  const rows = (await env.DB!.prepare('SELECT id,order_id,start_date,end_date,owed_days,resume_on,payments_at_freeze FROM membership_freezes WHERE end_date>?').bind(today).all<Freeze>()).results;
  return new Map(rows.map(f => [f.order_id, f]));
}
