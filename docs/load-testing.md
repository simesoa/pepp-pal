# Load testing, database performance & installable web (PWA)

> Status: measured on a **single local Postgres 16 (pgserver), 8 shared vCPU, 15 GB RAM, fsync on,
> default `shared_buffers`=128 MB**, with pgbench/Python clients on the *same machine*. Absolute numbers
> are therefore only indicative; the **before/after ratios and the plan shapes** are what transfer to
> Supabase. Not measured: PostgREST/PgBouncer/Supabase Auth overhead, real `pg_net`
> (stubbed, as in `supabase/tests/00_stubs.sql`), Realtime WAL decoding (`wal_level=replica` locally),
> network latency, Supabase's actual compute tiers.

## 1. Reproduce

```bash
pip install pgserver psycopg2-binary          # or any Postgres >= 14 superuser; psql + pgbench on PATH
export PGHOST=<socket dir or host> PGUSER=postgres
cd supabase/tests/perf
PERF_DB=pennpal_perf_before SKIP=022_perf_indexes ./setup.sh    # baseline: migrations 001-021, no 022
PERF_DB=pennpal_perf_after  ./setup.sh                          # everything
./run_perf.sh pennpal_perf_before before                         # markdown tables on stdout
./run_perf.sh pennpal_perf_after  after
psql -d pennpal_perf_after -f explain_hot.sql                    # EXPLAIN (ANALYZE, BUFFERS) of the hot queries
psql -d pennpal_perf_after -f unindexed_fks.sql                  # FK columns without a covering index
python3 -I concurrency.py pennpal_perf_after 32 5                # matching race / deadlock check
```

`seed.sql` creates (defaults): **20,000 users / 50 schools / 8 grad years**, 16,000 matched in 8,000 active
pairs (15 % stale > 30 d), 4,000 waiting (25 % "same school only"), 672 historical inactive pairs, blocks,
**1.2 M messages**, 960 k `rate_limit_events` and 800 k `analytics_events` (687 MB total). Each scenario runs on a
fresh `CREATE DATABASE ... TEMPLATE` clone so runs are independent. Scenario scripts: `msg_insert.pgb`
(authenticated role, RLS on, **all triggers on**: 009 guard, 010 mute+rate limit, 010 crisis detection,
`last_message_at`, push trigger with stubbed `net.http_post`), `read_mix.pgb` (app-open/chat read path:
status, pair, unread count, latest 50 messages, mark_read, presence), `register_match*.pgb`
(`register_and_match` -> `match_user`), `delete_account.pgb`, `auto_rematch.pgb`, `admin_rpcs.sql`.
`supabase/tests/97_perf_indexes.sql` is the regression test for migration 022 (part of `supabase/tests/run.sh`).

## 2. Findings (before -> after migration 022)

| # | Finding | Evidence | Fix (022) |
|---|---------|----------|-----------|
| 1 | **`match_user()` race: users double-paired and 40P01 deadlocks** when matching runs concurrently (32 sessions x 600 waiting users x 5 rounds). The requester row was never locked, so a user could be taken as partner by another session while matching on their own; two users picking each other deadlocked. | before: **802-948 users in two active pairs per 3,000 calls, 9-11 deadlocks**; after: **0 violations, 0 errors** | lock requester `FOR UPDATE` first, re-check status, partner via `FOR UPDATE SKIP LOCKED` (no wait cycle possible) |
| 2 | **No index on `pairs.user1_id` / `user2_id`.** Every RLS check on `pairs` (`user1_id = auth.uid() OR user2_id = auth.uid()`, also inside the `messages` policies), `match_user`'s "previous partner" test, `mark_read`, `get_unread_count`, admin funnel/summary seq-scanned `pairs`. | `read_mix` 947 -> **5,176 tps** (avg 33.8 -> 6.2 ms, p99 81 -> 14 ms); `register_and_match` 2.6k -> 5.8k tps; funnel(30 d) **1.67 s -> 73 ms**; summary(30 d) **4.70 s -> 206 ms** (grew 23 s / 66 s when the dataset was inflated to 40 k users: quadratic) | `pairs_user1_idx`, `pairs_user2_idx`, `blocks_blocked_user_idx` |
| 3 | **Unindexed foreign keys** -> account/pair deletion seq-scans `analytics_events` (800 k rows), `users`, `pair_reads`, ... (`unindexed_fks.sql`) | `delete_my_account_full`: **63 ms -> 3 ms**; grows linearly with analytics volume | partial/covering indexes on 11 FK columns |
| 4 | `rate_limit_events` only purged the sender's *own* old rows when they next send; users who stop never get cleaned; no time index | 960 k rows seeded; steady-state size = events from users who stopped. Purge of 896 k rows: 6.2 s (batched) | `rate_limit_events_created_idx` + `purge_rate_limit_events(days, batch)` (service_role only) |
| 5 | stale-pair scan `coalesce(last_message_at, created_at) < cutoff` could not use `pairs_active_last_message_idx` | `auto_rematch_inactive` over 1,226 stale pairs: 2.7 s -> 1.1 s (the rest is the per-pair `_rematch_pair` work: ~0.9 ms/pair) | expression index `pairs_active_activity_idx` |

