const mockRpc = jest.fn();
const mockUpsert = jest.fn();
const mockGetUser = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    from: () => ({ upsert: (...a: unknown[]) => mockUpsert(...a) }),
    auth: { getUser: () => mockGetUser() },
  },
}));
const store: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    multiSet: async (pairs: [string, string][]) => pairs.forEach(([k, v]) => (store[k] = v)),
    multiRemove: async (keys: string[]) => keys.forEach((k) => delete store[k]),
    multiGet: async (keys: string[]) => keys.map((k) => [k, store[k] ?? null]),
  },
}));

import {
  classifyError, isValidGradYear, registerUser, savePendingRegistration,
  clearPendingRegistration, findKnownRegistration, MIN_GRAD_YEAR, MAX_GRAD_YEAR,
} from '@/lib/registration';

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(store).forEach((k) => delete store[k]);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('classifyError', () => {
  it.each([
    [{ code: '42501' }, 'permission'],
    [{ status: 401 }, 'permission'],
    [{ message: 'new row violates row-level security policy' }, 'permission'],
    [{ message: 'JWT expired' }, 'permission'],
    [{ code: '42P01' }, 'schema'],
    [{ code: 'PGRST202' }, 'schema'],
    [{ status: 404 }, 'schema'],
    [{ message: 'Failed to fetch' }, 'network'],
    [{ message: 'Network request failed' }, 'network'],
    [{ status: 0 }, 'network'],
    [{ code: '23505', status: 409, message: 'dup' }, 'unknown'],
    [null, 'network'], // no status/code at all is indistinguishable from a dead connection
  ])('classifies %p as %s', (err, kind) => {
    expect(classifyError(err).kind).toBe(kind);
  });
  it('always gives a title and message', () => {
    const r = classifyError({ code: 'x', status: 500 });
    expect(r.title && r.message).toBeTruthy();
  });
});

describe('isValidGradYear', () => {
  it('validates range and integer-ness', () => {
    expect(isValidGradYear(MIN_GRAD_YEAR)).toBe(true);
    expect(isValidGradYear(MAX_GRAD_YEAR)).toBe(true);
    expect(isValidGradYear(MIN_GRAD_YEAR - 1)).toBe(false);
    expect(isValidGradYear(MAX_GRAD_YEAR + 1)).toBe(false);
    expect(isValidGradYear(2026.5)).toBe(false);
    expect(isValidGradYear(NaN)).toBe(false);
    expect(isValidGradYear(null)).toBe(false);
    expect(isValidGradYear(undefined)).toBe(false);
  });
});

describe('registerUser', () => {
  it('returns null when the RPC succeeds', async () => {
    mockRpc.mockResolvedValue({ error: null });
    expect(await registerUser('u1', 'a@b.edu', 2026, 'p')).toBeNull();
    expect(mockUpsert).not.toHaveBeenCalled();
  });
  it('reports network failure without retrying', async () => {
    mockRpc.mockResolvedValue({ error: { message: 'Failed to fetch' } });
    expect((await registerUser('u1', 'a@b.edu', 2026, null))?.kind).toBe('network');
    expect(mockUpsert).not.toHaveBeenCalled();
  });
  it('falls back to upsert when the RPC is missing', async () => {
    mockRpc.mockResolvedValue({ error: { code: 'PGRST202', status: 404 } });
    mockUpsert.mockResolvedValue({ error: null });
    expect(await registerUser('u1', 'a@b.edu', 2026, null)).toBeNull();
    expect(mockUpsert).toHaveBeenCalledTimes(1);
  });
  it('returns the more specific error when both fail', async () => {
    mockRpc.mockResolvedValue({ error: { code: '42501' } });
    mockUpsert.mockResolvedValue({ error: { code: '23505', status: 409 } });
    expect((await registerUser('u1', 'a@b.edu', 2026, null))?.kind).toBe('permission');
  });
});

describe('pending registration storage', () => {
  it('saves lower-cased email and clears', async () => {
    await savePendingRegistration('A@B.edu', 2027, 'hi');
    expect(Object.values(store)).toEqual(expect.arrayContaining(['2027', 'hi', 'a@b.edu']));
    await clearPendingRegistration();
    expect(Object.keys(store)).toHaveLength(0);
  });
  it('prefers auth metadata over local storage', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { email: 'A@b.edu', user_metadata: { grad_year: 2028, prompt: 'x' } } } });
    expect(await findKnownRegistration()).toEqual({ gradYear: 2028, prompt: 'x', email: 'a@b.edu' });
  });
  it('uses local storage when it matches the email', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { email: 'a@b.edu', user_metadata: {} } } });
    await savePendingRegistration('a@b.edu', 2027, 'hi');
    expect((await findKnownRegistration()).gradYear).toBe(2027);
  });
  it('ignores local storage saved for another email', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { email: 'c@d.edu', user_metadata: {} } } });
    await savePendingRegistration('a@b.edu', 2027, 'hi');
    expect((await findKnownRegistration()).gradYear).toBeNull();
  });
});
