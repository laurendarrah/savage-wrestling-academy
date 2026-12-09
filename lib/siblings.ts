// The sibling discount over time (issue #486; Justin's decision of Dec 3, recorded there). A wrestler's annual
// membership is 10% off while a brother or sister in the same family account has an active full-price annual membership
// (annual only since #488, Justin Dec 9)
// (lib/quotes.ts fullPriceSibling prices it at sign-up). When the last full-price sibling's membership ends, one
// discounted sibling (the one who signed up first) goes back to the full price from their next monthly payment, and the
// family is told. Any others stay discounted: they have a full-price sibling again.
//
// Runs in the daily job (build/worker.ts). Safe to run any number of times: a membership is changed once (its pricing
// loses `sibling`), and Stripe is asked to change the price with an idempotency key. A cash month (#451) is paid a month
// at a time, so its next month is simply priced at sign-up as usual; only Stripe subscriptions are repriced here.
import {env} from 'cloudflare:workers';
import {academyToday} from './public-schedule';
import {storedStripeKeyFor, stripeClientFor} from './stripe-test';
import {notify, quietly} from './notify';
import {programName} from './program-names';
import {ANNUAL_SQL, SIBLING_PERCENT} from './quotes';

type Row = {id: string; user_id: string; email: string; wrestler_id: string; wrestler_name: string; program: string; base_cents: number; pricing: string; livemode: number; sub_id: string | null};
const money = (c: number) => '$' + (c / 100).toFixed(2);

async function reprice(r: Row) {
  if (!r.sub_id) return null;
  const mode = r.livemode ? 'live' : 'test', key = await storedStripeKeyFor(mode);
  if (!key) return 'Stripe isn’t connected';
  try {
    const stripe: any = stripeClientFor(mode, key);
    const sub = await stripe.subscriptions.retrieve(r.sub_id);
    const item = sub?.items?.data?.[0];
    if (!item) return 'no subscription item';
    const product = typeof item.price?.product === 'string' ? item.price.product : item.price?.product?.id;
    await stripe.subscriptions.update(r.sub_id, {items: [{id: item.id, price_data: {currency: 'usd', product, unit_amount: r.base_cents, recurring: {interval: 'month'}}}],
      proration_behavior: 'none', metadata: {sibling_discount: 'ended'}}, {idempotencyKey: `sibling-ended:${r.id}`});
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'Stripe didn’t answer';
  }
}

export async function reviewSiblingDiscounts(today = academyToday()) {
  const rows = (await env.DB!.prepare(`SELECT o.id,o.user_id,o.email,o.wrestler_id,o.wrestler_name,o.program,o.base_cents,o.pricing,o.livemode,s.stripe_subscription_id AS sub_id
    FROM orders o LEFT JOIN subscriptions s ON s.order_id=o.id
    WHERE o.status='paid' AND o.kind='monthly' AND o.term_start<=? AND o.term_end>=? AND json_extract(o.pricing,'$.sibling')=1
    ORDER BY o.created_at,o.rowid`).bind(today, today).all<Row>()).results;
  const done = new Set<string>(), ended: string[] = [], failed: string[] = [];
  for (const r of rows) {
    if (done.has(r.user_id)) continue;
    const full = await env.DB!.prepare(`SELECT 1 FROM orders WHERE user_id=? AND status='paid' AND ${ANNUAL_SQL()} AND term_start<=? AND term_end>=?
      AND COALESCE(json_extract(pricing,'$.sibling'),0)=0 LIMIT 1`).bind(r.user_id, today, today).first();
    if (full) { done.add(r.user_id); continue; }
    // No full-price sibling left: this one (the first discounted) goes back to the full price.
    const problem = await reprice(r);
    if (problem) { failed.push(`${r.id}: ${problem}`); continue; }
    const pricing = {...JSON.parse(r.pricing || '{}'), sibling: false, siblingEndedOn: today};
    await env.DB!.prepare('UPDATE orders SET pricing=?,updated_at=? WHERE id=?').bind(JSON.stringify(pricing), new Date().toISOString(), r.id).run();
    await quietly(() => notify([{userId: r.user_id, email: r.email, kind: 'sibling_discount_ended', dedupeKey: `sibling-ended:${r.id}`, link: '/family#memberships',
      subject: `${r.wrestler_name}'s sibling discount has ended`,
      body: `${r.wrestler_name}'s ${programName(r.program)} membership had the ${SIBLING_PERCENT}% sibling discount while a brother or sister had a full-price membership. That membership has ended, so ${r.wrestler_name}'s membership is ${money(r.base_cents)} a month from the next payment. Questions? Reply in Messages.`}]));
    ended.push(r.id); done.add(r.user_id);
  }
  return {ended, failed};
}
