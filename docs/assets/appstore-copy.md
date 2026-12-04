# App Store Copy — Penn Pal (iOS)

---

## App Name

**Penn Pal**

---

## Subtitle (30 characters max)

`Your anonymous college companion`

*(30 characters exactly — if trimming needed: "One anonymous college connection")*

---

## Promotional Text (170 characters max)

*(Displayed above the description; can be updated without a new submission.)*

```
Penn Pal quietly pairs you with one anonymous classmate. No feed. No followers. Just one real conversation that grows with you.
```

*(128 characters)*

---

## Full Description (4,000 characters max)

```
Penn Pal pairs you with one anonymous person in your graduating class. That's it.

No social feed. No profile to maintain. No followers to perform for. Just one quiet, honest connection — someone walking the same path, at the same time, toward the same finish line.

You sign up with your .edu email. Penn Pal matches you by graduation year. Neither of you knows who the other is. You just talk.

The anonymity is the point. It's easier to be honest when there's no name attached. To ask for help without worrying what people think. To say the thing you haven't said out loud yet.

Some pairs talk every day. Some check in once a month. Some sit in silence for a while and that's fine too.

WHAT PENN PAL IS
• A private 1-on-1 space matched by graduation year
• Anonymous — no names, no photos, no profiles
• Built around your .edu email — college students only
• One conversation at a time, for your whole college journey

WHAT PENN PAL ISN'T
• Not a social network
• Not a dating app
• Not a group chat
• Not somewhere to perform or accumulate anything

SAFETY
Penn Pal is designed to be a safe space, not just a statement. You can report any conversation in one tap. You can leave and request a new match at any time. Crisis resources — including the 988 Lifeline and Crisis Text Line — are one tap away from inside the app. Every report is reviewed by our team within 24 hours.

Your anonymity is protected. Penn Pal's identity filter automatically blocks messages that contain phone numbers, emails, social media handles, and other identifying information.

Penn Pal is for the moments when you need someone who gets it — not because they know you, but because they're in it too.
```

*(~1,350 characters)*

---

## Keywords (100 characters max, comma-separated)

```
college,anonymous,pen pal,student,mental health,companion,chat,support,anonymous chat,university
```

*(98 characters)*

---

## Age Rating

**17+**

Reasons to select:
- Unrestricted web access (users can share URLs)
- User-generated content (chat messages)

---

## Privacy Nutrition Label Summary

*(For App Store Connect → App Privacy section)*

> Aligned with the code and the DRAFT answers in `docs/assets/store-questionnaires.md` (§1). **Not legal advice; confirm before submitting.** Re-check Apple's current category names.

| Data Type | Collected? | Linked to user? | Used for |
|---|---|---|---|
| Contact info: email address | Yes | Yes | Account creation, authentication, moderation |
| User content: messages, optional prompt, report text, optional reveal info | Yes | Yes | Core app functionality, safety |
| Identifiers: user ID | Yes | Yes | App functionality, analytics |
| Identifiers: device ID (Expo push token) | Yes, if notifications are allowed | Yes | Push notifications |
| Usage data: product interaction (first-party analytics events) | Yes | **Yes** (events carry the account's user ID while the account exists) | Analytics, app functionality |
| Diagnostics: crash data and other diagnostic data (Sentry) | Yes, only in builds where a Sentry DSN is set | Yes (anonymous user ID attached; email and message text scrubbed) | Analytics, app functionality |
| Name | No (optional first name in the graduation reveal is user content) | — | — |
| Phone number, location, contacts, health & fitness, financial info, browsing history | No | — | — |

**Data linked to identity:** Email address, user content, user ID, device ID (push token), usage data (analytics events), diagnostics (if Sentry is enabled)
**Data not linked to identity:** None declared. (Analytics events are unlinked from the account only after account deletion.)
**Data used for tracking:** None
**Note:** free-text messages may contain sensitive information that users choose to write; counsel to decide whether to declare it (see `store-questionnaires.md`). Messages are scanned server-side for crisis phrases and reported conversations are reviewable by admins; the Privacy Policy discloses this.

---|---|---|
| Email address | Yes | Account creation and authentication |
| User content (messages) | Yes | Core app functionality |
| Identifiers (user ID) | Yes | App functionality |
| Usage data (analytics events) | Yes | App improvement (aggregated, no PII) |
| Name | No | — |
| Phone number | No | — |
| Location | No | — |
| Contacts | No | — |
| Health & fitness | No | — |
| Financial info | No | — |
| Browsing history | No | — |

**Data linked to identity:** Email address, user content, user ID
**Data not linked to identity:** Analytics events (aggregated only)
**Data used for tracking:** None

---

## App Review Notes (for Apple reviewer)

```
Penn Pal is a private 1-on-1 anonymous messaging app for college students. Users sign up with a verified .edu email address and are matched with one anonymous partner in their graduating class. They chat throughout college.

No social feed, no profiles, no payments, no in-app purchases.

Safety features:
- Report any conversation in one tap (reviewed within 24 hours)
- Block and rematch option
- Crisis resources (988 Lifeline, Crisis Text Line) accessible in one tap from inside the chat
- Community Guidelines accessible from Settings
- Banned users are immediately locked out of the app

Test credentials:
(Provide a .edu test account created for review purposes)

Note: Matching requires two accounts with the same graduation year. If testing the matching flow, please create two test accounts with the same grad year and the matching function will pair them automatically.
```

---

## Support URL

`{{SITE_URL}}`

## Marketing URL

`{{SITE_URL}}`

## Privacy Policy URL

`{{SITE_URL}}/privacy`

*(Host the content from `app/(app)/policy/privacy.tsx` at this URL before submission.)*
