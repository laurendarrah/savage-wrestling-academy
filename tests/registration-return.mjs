// Issue #534: a program, plan or event picked on the welcome page survives sign-in and sign-up. The browser keeps it for
// 14 days across tabs (public/registration-return.js), the server saves it with a new account and uses it once at the
// first sign-in (app/api/auth/route.ts), and only family pages on this site can be the destination.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = f => readFileSync(f, 'utf8');
function store() { const m = new Map(); return {getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m}; }
function browser(search = '', path = '/login', {local = store(), session = store(), now = Date.now()} = {}) {
  const ctx = {URL, URLSearchParams, JSON, location: {search, origin: 'https://academy.test', pathname: path}, localStorage: local, sessionStorage: session, Date: {now: () => now}};
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(read('public/registration-return.js'), ctx);
  return {R: ctx.SavageReturn, local, session, ctx};
}

// Remembered from ?next= on the sign-in page, in localStorage, so a new tab (the confirmation email's) still has it.
const local = store();
let b = browser('?next=' + encodeURIComponent('/register?program=Intermediate&plan=monthly'), '/login', {local});
assert.equal(b.R.peek(), '/register?program=Intermediate&plan=monthly');
assert.equal(browser('', '/family', {local}).R.peek(), '/register?program=Intermediate&plan=monthly', 'another tab in the same browser has it');
// Only /register, /booking and /lesson on this site.
for (const bad of ['https://evil.test/register', '//evil.test/register', '/family', '/register\\x', '/login?next=/register', '/' + 'a'.repeat(1600)])
  assert.equal(browser('?next=' + encodeURIComponent(bad)).R.peek(), '', bad);
assert.equal(browser('?next=' + encodeURIComponent('/booking?type=event&id=winter-camp')).R.peek(), '/booking?type=event&id=winter-camp');
// Forgotten after 14 days.
assert.equal(browser('', '/family', {local, now: Date.now() + 15 * 864e5}).R.peek(), '', 'older than 14 days is forgotten');
// Arriving on the remembered page clears it; arriving anywhere else does not.
b = browser('?program=Intermediate', '/register', {local}); b.R.arrived(); assert.equal(b.R.peek(), '/register?program=Intermediate&plan=monthly', 'a different selection keeps it');
b = browser('?program=Intermediate&plan=monthly', '/register', {local}); b.R.arrived(); assert.equal(b.R.peek(), '', 'the remembered page clears it');
// keep() is how the sign-in page stores the server's saved destination; it refuses anything else.
b = browser(); assert.equal(b.R.keep('/lesson?type=one-on-one'), '/lesson?type=one-on-one'); assert.equal(b.R.keep('https://evil.test/lesson'), ''); assert.equal(b.R.peek(), '/lesson?type=one-on-one');
// Without localStorage (a private window that blocks it), the tab's sessionStorage still works.
{
  const blocked = {getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); }};
  const c = browser('?next=%2Fregister%3Fplan%3Dwalkin', '/login', {local: blocked}); assert.equal(c.R.peek(), '/register?plan=walkin');
}

// The server: the same rule for what may be saved with a new account.
const auth = read('app/api/auth/route.ts');
const fn = auth.match(/export function registrationPath\(v:unknown\)\{[^\n]*\}/)[0].replace('export function', 'function').replace('(v:unknown)', '(v)');
const registrationPath = vm.runInNewContext(fn + ';registrationPath', {URL});
assert.equal(registrationPath('/register?program=Advanced'), '/register?program=Advanced');
for (const bad of ['//x.test/register', 'https://x.test/register', '/family', '/register\n', 42, null, '/' + 'r'.repeat(1600)]) assert.equal(registrationPath(bad), '', String(bad));
// Saved at sign-up as the account's registration_next, used once at the first sign-in for a family, then cleared.
assert.match(auth, /const next=registrationPath\(input\.next\);\n const \{error\}=await auth\.client\.auth\.signUp\(\{email,password:input\.password,options:\{emailRedirectTo:appOrigin\(\)\+'\/auth\/confirm',\.\.\.\(next\?\{data:\{registration_next:next\}\}:\{\}\)\}\}\);/);
assert.match(auth, /const next=role==='family'\?registrationPath\(data\.user\.user_metadata\?\.registration_next\):'';\n if\(next\)\{try\{await auth\.client\.auth\.updateUser\(\{data:\{registration_next:null\}\}\)\}catch\{\}return reply\(\{redirect:next,registration:true\}\)\}/);
// The sign-in page sends it with a new account.
assert.match(read('app/login/screen.html'), /\.\.\.\(mode==='signup'&&globalThis\.SavageReturn\?\.peek\(\)\?\{next:globalThis\.SavageReturn\.peek\(\)\}:\{\}\)/);
// Setup leads back to it: the progress bar's Choose training and the family page's set-up card.
assert.match(read('public/setup-progress.js'), /return href === '\/register' && saved\.startsWith\('\/register'\) \? saved : href;/);
assert.match(read('app/family/screen.html'), /button:'<a class="button" href="'\+esc\(savedRegistration\(\)\|\|'\/register'\)\+'">'\+\(savedRegistration\(\)\?'Continue your registration':'Choose training'\)\+'<\/a>'/);
for (const page of ['family', 'register', 'waiver', 'booking', 'lesson']) assert.match(read(`app/${page}/screen.html`), /<script src="\/registration-return\.js"><\/script>/, page);

console.log('Passed: a welcome-page selection survives sign-in and sign-up (14 days across tabs, saved with a new account and used once), only to /register, /booking or /lesson, and setup leads back to it.');
