// One look on every page (issue #129). The Worker passes each HTML page through decoratePage(), which adds the shared
// stylesheet, the browser icons and the same top bar (logo home link, Calendar, Home) everywhere, so no page needs its
// own copy. "/" sends each person to their own home (owner dashboard, coach home, family home or the welcome page).
// Left alone: printable documents and pages shown inside other pages. Owner pages get the owner shell instead of the
// top bar (issue #261, lib/owner-shell.ts), including the owner dashboard at "/".
import {OWNER_SHELL_HEADER, OWNER_SHELL_HEAD, ownerTabs, wrapOwnerBody} from './owner-shell';
// The door check-in screen (issue #473) is left alone too: a wrestler at the iPad gets no menu or links to wander off to.
const SKIP = new Set(['/', '/scholarship-agreement', '/annual-agreement', '/waiver-copy', '/door']);
const HOMES = new Set(['/family', '/coach']);

export function shouldDecorate(url: URL, contentType: string | null, ownerShell = false) {
  if (!contentType?.startsWith('text/html')) return false;
  if ((SKIP.has(url.pathname) && !(ownerShell && url.pathname === '/')) || url.pathname.startsWith('/api/')) return false;
  return !url.searchParams.has('embed') && !url.searchParams.has('embedded');
}

// The family's pages (issue #282): the top bar carries the family's links on a desk, and a phone gets the tab bar
// (familyTabs) instead of the bar's links. Their Calendar is /family/calendar (issue #497), so the family's header and
// tabs stay while they look at it; the public /calendar keeps the public bar. Every page here is a family's own; the owner and coaches never open them.
// QR entry passes are off for now (issue #517, Justin Dec 7): wrestlers check in on the door iPad by name, or by hand on
// the roster. Pass, Entry pass and Scan a pass are hidden while this is false; the pass tokens and the scan API stay, so
// turning it back on (with the pages' own SHOW_PASS / SCAN_PASSES switches) brings them back.
export const ENTRY_PASSES = false;
const FAMILY_PAGES = new Set(['/family', '/family/calendar', '/register', '/booking', '/lesson', '/inbox', '/pass', '/wrestler', '/waiver', '/consent', '/scholarship']);
export function familyPage(pathname: string) { return FAMILY_PAGES.has(pathname); }
const current = (pathname: string, href: string) => (href === pathname || (href === '/' && HOMES.has(pathname)) ? ' aria-current="page"' : '');

// The welcome page is the registration portal (issue #534): its bar jumps to the page's Programs, Memberships and
// Events, then Calendar, Sign in and a red Create account. On a phone the bar keeps Sign in and Create account; the
// sections are right below. The other public pages keep the same bar (issue #545; Justin, Dec 10: "the header stays
// and the page we select shows up below"): their section links go back to the welcome page's sections, and someone
// already signed in sees My account instead of Sign in and Create account (public/portal-bar.js).
const PORTAL_PAGES = new Set(['/welcome', '/calendar', '/login', '/help', '/membership-terms']);
export function portalPage(pathname: string) { return PORTAL_PAGES.has(pathname); }
function portalLinks(pathname: string) {
  const back = pathname === '/welcome' ? '' : '/welcome', at = (href: string) => current(pathname, href);
  return `<a class="swa-bar__jump" href="${back}#programs">Programs</a><a class="swa-bar__jump" href="${back}#memberships">Memberships</a><a class="swa-bar__jump" href="${back}#events">Events</a>`
    + `<a class="swa-bar__jump" href="/calendar"${at('/calendar')}>Calendar</a><a href="/login" data-portal-guest${at('/login')}>Sign in</a><a class="swa-bar__cta" href="/login?mode=signup" data-portal-guest>Create account</a>`;
}
const PORTAL_BAR = '<script src="/portal-bar.js" defer></script>';
export function topBar(pathname: string) {
  const family = familyPage(pathname), welcome = portalPage(pathname), at = (href: string) => current(pathname, href);
  const links = welcome ? portalLinks(pathname) : family
    ? `<a href="/"${at('/')}>Home</a><a href="/family/calendar"${at('/family/calendar')}>Calendar</a>${ENTRY_PASSES ? `<a href="/pass"${at('/pass')}>Pass</a>` : ''}<a href="/inbox"${at('/inbox')}>Messages<span class="swa-bar__badge" data-inbox-badge hidden></span></a>`
    : `<a href="/calendar"${at('/calendar')}>Calendar</a><a href="/"${at('/')}>Home</a>`;
  return `<header class="swa-bar${family ? ' swa-bar--family' : welcome ? ' swa-bar--welcome' : ''}"><div class="swa-bar__inner">`
    + `<a class="swa-bar__home" href="${welcome ? '/welcome' : '/'}" aria-label="Savage Wrestling Academy home"><img src="/brand/savage-logo-128.png" alt="" width="40" height="40"><span class="swa-bar__word">SAVAGE</span></a>`
    + `<nav class="swa-bar__links" aria-label="Site">${links}</nav>`
    + '</div></header>';
}

