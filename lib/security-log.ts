// The owner's Security activity page (issue #127): each recorded event in plain words, with the person's name or
// email instead of internal ids. Records are never changed; this only reads them and looks up names.
import {env} from 'cloudflare:workers';
import {programDetails} from './program-names';
import {dayDate, dayTime, fullDate, when} from './datetime';
import {allFamilies, keysetPage} from './paging';
import {failureWords} from './email';
import {REJECTIONS} from './stripe-outcomes';

export type SecurityRow = {actor: string; action: string; target: string; created_at: string};
export type SecurityNames = {
  people: Record<string, string>;      // account id -> "Name (email)" or email
  you: string[];                       // account ids of the owner reading the page
  approvals: Record<string, string>;   // program approval id -> wrestler name
  waitlist: Record<string, string>;    // waitlist entry id -> wrestler name
  orders: Record<string, {wrestler: string; item: string}>;
  waivers: Record<string, string>;     // waiver, consent form and contract version id -> title
  wrestlers: Record<string, string>;   // "accountId/wrestlerId" -> wrestler name
  requests: Record<string, string>;    // data request id -> family
  curricula: Record<string, string>;   // curriculum or curriculum group id -> name
  coaches: Record<string, string>;     // coach email -> name
  cash?: Record<string, {wrestler: string; item: string}>;   // pay-at-the-academy booking id (issue #248)
  scholarships?: Record<string, string>;   // scholarship id -> wrestler name (issue #272)
};
export type SecurityEntry = {title: string; detail: string; who: string; at: string};

