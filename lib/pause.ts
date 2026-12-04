/** Client wrappers for take-a-break mode (migration 020). Fail soft: null = unknown / not installed. */
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/lib/registration';

export const PAUSE_WEEK_OPTIONS = [1, 2, 4, 8] as const;

export interface PauseState {
  paused: boolean;
  resume_at: string | null;
  share_return: boolean;
  welcome_back: boolean;
}
export interface PartnerPauseState {
  paused: boolean;
  /** YYYY-MM-DD, only present if the partner opted to share an estimated return. */
  return_date: string | null;
  /** true while a pause is active or ended recently: hide the "silent for 14 days" nudge. */
  inactive_grace: boolean;
}

export async function getPauseState(): Promise<PauseState | null> {
  const { data, error } = await supabase.rpc('get_pause_state');
  if (error) { logSupabaseError('rpc get_pause_state', error); return null; }
  return data as PauseState;
}
/** weeks = null -> until resumed. */
export async function pauseMe(weeks: number | null, shareReturn: boolean): Promise<PauseState | null> {
  const { data, error } = await supabase.rpc('pause_me', { p_weeks: weeks, p_share_return: shareReturn });
  if (error) { logSupabaseError('rpc pause_me', error); return null; }
  return data as PauseState;
}
export async function resumeMe(): Promise<PauseState | null> {
  const { data, error } = await supabase.rpc('resume_me');
  if (error) { logSupabaseError('rpc resume_me', error); return null; }
  return data as PauseState;
}
export async function dismissWelcomeBack(): Promise<void> {
  const { error } = await supabase.rpc('dismiss_welcome_back');
  if (error) logSupabaseError('rpc dismiss_welcome_back', error);
}
export async function getPartnerPauseState(): Promise<PartnerPauseState | null> {
  const { data, error } = await supabase.rpc('get_partner_pause_state');
  if (error) { logSupabaseError('rpc get_partner_pause_state', error); return null; }
  return data as PartnerPauseState;
}
