// Real roster and check-in (issue #22). Owner: any date, every session. Coach: today, their own programs' practices and
// every extra practice (issue #250).
import {ownerIdentity, verifiedAccount, accountReply, sameOrigin} from '../../../lib/account-auth';
import {accountRole} from '../../../lib/access-control';
import {academyToday} from '../../../lib/public-schedule';
import {rosterFor, checkIn, undoCheckIn, validDate, type Scope} from '../../../lib/roster';
import {scanCheckIn} from '../../../lib/passes';
import {academyMinutes} from '../../../lib/lessons';
import {receiveCash} from '../../../lib/cash-bookings';
import {coachCollector, ownerCollector, type Collector} from '../../../lib/collectors';
import {voidOffline} from '../../../lib/offline-payments';
import {staffFind, doorCashOptions, recordDoorCash} from '../../../lib/door-cash';
import {rateLimited} from '../../../lib/rate-limit';
import {confirmsVoid, TYPE_VOID} from '../../../lib/delete-confirm';
import {withApi} from '../../../lib/api';
export const dynamic = 'force-dynamic';

// collector: who taps Cash received (issue #248), kept on the payment as who collected it. A coach is named by their
// profile display name, else their name on Coaches, never their email (issue #250). Only an active coach gets here.
async function staff(request: Request): Promise<{scope: Scope | null; actor: string | null; headers: Headers; collector?: () => Promise<Collector>}> {
  const owner = await ownerIdentity(request);
  if (owner.owner) return {scope: {role: 'owner'}, actor: owner.owner.userId, headers: owner.headers, collector: async () => ownerCollector(owner.owner!.userId)};
  const auth = await verifiedAccount(request), access = await accountRole(auth.user);
  if (access.role === 'coach' && access.staff) {
    return {scope: {role: 'coach', programs: access.staff.programs}, actor: auth.user!.id, headers: auth.headers,
      collector: () => coachCollector(auth.user!.id, access.staff!)};
  }
  return {scope: null, actor: null, headers: auth.headers};
}

export const GET = withApi(GET_); async function GET_(request: Request) {
  const s = await staff(request), reply = (b: unknown, st = 200) => accountReply(b, st, s.headers);
  if (!s.scope) return reply({error: 'Staff access required.'}, 403);
  const today = academyToday(), date = new URL(request.url).searchParams.get('date') || today;
  if (!validDate(date)) return reply({error: 'Choose a valid date.'}, 400);
  if (s.scope.role === 'coach' && date !== today) return reply({error: 'Coaches can open today\'s roster only.'}, 403);
  return reply({date, today, role: s.scope.role, sessions: await rosterFor(date, s.scope)});
}

