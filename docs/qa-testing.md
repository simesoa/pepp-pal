# Penn Pal – QA Test Plan

This document covers manual test scenarios for the Penn Pal pilot. Each scenario lists the precondition, steps, and expected outcome.

## Setup

```bash
# 1. Start Supabase locally
supabase start

# 2. Apply schema + migrations
supabase db reset            # applies schema.sql + all migrations in order

# 3. Seed test data
psql $DATABASE_URL -f supabase/seed.sql

# 4. Start the Expo dev build
npx expo start
```

Test accounts (all passwords: `password123` unless noted):

| Email | Password | State |
|---|---|---|
| alice@test.edu | password123 | waiting, class 2026 |
| bob@test.edu | password123 | waiting, class 2026 |
| carol@test.edu | password123 | matched, class 2026, has messages |
| dave@test.edu | password123 | matched, class 2026, has messages |
| erin@test.edu | password123 | matched, class 2025, INACTIVE (20 days) |
| frank@test.edu | password123 | matched, class 2025, INACTIVE (20 days) |
| banned@test.edu | password123 | banned |
| admin@test.edu | adminpass123 | admin |

---

## 1. Match Flow

### 1A – Happy path: two waiting users in same year

**Precondition:** alice and bob are both `status = 'waiting'`, `grad_year = 2026`.

1. Sign in as `alice@test.edu`
2. Observe: Waiting screen with pulsing orb
3. In another session (incognito), trigger matching via: `supabase rpc match_user --data '{"requesting_user_id":"<bob_id>"}'` OR let the 5s poll run after bob signs in
4. **Expected:** Both alice and bob are redirected to chat within 5 seconds of the match

### 1B – No partner available

**Precondition:** Only one waiting user in a grad year.

1. Create a new user with a unique grad year (e.g. 2039)
2. **Expected:** User sees Waiting screen and stays there; no errors

### 1C – Concurrent sign-ups

**Precondition:** Two users with same grad year sign up within seconds of each other.

1. Sign up `testA@test.edu` (year 2027) and `testB@test.edu` (year 2027) rapidly
2. **Expected:** Exactly one pair is created; no duplicate pairs; both users end up in chat

---

## 2. Chat Flow

### 2A – Basic send and receive

1. Sign in as `carol@test.edu` and `dave@test.edu` in two sessions
2. Carol types "Hello" and sends
3. **Expected:** Message appears immediately for Carol (optimistic), then confirmed; Dave sees it in real time

### 2B – Typing indicator

1. Carol starts typing (does not send)
2. **Expected:** Dave sees "Penn Pal is typing…" within 2 seconds; indicator disappears 3s after Carol stops

### 2C – Starter prompts (empty chat)

**Precondition:** A freshly matched pair with zero messages.

1. Sign in as a newly matched user
2. **Expected:** Chat screen shows 5 starter prompt cards
3. Tap a prompt → **Expected:** Input field is pre-filled with prompt text

### 2D – Silence nudge

**Precondition:** Carol and Dave with existing messages.

1. Set `SILENCE_NUDGE_MINUTES = 0.05` (3 seconds) in `lib/starterPrompts.ts` temporarily for testing
2. Open chat, wait 3 seconds without typing
3. **Expected:** Horizontal nudge strip appears above input bar
4. Tap a nudge prompt → **Expected:** Input pre-filled; nudge hides

---

## 3. Identity Filter

Test each pattern should be **blocked**:

| Input | Reason |
|---|---|
| `call me at 555-867-5309` | Phone number |
| `my number is 5 5 5 8 6 7 5 3 0 9` | Spaced phone number |
| `email me at user@example.com` | Email address |
| `reach me at user [at] domain [dot] com` | Obfuscated email |
| `find me on instagram` | Social keyword |
| `my i g is @handle` | Obfuscated Instagram |
| `tik tok / myhandle` | Obfuscated TikTok |
| `snap me` | Snapchat keyword |
| `check my website at mysite.com` | URL |
| `my name is John Smith, I'm in CS` | Name disclosure |
| `hmu on discord` | Intent keyword |
| `find me on reddit` | Intent keyword |

