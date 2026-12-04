/**
 * Soft matching preferences (migration 020). Everything here is OPTIONAL and used
 * only as a tie-break among equally eligible waiting users; the server never
 * delays a match for it. Only the chat style is ever shown to the partner.
 */
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/lib/registration';

/** Curated tags. Keep in sync with public.match_interest_options() (tests/lib/matchPrefs.test.ts checks). */
export const INTEREST_TAGS = [
  'music', 'movies_tv', 'books', 'gaming', 'sports_fitness', 'outdoors', 'cooking_food', 'art_design',
  'tech_coding', 'science', 'travel', 'volunteering', 'fashion', 'photography', 'theater_dance',
  'news_politics', 'startups_business', 'wellness', 'languages', 'pets',
] as const;
export type InterestTag = (typeof INTEREST_TAGS)[number];
export const MAX_INTERESTS = 5;

export type Chronotype = 'early' | 'night';
export type CommStyle = 'chatty' | 'steady';

export interface SoftPrefs {
  chronotype: Chronotype | null;
  tzOffsetMinutes: number | null;
  interests: InterestTag[];
  commStyle: CommStyle | null;
  waitlisted: boolean;
  softPrefMaxWaitHours: number;
}

/** Toggle a tag keeping the max-5 rule. Unselected tags are ignored once full. */
export function toggleInterest(current: InterestTag[], tag: InterestTag): InterestTag[] {
  if (current.includes(tag)) return current.filter((x) => x !== tag);
  if (current.length >= MAX_INTERESTS) return current;
  return [...current, tag];
}

/** Device UTC offset in minutes (positive east of UTC). */
export function deviceTzOffsetMinutes(now: Date = new Date()): number {
  return -now.getTimezoneOffset() + 0; // avoid -0
}
export function formatUtcOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

export async function getMySoftPrefs(): Promise<SoftPrefs | null> {
  const { data, error } = await supabase.rpc('get_my_match_soft_prefs');
  if (error) { logSupabaseError('rpc get_my_match_soft_prefs', error); return null; }
  const d = data as {
    chronotype: Chronotype | null; tz_offset_minutes: number | null; interests: string[] | null;
    comm_style: CommStyle | null; waitlisted: boolean; soft_pref_max_wait_hours: number;
  } | null;
  if (!d) return null;
  return {
    chronotype: d.chronotype ?? null,
    tzOffsetMinutes: d.tz_offset_minutes ?? null,
    interests: (d.interests ?? []).filter((i): i is InterestTag => (INTEREST_TAGS as readonly string[]).includes(i)),
    commStyle: d.comm_style ?? null,
    waitlisted: !!d.waitlisted,
    softPrefMaxWaitHours: d.soft_pref_max_wait_hours ?? 24,
  };
}

export async function saveSoftPrefs(p: Pick<SoftPrefs, 'chronotype' | 'tzOffsetMinutes' | 'interests' | 'commStyle'>): Promise<boolean> {
  const { error } = await supabase.rpc('set_match_soft_prefs', {
    p_chronotype: p.chronotype,
    p_tz_offset_minutes: p.tzOffsetMinutes,
    p_interests: p.interests,
    p_comm_style: p.commStyle,
  });
  if (error) logSupabaseError('rpc set_match_soft_prefs', error);
  return !error;
}

export async function getPartnerCommStyle(): Promise<{ mine: CommStyle | null; theirs: CommStyle | null } | null> {
  const { data, error } = await supabase.rpc('get_partner_comm_style');
  if (error) { logSupabaseError('rpc get_partner_comm_style', error); return null; }
  const d = data as { mine: CommStyle | null; theirs: CommStyle | null } | null;
  return d ? { mine: d.mine ?? null, theirs: d.theirs ?? null } : null;
}

export interface WaitInfo { hoursWaiting: number; medianWaitHours: number | null; waitlisted: boolean }
export async function getMyWaitInfo(): Promise<WaitInfo | null> {
  const { data, error } = await supabase.rpc('get_my_wait_info');
  if (error) { logSupabaseError('rpc get_my_wait_info', error); return null; }
  const d = data as { hours_waiting: number; median_wait_hours: number | null; waitlisted: boolean } | null;
  return d ? { hoursWaiting: d.hours_waiting ?? 0, medianWaitHours: d.median_wait_hours ?? null, waitlisted: !!d.waitlisted } : null;
}

export async function setRematchWaitlist(join: boolean): Promise<boolean> {
  const { error } = await supabase.rpc(join ? 'join_rematch_waitlist' : 'leave_rematch_waitlist');
  if (error) logSupabaseError(`rpc ${join ? 'join' : 'leave'}_rematch_waitlist`, error);
  return !error;
}

/** Rounds hours to a friendly unit key + count for i18n. */
export function humanizeHours(h: number): { unit: 'hours' | 'days'; count: number } {
  if (h < 48) return { unit: 'hours', count: Math.max(1, Math.round(h)) };
  return { unit: 'days', count: Math.round(h / 24) };
}
