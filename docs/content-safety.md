# Chat content safety (migration 016)

Layered, **heuristic** safety for chat. Goals: support students in crisis, stop the clearly worst content,
nudge everyone else gently — with as few false positives as possible. Nothing here ever tells the partner
that a message was flagged, and flags never expose identities to the partner.

## Layers

| Layer | Where | What it does |
|---|---|---|
| Sender nudge | `lib/contentSafety.ts` `nudgeForMessage`, `components/SenderNudge.tsx`, mounted in `app/(app)/chat.tsx` | Before sending, a *moderate* hit in a non-self-harm category shows "This might make your Pal uncomfortable — want to rephrase?" with **Edit** / **Send anyway**. Sender-only; nothing logged. Severe text gets no nudge (the server decides). |
| Self-harm support | `lib/crisisDetect.ts` (`concern` / `acute`) | Sender sees the existing support card (988 etc.). Never blocks. |
| Server scan + flag | `scan_message_safety()`, triggers on `messages` | One `safety_flags` row per matched category: `category`, `severity`, `excerpt` (first 300 chars — same policy as 010/015), admin-only, same retention (`flags_days`). Rule ids/patterns are never stored. |
| Server block | `messages_enforce_content_safety()` (BEFORE INSERT / content UPDATE) | Severe content in categories whose *block threshold* is set is rejected with SQLSTATE `PP422`, message `content_blocked:<category>`. The message is not stored; the client shows a friendly "edit and try again". **Shipped defaults: blocking is OFF for every category (monitor mode)** — see "Turning blocking on". |
| External provider | `moderation_provider_*` | **OFF by default.** See below. |

Severity: `mild` (no action) · `moderate` / `concern` (delivered + flagged) · `severe` / `acute` (flagged, and blocked if configured; self-harm is never blocked — a CHECK constraint enforces it).

Categories: `self_harm`, `sexual_solicitation`, `sexual_harassment`, `threat`, `bullying_hate`, `grooming` (off-platform requests, secrecy, age/alone probing, photo requests), `spam_drugs`.

## Shipped defaults (monitor mode)

| | Default |
|---|---|
| Admin flagging | **ON**, all 7 categories, from `moderate` / `concern` up |
| Sender nudge (client) | **ON** (moderate, non-self-harm, non-severe text) |
| Server blocking | **OFF for every category** (`block_min_rank` NULL) |
| External provider | OFF |

Self-harm can never be blocked. Defaults live in `ci/safety-rules.src.js` (`defaultSettings`) and are asserted in `supabase/tests/98_content_safety.sql`.
Databases that already applied an earlier draft of 016 keep their stored settings (`on conflict do nothing`); run the `off` calls below to match.

## Turning blocking on (after reviewing flags)

1. Run in monitor mode; review the Admin → Safety tab by category/severity. Dismiss/handle flags; for noisy rules call `admin_set_safety_rule_enabled(rule_id, false)`.
2. When the *severe* flags of a category are almost all genuinely bad, enable blocking for that category only (admin session, audited as `safety_setting_set`):
```sql
select public.admin_set_safety_setting('threat', true, 'moderate', 'severe');               -- block severe only
select public.admin_set_safety_setting('sexual_solicitation', true, 'moderate', 'severe');
select public.admin_set_safety_setting('sexual_harassment', true, 'moderate', 'severe');
```
3. Roll back instantly with `... 'moderate', 'off')`. Blocking takes effect immediately for new sends and edits (`PP422`); no app release needed — old clients show a generic failure for a blocked send.

## One source of truth for the rules

`ci/safety-rules.src.js` → `node ci/gen-safety.js` generates `lib/safetyRules.json` (client), the GENERATED block of
`supabase/migrations/016_content_safety.sql` (rules are rows in `safety_rules`) and `supabase/tests/97_safety_vectors.sql`
from `tests/fixtures/safetyVectors.json`. Jest (`tests/lib/contentSafety.test.ts`) runs the same vectors on the client and
fails if any generated file is stale. **To change a rule: edit the source + add a vector, run the generator, run jest and `supabase/tests/run.sh`.**
A new migration (not an edit of 016) is needed to ship rule changes to an already-migrated database.

False-positive handling built in: negation ("I don't want to die"), double-quoted spans, ♪lyrics♪, joking markers (lol/haha/😂 step a hedgeable rule down one level), first-person
requirements for self-harm, targeted-only wording for ambiguous slurs, sale verbs required for drug rules. Quoted self-harm stays at `concern` (it may be a real cry for help).

## Admin

* Admin → Safety tab: category + severity filters, per-category counts, category/severity pills.
* `admin_set_safety_setting(category, enabled, flag_min, block_min)` — thresholds per category; audited (`safety_setting_set`, old+new). `block_min` null/`off` = never block; minimum `moderate`.
* `admin_set_safety_rule_enabled(rule_id, enabled)` — switch off one noisy rule (audited). Re-running 016 preserves this choice.
* Blocked attempts leave **no trace** (the INSERT rolls back, so no flag can be written). Known gap: a user repeatedly trying severe text is not visible to admins. Closing it needs an Edge Function / out-of-transaction write — deliberately not done to avoid storing more text.

## External moderation provider (design only; OFF)

Flow: `AFTER INSERT` trigger enqueues **ids only** (`moderation_provider_queue` has no text column) → `moderation_provider_dispatch()` reads the text at send time and calls `net.http_post(provider_url, {input: text}, Authorization: Bearer <key>)` →
`moderation_provider_poll()` reads `net._http_response`, maps `results[0].category_scores` (OpenAI-moderation-shaped; `category_map` is configurable) to our categories using `flag_threshold` / `high_threshold`, and writes `source = 'provider'` flags with the usual 300-char excerpt. It never blocks and never delays delivery.

Enable (admin, audited, requires `p_privacy_ack = true`):

```sql
select public.admin_set_moderation_provider('https://<provider>/v1/moderations', '<api key>', true, true, 0.5, 0.85, 20);
-- run every minute (pg_cron is NOT scheduled by the migration):
select cron.schedule('pennpal-moderation-provider', '* * * * *', 'select public.moderation_provider_tick()');
```
Disable: `select public.admin_set_moderation_provider(null, null, false, false);` (and `cron.unschedule`).

**Privacy implications — do not enable without:** (1) message text leaves your servers and is processed by a third party, which breaks the "only your Pal and our database see your messages" mental model and any E2E-style expectation; (2) privacy policy (`lib/policyContent.ts`, see `[LEGAL REVIEW REQUIRED]` comments) and any app-store privacy labels must name the provider, purpose, data, retention and region; (3) a DPA / lawyer sign-off, and an under-18/FERPA review if relevant to your schools; (4) the API key sits in `moderation_provider_config` (admin-only, never returned by RPCs, never audited) — rotate on staff changes; (5) pg_net keeps recent responses in `net._http_response` (scores only, no text); (6) provider outages must stay harmless — they are (async, retried 3×, then `failed`).
Request/response shape is untested against a live provider — verify before relying on it.

## Limits (be honest in reviews)

English only; regex heuristics (no ML) — will miss indirect/coded/non-English content and some obfuscation (e.g. letter-spaced "k i l l"); leetspeak + repeated-letter collapse are handled.
`sh.*` self-harm severity is a heuristic, not a clinical assessment. Rules were written without access to real chat data; tune from the admin flag stream (disable noisy rules, adjust thresholds).
