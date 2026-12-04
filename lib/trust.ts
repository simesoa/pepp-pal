/** Client helpers for migration 019: staff role, ban appeals, school waitlist. */
import { supabase } from '@/lib/supabase';

export type StaffRole = 'admin' | 'moderator' | 'read_only_analyst';

export async function getMyAdminRole(): Promise<StaffRole | null> {
  try {
    const { data, error } = await supabase.rpc('get_my_admin_role');
    if (error || typeof data !== 'string') return null;
    return data as StaffRole;
  } catch { return null; }
}

export interface MyAppeal { status: 'open' | 'upheld' | 'overturned'; response: string | null; created_at: string }

export async function getMyAppeal(): Promise<MyAppeal | null> {
  try {
    const { data, error } = await supabase.rpc('get_my_appeal');
    return error ? null : ((data as MyAppeal | null) ?? null);
  } catch { return null; }
}

/** Returns null on success or the server error code ('appeal_already_open', …). */
export async function submitAppeal(message: string): Promise<string | null> {
  const { error } = await supabase.rpc('submit_appeal', { p_message: message });
  if (!error) return null;
  const m = /appeal_[a-z_]+/.exec(error.message ?? '');
  return m ? m[0] : 'unknown';
}

export async function joinSchoolWaitlist(email: string, contactOk: boolean): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc('join_school_waitlist', { p_email: email.trim(), p_contact_ok: contactOk });
    return !error && (data as { ok?: boolean } | null)?.ok === true;
  } catch { return false; }
}
