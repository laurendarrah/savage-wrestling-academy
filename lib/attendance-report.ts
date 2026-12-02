// Attendance (issue #437; Justin's decisions of Dec 1): for each member, the practices of their program they attended and
// missed, for the owner's Attendance page. The period is a semester (one of the schedule's seasons, the current one by
// default), every semester added up ("all"), or a month.
//   - A member is expected at every practice of their program while a monthly (or older 12-month) membership covers the
//     day, or from the day a scholarship was accepted until it ends. The rule is the roster's (lib/roster.ts,
//     lib/wrestler-view.ts): the program on that day follows any transfer (lib/transfers.ts programOn).
//   - A practice is one on the academy's schedule (lib/roster.ts sessionsOn), so days the academy marked off are not
//     counted. Walk-ins, camps, clinics and extra practices are not part of this report.
//   - Attended: checked in for that practice (matched as the roster does, by program and date: sessionBase). Missed: not
//     checked in. Only practices that have ended count; today's counts once it is over (New York time).
//   - Days a membership is frozen for an injury (issue #443) are not expected, so they are not missed.
// Everything is read in one batch; the schedule is worked out once per day, not once per wrestler.
import {env} from 'cloudflare:workers';
import {sessionsOn, sessionBase} from './roster';
import {programOn} from './transfers';
import {frozenOn, type FreezeDays} from './freeze-dates';
import {academyToday} from './public-schedule';

export type Practice = {date: string; start: string | null; end: string | null; program: string; title: string; attended: boolean};
export type MemberRow = {userId: string; wrestlerId: string; name: string; parent: string; programs: string[]; attended: number; missed: number;
  total: number; percent: number | null; practices: Practice[]};
export type Semester = {start: string; end: string; label: string; current: boolean};
export type Report = {range: string; kind: 'semester' | 'all' | 'month'; from: string; to: string; label: string; today: string; members: MemberRow[];
  totals: {attended: number; missed: number; total: number; percent: number | null}; programs: {id: string; name: string}[]; semesters: Semester[]};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const lastDay = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10);
