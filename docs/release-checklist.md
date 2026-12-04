# Penn Pal – Native + Web Launch Runbook

Ordered runbook for taking Penn Pal from this repo to live on **web (Vercel)**, **iOS (App Store)** and **Android (Google Play)**. Work top to bottom; later sections assume earlier ones are done.

**Conventions**

- `<angle brackets>` = a value only the human can supply. Nothing in this repo or doc is a real ID, credential, domain or legal fact. `lib/config.ts`, `app.json` and `eas.json` still hold placeholders (`YOUR_EAS_PROJECT_ID`, `YOUR_APPLE_ID`, `TODO-…`, `com.pennpal.app`).
- ✅ = verified against the code in this repo. ⚠️ = could not be verified in the authoring sandbox (no devices, simulators, store accounts, Supabase project, Vercel or EAS access). Treat every ⚠️ as "check it yourself".
- Store-policy rules and console UIs change. Anything marked **verify current rule** must be checked against Apple's / Google's current documentation before you rely on it.
- SDK / native-config work (package.json, babel, metro, `eas.json` build settings, `app.json` plugins/versions) and deep-link/auth-redirect work (`lib/supabase.ts`, `app/auth/*`, linking config) are owned by other tracks. Where this runbook touches them it says "after that track merges".

---

## 0. Pre-flight (do first, everything else depends on it)

| # | Decision / asset | Why it blocks | Where it is used |
|---|---|---|---|
| 0.1 | **Domain** (e.g. `<your-domain>`) | Policy URLs, support mailbox, SMTP sender, Supabase Auth URLs, store listings | §2, §3, §5, §6, §14 |
| 0.2 | **Legal entity + governing state** | Terms §9 interpolates them; stores ask for seller/developer legal name | `EXPO_PUBLIC_LEGAL_ENTITY`, `_LEGAL_STATE` |
| 0.3 | **Final bundle ID / package name** (placeholder `com.pennpal.app`) | Permanent once uploaded to Play; must equal the Apple Identifier | `app.json` (`ios.bundleIdentifier`, `android.package`) **and** `lib/config.ts` (`IOS_BUNDLE_ID`, `ANDROID_PACKAGE`) |
| 0.4 | Apple Developer Program, Google Play Console, Expo, Supabase (paid), Vercel, Sentry, SMTP provider accounts | Each gate below | §1–§14 |
| 0.5 | Legal review of `lib/policyContent.ts` | See "Policy text vs. code" in `docs/assets/store-questionnaires.md` – the Privacy Policy currently **does not match** what the code does in several places | §10 |
| 0.6 | Real splash/icon art (`assets/*.png` are placeholders) | Store rejection risk / unprofessional listing | Store-assets track |
| 0.7 | Moderation staffing agreed (see `docs/moderation-runbook.md`) | Apple guideline 1.2 requires timely responses to reports; the in-app text promises review "within 24 hours" | §14 |

---

## 1. Supabase project (production)

1. Create a **separate production project** (do not reuse the dev project, which has seed/test users). Dashboard → New project; store the DB password in a password manager.
2. **Region:** pick the region closest to the pilot schools' users (US schools → a US region). It cannot be changed later without migrating.
3. **Plan: Pro (paid) or higher before inviting real users.** Free-tier projects are paused after a period of inactivity, have no managed daily backups, and have low Auth email limits. A paused project means a dead app for every store reviewer and user. ⚠️ Confirm current tier limits on supabase.com/pricing.
4. **Backups:** Dashboard → Database → Backups. Confirm daily backups are on for your plan; consider Point-in-Time Recovery (add-on) once real conversations exist. Do a **test restore** to a scratch project before launch. Backups contain messages and emails, so restrict who has dashboard access (enable MFA on every dashboard account).
5. **Never** pause the project; set a billing alert/spend cap that you are comfortable with.
6. **Realtime:** `supabase/schema.sql` adds `public.messages` to the `supabase_realtime` publication (✅ `schema.sql:67`). Verify in Dashboard → Database → Replication.

### 1a. Apply the SQL (in this exact order)

SQL Editor → run each file fully, one at a time. Every file is idempotent (re-running the sequence is safe). Test the full chain on a throwaway local Postgres first with `supabase/tests/run.sh` (see the script header).

