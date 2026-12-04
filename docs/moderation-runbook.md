# Penn Pal – Moderation & Safety Runbook

**Audience:** the people who staff the admin dashboard during the pilot and after launch.
**Status:** DRAFT operating procedure written from the code. It is **not legal advice**. Items marked **[CONFIRM]** need a decision or review by the operator / counsel / school partners. Phone numbers and contacts that are not publicly-known national lines are placeholders (`<…>`).

Penn Pal is a 1:1 anonymous chat between two college students. It has **user-generated content** (messages and an optional free-text prompt) and so must satisfy Apple App Store Guideline 1.2 and Google Play's UGC policy (**verify current rule** on both). The app already promises users, in the UI, that reports are reviewed **within 24 hours** (`locales/en.json` `safety.menu.reportReceived`). This runbook is how that promise is kept.

---

## 1. What exists in the product (verified in code)

| Capability | Where | Notes |
|---|---|---|
| Report a conversation | Chat ⋯ menu → Report conversation (`ChatMenuModal`, RPC `report_conversation`) | Reason 1–500 chars; rate limited 5/hr, 15/day; stores a **pseudonymous snapshot of the last 50 messages** in `report_evidence` |
| Report a single message | Message action → `ReportMessageModal` (reason prefixed `[msg:<id>]`) | Same RPC, includes `p_message_id` |
| Block | Chat ⋯ menu → Block & rematch (inserts into `blocks`, deactivates pair, rematches) | `match_user()` never re-pairs people who blocked each other or were paired before (014) |
| Request rematch | Chat ⋯ menu | Same exclusion |
| Identity filter | `lib/identityFilter.ts` (client) mirrored in SQL `identity_filter_blocked()` (009) | Blocks phones, emails, handles, URLs, name disclosures. English only, imperfect |
| Rate limits | 20 msgs/min, 200/hr; 5 reports/hr; register 10/hr (010) | SQLSTATE `PP429` |
| Crisis-phrase flags | DB trigger `trg_messages_flag_crisis` → `safety_flags` (open / handled / dismissed) | **Never blocks the message and never notifies the partner.** `lib/crisisDetect.ts` has a client-side matcher, but it is **not currently wired into the chat screen**, so the sender is *not* automatically shown the safety sheet; they can open it manually from chat. English-only, no negation handling (false positives expected), no obfuscation handling |
| Safety sheet | `SafetyModal`: call **988**, text HOME to **741741** | US-only resources |
| Warn | Admin → report detail → **Warn** (`admin_warn_user`) | The UI sends a **fixed** message (`admin.moderation.defaultWarning`: "A report was filed about your recent conversation. Please keep messages respectful…"). Custom text needs SQL (see §6) |
| Mute | Admin → report detail → **Mute 24h / Mute 7 days / Unmute** (`admin_mute_user`, max 720 h) | Muted user cannot send or edit messages; shown the mute-until time |
| Ban / Unban | Admin → **Users** tab (`admin_set_ban`) | Banned user is locked to the banned screen with a "Contact support" mail link (appeal path) |
| Close conversation | Report detail → **Close** (`admin_close_pair`) | Deactivates the pair, both go back to waiting, history kept, **no immediate rematch** |
| Delete conversation | Report detail → **Delete** (`admin_delete_pair`) | Deletes the pair and its messages; the report evidence snapshot survives |
| Report status | open → reviewed / resolved / dismissed (`admin_update_report_status`) | |
| Audit log | `admin_actions` table / `admin_get_audit_log` RPC | Every admin action is logged with admin id, target, time |
| Admin screens | Settings → Admin dashboard: **Stats**, **Reports**, **Users**, **Safety** tabs; `report/[id]` detail; **Analytics** | Reporter email is shown obfuscated in the list |

