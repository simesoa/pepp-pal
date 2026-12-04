/**
 * Terms / Privacy acceptance (migration 019). The server owns the current
 * version (terms_config); bumping it makes needsTermsAcceptance() true again.
 * Everything fails open on a missing RPC so older databases never lock users out.
 */
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/lib/registration';

/** auth user_metadata key set at signUp when the combined consent box was ticked. */
export const TERMS_ACCEPTED_META_KEY = 'terms_accepted_version';
/** Used only if the pre-login version lookup fails; the server re-checks. */
export const TERMS_VERSION_FALLBACK = 1;

function platform(): 'ios' | 'android' | 'web' | null {
  return Platform.OS === 'ios' || Platform.OS === 'android' || Platform.OS === 'web' ? Platform.OS : null;
}

export async function getCurrentTermsVersion(): Promise<number> {
  try {
    const { data, error } = await supabase.rpc('get_terms_version');
    if (!error && typeof data === 'number' && data >= 1) return data;
  } catch { /* fall through */ }
  return TERMS_VERSION_FALLBACK;
}

export interface TermsStatus { currentVersion: number; needsAcceptance: boolean }

/** null = unknown (RPC missing / offline): callers must not block. */
export async function getTermsStatus(): Promise<TermsStatus | null> {
  try {
    const { data, error } = await supabase.rpc('get_terms_status');
    if (error || !data) return null;
    const d = data as { current_version: number; needs_acceptance: boolean };
    return { currentVersion: d.current_version, needsAcceptance: !!d.needs_acceptance };
  } catch {
    return null;
  }
}

export async function acceptTerms(version: number): Promise<boolean> {
  try {
    const { error } = await supabase.rpc('accept_terms', { p_version: version, p_platform: platform() });
    if (error) { logSupabaseError('rpc accept_terms', error); return false; }
    return true;
  } catch (e) {
    logSupabaseError('rpc accept_terms', e);
    return false;
  }
}

/** After register_and_match: record the acceptance given at signup (best effort). */
export async function recordPendingTermsAcceptance(): Promise<void> {
  try {
    const { data } = await supabase.auth.getUser();
    const v = Number((data?.user?.user_metadata ?? {})[TERMS_ACCEPTED_META_KEY]);
    if (Number.isFinite(v) && v >= 1) await acceptTerms(v);
  } catch { /* non-fatal; the blocking sheet will ask on next launch */ }
}
