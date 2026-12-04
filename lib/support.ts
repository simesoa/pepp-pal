/**
 * Client wrappers for the in-app support RPCs (migration 020).
 * Replies arrive in-app (support_messages thread); no email is needed.
 */
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/lib/registration';

export type SupportCategory = 'question' | 'account' | 'safety' | 'bug' | 'feedback' | 'other';
export const SUPPORT_CATEGORIES: SupportCategory[] = ['question', 'account', 'safety', 'bug', 'feedback', 'other'];
export type SupportStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export const SUPPORT_MAX_LENGTH = 2000;

export interface SupportRequestSummary {
  id: string;
  category: SupportCategory;
  status: SupportStatus;
  created_at: string;
  updated_at: string;
  unread: number;
  preview: string | null;
}
export interface SupportMessage { id: string; sender: 'user' | 'admin'; body: string; created_at: string }
export interface SupportThread {
  id: string; category: SupportCategory; status: SupportStatus; created_at: string; messages: SupportMessage[];
}

export type SupportError = 'rate_limited' | 'too_many_open' | 'closed' | 'invalid' | 'generic';

/** Maps a Postgres/PostgREST error from the support RPCs to a coarse, translatable kind. */
export function classifySupportError(err: { code?: string; message?: string } | null | undefined): SupportError {
  const m = err?.message ?? '';
  if (err?.code === 'PP429' || /rate_limited/.test(m)) return 'rate_limited';
  if (/too_many_open_requests/.test(m)) return 'too_many_open';
  if (/request_closed|thread_full/.test(m)) return 'closed';
  if (/too short|too long|invalid category/.test(m)) return 'invalid';
  return 'generic';
}

/** The ONLY device info attached to a request: app version + platform. */
export function appInfo(): { version: string; platform: 'ios' | 'android' | 'web' | 'unknown' } {
  const os = Platform.OS;
  return {
    version: Constants.expoConfig?.version ?? 'unknown',
    platform: os === 'ios' || os === 'android' || os === 'web' ? os : 'unknown',
  };
}

export async function submitSupportRequest(
  category: SupportCategory, message: string, allowEmailReply: boolean,
): Promise<{ id: string } | { error: SupportError }> {
  const info = appInfo();
  const { data, error } = await supabase.rpc('submit_support_request', {
    p_category: category,
    p_message: message.trim(),
    p_allow_email_reply: allowEmailReply,
    // Attached for bugs/feedback only; nothing else about the device.
    p_app_version: category === 'bug' || category === 'feedback' ? info.version : null,
    p_platform: category === 'bug' || category === 'feedback' ? info.platform : null,
  });
  if (error) {
    logSupabaseError('rpc submit_support_request', error);
    return { error: classifySupportError(error) };
  }
  return { id: data as string };
}

export async function getMySupportRequests(): Promise<SupportRequestSummary[] | null> {
  const { data, error } = await supabase.rpc('get_my_support_requests');
  if (error) { logSupabaseError('rpc get_my_support_requests', error); return null; }
  return (data as SupportRequestSummary[]) ?? [];
}

export async function getSupportUnreadCount(): Promise<number> {
  const { data, error } = await supabase.rpc('get_support_unread_count');
  if (error) return 0;
  return Number(data) || 0;
}

export async function getSupportThread(id: string): Promise<SupportThread | null> {
  const { data, error } = await supabase.rpc('get_support_thread', { p_request_id: id });
  if (error) { logSupabaseError('rpc get_support_thread', error); return null; }
  return data as SupportThread;
}

export async function replySupportRequest(id: string, body: string): Promise<SupportError | null> {
  const { error } = await supabase.rpc('reply_support_request', { p_request_id: id, p_body: body.trim() });
  if (error) { logSupabaseError('rpc reply_support_request', error); return classifySupportError(error); }
  return null;
}
