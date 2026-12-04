/**
 * Policy copy shared by in-app screens (app/(app)/policy/*) and the public
 * web pages (app/(public)/*). Contact/legal values come from lib/config.ts.
 */
import type { PolicySection } from '@/components/PolicyScreen';
import { SUPPORT_EMAIL, LEGAL_ENTITY, LEGAL_STATE, POLICY_EFFECTIVE_DATE, MIN_SIGNUP_AGE } from '@/lib/config';

export const POLICY_LAST_UPDATED = POLICY_EFFECTIVE_DATE;

// [LEGAL REVIEW REQUIRED] Every statement in the three policies below was
// written from the code (see docs/launch-gaps / PR description for the list of
// statements counsel must confirm). Retention windows mirror the DEFAULTS in
// supabase/migrations/015_launch_gaps.sql (retention_settings) – if an admin
// changes them, update this text. Do not publish before legal review.
export const PRIVACY_SECTIONS: PolicySection[] = [
  {
    body: 'Penn Pal ("we", "us") is committed to protecting your privacy. This policy explains what information we collect, why we collect it, who can see it, how long we keep it, and what choices you have.',
  },
  {
    // [LEGAL REVIEW REQUIRED] completeness of the data inventory; "no real name/phone/location".
    heading: '1. Information we collect',
    body: 'Account: your school (.edu) email address, the school domain derived from it, your graduation year, and the login credentials managed by our authentication provider (we do not store passwords in plain text). Optional: a short prompt you choose to write about what you are going through. Conversations: the messages you send and edit in the app, read/typing status, and details of conversations such as who you are matched with. Reports and safety: if you or your partner reports a conversation, we keep the report reason and a snapshot of recent messages from that conversation; we also automatically flag messages containing certain crisis-related phrases (see section 4). Notifications: if you allow notifications, a push-notification token for your device. Usage: anonymous in-app events (for example "signup completed" or "message sent") that are linked to an internal account identifier but do not contain message text or your email. Diagnostics: if enabled in the build you are using, crash and error reports (see section 7). We do not collect your real name, phone number, precise location, contacts, or social media identifiers.',
  },
  {
    // [LEGAL REVIEW REQUIRED] purposes; "do not sell/share for marketing/advertising".
    heading: '2. How we use your information',
    body: 'We use your email and graduation year to create your account, verify that you are a student at an eligible school, and match you with a partner in your graduating class. We store your messages to deliver them to your partner. We use reports, crisis-language flags and, where needed, the related messages to keep users safe, enforce the Community Guidelines, and respond to legal requests. We use push tokens to send notifications you have allowed. We use anonymous usage events and crash reports to understand whether the app works and to fix problems. We do not sell your personal data, and we do not use it for advertising or share it for marketing.',
  },
  {
    // [LEGAL REVIEW REQUIRED] accuracy of the anonymity statements; admin visibility of email.
    // [LEGAL REVIEW REQUIRED] (migration 017) optional school visibility: confirm the "only when both opted in / minimum school size" wording; the minimum is an admin setting (identity_settings.min_school_users, default 25).
    heading: '3. Anonymity and who can see your information',
    body: 'Your matched partner never sees your email address, school email domain or graduation year, and only sees a randomly generated nickname (alias) for you. If you choose to show your school (a setting that is off by default), your partner sees the name of your school only when you have both opted in, and only when enough students at that school use Penn Pal that you cannot be singled out; it is never shown otherwise. Automated filters try to prevent identity-revealing content from being sent (they are not perfect). Your identity is only revealed to your partner if you both choose the graduation reveal. A small number of Penn Pal administrators and moderators can see account details, including your email address, and can review reported conversations and flagged messages in order to protect users. Administrator actions are logged. Our service providers (section 7) process data on our behalf.',
  },
  {
    // [LEGAL REVIEW REQUIRED] crisis-language flagging disclosure (consent, wording, duty-of-care expectations).
    // [LEGAL REVIEW REQUIRED] (migration 016) automated checks for harassment, threats, sexual content, grooming-like
    // patterns and spam, incl. blocking of the most serious messages before delivery. Wording, consent basis, and whether
    // "blocked messages are not stored" should be stated need lawyer review.
    // [LEGAL REVIEW REQUIRED] EXTERNAL MODERATION PROVIDER (OFF by default, see docs/content-safety.md): if the
    // operator ever enables it, message text is sent to a third-party moderation API. Before enabling, this section
    // and the sub-processor list MUST name the provider, purpose, data sent, retention and location, and a DPA is needed.
    // No such statement is made below because the feature is off.
    heading: '4. Safety flagging of crisis language',
    body: 'When a message contains certain phrases that may indicate self-harm or suicide, our system automatically records a safety flag that includes the first 300 characters of that message, which administrators can see. This is automatic matching of phrases, not a person reading every message, and it does not catch everything; flagged messages are still delivered to your partner. We use the same kind of automatic matching to look for harassment, threats, sexual content, pressure to move off the app, and spam. These flags also include the first 300 characters and are visible to administrators. If a message contains very serious content (for example explicit sexual requests or threats of violence), it may be blocked before it is delivered; it is not stored, and you can edit it and try again. We may also gently suggest rewording a message before you send it; that suggestion is shown only to you. Penn Pal is not a crisis service and does not monitor messages in real time. If you are in crisis, call or text 988 (US) or contact local emergency services.',
  },
  {
    // [LEGAL REVIEW REQUIRED] retention periods (must match retention_settings defaults), backups, legal holds, deletion statement.
    // KNOWN GAP (integration PR): no purge job exists yet for support requests, care alerts, appeals, ban-evasion flags or alias history; (f) says so honestly. Decide windows with counsel, then add them to purge_resolved_moderation_data().
    heading: '5. Data retention and deletion',
    body: 'We keep your account data and conversations while your account exists. You can delete your account in Settings at any time. When you do, your login credentials, profile, preferences, push tokens, and the conversation with your current and past partners that is stored under your account are permanently deleted, which removes that conversation for both you and your partner; your partner is returned to the waiting list and may be rematched. We retain some information after deletion for safety and legal reasons, with your account identifier removed: (a) reports and the snapshot of messages attached to them are kept until 365 days after the report is closed, and open reports are kept until they are closed; (b) crisis-language flags, including the message excerpt, are kept until 365 days after an administrator handles them; (c) anonymous usage events are kept for up to 400 days and are no longer linked to you after deletion; (d) administrator action logs are kept without a fixed deletion date; (e) research survey answers are deleted when you delete your account and otherwise after 730 days; (f) support requests, ban appeals and ban-evasion flags have no automatic deletion date (support requests and appeals are deleted with your account), and the one-way hash of the email of a removed account is kept as described in section 8a. Our hosting provider may keep encrypted backups for a limited period after deletion. We may keep data longer where the law requires or to handle a legal claim or an emergency. You can also email us to ask for deletion if you cannot access the app.',
  },
  {
    // [LEGAL REVIEW REQUIRED] user rights, jurisdictions (CCPA/GDPR/state laws), response times.
    heading: '6. Your choices and rights',
    body: `You can download a copy of your own data (your profile and nickname, your preferences, the messages you sent, your support requests and replies, your agreements and consents, your survey answers and your reports) from Settings; it does not include your partner's messages or identity. You can turn notifications off in your device settings or in the app, and you can delete your account in Settings. Depending on where you live, you may have additional rights such as to access, correct, delete, or object to the use of your information. To exercise any right or to ask a question, email ${SUPPORT_EMAIL}; we will respond within a reasonable time. Product analytics and optional research participation (surveys and anonymized statistics) are separate choices you can change at any time under Settings > Research & data; research participation is off unless you turn it on.`,
  },
  {
    // [LEGAL REVIEW REQUIRED] processor list, international transfers, security claims, Sentry config.
    heading: '7. Service providers and security',
    body: 'We use Supabase to host our database and authentication, which encrypts data in transit (TLS) and at rest, and Row Level Security so that you can only access data belonging to your account and your matched pair. If you allow notifications we use Expo\'s push service and Apple or Google\'s notification services to deliver them; notifications contain a generic title and text, not your message. If error reporting is enabled in your build, we use Sentry to receive crash and error reports tied to a random account identifier, with request data, email addresses and message text removed before they are sent. These providers process data on our behalf and may store it outside your country. No system is perfectly secure.',
  },
  {
    // [LEGAL REVIEW REQUIRED] age threshold and COPPA wording; must match MIN_SIGNUP_AGE in lib/config.ts.
    heading: '8. Age',
    body: `Penn Pal is intended for adult college students. You must confirm that you are ${MIN_SIGNUP_AGE} or older when you sign up, and we record that confirmation with the date. We do not knowingly collect information from anyone under ${MIN_SIGNUP_AGE}. If you believe a minor has created an account, please contact ${SUPPORT_EMAIL} and we will review and remove it.`,
  },
  {
    // [LEGAL REVIEW REQUIRED] acceptance record, ban hash retention (no fixed deletion date), waitlist data, "no device fingerprinting" claim; mirrors migration 019_trust_safety.sql.
    heading: '8a. Terms acceptance, removed accounts and school waitlists',
    body: 'We record which version of these Terms and this Privacy Policy you accepted, when, and on which platform (iOS, Android or web), and we may ask you to accept a new version when it changes. If an account is removed for breaking the Community Guidelines, we keep a one-way, salted hash of the normalized email address (lower-case, without any "+tag") so the same address cannot simply register again; this hash is kept after account deletion, cannot be turned back into your address, and is removed if the ban is lifted. We do not use device fingerprinting for this. A removed user can send us one appeal at a time, which administrators and moderators can read. If your school is not open yet and you join its waitlist, we count you toward that school and store a salted hash of your email only to avoid double counting; we store your readable email address only if you tick the box asking to be told when your school opens.',
  },
  {
    // [LEGAL REVIEW REQUIRED] nickname/school visibility, support requests, take-a-break, "worried about your Pal" alerts, matching preferences; mirrors migrations 017, 020, 023.
    heading: '8b. Nicknames, support requests, breaks and care alerts',
    body: 'Nickname: each account gets a randomly generated nickname that your partner sees instead of any name; we keep a log of your past nicknames, visible only to administrators, so we can investigate abuse. Support requests: if you contact support from the app we store your message, its category, your app version and platform, and our replies; administrators and moderators can read them, and they see your account email address only if you tick the box allowing an email reply. Taking a break: if you pause, we store that you are paused and the date you chose; your partner is told you are on a break and sees a return date only if you chose to share it, and you receive no notifications while paused. Matching preferences: optional preferences (such as same school, time-of-day, time zone and interests) are used only to choose a partner and are never shown to your partner, except the chat style you choose to share. Care alerts: if you tell us you are worried about your partner, we store which conversation it is about and the type of concern you chose; administrators and moderators can read it and may follow up, and your partner is not told who raised it.',
  },
  {
    heading: '9. Changes to this policy',
    body: 'We may update this policy from time to time. We will notify you of significant changes via the app. Continued use of Penn Pal after changes constitutes acceptance of the updated policy.',
  },
  {
    heading: '10. Contact',
    body: `Questions? Email us at ${SUPPORT_EMAIL}.`,
  },
];