| Order | File | Purpose |
|---|---|---|
| 1 | `supabase/schema.sql` | Base: `users`, `pairs`, `messages` (+ Realtime publication), RLS, `match_user()`, `get_my_status()` |
| 2 | `migrations/001_beta.sql` | `reports`, `blocks`, `users.is_banned`, `pairs.active/last_message_at`, rematch + `delete_my_account()` |
| 3 | `migrations/002_pilot.sql` | `users.is_admin`, `assert_admin()`, original `admin_*` RPCs (reports, users, ban, stats) |
| 4 | `migrations/003_analytics.sql` | `analytics_events`, `log_event()`, `admin_get_pilot_stats()` |
| 5 | `migrations/004_web_rpc.sql` | `register_and_match()` – used by web **and** native client for sign-up (replaces the `match-user` Edge Function) |
| 6 | `migrations/005_delete_account_rpc.sql` | `delete_my_account_full()` – used by Settings → Delete account (replaces the `delete-account` Edge Function) |
| 7 | `migrations/006_registration_recovery.sql` | Backfill orphaned auth users; `register_from_metadata()` self-healing registration |
| 8 | `migrations/007_push_notifications.sql` | Push tokens/prefs/config + triggers that call the Expo push API through `pg_net`. **Enable `pg_net` first** (§1b) |
| 9 | `migrations/008_reveal.sql` | Graduation reveal (mutual opt-in) |
| 10 | `migrations/009_chat.sql` | Edit/delete, unread counts, opt-in read receipts, `client_id` offline dedupe, SQL identity filter |
| 11 | `migrations/010_moderation.sql` | Rate limits, mute, crisis flags (`safety_flags`), `report_conversation()` + `report_evidence`, warn/mute/close/delete-pair, `admin_actions` audit log |
| 12 | `migrations/011_matching_edu.sql` | `.edu` domain rules (blocklist/allowlist, strict mode), match preferences, stale-pair re-matching, wait estimate. `pg_cron` optional (§1b) |
| 13 | `migrations/012_account.sql` | `onboarding_completed`, `complete_onboarding()`, `export_my_data()` |
| 14 | `migrations/013_admin_analytics.sql` | Admin-only analytics aggregates (daily/retention/funnel/summary) |
| 15 | `migrations/014_security_fixes.sql` | **Security hardening** (see below) |
| 16 | `migrations/015_launch_gaps.sql` | 18+ confirmation record, moderation alert config/triggers, retention settings + purge, `reports.resolved_at` |
| 17 | `migrations/016_content_safety.sql` | Rule-based content safety (categories/severity), blocking thresholds (**shipped OFF = monitor mode**), optional external provider (**OFF**) |
| 18 | `migrations/017_identity_pseudonyms.sql` | Generated aliases, optional school visibility, `get_partner_card()` |
| 19 | `migrations/018_graduation.sql` | Graduation journey summary, one generic reminder push |
| 20 | `migrations/019_trust_safety.sql` | Terms acceptance record, staff roles (`assert_role`), ban-evasion hash/flags, appeals, school waitlist/launch gating |
| 21 | `migrations/020_support_pause_matching.sql` | Support queue, take-a-break, soft matching preferences, rematch waitlist (redefines `match_user`, `get_my_pair_staleness`, `auto_rematch_inactive`, `send_push_to_user`) |
| 22 | `migrations/021_research_surveys.sql` | Analytics/research consent, check-ins and surveys (redefines `log_event`) |
| 23 | `migrations/022_perf_indexes.sql` | Load-test indexes, rate-limit purge, `match_user` concurrency fix (superseded by 024) |
| 24 | `migrations/023_campus_resources_care.sql` | Campus resources, care alerts |
| 25 | `migrations/024_integration_fixes.sql` | **Run last.** Merged `match_user`, roles for RPCs added after 019, full `export_my_data()` |

> ⚠️ **Never run `supabase/seed.sql` in production.** It creates fake users with predictable UUIDs and is local/dev only.

**What 014 does and why the client must be deployed first.** 014 removes the client's ability to `UPDATE` `public.users` at all (before it, a user could set `is_admin`/`is_banned` on their own row), limits client `INSERT` on `users` to `(id, email, grad_year, prompt, status)`, removes write privileges from RPC-only tables and all table access from `anon`, revokes `EXECUTE` on every function in `public` and re-grants only the client RPCs (internal helpers like `match_user`, `delete_my_account`, `assert_admin` get no client grant), makes `match_user()` skip people who blocked each other or were ever paired, scopes `unregister_push_token` to the caller's tokens, audit-logs admin matching settings, adds mute/rate-limit/crisis checks to `edit_message`, and re-points `rate_limit_events.user_id` to `auth.users`. Consequences:

- **Any client build that still does a direct `UPDATE` on `users`, or calls a function that is no longer granted, will start failing the moment 014 runs.** Deploy the web build from this branch (Vercel) **before** running 014 on a database that already has users, and make sure no old native build is in circulation that predates the RPC-only changes. On a brand-new production database with no users yet, run all of 001–014 before the first sign-up.
- 014 does not rewrite or delete rows, so there is nothing to roll back in data; to undo behaviour, redeploy the previous client and restore function grants from a backup.
- After 014, re-run `supabase/tests/sanity.sql` (read-only checks) in the SQL editor.

⚠️ I could not execute the migrations against a live Supabase project in the authoring sandbox. Run the chain on a staging project and exercise the §11 device test plan before pointing production traffic at it.

### 1b. Extensions

| Extension | Needed for | Required? |
|---|---|---|
| `pg_net` | Migration 007 triggers POST to `https://exp.host/--/api/v2/push/send`. Dashboard → Database → Extensions → enable (007 also runs `create extension if not exists pg_net with schema extensions`). **Enable before running 007.** | Required for push; without it message/match inserts still succeed (triggers swallow errors with a warning) but no pushes are sent |
| `pg_cron` | Optional scheduled `auto_rematch_inactive()` (commented command at the bottom of 011). Does nothing until `matching_settings.auto_rematch_enabled = true` | **Optional.** Without it, stale pairs still get a user-initiated "Find a new Penn Pal" button (`rematch_if_stale()`) |

### 1c. Edge Functions are now optional

✅ Verified by grep: the only `supabase.functions.invoke` in the app is `app/(app)/settings.tsx:144` (`delete-account`), and it runs **only** when `delete_my_account_full` is missing (PostgREST `PGRST202` / `42883`). Sign-up uses the `register_and_match` RPC (migration 004) on web and native; `match-user` is never invoked by the client. With migrations 004–005 applied, **you do not need to deploy either function**. After 014, `delete_my_account()` is granted only to `service_role`, which is what the `delete-account` function uses, so the function would still work if you ever deploy it; just don't rely on it.

Decision for launch: **do not deploy `match-user` or `delete-account`**; fewer moving parts and secrets. If you do, `supabase functions deploy <name> --project-ref <ref>`; they use the platform-provided `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`, no extra secrets.

### 1d. Push server config (migration 007)

- Nothing to set for basic operation: the trigger posts to the public Expo push endpoint.
- If **Enhanced Push Security** is enabled on your Expo project, store the token (SQL editor only; table is client-inaccessible):
  `insert into public.push_config(key,value) values ('expo_access_token','<token>') on conflict (key) do update set value = excluded.value;`
- Global kill switch: `insert into public.push_config(key,value) values ('enabled','false') on conflict (key) do update set value = excluded.value;`
- Behaviour (✅ from 007): generic payloads only (`"New message from your Penn Pal"`, `"You've been matched with a Penn Pal!"`, data = `{type}`), suppressed if the recipient was active in the last 2 minutes, throttled to 1 message-push/minute, respects per-user quiet hours.

### 1e. First admin bootstrap

