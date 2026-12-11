import {env} from 'cloudflare:workers';
import {publicSchedule,monthValid,academyToday} from '../../../lib/public-schedule';
import {withApi} from '../../../lib/api';
import {publicLessons} from '../../../lib/lessons';
import {annualSales} from '../../../lib/checkout-config';
export const dynamic='force-dynamic';
// The public calendar's data holds nothing private, so browsers and Cloudflare may keep it for a minute and show a
// copy up to five minutes old while a fresh one loads (issue #274). An error is never cached.
// Public lesson times with a spot left are in it too (issue #390): the coach, time and lesson type, nothing about who
// booked. A time the owner makes Private leaves it within those few minutes.
// The annual membership (issue #488): shown as for sale when it can be bought on Register, which in Stripe test mode means
// with test cards only, marked Test mode (issue #549). Closed in live mode until the owner opens it.
export const PUBLIC_CACHE='public, max-age=60, stale-while-revalidate=300';
export const GET = withApi(GET_); async function GET_(request:Request){const today=academyToday(),month=new URL(request.url).searchParams.get('month')||today.slice(0,7);const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Access-Control-Allow-Origin':'*'};if(!monthValid(month))return Response.json({error:'Choose a valid month.'},{status:400,headers});const row=await env.DB!.prepare("SELECT payload FROM academy_state WHERE id='academy'").first<{payload:string}>();const sales=annualSales();return Response.json({...publicSchedule(row?JSON.parse(row.payload):{},month,today),annualOpen:sales!=='closed',annualSales:sales,lessons:await publicLessons(month,today)},{headers:{...headers,'Cache-Control':PUBLIC_CACHE}})}
