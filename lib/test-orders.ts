// Once live, test-mode payments stop counting (issue #523; Justin, Dec 7). Before launch the site runs on Stripe's test
// mode, and test card payments there count like real ones: a test membership gives free Friday Night Live, a roster
// place and "already a member". When the site is switched to live (STRIPE_MODE=live, lib/checkout-config.ts), every
// Stripe order paid or pending in test mode is retired: canceled, with pricing.testRetired set to the day, and its
// subscription row canceled. The roster, memberships, member pricing, sibling discounts and seats then leave it out
// through their own status checks, and money reports already leave test mode out in live mode (lib/financials.ts).
// Nothing is deleted. In test mode this does nothing. Safe to run any number of times.
import {env} from 'cloudflare:workers';
import {stripeMode} from './checkout-config';
import {academyToday} from './public-schedule';

export async function retireTestOrders(today = academyToday()) {
  if (stripeMode() !== 'live') return {retired: 0};
  const rows = (await env.DB!.prepare("SELECT id FROM orders WHERE source='stripe' AND livemode=0 AND status IN ('paid','pending')").all<{id: string}>()).results;
  if (!rows.length) return {retired: 0};
  const at = new Date().toISOString(), ids = rows.map(r => r.id);
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50), marks = chunk.map(() => '?').join(',');
    await env.DB!.batch([
      env.DB!.prepare(`UPDATE orders SET status='canceled',pricing=json_set(COALESCE(pricing,'{}'),'$.testRetired',?),updated_at=? WHERE id IN (${marks}) AND source='stripe' AND livemode=0 AND status IN ('paid','pending')`).bind(today, at, ...chunk),
      env.DB!.prepare(`UPDATE subscriptions SET status='canceled',updated_at=? WHERE order_id IN (${marks}) AND status<>'canceled'`).bind(at, ...chunk),
    ]);
  }
  await env.DB!.prepare('INSERT INTO security_events(id,actor,action,target,created_at) VALUES (?,?,?,?,?)')
    .bind(crypto.randomUUID(), 'system', 'test_orders_retired', `${ids.length} test-mode payment(s) stopped counting on switching to live`, at).run();
  return {retired: ids.length};
}

// Once per Worker start in live mode, before the first request is answered, so a test payment never counts after the
// switch. A failure is tried again on the next request.
let once: Promise<unknown> | null = null;
export function retireTestOrdersOnce() {
  if (stripeMode() !== 'live') return Promise.resolve();
  return once ??= retireTestOrders().catch(error => { once = null; throw error; });
}