1. Sign up in the **production app** with your own `.edu` address and confirm the email.
2. SQL Editor: `update public.users set is_admin = true where email = '<your-edu-email>';` (editing `is_admin` is only possible via SQL/service role after 014 – by design).
3. Open the app → Settings → Admin dashboard. Confirm the Stats, Reports, Users and Safety tabs load.
4. Add every additional moderator the same way. Keep the admin list short; every admin can read reported conversation evidence. Admin actions are written to `admin_actions` (`admin_get_audit_log`).

---

## 2. Supabase Auth configuration

### 2a. URL configuration (Authentication → URL Configuration)

- **Site URL:** `https://<your-domain>`
- **Redirect URLs** (allow-list, exact matches):
  - `https://<your-domain>/auth/callback` (email confirmation, web)
  - `https://<your-domain>/auth/reset-password` (password reset, web)
  - Native deep links using the app scheme `pennpal` (✅ `app.json` `scheme`), e.g. `pennpal://auth/callback` and `pennpal://auth/reset-password`. The exact native URLs are defined by the **native-links track** (`lib/supabase.ts`, `app/auth/*`); add whatever that track's docs list. ⚠️ Not verified on a device.
  - For local/preview testing you may add `http://localhost:8081/**`; **remove before launch** if you want a tight list.
- Universal Links / App Links (HTTPS links that open the app) need `apple-app-site-association` and `assetlinks.json` served from `<your-domain>`; that belongs to the native-links track. Do not assume it exists.

### 2a-i. Auth redirect URLs & native deep links

Supabase dashboard → **Authentication → URL Configuration**. Set **Site URL** to `{{SITE_URL}}` and add these under **Redirect URLs** (a link whose `redirectTo` is not allow-listed silently falls back to the Site URL, i.e. the web page):

| Purpose | URL |
|---|---|
| Web confirm / reset | `{{SITE_URL}}/auth/callback`, `{{SITE_URL}}/auth/reset-password` |
| Native (dev build + production, scheme `pennpal`) | `pennpal://auth/callback`, `pennpal://auth/reset-password` |
| Expo Go (dev only; URL = your LAN IP/tunnel) | `exp://*/--/auth/callback`, `exp://*/--/auth/reset-password` |
| Local web dev | `http://localhost:8081/auth/callback`, `http://localhost:8081/auth/reset-password` |

Notes: Expo Go uses `exp://<host>:<port>/--/…` (not `pennpal://`); dev builds and store builds use `pennpal://`. `lib/authLinks.ts` builds the right URL at runtime via `expo-linking`, so no code change per environment. Remove the `exp://` entries from the production Supabase project. Also update the **Confirm signup** / **Reset password** email templates only if they hard-code a URL; the default `{{ .ConfirmationURL }}` is correct.

