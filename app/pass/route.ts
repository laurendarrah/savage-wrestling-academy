import html from './screen.html?raw';
import { verifiedAccount } from '../../lib/account-auth';
import { ENTRY_PASSES } from '../../lib/page-chrome';
export const dynamic='force-dynamic';
export async function GET(request:Request){const auth=await verifiedAccount(request);if(!auth.user?.email_confirmed_at){auth.headers.set('Location','/login');return new Response(null,{status:303,headers:auth.headers})}// QR entry passes are off for now (issue #517): an old link or bookmark goes to the family home.
 if(!ENTRY_PASSES){auth.headers.set('Location','/family');return new Response(null,{status:303,headers:auth.headers})}
 auth.headers.set('Content-Type','text/html; charset=utf-8');return new Response(html,{headers:auth.headers})}