**Gaps to know about (not features):**
- **No automatic alerting.** Nothing emails/pushes/Slacks a moderator when a report or safety flag arrives; people must open the dashboard on a schedule (or you must add a Supabase Database Webhook on `reports` and `safety_flags`). Until alerting exists, the schedule in §2 is the only thing meeting the 24 h promise.
- **No in-app message to a user other than the fixed warning, the mute notice and the banned screen.** Ban/warning explanations are sent by email from the support mailbox (templates in §7), and the app cannot look up a user's contact except by their registered `.edu` address in the admin Users tab.
- **No separate "appeals" tooling.** Appeals arrive via the support mailbox (banned screen's "Contact support", subject "Account Suspension Appeal").
- **No automated detection of harassment, sexual content or threats** beyond the identity filter and the crisis-phrase list. Moderation of those is report-driven.
- **No age verification beyond `.edu` + email confirmation**; a `.edu` address is not proof of being an adult. Terms say users must be college students. **[CONFIRM]** policy for suspected minors (Privacy §6 says under 13s are not knowingly collected).
- Only English crisis phrases/filters.

---

## 2. Who reviews what, and how fast (response-time targets)

Targets are measured from the moment the item is created (`created_at`). They are **targets for the pilot**, designed to be stricter than the 24 h the app promises. **[CONFIRM]** with the operator that staffing can really meet them; do not promise more in public copy than you can staff.

| Queue | Owner | Check cadence | First action (acknowledge/triage) | Resolution target |
|---|---|---|---|---|
| **Safety flags** (Safety tab, self-harm phrases) | Primary on-call moderator | At least every 4 h between 08:00–22:00 local pilot time; once on waking/before bed outside those hours if you have staffed on-call | **≤ 4 h** (daytime), **≤ 12 h** worst case overnight | Mark *handled* or *dismissed* the same day |
| **Reports flagged high-severity** (threats, harassment of a person at risk, explicit content, anything mentioning self-harm, violence, abuse, minors) | Primary on-call | Same as above | **≤ 4 h** | Action decided ≤ 24 h |
| **Other reports** | Primary on-call; second moderator reviews bans | At least twice daily | **≤ 24 h** (matches the in-app promise) | Status set (reviewed/resolved/dismissed) ≤ 48 h |
| **Appeals** (support mailbox) | A moderator who did **not** take the original action | Daily on business days | Acknowledge ≤ 2 business days | Decision ≤ 7 days |
| **Support/deletion help** | Support owner | Daily on business days | ≤ 2 business days | — |
| **Legal/law-enforcement requests** | Operator/counsel only (§5) | Daily | Same day acknowledge | Per counsel |

Rules of thumb:
- **Open the Safety tab first**, then Reports, then Users.
- Read the evidence snapshot (last 50 messages) before acting; do **not** browse unrelated conversations. Admins can only see conversations through report evidence or the safety-flag excerpt (≤ 300 chars) – keep it that way and only open what you need.
- Never try to identify an anonymous user outside what the action requires. Do not contact the partner in a conversation about the other user's identity.
- Two-person rule: bans of a user with **no prior report/warning** need a second moderator's agreement unless the content is clearly criminal or an imminent danger. Log the second person in your case note.

### Staffing minimums for the pilot
- **Minimum 2 trained moderators** with admin accounts (one primary, one backup) so a single absence doesn't break the 24 h promise. Add a third before any growth beyond the pilot school(s).
- **A named on-call person for every day** the app is live, with a published (internal) rota, covering the check cadences above. Holidays and school breaks included (students are online late and on breaks).
- A named **escalation owner** (operator/founder) reachable same-day for §4 situations, and a **counsel contact** **[CONFIRM: `<counsel name/phone>`]**.
- Pilot size cap suggestion: keep invites at a number the roster can actually handle (**[CONFIRM]** e.g. ≤ a few hundred active users per on-call moderator).
- All moderators: MFA on Supabase/Expo/email accounts; sign a confidentiality agreement; complete a short training on this runbook, crisis response and anti-bias; access is revoked the day they leave (set `is_admin = false` via SQL).
- Wellbeing: reviewing distressing content is draining; rotate, limit continuous review time, and give moderators access to counselling resources **[CONFIRM]**.

---

## 3. Standard report workflow

1. Open Admin → **Reports** (open items first). Note the reason text; reporter identity is obfuscated.
2. Open the report → read the **evidence snapshot** (≤ 50 messages, pseudonymous "Reporter"/"Reported" labels). If a single message was reported (`[msg:<id>]`), start there.
3. Classify (use the same labels in your case notes):
   | Class | Examples | Default action |
   |---|---|---|
   | **A – Imminent risk** | stated plan/intent to end own life or harm others, abuse in progress, a minor in danger | §4 immediately; do not wait to finish triage |
   | **B – Severe violation** | threats, sexual content/solicitation, hate, doxxing/attempted de-anonymisation with intent, grooming | Ban (+ close conversation), preserve evidence, consider §5 |
   | **C – Moderate** | harassment, repeated insults, pressure to reveal identity, spam | Warn → mute (24 h, then 7 d) → ban on repeat |
   | **D – Not a violation / uncomfortable match** | mismatch, awkwardness | Dismiss; tell the reporter via support only if they wrote in; remind that **Block & rematch** exists |
4. Act using the buttons on the report page: **Warn**, **Mute 24h/7 days**, **Close** conversation (separates the pair, keeps history), **Delete** conversation (only when you do not need the messages and counsel agrees; the evidence snapshot is kept regardless), and Users tab → **Ban**.
5. Set the report status (*reviewed* / *resolved* / *dismissed*).
6. Write a case note (see §6) in your tracker (outside the app; keep message **content out of the tracker**, use report id + class + action + reason).
7. If the user was banned or muted, send the matching template (§7) from the support mailbox. The app does not email them.
8. Check the Audit log occasionally for anomalies (moderator misuse).

### Escalation ladder for repeat behaviour (class C)
Warn (fixed in-app text) → Mute 24 h → Mute 7 d → Ban. Skip steps for class B. Count prior warnings in `user_warnings` / audit log.

### Safety-flag workflow
1. Safety tab → open the flag: it shows the excerpt (≤ 300 chars) and pair id; use the pair id to find the related report if any, or open the conversation evidence only via a report. **If no report exists you only have the excerpt.**
2. Decide: **false positive** (negation, quoting, song, figure of speech) → *dismissed*; **genuine distress, no imminent plan** → class below; **imminent** → §4.
3. Remember: the sender was **not** automatically shown any resources (the client matcher is not wired up; they only see the safety sheet if they open it), and the partner was **not** told. The product deliberately never contacts the sender about the flag. If you want proactive outreach (e.g. a supportive email), note the sender is anonymous to you except via their registered `.edu` address in the Users tab: only do this under §4 and with the operator's approval **[CONFIRM]** (it de-anonymises the user to you).
4. Mark *handled* (acted on) or *dismissed*.

For non-imminent distress, do not ban; supportive resources are already presented in the app. Consider warning the *partner* only via their own report, never from the flag.

---

## 4. Imminent-risk escalation (self-harm, violence, abuse)

**Definition:** a credible, specific risk to someone's life or safety happening now or very soon (a plan, means, timing, goodbye messages, or a named person to be harmed), or ongoing abuse of a minor.

Penn Pal is anonymous and not a crisis service; the Terms state it is not a mental health service. The platform usually **cannot** locate the user. What you can do:

1. **Do not delay for paperwork.** Escalate to the escalation owner immediately (phone, not just email) **[CONFIRM: `<escalation owner phone>`]**.
2. **Resources the user can use now (US):** **988 Suicide & Crisis Lifeline** (call or text 988; chat at 988lifeline.org); **Crisis Text Line** (text HOME to 741741); **911** for immediate danger. Those are already in the app's safety sheet. For non-US users **[CONFIRM]** supply local equivalents; the app currently only has US resources.
3. **Local campus resources:** keep a list for each pilot school: counselling centre, campus safety/police number, after-hours crisis line, Dean of Students / Title IX office **[CONFIRM: `<school → contacts>`]**. Agree with each school **before** the pilot starts: who we may call, what we may disclose, and whether they want to be told. Penn Pal is not affiliated with any school unless that agreement exists.
4. **Outreach to the at-risk user:** the only channel is their registered `.edu` email (visible to admins in the Users tab). A short supportive message with the resources above (template §7.4) is reasonable when the operator approves. Do not reveal what the partner said or that the conversation was reviewed in detail beyond "we noticed a message that worried us".
5. **When law enforcement / emergency services are appropriate:** when there is a credible imminent threat to life/safety **and** you have a way to identify/locate the person (registered `.edu` email, campus, any location the user disclosed in the chat) **[CONFIRM with counsel]**. Contact the **campus safety/police** of the user's school or **911 / local police** with the minimum necessary facts (what was said, when, the registered school email, the school). US law (e.g. the Stored Communications Act) generally permits providers to disclose to law enforcement in a good-faith emergency involving danger of death or serious injury; many providers use an emergency-disclosure process. **This is a legal question; have counsel confirm the exact policy before launch.** Do not wait for a subpoena in a true emergency, but log everything.
6. **Child safety:** if a user appears to be a minor in danger, or any child sexual abuse material appears (US providers have a mandatory reporting duty to NCMEC's CyberTipline **[CONFIRM with counsel]**), stop, **preserve** the evidence, and escalate to counsel the same day. Do not forward the material to colleagues.
7. **Protect the partner:** close the conversation (so the partner is not left in a harmful situation) and offer them the safety sheet through support if they contact us. The partner is not told about the other user's flag.
8. **Record** (§6): time of discovery, what you saw (reference by report/flag id), who was contacted and when, outcome.
9. **After:** debrief within 48 h; update this runbook; offer wellbeing support to the moderator.

---

## 5. Legal requests and evidence retention

### What the system keeps (verified in code)
| Data | Retention behaviour |
|---|---|
| Messages | Kept while the pair/accounts exist. **Deleting an account cascades and deletes the conversation for both users** (`messages` FK is `on delete cascade`). Admin "Delete conversation" also removes messages |
| Report + `report_evidence` snapshot (≤ 50 messages, pseudonymous) | **Survive account deletion**; user ids become null (`on delete set null`) |
| Safety flags (excerpt ≤ 300 chars) | Survive; sender/pair ids become null on deletion |
| `admin_actions` audit log, `user_warnings` | Audit log kept (admin/target ids set null on user deletion); warnings are deleted with the user |
| `analytics_events` | Kept, unlinked on deletion; no message content or PII |
| Rate-limit events | Pruned by the app's own routine; per-user, deleted with the user |
| Push tokens/prefs | Deleted with the user |

**There is no automatic purge schedule** for reports, evidence or flags. **[CONFIRM]** a retention rule with counsel (suggested starting point: close-out reports retained up to 12 months; evidence for criminal matters or open legal holds retained until released; document it in the Privacy Policy). Whatever you choose, implement it as a scheduled SQL job and write it down.

**Policy mismatch to fix:** `lib/policyContent.ts` Privacy §4 says deleted accounts' "profile is anonymised… message content may be retained in anonymised form". The code instead deletes the conversation and keeps only report evidence/flags. Align the text with the code (or the code with the text) **before launch** – see `docs/assets/store-questionnaires.md`.

### Handling evidence
- Store case notes and any exports in an access-controlled place, not in chat tools. Include report id, class, action, timestamps, moderator, and rationale; exclude full message text unless required.
- **Legal hold:** if you receive a preservation request or reasonably anticipate litigation/investigation, do **not** run "Delete conversation" or let the user delete-and-wipe: capture the report evidence (it survives account deletion) and tell counsel. An account deletion by the user will still delete live messages, so preserve the snapshot first. **[CONFIRM]** the procedure.
- Never copy conversations to personal devices or email.
- Law-enforcement/legal requests: do not respond yourself. Forward to the operator/counsel the same day, acknowledge receipt only, log it. Disclose only what counsel approves; the app stores minimal PII (`.edu` email, grad year, school domain, messages, push token, IP is not stored by the app but is in Supabase auth/infra logs).

---

## 6. Records and case notes

Keep a private tracker (spreadsheet or helpdesk) with one row per case:
`case id | report/flag id | opened (UTC) | class A–D | action(s) | moderator | second reviewer | user notified? (template) | appeal? | closed (UTC)`.
No message text in the tracker. Review the tracker weekly: time-to-first-action against §2 targets, repeat offenders, false-positive rate of the crisis flag, and appeal reversals.

If you need a **custom warning** text (the UI sends the fixed default), insert it directly as a privileged SQL-editor user: `insert into public.user_warnings(user_id, message) values ('<user-uuid>', '<message, 1–1000 chars>');` (the app shows unacknowledged warnings once). `admin_warn_user()` cannot be used from the SQL editor because it requires an authenticated admin session. This bypasses the audit log, so record it in the tracker. Prefer the standard text unless counsel approves otherwise.

---

## 7. Message templates (support mailbox)

Tone: calm, specific, respectful, no accusations beyond what is needed, no details that would identify the other user. Replace `<…>`. Have counsel approve before launch **[CONFIRM]**.

### 7.1 Warning (class C, first time)
> Subject: A note about your Penn Pal conversation
>
> Hi,
>
> We received a report about a recent conversation and reviewed it. Some of the messages didn't follow our Community Guidelines (<respect / staying anonymous / no explicit content>).
>
> This is a warning, not a suspension. Please keep conversations kind and anonymous. Repeated or serious violations can lead to a temporary mute or the end of your access to Penn Pal.
>
> You can read the guidelines here: <SITE_URL>/guidelines. If you think we've got this wrong, reply to this email and a different team member will take a look.
>
> – The Penn Pal team

### 7.2 Mute
> Subject: Your Penn Pal messaging is paused for <24 hours / 7 days>
>
> Hi,
>
> Following a report we reviewed, your ability to send messages is paused until <date/time>. You can still read your conversation and use Settings. After that time messaging returns automatically.
>
> Please review our guidelines: <SITE_URL>/guidelines. If you believe this was a mistake, reply and we'll have someone else review it.
>
> – The Penn Pal team

### 7.3 Ban / suspension
> Subject: Your Penn Pal account has been suspended
>
> Hi,
>
> After reviewing reports about your account, we've suspended it because of <short reason category, e.g. "messages that broke our rules on harassment">. You won't be able to use Penn Pal while the suspension is in place.
>
> If you think this is a mistake, you can appeal by replying to this email within 30 days. Please tell us what you'd like us to consider. A team member who wasn't involved in the original decision will review your appeal and reply within 7 days.
>
> You can delete your account at any time from the app's Settings, or at <SITE_URL>/delete-account.
>
> – The Penn Pal team

*Note: the banned screen in the app tells the user to contact support and mentions the Community Guidelines; it does not state a reason. Do not put the other user's details in the email.*

### 7.4 Supportive outreach (imminent-risk or genuine-distress, operator-approved only)
> Subject: Checking in from Penn Pal
>
> Hi,
>
> We noticed a message in the app that made us worried about how you're doing. We're not able to see who you are beyond your school email, and we're not a crisis service, but we want you to have support right now.
>
> • In the US, you can call or text **988** (Suicide & Crisis Lifeline) any time, or text **HOME to 741741** (Crisis Text Line).
> • If you are in immediate danger, call **911** or your local emergency number.
> • Your campus counselling centre: <school resource> (after hours: <number>).
>
> You're welcome to reply to this email.
>
> – <first name>, Penn Pal

### 7.5 Appeal – outcome (upheld / reversed)
> Subject: Your Penn Pal appeal
>
> Hi, we've reviewed your appeal. <We're reversing the suspension — your account is active again. / We've decided to keep the suspension in place because <reason category>. You can reply once more if you have new information.> – The Penn Pal team

### 7.6 Reporter acknowledgement (only if they wrote in)
> Thanks for letting us know. We reviewed what you reported and took the steps we judged appropriate. For everyone's privacy we can't share details of what we did. Remember you can always use **Block & rematch** from the chat menu to leave a conversation.

---

## 8. Appeals

- Entry: support mailbox (the banned screen's "Contact support" opens an email with subject "Account Suspension Appeal"; mutes/warnings can be answered by replying to the template).
- Reviewer: not the moderator who took the action; second opinion from a lead/operator for bans of accounts with no prior warning.
- Window: accept appeals up to **30 days** after the action **[CONFIRM]**; decision ≤ 7 days.
- Outcome: upheld / reversed / reduced (e.g. ban → mute). To reverse: Users tab → **Unban**; Mute → **Unmute**. Record in the tracker and send template 7.5.
- Repeat appeals: one follow-up with new information is allowed; after that the decision is final.
- Appeals about suspected minors, threats to others or imminent-risk matters go to the operator/counsel instead of the normal reviewer.
- Track overturn rate; if > 10–15% of bans are reversed, retrain on the criteria.

---

## 9. Apple 1.2 / Google UGC mapping (what to show reviewers)

| Requirement (verify current wording) | Penn Pal evidence |
|---|---|
| Method for filtering objectionable material | Identity filter (client + SQL), crisis detection, rate limits, `.edu`-only sign-up |
| Mechanism to report offensive content with timely responses | Chat ⋯ → Report conversation / per-message report; 24 h in-app promise; this runbook's §2 targets |
| Ability to block abusive users | Chat ⋯ → Block & rematch (blocked pairs never re-matched) |
| Published contact information | `<SITE_URL>/support`, support mailbox; reachable from Settings and policy pages |
| Terms/EULA prohibiting objectionable content and abusive users | Terms §3 (acceptable use), Guidelines; no-tolerance wording **[CONFIRM with counsel]** |
| Account deletion | Settings → Delete account; `<SITE_URL>/delete-account` |

Be prepared to demonstrate each flow on the demo account (see `docs/assets/store-questionnaires.md` §4) and to show the admin dashboard if a reviewer asks how reports are handled.

---

## 10. Launch checklist for moderation

- [ ] ≥ 2 moderators with `is_admin = true`, MFA on, trained on this runbook
- [ ] On-call rota published for the first 4 weeks including weekends
- [ ] Escalation owner and counsel contacts filled in (§4) **[CONFIRM]**
- [ ] Campus resource list per pilot school (§4)
- [ ] Support mailbox monitored; templates (§7) loaded as saved replies
- [ ] Retention/legal-hold policy decided (§5); Privacy Policy matches the code
- [ ] Alerting (optional but recommended): Database Webhooks on `reports` and `safety_flags` inserts → shared inbox/Slack
- [ ] Dry run: file a test report and a test crisis phrase from two test accounts; confirm they appear in Reports/Safety within a minute, practise Warn → Mute → Ban → Unban, and the support-mail round trip
- [ ] Weekly review meeting scheduled for the first 8 weeks
