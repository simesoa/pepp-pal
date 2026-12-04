/**
 * Moderation helpers shared by the chat, report flow and admin screens.
 * Server side lives in supabase/migrations/010_moderation.sql.
 */
import { supabase } from '@/lib/supabase';
import { t } from '@/lib/i18n';

export { matchesCrisisLanguage } from '@/lib/crisisDetect';

// ── Error mapping ─────────────────────────────────────────────────────────────

export type ModerationErrorKind = 'rate_limited' | 'muted' | 'banned' | 'content_blocked' | 'unknown';

export interface ModerationError {
  kind: ModerationErrorKind;
  /** Friendly, user-facing text. */
  message: string;
  /** For rate_limited: seconds until the user may retry. */
  retryAfterSeconds?: number;
  /** For muted: when the mute ends. */
  mutedUntil?: Date;
}

interface ErrLike {
  code?: string | null;
  message?: string | null;
}

function waitText(seconds: number): string {
  if (seconds < 60) return 'a few seconds';
  const mins = Math.ceil(seconds / 60);
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'}`;
  const hrs = Math.ceil(mins / 60);
  return `${hrs} hour${hrs === 1 ? '' : 's'}`;
}

/** Map a Supabase error from a message insert / report / register call. */
export function mapModerationError(err: unknown): ModerationError {
  const e = (err ?? {}) as ErrLike;
  const msg = e.message ?? '';

  const rl = /rate_limited:([a-z_]+):(\d+)/.exec(msg);
  if (rl || e.code === 'PP429') {
    const seconds = rl ? parseInt(rl[2], 10) : 60;
    const action = rl?.[1];
    const what =
      action === 'report' ? 'reports' : action === 'register' ? 'sign-up attempts' : 'messages';
    return {
      kind: 'rate_limited',
      retryAfterSeconds: seconds,
      message: `You're sending ${what} a little fast. Please try again in ${waitText(seconds)}.`,
    };
  }

  // Migration 016: severe content is rejected server-side (PP422); the sender can edit and resend.
  if (e.code === 'PP422' || /content_blocked:/.test(msg)) {
    return { kind: 'content_blocked', message: t('contentSafety.blocked.message') };
  }

  const mu = /muted_until:(\S+)/.exec(msg);
  if (mu || e.code === 'PP403') {
    const until = mu ? new Date(mu[1]) : undefined;
    const valid = until && !isNaN(until.getTime());
    return {
      kind: 'muted',
      mutedUntil: valid ? until : undefined,
      message: valid
        ? `Messaging is paused on your account until ${until!.toLocaleString([], {
            month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
          })}.`
        : 'Messaging is temporarily paused on your account.',
    };
  }

  if (e.code === '42501' || /row-level security/i.test(msg)) {
    return {
      kind: 'banned',
      message: "This message couldn't be sent. Your account may be restricted.",
    };
  }

  return { kind: 'unknown', message: "Something went wrong. Please try again." };
}

// ── RPC wrappers ──────────────────────────────────────────────────────────────

/** File a report, optionally about one specific message. */
export async function reportConversation(
  pairId: string,
  reason: string,
  messageId?: string | null,
): Promise<{ error: ModerationError | null }> {
  const { error } = await supabase.rpc('report_conversation', {
    p_pair_id: pairId,
    p_reason: reason,
    p_message_id: messageId ?? null,
  });
  return { error: error ? mapModerationError(error) : null };
}

/** Returns the end of the caller's mute, or null when not muted. */
export async function getMyMuteUntil(): Promise<Date | null> {
  const { data, error } = await supabase.rpc('get_my_mute_until');
  if (error || !data) return null;
  return new Date(data as string);
}

export interface PendingWarning {
  id: string;
  message: string;
  created_at: string;
}

export async function getPendingWarnings(): Promise<PendingWarning[]> {
  const { data, error } = await supabase.rpc('get_my_pending_warnings');
  if (error || !data) return [];
  return data as PendingWarning[];
}

export async function acknowledgeWarning(id: string): Promise<void> {
  await supabase.rpc('acknowledge_warning', { p_warning_id: id });
}

// ── Admin types ───────────────────────────────────────────────────────────────

export interface SafetyFlag {
  id: string;
  /** Migration 016; absent on servers that have not run it yet. */
  category?: string;
  severity?: string;
  source?: string;
  message_id: string | null;
  pair_id: string | null;
  excerpt: string;
  status: 'open' | 'handled' | 'dismissed';
  created_at: string;
  handled_at: string | null;
}

export interface ReportEvidenceMessage {
  id: string;
  who: 'reporter' | 'reported';
  content: string;
  created_at: string;
}

export interface ReportEvidence {
  report_id: string;
  pair_id: string | null;
  reported_user_id: string | null;
  message_id: string | null;
  snapshot: ReportEvidenceMessage[];
  captured_at: string | null;
}
