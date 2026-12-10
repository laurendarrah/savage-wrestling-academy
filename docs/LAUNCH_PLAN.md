# Launch plan: week of November 9, 2026

Prepared November 5, 2026. Goal: Savage Wrestling Academy runs registration, payment, and rosters on this platform before December practices begin on December 1.

The day-by-day sections are the plan as written on November 5, with dated updates. For who is doing what right now, see the [Launch board (#246)](https://github.com/laurendarrah/savage-wrestling-academy/issues/246); for what is built, see [FEATURE_STATUS](FEATURE_STATUS.md).

## The short version

Going live next week is realistic for a defined first release. Going live with everything the admin demo shows is not, and trying would put real families' payments at risk.

The demo shows rosters, QR check-in, waivers, messaging, waitlists, lesson booking and coach payouts. Most of that runs on sample data and has no backend yet. Payments do not exist at all. Building and safely testing all of it takes 6 to 10 weeks.

The recommendation is a three-part launch:

| Release | When | What families and staff get |
|---|---|---|
| Launch 1 | Week of Nov 9, soft launch Fri Nov 13 | Accounts, family profiles, calendar, approvals, scholarships, **online payment** for memberships, walk-ins, camps and Friday Night Live, and a real roster of who paid |
| Launch 2 | Weeks of Nov 16 to Nov 30 | Check-in and attendance at the door, waiver collection, email receipts and announcements, camp capacity limits |
| Launch 3 | December | QR passes, private lesson booking with coaches, program transfers, reporting (waitlists dropped, #210) |

Everything not in Launch 1 has a manual stand-in for a few weeks, listed at the end.

## Decisions needed by Friday, November 6

Nothing in Launch 1 can be finished without these. Each one blocks a specific day below.

| # | Decision | Who decides | Blocks |
|---|---|---|---|
| 1 | Approve the Launch 1 scope in this document | Owner | Everything |
| 2 | Membership terms: what happens after the 12th payment, early cancellation, missed payments, refunds | Owner, ideally with an attorney | **Decided Nov 13** (#2, with Lauren): **month to month, no contract**, at the program's monthly price until canceled; cancel any time online or by email, phone or in person, with access to the end of the paid month and no partial refund or exit fee; changing programs keeps the price; a failed payment gets a 7-day grace, then the membership **pauses** and restarts with no back pay. The attorney confirmed the Health Club Services Act doesn't apply, so no bond; New York's automatic-renewal law (GBL §527-a) applies. Built in #314; memberships open once `monthly` is added to `CHECKOUT_KINDS` |
| 3 | Refund policy for walk-ins, Friday Night Live, camps, clinics, events and lessons | Owner | **Decided Nov 13** (#3): on `/membership-terms#refunds`. Online payment can open for `walkin,live,event,lesson` |
| 4 | ~~Who owns the live Stripe account, and who can see payouts~~ **Decided:** Justin creates and owns the academy's Stripe account himself. The site has no account built in: the first test key Justin saves and confirms on `/payment-setup` connects his account (#255) | Owner | Going live (Thu) |
| 5 | Waiver approach for the first weeks: paper, or an external waiver service link | Owner | Soft launch (Fri) |
| 6 | Stay on the current web address, or move to a custom domain now | Owner | Thu |
| 7 | ~~Hosting stays on ChatGPT Sites for launch week~~ **Changed Nov 6:** the academy leaves ChatGPT Sites and ChatGPT; hosting moves to its own Cloudflare account before launch (#100, #119). Steps in [GO_LIVE](GO_LIVE.md) | Owner and Justin | Now |
| 8 | Freeze direct edits in ChatGPT Sites. From now on every change goes through GitHub | Justin | Everything |

Recommendation for 6 and 7: launch on the current address and current hosting. Changing domain or hosting during launch week adds risk and no customer value.

## Access needed by Friday, November 6

| Item | From | Why |
|---|---|---|
| A way to publish GitHub changes to the live Site | Justin | Fixes and new features only reach families once published |
| A separate development Supabase project | Justin or owner | Test sign-up and email links without touching real accounts |
| Supabase production project | Lauren (done) | The old project can't be reached, so a new academy-owned project replaces it; Justin is invited as Owner (#139) |
| ~~Stripe test-mode team access~~ Justin's own Stripe account, connected with a restricted test key on `/payment-setup` (#4, #255) | Justin | Build and test checkout |
| Read access to the live database, or an export | Justin | Know how many real families and scholarships exist before changing anything |
| The four files dropped from the Drive upload | Justin | `.gitignore`, `.npmrc`, `.openai/hosting.json`, `.env.example` |

## Status as of Thursday, November 5, evening

Most of next week's code is already built and waiting for review. Each item is on its own branch with tests. Merge in this order (also on issue #15):

| Order | Branch | What it does | Issue |
|---|---|---|---|
| 1 | `chore/patch-dependency-advisories` | Fixes all 8 production security advisories | SEC-01 |
| 2 | `chore/30-collaboration-setup` | Templates, automatic checks, README, contributing guide | #30 |
| 3 | `fix/sample-workspace-bugs` | Camp review crash, drop-in grade rules, Kindergarten | DEMO-01, DEMO-02 |
| 4 | `fix/auth-callback-origin` | Sign-up and reset emails link to the live site | AUTH-01 |
| 5 | `fix/complete-backup-coverage` | Backups include every business record | DATA-02 |
| 6 | `docs/launch-plan` | This plan | |
| 7 | `feat/18-stripe-checkout` | Online payment and the signed Stripe webhook, off until switched on | #18, #19 |
| 8 | `feat/21-family-purchases` | Real memberships and purchase history on the family page | #21 |
| 9 | `feat/22-real-roster` | Roster and check-in from paid orders | #22 |
| 10 | `fix/23-label-sample-screens` | Sample-data notices in the owner workspace | #23 |
| 11 | `feat/26-live-stripe-mode` | Live Stripe mode behind a deliberate switch | #26 |
| 12 | `feat/20-monthly-memberships` | 12-month memberships paid monthly, ending after the 12th payment. Off until terms are approved | #20 |
| 13 | `feat/36-event-capacity` | Camps and events cannot be oversold online | #36 |

All thirteen merge together with no conflicts. Branches 7 to 13 form one line, each built on the one before. On the combined code, all 29 test scripts, the typecheck and the build pass, and the production security audit is clean. The payment webhook was also run in the real Cloudflare runtime against signed, forged, replayed, late and refund events.

**What is left for Launch 1 is mostly not code:** the decisions (#1 to #8), access (#9 to #14), the test pass with Stripe test cards (#24), the restore drill (#25), and the live switch (#26). Monthly memberships are built and open once the terms are approved (#20).

## Day-by-day plan

### Friday, November 6: decide, unblock, merge

- Owner makes decisions 1 to 8.
- Justin grants the access above and stops editing in Sites.
- Review and merge the four branches above.
- Justin publishes the merged code to the live Site.
- In Supabase production: confirm the live address is in the allowed redirect list, and turn on leaked-password protection.
- Run a full backup export from the owner page and store the encrypted file somewhere outside the platform.
- Clean up live settings: remove the "Neutral Camp" test event, and confirm that November having no practices is intentional.

Done when: a test family can sign up, receive the confirmation email, click the link, and land on the live site.

### Monday, November 9: one-time payments in test mode (built, needs test-card pass)

- New tables: orders and payments, keyed to the real family account and wrestler.
- Stripe Checkout for one-time purchases: walk-in, camps, clinics, Friday Night Live. The upfront 12-month membership was removed (Justin's decision, #197 Q9, #210). Memberships were 12 monthly payments; since Nov 13 they are month to month (#2, #314).
- Prices are recalculated on the server from saved settings, including team codes, member pricing and scholarships. The browser never sets a price.
- Signed Stripe webhook handler that records payments idempotently, so a repeated or late event cannot double-charge or double-enroll.
- Paid access is granted only by the webhook, never by the browser's success page.

Done when: test-card purchases of every one-time type create exactly one order each, and a replayed webhook changes nothing.

### Tuesday, November 10: monthly memberships (built, off until terms are approved)

- 12-month membership paid monthly, ending automatically after the 12th payment, per decision 2.
- **Update Nov 14 (#314):** decision 2 changed this to month to month with no contract (Justin, Nov 13). A membership is a Stripe subscription at the program's monthly price that renews every month until canceled, with nothing set to end it. The family cancels from the membership on `/family` or `/register` (the owner can do it for them from Payments): Stripe stops at the end of the paid month, and the wrestler stays on the roster to the paid-through day. When Stripe gives up on a failing card the membership **pauses** (#313): off the roster, no more charges, family and owner told; **Restart membership** is a new monthly sign-up from that day with no back pay. Before payment, the renewal terms sit beside the consent box, and an acknowledgment email with the terms and how to cancel goes out once after sign-up (NY GBL §527-a). Still off until `monthly` is listed in `CHECKOUT_KINDS`.
- **Update Dec 9 (#488):** three ways to train from launch (Justin). **Annual membership**: 12 months billed monthly from a chosen start date, with a signed agreement, no automatic renewal, and the member perks (Friday Night Live free, 10% off camps and clinics, the sibling discount, members-only events). **Flexible training**: today's monthly membership, month to month, with **no perks** from day one. **Walk-in**: one practice, no perks. Annual sales stay off until the owner confirms the academy's New York attorney has approved the agreement and cancellation terms; if that isn't done by March 1, the site launches with flexible training and walk-ins and shows annual as "coming soon", so no perk is ever taken away. Phase 1 (before March 1): flexible training without perks (done), then the annual plan, agreement, signature and family-page numbers behind the checkout switch. Phase 2: renewal reminders, cancellation requests and early-termination review, reports and badges.
- **Update Dec 10 (#488):** the annual membership is built and can be tried in Stripe test mode only (Justin, Dec 10): Register shows **Annual membership (Test mode)** at the owner's annual price per month, with the draft agreement, a separate 12-month commitment box and a typed parent signature; the signed agreement is kept on the order and opens from the family page; Stripe is told to stop after the 12th payment; families can't cancel it online (the owner can). It starts on the day of the first payment for now; a chosen start date comes later. In live mode it stays "coming soon" until the owner confirms the attorney's approval and `ANNUAL_SALES=open` is set (a production setting, owner's approval), and monthly payment opens online in `CHECKOUT_KINDS`. The agreement text is the draft sent to the attorney.
- A memberships table becomes the single record of who is paid, through what date, for which program.
- The family page's "My memberships" and "Purchase history" show real records instead of examples.
- Failed payment, cancellation and refund events update the membership status.
- **Update Nov 24 (#413):** the owner has a **Memberships** page under Payments listing every running membership, with **Cancel membership** for a family. Justin decided there is no freeze.

Done when: Stripe test clocks show 12 charges then a stop, a failed card marks the membership past due, and a refund is reflected on the family page.

### Wednesday, November 11: the real roster (built)

- Owner roster page built from paid memberships and walk-ins for a given practice date. This replaces the sample roster for daily operations.
- Simple manual check-in on that roster, saved to a real attendance table.
- Sample-only pages in the owner workspace are labeled clearly, so staff do not rely on simulated data. Update, November 6 (#147): the sample screens, the family previews and `/admin-demo` are removed instead. Every workspace screen is real.
- Full test pass in a separate test environment: every purchase type, failures, cancellations, refunds, scholarship families, Advanced approvals, team codes.
  Update, November 7 (#24, #259): the checklist is `docs/LAUNCH_TEST_PASS.md`, run on the live site in Stripe test mode before families join. It ends by deleting the test family with **Delete this family account** on Family accounts (payments stay for the books as "Deleted family").

Done when: a test family's purchase appears on the correct practice roster and can be checked in.

### Thursday, November 12: switch to live

- Restore drill: restore yesterday's backup into the test environment and confirm every record comes back.
  Update, November 7 (#25): steps in `docs/RESTORE_DRILL.md`. `pnpm restore:drill` restores the file into a local copy on Lauren's computer, never production, and compares every table with the file.
- Owner adds live Stripe keys through the owner page and registers the live webhook.
- One real low-value purchase by staff, then refund it. Confirm the money and the refund appear in Stripe.
- Publish to the live Site.

Done when: the real purchase and refund appear correctly in Stripe, the database and the family page.

### Friday, November 13: soft launch

- Invite 5 to 10 known families to register and pay.
- Watch every payment in Stripe and every order in the owner roster that day.
- Fix anything found before the full announcement.

### Monday, November 16: full announcement

- Open registration to all families for December practices.

## Manual stand-ins until Launch 2 and 3

| Not live yet | Stand-in |
|---|---|
| QR check-in | **Built (#71).** Each wrestler has a QR pass at `/pass`; staff tap **Scan a pass** on `/roster`. Manual check-in still works. Since #210 (Justin's Q11) a wrestler whose USA Wrestling card is missing, expired, not valid or not yet verified can't be checked in, by hand or by pass; the roster shows staff why. The owner's card exception (#89) covers check-in on its dates. Since #402 (Justin's decision of Nov 9, confirmed Nov 23 on #246) a wrestler is also held at any practice, camp, clinic, Friday Night Live or event until a parent has signed every published family document (the waiver and the Parent Consent Form); no exception covers that at the door, though the waiver and consent exceptions still allow booking |
| Waivers | **Built (#69).** The owner publishes the approved waiver on `/waivers`; families sign per wrestler with a drawn signature on `/waiver`; unsigned wrestlers cannot book. Required only once a waiver is published. A parent or guardian signs, also for wrestlers 18 and older (#197, Q16). The owner can ask one family to sign again, with a reason the family sees; the earlier signature is kept, marked replaced, and the wrestler cannot book until a parent signs again (#239). The same works for the Parent Consent Form and, for one coach, the coach contract |
| Parent Consent Form | **Built, not published (#195).** Families sign two documents: the waiver and the Parent Consent Form (#197, Q15). It works exactly like the waiver: the owner publishes it on `/consent-forms`, a parent signs per wrestler on `/consent`, and unsigned wrestlers cannot book, with the same owner exceptions. Nothing changes for families until it is published. The wording waits for the attorney ([draft](policies/parent-consent-form-draft.md)); whether it can be required before that review is still open, so the launch checklist lists "Publish the Parent Consent Form (after attorney review)" |
| Coach contracts | **Built (#195).** The owner publishes the contract text on `/contracts` and sees who signed each version; each coach signs on `/contract` with a drawn signature and keeps the signed copy (#197, Q17). An unsigned contract shows a to-do on coach home and blocks nothing, because blocking coaching duties is not decided |
| USA Wrestling cards | **Built (#68).** Families enter the card number and choose its season, which expires August 31; a rare card with another date can still be entered (#131). A missing, expired or rejected card blocks every booking type, including offline payments. When a family adds or changes a card number, the site checks it on USA Wrestling's public verify page and verifies it automatically when the athlete membership is active and the name matches; no card photos (#192, #202). The owner verifies the rest on `/cards`, with "Check with USA Wrestling", a "Look up on USA Wrestling" button and an August count of cards not yet renewed (#131), and can allow a specific wrestler to book and be checked in anyway until a set date, with a reason (#89, #210). A card joins the renewal list (**Blocked or expiring soon**) and the family gets a reminder 30 days before it expires: `CARD_RENEWAL_DAYS` in `lib/usaw.ts` (Justin's Q13, #210). Rosters block check-in on card problems (#210) and on unsigned family documents (#402); the cards page counts only card problems |
| Announcements and messages | **Built (#72).** The owner sends announcements (all families, a program, an event) and private messages on `/messages`; families read and reply at `/inbox`. Email turns on when the provider and sending address are decided (#87); until then `/messages` and `/site-health` say so. Emails that didn't send are listed on `/messages` with the reason and can be sent again (#35). The announcement opt-out still waits on #87 |
| Branded emails | **Built (#320, the owner's request, Nov 14).** Every email the site sends (notices, announcements, message notices, coach invites, the owner's alerts and the test alert) goes out in one Savage layout: the black SAVAGE header with the logo, a red rule, a white card, one red button for the main link and the academy's address in the footer. The plain text is still sent beside it, unchanged. It is done in one place (`lib/email.ts` with `lib/email-brand.ts`), so a new email is branded without extra work. The sign-in emails Supabase sends (confirm sign up, reset password and four more) have the same layout in `docs/email-templates/`. **Still to do by hand:** Lauren pastes those six templates into Supabase (steps in that folder's README), because Supabase keeps them in its dashboard. Until then a sign-up email arrives as a bare heading and a link |
| Waitlists | **Removed (#210, Justin's Q10).** A full camp or event is simply full. The booking page, family account, owner dashboard and `/waitlists` no longer offer waitlists; rows already in `waitlist_entries` stay in the database, backups and family data downloads, and an old seat offer no longer holds a seat |
| Memberships paid upfront | **Removed (#210, Justin's Q9).** Families choose the monthly membership (month to month until canceled, #314) or a walk-in. Upfront orders made earlier stay valid and readable. The owner can no longer record a membership on `/payments`; recording monthly payments taken at the academy needs its own decision |
| Pay cash at the academy | **Built (#248, Lauren's decision Nov 7).** A family booking a walk-in, Friday Night Live or another extra practice chooses **Pay online** (only while that type is open in `CHECKOUT_KINDS`) or **Pay cash at the academy** (always offered). The usual booking checks and the price from `lib/quotes.ts` apply; the booking shows as "Pay at the academy: $40 due" on the family home and roster, and the family can cancel it until the session starts. Check-in is not blocked while it is unpaid. A coach (own programs' practices today, and since #250 any active coach for today's extra practices, which also appear on every coach's check-in list) or the owner taps **Cash received**, which records an offline cash payment on `/payments` with who collected it, so it counts in Payments, the spreadsheet and Income and expenses once; only the owner undoes a mistake, by voiding that payment. **Who collected it (#250, Lauren's decision Nov 7):** the roster says "Received by <coach> · <time>" (the coach's profile name, else their name on Coaches, never an email); `/payments` has a Collected by column, filter, per-person totals for the chosen day (**Today**) or range and a Collected by spreadsheet column, and its dates are New York days; Income and expenses and the owner's "Collected in the last 14 days" list name the collector; the family sees only "Paid in cash at the academy"; the 3-year coach cleanup shows "Former coach". `/payments` lists unpaid bookings to follow up, record or cancel (the family is told). Extra practices have no seat limit, so there is nothing to oversell. No no-show fees or blocking (not decided) |
| Private lessons | **Built (#70, #177).** One-on-one, partner (2) and small-group (3 to 6) lessons, priced per wrestler on `/lesson-settings`; every family books and pays for their own wrestler, with card and waiver checks for each. Coaches post open times or coach-hosted groups; a family can turn an open time into a private group and invite other families by link. Coach home shows each lesson's roster and spots left. The owner can add, change and remove any coach's openings from Coaches (**Lesson openings**, `/coach-openings`) with the same rules coaches have; the lessons and their pay stay with the coach, the coach gets an email and each change is in the security log. Families can see open times as a list or a month on `/lesson` (#239). Online payment opens after the refund policy (#80); until then the owner records lesson payments on `/payments`, choosing the group and wrestler |
| Program transfers | **Built (#74).** `/transfers` moves a paid membership to another program from a chosen date, with eligibility checks and history. No money moves: changing programs doesn't change the price (decided Nov 13, #2) |
| Coach payouts and accounting | **Coach pay report built (#75):** `/coach-pay` totals each coach's paid lessons for a period at the share set on `/lesson-settings`, with CSV export; the lesson share defaults to 65% (#197 Q2). **Coach hours and time off built (#193):** coaches clock in and out from coach home, fix their own hours and send each pay period on or after its last day (twice a month since Nov 23: the 1st–15th and the 16th to month end, Justin's decision on #369, #399); the owner reviews, corrects with a reason, removes a mistaken shift, approves each pay period and downloads its hours ($40 head, $30 assistant, scheduled practice time only) with lesson shares on `/timesheets`; approved time off tells same-program coaches and lists practices and lessons for cover. **Lesson calendar (#390, the owner's request of Nov 18):** `/lesson-calendar` shows every coach's lesson times by day; each time is Public (listed for families and, when open, on the public calendar) or Private (booked only by its link); the owner copies a link to send parents. **Payments to coaches are recorded (#370, Lauren's decision Nov 19):** the owner records each payment on `/coach-pay` (coach, day, amount, how, dates covered, note); each coach has a balance of approved practice pay plus lesson shares for lessons taught, less what was paid; the books read the payments as money out under Coach pay; the dashboard shows money in, money out and what is still owed. The site still does not send money to coaches. **A removed shift is deleted (#375, Lauren's decision Nov 19):** a coach removes their own shift until they send its pay period; when the owner removes one, the coach is emailed which shift and why; the security log keeps one line per removal. Coaches are independent contractors (decided Nov 14, #331), so the file shows hours and amounts owed, with no overtime or withholding. **Books built (#194, decided in #197 Q8):** `/financials` shows income and expenses by month and year, with charts and CSV export. Card payments, monthly installments, refunds and offline payments appear on their own from the payment records; the owner adds expenses and other income. **Fees and partial refunds (#42):** Stripe card fees are read from Stripe by the daily job (or **Get fees from Stripe now**) and appear as the expense "Card processing fees"; partial refunds are money out on the day they were made, and /payments shows refunded so far, fee and net. The restricted Stripe key needs Balance (read) for fees. Left on #42: a monthly report checked against Stripe's own totals with a real test-card run. Paying coaches stays outside the app, and the books are a simple record, not an accounting system |
| Coach onboarding and profiles | **Built (#190).** On Coaches (`/staff`) the owner invites a coach by name, email and programs and copies a single-use link (7 days; emailed too once email is on). The coach creates their account and lands on coach home (password only, #306). Coaches keep a profile (name, bio, specialties, phone) that families see beside lesson times, without the phone. The owner can add himself as a coach and use Coach view. Removing a coach keeps lessons, payments and pay history. A coach removed permanently has their records kept for 3 years, then the daily job deletes them, keeping what families and the books rely on as "Former coach"; Coaches shows "Records kept until" (#197 Q18, #212). Weekly repeating openings go up to 12 weeks until #197 (question 21) decides how far ahead. Photos follow in #192 |
| Coach month calendar | **Built (#191).** On `/practice-plans` a coach sees a month calendar of their programs' practices and every extra practice, camp, clinic and event, with holidays and today marked. A practice with a shared plan opens it. Only the owner writes and publishes plans: coaches do not draft them (#197, question 20) |
| Public marketing website | **Removed (#412; Justin's decision Nov 24, #197 Q22 changed).** The site does not host the marketing website: the team page and the **Public website** editor are gone. The welcome page keeps a short fixed welcome, the programs, the calendar, sign-up and the academy's address and email. Parents' permission for photos on Instagram and flyers is a paragraph of the Parent Consent Form for the attorney (#403) |

## Policies before launch

Drafts based on what the platform does are in [docs/policies](policies/README.md): privacy policy, refund policy for single purchases, data retention, a review checklist for the membership terms, and the Parent Consent Form (#195). Justin answers the marked decisions; the attorney reviews the wording. None is published until approved (#117).

## Risks to watch

- **Two copies of the code.** If anyone edits in ChatGPT Sites after GitHub becomes the source, changes get lost. Decision 8 prevents this.
- **Terms not final.** Resolved Nov 13 (#2): memberships are month to month, and the terms on `/membership-terms` are final (#314). Memberships open once `monthly` is added to `CHECKOUT_KINDS` after a Stripe test-card run. A future price increase for existing members needs written notice 5 to 30 days ahead and their consent or a chance to cancel (GBL §527-a); nothing for it is built.
- **No staging today.** The Wednesday test environment must exist before any live key is added.
- **One owner login, password only.** Only one email can manage the academy, and since Nov 13 it signs in with a password alone (#306). A strong, unique password in a password manager is the main protection for family and payment data. A lost password is reset by email. **Update Nov 14 (#347):** Lauren decided the site never asks for, offers or mentions an authenticator ("We never want to turn on the 2fa. At all."). The set-up page, the code step for accounts that had one and the `STAFF_MFA` setting are gone; `/security` shows who is signed in and Change password. Bringing one back takes a new decision from Lauren and Justin.
- **Sample data looks real.** Resolved November 6 (#147): the owner workspace has no sample screens left.
- **No programs on a new site.** Families see no programs until the owner chooses Publish the programs on the launch checklist. Check the practice days and times under Schedules before launch.
- **Cloudflare plan (added November 8, #274).** The free Workers plan's limit of about 50 database queries per run is reached by the morning reminders at about 650 families with email on and by the Backups page at about 700. The recommendation is now Workers Paid ($5/month) before launch rather than waiting for a warning sign; [GO_LIVE](GO_LIVE.md) step 1 says why.

## The handoff review's roadmap

The November 5 handoff package had its own roadmap and task list, written before this plan. They were merged here in #267 so there is one plan; the originals are in [the archive](archive/handoff-2026-11-05/docs/ROADMAP.md). Where each item stands on November 7:

| Roadmap item | Status |
|---|---|
| Dependency advisories | Done (#15, #48, [DEPENDENCY_ADVISORIES](DEPENDENCY_ADVISORIES.md)) |
| Email link origin and the sign-in lifecycle | Done in code (#119, #139). Supabase settings and a custom email sender: [GO_LIVE](GO_LIVE.md) §6 |
| Isolated staging and least-privilege access | Each person uses their own accounts (#9, #10, #12). No separate staging site: the walkthrough, payment rehearsal and restore drill use local copies |
| Complete backups and signature retention | Done (#78, #221). Restore drill open (#25) |
| One identity for athletes, families and memberships | Done: sample directory retired, rosters from paid orders (#22, #37, #147) |
| Final membership and scholarship agreements | Open (#2, #3, #44) |
| Test checkout and order records; signed webhook | Done (#18, #19) |
| 12-installment memberships | Built, closed until terms are approved (#20). The upfront year was dropped (#210) |
| Real family billing records | Done (#21) |
| Roster, waiver and card evidence, QR check-in | Done (#22, #68, #69, #71) |
| Added practices, camps and capacity | Done (#36). Waitlists dropped (#210) |
| Private lessons on real coach openings | Done (#70, #177, #239) |
| Scoped messaging and delivery | Done in-app (#72); email waits on Resend (#35) |
| Sample event error and grade drift | Gone with the sample screens (#147) |
| Typed rules instead of inline page logic; browser tests | Done for the owner workspace (#45); browser walkthrough in CI (#103, #220, #247) |
| Monitoring, audit coverage, pagination, CI | Done (#30, #46, #107); uptime monitor open (#47) |
| Financial reporting and coach settlement | Books and coach pay built (#75, #194); checking against Stripe after launch (#42) |
| Website and domain move, launch rehearsal | Public website removed (#412); test pass (#24); custom domain after launch (#43) |

## Who does what

| Person | Role this week |
|---|---|
| Owner | Decisions 1 to 6, Stripe ownership, terms, soft-launch families |
| Justin | Cloudflare account, domain, Supabase, his own Stripe and Resend accounts (Lauren helps only if asked), the live data export, decisions |
| Lauren | Coordination |
| Claude Code | Builds each day's work on a branch with tests, merged once the checks pass (no review step, #406) |
