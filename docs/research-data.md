# Research & data collection (migration 021)

**Status:** DRAFT written from the code. Not legal advice. Items marked **[REVIEW]** need a lawyer and/or an IRB/ethics board.

Penn Pal's promise is anonymity. "Collecting data" therefore means **only consented, privacy-preserving** collection. We do **not** read message contents for research, do not expose identities, and do not sell or share data.

## 1. Consent layer
| Choice | Default | Stored in | Effect |
|---|---|---|---|
| Product analytics | **ON** (opt-out; `research_settings.analytics_default_on`) | `research_consents`, `research_consent_log` | `log_event()` becomes a no-op once off. Optional deletion of the user's `analytics_events`. |
| Research participation | **OFF** (opt-in) | same + `research_respondents` | Enables check-ins/surveys and inclusion in aggregates/exports. |

- Versioned: the server only accepts a grant naming the CURRENT version (`research_current_versions()` / `CONSENT_VERSIONS` in `lib/surveys.ts`; a jest test fails on drift). Bump both when `RESEARCH_DISCLOSURE` (`lib/policyContent.ts`) changes.
- Every change is appended to `research_consent_log` (kind, granted, version, time).
- **Revoking research**: the pseudonym row is deleted and existing responses are unlinked (`respondent_id = null`) immediately, so they leave all aggregates/exports. The user chooses whether to also delete the responses. Re-consenting issues a NEW pseudonym.
- **Effect on admin analytics**: opted-out users' events are not recorded, so `admin_get_pilot_stats().event_counts` under-counts by their share. The 013 trend/funnel/retention/time-to-match RPCs read core tables and are unaffected.
- **[REVIEW]** whether analytics may be opt-out (EU/UK ePrivacy/GDPR may require opt-in). Switch with `update research_settings set analytics_default_on = false`.

## 2. What is collected (data dictionary)
| Table.column | Meaning | Who can read |
|---|---|---|
| `research_consents.*` | per-user choices, versions, timestamps | the user (RPC) |
| `research_consent_log.*` | append-only consent history | service role only |
| `research_respondents.respondent_id` | random UUID pseudonym, exists only while consent is on | service role only; admin RPCs never return the user_id↔respondent_id mapping |
| `surveys.*` | admin-defined, versioned questions (`scale`, `choice`, `text`) | users get the due one via RPC |
| `survey_responses.user_id` | owner (own access / deletion / cascade) — **never exported** | the user |
| `survey_responses.respondent_id` | pseudonym used for analysis; null after revoke | admin RPCs (aggregates/dataset only) |
| `survey_responses.answers` | scale + choice answers `{question_id: value}` | aggregates / dataset |
| `survey_responses.free_text` | text answers, kept apart; identity-filtered (emails/phones/handles rejected) | excluded from exports by default |
| `survey_responses.anchor_ref` | which match/reveal the answer relates to (pair id) — never exported | nobody via RPC |
| `survey_dismissals` | which check-in a user dismissed | the user's own row |

Seeded check-ins (inactive until an admin activates them): `checkin_2w` (2 weeks after match), `checkin_8w` (8 weeks), `checkin_post_reveal` (3 days after the user's own reveal confirmation). End-of-semester: `admin_save_survey(..., p_anchor => 'fixed_date', p_due_on => <date>)`. A check-in is due from `anchor + offset_days` for `window_days` (default 21), then expires.

**Dataset export** (`admin_research_export_dataset`, long format): `respondent_id, survey_key, survey_version, submitted_date, grad_year, school_domain, question_id, value`. Consented respondents only; no user id/email/pair id; date not time; surveys with <k respondents omitted; `school_domain` set to NULL unless its cell ≥ k, then `grad_year` NULL unless its (school, year) cell ≥ k; free text only if explicitly requested (logged in `admin_actions`).

**Aggregates** (`admin_research_aggregate`): k = 10 (`research_min_cell()`, not configurable from the UI). Cells <k hidden; if exactly one cell in a distribution is hidden, the smallest shown cell is hidden too (no differencing); groups <k dropped and, if exactly one group dropped, the smallest kept group dropped as well. Grouping by school only shows schools with ≥ k respondents. Text questions are never aggregated. Note: an admin who combines several queries over time, or who knows the number of users from other dashboards, may still be able to narrow down small groups — keep exports within the research team.

## 3. Retention
- Analytics events: 400 days (`retention_settings.analytics_days`, migration 015; text in `lib/policyContent.ts`).
- Survey responses: **730 days default** (`research_settings.responses_days`, floor 30), purged by `purge_old_survey_responses()` — schedule with pg_cron (`'41 3 * * *'`) or the admin RPC `admin_run_survey_purge`. **[REVIEW]** choose the real window.
- Account deletion cascades to responses, pseudonym and consent records. **[REVIEW]** whether proof-of-consent must outlive the account.
- `export_my_data()` (012) does **not yet** include survey responses; `get_my_survey_responses()` exists for that. **[REVIEW]** add to the access/portability export.

## 4. IRB / ethics
Survey data on loneliness/wellbeing from students is human-subjects data. **If it will be used for publication, a thesis, or shared with outside researchers, IRB (or equivalent) approval or an exemption determination is required BEFORE use**, and the consent text will likely need IRB-approved wording. Internal product improvement alone may not need it — the institution decides, not us. Also ask the IRB about: minors/age (18+ gate exists), vulnerable-population safeguards for the safety follow-up, and data-sharing agreements with partner schools.

## 5. Review checklist
Lawyer: analytics opt-out vs opt-in by region; consent wording; retention windows; no-sale/no-share statements; GDPR/CCPA rights for survey data; FERPA if schools are involved.
IRB: protocol, consent language, risk of distress, data security, publication plan.
Product: **licensing** — the loneliness items are custom wording, NOT a licensed/validated scale (e.g. UCLA-3 requires checking its terms of use before claiming it). Do not describe results as a validated measure. NPS is a generic question.
Safety: the "Would you like to talk to someone?" answer shows resources immediately; **nobody is notified or contacts the user** and the answer is not tied to any outreach. If outreach is wanted, it needs a separate, explicit consent and a staffed process. The resources route is `RESOURCES_ROUTE` in `lib/surveys.ts` (falls back to a 988 button; US-only).