Message insert throughput is **not** index-bound: with RLS + all triggers, **100 msg/s uses ~3.7 ms avg
(p99 11 ms)** and saturates at ~5 k inserts/s on 32 connections locally (50x headroom over the target). Trigger overhead at
saturation: all triggers 5,039/s, without them 7,425/s (about 32 %; rate limiter ~10 %, push ~10 %, crisis regex ~10 %, pair update ~5 %)
- no single hotspot, so no rewrite was made. 100 msg/s sustained is 8.6 M rows/day, so the 2-day / 1-day windows plus the purge job matter more than insert speed.

### Scenario table (15 s each; c = connections)

| scenario | before tps / avg / p99 | after tps / avg / p99 |
|---|---|---|
| msg insert @100/s, c8 | 98 / 4.1 ms / 10.5 ms | 97 / 3.9 ms / 11.0 ms |
| msg insert max, c32 | 5,721 / 5.6 / 14.5 | 4,935 / 6.5 / 17.1 (noise; extra index maintenance on `pairs` is not on this path) |
| read mix (6 queries), c32 | 947 / 33.8 / 81.0 | **5,176 / 6.2 / 14.1** |
| register_and_match, c16 | 2,632 / 6.1 / 15.5 | **5,807 / 2.8 / 6.1** |
| register, unmatchable (full waiting-pool scan), c16 | 2,745 / 5.8 / 13.1 | **5,570 / 2.9 / 6.4** |
| delete account, c1 | 16 / 63 ms / 73 | **339 / 2.9 / 4.7** |
| mixed: 100 msg/s + 300 reads/s + 20 signups/s | read avg 10.7 ms p99 20.6 | read avg 3.2 ms p99 5.7 (msg/signup unchanged) |

| admin RPC (20 k users, 1.2 M msgs) | before | after |
|---|---|---|
| `admin_analytics_daily(30d)` | 259 ms | 286 ms |
| `admin_analytics_retention(90d)` | 195 ms | 282 ms (noise; uses `messages_sender_created_idx`) |
| `admin_analytics_funnel(30d)` | 1,669 ms | **73 ms** |
| `admin_analytics_summary(30d)` | 4,701 ms | **206 ms** |
| `admin_get_pilot_stats` | 138 ms | 129 ms |

### Known remaining hot spots (not changed - judgement calls)
* `admin_analytics_daily` and `admin_get_pilot_stats` filter on `(created_at AT TIME ZONE 'UTC')::date`, which is not
  index-assisted: ~0.3 s at 1.2 M messages, scales linearly. Fine for a few admins; if it grows, rewrite predicates as
  `created_at >= x AND created_at < y` or keep a daily rollup table. `analytics_events` event counts do a parallel seq scan (66 ms / 800 k rows);
  `run_retention_purge` (015) already bounds it.
* `enforce_rate_limit` runs one indexed DELETE per message (~1.5 ms in the EXPLAIN, mostly page dirtying for users with backlog). It is cheap, left as is.
* `_rematch_pair` updates both users then calls `match_user` twice; concurrent rematches of *different* pairs are independent (SKIP LOCKED in `auto_rematch_inactive`), verified with 4 simultaneous cron runs: 0 errors, 0 double pairs (`auto_rematch.pgb`).
* No `pg_cron` is configured by the repo: the **rate-limit purge must be scheduled** (see below) - nothing runs it automatically.

## 3. Operational recommendations

**Schedule (Supabase SQL editor, pg_cron):**
```sql
select cron.schedule('pp-rate-limit-purge', '17 * * * *', $$select public.purge_rate_limit_events()$$);
select cron.schedule('pp-retention',        '41 3 * * *', $$select public.run_retention_purge()$$);   -- 015
```
Apply 022 in a quiet moment; on a large live DB run the `CREATE INDEX` statements as `CREATE INDEX CONCURRENTLY` (not possible inside the migration transaction).

**Compute tier (judgement, not measured on Supabase hardware):** at 20 k users / 100 msg/s peak the database CPU work measured here is small
(read mix ~6 ms avg for six queries at 32 concurrent connections after 022; inserts ~1.6 ms at saturation). Start on **Small or Medium compute** on a paid plan (never the free tier for launch:
pausing, 500 MB DB, tight connection/Realtime limits), watch CPU, connection count and Realtime message rate for two weeks, and scale up on sustained CPU > 60 %
or memory-bound cache hit < 99 %. The dataset (~0.7 GB at 1.2 M messages) fits in memory on Medium. Data growth (~9 M messages/year/20 k users) is the long-term cost, not CPU.

**Connections / pooling:** the app talks to Postgres only through PostgREST (supabase-js over HTTP), so the app itself does not hold DB connections; size is
driven by PostgREST's pool. Use the **transaction-mode pooler (port 6543)** for anything else (Edge Functions, scripts). All RPCs here are pooler-safe: no session state,
`set_config(..., true)` is transaction-local, no advisory locks or prepared-statement dependencies. Row locks taken by `match_user` are held only for the RPC's transaction
(milliseconds), so pooler transaction mode is fine. Do not open one direct connection per user.

