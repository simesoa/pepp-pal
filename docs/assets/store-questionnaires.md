# Store Questionnaires – DRAFT answers (Apple + Google)

**Status: DRAFT for human + legal confirmation.** Every answer below is derived from what the code in this repo actually does (evidence given as file/line references). Nothing here has been submitted, and the author could not open App Store Connect or Play Console, so **form wording, option names and required categories must be checked against the live forms** (**verify current form**). Where the code and the published Privacy Policy disagree, that is flagged in §5; fix the policy (or the code) before submitting, because the store answers must match the policy.

Legend: ✅ code evidence · ⚠️ human/legal must confirm.

---

## 0. Data inventory (from the code)

What the app and backend actually collect. This is the single source for every questionnaire below.

| # | Data | Where it comes from / stored | Evidence | Purpose | Linked to user? | Shared with third party? |
|---|---|---|---|---|---|---|
| 1 | **Email address** (`.edu`) | Supabase Auth `auth.users`; copied to `public.users.email`; school domain derived into `users.school_domain` | `supabase/schema.sql` (`users.email`), `011_matching_edu.sql` | Account, auth, email confirmation/reset, matching eligibility, admin moderation (admin Users tab shows email) | Yes | Processor: Supabase (hosting), SMTP provider (sends the confirmation/reset emails) |
| 2 | **Password** | Supabase Auth (hashed by Supabase, never stored by us) | `lib/supabase.ts` | Auth | Yes | Supabase (processor) |
| 3 | **Graduation year** | `users.grad_year` | `schema.sql` | Matching | Yes (partner never sees it) | No |
| 4 | **Optional prompt** ("what are you going through?") | `users.prompt` free text | `schema.sql`, `app/(auth)/signup.tsx` | Starter context | Yes | No |
| 5 | **Chat messages** (content, timestamps, edit/delete state, client id) | `public.messages` | `schema.sql`, `009_chat.sql` | Core function; moderation on report | Yes | Realtime via Supabase |
| 6 | **Reports** (free-text reason ≤ 500 chars) + **evidence snapshot** of last ≤ 50 messages | `reports`, `report_evidence` | `010_moderation.sql:55,293-350` | Safety/moderation | Linked to reporter/reported until account deletion, then ids nulled | No |
| 7 | **Crisis-phrase flags** (≤ 300-char message excerpt) | `safety_flags` | `010_moderation.sql:253,236-250` | Safety review by admins | Linked until user deletion | No |
| 8 | **Blocks**, **pairs** (who is matched with whom), **rate-limit events**, **moderation state** (`is_banned`, `muted_until`, `user_warnings`, `admin_actions`) | Postgres | `001_beta.sql`, `010_moderation.sql` | Safety, abuse prevention | Yes | No |
| 9 | **Match preferences** (`match_prefs.same_school_only`), read-receipts opt-in, onboarding flag | `users` | `011_matching_edu.sql`, `009_chat.sql`, `012_account.sql` | App function | Yes | No |
| 10 | **Reveal info** (first name + optional contact the user chooses to share at graduation, only released after both opt in) | `pair_reveals` | `008_reveal.sql` | Optional feature | Yes | Only to the partner who also opted in |
| 11 | **Push token** (Expo push token) + platform + push prefs (enabled, quiet hours, timezone offset) + `last_seen_at` presence timestamp | `push_tokens`, `push_prefs` | `007_push_notifications.sql`, `lib/notifications.ts` | Notifications | Yes | **Expo push service** (`exp.host`) and then **Apple APNs / Google FCM** receive the token + generic text (no message text, no identity) |
| 12 | **Analytics events** (13 event names such as `signup_completed`, `report_submitted`; optional properties e.g. `grad_year`, reveal `action`) with `user_id` and timestamp | `analytics_events` via `log_event()` RPC; first-party only | `lib/analytics.ts`, `003_analytics.sql` | App improvement, pilot stats | **Yes** (rows carry `user_id` while the account exists; set null on deletion) | No third-party SDK |
| 13 | **Crash/diagnostic data** via Sentry (stack trace, device model/OS, app version, breadcrumbs scrubbed, anonymous Supabase user id) – **only if `EXPO_PUBLIC_SENTRY_DSN` is set**; disabled in `__DEV__` | Sentry (third party) | `lib/monitoring.ts` | Crash reporting | **Yes** (anonymous account id is attached; scrubbed of email/messages) | **Yes – Sentry** (processor) |
| 14 | **Local-only**: auth session (AsyncStorage; `expo-secure-store` is a dependency but is not used by `lib/`), offline outbox of unsent messages, theme preference, onboarding flag | Device storage | `lib/supabase.ts`, `lib/chatOutbox.ts`, `lib/theme/` | App function | On device only | No |
| 15 | **Account export** (user-initiated JSON of their own data: profile, own messages, own reports, blocks, own analytics events) | `export_my_data()` RPC | `012_account.sql` | GDPR/CCPA access | n/a | Shared by the user via OS share sheet, at their choice |

