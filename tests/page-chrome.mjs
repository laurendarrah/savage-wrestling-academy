// Issue #129: every page gets the shared stylesheet, icons and the same top bar; some pages are deliberately left alone.
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// lib/page-chrome.ts and the owner shell it loads (lib/owner-shell.ts, lib/owner-nav.ts), transpiled as the build does.
const loaded = new Map();
function load(file) {
  if (loaded.has(file)) return loaded.get(file);
  const module = {exports: {}}; loaded.set(file, module.exports);
  vm.runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText,
    {module, exports: module.exports, URL, Headers, Response, Request, crypto, Uint8Array, Array, require: name => load('lib/' + name.replace('./', '') + '.ts')});
  return module.exports;
}
const module = {exports: load('lib/page-chrome.ts')};
const {decoratePage, decorateResponse, shouldDecorate, topBar} = module.exports;
const page = '<!doctype html><html><head><title>X</title></head><body class="a"><main>Hi</main></body></html>';

const out = decoratePage(page, '/register');
assert.match(out, /<link rel="stylesheet" href="\/savage.css"><\/head>/, 'stylesheet is the last thing in head, so it wins');
assert.match(out, /<body data-swa-page="\/register" class="a"><header class="swa-bar swa-bar--family">/, 'top bar comes first in the body, and the body names the page');
// Family pages (#282): the bar carries the family's links, and the phone tab bar closes the body; other pages keep the two links.
assert.match(out, /<nav class="swa-bar__links" aria-label="Site"><a href="\/">Home<\/a><a href="\/family\/calendar">Calendar<\/a><a href="\/inbox">Messages<span class="swa-bar__badge" data-inbox-badge hidden><\/span><\/a><\/nav>/);
// The unread badge on Messages, filled on every family page by public/inbox-badge.js (issue #440).
assert.match(out, /<script src="\/inbox-badge\.js" defer><\/script><\/body>/);
assert.match(out, /<nav class="swa-tabs" aria-label="Family"><a href="\/">[\s\S]*Home<\/a><a href="\/family\/calendar">[\s\S]*Calendar<\/a><a href="\/inbox" id="inboxLink">[\s\S]*Messages<span class="swa-tabs__badge" id="inboxBadge" data-inbox-badge hidden><\/span><\/a><a href="\/family#account">[\s\S]*Account<\/a><\/nav><script src="\/inbox-badge\.js" defer><\/script><\/body>/);
assert.match(decoratePage(page, '/family'), /<nav class="swa-tabs" aria-label="Family"><a href="\/" aria-current="page">/, 'Home is current on the family home');
assert.match(decoratePage(page, '/inbox'), /<a href="\/inbox" aria-current="page" id="inboxLink">/);
const coachOut = decoratePage(page, '/coach');
assert.match(coachOut, /<header class="swa-bar"><div class="swa-bar__inner">[\s\S]*<nav class="swa-bar__links" aria-label="Site"><a href="\/calendar">Calendar<\/a><a href="\/" aria-current="page">Home<\/a><\/nav>/);
assert.doesNotMatch(coachOut, /swa-tabs/, 'no family tab bar off the family pages');
assert.match(out, /href="\/brand\/favicon-32.png"/);
assert.equal(decoratePage(out, '/register'), out, 'decorating twice changes nothing');
assert.match(topBar('/calendar'), /href="\/calendar" aria-current="page">Calendar/);
// The calendar inside the family account (issue #497): the family's bar and tabs stay, with Calendar current; the public
// calendar keeps the public bar and no tabs.
const famCal = decoratePage(page, '/family/calendar');
assert.match(famCal, /<a href="\/family\/calendar" aria-current="page">Calendar<\/a><a href="\/inbox">Messages/);
// QR entry passes are off for now (issue #517): no Pass in the family bar or tabs.
assert.doesNotMatch(decoratePage(page, '/family'), /href="\/pass"|>Pass</);
assert.equal(module.exports.ENTRY_PASSES, false);
assert.match(famCal, /<nav class="swa-tabs" aria-label="Family">[\s\S]*<a href="\/family\/calendar" aria-current="page">/);
assert.doesNotMatch(decoratePage(page, '/calendar'), /swa-tabs|href="\/pass"/, 'the public calendar has no family tabs');
assert.match(topBar('/family'), /href="\/" aria-current="page">Home/, 'a home page marks Home as current');
assert.doesNotMatch(topBar('/register'), /aria-current/);
// The welcome page's bar (issue #534): its sections, Calendar, Sign in and a red Create account; the logo goes to /welcome.
assert.match(topBar('/welcome'), /<header class="swa-bar swa-bar--welcome"><div class="swa-bar__inner"><a class="swa-bar__home" href="\/welcome"[\s\S]*<a class="swa-bar__jump" href="#programs">Programs<\/a><a class="swa-bar__jump" href="#memberships">Memberships<\/a><a class="swa-bar__jump" href="#events">Events<\/a><a class="swa-bar__jump" href="\/calendar">Calendar<\/a><a href="\/login" data-portal-guest>Sign in<\/a><a class="swa-bar__cta" href="\/login\?mode=signup" data-portal-guest>Create account<\/a>/);
// The other public pages keep the same bar (issue #545): sections go back to the welcome page, the current page is marked,
// Sign in and Create account carry data-portal-guest (swapped for My account when signed in, public/portal-bar.js).
for (const path of ['/calendar', '/login', '/help', '/membership-terms']) {
  const bar = topBar(path);
  assert.match(bar, /<header class="swa-bar swa-bar--welcome"><div class="swa-bar__inner"><a class="swa-bar__home" href="\/welcome"/, path);
  assert.match(bar, /href="\/welcome#programs">Programs<\/a><a class="swa-bar__jump" href="\/welcome#memberships">Memberships<\/a><a class="swa-bar__jump" href="\/welcome#events">Events<\/a>/, path);
  assert.match(bar, /<a href="\/login" data-portal-guest[^>]*>Sign in<\/a><a class="swa-bar__cta" href="\/login\?mode=signup" data-portal-guest>Create account<\/a>/, path);
}
assert.match(topBar('/login'), /<a href="\/login" data-portal-guest aria-current="page">Sign in<\/a>/);
assert.match(decoratePage(page, '/calendar'), /<script src="\/portal-bar\.js" defer><\/script><\/body>/, 'public pages swap in My account when signed in');
assert.doesNotMatch(decoratePage(page, '/register'), /portal-bar\.js/);
assert.match(topBar('/coach'), /<a class="swa-bar__home" href="\/"/, 'signed-in pages keep the logo going home');
assert.doesNotMatch(topBar('/coach'), /Create account/);


