import html from '../../calendar/screen.html?raw';
import { verifiedAccount } from '../../../lib/account-auth';
export const dynamic='force-dynamic';
// The calendar inside the family account (issue #497): the same calendar as /calendar, but the family's own header and
// tab bar (Home, Calendar, Pass, Messages, Account) stay, so a family never leaves their account to see it.
export async function GET(request:Request){const auth=await verifiedAccount(request);if(!auth.user?.email_confirmed_at){auth.headers.set('Location','/login');return new Response(null,{status:303,headers:auth.headers})}auth.headers.set('Content-Type','text/html; charset=utf-8');return new Response(html,{headers:auth.headers})}
