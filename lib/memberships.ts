// Canceling a monthly membership online (decided Nov 13, 2026 on #2, issue #314). A family cancels from their own
// account, as easily as they signed up (NY GBL §527-a): one button, one short confirmation, done. The owner can do the
// same for a family from Payments. Cancelling stops every later charge; the membership stays active through the end of
// the month already paid for (the paid-through day), with no partial refund and no fee.
// - An active membership is set to cancel at the end of its paid period at Stripe (cancel_at_period_end), so Stripe
//   charges nothing more and ends it on the next billing day. A past-due one is canceled at Stripe at once, so Stripe
//   stops retrying the failed payment; its paid month has already ended.
// - The site records the last day (subscriptions.cancel_at), writes a security event, and confirms it to the family.
// - The membership's end itself, with the roster, comes only from the verified webhook (customer.subscription.deleted,
//   lib/stripe-webhook.ts). Nothing here marks anything paid or refunded.
import {env} from 'cloudflare:workers';
import {storedStripeKeyFor, stripeClientFor} from './stripe-test';
import {noticeMembershipCanceled, quietly, CASH_DUE_DAYS} from './notify';
import {programName} from './program-names';
import {academyToday} from './public-schedule';
import {runningFreezes, latestBack} from './membership-freeze';

type Result = {status: number; error?: string; endsOn?: string; wrestler?: string};
type Row = {id: string; user_id: string; wrestler_name: string; livemode: number; stripe_subscription_id: string; sub_status: string; paid_through: string; cancel_at: string | null; payments_total: number | null};