export const TERMS_SECTIONS: PolicySection[] = [
  {
    body: 'By using Penn Pal you agree to these Terms of Service. Please read them carefully.',
  },
  {
    // [LEGAL REVIEW REQUIRED] age representation (MIN_SIGNUP_AGE) and eligibility.
    heading: '1. Eligibility',
    body: `You must be at least ${MIN_SIGNUP_AGE} years old and a current college student with a valid .edu email address to use Penn Pal. By creating an account you represent that this is true, and you confirm your age when you sign up.`,
  },
  {
    heading: '2. Account',
    body: 'You are responsible for maintaining the security of your password. You may not share your account with another person. Each student is limited to one account.',
  },
  {
    heading: '3. Acceptable use',
    body: 'Penn Pal is a private emotional support platform. You agree not to use it to harass, threaten, or abuse your matched partner; share sexually explicit content; attempt to identify your matched partner before graduation; spam or send unsolicited commercial messages; circumvent any safety or technical measures; or violate any applicable law.',
  },
  {
    heading: '4. Anonymous match',
    body: 'You are matched with one partner per matching cycle. We do not guarantee a match will be available immediately. Matches are made by graduation year only. We do not guarantee any particular quality or compatibility of match.',
  },
  {
    // [LEGAL REVIEW REQUIRED] moderation rights, automated flagging, retention reference.
    heading: '5. Reporting and moderation',
    body: 'We reserve the right to review conversations that have been reported, and messages that our system automatically flags for crisis-related language, to warn, mute or ban accounts that violate these terms, and to preserve data for safety and legal purposes for the periods described in our Privacy Policy. Reporting a conversation does not guarantee action, but we aim to review reports promptly. Automated flagging is limited and is not a substitute for reporting.',
  },
  {
    // [LEGAL REVIEW REQUIRED] disclaimers and limitation language; enforceability varies by jurisdiction.
    heading: '6. Disclaimers',
    body: 'Penn Pal is not a mental health service, crisis line, or substitute for professional help, and we do not monitor conversations in real time. If you are in crisis please call or text 988 (US) or contact your local emergency services. We provide the service "as is" without warranty of any kind.',
  },
  {
    // [LEGAL REVIEW REQUIRED] limitation of liability.
    heading: '7. Limitation of liability',
    body: 'To the maximum extent permitted by law, Penn Pal and its creators shall not be liable for any indirect, incidental, or consequential damages arising out of your use of the app.',
  },
  {
    heading: '8. Changes',
    body: 'We may modify these terms at any time. Continued use of the app after changes constitutes acceptance. We will provide notice of material changes within the app.',
  },
  {
    heading: '9. Governing law',
    body: `Penn Pal is operated by ${LEGAL_ENTITY}. These terms are governed by the laws of ${LEGAL_STATE}, United States, without regard to conflict of law principles.`,
  },
  {
    // [LEGAL REVIEW REQUIRED] deletion/termination terms are not stated here; confirm whether needed.
    heading: '10. Contact',
    body: `For questions about these terms, contact ${SUPPORT_EMAIL}.`,
  },
];