const TITLES: Record<string, string> = {
  // Written until Nov 14 (issue #347), when the second sign-in step was removed. Nothing writes it now; old rows still read.
  mfa_verified: 'Sign-in code verified (no longer used)',
  backup_exported: 'Backup downloaded',
  backup_restored: 'Backup restored',
  coach_opening_added: 'Lesson opening added',
  coach_opening_removed: 'Lesson opening removed',
  coach_opening_changed: 'Lesson type or spots changed',
  owner_opening_added: 'Lesson openings added for a coach',
  owner_opening_changed: 'A coach’s lesson type or spots changed',
  owner_opening_removed: 'A coach’s lesson opening removed',
  lesson_group_requested: 'Private lesson group asked for',
  lesson_group_canceled: 'Private lesson group called off',
  stripe_test_key_saved: 'Stripe test key saved',
  stripe_live_key_saved: 'Stripe live key saved',
  stripe_account_recorded: 'Stripe account connected',
  stripe_account_reset: 'Stripe account disconnected',
  program_approval_requested: 'SWA Advanced approval requested',
  program_approval_approved: 'SWA Advanced approved',
  program_approval_declined: 'SWA Advanced declined',
  program_approval_deleted: 'SWA Advanced request deleted',
  program_curriculum_saved: 'Curriculum saved',
  curricula_reordered: 'Curricula rearranged',
  curriculum_lessons_reordered: 'Curriculum lessons rearranged',
  curriculum_lesson_created: 'Curriculum lesson added',
  curriculum_lesson_updated: 'Curriculum lesson updated',
  curriculum_lesson_deleted: 'Curriculum lesson deleted',
  practice_plan_shared: 'Practice plan shared with coaches',
  practice_plan_draft: 'Practice plan saved privately',
  practice_plan_hidden: 'Practice plan hidden from coaches',
  practice_plan_removed: 'Practice plan removed',
  coach_payment_recorded: 'Payment to a coach recorded',
  coach_payment_deleted: 'Payment to a coach deleted',
  coach_w9_received: 'Coach W-9 marked received',
  coach_w9_cleared: 'Coach W-9 mark taken off',
  coach_shift_removed: 'Coach removed one of their shifts',
  coach_shift_removed_by_owner: 'Coach shift removed by the academy',
  coach_access_granted: 'Coach access given',
  coach_access_revoked: 'Coach access removed',
  coach_permanently_removed: 'Coach removed permanently',
  coach_records_deleted: 'Removed coaches’ records deleted after 3 years',
  waitlist_offer: 'Waitlist seat offered',
  pass_revoked: 'Entry pass replaced',
  door_checkin_enabled: 'iPad set up for door check-in',
  door_checkin_disabled: 'Door check-in iPad turned off',
  usaw_card_valid: 'USA Wrestling card verified',
  usaw_card_invalid: 'USA Wrestling card marked not valid',
  usaw_card_review_cleared: 'USA Wrestling card review cleared',
  usaw_card_lookup_verified: 'USA Wrestling card verified by lookup',
  lesson_settings_saved: 'Private lesson prices or coach pay saved',
  announcement_sent: 'Announcement sent',
  emails_resent: 'Emails that didn’t send were sent again',
  waiver_published: 'Waiver published',
  waiver_retired: 'Waiver no longer required',
  waiver_signed: 'Waiver signed',
  parent_consent_published: 'Parent Consent Form published',
  parent_consent_retired: 'Parent Consent Form no longer required',
  parent_consent_signed: 'Parent Consent Form signed',
  coach_contract_published: 'Coach contract published',
  coach_contract_retired: 'Coach contract no longer asked for',
  coach_contract_signed: 'Coach contract signed',
  waiver_reissued: 'Family asked to sign the waiver again',
  parent_consent_reissued: 'Family asked to sign the Parent Consent Form again',
  coach_contract_reissued: 'Coach asked to sign the contract again',
  membership_transferred: 'Membership moved to another program',
  booking_exception_granted: 'Booking allowed anyway',
  booking_exception_removed: 'Booking exception removed',
  offline_payment_recorded: 'Offline payment recorded',
  offline_payment_voided: 'Offline payment voided',
  cash_received: 'Cash received at the academy',
  cash_booking_canceled: 'Pay-at-the-academy booking canceled',
  account_closure_requested: 'Family asked to close their account',
  data_request_handled: 'Data request handled',
  family_account_deleted: 'Family account deleted',
  stripe_event_rejected: 'Stripe message refused',
  installment_amount_mismatch: 'Monthly payment for a different amount',
  membership_canceled: 'Monthly membership canceled',
  membership_frozen: 'Membership frozen',
  membership_freeze_changed: 'Membership freeze: new day back',
  membership_unfrozen: 'Membership freeze ended',
  waiver_carried_over: 'Waiver signature carried over to a new name',
  parent_consent_carried_over: 'Parent Consent Form signature carried over to a new name',
  lesson_double_booked: 'Lesson paid for twice',
  event_over_capacity: 'Event paid over its seat limit',
  owner_test_alert: 'Test alert from Site health',
  // Issue #272: card disputes from Stripe, and the owner's settings and scholarship changes.
  payment_disputed: 'Card payment disputed by the family’s bank',
  dispute_funds_withdrawn: 'Disputed payment taken back by the bank',
  dispute_funds_reinstated: 'Disputed payment returned to the academy',
  dispute_closed: 'Card dispute closed',
  academy_settings_saved: 'Academy settings saved',
  scholarship_offered: 'Scholarship offered',
  scholarship_revoked: 'Scholarship offer withdrawn',
  scholarship_ended: 'Scholarship ended',
  scholarship_deleted: 'Scholarship deleted',
  lesson_made_private: 'Lesson time made private',
  lesson_made_public: 'Lesson time made public',
};
const DISPUTE_REASONS: Record<string, string> = {fraudulent: 'the family says they did not make it', duplicate: 'the family says it was charged twice', product_not_received: 'the family says they did not get what they paid for',
  subscription_canceled: 'the family says the membership was canceled', unrecognized: 'the family did not recognise the charge', credit_not_processed: 'the family says a refund was promised', general: 'no reason given'};


const program = (id: string) => programDetails[id]?.name ?? id;
const money = (cents: string) => Number.isFinite(Number(cents)) ? '$' + (Number(cents) / 100).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '';
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const humanize = (action: string) => action.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());