// The phone tab bar on family pages: Home, Calendar, Pass, Messages, Account (the family home's Account menu). The
// Messages tab and the top bar's Messages link carry the unread count, which public/inbox-badge.js fills in on every
// family page (issue #440; marked data-inbox-badge). Styled in public/savage.css (.swa-tabs, .swa-bar__badge).
const TAB_ICONS: Record<string, string> = {
  home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  pass: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3M21 14v7h-7"/>',
  messages: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M20 21a8 8 0 0 0-16 0"/>',
};
// The script that fills the unread badges on a family page (issue #440).
const INBOX_BADGE = '<script src="/inbox-badge.js" defer></script>';
export function familyTabs(pathname: string) {
  const icon = (name: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${TAB_ICONS[name]}</svg>`;
  const tab = (href: string, name: string, label: string, extra = '') => `<a href="${href}"${current(pathname, href)}${extra}>${icon(name)}${label}</a>`;
  return '<nav class="swa-tabs" aria-label="Family">'
    + tab('/', 'home', 'Home') + tab('/family/calendar', 'calendar', 'Calendar') + (ENTRY_PASSES ? tab('/pass', 'pass', 'Pass') : '')
    + tab('/inbox', 'messages', 'Messages<span class="swa-tabs__badge" id="inboxBadge" data-inbox-badge hidden></span>', ' id="inboxLink"')
    + tab('/family#account', 'account', 'Account')
    + '</nav>';
}

const ICONS = '<link rel="icon" href="/brand/favicon-32.png" sizes="32x32"><link rel="icon" href="/brand/favicon-64.png" sizes="64x64">'
  + '<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png">';
// The toast helper (public/toast.js) rides along with the stylesheet, so any page can call swaToast(text) (issue #280).
// The stylesheet stays the last thing in <head>, so it wins over a page's own styles.
const HEAD = ICONS + '<script src="/toast.js" defer></script><link rel="stylesheet" href="/savage.css">';

// The public pages open with the black header band (.swa-head, issue #146). Every other page is someone's workspace
// and opens with a title row instead (issue #280): the brand lives in the top bar, the page gets to the point.
const BAND_PAGES = new Set(['/welcome', '/calendar', '/login', '/coach-join', '/help']);
export function bandPage(pathname: string) { return BAND_PAGES.has(pathname) || pathname.startsWith('/help/'); }

// A page's opening: optional back links, an optional eyebrow line, the heading and an optional intro paragraph.
// Status lines and notices stay outside; pages with their own header are left alone.
// After the heading: paragraphs that hold only a link (Family accounts' "SWA Advanced approvals →"), which become the
// title row's actions, then at most one intro paragraph. Status lines and notices never come along.
const LINK_LINE = /\s*<p>\s*<a\b[^>]*>[^<]*<\/a>\s*<\/p>/;
const INTRO_P = /\s*<p\b(?![^>]*(?:id="status"|role="status"|class="notice"))[^>]*>[\s\S]*?<\/p>/;
const OPENING = new RegExp(`^(\\s*(?:<a\\b[^>]*>[^<]*<\\/a>\\s*)*(?:<p class="eyebrow"[^>]*>[^<]*<\\/p>\\s*)?<h1\\b[^>]*>[\\s\\S]*?<\\/h1>(?:${LINK_LINE.source})*(?:${INTRO_P.source})?)`);
const HAND_WRITTEN_HEAD = /<div class="swa-head">([\s\S]*?)<\/div>/;
// The visible intro is one short sentence. A first sentence longer than this (the roster's 44-word opener) would be a
// paragraph again, so the whole intro goes behind the disclosure and the page opens with its controls.
export const INTRO_MAX = 140;

export function pageHead(html: string, pathname = '', opts: {band?: boolean; after?: string} = {}) {
  const band = opts.band ?? bandPage(pathname);
  // What follows the title row (the owner shell's switch between sister pages, issue #283).
  const titleRow = (opening: string, page: string) => titleRow_(opening, page) + (opts.after ?? '');
  if (/class="[^"]*\b(?:fam-hero|hero)\b/.test(html)) return html;
  if (/class="[^"]*\bswa-head\b/.test(html)) {
    // A page that writes the band itself (Choose training) keeps it only when it is public; otherwise it becomes the
    // title row too, from the same markup.
    if (band) return html;
    const own = html.match(HAND_WRITTEN_HEAD);
    return own ? html.replace(own[0], titleRow(own[1], html)) : html;
  }
  const main = html.match(/<main\b[^>]*>/i);
  if (!main || main.index === undefined) return html;
  const at = main.index + main[0].length, rest = html.slice(at);
  // Pages whose opening is already one block (the calendar's header, the Messages heading row) just get the class,
  // or, off the public pages, become the title row with their buttons as its actions.
  const block = rest.match(/^\s*<(header|div) (id="heading"|class="top")>/);
  if (block && /^[\s\S]*?<h1\b/.test(rest.slice(0, rest.indexOf('</' + block[1] + '>')))) {
    if (band) return html.slice(0, at) + rest.replace(block[0], block[0].replace(/>$/, block[2] === 'class="top"' ? '' : ' class="swa-head">').replace('class="top"', 'class="top swa-head">'));
    const close = '</' + block[1] + '>', end = rest.indexOf(close) + close.length;
    return html.slice(0, at) + titleRow(rest.slice(block[0].length, end - close.length), html) + rest.slice(end);
  }
  const open = rest.match(OPENING);
  if (!open) return html;
  return html.slice(0, at) + (band ? '<div class="swa-head">' + open[1] + '</div>' : titleRow(open[1], html)) + html.slice(at + open[1].length);
}

// The title row: the heading and what came before it on the left with the intro's first sentence under it, and on the
// right any buttons, links or link-only paragraphs that shared the opening block. An intro longer than one sentence
// keeps its first sentence in the row and puts the rest, word for word, behind "How this works"; a first sentence
// longer than INTRO_MAX goes behind it too, whole. An intro a page's script fills in (its id appears in the page
// again) is left whole, since the script replaces it anyway, and so is the intro of a page that already folds its
// explanation into its own details.howto (USA Wrestling cards).
export function titleRow(opening: string, page = '') { return titleRow_(opening, page); }
function titleRow_(opening: string, page = '') {
  const m = opening.match(/^([\s\S]*?<\/h1>)([\s\S]*)$/);
  if (!m) return '<div class="swa-title"><div class="swa-title__text">' + opening + '</div></div>';
  const head = m[1];
  let tail = m[2], intro = '', how = '';
  const links: string[] = [];
  for (let l = tail.match(new RegExp('^' + LINK_LINE.source)); l; l = tail.match(new RegExp('^' + LINK_LINE.source))) { links.push(l[0].trim().replace(/^<p>\s*|\s*<\/p>$/g, '')); tail = tail.slice(l[0].length); }
  const p = tail.match(/^\s*(<p\b(?![^>]*(?:id="status"|role="status"|class="notice"))[^>]*>)([\s\S]*?)<\/p>/);
  if (p) {
    tail = tail.slice(p[0].length);
    const id = p[1].match(/\bid="([^"]+)"/)?.[1];
    const whole = (id ? page.split(id).length > 2 : false) || /class="howto"/.test(page);
    let [first, rest] = whole ? [p[2], ''] : splitSentence(p[2]);
    const hidden = !whole && first.replace(/<[^>]*>/g, '').length > INTRO_MAX;
    if (hidden) [first, rest] = ['', p[2]];
    // The paragraph stays even when empty: a page's script may fill it (coach home's "You coach SWA Intermediate.").
    if (!hidden) intro = p[1] + first + '</p>';
    if (rest) how = `<details class="how"><summary>How this works</summary><p>${rest}</p></details>`;
  }
  const actions = [...links, tail.trim()].filter(Boolean).join('');
  return `<div class="swa-title"><div class="swa-title__text">${head}${intro}</div>${actions ? `<div class="swa-title__actions">${actions}</div>` : ''}</div>${how}`;
}

// Splits inline HTML after its first sentence: a full stop, question or exclamation mark (optionally closed by a
// quote or bracket), a space, then a sentence starting with a capital letter, all outside any tag.
export function splitSentence(inner: string): [string, string] {
  const masked = inner.replace(/<[^>]*>/g, t => '\u0000'.repeat(t.length));
  const end = masked.match(/[.!?]["”’)]?\s+(?=[A-Z“"(])/);
  if (!end || end.index === undefined) return [inner, ''];
  const cut = end.index + end[0].length;
  return [inner.slice(0, cut).trimEnd(), inner.slice(cut).trim()];
}

export function decoratePage(html: string, pathname: string, ownerShell = false) {
  if (html.includes('class="swa-bar') || html.includes('data-swa-shell=')) return html;
  // The dashboard draws its own title row (app/portal.html). It loads the design system like every other page (issue #341).
  const dashboard = ownerShell && pathname === '/';
  const head = HEAD + (ownerShell ? OWNER_SHELL_HEAD : '');
  let out = html.includes('</head>') ? html.replace('</head>', head + '</head>') : head + html;
  const body = out.match(/<body[^>]*>/i);
  // data-swa-page lets the shared stylesheet give a page its own treatment (the sign-in page, for one).
  const tagged = body ? body[0].replace(/^<body/i, `<body data-swa-page="${pathname.replace(/[^\w/-]/g, '')}"${ownerShell ? ' data-swa-shell="owner"' : ''}`) : '';
  // Inside the owner shell every page opens with the title row, the owner guide under /help included.
  if (ownerShell && body) return wrapOwnerBody(dashboard ? out.replace(body[0], tagged) : pageHead(out.replace(body[0], tagged), pathname, {band: false, after: ownerTabs(pathname)}), pathname);
  out = body ? out.replace(body[0], tagged + topBar(pathname)) : topBar(pathname) + out;
  if (portalPage(pathname)) out = out.includes('</body>') ? out.replace('</body>', PORTAL_BAR + '</body>') : out + PORTAL_BAR;
  if (familyPage(pathname)) { const tail = familyTabs(pathname) + INBOX_BADGE; out = out.includes('</body>') ? out.replace('</body>', tail + '</body>') : out + tail; }
  return pageHead(out, pathname);
}

// Scripts a page may run (issue #274). A signed-in page's policy (lib/account-auth.ts) gains a script-src that allows
// only scripts carrying this response's nonce (and what they load: 'strict-dynamic'), so injected markup can never run
// code even if a page forgot to escape something. The nonce is fresh per response and is never cached: only pages
// sent with no-store get one. A page that still uses inline event handlers (onclick="...") cannot have the policy yet,
// because a nonce policy blocks those; tests/csp-nonce.mjs lists those pages, and the list may only shrink.
export const INLINE_HANDLER = /\son[a-z]+\s*=\s*\\?["']/i;
export function hasInlineHandlers(html: string) { return INLINE_HANDLER.test(html) || /\bhref\s*=\s*["']\s*javascript:/i.test(html); }
export function newNonce() { return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); }
// Every <script> in the page, inline or external, carries the nonce: 'strict-dynamic' trusts only scripts those load.
export function applyScriptNonce(html: string, nonce: string) { return html.replace(/<script\b(?![^>]*\bnonce=)/gi, `<script nonce="${nonce}"`); }
export function scriptPolicy(csp: string, nonce: string) { return `${csp}; script-src 'nonce-${nonce}' 'strict-dynamic' 'self'`; }
export function nonceApplies(headers: Headers, html: string) {
  const csp = headers.get('Content-Security-Policy') ?? '';
  return !!csp && !/script-src/.test(csp) && /no-store/.test(headers.get('Cache-Control') ?? '') && !hasInlineHandlers(html);
}

// An address the site doesn't have (issue #353). The framework answers with a bare black-and-white "404" that has no
// way on; a person who mistyped a link or kept an old bookmark gets this page instead, in the academy's look, with the
// top bar and two ways on. Nothing about the address typed is echoed back.
const NOT_FOUND = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">'
  + '<title>Page not found | Savage Wrestling Academy</title><style>body{margin:0}main{max-width:560px;margin:auto;padding:48px 16px 64px}.ways{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}.ways a{display:inline-flex;align-items:center;justify-content:center;padding:0 20px;text-decoration:none}</style></head>'
  + '<body><main><h1>Page not found</h1><p>This page doesn’t exist, or it has moved.</p>'
  + '<p class="ways"><a class="button primary" href="/">Go to the home page</a><a class="button" href="/calendar">See the practice calendar</a></p></main></body></html>';
export function notFoundPage() { return decoratePage(NOT_FOUND, '/not-found'); }
// Only a page someone opened: a GET that came back as an HTML 404. Answers under /api/ and files stay as they are.
const missingPage = (request: Request, url: URL, response: Response) =>
  request.method === 'GET' && response.status === 404 && !url.pathname.startsWith('/api/') && !!response.headers.get('Content-Type')?.startsWith('text/html');

export async function decorateResponse(request: Request, response: Response) {
  const url = new URL(request.url);
  if (missingPage(request, url, response)) {
    const headers = new Headers(response.headers);
    headers.delete('Content-Length'); headers.delete(OWNER_SHELL_HEADER);
    headers.set('Content-Type', 'text/html; charset=utf-8'); headers.set('Cache-Control', 'no-store');
    return new Response(notFoundPage(), {status: 404, statusText: 'Not Found', headers});
  }
  // A route marks an owner page only after its own owner check (lib/owner-shell.ts). The mark never leaves the Worker.
  const ownerShell = response.headers.has(OWNER_SHELL_HEADER);
  // The page that says the sign-in service can't be reached (503) and the page that says a page is for another kind of
  // account (403), both in lib/protected-page.ts, get the top bar and styles too.
  const decorated = response.status === 200 || response.status === 503 || response.status === 403;
  if (request.method !== 'GET' || !decorated || !shouldDecorate(url, response.headers.get('Content-Type'), ownerShell)) {
    if (!ownerShell) return response;
    const headers = new Headers(response.headers);
    headers.delete(OWNER_SHELL_HEADER);
    return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
  }
  const headers = new Headers(response.headers);
  headers.delete('Content-Length');
  headers.delete(OWNER_SHELL_HEADER);
  // The 403 page is not the page asked for, so it takes the plain top bar and no page title row of that page.
  let html = decoratePage(await response.text(), response.status === 403 ? '/no-access' : url.pathname, ownerShell);
  if (nonceApplies(headers, html)) {
    const nonce = newNonce();
    html = applyScriptNonce(html, nonce);
    headers.set('Content-Security-Policy', scriptPolicy(headers.get('Content-Security-Policy')!, nonce));
  }
  return new Response(html, {status: response.status, statusText: response.statusText, headers});
}