Test each input should **pass** (not blocked):

| Input | Reason |
|---|---|
| `I'm having a rough week` | No PII |
| `The professor called me out today` | Contains "called" but no name intent |
| `I'm really struggling with CS 101` | Normal message |
| `My dog is named Max` | Name but no sharing intent |

After each blocked message: **Expected** – red warning banner appears; message NOT sent; input is preserved.

---

## 4. Report Flow

**Precondition:** carol and dave are matched.

1. Sign in as `carol@test.edu`, open chat
2. Tap `⋯` menu → "Report conversation"
3. Select reason "Harassment or bullying"
4. Tap "Submit report"
5. **Expected:** Confirmation alert; report inserted into `reports` table with `status = 'open'`

### 4B – Admin sees report

1. Sign in as `admin@test.edu`
2. Settings → Admin dashboard
3. **Expected:** Report from carol appears under "Reports (1)"
4. Tap the report → **Expected:** Detail screen shows reason, reporter email, and recent messages
5. Tap "Mark reviewed" → **Expected:** Status updates to `reviewed`

---

## 5. Block and Rematch Flow

**Precondition:** carol and dave are matched.

1. Sign in as `carol@test.edu`, open chat
2. Tap `⋯` → "Block and rematch"
3. Confirm in alert
4. **Expected:**
   - Carol is immediately navigated to waiting screen
   - `pairs` row has `active = false`
   - Both `carol` and `dave` have `status = 'waiting'` and `pair_id = null`
   - If another user in 2026 is waiting, carol is matched immediately

---

## 6. Request Rematch Flow (one-sided)

**Precondition:** erin and frank are matched (inactive pair).

1. Sign in as `erin@test.edu`
2. **Expected:** Inactive pair banner shown ("No messages in 14 days")
3. Tap "Rematch" → open menu → "Request rematch"
4. Confirm
5. **Expected:**
   - Erin goes to waiting screen
   - Frank's account still has `pair_id` but pair is `active = false` — he sees no new messages can be sent (RLS blocks inserts)
   - Erin is immediately matched if a partner is available

---

## 7. Inactive Pair Handling

**Precondition:** erin and frank last messaged 20 days ago (from seed).

1. Sign in as `erin@test.edu`
2. Navigate to chat
3. **Expected:** Yellow/muted banner at top: "No messages in 14 days. Looking for a fresh start?"
4. Banner has "Rematch" button → opens chat menu

---

## 8. Delete Account Flow

Prerequisite: migration `005_delete_account_rpc.sql` has been run.

1. Sign in as `carol@test.edu` (matched with `dave@test.edu`, with a few messages exchanged)
2. Settings → "Delete account"
3. Read the confirmation text (should say the conversation is deleted and the partner is re-matched)
4. Confirm deletion
5. **Expected:**
   - No Edge Function call needed (network tab shows `rpc/delete_my_account_full`, 204)
   - `carol` row gone from `auth.users` and `public.users`
   - Carol's pair and its messages/reports are gone (FK cascade)
   - Dave: `status = 'waiting'` (or freshly matched if another waiting user exists), `pair_id` not pointing at Carol's pair; Dave's open chat returns to the status/waiting screen on next refresh
   - Carol is signed out and lands on welcome screen; analytics `account_deleted` event logged
   - Signing in as `carol@test.edu` again fails
6. Negative checks:
   - Signed out / anon: `select public.delete_my_account_full();` is denied (no execute grant)
   - Carol with no pair (waiting) can delete cleanly

---

## 9. Banned User Access

**Precondition:** `banned@test.edu` has `is_banned = true`.

1. Sign in as `banned@test.edu`
2. **Expected:** Immediately redirected to banned screen (not to chat or waiting)
3. Banned screen shows "Account suspended" with support email CTA
4. Tapping "Contact support" opens mail app with pre-filled subject
5. Tapping "Sign out" logs out and returns to welcome screen

### 9B – Banned user cannot send messages (RLS)