export const POST = withApi(POST_); async function POST_(request: Request) {
  const s = await staff(request), reply = (b: unknown, st = 200) => accountReply(b, st, s.headers);
  if (!s.scope || !s.actor) return reply({error: 'Staff access required.'}, 403);
  if (!sameOrigin(request)) return reply({error: 'Invalid request origin.'}, 403);
  if (!request.headers.get('content-type')?.includes('application/json')) return reply({error: 'JSON required.'}, 415);
  const raw = await request.text();
  if (raw.length > 1024) return reply({error: 'Request too large.'}, 413);
  let input: any;
  try { input = JSON.parse(raw); } catch { return reply({error: 'Invalid request.'}, 400); }
  // QR pass scan (issue #71): same roster and permission rules as a manual check-in.
  if (input?.action === 'scan') {
    if (!validDate(input.date) || typeof input.code !== 'string' || input.code.length > 100) return reply({error: 'Scan a pass.'}, 400);
    if (s.scope.role === 'coach' && input.date !== academyToday()) return reply({error: 'Coaches can check in for today only.'}, 403);
    const r: any = await scanCheckIn(input.date, input.code, s.scope, s.actor, input.date === academyToday() ? academyMinutes() : 0, input.sessionKey);
    if (r.status !== 200) return reply({error: r.error}, r.status);
    const {status, ...result} = r;
    return reply({ok: true, scan: result, sessions: await rosterFor(input.date, s.scope)});
  }
  // Only the owner takes cash in person (issue #491; Justin, Dec 3): Cash received and Cash at door are the owner's.
  // Coaches still check wrestlers in and see who has cash due.
  if (['cash', 'door-find', 'door-options', 'door-cash'].includes(input?.action) && s.scope.role !== 'owner')
    return reply({error: 'Only the academy owner takes cash payments.'}, 403);
  // Cash received for a walk-in or extra practice booked to pay at the academy (issue #248).
  if (input?.action === 'cash') {
    if (!validDate(input.date) || typeof input.bookingId !== 'string' || input.bookingId.length > 100) return reply({error: 'Choose a booking.'}, 400);
    const r = await receiveCash(input.bookingId, await s.collector!(), s.scope);
    if (r.status !== 200) return reply({error: r.error}, r.status);
    return reply({ok: true, orderId: r.orderId, sessions: await rosterFor(input.date, s.scope)});
  }
  // Paid cash at the door (issue #482): find a wrestler in any family account, see today's sessions they could pay for
  // with their price, then record the cash and check them in. Today only; the owner's (#491).
  if (input?.action === 'door-find') {
    if (await rateLimited(request, 'door-find:' + s.actor, 120)) return reply({error: 'Slow down a little, then search again.'}, 429);
    return reply({ok: true, ...(await staffFind(input.q))});
  }
  if (input?.action === 'door-options') {
    const r: any = await doorCashOptions(input.userId, input.wrestlerId, s.scope);
    return r.status === 200 ? reply({ok: true, options: r.options}) : reply({error: r.error}, r.status);
  }
  if (input?.action === 'door-cash') {
    const r: any = await recordDoorCash({userId: input.userId, wrestlerId: input.wrestlerId, sessionKey: input.sessionKey, method: input.method, checkIn: input.checkIn}, await s.collector!(), s.scope, s.actor);
    if (r.status !== 200) return reply({error: r.error}, r.status);
    const {status, ...result} = r;
    return reply({ok: true, doorCash: result, sessions: await rosterFor(academyToday(), s.scope)});
  }
  // Undoing a mistaken Cash received voids that offline payment, exactly as on Payments: owner only, also for cash a coach
  // received (kept simple in issue #250; the coach asks the owner).
  if (input?.action === 'cash-undo') {
    if (s.scope.role !== 'owner') return reply({error: 'Only the owner can undo a recorded payment.'}, 403);
    if (!validDate(input.date) || typeof input.orderId !== 'string' || input.orderId.length > 100) return reply({error: 'Choose a payment.'}, 400);
    // Undo cash voids the payment: type VOID first (issue #483).
    if (!confirmsVoid(input.confirm)) return reply({error: TYPE_VOID}, 400);
    const r = await voidOffline(input.orderId, s.actor, typeof input.reason === 'string' ? input.reason : 'Cash received tapped by mistake');
    if (r.status !== 200) return reply({error: r.error}, r.status);
    return reply({ok: true, sessions: await rosterFor(input.date, s.scope)});
  }
  const ids = [input?.sessionKey, input?.userId, input?.wrestlerId];
  if (!['checkin', 'undo'].includes(input?.action) || !validDate(input?.date) || !ids.every(v => typeof v === 'string' && v.length > 0 && v.length <= 200))
    return reply({error: 'Choose a wrestler and session.'}, 400);
  if (s.scope.role === 'coach' && input.date !== academyToday()) return reply({error: 'Coaches can check in for today only.'}, 403);
  const result = input.action === 'checkin'
    ? await checkIn(input.date, input.sessionKey, input.userId, input.wrestlerId, s.scope, s.actor)
    : await undoCheckIn(input.date, input.sessionKey, input.userId, input.wrestlerId, s.scope);
  if (result.status !== 200) return reply({error: result.error}, result.status);
  return reply({ok: true, sessions: await rosterFor(input.date, s.scope)});
}