**What the app does NOT collect (✅ verified):** name (except the voluntary first name in the graduation reveal), phone number, location (no location APIs or permissions), contacts, photos/files/camera/mic (none requested; `app.json` has no usage strings), advertising ID/IDFA, device identifiers for tracking, health/fitness data (but see ⚠️ below), financial info, browsing history, no ads, no ad/attribution SDKs, no payments or IAP, no third-party analytics SDK. IP addresses are not stored by the app, but Supabase, Vercel, Sentry, the SMTP provider and Expo necessarily see IPs in their own infrastructure logs.

**Sensitive-data caveat ⚠️:** the free-text prompt and chat messages are open text; students will disclose mental-health information. The app does not ask structured health questions, but the content can include health data and the app is marketed as supporting students. Counsel must decide whether to disclose "Health & Fitness / Sensitive info" conservatively (recommended: yes, as user content, see §1 and §2). The app also has a crisis-phrase detector that scans messages server-side; state that in the policy.

**Retention/deletion ✅ (Settings → Delete account, `delete_my_account_full`, `005` + `010`):** deleting the account removes the `auth.users` row and cascades to the user profile, pairs, **messages (for both users)**, push tokens, prefs, warnings; reports/evidence/safety flags are kept with user ids set null; analytics events are kept unlinked. There is no scheduled purge of those retained rows yet ⚠️.

---

## 1. Apple – App Privacy ("nutrition label") DRAFT

App Store Connect → App → App Privacy. The labels cover data collected by **the app and by third-party SDKs/partners** (Sentry, Expo push → APNs). "Tracking" = linking with third-party data for ads/data brokers: **none**. ⚠️ Category names are Apple's; verify against the current form.

**Do you or your third-party partners collect data from this app?** Yes.

| Apple data type | Collected? | Linked to user? | Used for tracking? | Purposes (select) | Evidence / notes |
|---|---|---|---|---|---|
| **Contact Info → Email Address** | Yes | Yes | No | App Functionality (account, auth, email confirmation). Possibly Other (moderation) | #1; ⚠️ stored in cleartext in `users.email`, visible to admins |
| **Contact Info → Name** | No (⚠️ the optional graduation-reveal first name is user-entered content; covered under User Content) | — | — | — | #10 |
| **User Content → Other User Content** (chat messages, prompt, reveal info, report text) | Yes | Yes | No | App Functionality | #4,5,6,10. Messages are visible to admins only through reports/flags |
| **User Content → Customer Support** | Yes (if users email support; the app opens the mail app, it does not collect itself) | — | — | ⚠️ optional; list if you treat the support mailbox as collection | `mailto:` only |
| **Identifiers → User ID** | Yes | Yes | No | App Functionality, Analytics | Supabase user id, Sentry user id, analytics `user_id` |
| **Identifiers → Device ID** | Yes if you count the Expo push token | Yes | No | App Functionality | #11. Apple treats push tokens like device identifiers in practice ⚠️ confirm with counsel; many apps declare "Device ID" for push |
| **Usage Data → Product Interaction** | Yes | **Yes** (events carry `user_id`) | No | Analytics, App Functionality (admin pilot stats) | #12. *The current `docs/assets/appstore-copy.md` says analytics are "not linked to identity"; the code links them. Use "linked".* |
| **Diagnostics → Crash Data** | Yes **iff** Sentry DSN is set in the build | Yes (anonymous user id attached) | No | App Functionality / Analytics | #13 |
| **Diagnostics → Performance Data / Other Diagnostic Data** | Yes iff Sentry set (device/OS/app version; `tracesSampleRate: 0` so no performance traces) | Yes | No | Analytics | #13. Tick "Other Diagnostic Data" ⚠️ |
| **Sensitive Info** | ⚠️ Not collected as structured data; but free-text chat may contain it. Apple's definition covers data you collect; decide with counsel. The conservative route is to disclose "Other User Content" and describe in the policy | — | — | — | |
| **Health & Fitness** | No (no health APIs/forms) | — | — | — | ⚠️ revisit with Sensitive Info decision |
| Location, Contacts, Search History, Browsing History, Purchases, Financial Info, Photos/Videos, Audio, Other Data Types | No | — | — | — | No such APIs or permissions in `app.json`/code |

