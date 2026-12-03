// Door check-in (issue #473; Justin's decision of Dec 3 is recorded there). An iPad at the door lets wrestlers check
// themselves in by typing and choosing their name, without anyone signed in on it. Justin accepted that a wrestler could
// check in someone else. Since #479 (Justin, the same day) it is name only, no camera, and the list shows full names: the
// iPad shows the names and grades of wrestlers on today's roster and nothing else.
//
// - The owner, signed in on the iPad, sets it up from /door. The iPad gets a random device token in an HttpOnly cookie;
//   only its SHA-256 is stored (door_devices). The owner sees every check-in iPad on /door and can turn any of them off.
//   Both are on Security activity.
// - Every check-in uses the roster's own rules (lib/roster.ts checkIn): today only, the session nearest now (as a pass
//   scan does, lib/passes.ts checkInNearest), the USA Wrestling card and signed-forms checks (#210, #402) and the
//   owner's exceptions. It is recorded as checked in by "door:<device id>".
// - Cash first (issue #481, Justin's decision of Dec 3): a wrestler whose booking still has cash due (pay at the academy,
//   not yet received) is told to see a coach and pay before checking in. Once Cash received is tapped, they can check
//   in here. Free bookings (#476) have nothing due. The roster itself still lets staff check them in (#248).
// - What the iPad shows is cut down to what a wrestler needs: names and grades on today's roster, then their first name,
//   the session and, when they can't be checked in, "See a coach" with a short reason. Never a parent's details, a card
//   number or anyone else's status.
import {env} from 'cloudflare:workers';
import {rosterFor, type Scope} from './roster';
import {checkInNearest} from './passes';
import {academyToday} from './public-schedule';
import {academyMinutes} from './lessons';
import {clockTime} from './datetime';

const dollars = (c: number) => '$' + (c / 100).toFixed(2);

// The same random 32-byte token and SHA-256 as coach invites (lib/coach-invites.ts), kept here so the door needs no email code.
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
const tokenHash = async (token: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), b => b.toString(16).padStart(2, '0')).join('');

export const DOOR_COOKIE = '__Host-swa-door';
// Browsers keep a cookie for at most 400 days; using the iPad renews it (doorCookie on each check-in screen load).
export const DOOR_COOKIE_DAYS = 400;
// The door sees every session of the day, as the owner's roster does, but answers with far less (see above).
const DOOR_SCOPE: Scope = {role: 'owner'};
export const SEARCH_MIN = 2, SEARCH_MAX = 8;
const db = () => env.DB!;

export type DoorDevice = {id: string; name: string};