**Realtime (not load-tested here - flag for the human):** the client opens one channel per open chat (`chat:<pair_id>`) with two `postgres_changes` listeners
(INSERT/UPDATE on `messages`, filtered by `pair_id`) plus a `broadcast` typing event (`hooks/useChat.ts`). Supabase evaluates RLS per subscriber for `postgres_changes`
(the `messages` policy runs a `pairs` lookup - now index-backed) and processes changes on a limited number of workers, so Realtime, not Postgres,
is the first limit to hit. Check the plan's *concurrent connections*, *channels per client*, *messages per second* and *postgres_changes throughput* quotas in the Supabase
dashboard against: peak concurrent open chats (~ DAU share in the evening), 100 msg/s x 2 listeners (sender + partner). Mitigations if quotas bite: send typing/presence as
Broadcast only (already), subscribe only while the chat screen is focused, and later move message fan-out to Realtime Broadcast triggered from the database
(`realtime.broadcast_changes`) instead of `postgres_changes`. Message UPDATEs (edit/delete) also fan out. Also keep `REPLICA IDENTITY` default (PK only) - the client only needs the new row.

**Load-test caveats:** pgbench clients share the CPU with the server; `commit` latency here is dominated by local fsync; the push trigger only writes a stub row (`net.calls_log`),
real `pg_net` is asynchronous but adds a queue table write; the seed bypasses triggers (`session_replication_role=replica`) so history is internally consistent but synthetic
(uniform pair activity, random text). Re-run `run_perf.sh` on a Supabase *staging* project (direct connection string) before launch.

## 4. Installable web (PWA)

What ships: `public/manifest.webmanifest` (name, `display: standalone`, `start_url`, scope, Sunroom `theme_color #6A48F0` / `background_color #FFF8E7` = `lib/theme/tokens.js`
accent/bg, 192/512 + maskable icons), `public/icons/*`, `public/sw.js`, `public/index.html` (Expo web template: manifest link, iOS `apple-mobile-web-app-*` meta tags,
apple-touch-icon, light/dark `theme-color`, `viewport-fit=cover`, service-worker registration), `components/InstallHint.tsx` + `lib/pwa.ts` (mounted in `app/(app)/_layout.tsx`;
shown once on **mobile web only**, never when installed/native/desktop; Android Chrome gets a real *Install* button from `beforeinstallprompt`, iOS shows the Share -> Add to Home Screen steps;
dismissal stored in `localStorage` key `pp.installHint.dismissed.v1`), `vercel.json` headers (`sw.js` no-cache + `Service-Worker-Allowed`, manifest `application/manifest+json`, hashed `/_expo/static` immutable, `index.html` no-cache).

**Service worker privacy rule:** caches *only* same-origin GET `/_expo/static/*`, `/assets/*`, `/icons/*` (query strings excluded except under `/assets`); never navigations/HTML, never other origins
(Supabase), never requests with `Authorization` or `Range`, only `ok` basic responses. It has no push or background-sync handler. Covered by `tests/pwa/pwa-files.test.ts`.
Stale deploys: hashed bundle names change per build and the cache name is versioned (`pp-static-v1`) - bump on any SW change.

**Verified:** `npx expo export --platform web` -> `dist/` contains `manifest.webmanifest`, `sw.js`, `icons/`, and `index.html` with the manifest link / iOS tags / SW registration (template placeholders resolved);
served `dist/` on localhost in a real browser: service worker registered (scope `/`), second load cached only `/icons/…`, `/_expo/static/css|js/…`; Jest tests for manifest, template, `vercel.json`, SW routing decisions and install-hint helpers.
**Not verified:** actual Vercel header delivery (config only validated as JSON/by test), installing on a real iOS/Android device, Lighthouse PWA audit, iOS standalone quirks.

**Limits / what the human must do**
* `assets/icon.png` is a 64x64 flat placeholder, so the PWA icons are upscaled placeholders: **replace `public/icons/*` with real artwork** (192, 512, maskable 192/512 with safe zone, 180 apple-touch).
* `app.json`/`app.config.js` were not edited (parallel PRs). Metro web "single" output picks up `public/index.html` as the template, so no config is required; if the project later moves to `web.output: "static"`, move the `<head>` tags into `app/+html.tsx`.
  `web.themeColor`/`backgroundColor` in `app.json` are ignored by Metro; the manifest is the source of truth.
* **iOS web push requires the installed PWA (iOS 16.4+), Web Push/VAPID keys and a push endpoint - not implemented here.** Native push (Expo, migration 007) is unchanged; web users get no push today.
* The app is online-only by design: no offline shell, no cached API/message data. Offline, the browser shows its normal offline page.
* Needs HTTPS (Vercel provides it); service workers do not register over plain HTTP except `localhost`.
