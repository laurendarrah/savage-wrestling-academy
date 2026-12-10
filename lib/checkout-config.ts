// Which purchase types can be paid online. Kept free of the Stripe SDK so review pages can read it cheaply.
import {env} from 'cloudflare:workers';

// Monthly memberships are a Stripe subscription that renews every month until canceled (issue #20; month to month
// since Nov 13, 2026, #2 and #314). "monthly" opens once it is listed in CHECKOUT_KINDS.
// Paying for a whole year upfront ("annual") is not offered (decision Q9 in #197, issue #210): it never opens, even
// if CHECKOUT_KINDS still lists it.
export const ONLINE_KINDS = ['walkin', 'monthly', 'event', 'live', 'lesson'] as const;

type Env = Cloudflare.Env & {CHECKOUT_KINDS?: string; STRIPE_TEST_WEBHOOK_SECRET?: string; STRIPE_LIVE_WEBHOOK_SECRET?: string; STRIPE_MODE?: string; ANNUAL_SALES?: string};

// Test mode unless STRIPE_MODE is exactly "live" (issue #26). Live keys are only accepted in live mode.
export type StripeMode = 'test' | 'live';
export function stripeMode(): StripeMode {
  return (env as Env).STRIPE_MODE === 'live' ? 'live' : 'test';
}
export function webhookSecret(mode: StripeMode): string | null {
  const e = env as Env;
  return (mode === 'live' ? e.STRIPE_LIVE_WEBHOOK_SECRET : e.STRIPE_TEST_WEBHOOK_SECRET) || null;
}

// Online checkout is off unless CHECKOUT_KINDS lists the purchase types to open, for example
// "walkin,event,live". Nothing opens without the webhook secret for the current mode, because paid status
// comes only from webhooks.
export function checkoutKinds(): ReadonlySet<string> {
  const e = env as Env;
  if (!webhookSecret(stripeMode())) return new Set();
  const wanted = (e.CHECKOUT_KINDS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  return new Set(wanted.filter(k => (ONLINE_KINDS as readonly string[]).includes(k)));
}

// The annual membership (issue #488; Justin, Dec 10): 12 months billed monthly, sold as a monthly membership with a
// 12-month commitment. Until the owner confirms the attorney's approval and ANNUAL_SALES=open is set on the Worker, it can
// be bought only while Stripe is in test mode, so it can be tried with test cards and no real family can buy it.
// 'open': for sale. 'test': Stripe is in test mode with its test webhook set, so it can be paid with test cards.
// 'closed': live mode and not opened yet, or no test webhook to confirm a test payment.
export function annualSales(): 'open' | 'test' | 'closed' {
  if ((env as Env).ANNUAL_SALES === 'open') return 'open';
  return stripeMode() === 'test' && !!webhookSecret('test') ? 'test' : 'closed';
}
// Whether online payment is open for a quoted purchase. The annual membership in test mode (issue #488) can be paid with
// test cards before monthly memberships open online.
export function paymentOpen(kind: string, annual: boolean): boolean {
  if (checkoutKinds().has(kind)) return true;
  return annual && annualSales() === 'test';
}
