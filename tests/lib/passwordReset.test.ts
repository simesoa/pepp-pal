jest.mock('expo-linking', () => ({ createURL: (p: string) => `pennpal://${p}` }));
import { Platform } from 'react-native';
import { getResetRedirectUrl, validateNewPassword } from '@/lib/passwordReset';

describe('validateNewPassword', () => {
  it('rejects empty and short passwords', () => {
    expect(validateNewPassword('', '')).toMatch(/at least 8/);
    expect(validateNewPassword('short', 'short')).toMatch(/at least 8/);
  });
  it('rejects mismatches', () => {
    expect(validateNewPassword('longenough1', 'longenough2')).toMatch(/do not match/);
  });
  it('accepts exactly 8 matching characters', () => {
    expect(validateNewPassword('12345678', '12345678')).toBeNull();
  });
});

describe('getResetRedirectUrl', () => {
  it('uses the app scheme on native', () => {
    Platform.OS = 'ios';
    expect(getResetRedirectUrl()).toBe('pennpal://auth/reset-password');
  });
});