**Data used to track you:** None. (No IDFA, no ATT prompt needed; do not add `NSUserTrackingUsageDescription`.)

**Privacy Policy URL:** `<SITE_URL>/privacy`. **Account deletion:** in-app Settings → Delete account (guideline 5.1.1(v)).

**Export compliance:** `ITSAppUsesNonExemptEncryption: false` in `app.json` ✅ (HTTPS/standard OS crypto only). ⚠️ Confirm that remains true after the SDK upgrade track merges.

---

## 2. Google Play – Data safety DRAFT

Play Console → App content → Data safety. ⚠️ Verify the current form (it has been revised repeatedly).

**Does your app collect or share any of the required user data types?** Yes.
**Is all of the user data collected by your app encrypted in transit?** Yes (HTTPS/TLS to Supabase, Sentry, Expo; realtime over WSS).
**Do you provide a way for users to request that their data is deleted?** Yes: in-app Settings → Delete account; web URL `<SITE_URL>/delete-account` (Play requires a URL and the in-app path). The deletion removes messages and the account; reports/safety records and unlinked analytics are retained (disclose, see §0).

"Shared" in Google's terms = transferred to a third party, **excluding** service providers acting on your behalf (processors) that follow your instructions. Supabase (hosting), Sentry (diagnostics), the SMTP provider, Vercel, Expo/FCM push delivery are service providers, so they are generally **not** "sharing", though Google asks you to be careful with FCM/Expo ⚠️ confirm with counsel. Content shared with the partner (messages) is user-to-user, not a "sharing" disclosure.

| Play category / type | Collected | Shared | Optional? | Purpose | Ephemeral? | Evidence |
|---|---|---|---|---|---|---|
| **Personal info → Email address** | Yes | No | Required | Account management; App functionality | No | #1 |
| **Personal info → Name** | No (optional reveal first name is "Messages"-type content) | — | — | — | — | #10 |
| **Personal info → User IDs** | Yes | No | Required | Account management; App functionality; Analytics | No | #1, 12, 13 |
| **Messages → Other in-app messages** | Yes | No | Required | App functionality | No | #5 |
| **Messages → (prompt, reveal info, reports)** | Yes (include with "Other in-app messages" / **Other user-generated content**) | No | Optional (prompt, reveal), Required (messages) | App functionality; Fraud prevention, security & compliance (moderation) | No | #4,6,10 |
| **App activity → App interactions** | Yes | No | Required (not user-optional) ⚠️ | Analytics; App functionality | No | #12 |
| **App info and performance → Crash logs** | Yes iff Sentry DSN set | No (processor) | Required | Analytics; App functionality | No | #13 |
| **App info and performance → Diagnostics** | Yes iff Sentry DSN set | No (processor) | Required | Analytics | No | #13 |
| **Device or other IDs** | Yes (push token) | No (⚠️ Expo/FCM) | Optional (user can decline notification permission) | App functionality | No | #11 |
| **Health and fitness** | ⚠️ Not collected as a category; free-text may contain it; decide with counsel | — | — | — | — | |
| Location, Financial, Photos/videos, Audio, Files, Contacts, Calendar, Web browsing, Search history | No | — | — | — | — | none in code |

