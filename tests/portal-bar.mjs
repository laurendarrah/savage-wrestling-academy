// Issue #545: the public pages keep the welcome header. Someone already signed in sees My account (their own home)
// instead of Sign in and Create account; signed out, or if the check fails, the bar stays as it is.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const script = readFileSync('public/portal-bar.js', 'utf8');
async function run(answer) {
  const made = [];
  const link = name => ({name, removed: false, replacedBy: null, replaceWith(x) { this.replacedBy = x; }, remove() { this.removed = true; }});
  const guests = [link('Sign in'), link('Create account')];
  const document = {querySelectorAll: sel => (sel === '.swa-bar [data-portal-guest]' ? guests : []), createElement: tag => { const el = {tag}; made.push(el); return el; }};
  const calls = [];
  const fetch = async (url, opts) => { calls.push([url, opts]); if (answer instanceof Error) throw answer; return {ok: answer.ok !== false, json: async () => answer.body}; };
  vm.runInNewContext(script, {document, fetch});
  await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0));
  return {guests, made, calls};
}

let r = await run({body: {user: {email: 'pat@example.test', role: 'family'}}});
assert.equal(r.calls[0][0], '/api/auth'); assert.equal(r.calls[0][1].cache, 'no-store');
assert.equal(r.guests[0].replacedBy.textContent, 'My account'); assert.equal(r.guests[0].replacedBy.href, '/'); assert.equal(r.guests[0].replacedBy.className, 'swa-bar__cta');
assert.equal(r.guests[1].removed, true, 'Create account goes');
r = await run({body: {user: null}});
assert.equal(r.guests[0].replacedBy, null); assert.equal(r.guests[1].removed, false, 'signed out: unchanged');
r = await run(new Error('offline'));
assert.equal(r.guests[0].replacedBy, null, 'a failed check leaves the bar as it is');
r = await run({ok: false, body: {}});
assert.equal(r.guests[1].removed, false);

console.log('Passed: on public pages a signed-in visitor sees My account instead of Sign in and Create account; signed out or on a failed check the bar is unchanged.');
