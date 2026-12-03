// Issue #471 (Justin, Dec 3: put coaches under Removed permanently back; asked how, he chose "Make them coaches
// again"): each Removed permanently card has Put back as a coach, which fills Invite a coach with their name and email and
// asks for their programs. Sending it is an ordinary invite, and a coach back on Coaches leaves the list and the daily
// retention job; their pay records and contract were never touched.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read = f => readFileSync(f, 'utf8');
const page = read('app/staff/screen.html');

// ---------- The button and where it is wired ----------
assert.match(page, /<div class="actions"><button type="button" data-putback>Put back as a coach<\/button><\/div><details class="change archive"><summary>Pay records and contract<\/summary>/);
assert.match(page, /card\.querySelector\('\[data-putback\]'\)\.onclick=\(\)=>putBack\(card\.dataset\.gone,card\.querySelector\('h3'\)\.textContent\)/);
assert.match(page, /<p id="putBackNote" role="status" aria-live="polite" hidden><strong><\/strong><\/p><form id="inviteForm">/);
assert.match(page, /\$\('inviteForm'\)\.onsubmit=async e=>\{e\.preventDefault\(\);\$\('putBackNote'\)\.hidden=true;/, 'the note goes once the invite is sent');

// ---------- What it does, run on a stand-in page ----------
const source = page.slice(page.indexOf('function putBack(email,name){'), page.indexOf('function goneCard(g){'));
function run(email, name) {
  const field = () => ({value: 'old'});
  const programs = {focused: false, focus() { this.focused = true; }};
  const form = {elements: {name: field(), email: field()}, reset() { this.elements.name.value = ''; this.elements.email.value = ''; }, querySelector: s => s === 'input[name="programs"]' ? programs : null};
  const note = {hidden: true, firstChild: {textContent: ''}};
  const title = {scrolled: false, scrollIntoView() { this.scrolled = true; }};
  const els = {inviteForm: form, putBackNote: note, inviteTitle: title};
  const ctx = vm.createContext({$: id => els[id]});
  vm.runInContext(source + '\nputBack(' + JSON.stringify(email) + ',' + JSON.stringify(name) + ')', ctx);
  return {name: form.elements.name.value, email: form.elements.email.value, note: note.hidden ? null : note.firstChild.textContent, scrolled: title.scrolled, focused: programs.focused};
}
assert.deepEqual(run('coach@example.test', 'Pat Example'), {name: 'Pat Example', email: 'coach@example.test',
  note: 'Putting Pat Example back: choose the programs they coach, then create the invite.', scrolled: true, focused: true});
// A coach removed before names were kept is listed by email: the name is left for the owner to type.
assert.deepEqual(run('old@example.test', 'old@example.test'), {name: '', email: 'old@example.test',
  note: 'Putting old@example.test back: choose the programs they coach, then create the invite.', scrolled: true, focused: true});

// ---------- The server already allows it ----------
// An invite is refused only for a coach who still has access; a coach removed permanently has no staff_access row.
assert.match(read('lib/coach-invites.ts'), /SELECT 1 FROM staff_access WHERE email=\? AND active=1'\)\.bind\(clean\.email\)\.first\(\);\n  if \(active\) return \{status: 409/);
const retention = read('lib/coach-retention.ts');
assert.match(retention, /WHERE email IS NOT NULL AND email NOT IN \(SELECT email FROM staff_access\) ORDER BY removed_on DESC,email/, 'back on Coaches: off the Removed permanently list');
assert.match(retention, /if \(staff\.has\(email\)\) continue; \/\/ back on Coaches: their records are current again/, 'and the retention job leaves them alone');

console.log('Passed: a coach removed permanently can be put back: the button fills Invite a coach with their name and email and asks for their programs.');
