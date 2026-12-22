import {env} from 'cloudflare:workers';
import {verifiedAccount,accountReply,sameOrigin} from '../../../lib/account-auth';
import {quoteMembership} from '../../../lib/quotes';
import {annualSales, checkoutKinds, paymentOpen} from '../../../lib/checkout-config';
import {registrationCatalog} from '../../../lib/registration-catalog';
import {withApi} from '../../../lib/api';
import {holidaysInMonth} from '../../../lib/holidays';
import {publicSchedule} from '../../../lib/public-schedule';
export const dynamic='force-dynamic';
export const GET = withApi(GET_); async function GET_(request:Request){
 const auth=await verifiedAccount(request);
 if(!auth.user?.email_confirmed_at)return accountReply({error:'Sign-in required.'},401,auth.headers);
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const month=new URL(request.url).searchParams.get('month')||today.slice(0,7);
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||Number(month.slice(0,4))<2020||Number(month.slice(0,4))>2100)return accountReply({error:'Choose a valid month.'},400,auth.headers);
 const row=await env.DB!.prepare("SELECT payload FROM academy_state WHERE id='academy'").first<{payload:string}>();
 // now: the New York clock time ("HH:MM"), so the page can stop offering today's practices once they have started (#273).
 const now=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
 // onlineKinds: which of this page's plans can be paid online now, so the page speaks only about the plan chosen.
 const onlineKinds=[...checkoutKinds()].filter(k=>k==='walkin'||k==='monthly');
 // holidays: the month's U.S. federal holidays, shown on the calendar as a label only (issues #189, #365).
 // annual: whether the annual membership can be chosen (issue #488): 'open', 'test' (test mode only) or 'closed'.
 // extras (issue #595): the month's camps, clinics, events and extra practices (Friday Night Live), one entry per day
 // from today on, for the Drop-In calendar. The same public information as the Calendar page; each is booked on its
 // own page, where its price, member price, grades and seats are checked.
 const state=row?JSON.parse(row.payload):{},pub=publicSchedule(state,month,today),inMonth=(d:string)=>typeof d==='string'&&d.startsWith(month)&&d>=today;
 const extras=[
  ...pub.events.flatMap((e:any)=>e.dates.filter(inMonth).map((d:string)=>{const t=(e.schedule||[]).find((x:any)=>x.date===d);return {kind:'event',id:e.id,name:e.name,type:e.type,date:d,start:t?.start??null,end:t?.end??null,cents:e.cents,dayCents:e.dayCents,full:!!e.full,gradeRange:e.gradeRange,membersOnly:!!e.membersOnly}})),
  ...pub.liveClasses.filter((l:any)=>inMonth(l.date)).map((l:any)=>({kind:'live',id:l.id,name:l.name,type:'Extra practice',date:l.date,start:l.start,end:l.end??null,memberCents:l.memberCents,nonMemberCents:l.nonMemberCents,gradeRange:l.gradeRange??''}))
 ].sort((a:any,b:any)=>(a.date+(a.start||'99')).localeCompare(b.date+(b.start||'99')));
 return accountReply({...registrationCatalog(state,month,today),now,onlineKinds,annual:annualSales(),holidays:holidaysInMonth(month),extras},200,auth.headers);
}

// Registration review is authorized on the server. A browser flag cannot grant approval.
// Pricing and eligibility live in lib/quotes.ts so the review and Stripe checkout always agree.
export const POST = withApi(POST_); async function POST_(request:Request){
 const auth=await verifiedAccount(request),reply=(b:unknown,s=200)=>accountReply(b,s,auth.headers);
 if(!auth.user?.email_confirmed_at)return reply({error:'Sign-in required.'},401);
 if(!sameOrigin(request))return reply({error:'Invalid request origin.'},403);
 if(!request.headers.get('content-type')?.includes('application/json'))return reply({error:'JSON required.'},415);
 const raw=await request.text();if(raw.length>2048)return reply({error:'Request too large.'},413);let input;try{input=JSON.parse(raw)}catch{return reply({error:'Invalid request.'},400)}
 const kinds=checkoutKinds(),quote=await quoteMembership(auth.user.id,input,{checkoutKinds:kinds});
 if(!quote.ok)return reply({error:quote.error,...(quote.extra??{})},quote.status);
 // Walk-ins are paid online; cash is paid to a coach at the door (#482, replacing the online cash booking of #248).
 return reply({review:quote.review,paymentsEnabled:!!quote.charge&&paymentOpen(quote.charge.kind,!!(quote.review as any)?.annual),// No cash option online (#482): a walk-in is paid online, or in cash at the door where a coach records it.
 cashEnabled:false});
}