function cookieToken(request: Request): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === DOOR_COOKIE) { const t = v.join('='); return /^[0-9a-f]{64}$/.test(t) ? t : null; }
  }
  return null;
}
export const doorCookie = (token: string) => `${DOOR_COOKIE}=${token}; Path=/; Max-Age=${DOOR_COOKIE_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict`;
export const clearDoorCookie = () => `${DOOR_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

// The check-in iPad this request comes from, if it is one that is still turned on.
export async function doorDevice(request: Request): Promise<(DoorDevice & {token: string}) | null> {
  const token = cookieToken(request);
  if (!token) return null;
  const row = await db().prepare('SELECT id,name FROM door_devices WHERE token_hash=? AND revoked_at IS NULL').bind(await tokenHash(token)).first<DoorDevice>();
  return row ? {...row, token} : null;
}

const event = (actor: string, action: string, target: string, at: string) =>
  db().prepare('INSERT INTO security_events(id,actor,action,target,created_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), actor, action, target.slice(0, 500), at);

export function cleanDeviceName(name: unknown) {
  const n = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  return n || 'Door iPad';
}

export async function enableDevice(name: unknown, actor: string) {
  const token = newToken(), id = crypto.randomUUID(), at = new Date().toISOString(), label = cleanDeviceName(name);
  await db().batch([
    db().prepare('INSERT INTO door_devices(id,token_hash,name,created_by,created_at) VALUES (?,?,?,?,?)').bind(id, await tokenHash(token), label, actor, at),
    event(actor, 'door_checkin_enabled', `${label} (${id})`, at)
  ]);
  return {id, name: label, token};
}

export async function disableDevice(id: unknown, actor: string) {
  if (typeof id !== 'string' || id.length > 80) return {status: 404, error: 'Check-in iPad not found.'};
  const at = new Date().toISOString();
  const row = await db().prepare('UPDATE door_devices SET revoked_at=?,revoked_by=? WHERE id=? AND revoked_at IS NULL RETURNING name').bind(at, actor, id).first<{name: string}>();
  if (!row) return {status: 404, error: 'Check-in iPad not found. It may already be turned off.'};
  await event(actor, 'door_checkin_disabled', `${row.name} (${id})`, at).run();
  return {status: 200};
}

export async function listDevices() {
  const rows = (await db().prepare('SELECT id,name,created_at,last_used_at FROM door_devices WHERE revoked_at IS NULL ORDER BY created_at,rowid').all<{id: string; name: string; created_at: string; last_used_at: string | null}>()).results;
  return rows.map(r => ({id: r.id, name: r.name, createdAt: r.created_at, lastUsedAt: r.last_used_at}));
}

const touch = (id: string) => db().prepare('UPDATE door_devices SET last_used_at=? WHERE id=?').bind(new Date().toISOString(), id).run();

// "Sam Rivera" → "Sam" to greet; the list shows the full name (#479).
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Every typed word must start one of the name's words: "sa", "sam r" and "riv" all find Sam Rivera.
export function nameMatches(name: string, query: string) {
  const words = fold(name).split(/[\s'’-]+/).filter(Boolean), typed = fold(query).split(/\s+/).filter(Boolean);
  return typed.length > 0 && typed.every(t => words.some(w => w.startsWith(t)));
}
const gradeLabel = (g: string | null) => g === null || g === '' ? '' : g === 'K' ? 'Kindergarten' : g === 'Adult' ? 'Adult' : 'Grade ' + g;

// Wrestlers on today's roster whose name matches, at most SEARCH_MAX, each once however many sessions they have today,
// with those sessions ("SWA Intermediate 6:00 PM", issue #479: Justin asked that it say the program) so a wrestler can
// tell it's them and where they're going before tapping.
const sessionLine = (s: {title: string; start: string | null}) => s.title + (s.start ? ' ' + clockTime(s.start) : '');
export async function doorSearch(query: unknown) {
  const q = typeof query === 'string' ? query.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  if (q.length < SEARCH_MIN) return {matches: [], more: false};
  const seen = new Map<string, {userId: string; wrestlerId: string; label: string; grade: string; sessions: string[]; checkedIn: boolean; name: string}>();
  for (const s of await rosterFor(academyToday(), DOOR_SCOPE)) for (const e of s.entries) {
    if (!nameMatches(e.name, q)) continue;
    const k = `${e.userId}|${e.wrestlerId}`, was = seen.get(k);
    if (was) { was.checkedIn = was.checkedIn || !!e.checkedInAt; was.sessions.push(sessionLine(s)); continue; }
    seen.set(k, {userId: e.userId, wrestlerId: e.wrestlerId, label: e.name.replace(/\s+/g, ' ').trim(), grade: gradeLabel(e.grade), sessions: [sessionLine(s)], checkedIn: !!e.checkedInAt, name: e.name});
  }
  const all = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  return {matches: all.slice(0, SEARCH_MAX).map(({name, ...m}) => m), more: all.length > SEARCH_MAX};
}

export type DoorResult = {result: 'in' | 'already' | 'blocked' | 'pay-first' | 'not-today'; name?: string; session?: string; at?: string | null; message: string};

// The door's own words for why a wrestler can't go in: short, about them, and always "see a coach".
function blockedMessage(r: {cardBlocked?: boolean; documentsMissing?: string[]}) {
  const reasons = [r.cardBlocked ? 'your USA Wrestling card needs attention' : '', r.documentsMissing?.length ? 'a parent needs to sign the academy’s forms' : ''].filter(Boolean);
  return 'Please see a coach before you go on the mat' + (reasons.length ? ': ' + reasons.join(', and ') + '.' : '.');
}

export async function doorCheckIn(who: {userId: unknown; wrestlerId: unknown}, device: DoorDevice): Promise<DoorResult> {
  const ok = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;
  if (!ok(who.userId) || !ok(who.wrestlerId)) return {result: 'not-today', message: 'Choose your name from the list.'};
  const r: any = await checkInNearest(academyToday(), {userId: who.userId, wrestlerId: who.wrestlerId}, DOOR_SCOPE, 'door:' + device.id, academyMinutes(), undefined, {cashFirst: true});
  await touch(device.id);
  if (r.status === 200) return r.already
    ? {result: 'already', name: firstName(r.name), session: sessionLine({title: r.session, start: r.start}), at: r.checkedInAt, message: 'You’re already checked in.'}
    : {result: 'in', name: firstName(r.name), session: sessionLine({title: r.session, start: r.start}), message: 'Have a great practice!'};
  if (r.cashDue) return {result: 'pay-first', name: firstName(r.name), session: sessionLine({title: r.session, start: r.start}),
    message: 'Please see a coach and pay ' + dollars(r.cashDue) + ' cash, then check in.'};
  if (r.notOnRoster) return {result: 'not-today', message: 'You’re not on today’s list. Please see a coach.'};
  if (r.cardBlocked || r.documentsMissing) {
    const name = (await doorName(who.userId, who.wrestlerId)) ?? undefined;
    return {result: 'blocked', name, message: blockedMessage(r)};
  }
  return {result: 'not-today', message: 'You can’t be checked in here right now. Please see a coach.'};
}

async function doorName(userId: string, wrestlerId: string) {
  for (const s of await rosterFor(academyToday(), DOOR_SCOPE)) { const e = s.entries.find(x => x.userId === userId && x.wrestlerId === wrestlerId); if (e) return firstName(e.name); }
  return null;
}
