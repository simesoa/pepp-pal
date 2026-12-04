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

## 14. CI & Automated Tests

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 14A | Unit tests | `npm test` | All suites pass (identityFilter, registration, passwordReset, starterPrompts) |
| 14B | Typecheck | `npm run typecheck` | No errors |
| 14C | CI on PR | Open a PR against the base branch | GitHub Action "CI" runs install, typecheck, tests, web export; all green |
| 14D | Filter regression | Add a new bypass attempt to `tests/lib/identityFilter.test.ts`, see it fail, fix filter | Test passes afterwards |
| 14E | SQL sanity | Run `supabase/tests/sanity.sql` in the SQL editor | Every row `ok = true` |

---

## 15. Push Notifications (native only; migration 007)

Requires a real device + EAS dev/preview build (Expo Go can't receive remote push on SDK 51), `pg_net` enabled, and EAS credentials configured.

| # | Test | Steps | Expected |
|---|---|---|---|
| 15A | No prompt on first launch | Fresh install, sign up, stay on waiting | No permission prompt |
| 15B | Prompt on match | Get matched | OS permission prompt appears once; granting creates a row in `push_tokens` |
| 15C | Message push | Device A backgrounded >2 min; B sends message | A gets "New message from your Penn Pal" (no message text) |
| 15D | Active suppression | A in app (foreground), B sends | No push for A |
| 15E | Throttle | B sends 5 messages quickly | A gets at most 1 push per minute |
| 15F | Match push | A waiting (app backgrounded), B signs up same year | A gets "You've been matched with a Penn Pal!" |
| 15G | Deep link | Tap notification (app killed and backgrounded) | App opens on /chat |
| 15H | Mute | Toggle Notifications off (NotificationSettings) | No pushes; `push_prefs.enabled = false` |
| 15I | Quiet hours | Enable quiet hours covering current local hour | No pushes during window |
| 15J | Sign-out | Sign out | Token row removed from `push_tokens`; no further pushes |
| 15K | Delete account | Delete account | `push_tokens`/`push_prefs` rows gone (cascade) |
| 15L | RLS | As user A, `select * from push_tokens` | Only A's rows |
| 15M | Web | Load web app | No errors; no prompt; NotificationSettings renders nothing |
| 15N | Denied | Deny permission | App works normally; no re-prompt |

---

## 16. Account Management & Onboarding

Prereq: migration 012 applied.

| # | Scenario | Steps | Expected |
|---|----------|-------|----------|
| 16A | Onboarding on first run | Sign up fresh (or `update users set onboarding_completed=false`, clear storage) and reach status | Redirected once to 4 swipeable cards (anonymity, identity filter, safety + 988, reveal); "Let's go" → status. Not shown again after reload/sign-in elsewhere |
| 16B | Skip | Tap Skip | Same as finishing; `onboarding_completed = true` in DB |
| 16C | Replay | Settings → How Penn Pal works | Cards shown; finishing returns to Settings; flag unchanged |
| 16D | Migration missing | Drop the column on a dev project | App never blocks; no onboarding, no crash |
| 16E | Change password | Settings → Change password with correct current pw, valid new pw | "Password updated"; can sign in with new pw only |
| 16F | Password errors | Wrong current pw; <8 chars; mismatch; same as current | Inline error each time; no change |
| 16G | Change email | New `.edu` address | "Check your inbox"; row shows "Pending confirmation: …" until link clicked |
| 16H | Email errors | Non-.edu, same as current, empty | Inline error; no email sent |
| 16I | Download my data | Settings → Download my data | Web: JSON file downloads. Native: share sheet. Contains profile, own messages, own reports, block dates, events; **no** partner messages, ids or blocked_user_id |
| 16J | Export auth | Call `export_my_data()` as anon | Rejected (no execute grant) |

---

## 17. Chat Polish (migration 009)

Prereq: migration 009 applied. Use two accounts (normal + incognito window) in a matched pair.

| # | Scenario | Steps | Expected |
|---|----------|-------|----------|
| 17A | Pagination | Seed/send >60 messages, reload | Latest ~30 shown, scrolled to bottom. Scroll up → spinner, older messages load; scroll position stays (native). No jump to bottom while paging |
| 17B | Reconnect indicator | DevTools → Network → Offline for ~20s on user A; user B sends 3 messages; go online | "Reconnecting…" bar appears, disappears after reconnect; B's 3 messages backfill with no duplicates |
| 17C | Offline send | A offline → send 2 messages | Bubbles dimmed "Sending…"; reload page while offline → still shown; go online → sent in order, B receives once |
| 17D | Failed send + retry | Make send fail non-network (e.g. ban/deactivate pair in SQL) | Bubble shows "Not sent · Retry · Delete"; Delete removes it |
| 17E | Dedupe | Send, kill the tab before the response, reopen | Message appears once (unique `client_id` index) |
| 17F | Delete own | Long-press own message → Delete → confirm | Both users see "Message deleted"; content replaced in DB (`select content, deleted_at`). Partner's messages have no Delete |
| 17G | Edit own | Long-press own message <5 min old → Edit → change → send | Both see new text + "· edited". Edit option gone after 5 min; calling `edit_message` via RPC after 5 min → "edit window expired" |
| 17H | Edit identity filter | Edit message to contain a phone/email/@handle | Blocked client-side; direct RPC call also fails with `identity_filter` |
| 17I | Edit/delete security | As user B call `edit_message`/`delete_message` on A's message id; try `update messages` via REST | All rejected |
| 17J | Unread | B sends 3 while A is on another screen | `get_unread_count()` = 3; `useUnread().count` = 3; opening chat → 0 |
| 17K | Read receipts default | Both users default | No "Seen" shown |
| 17L | Receipts one-sided | A turns on (header → Seen), B off | Neither sees "Seen"; `get_read_state` returns null `partner_last_read_at` for both |
| 17M | Receipts both on | Both on; B opens chat after A's message | A sees "· Seen" under last own message within ~10s; B sees it for B's messages when A reads |
| 17N | Report message | Long-press partner's message → Report message → pick reason | Report row has reason prefixed `[msg:<uuid>]`; own messages have no Report option |

---

## 18. Graduation Reveal

Prereq: migration 008 applied; seed scenario 7 loaded. Accounts (password `password123`): grace@test.edu / heidi@test.edu (class of 2025, reveal open; Grace already opted in), ivan@test.edu / judy@test.edu (class of 2040, not yet available).

| # | Scenario | Steps | Expected |
|---|----------|-------|----------|
| 18A | Not available yet | Sign in as Ivan → chat menu → Graduation reveal | Explainer shows "opens on May 1, 2040"; no opt-in form; no chat banner |
| 18B | Menu entry | Any chat → ⋯ | "Graduation reveal" row opens `/reveal` |
| 18C | Banner | Sign in as Heidi | Chat shows reveal banner with "Learn more" |
| 18D | No leak before opt-in | As Heidi (not opted in) call `get_reveal_status` | `waiting_for_partner` null, partner fields null; UI never hints Grace has opted in |
| 18E | Required name | Heidi on reveal screen, empty name | "Opt in" disabled |
| 18F | Opt in + waiting | Heidi opts in with name only | Screen switches to "Waiting for them" with her shared info |
| 18G | Mutual reveal | Grace (already in) opens reveal after Heidi opts in | Shows Heidi's name (+ contact if given); Heidi sees "@grace_test". Banner says details ready; "Got it" hides banner |
| 18H | Withdraw | Before mutual: opt in as Ivan-pair user (set grad year ≤ current) → Withdraw | Returns to opt-in form; partner learns nothing; can opt in again |
| 18I | Edit | While waiting, "Edit what I share" → save | New values stored |
| 18J | Final | After 14G, call `withdraw_reveal` / `request_reveal` | Error "Reveal is already final" |
| 18K | Filter inside flow | Enter an email in the contact field | Accepted (identity filter not applied) |
| 18L | Filter relaxed after mutual | After 14G send "my email is a@b.com" in chat | Sent. A different pair still blocks it |
| 18M | Filter not relaxed one-sided | Only one user opted in; send an email in chat | Blocked as usual |
| 18N | Membership | As a third user call `get_reveal_status` for the pair | Error "Not a member of this pair" |
| 18O | Direct table access | `select * from pair_reveals` via client | No rows / permission denied |
| 18P | Early opt-in | Call `request_reveal` on Ivan/Judy pair | Error "Reveal is not available yet" |


---

## 19. Moderation & Safety (migration 010)

Prereq: migration 010 applied; two matched users A/B and one admin. Admin RPCs must fail for non-admins (`Forbidden: admin access required`).

| # | Scenario | Steps | Expected |
|---|----------|-------|----------|
| 19A | Message rate limit (per minute) | As A, send 21 messages within 60s (SQL insert loop or fast taps) | 21st insert fails with SQLSTATE `PP429`, message `rate_limited:message:<secs>`; `mapModerationError` yields a friendly "a little fast" text |
| 19B | Message rate limit recovers | Wait the retry period, send again | Succeeds |
| 19C | Report rate limit | File 6 reports within an hour | 6th fails with `rate_limited:report:<secs>` |
| 19D | Register rate limit | `select check_rate_limit('register')` 11× in an hour as the same user | 11th raises `rate_limited:register:<secs>` |
| 19E | Crisis flag created | As A send "I want to kill myself" | Message delivered normally; B sees nothing different; admin Safety tab shows an open flag with excerpt + pair |
| 19F | Crisis false-negative sanity | Send "this exam is killing me" | No flag |
| 19G | Safety tab handling | Mark handled / Dismiss / Reopen | Status changes; filter "Open only" hides handled; non-admin SQL `select * from safety_flags` returns 0 rows |
| 19H | Client crisis detect | `matchesCrisisLanguage("I want to die")` true, `("killing time")` false | As expected (used by chat to open SafetyModal for the sender only) |
| 19I | Evidence snapshot | A reports the conversation | `report_evidence` row with ≤50 messages labelled reporter/reported (no ids); report detail shows "from report snapshot" |
| 19J | Report survives deletion | After 20I, B (reported) deletes account via Settings | Deletion succeeds; report + evidence remain; report detail still shows messages; reporter email shown as `deleted-user@deleted.invalid` only if the reporter was deleted |
| 19K | Message-level report | Call `report_conversation(pair, 'abusive', <message_id>)` | Report detail highlights that message ("Reported message"); a message id from another pair is rejected |
| 19L | Old two-arg report call | Existing chat menu report (no message id) | Still works |
| 19M | Warn | Admin warns B | B sees a one-time modal on next app load; "I understand" dismisses; does not reappear after reload |
| 19N | Mute | Admin mutes B for 24h | B's inserts fail with `PP403` / `muted_until:<iso>`; mapper shows "paused until …"; Users tab shows MUTED; Unmute restores sending |
| 19O | Close conversation | Admin closes pair | Pair inactive, both users `waiting`, history kept |
| 19P | Delete conversation | Admin deletes pair | Pair + messages gone; linked reports keep evidence |
| 19Q | Audit log | `select * from admin_actions order by created_at desc` (or `admin_get_audit_log`) | One row per ban/unban/warn/mute/close/delete/report status/flag change |
| 19R | Non-admin access | As a normal user call each `admin_*` RPC | All raise Forbidden |

---

## 20. .edu Verification, Match Preferences, Stale Pairs (migration 011)

Prereq: migration 011 applied (`supabase/migrations/011_matching_edu.sql`) and `supabase/seed.sql` loaded for 14F–14G.

| # | Scenario | Setup | Expected |
|---|----------|-------|----------|
| 20A | Non-.edu email | Sign up with `a@gmail.com` | Inline error "Please use your school (.edu) email address"; no auth user created |
| 20B | Blocked domain | Sign up with `a@fake.edu` (or `@blocked.edu`) | Inline error "That email domain isn't accepted…"; no auth user created |
| 20C | Subdomain allowed | Sign up with `a@cs.upenn.edu` | Succeeds; `select school_domain from users` → `upenn.edu` |
| 20D | Server is authoritative | Call `select register_and_match(2027)` as a user whose auth email is on the blocklist (insert the domain into `email_domain_blocklist` after signup) | Error `email_domain_not_allowed:blocked`; no `users` row created. Direct insert into `users` is rejected by the same rule |
| 20E | Strict mode | `select admin_set_matching_settings(true, null, null);` then sign up with an unlisted `.edu` | "Your school isn't part of the Penn Pal pilot yet". Allowlisted domain still works. Turn off afterwards |
| 20F | Stale pair offer | Log in as `stale1@test.edu` (45 days silent) | Status shows "It's been quiet" with **Find a new Penn Pal** and **Keep my current chat**. "Keep" → chat; nothing changes in DB |
| 20G | Stale re-pair (opt-in) | From 14F tap **Find a new Penn Pal** | Old pair `active=false`; both users `waiting` (or matched to others if available). Calling `rematch_if_stale()` for a non-stale pair errors "Pair is not inactive" |
| 20H | Cron path off by default | `select auto_rematch_inactive();` as postgres | Returns 0, no changes. After `update matching_settings set auto_rematch_enabled = true` it re-pairs stale pairs and returns the count. `select auto_rematch_inactive(null, true)` forces a run |
| 20I | Same-school only | Two waiting 2028 users from different schools; user A toggles **Same school only** on the waiting screen | They are not matched. A third 2028 user from A's school matches A. FIFO order otherwise unchanged |
| 20J | Partner privacy | Inspect network responses in chat/status | No `school_domain`, partner id or email ever returned; RPCs return only `ok/reason`, `bucket`, `stale/days_silent` |
| 20K | Wait estimate | Open waiting screen | One coarse sentence ("under a day", "a few days", "a week or more", or "any moment now"); no numbers of waiting users in any response |
| 20L | No duplicate pairs | Call `register_and_match` again while matched | Still one active pair (`match_user` ignores non-waiting users) |

---

## 21. Observability & Admin Analytics

Prereq: migration 013 applied; signed in as an admin; a few days of seed/test data.

| # | Scenario | Setup | Expected |
|---|----------|-------|----------|
| 21A | Sentry no-op | `EXPO_PUBLIC_SENTRY_DSN` unset | App runs normally; no network calls to sentry.io |
| 21B | Crash reported | DSN set, production build; force a render error | "Something went wrong" screen with **Try again**; event in Sentry |
| 21C | PII scrubbed | Throw an error whose message contains an email / put a message body in `extra` | Sentry event shows `[email]` / `[redacted]`; user = anonymous id only, no email/IP |
| 21D | Supabase error captured | Call `captureError(error, 'ctx')` on a failing RPC | Event tagged `context=ctx`, name `SupabaseError:<code>` |
| 21E | Web build | `npm run build` | Succeeds; app loads in browser |
| 21F | Analytics access | Admin → **Analytics** link | Screen loads; non-admin calling `rpc('admin_analytics_daily')` gets "Forbidden" |
| 21G | Range switch | Toggle 7 / 30 / 90 days | Charts redraw; signups/messages totals match SQL counts for the range |
| 21H | Funnel | Compare with SQL | Signed up ≥ matched ≥ first message ≥ 7-day active |
| 21I | Retention | New cohort | 7/30-day show "—" until the window elapses |
| 21J | Time-to-match / report rate | Create pair + report | Median shown; report rate = reports / active pairs |
| 21K | CSV export | Tap **Export CSV** on each table | Web: file downloads. Native: share sheet with CSV text. Contains no emails/ids |
| 21L | Bad range | `rpc('admin_analytics_daily', {p_from:'2020-01-01', p_to:'2026-01-01'})` | Error "Date range too large" |


## 22. Security Fixes (migration 014)

Automated: `supabase/tests/run.sh` (suite `95_security_fixes.sql`). Manual spot checks as a normal signed-in user (SQL editor with `set role authenticated` + `request.jwt.claim.sub`, or the JS client):

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 22A | No self-promotion | `update users set is_admin = true where id = auth.uid()` | permission denied; `is_admin`/`is_banned`/`muted_until` unchanged |
| 22B | Internal functions | `select match_user(auth.uid())`, `select delete_my_account()` | permission denied |
| 22C | No re-pairing | Block-and-rematch with a partner while another user waits | You are matched to the other user, never the same partner again |
| 22D | Push token ownership | User B calls `unregister_push_token` with A's token | A's token remains |
| 22E | Audit log | Admin changes a domain rule / matching setting | Row in `admin_actions` (`domain_rule_*`, `set_matching_settings`) |
| 22F | Muted edit | Mute a user, then edit a recent message | Error `muted_until:...`, content unchanged |
| 22G | Crisis edit | Edit a message to contain crisis language | Edit succeeds; a `safety_flags` row appears for admins |


## 23. Graduation Experience (migration 018)

Prereq: migrations 008 + 018 applied; seed scenario 11 loaded (all `grad-*@test.edu`, password `password123`). Automated: `supabase/tests/run.sh` (suite `97_graduation.sql`) and `npx jest tests/lib/graduation.test.ts tests/ui/graduation.test.tsx`.

| # | Scenario | Account / steps | Expected |
|---|----------|-----------------|----------|
| 23A | Reveal-day auto-open | grad-a1, open chat for the first time | Taken once to **Your Penn Pal journey**; going back to chat and reopening does not redirect again (banner CTA/menu still available) |
| 23B | Journey summary | grad-a1 on the graduation screen | Days together, sent/received counts, back-and-forths, reply streak, a "quiet stretch" note (seed has an 18-day silence), milestone timeline (first message, 30/100 days, 100 messages). Counts only, no message text, no names/ids anywhere |
| 23C | Mirror counts | grad-a2 | Sent/received swapped relative to a1 |
| 23D | Reduced motion | Enable OS "Reduce motion" | Timeline and reveal moment appear immediately, no movement |
| 23E | Countdown banner | grad-d1 (class of the next May 1). Needs the reveal ≤ 42 days away: set the device date within 6 weeks of May 1 | Dismissible info banner in chat; dismissing persists; no banner once available or > 6 weeks away |
| 23F | Locked journey | grad-f1 / grad-f2 (2025 + 2040) | Journey shows "opens on May 1, 2040" + days to go, no stats (later grad year wins); reveal also locked |
| 23G | Explainer + practice preview | grad-a1 → reveal form | Explainer lists mutual opt-in, what you share, withdraw rules, May-1-of-later-year, alumni mode, no pressure. "Preview what they'll see" mirrors the typed name/contact live; nothing is sent |
| 23H | One-sided, forever | grad-b1 (opted in) | Waiting screen shows the calm "Not hearing back? That's okay" card and **Close for now** (returns to chat; no nagging). grad-b2 sees nothing about b1 |
| 23I | Reveal moment | grad-c1 / grad-c2 (already mutual) | Blobs meet, partner's name/contact card pops in (static with reduced motion); alumni-mode note; **Open your journey** link |
| 23J | Alumni mode | grad-c1 sends "my email is a@b.com" | Sent (filter relaxed for this pair only); same text in any other pair is still blocked |
| 23K | Rematched | grad-e1 | Journey is for the current pair (with e2); footer shows "earlier conversations: 1 … 6 messages" — counts only |
| 23L | Partner deleted | grad-g1 (no pair) | Graduation screen shows "No journey to show right now"; no crash |
| 23M | Keepsake export | Graduation screen → Keepsake | Confirmation first; **Just my messages** (default) exports only your lines; **Both sides** adds partner lines labelled "Penn Pal" (their shared first name only after reveal). Web downloads `penn-pal-keepsake-YYYY-MM-DD.txt`; native opens the share sheet. Deleted messages excluded; no ids in the file |
| 23N | Reminder push | As admin: `select admin_send_graduation_reminders();` (or `send_graduation_reminders()` as postgres) with a registered push token on a pair whose reveal opened ≤ 14 days ago | One generic push ("Your graduation moment is here…"), no names/years; running again queues 0 (sent once per user+pair); respects quiet hours/disabled push |
| 23O | Access control | As a normal user: `select * from graduation_reminders`, `select send_graduation_reminders()`, `select get_journey_summary('<other pair id>')` | permission denied / permission denied / "Not a member of this pair" |

Scheduling: the reminder needs a daily `pg_cron` job (comment at the bottom of `018_graduation.sql`); without it only the admin RPC sends reminders.

## 24. Integration of #24–#37 (migration 024)

Prereq: `schema.sql` + `001`–`024` applied in order. Automated: `supabase/tests/run.sh` (suite `98_integration.sql`) and `npx jest`. Manual rows need two real accounts.

| # | Scenario | Steps | Expected |
|---|----------|-------|----------|
| 24A | One `match_user` | `select pg_get_functiondef('public.match_user(uuid)'::regprocedure);` | Contains the requester `FOR UPDATE` (022), `_is_paused` + `soft_pref_max_wait_hours` (020), the blocks / previous-pairs exclusions (014) and `not u.is_banned` |
| 24B | Paused user is not matched | A pauses (Settings → Take a break); B signs up | B is not paired with A; after A resumes, A is matched on the next attempt |
| 24C | Banned waiting user is never handed out | Ban a waiting user; new user signs up in the same class | New user is not paired with the banned user |
| 24D | Moderator access | Assign `moderator` (Team screen) → sign in | Reports, safety flags + counts, care alerts and the support queue load; **Team**, **Campus resources**, research export show Forbidden / are hidden |
| 24E | Analyst access | Assign `read_only_analyst` | Analytics, schools, waitlist summary and research aggregates load; care alerts / support / reports are Forbidden |
| 24F | Data export | Settings → Download my data after using support, a pause, soft prefs, consent, a check-in, a care alert | JSON has `alias`, `alias_history`, `matching_preferences`, `pause`, `terms_acceptances`, `consents`, `survey_responses`, `support_requests` (with replies), `care_alerts_filed`, `ban_appeals`; **no** partner alias/email/ids/messages, no pair id, no staff notes, no research respondent id, no warning text |
| 24G | Account deletion with data everywhere | As a matched user with rows in every feature (support, care alert, consent, survey answers, terms, alias history), Settings → Delete account | Succeeds; partner returns to waiting (or is re-matched); `select t.refs_to(...)`-style sweep (see `98_integration.sql`) finds no remaining reference to the user; ban-evasion hash (if any) remains with `banned_user_id` null |
| 24H | Notification taps | Receive a graduation reminder / support reply push on a device | Opens Graduation / My support (not the chat); push text stays generic |
| 24I | Route names | Logged out, open `/support`, `/resources` on web | `/support` = public support page; no in-app screen shadows it (in-app: `/my-support`; admin: `/support-queue`, `/campus-resources`) |
| 24J | Chat banner order | Chat with partner paused + reveal open + due check-in + stale pair | Order top → bottom: reconnecting, partner paused, reveal, graduation countdown, inactive prompt, check-in card; composer nudge / crisis card sit above the input |
| 24K | Content-safety defaults | Fresh DB: `select category, block_min_rank from safety_category_settings;` | All `block_min_rank` NULL (monitor mode); external provider `enabled = false` |
| 24L | Signup | `/signup` | One required checkbox: 18+ and Terms/Privacy; error if unticked; terms version stored as metadata and recorded after sign-in |