// by.userId limits a family to its own memberships; the owner (by.role 'owner') may cancel any family's.
export async function cancelMembership(orderId: unknown, by: {userId: string; role: 'family' | 'owner'}): Promise<Result> {
  if (typeof orderId !== 'string' || !/^[0-9a-f-]{36}$/.test(orderId)) return {status: 400, error: 'Choose a membership.'};
  const m = await env.DB!.prepare(`SELECT o.id,o.user_id,o.wrestler_name,o.livemode,s.stripe_subscription_id,s.status AS sub_status,s.paid_through,s.cancel_at,s.payments_total
    FROM orders o JOIN subscriptions s ON s.order_id=o.id WHERE o.id=? AND o.kind='monthly' AND o.status='paid' ${by.role === 'family' ? 'AND o.user_id=?' : ''}`)
    .bind(...(by.role === 'family' ? [orderId, by.userId] : [orderId])).first<Row>();
  // Another family's membership reads exactly like one that does not exist.
  if (!m) return {status: 404, error: 'Membership not found.'};
  if (m.sub_status === 'paused') return {status: 409, error: 'This membership is paused, so nothing more is charged. There is nothing to cancel.'};
  if (!['active', 'past_due'].includes(m.sub_status)) return {status: 409, error: 'This membership has already ended.'};
  // A cancellation already asked for: cancel_at on a month-to-month membership. A membership from the earlier 12-month
  // plan carries its planned end there instead, and can still be canceled.
  if (m.payments_total === null && m.cancel_at) return {status: 409, error: `This membership is already canceled. ${m.wrestler_name} can practice through the end of the paid month.`};
  // An annual membership (issue #488) is a 12-month agreement: a family asks the academy, whose cancellation terms are
  // being set with the attorney. The owner can still cancel it here.
  if (m.payments_total !== null && by.role === 'family') return {status: 409, error: 'An annual membership can’t be canceled online. Contact the academy to ask; your cancellation rights are in your signed agreement.'};
  const mode = m.livemode ? 'live' : 'test';
  const key = await storedStripeKeyFor(mode);
  if (!key) return {status: 503, error: 'Canceling online isn’t available right now. Nothing changed. Please try again in a few minutes, or tell the academy and they will cancel it for you.'};
  const stripe: any = stripeClientFor(mode, key);
  const comment = by.role === 'family' ? 'Canceled by the family on the website' : 'Canceled by the academy on the website';
  try {
    if (m.sub_status === 'past_due') await stripe.subscriptions.cancel(m.stripe_subscription_id, {cancellation_details: {comment}}, {idempotencyKey: `cancel-now-${m.id}`});
    else await stripe.subscriptions.update(m.stripe_subscription_id, {cancel_at_period_end: true, cancellation_details: {comment}, metadata: {canceled_by: by.role}}, {idempotencyKey: `cancel-${m.id}`});
  } catch {
    return {status: 502, error: 'Stripe didn’t answer, so nothing changed. Please try again in a minute.'};
  }
  const at = new Date().toISOString();
  await env.DB!.batch([
    env.DB!.prepare("UPDATE subscriptions SET cancel_at=?,updated_at=? WHERE order_id=? AND status IN ('active','past_due')").bind(m.paid_through, at, m.id),
    env.DB!.prepare('INSERT INTO security_events(id,actor,action,target,created_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), by.userId, 'membership_canceled', `${m.id} ${by.role}`, at)
  ]);
  await quietly(() => noticeMembershipCanceled(m.id, by.role, m.paid_through));
  return {status: 200, endsOn: m.paid_through, wrestler: m.wrestler_name};
}

// ---------- The owner's Memberships page (issue #413) ----------
// Every monthly membership that is still running: active, past due (a card payment failed and Stripe is retrying),
// paused (Stripe gave up), or canceled but not ended yet (it runs to the paid-through day). Ended ones are left out; their
// orders stay on Payments. Justin decided on Nov 24 that the owner cancels from here. On Dec 2 he asked to freeze a
// membership, for any reason and for up to 3 months (issue #443, lib/membership-freeze.ts): a frozen one says so, with
// the day the wrestler is back and the next payment; and a membership paid at the academy (cash or check, monthly or
// upfront) is listed too, so it can be frozen. Those are canceled by simply not renewing them, so they have no Cancel.
export type MembershipState = 'active' | 'ending' | 'past_due' | 'paused' | 'frozen';
export type OwnerMembership = {orderId: string; wrestler: string; parent: string; email: string; program: string | null; programId: string | null; amountCents: number;
  startedOn: string; paidThrough: string; endsOn: string | null; state: MembershipState; canCancel: boolean; plan: 'monthly' | 'twelve-month' | 'academy'; livemode: boolean;
  // latestBack: the latest day back, 3 months from the freeze's start (or from today for a new freeze).
  canFreeze: boolean; freeze: {startDate: string; endDate: string; resumeOn: string} | null; latestBack: string; upfront?: boolean;
  // A membership paid at the academy month by month (issue #451): its months are one row, paid through the last one;
  // due from 3 days before that (the family is emailed then too, lib/notify.ts cashMonthsDue). A freeze moves the months
  // paid ahead along with it (lib/membership-freeze.ts).
  due?: boolean; paidAhead?: boolean};
export async function ownerMemberships(today = academyToday()): Promise<{memberships: OwnerMembership[]; today: string}> {
  const [subs, academy, freezes] = await Promise.all([
    env.DB!.prepare(`SELECT o.id,o.wrestler_name,o.email,o.program,o.amount_cents,o.livemode,s.status,s.term_start,s.paid_through,s.cancel_at,s.payments_total,
      json_extract(f.payload,'$.parentName') AS parent
    FROM subscriptions s JOIN orders o ON o.id=s.order_id LEFT JOIN family_accounts f ON f.user_id=o.user_id
    WHERE s.status IN ('active','past_due','paused') AND o.status='paid' ORDER BY o.wrestler_name COLLATE NOCASE, o.id LIMIT 2000`).all<any>(),
    env.DB!.prepare(`SELECT o.id,o.kind,o.user_id,o.wrestler_id,o.wrestler_name,o.email,o.program,o.amount_cents,o.livemode,o.term_start,o.term_end,json_extract(f.payload,'$.parentName') AS parent
    FROM orders o LEFT JOIN subscriptions s ON s.order_id=o.id LEFT JOIN family_accounts f ON f.user_id=o.user_id
    WHERE s.order_id IS NULL AND o.status='paid' AND o.kind IN ('monthly','annual') AND o.term_start IS NOT NULL AND o.term_end>=? ORDER BY o.wrestler_name COLLATE NOCASE, o.term_start, o.id LIMIT 2000`).bind(today).all<any>(),
    runningFreezes(today),
  ]);
  const freezeOf = (id: string) => { const f = freezes.get(id); return f ? {startDate: f.start_date, endDate: f.end_date, resumeOn: f.resume_on} : null; };
  const latest = (id: string) => latestBack(freezes.get(id)?.start_date ?? today);
  const covers = (start: string, paidThrough: string) => start <= today && paidThrough >= today;
  const rows: OwnerMembership[] = subs.results.map(r => {
    // A month-to-month membership with cancel_at set has been canceled and runs to that day. On the earlier 12-month plan
    // cancel_at holds its planned end, so it is still active and can be canceled.
    // A canceled one reads as canceled even while its last payment is still failing, since cancelMembership refuses it again.
    const twelve = r.payments_total !== null, ending = !twelve && !!r.cancel_at && (r.status === 'active' || r.status === 'past_due');
    const freeze = freezeOf(r.id);
    const state: MembershipState = r.status === 'paused' ? 'paused' : ending ? 'ending' : r.status === 'past_due' ? 'past_due' : freeze ? 'frozen' : 'active';
    return {orderId: r.id, wrestler: r.wrestler_name, parent: r.parent || '', email: r.email, program: r.program ? programName(r.program) : null, programId: r.program ?? null, amountCents: r.amount_cents,
      startedOn: r.term_start, paidThrough: r.paid_through, endsOn: r.cancel_at ?? null, state, canCancel: state === 'active' || state === 'past_due' || state === 'frozen',
      plan: twelve ? 'twelve-month' : 'monthly', livemode: r.livemode === 1, canFreeze: state === 'active' && covers(r.term_start, r.paid_through), freeze, latestBack: latest(r.id)};
  });
  // Months paid at the academy for the same wrestler and program, one after another, are one membership: the row is the
  // month running now (or the first to come), paid through the last month's end.
  const chains = new Map<string, any[]>();
  for (const r of academy.results as any[]) {
    const key = [r.user_id, r.wrestler_id, r.program, r.kind].join('|');
    if (!chains.has(key)) chains.set(key, []);
    chains.get(key)!.push(r);
  }
  const dueFrom = new Date(Date.parse(today + 'T12:00:00Z') + CASH_DUE_DAYS * 864e5).toISOString().slice(0, 10);
  for (const months of chains.values()) {
    const r = months.find(m => covers(m.term_start, m.term_end)) ?? months[0], last = months.reduce((a, m) => m.term_end > a ? m.term_end : a, r.term_end);
    const freeze = freezeOf(r.id), paidAhead = months.some(m => m !== r && m.term_start >= r.term_end), upfront = r.kind === 'annual';
    rows.push({orderId: r.id, wrestler: r.wrestler_name, parent: r.parent || '', email: r.email, program: r.program ? programName(r.program) : null, programId: r.program ?? null, amountCents: r.amount_cents,
      startedOn: months[0].term_start, paidThrough: last, endsOn: last, state: freeze ? 'frozen' : 'active', canCancel: false, plan: 'academy', livemode: r.livemode === 1,
      canFreeze: !freeze && covers(r.term_start, r.term_end), freeze, latestBack: latest(r.id), upfront,
      due: !upfront && !freeze && last <= dueFrom, paidAhead});
  }
  rows.sort((a, b) => a.wrestler.localeCompare(b.wrestler, 'en', {sensitivity: 'base'}) || a.orderId.localeCompare(b.orderId));
  return {memberships: rows, today};
}