export const GUIDELINES_SECTIONS: PolicySection[] = [
  {
    body: 'Penn Pal is built on trust and human connection. These guidelines exist to keep it that way. Violating them may result in your account being suspended or removed.',
  },
  {
    heading: 'Be kind',
    body: 'Your Penn Pal is a real person going through their own college journey. Treat them with the same respect you would want. Harassment, insults, and cruelty of any kind will not be tolerated.',
  },
  {
    heading: 'Stay anonymous',
    body: 'Do not share your real name, phone number, email, social media handles, school name, or any other information that could identify you. (If you choose to show your school in Settings, Penn Pal displays it for you, and only when you both opted in.) This protects both of you and preserves what makes Penn Pal special. Automated filters are in place, but they are not perfect — please act in good faith.',
  },
  {
    heading: 'No explicit content',
    body: 'Penn Pal is not a dating or adult platform. Sexual content, solicitation, or any content inappropriate for a general audience is prohibited.',
  },
  {
    heading: 'No threats or violence',
    body: 'Threatening language, encouragement of self-harm, or any content that could endanger you or your partner is prohibited. If you or someone else is in immediate danger, please call emergency services.',
  },
  {
    heading: 'No spam',
    body: 'Repeated, irrelevant, or automated messages are not allowed.',
  },
  {
    heading: 'Use the tools provided',
    body: 'If you are uncomfortable with a conversation, use the "Block and rematch" option to leave safely. If you believe a conversation violates these guidelines, tap "Report conversation" so our team can review it. We take all reports seriously.',
  },
  {
    // [LEGAL REVIEW REQUIRED] crisis-language flagging disclosure wording.
    heading: 'Mental health',
    body: 'Penn Pal is a peer connection, not a substitute for professional mental health support. If you or your partner appear to be in crisis, please share the 988 Suicide & Crisis Lifeline (call or text 988 in the US) or encourage them to seek professional help. If you write something that suggests you may be in crisis, the app may show you support resources, and our system may flag the message so our team can review it; the message is still delivered to your partner.',
  },
  {
    // [LEGAL REVIEW REQUIRED] enforcement and disclosure to authorities; appeals process is not described in-app yet.
    heading: 'Enforcement',
    body: 'We review reported conversations and messages flagged by our system, and reserve the right to warn or mute you, remove content, ban accounts, or involve authorities if necessary. We aim to be fair and consistent.',
  },
];

