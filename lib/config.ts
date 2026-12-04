/**
 * Single source of truth for launch-time values (support contact, domain,
 * legal entity, policy dates, bundle IDs).
 *
 * Values come from EXPO_PUBLIC_* env vars (set in `.env`, Vercel, and EAS
 * secrets / eas.json `env`). Each has a clearly marked PLACEHOLDER default so
 * nothing breaks if unset — but in dev a console warning lists any value that
 * is still a placeholder. Fill them in before any public launch.
 *
 * NOTE: process.env.EXPO_PUBLIC_* must be referenced statically (no dynamic
 * lookup) or Expo will not inline it into the bundle.
 */

export const PLACEHOLDER_PREFIX = 'TODO';

// ── Env-driven values ────────────────────────────────────────────────────────
export const SUPPORT_EMAIL: string =
  process.env.EXPO_PUBLIC_SUPPORT_EMAIL || 'TODO-support@example.com';

/** Public site origin, no trailing slash. e.g. https://pennpal.app */
export const SITE_URL: string = (
  process.env.EXPO_PUBLIC_SITE_URL || 'https://TODO-your-domain.example'
).replace(/\/+$/, '');

/** Legal entity operating the app (shown in Terms). */
export const LEGAL_ENTITY: string =
  process.env.EXPO_PUBLIC_LEGAL_ENTITY || 'TODO Legal Entity Name';

/** US state whose law governs the Terms. */
export const LEGAL_STATE: string =
  process.env.EXPO_PUBLIC_LEGAL_STATE || 'TODO State';

/** Date shown as "Last updated / effective" on policy pages. */
export const POLICY_EFFECTIVE_DATE: string =
  process.env.EXPO_PUBLIC_POLICY_DATE || 'TODO policy date';

// ── Static values (must match app.json — keep in sync) ──────────────────────
// TODO: replace with the IDs you register in Apple Developer / Play Console,
// then update app.json (ios.bundleIdentifier, android.package) to match.
export const IOS_BUNDLE_ID = 'com.pennpal.app';
export const ANDROID_PACKAGE = 'com.pennpal.app';

// ── Derived helpers ─────────────────────────────────────────────────────────
export const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}`;
export const PUBLIC_URLS = {
  privacy: `${SITE_URL}/privacy`,
  terms: `${SITE_URL}/terms`,
  guidelines: `${SITE_URL}/guidelines`,
  support: `${SITE_URL}/support`,
  deleteAccount: `${SITE_URL}/delete-account`,
} as const;

// ── Eligibility ─────────────────────────────────────────────────────────────
/** Minimum age a user must confirm at signup (pilot: adults only). Also sent to the server. */
export const MIN_SIGNUP_AGE = 18;

// ── Dev warning ─────────────────────────────────────────────────────────────
const checked: Record<string, string> = {
  EXPO_PUBLIC_SUPPORT_EMAIL: SUPPORT_EMAIL,
  EXPO_PUBLIC_SITE_URL: SITE_URL,
  EXPO_PUBLIC_LEGAL_ENTITY: LEGAL_ENTITY,
  EXPO_PUBLIC_LEGAL_STATE: LEGAL_STATE,
  EXPO_PUBLIC_POLICY_DATE: POLICY_EFFECTIVE_DATE,
};

export const PLACEHOLDER_KEYS: string[] = Object.entries(checked)
  .filter(([, v]) => v.toUpperCase().includes(PLACEHOLDER_PREFIX))
  .map(([k]) => k);

if (typeof __DEV__ !== 'undefined' && __DEV__ && PLACEHOLDER_KEYS.length > 0) {
  console.warn(
    '[Penn Pal] lib/config.ts still has placeholder launch values. ' +
      `Set these env vars before launch: ${PLACEHOLDER_KEYS.join(', ')}`,
  );
}
