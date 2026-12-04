# Penn Pal – Pilot Release Checklist

`{{SITE_URL}}`, `{{SUPPORT_EMAIL}}` etc. below refer to the values in `lib/config.ts` / your `EXPO_PUBLIC_*` env vars.

Work through every section top-to-bottom before submitting to TestFlight or Google Play Internal Testing.

---

## 1. Environment Variables

Create a `.env` file in the project root (never commit it):

```bash
cp .env.example .env
```

Fill in both values from the Supabase dashboard → **Settings → API**:

```
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJ...
```

Launch config (read by `lib/config.ts`; set the same names in Vercel and as EAS env/secrets). Until set, they default to `TODO…` placeholders and a dev console warning lists them:

```
EXPO_PUBLIC_SUPPORT_EMAIL=support@<your-domain>
EXPO_PUBLIC_SITE_URL=https://<your-domain>
EXPO_PUBLIC_LEGAL_ENTITY=<legal entity name>
EXPO_PUBLIC_LEGAL_STATE=<US state for governing law>
EXPO_PUBLIC_POLICY_DATE=<e.g. January 1, 2027>
```

Crash reporting (optional; no-op when unset). Set in `.env`, Vercel, and as an EAS env var/secret (`eas env:create` or `eas secret:create`):

```
EXPO_PUBLIC_SENTRY_DSN=https://<key>@o<org>.ingest.sentry.io/<project>
```

See §10b for source maps.

Verify at runtime: the app will throw a descriptive error on launch if either variable is missing.

---

## 2. Supabase Setup

### 2a. Create project