// [LEGAL REVIEW REQUIRED] Research & data disclosure shown on the Research & data
// screen (app/(app)/research-consent.tsx). Consent versions live in
// supabase/migrations/021_research_surveys.sql (research_current_versions) and
// lib/surveys.ts CONSENT_VERSIONS: BUMP BOTH whenever this wording changes so users are asked again.
// Counsel/IRB must confirm: the lawful basis for analytics (opt-out vs opt-in, especially for EU/UK users),
// the statements about anonymity/k-anonymity, retention (730-day default for survey responses),
// that no data is sold or shared, and whether publication needs IRB approval/exemption (docs/research-data.md).
export const RESEARCH_DISCLOSURE: PolicySection[] = [
  {
    heading: 'Product analytics',
    body: 'Anonymous in-app events such as "signup completed" or "message sent" help us see whether Penn Pal works. They never contain message text or your email. They are linked to an internal account identifier so that we can delete them if you ask. Analytics is on by default and you can turn it off at any time; turning it off stops new events and, if you choose, deletes the ones already recorded. Events are otherwise kept for up to 400 days.',
  },
  {
    heading: 'Research participation',
    body: 'Research participation is off unless you turn it on. If you do, we may show you short check-in questions (for example about loneliness and connection, whether your Pal helped you feel less alone, and how likely you are to recommend Penn Pal). Your answers are stored with a random research code instead of your name or email, and the code is deleted if you turn research participation off. Administrators only see combined results, and any group with fewer than 10 people is hidden. Free-text answers are never included in combined results. We never read your messages for research, never share who you are with your Pal, and never sell or share your answers with advertisers. Survey answers are deleted after 730 days at the latest (our default; this period may change and we will update this text).',
  },
  {
    heading: 'Your choices',
    body: 'You can turn either choice off at any time. When you turn research participation off you decide whether to delete the survey answers you already gave; either way they stop being used for research immediately. You can also delete your survey answers without turning it off. Deleting your account removes your survey answers and consent records. Check-ins are not a crisis service: if you need support right now, see Resources in the app.',
  },
];
