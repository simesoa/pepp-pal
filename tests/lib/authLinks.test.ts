import { Platform } from 'react-native';

jest.mock('expo-linking', () => ({
  createURL: (path: string) => `pennpal://${path}`,
}));
jest.mock('@/lib/config', () => ({ SITE_URL: 'https://pennpal.example' }));

import {
  getConfirmRedirectUrl,
  getResetRedirectUrl,
  handleAuthUrl,
  parseAuthUrl,
} from '@/lib/authLinks';

const SITE = 'https://pennpal.example';

describe('redirect URL builders', () => {
  afterEach(() => { Platform.OS = 'ios'; });
  it('uses the app scheme on native', () => {
    Platform.OS = 'ios';
    expect(getConfirmRedirectUrl()).toBe('pennpal://auth/callback');
    expect(getResetRedirectUrl()).toBe('pennpal://auth/reset-password');
  });
  it('uses SITE_URL on web', () => {
    Platform.OS = 'web';
    expect(getConfirmRedirectUrl()).toBe(`${SITE}/auth/callback`);
    expect(getResetRedirectUrl()).toBe(`${SITE}/auth/reset-password`);
  });
});

describe('parseAuthUrl', () => {
  it('parses PKCE code on callback and reset', () => {
    expect(parseAuthUrl('pennpal://auth/callback?code=abc', SITE)).toMatchObject({ kind: 'code', code: 'abc', route: 'callback' });
    expect(parseAuthUrl('pennpal://auth/reset-password?code=abc', SITE)).toMatchObject({ kind: 'code', route: 'reset' });
  });
  it('parses implicit tokens with type', () => {
    expect(
      parseAuthUrl('pennpal://auth/callback#access_token=a&refresh_token=r&type=signup&expires_in=3600', SITE),
    ).toMatchObject({ kind: 'tokens', accessToken: 'a', refreshToken: 'r', type: 'signup' });
    expect(
      parseAuthUrl('pennpal://auth/reset-password#access_token=a&refresh_token=r&type=recovery', SITE),
    ).toMatchObject({ kind: 'tokens', type: 'recovery', route: 'reset' });
  });
  it('handles Expo Go URLs', () => {
    expect(parseAuthUrl('exp://192.168.1.5:8081/--/auth/callback?code=x', SITE)).toMatchObject({ kind: 'code', code: 'x' });
  });
  it('accepts universal links only for our host', () => {
    expect(parseAuthUrl(`${SITE}/auth/callback?code=x`, SITE)).toMatchObject({ kind: 'code' });
    expect(parseAuthUrl('https://evil.example/auth/callback?code=x', SITE)).toEqual({ kind: 'none' });
  });
  it('parses error links (hash and query) and flags expiry', () => {
    const r = parseAuthUrl(
      'pennpal://auth/callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
      SITE,
    );
    expect(r).toMatchObject({ kind: 'error', code: 'otp_expired', expired: true, description: 'Email link is invalid or has expired' });
    expect(parseAuthUrl('pennpal://auth/callback?error=access_denied&error_description=nope', SITE)).toMatchObject({ kind: 'error', expired: false });
  });
  it('ignores malformed / unrelated / empty input', () => {
    for (const u of [null, undefined, '', 'garbage', 'pennpal://auth/callback', 'pennpal://chat/1?code=x', 'pennpal://auth/callback?code=', '%%%#%%']) {
      expect(parseAuthUrl(u as string, SITE)).toEqual({ kind: 'none' });
    }
  });
});

describe('handleAuthUrl', () => {
  const ok = { error: null };
  const mk = (over = {}) => ({
    exchangeCodeForSession: jest.fn().mockResolvedValue(ok),
    setSession: jest.fn().mockResolvedValue(ok),
    ...over,
  });

  it('exchanges a signup code → confirmed', async () => {
    const a = mk();
    expect(await handleAuthUrl('pennpal://auth/callback?code=c1', a, SITE)).toEqual({ status: 'confirmed' });
    expect(a.exchangeCodeForSession).toHaveBeenCalledWith('c1');
  });
  it('exchanges a reset code → recovery', async () => {
    expect(await handleAuthUrl('pennpal://auth/reset-password?code=c1', mk(), SITE)).toEqual({ status: 'recovery' });
  });
  it('sets session from implicit tokens; type decides result', async () => {
    const a = mk();
    expect(await handleAuthUrl('pennpal://auth/callback#access_token=a&refresh_token=r&type=recovery', a, SITE)).toEqual({ status: 'recovery' });
    expect(a.setSession).toHaveBeenCalledWith({ access_token: 'a', refresh_token: 'r' });
    expect(await handleAuthUrl('pennpal://auth/callback#access_token=a&refresh_token=r&type=email_change', a, SITE)).toEqual({ status: 'confirmed' });
  });
  it('reports expired links without calling supabase', async () => {
    const a = mk();
    const r = await handleAuthUrl('pennpal://auth/callback#error=access_denied&error_code=otp_expired&error_description=expired', a, SITE);
    expect(r).toMatchObject({ status: 'error', expired: true });
    expect(a.exchangeCodeForSession).not.toHaveBeenCalled();
  });
  it('reports exchange failures (used code) and thrown errors', async () => {
    const used = mk({ exchangeCodeForSession: jest.fn().mockResolvedValue({ error: { message: 'invalid flow state, code already used' } }) });
    expect(await handleAuthUrl('pennpal://auth/callback?code=c', used, SITE)).toMatchObject({ status: 'error', expired: true });
    const boom = mk({ setSession: jest.fn().mockRejectedValue(new Error('network')) });
    expect(await handleAuthUrl('pennpal://auth/callback#access_token=a&refresh_token=r', boom, SITE)).toMatchObject({ status: 'error', message: 'network' });
  });
  it('returns null for non-auth URLs', async () => {
    expect(await handleAuthUrl('pennpal://chat/1', mk(), SITE)).toBeNull();
  });
});
