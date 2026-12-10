// Start Stripe Checkout for a reviewed purchase (issue #18). The amount comes from lib/quotes.ts, never the browser.
import {verifiedAccount, accountReply, sameOrigin} from '../../../lib/account-auth';
import {quoteMembership, quoteBooking} from '../../../lib/quotes';
import {checkoutKinds, startCheckout, CheckoutError} from '../../../lib/checkout';
import {paymentOpen} from '../../../lib/checkout-config';
import {rateLimited} from '../../../lib/rate-limit';
import {cashBookingDue} from '../../../lib/cash-bookings';
import {withApi, recordApiError, RECORDED_HEADER} from '../../../lib/api';
import {env} from 'cloudflare:workers';
export const dynamic = 'force-dynamic';

export const POST = withApi(POST_); async function POST_(request: Request) {
  const auth = await verifiedAccount(request), reply = (b: unknown, s = 200) => accountReply(b, s, auth.headers);
  if (!auth.user?.email_confirmed_at || !auth.user.email) return reply({error: 'Sign-in required.'}, 401);
  if (!sameOrigin(request)) return reply({error: 'Invalid request origin.'}, 403);
  if (!request.headers.get('content-type')?.includes('application/json')) return reply({error: 'JSON required.'}, 415);
  if (Number(request.headers.get('content-length') ?? 0) > 4096) return reply({error: 'Request too large.'}, 413);
  const raw = await request.text();
  if (raw.length > 4096) return reply({error: 'Request too large.'}, 413);
  let input: any;
  try { input = JSON.parse(raw); } catch { return reply({error: 'Invalid request.'}, 400); }
  if (!input || !['membership', 'booking'].includes(input.source)) return reply({error: 'Choose what to pay for.'}, 400);
  if (input.acceptTerms !== true) return reply({error: 'Please read and accept the terms before paying.'}, 400);
  if (await rateLimited(request, 'checkout:' + auth.user.id, 10)) return reply({error: 'Too many attempts. Please wait a minute.'}, 429);

  const kinds = checkoutKinds();
  const quote = input.source === 'membership' ? await quoteMembership(auth.user.id, input, {checkoutKinds: kinds}) : await quoteBooking(auth.user.id, input, {checkoutKinds: kinds});
  if (!quote.ok) return reply({error: quote.error, ...(quote.extra ?? {})}, quote.status);
  if (!quote.charge) return reply({error: 'This item cannot be paid online. Contact the academy.'}, 400);
  if (!paymentOpen(quote.charge.kind, !!(quote.review as any)?.annual)) return reply({error: 'Online payment for this is not open yet.'}, 403);
  // Booked to pay cash at the academy (issue #248): one or the other, never both.
  if (await cashBookingDue(quote.charge.dedupeKey))
    return reply({error: 'This is already booked to pay cash at the academy. To pay online instead, cancel that booking in your family account first.'}, 409);

  // The annual membership (issue #488): a separate, ticked 12-month acknowledgment and a typed signature by a parent or
  // guardian, kept on the order with the agreement as shown, its version and the amounts.
  const annual = (quote.review as any)?.annual;
  let agreement: Record<string, unknown> | undefined;
  if (annual) {
    if (input.acknowledgeCommitment !== true) return reply({error: 'Tick the box to confirm you understand the 12-month commitment.'}, 400);
    const signer = typeof input.signer === 'string' ? input.signer.replace(/\s+/g, ' ').trim() : '';
    if (signer.length < 2 || signer.length > 120) return reply({error: 'Type your full name to sign the agreement.'}, 400);
    if (signer.toLowerCase() === String(quote.wrestler.name).toLowerCase()) return reply({error: 'A parent or guardian signs the agreement, not the wrestler. Type your own full name.'}, 400);
    agreement = {agreement: 'annual', version: annual.version, draft: annual.draft, signer, signedAt: new Date().toISOString(), acknowledgment: annual.acknowledgment,
      summary: annual.summary, text: annual.agreement, start: annual.start, end: annual.end, lastPayment: annual.lastPayment, months: annual.months, monthlyCents: quote.charge.amountCents, totalCents: annual.totalCents};
  }

  try {
    const termsUrl = annual ? '/register#annual-agreement' : quote.charge.kind === 'monthly' ? '/membership-terms' : '/membership-terms#refunds';
    const {orderId, url} = await startCheckout({id: auth.user.id, email: auth.user.email}, quote.wrestler, quote.charge, new URL(request.url).origin, termsUrl, agreement);
    return reply({orderId, url, amountCents: quote.charge.amountCents});
  } catch (e) {
    if (e instanceof CheckoutError) {
      // Stripe refused to start the checkout (issue #315): the family sees the plain message, and Site health gets the
      // reason, so the owner knows what to fix. Marked as recorded so the Worker doesn't record it a second time.
      if (e.status === 502 && e.reason) {
        await recordApiError((env as Cloudflare.Env & {DB?: D1Database}).DB, request, 502, `Card checkout could not start: ${e.reason}. Check the key on Online payment setup.`, crypto.randomUUID(), 'family');
        auth.headers.set(RECORDED_HEADER, '1');
      }
      return reply({error: e.message}, e.status);
    }
    return reply({error: 'Could not start secure checkout. Nothing was charged.'}, 500);
  }
}