Universal / app links (optional but recommended; the `pennpal://` scheme works without them):
1. Set `EXPO_PUBLIC_SITE_URL=https://<your-domain>` in the EAS build env (`eas.json` `env` or EAS secrets). `app.config.js` then adds `ios.associatedDomains` (`applinks:<domain>`) and an Android `autoVerify` intent filter for `/auth`. Unset/placeholder = no domains added.
2. Edit `public/.well-known/apple-app-site-association`: replace `REPLACE_WITH_APPLE_TEAM_ID` with your Apple Team ID (**human must supply**).
3. Edit `public/.well-known/assetlinks.json`: replace the fingerprint with the SHA-256 of your **Play App Signing** certificate (Play Console → Setup → App signing) and add the upload-key one if testing sideloaded builds (**human must supply**).
4. Deploy web, then verify `curl -i {{SITE_URL}}/.well-known/apple-app-site-association` returns 200 `application/json` with no redirect. Not verifiable in CI/sandbox: test on real devices (iOS caches AASA via Apple's CDN; reinstall to refresh).

### 2b. Email provider

- Authentication → Providers → Email → **"Confirm email" = ON before launch.** ✅ `.edu` ownership is only proven by clicking the confirmation link; nothing else in the code verifies the mailbox (the DB only checks the *string* ends in `.edu`, is not blocklisted, and is allow-listed if strict mode is on). With confirmation OFF anyone can claim any `.edu` address.
  - It is fine to run OFF on a **dev** project to test faster. The production project must be ON; the §11 test plan includes a real confirmation.
- Minimum password length: the app enforces 8 characters client-side; set Supabase's minimum to ≥ 8 as well.
- Enable leaked-password protection if your plan offers it (⚠️ plan-dependent).
- Authentication → Rate Limits: raise the per-hour email limit only after custom SMTP is configured (§3); keep sign-up/sign-in rate limits on. The app additionally rate-limits registration via `check_rate_limit('register')` (10/hr, 30/day).

### 2c. Email templates (Authentication → Email Templates)

Set **Confirm signup**, **Reset password** and **Change email address** (the app uses all three: sign-up, `resetPasswordForEmail`, and Settings → change email). Keep the tone of the app: calm, plain, no exclamation spam, no mention of what the user shared. Suggested copy (edit to taste; keep `{{ .ConfirmationURL }}`):

**Confirm signup**
- Subject: `Confirm your Penn Pal email`
- Body:
  > Hi,
  >
  > Tap the button below to confirm this is your school email and finish setting up Penn Pal.
  >
  > [Confirm my email]({{ .ConfirmationURL }})
  >
  > If you didn't sign up, you can ignore this message; no account will be activated.
  >
  > Penn Pal · Your anonymous college companion
  > Questions? Reply to this email or write to <support-address>.

**Reset password**
- Subject: `Reset your Penn Pal password`
- Body: `Someone (hopefully you) asked to reset the password for this Penn Pal account. [Choose a new password]({{ .ConfirmationURL }}). The link expires soon. If it wasn't you, ignore this email; your password hasn't changed.`

**Change email address**
- Subject: `Confirm your new Penn Pal email`
- Body: `You asked to change the email on your Penn Pal account to {{ .NewEmail }}. [Confirm the change]({{ .ConfirmationURL }}). If you didn't ask for this, you can ignore it.`

Template rules: never include message content or a partner reference; keep the `.edu` mention generic (school email); include a plain-text-friendly link; avoid link shorteners and images (spam-filter friendly). ⚠️ Whether your Supabase plan lets you disable click-tracking is provider-dependent – **turn link/open tracking OFF in the SMTP provider**, tracked redirect domains are a common cause of `.edu` filtering.

---

## 3. Custom SMTP (needed for `.edu` deliverability)

Supabase's built-in mailer is for testing only (very low rate limit, shared sender, poor reputation). University mail systems (Microsoft 365 / Google Workspace with aggressive filtering, plus campus gateways such as Proofpoint/Mimecast) frequently quarantine or silently drop mail from shared senders. Configure your own SMTP **before** any real sign-up.

### 3a. Pick a provider and set up the sending domain

Any of **Resend**, **Postmark** (transactional-only, strong reputation) or **Amazon SES** (cheapest; needs production access request out of the sandbox). Steps are the same:

1. Create the account; add the sending domain, preferably a **subdomain** such as `mail.<your-domain>` so mail reputation is isolated from your root domain.
2. Add the DNS records the provider shows (at your DNS host; see §6):
   - **SPF** (TXT on the sending domain): usually `v=spf1 include:<provider-spf> ~all`. Use only one SPF record per domain.
   - **DKIM** (CNAME or TXT records the provider generates, 1–3 of them). Wait for the provider dashboard to show *Verified*.
   - **DMARC** (TXT at `_dmarc.<your-domain>`): start with `v=DMARC1; p=none; rua=mailto:<dmarc-reports-mailbox>; fo=1`, watch reports for 2–4 weeks, then move to `p=quarantine`, later `p=reject`. Mail must **align** (From domain matches the SPF/DKIM domain).
   - Optional but helpful: a custom return-path/bounce domain (Postmark/SES "MAIL FROM"), reverse-DNS comes from the provider.
3. SES only: request production access (leave sandbox) and describe the use case (transactional account confirmation, no marketing). Set up bounce/complaint notifications.
4. Turn off open/click tracking. Use a stable, human `From` such as `Penn Pal <no-reply@mail.<your-domain>>` with a monitored `Reply-To` of the support address.
5. Create an SMTP credential / API-key-as-password.

### 3b. Point Supabase at it

Dashboard → Authentication → **SMTP Settings** (or Project Settings → Auth, depending on dashboard version) → enable *Custom SMTP*:

| Field | Value |
|---|---|
| Sender email | `no-reply@mail.<your-domain>` (must be on the verified domain) |
| Sender name | `Penn Pal` |
| Host / Port | from the provider (`465` implicit TLS or `587` STARTTLS) |
| Username / Password | provider SMTP credentials |

Then Authentication → Rate Limits → raise "emails sent per hour" to a value appropriate for your pilot (the default after enabling custom SMTP is still low). Keep it as low as your expected sign-ups need so abuse is capped. ⚠️ Menu names and defaults change; check the current dashboard.

### 3c. Test with a real `.edu` inbox (required, do not skip)

1. Use a **real** mailbox at the target school (a staff or student account you control). Do not guess at `.edu` addresses.
2. Sign up in a preview/production build; time the arrival; check Inbox **and Junk/Quarantine**; open the message headers and confirm `spf=pass`, `dkim=pass`, `dmarc=pass` (Gmail: *Show original*; Outlook: *View message source*).
3. Click the link on a phone and on desktop; confirm it lands on the expected screen (web callback, or the app via deep link).
4. Repeat for **password reset** and **change email**.
5. Test at least two different school systems if you can (e.g. one Microsoft 365 school and one Google Workspace school). Run the message through a spam checker such as mail-tester.com (send to its address, review the score).

### 3d. If `.edu` still blocks the mail

- Check the quarantine (users often find it there); add a first-run hint in the sign-up UI/support page: "Check spam/junk; it can take a few minutes."
- Ask the school's IT/mail admin to **allow-list** your sending domain and IP/DKIM selector (send them the domain, sample headers, and what the mail is for). Some schools require this and it can take days.
- Move the domain age/reputation along: send low volume at first, keep bounce rate < 2% and complaint rate < 0.1%; remove dead addresses (bounce events from the provider).
- Make sure SPF/DKIM/DMARC all align; fix any `softfail`/`none`.
- Switch provider/IP pool (dedicated IP only once you have steady volume).
- Fallback for stuck users: the support mailbox (§6) can't verify `.edu` for them; do **not** manually confirm accounts in the dashboard except after a documented identity check agreed by the team (otherwise the `.edu` guarantee is meaningless).
- Document the deliverability result per school in your launch notes; for the pilot, only invite schools where the test passed.

---

## 4. Environment variable matrix

All `EXPO_PUBLIC_*` values are **inlined at build time** into the JS bundle and are **public** (visible to anyone with the app). Never put secrets in them. Changing a value requires a **rebuild** (Vercel redeploy; new EAS build).

| Variable | Local `.env` | Vercel (web) | EAS (native) | Notes |
|---|---|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | ✅ | ✅ Production + Preview | ✅ | App throws a descriptive startup error if missing → blank page on web |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | ✅ | ✅ | ✅ | The anon (public) key, never `service_role` |
| `EXPO_PUBLIC_SUPPORT_EMAIL` | ✅ | ✅ | ✅ | Shown in policies, banned screen, chat menu errors |
| `EXPO_PUBLIC_SITE_URL` | ✅ | ✅ | ✅ | No trailing slash; used to build privacy/terms/support/deletion URLs |
| `EXPO_PUBLIC_LEGAL_ENTITY` | ✅ | ✅ | ✅ | Terms §9 |
| `EXPO_PUBLIC_LEGAL_STATE` | ✅ | ✅ | ✅ | Terms §9 |
| `EXPO_PUBLIC_POLICY_DATE` | ✅ | ✅ | ✅ | "Last updated" on policy pages |
| `EXPO_PUBLIC_SENTRY_DSN` | optional | ✅ (optional) | ✅ (optional) | Public DSN. Unset = Sentry disabled. Sentry is also disabled when `__DEV__` |
| `EXPO_PUBLIC_ENABLE_UI_GALLERY` | dev only | ❌ **never in production** | ❌ | Unlocks `/ui-gallery` |
| `SENTRY_AUTH_TOKEN` | optional | build-time secret only (source maps) | EAS **secret** (not `EXPO_PUBLIC_`) | Scope `project:releases`, `org:read`; never inlined |
| Supabase **service_role** key | ❌ never | ❌ never | ❌ never | Not used by the app; only the dashboard / deployed Edge Functions (platform-injected) |
| Apple/Google store credentials, `google-service-account.json` | gitignored file | ❌ | EAS credentials / local file (gitignored) | See §8, §9 |

How to set:
- **Local:** `cp .env.example .env` and edit (gitignored).
- **Vercel:** Project → Settings → Environment Variables (Production, Preview). Redeploy afterwards. Build settings are already in `vercel.json`.
- **EAS:** `eas env:create` (current EAS CLI) or `eas secret:create` (older CLI); `eas.json` has no `env` block and `.env` is not uploaded to EAS. Use visibility "plain text"/"sensitive" for `EXPO_PUBLIC_*` (they ship in the app anyway) and "secret" for `SENTRY_AUTH_TOKEN`. Create them for the `preview` **and** `production` environments. ⚠️ Command names/flags depend on your eas-cli version; confirm with `eas env:create --help`.

`lib/config.ts` warns in dev if any launch value still contains `TODO`; a production build with placeholders will ship them to users, so **grep the built web output** (`grep -r "TODO" dist | head`) before launch.

---

## 5. Vercel (web)

Already configured in the repo: `vercel.json` (install `npm install --legacy-peer-deps --ignore-scripts`, build `npx expo export --platform web`, output `dist/`, SPA rewrite to `/index.html`) and `.npmrc`.

1. Import the repo in Vercel; production branch = your release branch.
2. Set the §4 variables for Production (and Preview).
3. Deploy; open the site in a private window.
4. Public routes must render **logged out, without redirect**: `/privacy`, `/terms`, `/guidelines`, `/support`, `/delete-account` (routes under `app/(public)/`). ✅ The auth guard in `app/_layout.tsx` already allows the `(public)` group (`inPublic`).
5. Confirm `/auth/callback` and `/auth/reset-password` load.
6. Verify the `placeholder`/`TODO` grep from §4.

---

## 6. Domain, DNS and support mailbox

1. Register/confirm `<your-domain>` ownership; add it to the Vercel project (Settings → Domains) and add the DNS records Vercel shows (A/CNAME). Wait for the certificate.
2. Decide the canonical host (apex vs `www`) and redirect the other.
3. Email DNS from §3 (SPF/DKIM/DMARC on the sending subdomain).
4. **Support mailbox** `support@<your-domain>` (or a shared inbox/helpdesk): create it and confirm it can **receive** mail from `.edu` addresses (send a test). It is shown to users in: Privacy §6/§8, Terms §10, the banned screen (appeal mail link), chat menu error text, and the public `/support` page. Apple and Google both require a working support contact. Assign an owner and a response target (see `docs/moderation-runbook.md` §2 and §8).
5. Consider a separate `safety@<your-domain>` alias routed to the same people for urgent reports; if you add it, update copy and `EXPO_PUBLIC_SUPPORT_EMAIL` accordingly (the app has exactly one configurable support address).
6. Set `EXPO_PUBLIC_SITE_URL` / `EXPO_PUBLIC_SUPPORT_EMAIL` and redeploy/rebuild.

---

## 7. Sentry (crash reporting)

✅ SDK `@sentry/react-native` (in `package.json`); initialised in `lib/monitoring.ts`, no-op when `EXPO_PUBLIC_SENTRY_DSN` is unset, disabled when `__DEV__`. `beforeSend` strips emails/JWTs, redacts keys like `content|body|message|text|email|token|prompt`, drops request headers/cookies/bodies; the only user context is the anonymous Supabase user id; `sendDefaultPii: false`, `tracesSampleRate: 0`.

1. Create a Sentry project (React Native), copy the DSN → `EXPO_PUBLIC_SENTRY_DSN` (Vercel + EAS).
2. In Sentry project settings enable **Prevent Storing of IP Addresses** and **Data Scrubbing**; set data retention to what your privacy policy says. (The code does not set IP handling; this is a Sentry-side control.)
3. **Native source maps / dSYMs:** add the Sentry Expo config plugin (`["@sentry/react-native/expo", { "organization": "<org>", "project": "<project>" }]`) to `app.json` `plugins`. **`app.json` plugins belong to the SDK-upgrade track, so coordinate; it is not added by default** so builds don't fail without a token. Add `SENTRY_AUTH_TOKEN` as an EAS secret.
4. **Web source maps (optional):** after `expo export --platform web`, `npx sentry-cli sourcemaps upload --org <org> --project <project> dist` with `SENTRY_AUTH_TOKEN`.
5. Verify in a **preview build**: trigger a test error, confirm it arrives **without** any email or message text.
6. Privacy follow-through: Sentry is a third-party processor. Disclose it in the Privacy Policy and store questionnaires (see `docs/assets/store-questionnaires.md`).

---

## 8. Push notification credentials

1. **EAS project:** `eas init` writes `extra.eas.projectId` into `app.json` (currently `YOUR_EAS_PROJECT_ID`). Push token registration is skipped while it's a placeholder (✅ `lib/notifications.ts`). If the project belongs to an org, set `expo.owner`; otherwise omit it. Do not guess either.
2. **iOS (APNs):** requires a paid Apple Developer account. `eas credentials` → iOS → Push Notifications → generate/upload an **APNs key** (EAS creates one automatically on the first `eas build` that needs it). Make sure the App ID has the Push Notifications capability.
3. **Android (FCM v1):** create a Firebase project; add an Android app whose package name equals `android.package`; download **`google-services.json`** and reference it from `app.json` as `android.googleServicesFile` (⚠️ `app.json` edits are owned by the SDK-upgrade track; coordinate; do not commit the file if your policy keeps it private – EAS supports uploading it as a file secret). Then create a Firebase **service account key** (FCM V1) and upload it: `eas credentials` → Android → *Google Service Account Key for Push Notifications (FCM V1)*.
4. **Server:** `pg_net` enabled + migration 007 applied (§1b, §1d).
5. **Permissions UX:** ✅ the app requests notification permission once the user is matched, not on launch.
6. Test on physical devices only (§11): push does not work on iOS Simulator; Android emulators need Google Play services.

---

## 9. EAS / native build configuration

You need an Expo account. (`package.json`, babel/metro, `eas.json` build settings and native plugins are owned by the SDK-upgrade track; this section only covers the fields you must fill.)

### 9a. `app.json` fields (human-supplied)

| Field | Value | Where |
|---|---|---|
| `expo.extra.eas.projectId` | UUID | `eas init` output / expo.dev project settings |
| `expo.owner` | Expo username/org | only if an org or different account owns the project |
| `expo.ios.bundleIdentifier` | reverse-DNS ID | must match developer.apple.com Identifier (currently placeholder `com.pennpal.app`) |
| `expo.android.package` | reverse-DNS ID | permanent once uploaded to Play (currently placeholder) |
| `expo.version` | user-facing version, e.g. `1.0.0` | |

If you change IDs also update `IOS_BUNDLE_ID` / `ANDROID_PACKAGE` in `lib/config.ts`. `ios.buildNumber` / `android.versionCode` are just starting points: `eas.json` `build.production.autoIncrement: true` bumps them remotely (✅ current `eas.json`).

✅ `ios.infoPlist.ITSAppUsesNonExemptEncryption: false` (HTTPS only) is set. The app declares no camera/photo/mic/location/contacts usage strings and requests none. If you add a permissioned module, add its usage string and update the Data safety / App Privacy answers.

### 9b. `eas.json` → `submit.production` (human-supplied, never commit secrets)

| Field | Value | Where |
|---|---|---|
| `ios.appleId` | Apple ID email (App Manager/Admin) | |
| `ios.ascAppId` | numeric App Store Connect app ID | App Store Connect → app → App Information → Apple ID (create the app record first) |
| `ios.appleTeamId` | 10-char Team ID | developer.apple.com → Membership details |
| `android.serviceAccountKeyPath` | `./google-service-account.json` | Play Console → API access (gitignored) |
| `android.track` | `production` currently | set to `internal` for the first uploads (then `production`). The **first Play upload must be done by hand** in Play Console before the API can submit |

### 9c. Build commands

```bash
eas build --platform ios --profile preview        # internal-distribution device build (§11)
eas build --platform android --profile preview    # APK/AAB per eas.json
eas build --platform all --profile production     # store builds
eas submit --platform ios --profile production --latest
eas submit --platform android --profile production --latest
```

---

## 10. Pre-store gate (before any store-bound build)

- [ ] §1: production Supabase on a paid plan, backups verified, migrations schema.sql + 001–014 applied in order, `pg_net` enabled, first admin set
- [ ] §2: Auth URLs set; **Confirm email ON**; templates set
- [ ] §3: custom SMTP verified with real `.edu` inboxes (SPF/DKIM/DMARC pass)
- [ ] §4: all env vars set in Vercel **and** EAS; no `TODO` strings in the web build
- [ ] §5–§6: domain live; public policy/support/deletion pages reachable logged-out; support mailbox receives mail
- [ ] §7–§8: Sentry DSN (optional) and push credentials (APNs key, FCM v1 + `google-services.json`) in place
- [ ] §9: real `projectId`, bundle ID/package decided and registered, `submit` fields filled
- [ ] Legal review of Privacy / Terms / Guidelines done and `lib/policyContent.ts` corrected (see store-questionnaires doc for known mismatches)
- [ ] Moderation staffing in place (`docs/moderation-runbook.md`)
- [ ] `npm install --legacy-peer-deps --ignore-scripts && npx tsc --noEmit && npx jest && npx expo export --platform web` all pass on the release commit

---

## 11. Device test plan (preview build; **do not skip**)

Build with `eas build --profile preview` for both platforms and install on **physical** devices (iOS needs the tester device registered / ad hoc profile). ⚠️ None of this has been run by the author: the redesign has only been exercised on the web export and in unit tests. Record device, OS version, build number and tester for each box.

**Setup:** two accounts (A, B), same graduation year, real `.edu` mailboxes, on two different devices (A: iPhone, B: Android is ideal).

**Account & matching**
- [ ] A signs up with `.edu` email → confirmation email arrives (check spam) → link opens the app/web callback → lands on waiting
- [ ] Non-`.edu` email is rejected with a friendly message
- [ ] B signs up (same grad year) → both matched within one 5-second poll; both get the "matched" push
- [ ] Onboarding cards show once

**Chat**
- [ ] Messages arrive in real time both ways; typing indicator works
- [ ] Message containing phone / email / @handle / URL is blocked with the identity warning
- [ ] Edit (within 5 min) and delete a message
- [ ] Sending a message containing a crisis phrase is **not blocked** and raises an open flag in admin → Safety (server-side). NOTE: `matchesCrisisLanguage()` exists in `lib/crisisDetect.ts` but is **not wired into the chat screen**, so the sender is *not* automatically shown the safety sheet; the sheet opens from the chat "Support" button (verify the label on device)
- [ ] Safety sheet: 988 dials; Crisis Text Line opens SMS to 741741

**Push (physical devices only)**
- [ ] Permission prompt appears after match (not at launch)
- [ ] Background the app on B; A sends → B receives a **generic** notification ("New message from your Penn Pal"), no message text, no identity
- [ ] Tapping the notification opens the chat
- [ ] Foreground (presence) suppresses the push; quiet hours respected; disabling push in Settings stops them
- [ ] Sign out then message again → no push to that device (token unregistered)

**Safety / moderation**
- [ ] Report conversation and report a single message → confirmation toast; the report appears in the admin Reports tab with evidence
- [ ] Block & rematch and Request rematch → both sides return to waiting; same pair is not re-matched
- [ ] Admin (your account): warn → user sees the warning notice; mute 24h → user can't send and sees the mute message; ban → user lands on banned screen with a working "Contact support" mail link; unban
- [ ] Crisis phrase from A appears in admin → Safety tab (open flag) with excerpt

**Account lifecycle**
- [ ] Forgot password → email → link opens the app (or web) → new password works; old one doesn't
- [ ] Change password; change email (`.edu` only, confirmation link)
- [ ] Download my data (share sheet on native) → file has own data only
- [ ] **Delete account** from Settings → signed out; partner returns to waiting and is re-matched when possible; sign-in with the deleted account fails; deleted user no longer in Authentication → Users
- [ ] Public deletion URL `/delete-account` loads on a phone browser

**Resilience**
- [ ] **Offline:** airplane mode → send 2 messages (queued/pending state) → reconnect → both delivered exactly once, in order
- [ ] Kill and relaunch the app mid-conversation → history intact, session retained
- [ ] **Rotation:** app is portrait-locked (`orientation: portrait`); confirm the UI doesn't break when the device rotates (iPad is not supported, `supportsTablet: false`)
- [ ] Poor network (throttled): error states show retry, no infinite spinner

**Look & accessibility**
- [ ] Dark and light: switch OS appearance while running, and Settings → Appearance (System/Light/Dark); no unreadable text, no white flash on launch
- [ ] **200% font** (iOS Settings → Display → Text Size/Larger Accessibility Sizes; Android → Font size + Display size at max): no clipped buttons, chat input still usable, policy pages scroll to the end
- [ ] **VoiceOver** (iOS) smoke test: sign in, open chat, send a message, open the chat menu, report flow, Settings – every control is announced with a sensible label; focus order logical; sheets trap focus
- [ ] **TalkBack** (Android) smoke test: same path
- [ ] Reduce Motion on: animations calm down
- [ ] Android: hard-shadow card layers render correctly on a low-end device; keyboard doesn't cover the chat input

**Monitoring**
- [ ] Force a test error → appears in Sentry with no PII
- [ ] Admin → Analytics screen loads after some activity

Sign-off: all boxes ticked on at least one iPhone and one Android phone, with defects logged.

---

## 12. TestFlight (iOS)

Prerequisites: Apple Developer Program membership; Identifier (bundle ID) registered with Push Notifications capability; App Store Connect app record created; `eas.json` submit fields filled (§9b).

1. `eas build --platform ios --profile production` (EAS manages certificates/profiles; sign in with your Apple ID when prompted).
2. `eas submit --platform ios --profile production --latest` (or upload via Transporter). Wait for **processing** to finish in App Store Connect → TestFlight (can take 10–60 min).
3. Answer the export-compliance question only if prompted (the plist key is set to non-exempt = false).
4. **Internal testing:** add App Store Connect users (up to 100); no review required; install via the TestFlight app. Re-run the §11 plan against this exact build.
5. **External testing:** create a group, add testers/public link; submit the build for **Beta App Review** (first build only is reviewed in depth; fill *Test Information* with the review notes and demo account from `docs/assets/store-questionnaires.md` §4). ⚠️ Review times vary.
6. Collect feedback and crash reports (TestFlight + Sentry) for at least a few days before store submission.

---

## 13. Google Play (internal → closed → production)

Prerequisites: Play Console developer account (one-time fee; ⚠️ verify current fee and **identity verification** requirements); app created; service account with release permissions (§9b); bundle = `android.package`.

1. `eas build --platform android --profile production` (produces an `.aab`).
2. **First upload manually** in Play Console (Testing → Internal testing → Create release → upload the AAB). Enroll in **Play App Signing** when asked. After that `eas submit` can upload via the API.
3. **Internal testing:** add testers by email (up to 100) and share the opt-in link. Re-run §11 on this build.
4. **Store listing + policy forms must be complete** before closed/production tracks: App content → Privacy policy URL, Ads declaration (none), App access (demo credentials), Content rating (IARC questionnaire), Target audience, Data safety, Data deletion URL/in-app path, Government apps, Financial features (none), News/health declarations as asked. Draft answers: `docs/assets/store-questionnaires.md`.
5. **Closed testing requirement – verify current rule.** For **newly created personal developer accounts**, Google has required running a **closed test with a minimum number of testers (it has been 12) opted in for a continuous minimum period (14 days)** before you can apply for production access. Organization accounts have historically been exempt. This is **verify current rule** material: check Play Console → Dashboard / "Production access" and Google's current "Test requirements for new personal developer accounts" help page. If it applies: recruit the testers now (they must stay opted in and use the app), create the closed track, and plan ≥ 14 days before launch.
6. **Production:** Production → Create release → promote the tested build → submit for review. Review time for a first submission can take days; do not plan a launch date inside that window. ⚠️ verify current timing.

---

## 14. Store metadata & submission

Copy lives in `docs/assets/` (`appstore-copy.md`, `googleplay-copy.md`, `screenshot-copy.md`, `landing-page-copy.md`, `support-policy-copy.md`); screenshots/graphics belong to the store-assets track. The finished screenshots live in the store-assets worker's artifacts and are regenerated by `scripts/store-screenshots` (PR #29); see §14d for sizes.

### 14a. Both stores
- Privacy Policy URL: `<SITE_URL>/privacy`; Support URL: `<SITE_URL>/support`; Marketing URL optional.
- **Account deletion** – required by both stores (in-app path + web URL): in-app Settings → Delete account (✅ `delete_my_account_full`); web URL `<SITE_URL>/delete-account` (Play "Data deletion" field). Apple requires the in-app path (guideline 5.1.1(v)).
- **Demo account for review** – the app needs a `.edu` email and a *partner*: see the App Review notes in `docs/assets/store-questionnaires.md` §4. Provide **two** pre-confirmed accounts, already matched, with a seeded conversation, and keep them alive (reviewers log in days later). ⚠️ This needs a `.edu` mailbox you control or an allow-list entry; do not invent one.
- Content rating and privacy questionnaires: `docs/assets/store-questionnaires.md` (**drafts**; a human must confirm each answer).
- Do **not** ship the dev gallery (`EXPO_PUBLIC_ENABLE_UI_GALLERY`) in production.

### 14d. Screenshot and graphic sizes (**verify current spec** – supplied by the store-assets worker, not checked against Apple/Google docs from this sandbox)

| Store | Asset | Size (px) | Status |
|---|---|---|---|
| Apple | iPhone 6.9" | 1320×2868 | Required |
| Apple | iPhone 6.1" | 1206×2622 | Required |
| Apple | iPhone 6.5" | 1284×2778 | Optional / accepted |
| Apple | iPad | — | Not needed (`supportsTablet: false`) |
| Google Play | Phone screenshots | 1080×1920 (raw captures 1080×2400) | Required (min. count per Play Console) |
| Google Play | Feature graphic | 1024×500 | Required |
| Google Play | App icon | 512×512 | Required |

The older 6.7" / 5.5" sizes are no longer the required set. Finished files are in the store-assets worker's artifacts; regenerate them with `scripts/store-screenshots` (PR #29) rather than hand-editing. Re-check the sizes in App Store Connect / Play Console at upload time.

### 14b. Apple App Store Connect
1. App Information: name, subtitle (≤ 30 chars), category, **Age Rating** questionnaire (UGC and unrestricted-web answers matter; see doc), Privacy Policy URL.
2. App Privacy ("nutrition labels"): fill from the draft.
3. Pricing & availability; content rights.
4. Version page: description, keywords, screenshots (see the size table in §14d; iPad not required because `supportsTablet: false`), support URL, review notes + demo credentials, contact info (a person who answers the phone/email).
5. Select the build; **Submit for Review**. Choose manual release to control launch timing.
6. **Guideline 1.2 (UGC)** checklist – be ready to point reviewers at each: terms/EULA with no-tolerance language (Terms §3, Guidelines), content filtering (identity filter + rate limits), report mechanism (chat menu → Report conversation / per message), block mechanism (chat menu → Block & rematch), published contact info (`/support`), and a commitment to act on reports within 24 hours (moderation runbook).

### 14c. Google Play Console
1. Store listing (short/full description, graphics, screenshots), category, contact details.
2. App content forms (see §13 step 4).
3. Closed testing complete (if required), then Production release, rollout percentage (start at e.g. 20% staged rollout), submit.
4. Google's User Generated Content policy expects: in-app reporting, blocking, moderation, and ToS prohibiting objectionable content – same evidence as Apple 1.2. ⚠️ verify current policy wording.

---

## 15. Post-launch monitoring (first 2 weeks, then weekly)

| Signal | Where | Threshold / action |
|---|---|---|
| Open reports | Admin → Reports | Acknowledge ≤ 24 h (promised in-app); imminent-risk per moderation runbook is much faster |
| Open safety flags | Admin → Safety | Review ≤ 4 h during staffed hours; see runbook |
| Waiting users without matches | Admin → Stats → waiting by year | Invite more users in that grad year / school |
| Signup vs match, retention | Admin → Analytics | Funnel/retention charts (013) |
| Auth email bounces/complaints | SMTP provider dashboard | Bounce > 2% or complaints > 0.1%: pause invites, investigate |
| Push failures | Supabase logs (`push … failed` warnings), Expo push receipts ⚠️ not collected by the app | Investigate credentials |
| Crashes | Sentry | Fix top issues; hotfix if crash-free sessions drop |
| DB size/CPU, backups | Supabase dashboard | Upgrade compute before saturation |
| Support inbox | `support@<your-domain>` | Reply within 2 business days (appeals, deletion help) |

There is **no automatic alerting** on new reports or safety flags in the code (no email/webhook/Slack integration; the Reports and Safety tabs show badge counts only when an admin opens the dashboard). Someone must check on a schedule (see runbook), or you must add alerting (e.g. a Supabase Database Webhook on `reports` / `safety_flags` inserts to Slack/email). That is a gap, not a feature.

---

## 16. Rollback

1. **Web:** Vercel → Deployments → promote the previous deployment (instant).
2. **iOS:** submit a fixed build (`eas build` + `eas submit`); expedited review can be requested for critical fixes; remove a build from sale only as last resort. TestFlight builds can be expired.
3. **Android:** halt a staged rollout in Play Console; upload a fixed AAB with a higher `versionCode`.
4. **OTA:** no EAS Update channel is configured in this repo; JS-only hotfixes need a store release unless you add `expo-updates` (⚠️ not set up).
5. **Database:** migrations are additive/idempotent; roll back by redeploying the previous client and, if a function change is the cause, restoring the old function definition from the previous migration file or a backup. Never restore a backup over live data without announcing downtime (it loses messages).
6. **Push kill switch:** `push_config` `enabled='false'` (§1d).
7. **Kill-switch for abuse:** `admin_set_matching_settings(strict := true, …)` (strict mode: allow-listed schools only) and `admin_set_domain_rule(...)` to block a domain.

---

## 17. What the human must supply (checklist of unknowns)

- Domain, support/safety mailbox, DMARC report mailbox, SMTP provider account
- Legal entity name, governing state, policy effective date, legal review sign-off
- Bundle ID / package name; Apple Team ID, Apple ID, App Store Connect app ID; Play service-account JSON; Firebase project + `google-services.json`; APNs key (via EAS)
- EAS project ID / owner; Expo account
- Sentry org/project/DSN/auth token (optional)
- Demo `.edu` mailboxes (or an allow-listed arrangement) for App Review and testers; real `.edu` mailboxes for testing
- Moderator roster and on-call schedule; the escalation contacts in the moderation runbook
- Current store rules marked **verify current rule**
