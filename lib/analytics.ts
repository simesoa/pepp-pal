/**
 * Penn Pal – minimal analytics layer
 *
 * Privacy principles:
 *   - No PII: no email, no message content, no device identifiers
 *   - No third-party SDKs: events go to our own Supabase table
 *   - Fire-and-forget: errors are silently swallowed so analytics never
 *     blocks or crashes a user flow
 *   - Consent: on by default (opt-out) and switchable under Settings > Research & data.
 *     Enforced SERVER-side in log_event() (migration 021) so an old client can't bypass it;
 *     setAnalyticsEnabled() additionally skips the network call once the user opted out.
 *     Effect on admin analytics: opted-out users are absent from `analytics_events`, so
 *     admin_get_pilot_stats().event_counts under-counts by their share (docs/research-data.md).
 *     The 013 trend/funnel/retention RPCs read core tables, not events, and are unaffected.
 *
 * Event catalogue (keep in sync with docs/qa-testing.md):
 *   signup_completed      – user finished signup form + edge fn returned
 *   waiting_entered       – user landed on waiting screen
 *   user_matched          – client observed status→matched transition
 *   conversation_started  – chat screen mounted with 0 prior messages
 *   first_message_sent    – sender's first message in a pair
 *   rematch_requested     – user confirmed request-rematch action
 *   block_action          – user confirmed block-and-rematch action
 *   report_submitted      – report RPC returned successfully
 *   account_deleted       – delete-account edge fn returned OK
 *   banned_screen_viewed  – banned.tsx mounted
 *   starter_prompt_used   – user tapped a starter prompt
 *   safety_modal_opened   – "Need support?" modal opened
 */

import { supabase } from '@/lib/supabase';

export type AnalyticsEvent =
  | 'signup_completed'
  | 'waiting_entered'
  | 'user_matched'
  | 'conversation_started'
  | 'first_message_sent'
  | 'rematch_requested'
  | 'block_action'
  | 'report_submitted'
  | 'account_deleted'
  | 'banned_screen_viewed'
  | 'starter_prompt_used'
  | 'safety_modal_opened'
  | 'reveal';

let enabled = true;
/** Called by the consent hook; the server still enforces the real setting. */
export function setAnalyticsEnabled(on: boolean): void { enabled = on; }

type Properties = Record<string, string | number | boolean | null>;

/**
 * Fire-and-forget event log. Never throws.
 * Call from anywhere in the app after auth is established.
 */
export async function track(
  event: AnalyticsEvent,
  properties?: Properties,
): Promise<void> {
  if (!enabled) return;
  try {
    // Use rpc to avoid direct table access from client
    await supabase.rpc('log_event', {
      p_event: event,
      p_properties: properties ?? null,
    });
  } catch {
    // Intentionally swallowed – analytics must never break UX
  }
}
