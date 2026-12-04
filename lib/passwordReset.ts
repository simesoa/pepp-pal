import { getResetRedirectUrl as buildResetRedirectUrl } from '@/lib/authLinks';

/** Where the password-reset email link should send the user. */
export function getResetRedirectUrl(): string {
  return buildResetRedirectUrl();
}

/** Same rule as signup: at least 8 characters. */
export function validateNewPassword(password: string, confirm: string): string | null {
  if (!password || password.length < 8) return 'Password must be at least 8 characters';
  if (password !== confirm) return 'Passwords do not match';
  return null;
}