const monthLabel = (month: string) => new Intl.DateTimeFormat('en-US', {month: 'long', year: 'numeric', timeZone: 'UTC'}).format(new Date(month + '-15T12:00:00Z'));
const pct = (a: number, t: number) => t ? Math.round(100 * a / t) : null;
const nowHHMM = () => new Date().toLocaleTimeString('en-GB', {timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit'});

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayLabel = (d: string) => new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'}).format(new Date(d + 'T12:00:00Z'));

// The semesters: the schedule's seasons (Programs, schedules & events), one per start and end date (programs that share
// dates are one semester), that have started by today, newest first. "current" is the one running today.
export function semesters(state: any, today: string): Semester[] {
  const seen = new Map<string, Semester>();
  for (const x of Array.isArray(state?.seasons) ? state.seasons : []) {
    if (!DAY.test(x?.start ?? '') || !DAY.test(x?.end ?? '') || x.start > x.end || x.start > today) continue;
    const k = x.start + '|' + x.end;
    if (!seen.has(k)) seen.set(k, {start: x.start, end: x.end, label: `${dayLabel(x.start)} – ${dayLabel(x.end)}`, current: x.start <= today && today <= x.end});
  }
  return [...seen.values()].sort((a, b) => b.start.localeCompare(a.start) || b.end.localeCompare(a.end));
}

// range: 'current' (the semester running today, else the latest), 'semester:YYYY-MM-DD' (the semester starting that day),
// 'all' (every semester added up, from the first one's start to today) or 'YYYY-MM' (a month).
export async function attendanceReport(range: string, today = academyToday(), now = nowHHMM()): Promise<Report | null> {
  const stateRow = await env.DB!.prepare("SELECT payload FROM academy_state WHERE id='academy'").first<{payload: string}>();
  const state = (() => { try { return stateRow ? JSON.parse(stateRow.payload) : {}; } catch { return {}; } })();
  const list = semesters(state, today);
  let kind: Report['kind'], from: string, to: string, label: string;
  if (MONTH.test(range)) { kind = 'month'; from = `${range}-01`; to = lastDay(range); label = monthLabel(range); }
  else if (range === 'all') {
    kind = 'all'; to = today; label = 'All semesters';
    from = list.length ? list[list.length - 1].start : `${+today.slice(5, 7) >= 9 ? +today.slice(0, 4) : +today.slice(0, 4) - 1}-09-01`;
  } else if (range === 'current' || range.startsWith('semester:')) {
    const pick = range === 'current' ? list.find(x => x.current) ?? list[0] : list.find(x => x.start === range.slice(9));
    if (!pick) { if (range !== 'current') return null; kind = 'month'; range = today.slice(0, 7); from = `${range}-01`; to = lastDay(range); label = monthLabel(range); }
    else { kind = 'semester'; range = 'semester:' + pick.start; from = pick.start; to = pick.end; label = pick.label; }
  } else return null;
  const end = to < today ? to : today;
  const [families, orders, awards, transfers, checks, freezes] = await env.DB!.batch([
    env.DB!.prepare('SELECT user_id,payload FROM family_accounts'),
    env.DB!.prepare("SELECT id,user_id,wrestler_id,kind,program,term_start,term_end FROM orders WHERE status='paid' AND kind IN ('monthly','annual') AND term_start IS NOT NULL AND term_start<=? AND (term_end IS NULL OR term_end>=?)").bind(end, from),
    env.DB!.prepare("SELECT user_id,wrestler_id,program,status,accepted_at,ended_at FROM scholarship_awards WHERE status IN ('active','ended','revoked') AND accepted_at IS NOT NULL AND user_id IS NOT NULL AND wrestler_id IS NOT NULL"),
    env.DB!.prepare('SELECT order_id,from_program,effective_date,created_at FROM membership_transfers'),
    env.DB!.prepare('SELECT session_key,user_id,wrestler_id FROM attendance WHERE session_date>=? AND session_date<=?').bind(from, end),
    // Days a membership was frozen for an injury (issue #443) are neither expected nor missed.
    env.DB!.prepare('SELECT order_id,start_date,end_date FROM membership_freezes WHERE start_date<=? AND end_date>?').bind(end, from),
  ]);
  const seen = new Set((checks.results as any[]).map(c => `${sessionBase(c.session_key)}|${c.user_id}|${c.wrestler_id}`));

  // The practices on each day of the period that have ended.
  const days: {date: string; practices: ReturnType<typeof sessionsOn>}[] = [];
  for (let d = from; d <= end; d = addDays(d, 1)) {
    const practices = sessionsOn(state, d).filter(s => s.type === 'practice' && (d < today || (!!s.end && s.end <= now)));
    if (practices.length) days.push({date: d, practices});
  }

  // Who has a membership or a scholarship touching the period.
  const byWrestler = new Map<string, {orders: any[]; awards: any[]}>();
  const slot = (u: string, w: string) => { const k = `${u}|${w}`; if (!byWrestler.has(k)) byWrestler.set(k, {orders: [], awards: []}); return byWrestler.get(k)!; };
  for (const o of orders.results as any[]) if (o.term_start <= end && (!o.term_end || o.term_end >= from)) slot(o.user_id, o.wrestler_id).orders.push(o);
  for (const a of awards.results as any[]) if (a.accepted_at.slice(0, 10) <= end && (a.status === 'active' || !a.ended_at || a.ended_at.slice(0, 10) > from)) slot(a.user_id, a.wrestler_id).awards.push(a);
  const names = new Map<string, {name: string; parent: string}>();
  for (const f of families.results as any[]) {
    let p: any = {}; try { p = JSON.parse(f.payload); } catch {}
    for (const w of Array.isArray(p.wrestlers) ? p.wrestlers : []) names.set(`${f.user_id}|${w.id}`, {name: String(w.name || ''), parent: String(p.parentName || '')});
  }
  const trans = transfers.results as any[], frozen = freezes.results as FreezeDays[];

  const members: MemberRow[] = [];
  for (const [k, {orders: os, awards: as}] of byWrestler) {
    const [userId, wrestlerId] = k.split('|');
    const who = names.get(k);
    if (!who) continue; // A wrestler since removed from the family account.
    const practices: Practice[] = [];
    for (const {date, practices: list} of days) for (const s of list) {
      const member = os.some(o => programOn(o, trans, date) === s.program && o.term_start <= date && (!o.term_end || o.term_end >= date) && !frozenOn(frozen, o.id, date))
        || as.some(a => a.program === s.program && a.accepted_at.slice(0, 10) <= date && (a.status === 'active' || !a.ended_at || date < a.ended_at.slice(0, 10)));
      if (member) practices.push({date, start: s.start, end: s.end, program: s.program!, title: s.title, attended: seen.has(`${sessionBase(s.key)}|${userId}|${wrestlerId}`)});
    }
    if (!practices.length) continue;
    const attended = practices.filter(p => p.attended).length;
    members.push({userId, wrestlerId, name: who.name, parent: who.parent, programs: [...new Set(practices.map(p => p.program))], attended,
      missed: practices.length - attended, total: practices.length, percent: pct(attended, practices.length), practices});
  }
  // Lowest attendance first, so whoever is missing the most is on top; then by name.
  members.sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101) || b.missed - a.missed || a.name.localeCompare(b.name));
  const attended = members.reduce((n, m) => n + m.attended, 0), total = members.reduce((n, m) => n + m.total, 0);
  const programs = (Array.isArray(state?.programs) ? state.programs : []).map((p: any) => ({id: String(p.id), name: String(p.name ?? p.id)}));
  return {range, kind, from, to, label, today, members,
    totals: {attended, missed: total - attended, total, percent: pct(attended, total)}, programs, semesters: list};
}