const u = p => new URL('https://x.test' + p);
assert.equal(shouldDecorate(u('/family'), 'text/html; charset=utf-8'), true);
for (const p of ['/', '/waiver-copy', '/scholarship-agreement', '/api/family', '/calendar?embed=1']) assert.equal(shouldDecorate(u(p), 'text/html'), false, p);
assert.equal(shouldDecorate(u('/family'), 'application/json'), false);

const res = await decorateResponse(new Request('https://x.test/inbox'), new Response(page, {headers: {'Content-Type': 'text/html', 'Content-Length': '99', 'Cache-Control': 'private, no-store'}}));
const text = await res.text();
assert.match(text, /swa-bar/); assert.equal(res.headers.get('Content-Length'), null, 'stale length dropped'); assert.equal(res.headers.get('Cache-Control'), 'private, no-store', 'other headers kept');
const redirect = new Response(null, {status: 303, headers: {Location: '/login', 'Content-Type': 'text/html'}});
assert.equal(await decorateResponse(new Request('https://x.test/family'), redirect), redirect, 'redirects pass through untouched');

// An address the site doesn't have (issue #353): the framework's bare 404 becomes a page in the academy's look.
{
  const bare = () => new Response('<!DOCTYPE html><html><head><title>Savage | Owner Workspace</title><title>404: This page could not be found.</title></head><body><h1>404</h1><script>x</script></body></html>', {status: 404, headers: {'Content-Type': 'text/html; charset=utf-8', 'Content-Length': '120', 'X-Frame-Options': 'DENY'}});
  const missing = await decorateResponse(new Request('https://x.test/famly?x=<script>'), bare()), body = await missing.text();
  assert.equal(missing.status, 404, 'still a 404'); assert.equal(missing.headers.get('X-Frame-Options'), 'DENY', 'the response keeps its other headers');
  assert.equal(missing.headers.get('Content-Length'), null); assert.equal(missing.headers.get('Cache-Control'), 'no-store');
  assert.match(body, /<title>Page not found \| Savage Wrestling Academy<\/title>/); assert.match(body, /<h1>Page not found<\/h1>/);
  assert.match(body, /class="swa-bar/, 'with the top bar'); assert.match(body, /href="\/savage\.css"/, 'and the shared styles');
  assert.match(body, /<a class="button primary" href="\/">Go to the home page<\/a><a class="button" href="\/calendar">See the practice calendar<\/a>/);
  assert.doesNotMatch(body, /Owner Workspace|could not be found|famly|<script>x/, 'nothing of the bare page or of the address typed');
  assert.equal(body.match(/<h1\b/g).length, 1); assert.equal(module.exports.notFoundPage(), body);
  // Not for the API, a file, a form post or a route's own plain-text 404.
  const same = async (req, res) => assert.equal(await decorateResponse(req, res), res);
  await same(new Request('https://x.test/api/nothing'), bare());
  await same(new Request('https://x.test/nothing', {method: 'POST'}), bare());
  await same(new Request('https://x.test/waiver-copy?id=x'), new Response('Waiver not found.', {status: 404}));
  await same(new Request('https://x.test/missing.png'), new Response('', {status: 404, headers: {'Content-Type': 'image/png'}}));
  // The sign-in-unavailable page (503) is dressed like any other page; other errors pass through.
  const down = await decorateResponse(new Request('https://x.test/family'), new Response('<!doctype html><html lang="en"><head><title>Sign-in unavailable | Savage Wrestling Academy</title></head><body><main><h1>Sign-in is temporarily unavailable</h1><p>Try again in a few minutes.</p></main></body></html>', {status: 503, statusText: 'Sign-in unavailable', headers: {'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '120'}}));
  assert.equal(down.status, 503); assert.equal(down.headers.get('Retry-After'), '120'); assert.match(await down.text(), /class="swa-bar[\s\S]*Sign-in is temporarily unavailable/);
  // So is the page that says a page is for another kind of account (403, issue #373): the plain top bar, never the
  // bar or title row of the page that was asked for. A 403 that is not a page passes through.
  const refused = await decorateResponse(new Request('https://x.test/coach-time'), new Response('<!doctype html><html lang="en"><head><title>Not your page | Savage Wrestling Academy</title></head><body><main><h1>This page is for coaches</h1></main></body></html>', {status: 403, statusText: 'Forbidden', headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store'}}));
  const refusedHtml = await refused.text();
  assert.equal(refused.status, 403); assert.match(refusedHtml, /<body data-swa-page="\/no-access">[\s\S]*class="swa-bar[\s\S]*<h1>This page is for coaches<\/h1>/); assert.doesNotMatch(refusedHtml, /Your hours/);
  await same(new Request('https://x.test/coach-time'), new Response('Not allowed.', {status: 403}));
  await same(new Request('https://x.test/api/coach-time'), new Response('{"error":"x"}', {status: 403, headers: {'Content-Type': 'application/json'}}));
  await same(new Request('https://x.test/family'), new Response('<html><body><h1>Error</h1></body></html>', {status: 500, headers: {'Content-Type': 'text/html'}}));
}

// The files the bar and stylesheet point at exist, and the font license ships with the fonts.
for (const f of ['public/savage.css', 'public/brand/savage-logo-128.png', 'public/brand/favicon-32.png', 'public/brand/favicon-64.png', 'public/brand/apple-touch-icon.png', 'public/fonts/OFL-LICENSE.txt']) assert.ok(existsSync(f), f);
for (const m of readFileSync('public/savage.css', 'utf8').matchAll(/url\(\/(fonts\/[^)]+)\)/g)) assert.ok(existsSync('public/' + m[1]), m[1]);
console.log('Page chrome: stylesheet, icons and top bar on every page; skipped pages, redirects and headers handled');

// Issue #146: on a public page, the opening back link, heading and intro move into the black header band.
{
  const {pageHead} = module.exports;
  const wrap = h => pageHead(`<html><body><main>${h}</main></body></html>`, '/help');
  assert.equal(wrap('<a href="/">← Back</a><h1>Roster</h1><p class="muted">Who paid.</p><section>x</section>'),
    '<html><body><main><div class="swa-head"><a href="/">← Back</a><h1>Roster</h1><p class="muted">Who paid.</p></div><section>x</section></main></body></html>');
  assert.equal(wrap('<h1>Site health</h1><p id="status" role="status">Loading…</p>'),
    '<html><body><main><div class="swa-head"><h1>Site health</h1></div><p id="status" role="status">Loading…</p></main></body></html>', 'status lines stay outside');
  assert.match(wrap('<h1>Terms</h1><p class="notice">Draft</p>'), /<div class="swa-head"><h1>Terms<\/h1><\/div><p class="notice">/, 'notices stay outside');
  assert.match(wrap('<h1>Pay <b>now</b></h1><p>Intro with <a href="/x">a link</a>.</p><p>Second</p>'), /<div class="swa-head"><h1>Pay <b>now<\/b><\/h1><p>Intro with <a href="\/x">a link<\/a>.<\/p><\/div><p>Second/);
  const own = '<html><body><div class="fam-hero"></div><main><h1>Hi</h1></main></body></html>';
  assert.equal(pageHead(own, '/welcome'), own, 'pages with their own header are left alone');
  const card = '<html><body><main><section class="card"><h1>Welcome back</h1></section></main></body></html>';
  assert.equal(pageHead(card, '/login'), card, 'a heading inside a card is not moved');
  assert.match(decoratePage('<html><head></head><body><main><h1>Help</h1><p>All of it.</p></main></body></html>', '/help/coach'), /<main><div class="swa-head"><h1>Help<\/h1><p>All of it.<\/p><\/div>/);
}
// Issue #157: an eyebrow line before the heading, the calendar header and a heading row, on public pages.
{
  const {pageHead} = module.exports;
  const wrap = h => pageHead(`<html><body><main>${h}</main></body></html>`, '/calendar');
  assert.match(wrap('<p class="eyebrow" id="kind">Camp</p><h1 id="heading">Winter camp</h1><p id="status" role="status">x</p>'), /<main><div class="swa-head"><p class="eyebrow" id="kind">Camp<\/p><h1 id="heading">Winter camp<\/h1><\/div><p id="status"/);
  assert.match(wrap('<header id="heading"><h1>Calendar</h1><p>Choose.</p></header><section>x</section>'), /<main><header id="heading" class="swa-head"><h1>Calendar<\/h1>/);
  assert.match(wrap('<div class="top"><h1>Messages</h1><button id="markAll" hidden>Mark all</button></div><p id="status">x</p>'), /<main><div class="top swa-head"><h1>Messages<\/h1>/);
  assert.equal(wrap('<div class="top"><span class="brand">X</span></div><h1 id="name">Sam</h1>').includes('swa-head'), false, 'a top row without a heading (the dark wrestler page) is left alone');
}
console.log('page head ok');

// Issue #280: the band stays on the public pages only. Every other page opens with a title row: the heading (and the
// back link or eyebrow before it) with the intro's first sentence, any buttons from the heading row as its actions,
// and the rest of a longer intro behind "How this works", word for word.
{
  const {pageHead, bandPage, titleRow, splitSentence} = module.exports;
  for (const p of ['/welcome', '/calendar', '/login', '/coach-join', '/help', '/help/coach', '/help/owner']) assert.equal(bandPage(p), true, p + ' keeps the band');
  for (const p of ['/family', '/register', '/roster', '/payments', '/coach', '/pass', '/wrestler', '/inbox', '/membership-terms', '/scholarship', '/helpers', '']) assert.equal(bandPage(p), false, p + ' gets the title row');
  const wrap = (h, path = '/roster') => pageHead(`<html><body><main>${h}</main></body></html>`, path);
  assert.equal(wrap('<a href="/">← Back</a><h1>Roster</h1><p class="muted">Who paid.</p><section>x</section>'),
    '<html><body><main><div class="swa-title"><div class="swa-title__text"><a href="/">← Back</a><h1>Roster</h1><p class="muted">Who paid.</p></div></div><section>x</section></main></body></html>', 'one sentence stays in the row');
  assert.equal(wrap('<h1>Payments</h1><p class="muted">Every payment, online and offline. A refund is taken off here; <a href="/financials">Income and expenses</a> books it later. Times are New York time.</p><p id="status" role="status">x</p>', '/payments'),
    '<html><body><main><div class="swa-title"><div class="swa-title__text"><h1>Payments</h1><p class="muted">Every payment, online and offline.</p></div></div>'
    + '<details class="how"><summary>How this works</summary><p>A refund is taken off here; <a href="/financials">Income and expenses</a> books it later. Times are New York time.</p></details><p id="status" role="status">x</p></main></body></html>', 'the rest of the intro folds away, unchanged');
  assert.equal(wrap('<h1>Site health</h1><p id="status" role="status">Loading…</p>', '/site-health'),
    '<html><body><main><div class="swa-title"><div class="swa-title__text"><h1>Site health</h1></div></div><p id="status" role="status">Loading…</p></main></body></html>', 'status lines stay outside');
  assert.match(wrap('<h1>Terms</h1><p class="notice">Draft</p>', '/membership-terms'), /<div class="swa-title"><div class="swa-title__text"><h1>Terms<\/h1><\/div><\/div><p class="notice">/, 'notices stay outside');
  assert.match(wrap('<div class="top"><h1>Messages</h1><button type="button" id="markAll" hidden>Mark all as read</button></div><p id="status">x</p>', '/inbox'),
    /<main><div class="swa-title"><div class="swa-title__text"><h1>Messages<\/h1><\/div><div class="swa-title__actions"><button type="button" id="markAll" hidden>Mark all as read<\/button><\/div><\/div><p id="status">x<\/p>/, 'a heading row\'s button becomes the action');
  assert.match(wrap('<p class="eyebrow" id="kind"></p><h1 id="heading">Book a session</h1><p id="status" role="status">x</p>', '/booking'), /<div class="swa-title__text"><p class="eyebrow" id="kind"><\/p><h1 id="heading">Book a session<\/h1><\/div>/, 'the eyebrow comes along');
  // An intro the page's script fills in (its id is used again in the page) is never split: the script replaces it.
  const dyn = pageHead('<html><body><main><h1>Coach home</h1><p id="intro" class="muted">One. Two. Three.</p></main><script>$(\'intro\').textContent=x</script></body></html>', '/coach');
  assert.match(dyn, /<p id="intro" class="muted">One\. Two\. Three\.<\/p><\/div><\/div><\/main><script>/); assert.doesNotMatch(dyn, /class="how"/);
  // A first sentence too long for a line or two (the roster's 44-word opener) goes behind the disclosure whole, so
  // the page opens with its controls; the row shows the heading alone.
  const {INTRO_MAX} = module.exports;
  const long = 'Wrestlers listed here have a paid membership, a paid walk-in or registration, or an active scholarship for the session, or booked a walk-in or extra practice to pay cash at the academy (shown with the amount due: tap Cash received when they pay).';
  assert.ok(long.length > INTRO_MAX && 'Every payment, online and offline.'.length < INTRO_MAX);
  const roster = wrap(`<a id="home" class="swa-back" href="/">← Back</a><h1>Roster &amp; check-in</h1><p class="muted">${long} A wrestler can be checked in only with a verified card. Times are New York time.</p><div class="toolbar">x</div>`);
  assert.match(roster, new RegExp(`<div class="swa-title"><div class="swa-title__text"><a id="home" class="swa-back" href="/">← Back</a><h1>Roster &amp; check-in</h1></div></div><details class="how"><summary>How this works</summary><p>${long.replace(/[()]/g, '\\$&')} A wrestler can be checked in only with a verified card\\. Times are New York time\\.</p></details><div class="toolbar">`), 'nothing of the long intro is shown, nothing of it is lost');
  // Paragraphs that hold only a link (Family accounts) are actions, and the paragraph after them is the intro.
  const accounts = wrap('<h1>Family accounts</h1><p><a href="/approvals">SWA Advanced approvals →</a></p><p><a href="/account-setup">Account setup &amp; email links</a></p><p>Every family that has created an account, newest changes first. Passwords are never shown.</p><form>x</form>', '/accounts');
  assert.match(accounts, /<div class="swa-title"><div class="swa-title__text"><h1>Family accounts<\/h1><p>Every family that has created an account, newest changes first\.<\/p><\/div><div class="swa-title__actions"><a href="\/approvals">SWA Advanced approvals →<\/a><a href="\/account-setup">Account setup &amp; email links<\/a><\/div><\/div><details class="how"><summary>How this works<\/summary><p>Passwords are never shown\.<\/p><\/details><form>/);
  // An empty paragraph a script fills later (coach home's #programs) stays in the row, so the script finds it.
  assert.match(pageHead('<html><body><main><h1 id="heading">Coach home</h1><p id="programs" class="muted"></p><nav>x</nav></main><script>$(\'programs\').textContent=y</script></body></html>', '/coach'),
    /<div class="swa-title__text"><h1 id="heading">Coach home<\/h1><p id="programs" class="muted"><\/p><\/div><\/div><nav>/);
  // A page that already folds its explanation (USA Wrestling cards' "How checking works") keeps its intro whole.
  const folded = pageHead('<html><body><main><h1>Cards</h1><p class="muted">One. Two.</p><details class="howto"><summary>How checking works</summary><p>x</p></details></main></body></html>', '/cards');
  assert.match(folded, /<p class="muted">One\. Two\.<\/p><\/div><\/div><details class="howto">/); assert.doesNotMatch(folded, /class="how"/);
  // Inside the owner shell no page carries the band, not even the owner guide under /help.
  assert.match(pageHead('<html><body><main><h1>Owner guide</h1><p>Read me.</p></main></body></html>', '/help/owner', {band: false}), /<div class="swa-title">/);
  // The family home's own band and the dark wrestler page's top row are left alone; a heading inside a card too.
  const own = '<html><body><main><div class="fam-hero"><h1>Hi</h1></div></main></body></html>';
  assert.equal(pageHead(own, '/family'), own);
  assert.equal(wrap('<div class="top"><span class="brand">X</span></div><h1 id="name">Sam</h1>', '/wrestler').includes('swa-title'), false);
  const card = '<html><body><main><section class="card"><h1>Welcome back</h1></section></main></body></html>';
  assert.equal(pageHead(card, '/security'), card);
  // A page that writes the band itself (Choose training) gets the title row from the same markup when it is signed in.
  const reg = pageHead('<html><body><main>\n<div class="swa-head"><p class="eyebrow">Savage Wrestling Academy</p><h1>Choose training</h1><p class="lede">One practice or a full year on the mat. Pick your wrestler, a program and how you want to train.</p></div>\n<p class="paynote">x</p></main></body></html>', '/register');
  assert.equal(reg, '<html><body><main>\n<div class="swa-title"><div class="swa-title__text"><p class="eyebrow">Savage Wrestling Academy</p><h1>Choose training</h1><p class="lede">One practice or a full year on the mat.</p></div></div><details class="how"><summary>How this works</summary><p>Pick your wrestler, a program and how you want to train.</p></details>\n<p class="paynote">x</p></main></body></html>');
  assert.doesNotMatch(reg, /swa-head/);
  // The split happens after the first sentence, outside tags, and never inside an abbreviation or a lower-case continuation.
  const split = (s, want) => assert.equal(JSON.stringify(splitSentence(s)), JSON.stringify(want), s);
  split('One thing. Two things.', ['One thing.', 'Two things.']);
  split('Ask <a href="/x">Justin.</a> He decides.', ['Ask <a href="/x">Justin.</a> He decides.', '']);
  split('See the price (it is $40.00). Then pay.', ['See the price (it is $40.00).', 'Then pay.']);
  split('Is it open? Yes, “always”. ok then', ['Is it open?', 'Yes, “always”. ok then']);
  split('Only one sentence here', ['Only one sentence here', '']);
  split('e.g. this, i.e. that. Then more.', ['e.g. this, i.e. that.', 'Then more.']);
  assert.equal(titleRow('<h1>X</h1>'), '<div class="swa-title"><div class="swa-title__text"><h1>X</h1></div></div>');
  // The Worker gives signed-in pages the title row, public ones the band, and both the toast helper (before the stylesheet, which stays last).
  const pay = decoratePage('<html><head></head><body><main><h1>Payments</h1><p>All of them. Every one.</p></main></body></html>', '/payments');
  assert.match(pay, /<main><div class="swa-title"><div class="swa-title__text"><h1>Payments<\/h1><p>All of them\.<\/p><\/div><\/div><details class="how"><summary>How this works<\/summary><p>Every one\.<\/p><\/details>/);
  assert.match(pay, /<script src="\/toast\.js" defer><\/script><link rel="stylesheet" href="\/savage\.css"><\/head>/);
  assert.match(decoratePage('<html><head></head><body><main><h1>Calendar</h1><p>All of them. Every one.</p></main></body></html>', '/calendar'), /<main><div class="swa-head"><h1>Calendar<\/h1><p>All of them\. Every one\.<\/p><\/div>/, 'public pages keep the whole intro in the band');
  assert.ok(existsSync('public/toast.js'));
}
console.log('title row ok');
