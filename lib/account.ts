/**
 * Account-management helpers (settings: change email / password, data export).
 * Pure validation lives here so it can be unit-tested without Supabase.
 */
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { validateNewPassword } from '@/lib/passwordReset';

/** Same .edu rule as signup. */
export function isEduEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.edu$/i.test(email.trim());
}

export function validateEmailChange(newEmail: string, currentEmail: string): string | null {
  const e = newEmail.trim().toLowerCase();
  if (!e) return 'Enter your new email address';
  if (!isEduEmail(e)) return 'Please use your .edu email address';
  if (e === currentEmail.trim().toLowerCase()) return 'That is already your email';
  return null;
}

export function validatePasswordChange(
  current: string,
  next: string,
  confirm: string,
): string | null {
  if (!current) return 'Enter your current password';
  const err = validateNewPassword(next, confirm);
  if (err) return err;
  if (next === current) return 'New password must be different from the current one';
  return null;
}

/** Re-authenticate with the current password, then set the new one. */
export async function changePassword(
  email: string,
  current: string,
  next: string,
): Promise<string | null> {
  const { error: authErr } = await supabase.auth.signInWithPassword({ email, password: current });
  if (authErr) return 'Current password is incorrect';
  const { error } = await supabase.auth.updateUser({ password: next });
  return error ? error.message : null;
}

/** Request an email change; Supabase sends a confirmation link. */
export async function requestEmailChange(newEmail: string): Promise<string | null> {
  const { error } = await supabase.auth.updateUser({ email: newEmail.trim().toLowerCase() });
  return error ? error.message : null;
}

/**
 * Fetch the caller's data via export_my_data() and download (web) or share
 * (native). Returns an error message or null.
 */
export async function downloadMyData(): Promise<string | null> {
  const { data, error } = await supabase.rpc('export_my_data');
  if (error) {
    const missing = error.code === 'PGRST202' || error.code === '42883';
    return missing ? 'Data export is not available yet (migration 012 missing).' : error.message;
  }
  const json = JSON.stringify(data, null, 2);
  const filename = `pennpal-my-data-${new Date().toISOString().slice(0, 10)}.json`;

  if (Platform.OS === 'web') {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return null;
  }

  // Native: write to cache then open the share sheet. Required lazily so the
  // web bundle never loads these modules.
  const FileSystem = require('expo-file-system/legacy');
  const Sharing = require('expo-sharing');
  const path = `${FileSystem.cacheDirectory}${filename}`;
  await FileSystem.writeAsStringAsync(path, json);
  if (!(await Sharing.isAvailableAsync())) return 'Sharing is not available on this device.';
  await Sharing.shareAsync(path, { mimeType: 'application/json', dialogTitle: 'Your Penn Pal data' });
  return null;
}
