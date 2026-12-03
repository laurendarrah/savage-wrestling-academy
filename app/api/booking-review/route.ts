// Event, Friday Night Live and private lesson review. Pricing lives in lib/quotes.ts so the review and
// Stripe checkout always agree. Lessons remain inquiries with no online payment.
import {verifiedAccount,sameOrigin,accountReply} from '../../../lib/account-auth';
import {quoteBooking} from '../../../lib/quotes';
import {checkoutKinds} from '../../../lib/checkout-config';
import {withApi} from '../../../lib/api';
import {CASH_KINDS} from '../../../lib/cash-bookings';
export const dynamic='force-dynamic';
export const POST = withApi(POST_); async function POST_(request:Request){
 const auth=await verifiedAccount(request),reply=(b:unknown,s=200)=>accountReply(b,s,auth.headers);
 if(!auth.user?.email_confirmed_at)return reply({error:'Sign-in required.'},401);
 if(!sameOrigin(request))return reply({error:'Invalid request origin.'},403);
 if(!request.headers.get('content-type')?.includes('application/json'))return reply({error:'JSON required.'},415);
 const raw=await request.text();if(raw.length>2048)return reply({error:'Request too large.'},413);let input;try{input=JSON.parse(raw)}catch{return reply({error:'Invalid request.'},400)}
 const kinds=checkoutKinds(),quote=await quoteBooking(auth.user.id,input,{checkoutKinds:kinds});
 if(!quote.ok)return reply({error:quote.error,...(quote.extra??{})},quote.status);
 // Families pay online; cash is paid to a coach at the door (#482). Only a free booking uses the cash booking path.
 // Free for this wrestler (issue #476: Friday Night Live's member price is $0): one button, Book, through the cash booking
 // path with nothing to collect. Stripe can't take $0, so online payment is never offered for it.
 const free=!!quote.charge&&quote.charge.amountCents===0;
 return reply({review:quote.review,free,paymentsEnabled:!free&&!!quote.charge&&kinds.has(quote.charge.kind),// No cash option online (#482, Justin's decision of Dec 3): only a free booking goes through the cash booking path.
 cashEnabled:free&&(CASH_KINDS as readonly string[]).includes(quote.charge!.kind)});
}
