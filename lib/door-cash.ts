// Paid cash at the door (issue #482; Justin's decision of Dec 3, recorded there). Families no longer book online to pay
// cash; a wrestler who pays cash pays a coach (or the owner) at the academy, who records it here from the roster:
//
// 1. find the wrestler among every family account (staffFind), by name;
// 2. see today's sessions they could pay for, each priced by lib/quotes.ts (doorCashOptions): the practices and extra
//    practices this staff member can take cash for (canSee, the same reach as Cash received, #250). Camps and events stay
//    with the owner on Payments → Record a payment;
// 3. record it (recordDoorCash): a booking made for the family and its cash received at once (lib/cash-bookings.ts
//    bookCash with atDoor, then receiveCash), so the offline payment, who collected it, the duplicate checks and the
//    family's receipt are exactly those of Cash received. Then the wrestler is checked in under the roster's rules.
//    Never a price from the browser: the amount is the quote's.
import {env} from 'cloudflare:workers';
import {academyState, sessionsOn, canSee, checkIn, rosterFor, type Scope, type Session} from './roster';
import {quoteMembership, quoteBooking, type Quote} from './quotes';
import {bookCash, receiveCash} from './cash-bookings';
import {nameMatches} from './door';
import {academyToday} from './public-schedule';
import {clockTime} from './datetime';
import type {Collector} from './collectors';
import {RECORD_METHODS, type RecordMethod} from './offline-payments';

export const FIND_MIN = 2, FIND_MAX = 10;
const gradeLabel = (g: unknown) => g === 'K' ? 'Kindergarten' : g === 'Adult' ? 'Adult' : g === undefined || g === null || g === '' ? '' : 'Grade ' + g;

// Wrestlers in any family account whose name matches: their name, grade and parent's name, so staff can tell two
// wrestlers with the same name apart. Nothing else about the family.
export async function staffFind(query: unknown) {
  const q = typeof query === 'string' ? query.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  if (q.length < FIND_MIN) return {matches: [], more: false};
  const rows = (await env.DB!.prepare('SELECT user_id,payload FROM family_accounts').all<{user_id: string; payload: string}>()).results;
  const out: {userId: string; wrestlerId: string; name: string; grade: string; parent: string}[] = [];
  for (const r of rows) {
    let f: any; try { f = JSON.parse(r.payload); } catch { continue; }
    for (const w of Array.isArray(f?.wrestlers) ? f.wrestlers : []) {
      if (typeof w?.id !== 'string' || typeof w?.name !== 'string' || !nameMatches(w.name, q)) continue;
      out.push({userId: r.user_id, wrestlerId: w.id, name: w.name.replace(/\s+/g, ' ').trim(), grade: gradeLabel(w.grade), parent: String(f.parentName || '').slice(0, 100)});
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name) || a.parent.localeCompare(b.parent));
  return {matches: out.slice(0, FIND_MAX), more: out.length > FIND_MAX};
}

// What the cash booking for a session is: a walk-in at a program's practice, or an extra practice on its date.
function cashInput(session: Session, wrestlerId: string) {
  if (session.type === 'practice') return {source: 'membership', plan: 'walkin', wrestlerId, program: session.program, date: session.date, practiceId: `${session.program}:${session.date}:${session.start}`};
  if (session.type === 'live') return {source: 'booking', type: 'live', id: session.key.split(':')[1], date: session.date, wrestlerId};
  return null;
}
async function quoteFor(userId: string, session: Session, wrestlerId: string): Promise<Quote | null> {
  const input: any = cashInput(session, wrestlerId);
  if (!input) return null;
  return input.source === 'membership' ? quoteMembership(userId, input) : quoteBooking(userId, input);
}
const sessionLine = (s: Session) => s.title + (s.start ? ' ' + clockTime(s.start) : '');

async function choices(scope: Scope, today: string) {
  return sessionsOn(await academyState(), today).filter(s => (s.type === 'practice' || s.type === 'live') && canSee(scope, s));
}