export function describeSecurityEvent(row: SecurityRow, names: SecurityNames, now: Date = new Date()): SecurityEntry {
  const t = String(row.target ?? ''), [first = '', ...rest] = t.split(' ');
  const wrestler = (key: string) => names.wrestlers[key] ?? 'A wrestler who has since been removed';
  const order = (id: string) => names.orders[id];
  let detail = '';
  switch (row.action) {
    case 'coach_access_granted': case 'coach_access_revoked': case 'coach_permanently_removed':
      detail = t.startsWith('former-coach-') ? 'A former coach' : names.coaches[t.toLowerCase()] ? `${names.coaches[t.toLowerCase()]} (${t})` : t; break;
    case 'coach_payment_recorded': case 'coach_payment_deleted':   // "coach email · $120.00 · day paid · how · for dates" (issue #370)
    case 'coach_shift_removed': case 'coach_shift_removed_by_owner': {
      // A removed shift is deleted (issue #375), so this line is its record: "coach email · day · practice · role ·
      // times · reason". Lines written before that hold only the shift's id, which says nothing to a reader.
      const [email, ...words] = t.split(' · ');
      detail = /^[0-9a-f-]{36}$/i.test(t) ? '' : [names.coaches[email.toLowerCase()] ? `${names.coaches[email.toLowerCase()]} (${email})` : email, ...words].join(' · '); break;
    }
    case 'coach_w9_received': case 'coach_w9_cleared': {
      // "coach email day" (issue #400): who, and the day the W-9 came in. Never a tax ID: the site has none.
      const who = first.startsWith('former-coach-') ? 'A former coach' : names.coaches[first.toLowerCase()] ? `${names.coaches[first.toLowerCase()]} (${first})` : first;
      detail = [who, rest[0] ? 'W-9 dated ' + rest[0] : ''].filter(Boolean).join(' · '); break;
    }
    case 'coach_records_deleted': {
      // Counts only (issue #212): "finished:1 in-progress:0 deleted:12 anonymized:4".
      const n = Object.fromEntries(t.split(' ').map(p => p.split(':')).map(([k, v]) => [k, Number(v) || 0]));
      detail = [n.finished ? plural(n.finished, 'former coach', 'former coaches') + ' done' : '', n['in-progress'] ? 'more to do tomorrow' : '',
        plural(n.deleted ?? 0, 'record', 'records') + ' deleted', plural(n.anonymized ?? 0, 'record', 'records') + ' kept without the coach’s name'].filter(Boolean).join(' · '); break;
    }
    case 'practice_plan_shared': case 'practice_plan_draft': case 'practice_plan_hidden': case 'practice_plan_removed': {
      const [p, d] = t.split(':'); detail = d ? `${program(p)} · ${dayDate(d)}` : program(p); break;
    }
    // A deleted request or scholarship (issue #388) is gone, so its line says what it was: "Sam Example · approved",
    // "Sam Example · Advanced · ended · signed".
    case 'program_approval_deleted': case 'lesson_made_private': case 'lesson_made_public': detail = t; break;   // "Coach Dana · Mon, Nov 23 · 10:00 AM" (#390)
    case 'scholarship_deleted': { const [who = '', prog = '', ...was] = t.split(' · '); detail = [who, prog ? program(prog) : '', ...was].filter(Boolean).join(' · '); break; }
    case 'program_approval_requested': case 'program_approval_approved': case 'program_approval_declined':
      detail = names.approvals[t] ?? ''; break;
    case 'waitlist_offer': detail = names.waitlist[t] ?? ''; break;
    case 'pass_revoked': case 'usaw_card_valid': case 'usaw_card_invalid': case 'usaw_card_review_cleared': case 'usaw_card_lookup_verified': detail = wrestler(t); break;
    case 'waiver_published': case 'waiver_retired': case 'parent_consent_published': case 'parent_consent_retired':
    case 'coach_contract_published': case 'coach_contract_retired': case 'coach_contract_signed': detail = names.waivers[t] ?? ''; break;
    case 'waiver_signed': case 'parent_consent_signed': {
      const [version, ...w] = t.split('/'); const key = row.actor + '/' + w.join('/');
      detail = [names.waivers[version], names.wrestlers[key]].filter(Boolean).join(' · '); break;
    }
    // Issue #239: "version/account/wrestler" for a family, "email version" for a coach.
    case 'waiver_reissued': case 'parent_consent_reissued': {
      const [version, ...w] = t.split('/');
      detail = [names.waivers[version], wrestler(w.join('/'))].filter(Boolean).join(' · '); break;
    }
    case 'coach_contract_reissued': {
      const coach = first.startsWith('former-coach-') ? 'A former coach' : names.coaches[first.toLowerCase()] ?? first;
      detail = [coach, names.waivers[rest[0] ?? '']].filter(Boolean).join(' · '); break;
    }
    case 'offline_payment_recorded': case 'cash_received': {
      const o = order(first); detail = [o?.wrestler, o?.item, money(rest[1] ?? '')].filter(Boolean).join(' · '); break;
    }
    case 'offline_payment_voided': { const o = order(t); detail = o ? `${o.wrestler} · ${o.item}` : ''; break; }
    // Issue #314: "orderId family|owner". No more charges; the membership runs to the end of the paid month.
    // "order start..end" (issue #443), plus "owed N" when frozen: the wrestler and the dates.
    case 'membership_frozen': case 'membership_freeze_changed': case 'membership_unfrozen': { const o = order(first), [from, to] = String(rest[0] ?? '').split('..'); detail = [o ? `${o.wrestler} · ${o.item}` : '', from && to ? `Frozen ${from} to ${to}` : '', rest[2] ? `${rest[2]} days owed back` : ''].filter(Boolean).join(' · '); break; }
    case 'membership_canceled': { const o = order(first); detail = [o ? `${o.wrestler} · ${o.item}` : '', rest[0] === 'owner' ? 'Canceled for the family' : 'Canceled online by the family'].filter(Boolean).join(' · '); break; }
    // Issue #272: "orderId cents reason" (created), "orderId cents" (money moved) or "orderId cents status" (closed).
    case 'payment_disputed': case 'dispute_funds_withdrawn': case 'dispute_funds_reinstated': case 'dispute_closed': {
      const o = order(first), why = row.action === 'payment_disputed' ? DISPUTE_REASONS[rest[1] ?? ''] ?? rest[1]?.replace(/_/g, ' ') : row.action === 'dispute_closed' ? (rest[1] === 'won' ? 'The academy won' : rest[1] === 'lost' ? 'The academy lost' : rest[1]?.replace(/_/g, ' ')) : '';
      detail = [o ? `${o.wrestler} · ${o.item}` : '', money(rest[0] ?? ''), why, row.action === 'payment_disputed' ? 'Answer it in Stripe before its deadline.' : ''].filter(Boolean).join(' · '); break;
    }
    // Issue #272: the summary of what changed, written by lib/academy-changes.ts, or "scholarshipId program cents".
    case 'academy_settings_saved': case 'curriculum_lesson_deleted': detail = t; break;
    case 'scholarship_offered': case 'scholarship_revoked': case 'scholarship_ended':
      detail = [names.scholarships?.[first] ?? '', rest[0] ? program(rest[0]) : '', rest[1] ? money(rest[1]) + ' a month' : ''].filter(Boolean).join(' · '); break;
    case 'cash_booking_canceled': { const c = names.cash?.[t]; detail = c ? `${c.wrestler} · ${c.item}` : ''; break; }
    case 'membership_transferred': {
      const o = order(first), [from = '', to = ''] = (rest[0] ?? '').split('->');
      detail = `${o?.wrestler ? o.wrestler + ': ' : ''}${program(from)} → ${program(to)} from ${fullDate(rest[1] ?? '')}`; break;
    }
    case 'booking_exception_granted': {
      const m = /^(\w+) (\S+) until (\S+)$/.exec(t);
      detail = m ? `${wrestler(m[2])} may book without a ${m[1] === 'usaw' ? 'current USA Wrestling card' : m[1] === 'parent_consent' ? 'signed Parent Consent Form' : 'signed waiver'} until ${fullDate(m[3])}` : ''; break;
    }
    // The owner changing a coach's openings (issue #239): "email count", "email openingId" or "email date start".
    case 'owner_opening_added': case 'owner_opening_changed': case 'owner_opening_removed': {
      const coach = first.startsWith('former-coach-') ? 'A former coach' : names.coaches[first.toLowerCase()] ?? first;
      detail = [coach, row.action === 'owner_opening_added' && rest[0] ? plural(Number(rest[0]), 'opening', 'openings')
        : row.action === 'owner_opening_removed' && rest[0] ? dayTime(rest[0], rest[1]) : ''].filter(Boolean).join(' · '); break;
    }
    case 'announcement_sent': detail = rest[0] ? 'Sent to ' + plural(Number(rest[0]), 'family', 'families') : ''; break;
    case 'emails_resent': detail = t; break;
    // Issue #263: "sent" or "failed:<reason>" (lib/email.ts).
    case 'owner_test_alert': detail = t === 'sent' ? 'Sent to the owner address' : t.startsWith('failed:') ? 'Didn’t send. ' + failureWords(t.slice(7)) : ''; break;
    case 'stripe_account_recorded': case 'stripe_account_reset': detail = /^acct_[A-Za-z0-9]{8,64}$/.test(t) ? 'Stripe account ' + t : ''; break;
    case 'account_closure_requested': detail = names.people[t] ?? ''; break;
    case 'data_request_handled': detail = names.requests[t] ?? ''; break;
    // Counts only (issue #259): "deleted-family-<id> deleted:12 payments-kept:2 test:1".
    case 'family_account_deleted': {
      const n = Object.fromEntries(rest.map(p => p.split(':')).map(([k, v]) => [k, Number(v) || 0]));
      detail = [n.test ? 'A test account' : '', plural(n.deleted ?? 0, 'record', 'records') + ' deleted',
        n['payments-kept'] ? plural(n['payments-kept'], 'payment', 'payments') + ' kept for the books as “Deleted family”' : ''].filter(Boolean).join(' · '); break;
    }
    case 'program_curriculum_saved': case 'curriculum_lesson_created': case 'curriculum_lesson_updated': case 'curriculum_lessons_reordered': detail = names.curricula[t] ?? ''; break;
    case 'stripe_event_rejected': detail = REJECTIONS[rest[0] ?? ''] ?? 'Stripe sent a payment message the site could not match.'; break;
    // Issue #271: "orderId paymentNumber paidCents expectedCents". The payment counted; the owner checks it was meant.
    case 'installment_amount_mismatch': {
      const o = order(first);
      detail = [o ? `${o.wrestler} · ${o.item}` : '', rest[0] ? `payment ${rest[0]}` : '', rest[1] && rest[2] ? `Stripe collected ${money(rest[1])}, the price is ${money(rest[2])}. The payment counted; check the subscription in Stripe` : ''].filter(Boolean).join(' · '); break;
    }
    // Issue #271: "version/account/wrestler" like a reissue; the reason is kept with the carry-over itself.
    case 'waiver_carried_over': case 'parent_consent_carried_over': {
      const [version, ...w] = t.split('/');
      detail = [names.waivers[version], wrestler(w.join('/'))].filter(Boolean).join(' · '); break;
    }
    case 'lesson_double_booked': case 'event_over_capacity': {
      const o = order(first), m = /^(\d{4}-\d{2}-\d{2}): (\d+) paid for (\d+) seats?$/.exec(rest.join(' '));
      detail = [o ? `${o.wrestler} · ${o.item}` : '', m ? `${fullDate(m[1])}: ${m[2]} paid for ${plural(Number(m[3]), 'seat', 'seats')}. Refund one or move it.` : ''].filter(Boolean).join(' · '); break;
    }
  }
  const who = row.actor === 'stripe' ? 'Stripe' : row.actor === 'system' ? 'The site' : row.actor.startsWith('former-coach-') ? 'A former coach' : names.you.includes(row.actor) ? 'You' : names.people[row.actor] ?? 'Another account';
  return {title: TITLES[row.action] ?? humanize(row.action), detail, who, at: when(row.created_at, now)};
}

