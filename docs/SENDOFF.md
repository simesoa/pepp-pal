# Penn Pal — Project Sendoff

**Last updated:** December 2026
**Branch:** `claude/penn-pal-mvp-0OISQ`
**Status:** Feature-complete for a pilot; the app has had the full Sunroom redesign (tracks 1–9, PRs #16–#24) and a security-hardening migration (014). The web build deploys to Vercel. **The native iOS/Android store launch has not happened yet**: nothing has been built with EAS, submitted, or tested on a physical device in any session that wrote these docs, and no real production Supabase project, domain, SMTP, store accounts or legal sign-off exist in the repo. The step-by-step path is `docs/release-checklist.md`; day-to-day safety operations are in `docs/moderation-runbook.md`; draft store questionnaires are in `docs/assets/store-questionnaires.md`. The former web-registration bug is treated as *mitigated, not re-verified* (see §8).

This document is the single starting point for anyone picking up this project — a future developer, a future AI session, or future you.

---

## 1. What Penn Pal Is

A mobile-first app that pairs each college student with **one anonymous classmate** from their graduation year. No feed, no profiles, no followers — one private 1:1 chat for the whole college journey.

- Sign up with a `.edu` email → pick graduation year → get matched with one waiting classmate
- Chat is anonymous; an identity filter blocks messages containing phones, emails, social handles, URLs, and name disclosures
- Safety: one-tap report, block-and-rematch, crisis resources (988 / Crisis Text Line), 14-day inactive-pair banner
- Admin dashboard for reports, user bans, and pilot stats

## 2. Tech Stack

| Layer | Choice |
|---|---|
| App framework | Expo SDK 58 / React Native 0.88 / Expo Router 58 (file-based routes) |
| Styling | NativeWind v4 (Tailwind) with the **Sunroom** design system: semantic tokens as CSS variables, light + dark + system (§19) |
| Backend | Supabase — Auth, Postgres + RLS, Realtime, RPCs |
| Web hosting | Vercel (static export via `expo export --platform web`) |
| Native builds | EAS Build (`eas.json` — dev/preview/production profiles) |
| Language | TypeScript throughout |

## 3. Repository Map

```
app/
  (auth)/        welcome, login, signup
  (app)/         status (router), waiting, chat, settings, banned, policy/{privacy,terms,guidelines}
  (admin)/       dashboard (stats/reports/users tabs), report/[id]
  auth/callback  web email-confirmation landing page
  (dev)/         ui-gallery (dev-only component gallery; redirects home in production)
  _layout.tsx    root: theme/toast/confirm providers, fonts + splash, auth redirect, banned-user lockout, admin group
components/
  ui/            design-system primitives (Button, Input, Card, Sheet, Banner, Toast, ListRow, Tabs, Chip, …) — see §19
  admin/         admin-only chrome and tabs
  …              feature components (ChatMenuModal, StarterPrompts, ErrorState, …)
locales/en.json  every user-visible string, by screen namespace (§19)
context/         AuthContext (session, isBanned, isAdmin, refreshProfile)
hooks/           useChat (messages, optimistic send, typing), useMatchStatus (5s polling)
lib/             supabase client, identityFilter, starterPrompts, analytics, theme/ (tokens, ThemeProvider), i18n, fonts, format
supabase/
  schema.sql             base schema — run FIRST
  migrations/001–014     beta → security fixes (full ordered list in §4) — run IN ORDER
  seed.sql               QA test data (6 scenarios, fixed UUIDs) — never on prod
  functions/             match-user, delete-account Edge Functions (see §6)
docs/
  qa-testing.md          12 manual test suites
  release-checklist.md   ordered native + web launch runbook (Supabase, SMTP, env, push, device test plan, TestFlight/Play)
  moderation-runbook.md  who reviews reports/safety flags, response targets, escalation, templates
  assets/store-questionnaires.md  DRAFT Apple/Google privacy + rating answers and review notes
  assets/                App Store / Play Store / screenshot / landing / policy copy
```

## 4. Supabase Setup (required, in order)

Project ref in use during development: `oifcgldvfpyqwxuptyix`.

1. **SQL Editor — run in this exact order:**
   1. `supabase/schema.sql` — users, pairs, messages, RLS, `match_user()`, `get_my_status()`
   2. `migrations/001_beta.sql` — reports, blocks, `is_banned`, `pairs.active`, rematch + delete functions
   3. `migrations/002_pilot.sql` — `is_admin`, `assert_admin()`, admin RPCs
   4. `migrations/003_analytics.sql` — `analytics_events`, `log_event()`, `admin_get_pilot_stats()`
   5. `migrations/004_web_rpc.sql` — `register_and_match()` (replaces the match-user Edge Function for web)
   6. `migrations/005_delete_account_rpc.sql` — `delete_my_account_full()` (replaces the delete-account Edge Function for web; authenticated-only)
   7. `migrations/006_registration_recovery.sql` — orphaned-auth-user backfill, `register_from_metadata()`
   8. `migrations/007_push_notifications.sql` — push tokens/prefs + triggers (enable the `pg_net` extension first)
   9. `migrations/008_reveal.sql` — graduation reveal (§17)
   10. `migrations/009_chat.sql` — chat polish: edit/delete, unread, read receipts (§16)
   11. `migrations/010_moderation.sql` — rate limits, crisis flags, report evidence, admin actions (§12)
   12. `migrations/011_matching_edu.sql` — .edu verification, match prefs, stale-pair re-matching (§18)
   13. `migrations/012_account.sql` — onboarding flag, data export (§15)
   14. `migrations/013_admin_analytics.sql` — admin analytics RPCs (§10b)
   15. `migrations/014_security_fixes.sql` — **security hardening**: no client UPDATE on `public.users` (privilege escalation), EXECUTE sweep on every function, match exclusions (blocks / previous partners), own-token-only push unregister, audit-logged admin settings, edit_message mute/rate-limit/crisis checks. Idempotent and safe on a live database.
   16. `migrations/015_launch_gaps.sql` — 18+ confirmation, moderation alerts, retention settings/purge, report resolved_at
   17. `migrations/016_content_safety.sql` — layered content safety: rule scanner, categories, **server blocking OFF by default (monitor mode)**, optional external provider (OFF)
   18. `migrations/017_identity_pseudonyms.sql` — generated aliases + optional school visibility (`get_partner_card`)
   19. `migrations/018_graduation.sql` — graduation journey summary + one generic reminder push
   20. `migrations/019_trust_safety.sql` — terms acceptance record, **staff roles (`assert_role`)**, ban-evasion hash/flags, appeals, school waitlist/launch gating
   21. `migrations/020_support_pause_matching.sql` — in-app support queue (support_requests/messages, canned replies, admin queue at `/(admin)/support-queue`), take-a-break pause mode (pause_me/resume_me; paused pairs are never stale), soft matching preferences (tie-break only; admin max wait `matching_settings.soft_pref_max_wait_hours`), rematch waitlist. Redefines `match_user`, `get_my_pair_staleness`, `auto_rematch_inactive`, `send_push_to_user` — merge if other migrations touch them.
   22. `migrations/021_research_surveys.sql` — analytics/research consent, check-ins, surveys (redefines `log_event` to honour analytics consent)
   23. `migrations/022_perf_indexes.sql` — load-test indexes, rate-limit purge, `match_user` concurrency fix (**superseded by 024's merged definition**)
   24. `migrations/023_campus_resources_care.sql` — campus resources + "worried about your Pal" care alerts
   25. `migrations/024_integration_fixes.sql` — **merged `match_user` (014 + 020 + 022), moderator/analyst roles for RPCs added after 019, full `export_my_data`**. Run it LAST; 015–023 were written in isolation and 022 silently dropped 020's pause/soft-preference logic.
   Every file is idempotent: re-running the whole sequence is safe. Test it with `supabase/tests/run.sh` (needs a local Postgres; see the header of that script).

2. **Authentication → URL Configuration:**
   - Site URL: `https://<your-vercel-domain>`
   - Redirect URLs: `https://<your-vercel-domain>/auth/callback` **and** `https://<your-vercel-domain>/auth/reset-password` (required for "Forgot password?"); for native also add `pennpal://auth/reset-password`

3. **Authentication → Providers → Email:**
   - On a **dev** project you may turn "Confirm email" OFF for faster testing. **Production must have it ON** (it is the only proof of `.edu` ownership), together with custom SMTP: see `docs/release-checklist.md` §2–§3.

4. **Make yourself admin:** `update public.users set is_admin = true where email = '<you>';`

## 5. Vercel Setup

Already configured in the repo:

- `vercel.json` — install: `npm install --legacy-peer-deps --ignore-scripts`; build: `npx expo export --platform web`; output `dist/`; SPA rewrite of all paths to `/index.html`
- `.npmrc` — `legacy-peer-deps` + `ignore-scripts` baked in
- `package.json` — `build` script + Node ≥18 engine

Required environment variables (Project → Settings → Environment Variables):

```
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon key>
```

A blank white page after deploy almost always means these are missing — the Supabase client throws at startup.

### Build errors already fixed (don't re-introduce)

| Symptom | Cause | Fix (committed) |
|---|---|---|
| `ETARGET @types/react-native@~0.74.0` | Package abandoned; RN 0.74 ships own types | Removed from devDependencies |
| `install exited with 1` (no detail) | Peer-dep conflicts + native postinstall scripts | `--legacy-peer-deps --ignore-scripts` |
| `react-native-web` missing | Required for web export | Added `~0.19.10` |
| Babel `.plugins is not a valid Plugin property` | `nativewind/babel` is a v2 API | Removed; v4 uses the Metro transformer only |
| Parse error in `starterPrompts.ts` | Apostrophes inside single-quoted strings | Switched to double quotes |

## 6. The Edge Function Situation (important design note)

The original design used two Supabase Edge Functions (`supabase/functions/`): `match-user` (profile row + matching after signup) and `delete-account` (JWT check, `delete_my_account()`, delete auth user). **Both are now optional and are not needed for launch.** Verified by grep: the only `supabase.functions.invoke` in the app is the `delete-account` fallback in `app/(app)/settings.tsx`, used only if the `delete_my_account_full` RPC is missing; sign-up on **both web and native** calls the `register_and_match` RPC (migration 004). With migrations 004 and 005 applied you do not deploy either function. (After migration 014 `delete_my_account()` is granted to `service_role` only, which is what the function uses, so it would still work if deployed.) `docs/release-checklist.md` §1c has the decision.

**Account deletion** no longer needs the Edge Function on web: Settings → Delete account calls the `delete_my_account_full()` RPC (migration 005), which wraps `delete_my_account()` and removes the `auth.users` row. `settings.tsx` falls back to the `delete-account` Edge Function only if the RPC is missing (PGRST202). If neither migration 005 is run nor the function deployed, deletion fails.

What deletion does to the other user and to data: the partner is set to `waiting` with `pair_id = null` and an immediate re-match is attempted. Deleting `auth.users` cascades to `public.users`, then to `pairs`, `messages`, `reports` and `blocks` (all FKs are `on delete cascade`), so the whole conversation and any reports in it are deleted for **both** users — messages are not retained anonymised. `analytics_events.user_id` is set null. If moderation needs to retain reports/messages, change those FKs before launch.

## 7. How the Core Flow Works Now (web)

1. **Signup** (`app/(auth)/signup.tsx`): `supabase.auth.signUp()` → grad year + prompt saved to AsyncStorage (`@pennpal:pending_grad_year`) → `register_and_match` RPC attempted. If email confirmation is on, this RPC fails silently (no session yet) — that's expected; recovery happens in step 3.
2. **Email confirmation** lands on `/auth/callback`, which waits for `onAuthStateChange` (the client has `detectSessionInUrl: true` on web) and routes to `/status`.
3. **Status screen** (`app/(app)/status.tsx`) is the self-healing router: fetches the user row with `maybeSingle()`. If the row is **missing**, it re-runs `register_and_match` with the saved grad year; if the RPC itself fails (migration 004 not run), it falls back to a direct `users` upsert. Then routes to `/waiting` or `/chat`.
4. **Waiting** polls status every 5s (`useMatchStatus`); on match, routes to chat.
5. **Matching** is `match_user()` in Postgres — FIFO by `created_at`, same `grad_year`, `FOR UPDATE SKIP LOCKED` to prevent races.

## 8. Known Issues & Risks (replaces the old web-registration "open issue")

**Web registration ("No connection — Could not reach the server" after sign-in).** Reported on an April 2026 web deployment. Root cause was most likely auth users created before the self-healing fixes (no `public.users` row, no saved grad year). Since then the code gained: the self-healing `status.tsx` (re-runs `register_and_match`, direct-insert fallback), `register_from_metadata()` (migration 006, recovers from the grad year stored in auth metadata, across devices), and an SQL test harness (`supabase/tests/`). **Status: mitigated in code; not re-confirmed on a live deployment by anyone who wrote this doc.** If you see it: check the Vercel env vars, that migrations ran in order, `select proname from pg_proc where proname in ('register_and_match','register_from_metadata')`, and delete stale test users in Authentication → Users.

**Real, current risks before store launch (none of these are code bugs that tests catch):**
1. **Nothing has been run on a device.** The Sunroom redesign, push, deep links, offline outbox, dynamic type and screen readers have been exercised only via the web export and unit tests. Run the device plan (`docs/release-checklist.md` §11).
2. **Migration 014 ordering.** It removes client `UPDATE` on `users` and revokes function grants; deploy the current client first on a database with users (`release-checklist.md` §1a).
3. **`.edu` ownership is only as strong as email confirmation.** The DB checks the domain *string*. Confirm-email must be ON in production and custom SMTP must deliver to real `.edu` inboxes (many schools quarantine shared-sender mail): `release-checklist.md` §3.
4. **Privacy Policy text does not match the code** (deletion/retention, Sentry, push tokens, analytics, crisis scanning): details and fixes in `docs/assets/store-questionnaires.md` §5. Legal review is still outstanding.
5. **No moderator alerting.** New reports and safety flags are only visible when an admin opens the dashboard; the app promises review within 24 h. Staff to `docs/moderation-runbook.md` or add webhooks.
6. **Client crisis matcher is not wired up.** `lib/crisisDetect.ts` (`matchesCrisisLanguage`) is re-exported from `lib/moderation.ts` but no screen calls it; only the server-side flag (`safety_flags`) works, and the safety sheet opens from the chat "Support" button. (Failed sends already use `mapModerationError` in `hooks/useChat.ts`.)
7. **No automated retention/purge** for reports, evidence, safety flags or analytics events; no legal-hold procedure.
8. **Account-deletion data semantics**: deleting an account deletes the whole conversation for **both** users (reports/evidence survive, ids nulled). The Privacy Policy currently says otherwise.
9. **No age verification** beyond a `.edu` address; only an under-13 statement exists in the Privacy Policy.
10. **Placeholders still in the repo:** `YOUR_EAS_PROJECT_ID`, `YOUR_APPLE_ID`, `YOUR_APPLE_TEAM_ID`, `com.pennpal.app`, `TODO…` launch config defaults, 64px placeholder icon/splash art.
11. **No OTA/update channel** (`expo-updates` is not configured), so JS fixes need a store release; **no CI is active** until `ci/ci.yml.template` is copied to `.github/workflows/ci.yml` by someone with `workflows` permission.
12. Matching is FIFO within graduation year (and optional same-school); small pilots will leave users waiting, and the English-only identity filter / crisis list do not cover other languages.

## 9. Testing Two-User Matching

Matching needs two accounts with the **same graduation year**. Use a normal window + an incognito window (separate storage), sign up both with the same year, and they'll pair within one 5-second poll. Seed data (`supabase/seed.sql`) covers the other scenarios — matched pair with history, inactive pair, banned user, open report — but is for a dev project only.

## 10. What's Done vs. Not Done

**Done and committed (verified in the repo):**
- Full app: sign-up/login/password reset/change email, `.edu` checks + matching (FIFO, grad year, optional same-school, block/previous-partner exclusion), realtime chat (typing, optimistic sends, offline outbox, edit/delete, unread, opt-in read receipts), identity filter (client + SQL), report (conversation/message) / block / rematch, graduation reveal, onboarding, data export, account deletion, settings, policy screens, banned lockout, starter prompts
- Moderation back end and admin UI: rate limits, mute, warn (fixed text), close/delete conversation, ban/unban, report evidence snapshots, crisis-phrase flags + Safety tab, audit log, pilot stats and analytics screens (migrations 010, 013)
- Push notifications code + server triggers (migration 007, `hooks/useNotifications.ts`, mounted `NotificationSettings`); generic payloads
- Sunroom redesign of every screen, light/dark/system theme, i18n scaffold (`locales/en.json`), accessibility guard tests (PRs #16–#24; #24 "Track 9 cleanup" may still be open, check)
- Security hardening migration 014 and a SQL regression suite (`supabase/tests/run.sh`)
- Sentry integration (no-op without DSN), fire-and-forget first-party analytics (13 events)
- Web build on Vercel (`vercel.json`); public routes `/privacy /terms /guidelines /support /delete-account` render logged-out (the `(public)` auth-guard change is **already merged** in `app/_layout.tsx`)
- Launch copy in `docs/assets/`; launch runbook, moderation runbook and draft store questionnaires (this doc set)
- `lib/config.ts` is the single source for support email, site URL, legal entity/state, policy date and bundle IDs (`EXPO_PUBLIC_SUPPORT_EMAIL`, `_SITE_URL`, `_LEGAL_ENTITY`, `_LEGAL_STATE`, `_POLICY_DATE`); placeholders default to `TODO…` strings and warn in dev

**Not done / needs the human (nothing below is blocked by code):**
- **Accounts & infrastructure:** production Supabase (paid plan, backups, region) with migrations `schema.sql` + 001–014 applied; custom SMTP with SPF/DKIM/DMARC verified against real `.edu` inboxes; Confirm-email ON; Auth URL configuration; domain + support mailbox; Vercel env vars; Sentry project (optional); first admin
- **Native:** EAS project (`eas init`), real bundle ID/package, Apple Developer + Play Console accounts, APNs key, FCM v1 + `google-services.json`, `submit` fields (`docs/release-checklist.md` §9), `eas build` preview + production, TestFlight and Play internal/closed testing (Google's closed-test requirement for newer personal accounts: **verify current rule**), store submission. SDK upgrade, deep-link/auth-redirect work and store graphics are handled by separate tracks; check their PRs.
- **Verification that has never happened:** the device test plan; push on real devices; email deliverability; running migrations against a live project; Edge-function-free account deletion in production
- **Legal/policy:** counsel review and correction of `lib/policyContent.ts`; real legal entity/state/date (`EXPO_PUBLIC_*`); retention periods; minimum age; store questionnaire sign-off
- **Operations:** moderator roster/on-call, campus resource lists, escalation contacts, alerting (optional webhooks), appeals process (`docs/moderation-runbook.md`)
- **Product gaps:** wire `matchesCrisisLanguage` into chat if desired; a second language and its identity-filter patterns; replace placeholder icon/splash art; EAS Update/OTA if wanted; CI workflow copy

## 10b. Observability & Admin Analytics

- **Crash reporting:** `lib/monitoring.ts` (Sentry via `@sentry/react-native`), initialised at module scope in `app/_layout.tsx` and wrapped by `components/AppErrorBoundary.tsx`. No-op without `EXPO_PUBLIC_SENTRY_DSN`. `beforeSend` scrubs emails, tokens, message bodies and request data; user context = anonymous user id only. Use `captureError(error, 'context')` or `reportSupabaseError(result, 'context')` in error paths. Setup/source maps: `docs/release-checklist.md` §7.
- **Admin analytics:** `app/(admin)/analytics.tsx` (linked from the admin header) reads `admin_analytics_daily/retention/funnel/summary` from `supabase/migrations/013_admin_analytics.sql` (admin-only, aggregates only, UTC days, max 366-day range). Charts are plain Views (react-native-svg isn't installed). CSV export via `lib/csvExport.ts` (web download / native share sheet). Metric definitions are in the SQL comments (e.g. retained = sent a message 7–14 / 30–37 days after signup).
- **Human steps:** run migration 013 in the SQL editor; create a Sentry project and set `EXPO_PUBLIC_SENTRY_DSN` (`.env`, Vercel, EAS); run `npm install`; optionally add the Sentry Expo plugin + `SENTRY_AUTH_TOKEN` for source maps.

## 11. Session History (git log tells the story)

| Commit / PR | Milestone |
|---|---|
| `36b6de1` | MVP — full Expo + Supabase implementation |
| `ae57584` | Beta — report/block/rematch, settings, policies, identity filter v2 |
| `15c206b` | Pilot — admin dashboard, starter prompts, banned users, QA suite |
| `7f54346` | Launch-ready — analytics, pilot stats, error polish, release checklist |
| `97677df` | Launch asset pack — all store/landing/policy copy |
| `2026260`–`8dd3a99` | Vercel web deployment + five build fixes |
| `ed36d04`–`b58b71d` | Web auth flow: URL session detection, RPC replacing Edge Function, self-healing registration |
| PRs #1–#4 (Nov 2026) | Feature tracks merged: chat polish (009), reveal (008), push (007), moderation (010), matching/.edu (011), account/onboarding (012), admin analytics + Sentry (013), CI/tests |
| `1661f8e`, `e3bc3e7`, `defa298` | Integration fixes (trigger collision, register rate limit wired, NotificationSettings mounted in Settings) |
| `1be6896`, `2e706ee` | SQL test harness; **migration 014 security fixes** |
| PRs #16–#23 (Dec 2026) | Sunroom redesign tracks: foundation, auth entry/recovery, status/waiting/banned, chat, safety modals, settings/policy/public, reveal/onboarding, admin |
| PR #24 (`ao/04b62756`) | Track 9 cleanup: legacy palette removed, system theme default, shared UI consolidation, i18n/a11y guards. May be open or merged, check |
| Native-launch prep (Dec 2026) | Parallel tracks: SDK upgrade, native deep links/auth, store assets, and docs (this runbook set). See their PRs |

## 12. Moderation & Safety (migration 010)

Run `supabase/migrations/010_moderation.sql` (after 001–006; idempotent). Highlights:

- **Rate limits** (`rate_limit_events`, `enforce_rate_limit()`): messages 20/min + 200/hr via a BEFORE INSERT trigger on `messages`; reports 5/hr + 15/day inside `report_conversation`; `check_rate_limit('register')` (10/hr, 30/day) is called at the top of `register_and_match` (wired in migration 011 during integration). Errors: SQLSTATE `PP429`, message `rate_limited:<action>:<secs>`.
- **Mute**: `users.muted_until`; enforced in the same trigger (`PP403`, `muted_until:<iso>`).
- **Crisis flags**: `detect_crisis_text()` (conservative phrase list, mirrored in `lib/crisisDetect.ts`) → `safety_flags` (admin-only via RPC). Never blocks or notifies the partner. Admin "Safety" tab.
- **Report retention**: `reports` FKs are now `ON DELETE SET NULL`; `report_evidence` stores a pseudonymous snapshot (last 50 messages). `delete_my_account_full()` is unchanged and still works; reports and evidence survive deletion (reporter/reported ids become null). Direct inserts on `reports` are no longer allowed — use `report_conversation(p_pair_id, p_reason, p_message_id default null)`.
- **Admin actions** (all call `assert_admin()` and write `admin_actions`): ban/unban, warn, mute/unmute, close and delete conversation (`admin_close_pair`, `admin_delete_pair`; no immediate rematch, so the same two aren't re-paired), `admin_get_audit_log`.
- **Client**: `lib/moderation.ts` (`mapModerationError`, `reportConversation`, `getMyMuteUntil`, warnings), `lib/crisisDetect.ts` (`matchesCrisisLanguage`), `components/WarningNotice.tsx` (mounted in `app/(app)/_layout.tsx`).
- **Integration status**: `useChat` already maps failed sends with `mapModerationError`; reports go through the `report_conversation` RPC (`ChatMenuModal`, `ReportMessageModal`). **Still not wired:** opening `SafetyModal` when `matchesCrisisLanguage(text)` matches the sender's own message. Operating procedure for flags/reports: `docs/moderation-runbook.md`.

---

*Questions the docs don't answer are probably answered by the code — it's small, typed, and commented where it needs to be. Start at `app/_layout.tsx` and follow the routes.*

## 13. CI & Automated Tests

- **Install**: `npm install --legacy-peer-deps --ignore-scripts` (same as `vercel.json`; also set in `.npmrc`). `package-lock.json` is now committed so installs are reproducible — a floating caret range resolving to an unpublished/yanked tarball was the likely cause of sandbox registry 404s. If it recurs, delete `node_modules` and `package-lock.json`, reinstall, and commit.
- **Scripts**: `npm test` (jest-expo, tests in `tests/`), `npm run typecheck` (`tsc --noEmit`; `supabase/functions` is excluded because it is Deno code; `nativewind-env.d.ts` provides `className` types).
- **CI**: `ci/ci.yml.template` (copy to `.github/workflows/ci.yml` — the AO push token lacks `workflows` permission) runs install → typecheck → lint (skipped until an ESLint config exists) → jest → `expo export --platform web` on PRs and pushes to `claude/penn-pal-mvp-0OISQ`.
- **identityFilter fixes found by tests**: "I am/I'm Jane Doe" never matched (broken `\b`); keywords matched inside words ("snapshot"); spelled-out digits, letter-spaced / leetspeak platform names, `linktr.ee`-style TLDs, "dot com", and unicode lookalikes/zero-width chars/fullwidth forms bypassed it. Input is now NFKC + homoglyph normalised first.
- **starterPrompts**: seeds produced the same ordering (hash shifted all ids equally); added an avalanche step.
- **Test suites** (`tests/`): `lib/` (identity filter, registration, password reset, starter prompts, dev-flag guard), `theme/` (tokens + WCAG contrast for light and dark, `global.css` drift check, ThemeProvider/useTheme persistence), `ui/` (primitives), `i18n/` (every translation key used in `app/`/`components/`/`lib/`/`hooks/` exists in `locales/en.json`), `a11y/` (static lint: every Pressable/Touchable/TextInput/Switch has role + label, Pressables declare a 44pt target).
- **Manual**: `supabase/tests/sanity.sql` (read-only SQL checks). Optionally make the CI check required in GitHub branch protection.

---

## 14. Push Notifications (native)

- **Client:** `lib/notifications.ts`, `hooks/useNotifications.ts` (mounted in `app/(app)/_layout.tsx`), `components/NotificationSettings.tsx` (mounted in Settings). Web is a no-op.
- **Server:** `migrations/007_push_notifications.sql` — `push_tokens`, `push_prefs` (enabled, quiet hours, presence), `push_config` (private), triggers on `messages` insert and `pairs` insert that POST to the Expo push API via `pg_net`. No Edge Function.
- **Setup:** enable the `pg_net` extension, run 007, configure EAS push credentials (see `docs/release-checklist.md` §8). Optional `push_config` keys: `expo_access_token`, `enabled` (`'false'` = kill switch).
- **Anonymity:** payloads are generic and carry only `{type}`; clients can only read their own token/prefs.
- Permission is requested once the user is matched. Messages are suppressed if the recipient was active in the last 2 min, and throttled to 1/min.

## 15. Account management & onboarding (migration 012)

- **Migration 012** (`supabase/migrations/012_account.sql`): `users.onboarding_completed`, `complete_onboarding()` RPC, `export_my_data()` RPC. Run in the SQL editor after 004/005.
- **Settings** (`app/(app)/settings.tsx`, helpers in `lib/account.ts`): change password (re-auths with current password; same 8-char rule as signup via `validateNewPassword`), change email (`.edu` only, Supabase confirmation link, pending state from `user.new_email`), Download my data, "How Penn Pal works" replay. `NotificationSettings` is mounted in Settings.
- **Data export rationale (GDPR Art. 15/20, CCPA right to know/portability):** users can obtain a machine-readable copy of their own data. It includes profile, messages *they sent*, reports they filed, block timestamps and analytics events. It deliberately excludes the partner's messages, ids and `blocked_user_id` so the export cannot de-anonymise anyone. Native needs `expo-file-system` + `expo-sharing` (added to package.json; requires a new native build).
- **Onboarding** (`app/(app)/onboarding.tsx`): 4 cards. Gate is `hooks/useOnboardingGate.ts`, called from `app/(app)/_layout.tsx` (status.tsx is untouched): on first entry to status/waiting/chat it checks the local flag (`@pennpal:onboarding_completed:<uid>`), then the DB column, and redirects once. It fails open on any error. Existing users will see onboarding once after migration 012.


## 16. Chat Polish (migration 009)

- **Run** `supabase/migrations/009_chat.sql` (idempotent). Adds `messages.client_id/edited_at/deleted_at`, `identity_filter_blocked()` (SQL port of `lib/identityFilter.ts` — keep in sync), RPCs `edit_message`, `delete_message`, `mark_read`, `get_unread_count`, `set_read_receipts`, `get_read_state`, table `pair_reads`, and `users.read_receipts_enabled` (default off).
- `hooks/useChat.ts`: paginated history (30/page), realtime reconnect with backoff + backfill, persisted offline outbox (`lib/chatOutbox.ts`, AsyncStorage, deduped by `client_id`), edit/delete, read receipts. Shared types in `types/chat.ts`.
- `hooks/useUnread.ts`: `useUnread()` → `{count, refresh}` for badges on other screens.
- Edits/deletes happen only via RPCs (no UPDATE/DELETE RLS policies on `messages`). Edit window is 5 min (`EDIT_WINDOW_MS` ⇄ SQL).
- Receipts shown only when both users opted in; partner's read time is returned only by `get_read_state`.
- Per-message report: `MessageBubble.onReportMessage(id)`; default `ReportMessageModal` calls `report_conversation` with reason `[msg:<id>] …`. `components/ReadReceiptsModal.tsx` can also be embedded in Settings.

## 17. Graduation Reveal (migration 008)

Product defaults:
- Reveal becomes **available** for a pair on **May 1 of the later of the two users' `grad_year`**, while the pair is active.
- **Mutual opt-in**: each user opts in independently and chooses what to share — first name (required) and an optional free-text contact email/handle. The identity filter is not applied inside the reveal flow.
- Nothing is returned about the partner until both have opted in. Before the caller opts in, status reveals nothing about the partner; after, only "waiting".
- Users can edit or withdraw until both have opted in; after that it is final.
- Once both opted in, the chat client skips the identity filter **for that pair only** (`filter_relaxed`; the filter is client-side, so no server change).

Pieces: `supabase/migrations/008_reveal.sql` (`pair_reveals` table, RLS with no policies, RPCs `get_reveal_status`, `request_reveal`, `withdraw_reveal`, `confirm_reveal`), `hooks/useRevealStatus.ts`, `components/RevealBanner.tsx` (mounted in chat), `app/(app)/reveal.tsx`, chat menu entry, `reveal` analytics event (`properties.action`: opt_in / withdraw / confirm). `confirm_reveal` just records that the user has seen the completed reveal (hides the banner). Seed scenario 7 has a reveal-eligible pair. QA: section 18 in `docs/qa-testing.md`.



---

## 18. Matching & .edu Verification (migration 011)

- **Domain rules** (`email_domain_problem()`): must be `*.edu`, not in `email_domain_blocklist`; if `matching_settings.strict_domain_mode` is on, must also be in `email_domain_allowlist`. Enforced in `register_and_match()` and a `users` insert trigger (covers the direct-insert fallback); mirrored in `lib/registration.ts` (`localEmailProblem`, `checkEmailAllowed`) with friendly errors. Keep `BLOCKED_EDU_DOMAINS` in sync with the DB seed.
- `users.school_domain` (derived from email by trigger, e.g. `cs.upenn.edu` → `upenn.edu`) and `users.match_prefs` (`{"same_school_only": bool}`, default off). `match_user()` keeps FIFO + `SKIP LOCKED` and applies both users' preferences. School is never returned to partners.
- **Admin**: `admin_set_matching_settings(strict, auto_rematch, stale_days)`, `admin_set_domain_rule(domain, 'allow'|'block', remove, note)`, `admin_get_matching_settings()`. No UI yet — use SQL / RPC.
- **Stale pairs** (default 30 days with no messages from either side): `status.tsx` offers **Find a new Penn Pal** via `rematch_if_stale()` (explicit consent). Cron path `auto_rematch_inactive()` is a no-op until `auto_rematch_enabled = true`. Schedule with pg_cron (commands at the bottom of the migration).
- **Wait estimate**: `get_wait_estimate()` returns only a bucket (`imminent|short|medium|long`), shown on `waiting.tsx` with a "Same school only" toggle.
- Note: the existing 14-day banner in `chat.tsx` is unchanged (it is a soft nudge); the 30-day threshold governs re-pairing.

## 19. Design System, Theme, i18n & Accessibility (Sunroom)

Full guide: [`docs/design-system.md`](design-system.md). Summary:

- **Look:** "Sunroom" — butter/lilac/mint stickers, chunky 2.5px outlines, hard offset shadows, Bricolage Grotesque (display) + Nunito (body). Safety and admin surfaces use the calmer flat variants (`Card variant="flat"`, `Panel`, `ActionButton`).
- **Tokens:** `lib/theme/tokens.js` is the single source; `tailwind.config.js` exposes them as semantic classes (`bg-surface`, `text-primary`, `border-line`, …) backed by CSS variables, and `global.css` mirrors them for the web first paint. The legacy `penn-*` palette is gone. No hex literals in `app/` or `components/` (the only palette consumers are `useTheme().colors` and `AppErrorBoundary`, which sits above the provider).
- **Theme:** `ThemeProvider`/`useTheme()` — `system` (default) | `light` | `dark`, persisted in AsyncStorage (`pp.theme`), changed in Settings → Appearance. `app.json` has `userInterfaceStyle: automatic`.
- **Fonts:** four `.ttf` files via `lib/fonts.ts`; the splash hides when auth is resolved and fonts are loaded/failed/2.5s elapsed; the tree never waits on fonts.
- **i18n:** `lib/i18n.ts` (i18n-js + expo-localization) with typed keys from `locales/en.json`; every screen's strings are extracted. To add a language: copy `locales/en.json` to `locales/<code>.json`, register it in `lib/i18n.ts` (`SUPPORTED_LOCALES`, constructor). `lib/identityFilter.ts` patterns are English-specific and need their own set per language.
- **Accessibility:** WCAG AA contrast enforced by `tests/theme/tokens.test.ts`; 44pt targets; labelled inputs; reduced-motion honoured via `useReducedMotion()`; dynamic type allowed (capped at 2x); `useConfirm()`/`useToast()` replace `Alert.alert`.
- **Dev gallery:** `/ui-gallery` in dev builds; production redirects home unless `EXPO_PUBLIC_ENABLE_UI_GALLERY=1` (don't set it on the production Vercel project).
- **Unverified on devices:** the redesign has been exercised on the web export (light/dark, 100% and 200% zoom) and unit tests only; run through iOS/Android (VoiceOver/TalkBack, Dynamic Type, Android hard-shadow layers, keyboard handling in chat) before launch.