// Today's sessions this staff member can take cash for, each with this wrestler's price, or why it can't be paid here
// (already a member for it, card or forms not in order, already paid or booked).
export async function doorCashOptions(userId: unknown, wrestlerId: unknown, scope: Scope, today = academyToday()) {
  if (typeof userId !== 'string' || typeof wrestlerId !== 'string' || userId.length > 200 || wrestlerId.length > 200) return {status: 400, error: 'Choose a wrestler.'};
  const sessions = await choices(scope, today);
  if (!sessions.length) return {status: 200, options: []};
  const roster = await rosterFor(today, scope);
  const options = [];
  for (const s of sessions) {
    const on = roster.find(x => x.key === s.key)?.entries.find(e => e.userId === userId && e.wrestlerId === wrestlerId);
    if (on) { options.push({key: s.key, title: sessionLine(s), cents: null, note: on.cash?.status === 'due' ? 'Already booked to pay cash: tap Cash received on their row.' : 'Already on this roster.'}); continue; }
    const q = await quoteFor(userId, s, wrestlerId);
    if (!q) continue;
    if (!q.ok) { options.push({key: s.key, title: sessionLine(s), cents: null, note: q.error}); continue; }
    options.push({key: s.key, title: sessionLine(s), cents: q.charge?.amountCents ?? null, note: q.charge ? '' : 'No price set for this yet.'});
  }
  return {status: 200, options};
}

// Record the payment and, unless Check in now is unticked, check the wrestler in (issue #519: this is Record a payment on
// the roster, cash or Venmo). A free one (#476) has nothing to take: it is booked, and checked in when asked.
export async function recordDoorCash(input: {userId: unknown; wrestlerId: unknown; sessionKey: unknown; method?: unknown; checkIn?: unknown}, by: Collector, scope: Scope, actor: string, today = academyToday()) {
  const {userId, wrestlerId, sessionKey} = input;
  if (typeof userId !== 'string' || typeof wrestlerId !== 'string' || typeof sessionKey !== 'string' || [userId, wrestlerId, sessionKey].some(v => v.length > 200)) return {status: 400, error: 'Choose a wrestler and a session.'};
  const method = input.method === undefined ? 'cash' : input.method;
  if (!(RECORD_METHODS as readonly unknown[]).includes(method)) return {status: 400, error: 'Choose how they paid: cash, Venmo, Zelle, check, card in person or other.'};
  const session = (await choices(scope, today)).find(s => s.key === sessionKey);
  if (!session) return {status: 404, error: scope.role === 'coach' ? 'Coaches take cash at the door for today’s practices in their own programs and today’s extra practices.' : 'Choose one of today’s practices or extra practices.'};
  const family = await env.DB!.prepare('SELECT email FROM family_accounts WHERE user_id=?').bind(userId).first<{email: string}>();
  if (!family) return {status: 404, error: 'Family account not found.'};
  const booked: any = await bookCash({id: userId, email: family.email}, cashInput(session, wrestlerId), {atDoor: true});
  if (booked.status !== 200) return {status: booked.status, error: booked.error};
  let orderId: string | null = null;
  if (!booked.booking.free) {
    const got: any = await receiveCash(booked.booking.id, by, scope, today, method as RecordMethod);
    if (got.status !== 200) return {status: got.status, error: got.error};
    orderId = got.orderId ?? null;
  }
  if (input.checkIn === false) return {status: 200, cents: booked.booking.amountCents, free: !!booked.booking.free, orderId, method, wrestler: booked.booking.wrestler, session: sessionLine(session), checkedIn: false, checkInError: null};
  const checked: any = await checkIn(today, session.key, userId, wrestlerId, scope, actor);
  return {status: 200, cents: booked.booking.amountCents, free: !!booked.booking.free, orderId, method, wrestler: booked.booking.wrestler, session: sessionLine(session),
    checkedIn: checked.status === 200, checkInError: checked.status === 200 ? null : checked.error};
}

// Check in now, after Record a payment on Payments or the dashboard (issue #519): a walk-in or extra practice paid for
// today puts the wrestler on that session's roster, so check them in there, under the roster's rules. Other days and
// other kinds have nothing to check in to.
export async function checkInRecorded(input: {kind?: unknown; userId?: unknown; wrestlerId?: unknown; practiceId?: unknown; liveId?: unknown; date?: unknown}, scope: Scope, actor: string, today = academyToday()) {
  const {kind, userId, wrestlerId, practiceId, liveId, date} = input;
  if (typeof userId !== 'string' || typeof wrestlerId !== 'string' || date !== today) return {status: 400, error: 'Check in now is for today’s practices and extra practices.'};
  const key = kind === 'walkin' && typeof practiceId === 'string' ? 'practice:' + practiceId : kind === 'live' && typeof liveId === 'string' ? `live:${liveId}:${today}` : null;
  if (!key || !sessionsOn(await academyState(), today).some(s => s.key === key)) return {status: 400, error: 'Check in now is for today’s practices and extra practices.'};
  return checkIn(today, key, userId, wrestlerId, scope, actor);
}
