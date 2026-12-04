const mockRpc = jest.fn();
const mockGetUser = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    from: () => ({ upsert: async () => ({ error: null }) }),
    auth: { getUser: () => mockGetUser() },
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { multiSet: async () => {}, multiRemove: async () => {}, multiGet: async () => [] },
}));

import { recordAgeConfirmation, registerUser, AGE_CONFIRMED_META_KEY } from '@/lib/registration';
import { MIN_SIGNUP_AGE } from '@/lib/config';

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

it('threshold is 18 for the pilot', () => {
  expect(MIN_SIGNUP_AGE).toBe(18);
});

it('recordAgeConfirmation calls the RPC with the threshold and swallows errors', async () => {
  mockRpc.mockResolvedValueOnce({ error: { code: '42883', message: 'could not find the function' } });
  await expect(recordAgeConfirmation()).resolves.toBeUndefined();
  expect(mockRpc).toHaveBeenCalledWith('record_age_confirmation', { p_min_age: MIN_SIGNUP_AGE });
});

it('registerUser records age when signup metadata carries the confirmation', async () => {
  mockRpc.mockResolvedValue({ error: null });
  mockGetUser.mockResolvedValue({ data: { user: { user_metadata: { [AGE_CONFIRMED_META_KEY]: 18 } } } });
  expect(await registerUser('u1', 'a@b.edu', 2027, null)).toBeNull();
  expect(mockRpc).toHaveBeenCalledWith('register_and_match', { p_grad_year: 2027, p_prompt: null });
  expect(mockRpc).toHaveBeenCalledWith('record_age_confirmation', { p_min_age: 18 });
});

it('registerUser does not record age for legacy users without the flag', async () => {
  mockRpc.mockResolvedValue({ error: null });
  mockGetUser.mockResolvedValue({ data: { user: { user_metadata: { grad_year: 2027 } } } });
  expect(await registerUser('u1', 'a@b.edu', 2027, null)).toBeNull();
  expect(mockRpc).not.toHaveBeenCalledWith('record_age_confirmation', expect.anything());
});