1. Go to [supabase.com](https://supabase.com) → New project
2. Choose a strong database password and save it in your password manager
3. Select a region closest to your pilot users

### 2b. Apply migrations (in order)

Open **SQL Editor** and run each file sequentially:

| Order | File | Purpose |
|---|---|---|
| 1 | `supabase/schema.sql` | Core tables, RLS, `match_user()`, `get_my_status()` |
| 2 | `supabase/migrations/001_beta.sql` | `reports`, `blocks`, `pairs.active`, `last_message_at`, `is_banned`, admin-ready fields |
| 3 | `supabase/migrations/002_pilot.sql` | `is_admin`, all `admin_*` RPC functions, `assert_admin()` |
| 4 | `supabase/migrations/003_analytics.sql` | `analytics_events`, `log_event()`, `admin_get_pilot_stats()` |

> ⚠️ **Never run `supabase/seed.sql` in production.** It is for local development only.

### 2b-i. Auth redirect URLs & native deep links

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

### 2c. Enable Realtime

In the Supabase dashboard → **Database → Replication**, confirm `messages` is listed under `supabase_realtime`. The schema already runs `alter publication supabase_realtime add table public.messages` but verify it is active.

### 2d. Set your first admin user

After signing up with your own `.edu` email, find your user ID in the Supabase dashboard → **Authentication → Users**, then run:

```sql
update public.users set is_admin = true where id = '<your-user-id>';
```

---

## 3. Edge Function Deployment

Install the Supabase CLI if needed:

```bash
npm install -g supabase
supabase login
supabase link --project-ref <project-ref>
```

Deploy both functions:

```bash
supabase functions deploy match-user
supabase functions deploy delete-account
```

Verify each shows **Active** in the dashboard → **Edge Functions**.

### Required secrets

The Edge Functions read secrets from the Supabase environment automatically:

| Secret | Where it comes from |
|---|---|
| `SUPABASE_URL` | Set automatically by Supabase runtime |
| `SUPABASE_ANON_KEY` | Set automatically |
| `SUPABASE_SERVICE_ROLE_KEY` | Set automatically |

No manual secret configuration is needed for these functions.

---

## 4. Dev / Seed Data Handling

| Environment | Action |
|---|---|
| Local dev | Run `supabase/seed.sql` freely against local DB |
| Staging | Run `supabase/seed.sql` if testing flows end-to-end |
| **Production** | **Never run seed.sql** — it creates fake users with predictable UUIDs |

To reset a local database completely:

```bash
supabase db reset   # re-applies schema.sql + all migrations in supabase/migrations/
```

---

## 5. EAS / app.json Configuration

### 5a. One-time EAS setup

You need a free Expo account (https://expo.dev/signup).

```bash
npm install -g eas-cli
eas login
eas init            # creates the EAS project and writes extra.eas.projectId into app.json
```

If you prefer to do it by hand: create the project at https://expo.dev → Projects → Create, then copy the ID from the project page URL / **Project settings → Project ID** (a UUID).

**`app.json` fields to fill**

| Field | Value | Where to find it |
|---|---|---|
| `expo.extra.eas.projectId` | UUID | `eas init` output, or expo.dev → project → Project ID. Currently `YOUR_EAS_PROJECT_ID`. |
| `expo.owner` | Expo username or org slug | expo.dev → Account/Org settings. Add this field **only** if the project belongs to an organization or a different account than the logged-in user; otherwise omit it (`eas init` handles it). Do not guess it. |
| `expo.ios.bundleIdentifier` | reverse-DNS ID | Must equal the Identifier registered at developer.apple.com → Certificates, IDs & Profiles → Identifiers. Currently `com.pennpal.app` (placeholder: change if you don't own that domain). |
| `expo.android.package` | reverse-DNS ID | Chosen by you; becomes permanent once uploaded to Play Console. Currently `com.pennpal.app`. |

If you change the bundle ID / package, also update `IOS_BUNDLE_ID` / `ANDROID_PACKAGE` in `lib/config.ts`.

### 5b. app.json checklist

- [ ] `version` is correct (e.g. `"1.0.0"`, user-facing)
- [ ] `ios.buildNumber` / `android.versionCode`: with `eas.json` `build.production.autoIncrement: true` and the default `appVersionSource`, EAS bumps these remotely on each production build; the values in `app.json` are only the starting point. Raise them manually only if you disable `autoIncrement`.
- [ ] `ios.bundleIdentifier` and `android.package` are your registered IDs (see table above)
- [ ] `ios.infoPlist` permission strings: Penn Pal requests no camera, photo, mic, location, or contacts access, so none are declared. `ios.infoPlist.ITSAppUsesNonExemptEncryption` is `false` (HTTPS only) so App Store Connect does not ask the export-compliance question each build. If you add a permissioned module (e.g. image picker, notifications), add its `NSxxxUsageDescription` string here and in its Expo plugin config.
- [ ] `android.permissions`: left at Expo defaults (INTERNET only is needed). Don't add dangerous permissions without a Play Data-safety update.
- [ ] `extra.eas.projectId` is set to your real project ID
- [ ] `expo.owner` set only if applicable (see above)

### 5c. eas.json: `submit.production`

Replace the placeholders before first store submission (never commit the service-account JSON; it is gitignored):

| Field | Value | Where to find it |
|---|---|---|
| `submit.production.ios.appleId` | Apple ID email of an App Store Connect user with App Manager/Admin role | Your Apple ID |
| `submit.production.ios.ascAppId` | Numeric App Store Connect app ID (e.g. `1234567890`) | App Store Connect → My Apps → Penn Pal → App Information → **Apple ID** (also the number in the app's URL). Create the app record first. |
| `submit.production.ios.appleTeamId` | 10-char Team ID (e.g. `ABCDE12345`) | developer.apple.com → Account → Membership details → **Team ID** |
| `submit.production.android.serviceAccountKeyPath` | `./google-service-account.json` | Play Console → Setup → API access → create service account; Google Cloud → Keys → JSON. Save it at that path (do not commit). |
| `submit.production.android.track` | `internal` first, later `production` | Currently `production`: change to `internal` for the first upload. The first Play upload must be done manually in Play Console once before the API can submit. |

Public env vars for native builds: add `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` and the launch-config vars from section 1 with `eas env:create` (or `eas secret:create`) so EAS builds can see them; `.env` is not uploaded.

### 5d. EAS commands

```bash
eas build --platform ios --profile production
eas build --platform android --profile production
eas submit --platform ios --profile production --latest
eas submit --platform android --profile production --latest
```

### 5e. Public pages (policy / support / deletion URLs)

The stores need live URLs. The web build serves these without login at `EXPO_PUBLIC_SITE_URL`:
`/privacy`, `/terms`, `/guidelines`, `/support`, `/delete-account` (routes under `app/(public)/`).

**Required one-time change in `app/_layout.tsx`** (the auth guard currently redirects logged-out users to `/welcome`):

```diff
     const inAdmin      = segments[0] === '(admin)';
+    const inPublic     = segments[0] === '(public)';

-    if (!session && !inAuthGroup) {
+    if (!session && !inAuthGroup && !inPublic) {
```
and in the `<Stack>`:
```diff
         <Stack.Screen name="(admin)" />
+        <Stack.Screen name="(public)" />
```
After deploying, open each URL in a private window and confirm it renders without redirecting. Use `/privacy` as the Privacy Policy URL, `/support` as the Support URL, and `/delete-account` as the Account Deletion URL (Play Data safety form).

---

## 6. TestFlight (iOS)

### 6a. Prerequisites

- [ ] Apple Developer Program membership active
- [ ] App record created in [App Store Connect](https://appstoreconnect.apple.com)
- [ ] Bundle ID `com.pennpal.app` registered in the Developer portal
- [ ] Distribution certificate and provisioning profile valid (EAS manages these)

### 6b. Build and upload

```bash
# Production build (uploads to App Store Connect automatically)
eas build --profile production --platform ios

# Submit to TestFlight
eas submit --profile production --platform ios
```

### 6c. TestFlight setup

1. App Store Connect → **TestFlight** → Internal Testing → Add the build
2. Add internal testers (up to 100 people, no review needed)
3. For external testing (up to 10,000): submit for TestFlight Beta Review (~24 hours)

### 6d. Review notes for Apple

When submitting for external review, include this note:

> Penn Pal is a private 1-on-1 anonymous messaging app for college students. Users sign up with a .edu email, are matched with one anonymous partner in their graduating class, and chat until graduation. No social feed, no profiles, no payments. Crisis resources (988 Lifeline) are accessible in one tap. The app contains a Community Guidelines screen accessible from Settings.
>
> Test credentials: (provide a test .edu email + password you created)

---

## 7. Google Play Internal Testing (Android)

### 7a. Prerequisites

- [ ] Google Play Developer account active ($25 one-time fee)
- [ ] App created in [Play Console](https://play.google.com/console)
- [ ] Service account created with **Release Manager** role; JSON key downloaded to `./google-service-account.json`

### 7b. Build and upload

```bash
eas build --profile production --platform android
eas submit --profile production --platform android
```

The build produces an `.aab` (Android App Bundle) which Play Console requires.

### 7c. Internal testing setup

1. Play Console → **Testing → Internal testing** → Create release → select the AAB
2. Add testers by email (up to 100)
3. Testers install via the opt-in link Play Console provides

### 7d. Promote to production

1. Play Console → **Production → Create release**
2. Copy release notes from the internal release
3. Submit for review (~3–7 days for first submission)

---

## 8. Required Store Metadata

Prepare these before submitting for review:

### App name
`Penn Pal`

### Subtitle / short description (30 chars max for iOS)
`Your anonymous college companion`

### Description (both stores)
```
Penn Pal connects you with one anonymous partner in your graduating class.
Chat throughout college and reveal your identity at graduation.

This is a private 1-on-1 space — not a social network, not a dating app.
Just one person, walking the same path.

• Matched by graduation year using your .edu email
• Completely anonymous until you both choose to reveal yourselves
• Calm, minimal design — no notifications, no metrics, no feed
• Built-in safety tools: report, block, crisis resources in one tap

Penn Pal is for college students who want one quiet, honest connection.
```

### Keywords (iOS, comma-separated)
`college, anonymous, pen pal, support, mental health, student, companion, chat`

### Category
- iOS: **Social Networking**
- Android: **Communication**

### Age rating
- iOS: **17+** (unrestricted web access, user-generated content)
- Android: **Teen** (social interaction)

### Privacy Policy URL
Use `{{SITE_URL}}/privacy` (served by `app/(public)/privacy.tsx`, see 5e). Both stores require a live URL. Account deletion URL (Play): `{{SITE_URL}}/delete-account`.

### Support URL / email
`{{SITE_URL}}/support` (or `mailto:{{SUPPORT_EMAIL}}`)

### Screenshots required
- iOS: 6.7" (iPhone 15 Pro Max), 5.5" (iPhone 8 Plus), iPad 12.9" (if tablet enabled — it is not)
- Android: Phone screenshots (16:9 or 9:16)

Minimum 3 screenshots per device size. Recommended screens:
1. Welcome / landing
2. Waiting screen
3. Chat screen

---

## 9. Pre-Launch Smoke Test

Run through this on a real device (not simulator) before opening to pilot users:

- [ ] Sign up with a `.edu` email → lands on waiting screen
- [ ] Sign up with a second account (same grad year) → both users matched within 5 seconds
- [ ] Send a message → appears in real time on both devices
- [ ] Send a message containing a phone number → blocked, warning shown
- [ ] Tap ⋯ → Report conversation → submit reason → confirmation alert shown
- [ ] Tap ⋯ → Request rematch → confirm → both land on waiting/status screen
- [ ] Settings → Delete account → confirm → signed out, welcome screen shown
- [ ] Sign in as admin → Settings → Admin dashboard → Stats tab loads
- [ ] Sign in as banned user → lands directly on banned screen
- [ ] Tap "Support" in chat → Safety modal opens with 988 and Crisis Text Line
- [ ] Tap "Contact support" in Settings → mail app opens with pre-filled subject
- [ ] Policy screens (Privacy, Terms, Guidelines) scroll to bottom without clipping

---

## 10. Post-Launch Monitoring

| Signal | Where to check | Action threshold |
|---|---|---|
| Open reports | Admin dashboard → Reports | Review within 24 hours |
| Waiting users without matches | Admin dashboard → Stats → Waiting by year | Invite more users from same grad year |
| Signup rate vs match rate | Analytics events table | If signups >> matches, accelerate invites |
| Error rate | Supabase dashboard → Logs | Any 5xx in Edge Functions → investigate |
| Banned users | Admin → Users → filter BANNED | Review associated reports |

---

## 10b. Sentry Setup & Source Maps

SDK: `@sentry/react-native` (~5.22, the version Expo SDK 51 pins). It works on web through its browser build; events are initialised in `lib/monitoring.ts` and are disabled in `__DEV__`.

1. Create a Sentry project (platform: React Native) and copy the DSN into `EXPO_PUBLIC_SENTRY_DSN` (local `.env`, Vercel, EAS).
2. Privacy: `beforeSend` strips emails/JWTs, message bodies, request headers/cookies/bodies; user context is the anonymous Supabase user id only. In Sentry project settings also enable **Prevent Storing of IP Addresses** and **Data Scrubbing**.
3. **Native source maps (EAS):** add the config plugin to `app.json` `plugins`: `["@sentry/react-native/expo", { "organization": "<org>", "project": "<project>" }]`, and set `SENTRY_AUTH_TOKEN` as an EAS secret (scope `project:releases`, `org:read`). The plugin uploads maps/dSYMs during `eas build`. (Not committed by default so builds don't fail without a token.)
4. **Web source maps:** `npx sentry-cli sourcemaps upload --org <org> --project <project> dist` after `expo export --platform web`, using `SENTRY_AUTH_TOKEN`. Optional; stack traces are minified without it.
5. Verify: in a preview build with the DSN set, throw a test error and confirm it appears without any email/message text.
6. Confirm `npm run build` (`expo export --platform web`) still succeeds after `npm install` picks up the new dependency.

---

## 11. Rollback Plan

If a critical bug is found post-launch:

1. **iOS**: Submit a new build via `eas build + eas submit`. TestFlight distributes within minutes; App Store takes ~24 hours.
2. **Android**: Upload a new AAB to Play Console → Internal testing → Promote when verified.
3. **Database**: All migrations are additive (no destructive changes). Roll back application code only.
4. **Edge Functions**: `supabase functions deploy <name>` with a previous working commit checked out.

---

## 12. Push Notifications Credentials

1. Set a real EAS project id (`eas init`) — replaces `YOUR_EAS_PROJECT_ID` in `app.json` (push registration is skipped while it's a placeholder).
2. **Android (FCM):** create a Firebase project, add the Android app `com.pennpal.app`, download `google-services.json` (reference it via `android.googleServicesFile` in `app.json`), then upload an FCM V1 service-account key: `eas credentials` → Android → Google Service Account Key for Push Notifications.
3. **iOS (APNs):** `eas credentials` → iOS → Push Notifications: generate/upload an APNs key (needs Apple Developer membership). `eas build` creates it automatically on first run.
4. Supabase: enable `pg_net`, run `migrations/007_push_notifications.sql`. Optional: if Expo "Enhanced Push Security" is on, store the token in `push_config` (`expo_access_token`).
5. Build a dev/preview client (`eas build --profile preview`) and run QA section 14 on a physical device.
