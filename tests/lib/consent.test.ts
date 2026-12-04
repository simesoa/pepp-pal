const mockRpc = jest.fn();
const mockGetUser = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => mockRpc(...a), auth: { getUser: () => mockGetUser() } },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { multiSet: async () => {}, multiRemove: async () => {}, multiGet: async () => [] },
}));

import { acceptTerms, getCurrentTermsVersion, getTermsStatus, recordPendingTermsAcceptance, TERMS_ACCEPTED_META_KEY, TERMS_VERSION_FALLBACK } from '@/lib/consent';
import { classifyError, domainProblemMessage } from '@/lib/registration';

beforeEach(() => { jest.clearAllMocks(); jest.spyOn(console, 'warn').mockImplementation(() => {}); });

it('uses the server terms version, falling back when the RPC is missing', async () => {
  mockRpc.mockResolvedValueOnce({ data: 3, error: null });
  expect(await getCurrentTermsVersion()).toBe(3);
  mockRpc.mockResolvedValueOnce({ data: null, error: { code: '42883' } });
  expect(await getCurrentTermsVersion()).toBe(TERMS_VERSION_FALLBACK);
});

it('terms status fails open (null) on error so old databases never block users', async () => {
  mockRpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } });
  expect(await getTermsStatus()).toBeNull();
  mockRpc.mockResolvedValueOnce({ data: { current_version: 2, needs_acceptance: true }, error: null });
  expect(await getTermsStatus()).toEqual({ currentVersion: 2, needsAcceptance: true });
});

it('acceptTerms sends version + platform and reports failure', async () => {
  mockRpc.mockResolvedValueOnce({ error: null });
  expect(await acceptTerms(2)).toBe(true);
  expect(mockRpc).toHaveBeenCalledWith('accept_terms', expect.objectContaining({ p_version: 2 }));
  mockRpc.mockResolvedValueOnce({ error: { message: 'terms_version_outdated' } });
  expect(await acceptTerms(1)).toBe(false);
});

it('records the acceptance given at signup from auth metadata', async () => {
  mockGetUser.mockResolvedValue({ data: { user: { user_metadata: { [TERMS_ACCEPTED_META_KEY]: 2 } } } });
  mockRpc.mockResolvedValue({ error: null });
  await recordPendingTermsAcceptance();
  expect(mockRpc).toHaveBeenCalledWith('accept_terms', expect.objectContaining({ p_version: 2 }));
  mockRpc.mockClear();
  mockGetUser.mockResolvedValue({ data: { user: { user_metadata: {} } } });
  await recordPendingTermsAcceptance();
  expect(mockRpc).not.toHaveBeenCalled();
});

it('ban-evasion rejection is a generic domain-kind error that does not mention bans', () => {
  const c = classifyError({ message: 'signup_unavailable' });
  expect(c.kind).toBe('domain');
  expect(c.message).not.toMatch(/ban|suspend/i);
});

it('closed schools get the waitlist wording', () => {
  expect(domainProblemMessage('not_allowlisted')).toMatch(/isn't open at your school yet.*waitlist/i);
});