Security practices section: data encrypted in transit ✅; deletion mechanism ✅; "Committed to follow the Play Families policy": **No** (not a children's app); "Independent security review": **No** (unless you commission one).

**Important:** the existing `docs/assets/googleplay-copy.md` Data safety table says **App diagnostics: No** and omits user IDs, push token and the free-text prompt. It is inaccurate if Sentry is enabled or push is used; use this section instead (update that file or mark it superseded).

**Play "Target audience and content":** 18+ is the safest declaration ⚠️ (college students are mostly 17–24; some freshmen are 17. `.edu` does not prove age). Declaring an audience that includes children triggers Families policy. Recommend **18 and over** only, plus a Terms line, and counsel decision on 17-year-olds.

---

## 3. Age / content rating DRAFTS

### 3a. Google Play – IARC questionnaire
Answer **Category: "Social / Communication"** (or "Reference/News/…" is wrong; pick the communication option the form offers). ⚠️ Form changes often.

| Question | Answer | Basis |
|---|---|---|
| Violence, blood, fear, sexual content, nudity, profanity, drugs/alcohol/tobacco, gambling | **None** in app-authored content | The app ships no such content |
| **Users can interact / communicate** | **Yes** | 1:1 chat |
| **User-generated content** shared between users | **Yes**, with moderation: reporting, blocking, filtering | #5; moderation runbook |
| **Shares user's location** | **No** | no location APIs |
| **Shares personal information with third parties** | **No** (processors only) ⚠️ | §2 |
| **Digital purchases** | **No** | no IAP |
| **Unrestricted internet access** | **No** (no in-app browser/WebView; links in chat are blocked by the identity filter, though it's imperfect) | `identityFilter`; ⚠️ verify no WebView use |
| Mental-health / sensitive themes | Not asked in IARC, but describe honestly in review notes | |
Expected result: **Teen / PEGI 12-type** because of unrestricted-interaction + UGC. ⚠️ Do not predict; submit and read the result. The existing doc suggests "Teen"; the 18+ audience declaration (§2) is separate.

### 3b. Apple – Age Rating questionnaire
Apple revised its age-rating questionnaire (new age tiers and questions, e.g. **13+, 16+, 18+** in addition to 4+/9+) – ⚠️ **verify the current form**; the existing `docs/assets/appstore-copy.md` says 17+ under the older scheme, with "unrestricted web access" as a reason. Recommended answers:

| Question | Answer | Basis |
|---|---|---|
| Cartoon/realistic violence, sexual content/nudity, horror, profanity, alcohol/tobacco/drugs, gambling, contests | **None** (app-authored content) | |
| **Unrestricted Web Access** | **No** ⚠️ (no browser/WebView; links are not rendered; chat identity filter blocks URLs). Answer Yes only if you find a link-opening path; check with a device. The old copy said "Yes"; confirm | |
| **User-generated content / chat** (the "Communication with other users" style question) | **Yes** | 1:1 chat |
| Medical/treatment information | **No** (app is not a medical service; Terms §6) ⚠️ | |
| Mental health / wellness themes | Answer per the form's closest question; the app is **peer support, not treatment** ⚠️ | |
| Parental controls / age assurance | The form has newer capability questions; answer **No** (no age verification beyond `.edu`) | |

Likely outcome: **at least 13+ / 17+** because of unmoderated-style UGC chat; set the **minimum age to 17 or 18 in Terms** ⚠️. Do not rely on this prediction.

---

## 4. App Review notes (Apple) / App access instructions (Google)

Paste into App Store Connect → App Review Information → Notes, and Play Console → App content → App access. **Replace every `<…>`.** Do not invent credentials.

```
Penn Pal pairs one college student with one anonymous classmate from the same
graduating class for a private 1:1 text chat. There is no feed, no profiles,
no payments and no ads.

SIGN-IN / DEMO ACCOUNTS
Sign-up requires an email ending in .edu that the user can confirm by email, so
we cannot use a generic reviewer email. We created two pre-confirmed, already-
matched demo accounts that remain active for the review period:
  Account A:  <demo-a@<school>.edu>   password: <set-by-human>
  Account B:  <demo-b@<school>.edu>   password: <set-by-human>
Sign in with Account A on the device. Account B is the anonymous partner
(you can sign in with it on a second device/simulator to see real-time chat).
Both accounts are in graduation year <year>. A conversation is pre-seeded.
If you create a new account you must use a working .edu mailbox; matching needs
a second waiting user with the same graduation year.

WHERE TO FIND THE SAFETY / UGC FEATURES (guideline 1.2)
- Report: open the chat → tap the ⋯ menu (top right) → "Report conversation",
  or long-press / tap the action on a partner's message → "Report message".
  Reports are reviewed by our moderation team within 24 hours.
- Block: chat ⋯ menu → "Block and rematch" (ends the conversation and
  never re-pairs the two users).
- Crisis support: chat → "Support" button → 988 Suicide & Crisis Lifeline and
  Crisis Text Line (text HOME to 741741).
- Community Guidelines / Terms / Privacy: Settings → Legal & safety, and
  <SITE_URL>/guidelines, /terms, /privacy. Support: <SITE_URL>/support, <SUPPORT_EMAIL>.
- Delete account (5.1.1(v)): Settings → Delete account (confirms, then deletes
  the account and conversation immediately). Web: <SITE_URL>/delete-account.
- Content filtering: an identity filter blocks messages containing phone
  numbers, emails, social handles, URLs or name disclosures; rate limits and
  server-side crisis-phrase flagging feed a moderator queue.

ABOUT ANONYMITY AND THE IDENTITY FILTER
Users are anonymous to each other by design: partners never see the other's
email, name or school. The identity filter protects this by blocking identifying
details. If you test with a message like "my number is 555-123-4567" or
"@myhandle" you will see a warning and the message will not send. Anonymity can
be lifted only by mutual opt-in "graduation reveal" after May 1 of the later
graduation year, where each side chooses what to share.

NOTIFICATIONS
Permission is requested after the user is matched. Notifications are generic
("New message from your Penn Pal") and contain no message text.

ADMIN FEATURES
An admin dashboard exists for our moderators and is not visible to normal
users. If you need to see it, we can provide an admin demo account on request.
<optional: <admin demo credentials>>

CONTACT
<name>, <phone>, <email> available during review.
```

Evidence for the claims in the notes (✅ verify on a device before submitting): report/block menu `components/ChatMenuModal.tsx`; per-message report `components/MessageBubble.tsx`+`ReportMessageModal`; safety sheet `components/SafetyModal.tsx` (opened by the chat "Support" button); delete account `app/(app)/settings.tsx`; legal screens `app/(app)/policy/*`; identity filter `lib/identityFilter.ts`; reveal `008_reveal.sql`. ⚠️ Confirm the exact button labels in `locales/en.json` and the Settings section name ("Legal & safety") on a build.

**How the human creates the demo accounts ⚠️:** `.edu` is enforced by the database (`email_domain_problem()` rejects non-`.edu` and blocklisted domains, `011_matching_edu.sql`), so you need either (a) two real `.edu` mailboxes you control (e.g. from a partner school), or (b) allow-list a school/domain you control **if you legitimately own `.edu` mailboxes there** and keep `strict_domain_mode` consistent. Do **not** weaken the `.edu` check in production for the demo. Create them in the production project, confirm the emails, let them match, send a few messages, and **keep them alive** (no deletion, matching not rotated; the stale-pair rule re-pairs after `stale_days`, default 30 → refresh before review). If either gets paired with a real user or banned the demo breaks.

---

## 5. Where the code, the policy text, and the store copy disagree (fix before submitting)

| # | Issue | Evidence | Suggested resolution (⚠️ legal) |
|---|---|---|---|
| 1 | **Privacy Policy §4 (deletion/retention)** says the profile is "anonymised" and message content "may be retained in anonymised form". Code **deletes** the conversation for both users on account deletion and retains only report evidence/flags/audit rows with ids nulled | `lib/policyContent.ts` §4 vs `005_delete_account_rpc.sql`, `010_moderation.sql` | Rewrite §4 to match, and state retention periods for reports/evidence (none are enforced in code yet) |
| 2 | Privacy Policy **omits** third-party processors/data flows: Supabase (named in §5 only), **Sentry** (diagnostics), **Expo push + Apple APNs / Google FCM** (push tokens), the **SMTP provider**, **Vercel** | `lib/monitoring.ts`, `007_push_notifications.sql` | Add a "Service providers" section; list diagnostics and push tokens in §1 |
| 3 | Privacy Policy §1 lists email, grad year, prompt, messages only; **does not mention** analytics events, crash data, push tokens, school domain derived from email, reports/safety flags, crisis-phrase scanning, graduation-reveal info | §0 inventory | Update §1/§2 |
| 4 | Privacy §2 "your messages are stored… to allow moderation if a report is filed" – but **crisis-phrase detection scans every message server-side** and stores a 300-char excerpt of matches without a report | `010_moderation.sql` trigger | Disclose automated scanning for safety |
| 5 | Privacy §3 says the partner "never sees your graduation year" – ✅ true in code, but §3 also says "Your identity is protected until you choose to reveal"; the reveal is mutual and shares name/contact the user types ✅ consistent; mention the feature | `008_reveal.sql` | Mention |
| 6 | `docs/assets/appstore-copy.md` says analytics are **not linked to identity**; they carry `user_id` | `003_analytics.sql` | Use §1 above |
| 7 | `docs/assets/googleplay-copy.md` Data safety says **App diagnostics: No**; omits User IDs, push token | `lib/monitoring.ts` | Use §2 above |
| 8 | Guidelines / Terms say "Terms §3 ... one account per student", "college student" – there is **no age verification** and `.edu` ≠ adult; under-13 clause in Privacy §6 is the only age statement | `lib/policyContent.ts` | Add a minimum age (e.g. 18, or 17) consistent with store declarations |
| 9 | Terms/Privacy are English only and contain draft legal text with `{{…}}`-style placeholders resolved from env vars (`EXPO_PUBLIC_LEGAL_ENTITY` etc.) | `lib/config.ts` | Counsel review; production build must contain no `TODO` strings |
| 10 | The in-app and store copy promises **"within 24 hours"** review; there is no automated alerting | `locales/en.json`, runbook | Staff to the runbook or reduce the promise |
| 11 | Client crisis matcher `lib/crisisDetect.ts` is **not wired into the chat UI** (so "users are shown resources when they type a crisis phrase" must **not** appear in store copy) | grep: no consumer outside `lib/moderation.ts` | Don't claim it; or wire it in a code PR |
| 12 | Chat messages are **not end-to-end encrypted** and admins can read reported conversations. Don't describe the app as "private/encrypted" in the strong sense; "anonymous" and "private 1:1" are accurate | architecture | Wording check in store copy ("Completely private" etc.) |
| 13 | `docs/assets/landing-page-copy.md` says "No notifications nudging you" while push notifications exist (generic, opt-out, quiet hours) | `007_push_notifications.sql`, `hooks/useNotifications.ts` | Edit copy: notifications are generic and optional |

---

## 6. What the human / legal must confirm (summary)

1. Whether to declare Sensitive/Health data (free-text mental-health disclosures) and how (Apple "Sensitive Info", Play "Health and fitness"/Other).
2. Whether the Expo push token counts as "Device ID" on Apple and whether Expo/FCM count as "sharing" on Google.
3. Whether Sentry will be enabled in the first release (drives the Diagnostics/Crash answers; if not, answer "No" and **do not set the DSN**).
4. Minimum age (17 vs 18) and the audience declaration on both stores; handling of suspected minors.
5. Retention periods for reports/evidence/flags/analytics and a purge job; legal-hold procedure.
6. Final Privacy Policy/Terms/Guidelines text and the company/state/date values.
7. Demo-account mechanics (real `.edu` mailboxes) and that they stay alive during review.
8. Current wording of Apple 1.2, 5.1.1(v), the new age-rating form, Google UGC policy, Data safety and the closed-testing requirement (**verify current rule**).
9. That `ITSAppUsesNonExemptEncryption: false` remains correct after dependency/SDK changes.
