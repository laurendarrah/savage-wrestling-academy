// Family inbox (issue #72): announcements and the private thread with the academy.
import {verifiedAccount, accountReply, sameOrigin} from '../../../lib/account-auth';
import {announcementsPage, familyInbox, familyThreadPage, markRead, postMessage, unreadCount} from '../../../lib/messages';
import {familyNotices} from '../../../lib/notify';
import {rateLimited} from '../../../lib/rate-limit';
import {withApi} from '../../../lib/api';
export const dynamic = 'force-dynamic';
async function family(request: Request) {
  const auth = await verifiedAccount(request);
  if (!auth.user?.email_confirmed_at) return {auth, error: accountReply({error: 'Sign-in required.'}, 401, auth.headers)};
  return {auth, error: null};
}
export const GET = withApi(GET_); async function GET_(request: Request) {
  const {auth, error} = await family(request);
  if (error) return error;
  // Older notices or announcements, or earlier messages in the conversation (issue #46).
  const q = new URL(request.url).searchParams, more = q.get('more'), cursor = q.get('cursor'), id = auth.user!.id;
  // The unread badge on Messages, on every family page (issue #440, public/inbox-badge.js): the count alone.
  if (q.get('count') === '1') return accountReply({unread: await unreadCount(id)}, 200, auth.headers);
  if (more === 'notices') return accountReply(await familyNotices(id, cursor), 200, auth.headers);
  if (more === 'announcements') return accountReply(await announcementsPage(id, cursor), 200, auth.headers);
  if (more === 'thread') return accountReply(await familyThreadPage(id, cursor), 200, auth.headers);
  return accountReply(await familyInbox(id), 200, auth.headers);
}
export const POST = withApi(POST_); async function POST_(request: Request) {
  const {auth, error} = await family(request);
  if (error) return error;
  const reply = (b: unknown, s = 200) => accountReply(b, s, auth.headers);
  if (!sameOrigin(request)) return reply({error: 'Invalid request origin.'}, 403);
  if (!request.headers.get('content-type')?.includes('application/json')) return reply({error: 'JSON required.'}, 415);
  const raw = await request.text();
  if (raw.length > 12000) return reply({error: 'Message is too long.'}, 413);
  let input: any;
  try { input = JSON.parse(raw); } catch { return reply({error: 'Invalid request.'}, 400); }
  if (input?.action === 'read') { await markRead(auth.user!.id, input); return reply(await familyInbox(auth.user!.id)); }
  if (input?.action === 'reply') {
    if (await rateLimited(request, 'inbox:' + auth.user!.id, 20)) return reply({error: 'Too many messages. Please wait a minute.'}, 429);
    const r = await postMessage(auth.user!.id, 'family', input.body);
    return r.status === 200 ? reply(await familyInbox(auth.user!.id)) : reply({error: r.error}, r.status);
  }
  return reply({error: 'Unknown action.'}, 400);
}