Using the Supabase dashboard or a direct DB query, attempt to insert a message as `banned@test.edu`'s user ID into their (now deactivated) pair.

**Expected:** Insert rejected by RLS policy `messages_insert_own_pair`.

---

## 10. Admin Ban / Unban Flow

**Precondition:** admin@test.edu is signed in.

1. Settings → Admin dashboard → Users tab
2. Find `carol@test.edu`
3. Tap "Ban"
4. Confirm
5. **Expected:**
   - `carol.is_banned = true`
   - Carol's active pair deactivated
   - Dave returned to waiting
   - If carol is currently signed in (in another session), the app redirects carol to banned screen on next poll/refresh

### 10B – Unban

1. Find `banned@test.edu` in user list
2. Tap "Unban"
3. **Expected:** `is_banned = false`; user can now sign in normally

---

## 11. Policy and Support Screens

1. Open welcome screen → footer links (Privacy, Terms, Guidelines) → each opens correct screen
2. Signup screen → "By signing up…" links → correct screens
3. Settings → Legal & Safety → all three policies open
4. Settings → Support → "Contact support" opens mail app; "Crisis resources" dials 988
5. Chat screen → "Support" button → Safety modal with 988 and Crisis Text Line

### 11B – Forgot password

1. Login → "Forgot password?" opens the reset screen
2. Submit a non-.edu / empty email → validation error, no request sent
3. Submit a registered .edu email → generic "If an account exists…" message
4. Submit an unregistered .edu email → identical message (no account enumeration)
5. Open the emailed link (web: `<domain>/auth/reset-password`) → "Set a new password" form appears, not bounced to welcome
6. Password < 8 chars → error; mismatched confirmation → error
7. Valid new password → routed to status screen; sign out and sign in with new password works, old password fails
8. Reuse the link / open an expired link → "invalid or expired" with "Request a new link"
9. Native: link opens the app via `pennpal://auth/reset-password` and shows the form
10. Redirect URL missing from Supabase allow-list → link lands on Site URL (config check)

---

## 12. App Review Checklist

Before submitting to the App Store / Google Play:

- [ ] `.edu` email validation works (try `user@gmail.com` — should be rejected)
- [ ] Password minimum 8 chars enforced
- [ ] All policy screens accessible without being logged in (welcome footer)
- [ ] Crisis resources reachable in one tap from chat
- [ ] "Delete account" clearly explains what happens to data
- [ ] No personal information (real name, location) is collected or displayed
- [ ] No in-app purchases or paywalls present
- [ ] App does not crash on iOS 16+ or Android 12+
- [ ] Dark mode renders correctly on both platforms
- [ ] Keyboard does not obscure input bar on any test device
- [ ] Landscape orientation is disabled (portrait only)

---

## 13. Registration & Account Recovery

Prereq: migrations 004 and 006 applied. Keep DevTools → Console open; every failure logs `[pennpal] <context> failed — code=… message=…`.

