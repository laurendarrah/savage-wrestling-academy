// Issue #144: Choose training has the Savage band (the shared .swa-head since #231), three numbered steps, and one red
// button while choosing.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html = readFileSync('app/register/screen.html', 'utf8'), body = html.slice(html.indexOf('<body>'), html.indexOf('<script'));
assert.match(body, /<div class="swa-head"><p class="eyebrow">Savage Wrestling Academy<\/p><h1>Choose training<\/h1>/);
assert.deepEqual([...body.matchAll(/<span class="num" aria-hidden="true">(\d)<\/span>/g)].map(m => m[1]), ['1', '2', '3'], 'three numbered steps');

// While choosing, the red buttons are Next and Review selection, one shown at a time (issue #532), beside the price.
// The approval request (never shown since #527) sits with the program in step 1.
const form = body.match(/<form id="selection" class="reg">[\s\S]*?<\/form>/)[0], gate = form.match(/<div id="approvalGate" hidden>[\s\S]*?<\/section><\/div>/)[0];
assert.deepEqual([...form.replace(gate, '').matchAll(/<button[^>]*class="primary"[^>]*id="(\w+)"/g)].map(m => m[1]), ['nextButton', 'reviewButton']);
assert.match(form, /<div class="reviewbar"><p id="price" class="price"><\/p><p id="stepCount" class="step-count"><\/p><button type="button" class="primary" id="nextButton" hidden>Next →<\/button><button class="primary" id="reviewButton">/, 'price, the step count, Next and Review selection sit together');
// One step at a time (issue #532): each step has a title that takes focus, a folded line with Change, and its body; the
// first two have a direction line, and the practice step's help line is its direction.
for (const n of ['1', '2', '3']) {
  assert.match(form, new RegExp(`<div class="step[^"]*" id="step${n}" data-step="${n}"><div class="step-head"><span class="num" aria-hidden="true">${n}<\\/span><h2 id="(stepTitle${n}|calendarHeading)" tabindex="-1">[^<]+<\\/h2><\\/div><p class="step-done" id="done${n}" hidden><span id="summary${n}"><\\/span><button type="button" class="link" data-goto="${n}">Change<\\/button><\\/p><div class="step-body" id="body${n}">`));
}
assert.match(form, /<p class="direction" id="direction1">Choose the wrestler you’re registering, then their program\. Programs match grades\.<\/p>/);
assert.match(form, /<p class="direction" id="direction2">Choose how your wrestler will train:/);
assert.match(form, /<p id="calendarHelp" class="calendar-help direction"><\/p>/);
assert.ok(form.indexOf('id="approvalGate"') < form.indexOf('id="step2"'), 'a program that doesn’t fit the grade is said in step 1');
// Phase 2 (#282): the wrestler is a chip row over a hidden value, the plan a two-way segmented control over a hidden
// value, and the summary sits in its own column on a desk (sticky) while staying the thumb bar on a phone.
assert.match(form, /<div class="swa-chips" id="wrestlerChips"><\/div><input type="hidden" id="wrestler" required>/);
assert.match(form, /<input type="hidden" id="plan" value="monthly"><div class="swa-seg" id="planSeg" role="group" aria-label="Plan"><button type="button" id="plan-annual" aria-pressed="false" disabled aria-describedby="annualSoon">Savage Annual Membership<small><span id="planPrice-annual">12 months, billed monthly<\/span>, with member perks · <span class="soon" id="annualSoon">Coming soon<\/span><\/small><\/button><button type="button" id="plan-monthly" data-plan="monthly" aria-pressed="true">Savage Flexible Training<small><span id="planPrice-monthly"><\/span> · <span id="planTerm-monthly">Month to month, cancel any time<\/span><\/small><\/button><button type="button" id="plan-walkin" data-plan="walkin" aria-pressed="false">Savage Drop-In Training/);
assert.match(form, /<aside class="reg-side" aria-label="Your selection">/);
assert.match(html, /@media \(min-width:900px\)\{\n \.reg\{grid-template-columns:minmax\(0,1fr\) 320px/); assert.match(html, /\.reg-side\{position:sticky;top:84px\}/);
assert.doesNotMatch(html, /practice-dot/, 'days with a practice are ink, not dotted red');
// The chosen day keeps its look and gets the green check (issue #596), as every choice in registration does.
assert.match(html, /html body \.calendar-day\[aria-pressed=true\]::before\{position:absolute;top:-6px;right:-6px/, 'the chosen day gets the green check');
assert.doesNotMatch(html, /\.calendar-day\[aria-pressed=true\]\{[^}]*background:var\(--swa-red\)/, 'no red fill on the chosen day');
assert.match(html, /html body \.calendar-day\[aria-current=date\]::after\{[^}]*background:var\(--swa-red\)/, 'a red dot for today');
// The review: the receipt then one Confirm, with the terms line beneath; no inline handlers (the page carries the nonce policy).
// The automatic-renewal terms sit right above the consent box, and both come before the pay button (issue #314, NY GBL §527-a).
assert.match(body, /<div id="payBox" class="confirm" hidden><div id="renewalTerms" class="swa-receipt__next renewal-terms" hidden><p><strong>Automatic monthly renewal<\/strong><\/p><p id="renewalText"><\/p><\/div><div id="annualBox"[\s\S]*?<input id="annualSigner"[^>]*><\/label><\/div><label class="swa-terms check"><input type="checkbox" id="acceptTerms">[\s\S]*?<\/label><button class="primary" id="payButton" disabled>Confirm and pay<\/button>/);
assert.match(body, /<div id="cashBox" class="confirm" hidden><button class="primary" id="cashButton" type="button">Confirm booking<\/button>/);
assert.doesNotMatch(body, /\son[a-z]+=/, 'no inline handlers');

// Headings carry no trailing period (issue #130).
for (const [, text] of body.matchAll(/<h[12][^>]*>([^<]+)<\/h[12]>/g)) assert.doesNotMatch(text, /\.$/, text);
assert.match(body, /<h2 id="reviewHeading">Review your selection<\/h2>/);

// Prices are never written into the page; they come from the server catalog and review.
assert.doesNotMatch(body, /\$\d/, 'no hard-coded prices');
// Before the academy publishes programs, one clear message replaces the empty form (issue #151).
assert.match(body, /<section id="notOpen" hidden[^>]*><h2 id="notOpenHeading">Training opens soon<\/h2>/);
const script = html.slice(html.indexOf('<script'));
assert.match(script, /if\(!catalog\.programs\.length\)\{\$\('notOpen'\)\.hidden=false;[^}]*return\}/, 'no programs: show the message and stop');
console.log('register-design ok');