type Q<T> = {results: T[]};
const all = async <T>(sql: string): Promise<T[]> => ((await env.DB!.prepare(sql).all<T>()) as Q<T>).results;

// Events newest first, 100 a page (issue #46), described. ownerIds are the ids the reading owner is recorded under.
// `cursor` comes from the previous page's `next`, for older events.
export const SECURITY_PAGE = 100;
export async function securityLogPage(ownerIds: string[], cursor?: unknown): Promise<{entries: SecurityEntry[]; next: string | null}> {
  const page = await keysetPage<SecurityRow & {id: string}>({select: 'id,actor,action,target,created_at', from: 'FROM security_events',
    cols: [{expr: 'created_at', desc: true}, {expr: 'id', desc: true}], keyOf: r => [r.created_at, r.id], cursor, limit: SECURITY_PAGE});
  const rows = page.rows;
  const names: SecurityNames = {people: {}, you: ownerIds, approvals: {}, waitlist: {}, orders: {}, waivers: {}, wrestlers: {}, requests: {}, curricula: {}, coaches: {}, cash: {}, scholarships: {}};
  const families = await allFamilies();
  for (const f of families) {
    let p: any = {}; try { p = JSON.parse(f.payload); } catch {}
    names.people[f.user_id] = p.parentName ? `${p.parentName} (${f.email})` : f.email;
    for (const w of Array.isArray(p.wrestlers) ? p.wrestlers : []) if (w?.id) names.wrestlers[`${f.user_id}/${w.id}`] = String(w.name ?? '');
  }
  for (const c of await all<{email: string; name: string}>('SELECT email,name FROM staff_access')) names.coaches[c.email.toLowerCase()] = c.name;
  for (const o of await all<{user_id: string; coach_email: string | null}>('SELECT DISTINCT user_id,coach_email FROM coach_openings WHERE coach_email IS NOT NULL'))
    names.people[o.user_id] ??= names.coaches[o.coach_email!.toLowerCase()] ? `${names.coaches[o.coach_email!.toLowerCase()]} (${o.coach_email})` : o.coach_email!;
  // Coaches who collected cash at the door (issue #248) are named from the payment they recorded.
  for (const c of await all<{id: string; name: string; email: string}>(`SELECT DISTINCT json_extract(pricing,'$.recordedBy') AS id,json_extract(pricing,'$.collectedBy') AS name,json_extract(pricing,'$.collectedByEmail') AS email
      FROM orders WHERE source='offline' AND json_extract(pricing,'$.collectedByEmail') IS NOT NULL AND json_extract(pricing,'$.recordedBy') IS NOT NULL`))
    names.people[c.id] ??= c.email.startsWith('former-coach-') ? 'A former coach' : `${c.name} (${c.email})`;
  for (const a of await all<{id: string; wrestler_name: string}>('SELECT id,wrestler_name FROM program_approvals')) names.approvals[a.id] = a.wrestler_name;
  for (const w of await all<{id: string; wrestler_name: string}>('SELECT id,wrestler_name FROM waitlist_entries')) names.waitlist[w.id] = w.wrestler_name;
  for (const o of await all<{id: string; wrestler_name: string; item_label: string}>('SELECT id,wrestler_name,item_label FROM orders')) names.orders[o.id] = {wrestler: o.wrestler_name, item: o.item_label};
  for (const v of await all<{id: string; title: string}>('SELECT id,title FROM waiver_versions')) names.waivers[v.id] = v.title;
  for (const c of await all<{id: string; wrestler_name: string; item_label: string; session_date: string}>("SELECT id,wrestler_name,item_label,session_date FROM cash_bookings WHERE status='canceled' AND canceled_by NOT IN ('stripe')"))
    names.cash![c.id] = {wrestler: c.wrestler_name, item: `${c.item_label}, ${dayDate(c.session_date)}`};
  for (const r of await all<{id: string; user_id: string; email: string}>('SELECT id,user_id,email FROM data_requests')) names.requests[r.id] = names.people[r.user_id] ?? r.email;
  for (const c of await all<{id: string; name: string}>('SELECT id,name FROM practice_curricula UNION ALL SELECT id,name FROM practice_curriculum_groups')) names.curricula[c.id] = c.name;
  names.scholarships = {};
  for (const s of await all<{id: string; wrestler_name: string}>('SELECT id,wrestler_name FROM scholarship_awards')) names.scholarships[s.id] = s.wrestler_name;
  return {entries: rows.map(r => describeSecurityEvent(r, names)), next: page.next};
}
export async function securityLog(ownerIds: string[]): Promise<SecurityEntry[]> { return (await securityLogPage(ownerIds)).entries; }