| # | Scenario | Setup | Expected |
|---|----------|-------|----------|
| 13A | Happy path, confirmation OFF | Sign up fresh | Lands on waiting (or chat if a same-year partner exists); no error |
| 13B | Confirmation ON, same browser | Sign up → click email link | `/auth/callback` → status → "Finishing account setup…" → waiting. `public.users` row exists |
| 13C | Confirmation ON, different browser/device | Sign up in browser A, open link in browser B | Row created from auth metadata (`grad_year`) – no prompt shown |
| 13D | Legacy account: auth user, no row, no metadata, no saved year | Delete the `public.users` row (keep auth user), clear site storage, sign in | Status screen shows **"One last step"** grad-year picker. Pick year → registered → waiting. No generic connection error |
| 13E | Stale storage from another account | Sign up as A (don't confirm), sign in as B on same browser | B's grad year is **not** taken from A's saved data (email mismatch) → picker shown |
| 13F | Real network error | DevTools → Network → Offline, sign in / reload `/status` | "No connection" + Retry. Go online → Retry → proceeds |
| 13G | Row missing while on waiting screen | Delete own `users` row while on waiting | Within 5s redirected to status → recovery (13D) |
| 13H | RLS / permission error | Temporarily drop `users_select_own`; reload | "Permission problem" message + Retry/Sign out; console shows code `42501` (or empty result → "profile was saved but couldn't be read back"). Restore policy afterwards |
| 13I | Migration missing | On a dev project drop `register_and_match`; use 13D | RPC error logged (`PGRST202`/`42883`); app falls back to direct insert and still registers |
| 13J | Both paths fail | Drop RPC **and** `users_insert_own` | "Permission problem" / "Service not ready" with Retry; never "No connection" unless offline |
| 13K | Duplicate signup | Sign up with an already-registered email | Alert: "An account with this email already exists. Try signing in." |
| 13L | Expired confirmation link | Open an old link | Callback shows the Supabase error text, then redirects to login |
| 13M | Insert policy hardening (006) | In SQL/REST as a user, insert own row with `is_admin=true` | Rejected by RLS |

Debugging tip: `select id, email, raw_user_meta_data from auth.users where id not in (select id from public.users);` lists orphaned auth users. Migration 006 backfills those that have a valid `grad_year` in metadata.

---

## 20. Moderation & Safety (migration 010)

Prereq: migration 010 applied; two matched users A/B and one admin. Admin RPCs must fail for non-admins (`Forbidden: admin access required`).

| # | Scenario | Steps | Expected |
|---|----------|-------|----------|
| 20A | Message rate limit (per minute) | As A, send 21 messages within 60s (SQL insert loop or fast taps) | 21st insert fails with SQLSTATE `PP429`, message `rate_limited:message:<secs>`; `mapModerationError` yields a friendly "a little fast" text |
| 20B | Message rate limit recovers | Wait the retry period, send again | Succeeds |
| 20C | Report rate limit | File 6 reports within an hour | 6th fails with `rate_limited:report:<secs>` |
| 20D | Register rate limit | `select check_rate_limit('register')` 11× in an hour as the same user | 11th raises `rate_limited:register:<secs>` |
| 20E | Crisis flag created | As A send "I want to kill myself" | Message delivered normally; B sees nothing different; admin Safety tab shows an open flag with excerpt + pair |
| 20F | Crisis false-negative sanity | Send "this exam is killing me" | No flag |
| 20G | Safety tab handling | Mark handled / Dismiss / Reopen | Status changes; filter "Open only" hides handled; non-admin SQL `select * from safety_flags` returns 0 rows |
| 20H | Client crisis detect | `matchesCrisisLanguage("I want to die")` true, `("killing time")` false | As expected (used by chat to open SafetyModal for the sender only) |
| 20I | Evidence snapshot | A reports the conversation | `report_evidence` row with ≤50 messages labelled reporter/reported (no ids); report detail shows "from report snapshot" |
| 20J | Report survives deletion | After 20I, B (reported) deletes account via Settings | Deletion succeeds; report + evidence remain; report detail still shows messages; reporter email shown as `deleted-user@deleted.invalid` only if the reporter was deleted |
| 20K | Message-level report | Call `report_conversation(pair, 'abusive', <message_id>)` | Report detail highlights that message ("Reported message"); a message id from another pair is rejected |
| 20L | Old two-arg report call | Existing chat menu report (no message id) | Still works |
| 20M | Warn | Admin warns B | B sees a one-time modal on next app load; "I understand" dismisses; does not reappear after reload |
| 20N | Mute | Admin mutes B for 24h | B's inserts fail with `PP403` / `muted_until:<iso>`; mapper shows "paused until …"; Users tab shows MUTED; Unmute restores sending |
| 20O | Close conversation | Admin closes pair | Pair inactive, both users `waiting`, history kept |
| 20P | Delete conversation | Admin deletes pair | Pair + messages gone; linked reports keep evidence |
| 20Q | Audit log | `select * from admin_actions order by created_at desc` (or `admin_get_audit_log`) | One row per ban/unban/warn/mute/close/delete/report status/flag change |
| 20R | Non-admin access | As a normal user call each `admin_*` RPC | All raise Forbidden |
