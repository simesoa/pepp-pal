/**
 * Client wrappers for the matching RPCs added in migration 011.
 * Every function fails soft (returns null/false) so a missing migration
 * never breaks the waiting/status screens.
 */
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/lib/registration';

export type WaitBucket = 'imminent' | 'short' | 'medium' | 'long';

export function waitBucketLabel(b: WaitBucket | null): string | null {
  switch (b) {
    case 'imminent':
      return 'Someone in your class is available — matching any moment now.';
    case 'short':
      return 'Typical wait: under a day.';
    case 'medium':
      return 'Typical wait: a few days.';
    case 'long':
      return 'Your class is still small — it may take a week or more. We\'ll match you as soon as someone joins.';
    default:
      return null;
  }
}

export async function getWaitEstimate(): Promise<WaitBucket | null> {
  const { data, error } = await supabase.rpc('get_wait_estimate');
  if (error) {
    logSupabaseError('rpc get_wait_estimate', error);
    return null;
  }
  const b = (data as { bucket?: string } | null)?.bucket;
  return b === 'imminent' || b === 'short' || b === 'medium' || b === 'long' ? b : null;
}

export async function getMyMatchPrefs(): Promise<{ sameSchoolOnly: boolean } | null> {
  const { data, error } = await supabase.rpc('get_my_match_prefs');
  if (error) {
    logSupabaseError('rpc get_my_match_prefs', error);
    return null;
  }
  return { sameSchoolOnly: !!(data as { same_school_only?: boolean } | null)?.same_school_only };
}

export async function setSameSchoolOnly(value: boolean): Promise<boolean> {
  const { error } = await supabase.rpc('set_match_prefs', { p_same_school_only: value });
  if (error) logSupabaseError('rpc set_match_prefs', error);
  return !error;
}

/** Returns { stale, daysSilent } or null if unknown (e.g. migration missing). */
export async function getPairStaleness(): Promise<{ stale: boolean; daysSilent: number } | null> {
  const { data, error } = await supabase.rpc('get_my_pair_staleness');
  if (error) {
    logSupabaseError('rpc get_my_pair_staleness', error);
    return null;
  }
  const d = data as { stale?: boolean; days_silent?: number } | null;
  return { stale: !!d?.stale, daysSilent: d?.days_silent ?? 0 };
}

/** User-consented re-pair of a stale pair. */
export async function rematchIfStale(): Promise<boolean> {
  const { error } = await supabase.rpc('rematch_if_stale');
  if (error) logSupabaseError('rpc rematch_if_stale', error);
  return !error;
}
