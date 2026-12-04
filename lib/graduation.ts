import { Platform, Share } from 'react-native';
import { supabase } from '@/lib/supabase';

/** Mirrors public.get_journey_summary() (migration 018). Counts and dates only. */
export interface JourneyMilestone { key: string; at: string }
export interface JourneySummary {
  has_pair: boolean;
  available?: boolean;
  available_on?: string;
  days_until?: number;
  pair_active?: boolean;
  started_on?: string;
  days_together?: number;
  messages_sent?: number;
  messages_received?: number;
  first_message_on?: string | null;
  exchanges?: number;
  longest_reply_streak_days?: number;
  silence_gaps_survived?: number;
  longest_silence_days?: number;
  milestones?: JourneyMilestone[];
  earlier_pairs?: number;
  earlier_pairs_messages?: number;
}

/** Show the countdown banner this many days before the reveal opens. */
export const COUNTDOWN_WINDOW_DAYS = 42;
/** Auto-open the graduation screen only within this many days of the reveal opening. */
export const AUTO_OPEN_WINDOW_DAYS = 60;

const DAY_MS = 86_400_000;

function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Whole calendar days from `now` until an ISO date (negative once passed). */
export function daysUntil(iso: string, now: Date = new Date()): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parseLocalDate(iso).getTime() - today.getTime()) / DAY_MS);
}

export function shouldShowCountdown(availableOn: string, available: boolean, now: Date = new Date()): boolean {
  if (available) return false;
  const d = daysUntil(availableOn, now);
  return d > 0 && d <= COUNTDOWN_WINDOW_DAYS;
}

export function shouldAutoOpen(availableOn: string, available: boolean, now: Date = new Date()): boolean {
  if (!available) return false;
  return -daysUntil(availableOn, now) <= AUTO_OPEN_WINDOW_DAYS;
}

export const countdownKey = (pairId: string) => `graduation.countdownDismissed.${pairId}`;
export const openedKey = (pairId: string) => `graduation.opened.${pairId}`;

// ── Keepsake export (client-side; only messages the user can already read) ──

export interface TranscriptMessage { sender_id: string; content: string; created_at: string; deleted_at?: string | null }
export interface TranscriptOptions {
  userId: string;
  /** 'mine' = only the user's own messages; 'both' = whole conversation. */
  scope: 'mine' | 'both';
  youLabel: string;
  /** "Your Penn Pal" until revealed; the partner's shared first name afterwards. */
  partnerLabel: string;
  title: string;
  exportedLine: string;
  now?: Date;
}

const pad = (n: number) => String(n).padStart(2, '0');
function stamp(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function buildTranscript(messages: TranscriptMessage[], o: TranscriptOptions): string {
  const kept = messages
    .filter((m) => !m.deleted_at && (o.scope === 'both' || m.sender_id === o.userId))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const lines = [o.title, o.exportedLine, ''];
  for (const m of kept) {
    lines.push(`[${stamp(m.created_at)}] ${m.sender_id === o.userId ? o.youLabel : o.partnerLabel}: ${m.content}`);
  }
  return lines.join('\n') + '\n';
}

/** Reads the caller's pair transcript through RLS (own pair only), oldest first. */
export async function fetchTranscript(pairId: string): Promise<TranscriptMessage[]> {
  const out: TranscriptMessage[] = [];
  const PAGE = 500;
  for (let from = 0; from < 20_000; from += PAGE) {
    const { data, error } = await supabase
      .from('messages')
      .select('sender_id, content, created_at, deleted_at')
      .eq('pair_id', pairId)
      .order('created_at', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as TranscriptMessage[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/** Web: download a .txt. Native: system share sheet. */
export async function shareText(filename: string, text: string): Promise<void> {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return;
  }
  await Share.share({ title: filename, message: text });
}
