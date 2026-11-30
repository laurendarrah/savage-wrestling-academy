// Registration progress (issue #427; Justin's decision of Nov 30): the steps a family goes through before training, for
// the bar at the top of the family page, the waiver, the Parent Consent Form and Choose training. The steps and their
// rules are the family home's "Get set up" card (#132, app/family/screen.html setupSteps), worked out here from saved
// records so every page shows the same thing:
//   1. Your details: the parent's name and phone number are saved.
//   2. Wrestler and USA Wrestling card: at least one wrestler, each with a current or verified card that the USA
//      Wrestling lookup did not flag (inactive, not found, or in another name, #202).
//   3. Waiver, while a version is published: signed for every wrestler.
//   4. Parent Consent Form, while a version is published: signed for every wrestler.
//   5. Choose training: a paid order, an active scholarship, or a booking to pay at the academy.
// When every step is done the bar says so ("All steps complete") until the first booked session has passed: the day
// after the earliest session booked, or once a wrestler has been checked in. Then it is not shown at all.
import {env} from 'cloudflare:workers';
import {academyToday} from './public-schedule';
import {cardStatus, type Review} from './usaw';
import {lookupsFor, lookupView} from './usaw-check';
import {currentVersion, signatureFor, type Kind} from './documents';

export type StepKey = 'details' | 'wrestler' | 'waiver' | 'consent' | 'training';
export type Step = {key: StepKey; title: string; done: boolean; href: string};
export type Progress = {steps: Step[]; done: number; total: number; complete: boolean; show: boolean; next: Step | null};

const FLAGGED = ['inactive', 'not_found', 'mismatch'];
const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';

export async function setupProgress(userId: string, today = academyToday()): Promise<Progress> {
  const row = await env.DB!.prepare('SELECT payload FROM family_accounts WHERE user_id=?').bind(userId).first<{payload: string}>();
  let profile: any = null;
  try { profile = row ? JSON.parse(row.payload) : null; } catch { profile = null; }
  const kids: {id: string; name: string; usawNumber?: string; usawExpires?: string}[] = Array.isArray(profile?.wrestlers) ? profile.wrestlers : [];
  const steps: Step[] = [];
  steps.push({key: 'details', title: 'Your details', href: '/family#editor', done: !!(text(profile?.parentName) && text(profile?.phone))});

  // Cards: the same answer as the family page, with the owner's reviews and the latest USA Wrestling lookups.
  const reviews = (await env.DB!.prepare('SELECT wrestler_id,number,expires,status,note,reviewed_at,reviewed_by FROM usaw_reviews WHERE user_id=?').bind(userId)
    .all<NonNullable<Review> & {wrestler_id: string}>()).results;
  const reviewOf = new Map(reviews.map(r => [r.wrestler_id, r]));
  const lookups = await lookupsFor(userId);
  const cardOk = (w: typeof kids[number]) => {
    const s = cardStatus(w, reviewOf.get(w.id) ?? null, today);
    if (s.state === 'verified') return true;
    if (s.state !== 'current') return false;
    const l = lookupView(w, lookups.get(w.id));
    return !(l && FLAGGED.includes(l.outcome));
  };
  steps.push({key: 'wrestler', title: 'Wrestler and USA Wrestling card', href: '/family#editor', done: kids.length > 0 && kids.every(cardOk)});

  // Documents count only while a version is published, as for booking and check-in.
  for (const [kind, key, title, href] of [['waiver', 'waiver', 'Sign the waiver', '/waiver'], ['parent_consent', 'consent', 'Sign the Parent Consent Form', '/consent']] as [Kind, StepKey, string, string][]) {
    const version = await currentVersion(kind);
    if (!version) continue;
    let signed = kids.length > 0;
    for (const w of kids) if (signed && !(await signatureFor(version.id, userId, w.id, w.name, kids))) signed = false;
    steps.push({key, title, href, done: signed});
  }

  // Training, and the earliest session it booked.
  const [orders, awards, cash, attended] = await env.DB!.batch([
    env.DB!.prepare("SELECT kind,dates,term_start FROM orders WHERE user_id=? AND status='paid'").bind(userId),
    env.DB!.prepare("SELECT accepted_at FROM scholarship_awards WHERE user_id=? AND status='active'").bind(userId),
    env.DB!.prepare("SELECT session_date,dates FROM cash_bookings WHERE user_id=? AND status IN ('due','paid')").bind(userId),
    env.DB!.prepare('SELECT 1 AS n FROM attendance WHERE user_id=? LIMIT 1').bind(userId),
  ]);
  const days: string[] = [];
  const addDays = (json: unknown) => { try { const d = JSON.parse(String(json ?? '[]')); if (Array.isArray(d)) for (const x of d) if (typeof x === 'string') days.push(x); } catch {} };
  for (const o of orders.results as any[]) { if (o.term_start) days.push(o.term_start); addDays(o.dates); }
  for (const a of awards.results as any[]) if (a.accepted_at) days.push(String(a.accepted_at).slice(0, 10));
  for (const c of cash.results as any[]) { if (c.session_date) days.push(c.session_date); addDays(c.dates); }
  const trained = (orders.results.length + awards.results.length + cash.results.length) > 0;
  steps.push({key: 'training', title: 'Choose training', href: '/register', done: trained});

  const done = steps.filter(s => s.done).length, complete = done === steps.length;
  const first = days.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()[0];
  const firstPassed = attended.results.length > 0 || (!!first && first < today);
  return {steps, done, total: steps.length, complete, show: !complete || !firstPassed, next: steps.find(s => !s.done) ?? null};
}
