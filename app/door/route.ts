// Door check-in (issue #473): the check-in screen on an iPad set up for it, or the owner's setup screen. No sign-in is
// needed to open the page; /api/door decides what this browser may see and do (lib/door.ts).
import html from './screen.html?raw';
import {securityHeaders} from '../../lib/account-auth';
export const dynamic = 'force-dynamic';
export async function GET() {
  const headers = securityHeaders();
  headers.set('Content-Type', 'text/html; charset=utf-8');
  return new Response(html, {headers});
}
