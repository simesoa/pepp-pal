/**
 * Registration / recovery helpers shared by signup, the status router and
 * the match-status hook.
 *
 * Goal: make every failure on the "auth user -> public.users row" path
 * distinguishable (network vs. missing row vs. permission vs. missing DB
 * migration) and log the raw Supabase error so it can be debugged from the
 * browser console.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';

export const PENDING_GRAD_YEAR_KEY = '@pennpal:pending_grad_year';
export const PENDING_PROMPT_KEY = '@pennpal:pending_prompt';
export const PENDING_EMAIL_KEY = '@pennpal:pending_email';

export const MIN_GRAD_YEAR = 2024;
export const MAX_GRAD_YEAR = 2040;

export type ErrorKind = 'network' | 'permission' | 'schema' | 'unknown';

export interface ClassifiedError {
  kind: ErrorKind;
  title: string;
  message: string;
}

interface ErrLike {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
  status?: number;
}

export function logSupabaseError(context: string, err: unknown): void {
  const e = (err ?? {}) as ErrLike;
  console.warn(
    `[pennpal] ${context} failed — code=${e.code ?? 'n/a'} status=${e.status ?? 'n/a'} message=${e.message ?? String(err)}` +
      (e.details ? ` details=${e.details}` : '') +
      (e.hint ? ` hint=${e.hint}` : ''),
  );
}

/** Turn a raw Supabase/PostgREST/fetch error into a user-facing explanation. */
export function classifyError(err: unknown): ClassifiedError {
  const e = (err ?? {}) as ErrLike;
  const code = e.code ?? '';
  const msg = (e.message ?? '').toLowerCase();

  // Permission / auth: RLS violation, expired JWT, 401/403
  if (
    code === '42501' ||
    code === 'PGRST301' ||
    code === 'PGRST302' ||
    e.status === 401 ||
    e.status === 403 ||
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('jwt') ||
    msg.includes('not authenticated')
  ) {
    return {
      kind: 'permission',
      title: 'Permission problem',
      message:
        "Your session isn't allowed to read or create your profile. Try signing out and back in. If it keeps happening, contact support.",
    };
  }

  // Database not set up: missing table / function / schema cache
  if (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    e.status === 404 ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  ) {
    return {
      kind: 'schema',
      title: 'Service not ready',
      message:
        "The server isn't fully set up yet (a database update is missing). Please try again later or contact support.",
    };
  }

  // Network: fetch itself failed (no HTTP response, no Postgres code)
  if (
    !code &&
    (e.status === 0 ||
      e.status === undefined ||
      msg.includes('failed to fetch') ||
      msg.includes('network request failed') ||
      msg.includes('networkerror') ||
      msg.includes('load failed') ||
      msg.includes('timeout'))
  ) {
    return {
      kind: 'network',
      title: 'No connection',
      message: 'Could not reach the server. Check your connection and try again.',
    };
  }

  return {
    kind: 'unknown',
    title: 'Something went wrong',
    message: 'We hit an unexpected error setting up your account. Please try again.',
  };
}

export function isValidGradYear(y: number | null | undefined): y is number {
  return typeof y === 'number' && Number.isInteger(y) && y >= MIN_GRAD_YEAR && y <= MAX_GRAD_YEAR;
}

export async function savePendingRegistration(email: string, gradYear: number, prompt: string) {
  await AsyncStorage.multiSet([
    [PENDING_GRAD_YEAR_KEY, String(gradYear)],
    [PENDING_PROMPT_KEY, prompt],
    [PENDING_EMAIL_KEY, email.toLowerCase()],
  ]);
}

export async function clearPendingRegistration() {
  await AsyncStorage.multiRemove([PENDING_GRAD_YEAR_KEY, PENDING_PROMPT_KEY, PENDING_EMAIL_KEY]);
}

/**
 * Look for a previously supplied grad year: first in the auth user's
 * metadata (set at signUp; survives device/browser changes), then in local
 * storage (ignored if it was saved for a different email).
 */
export async function findKnownRegistration(): Promise<{
  gradYear: number | null;
  prompt: string | null;
  email: string;
}> {
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  const email = (user?.email ?? '').toLowerCase();
  const meta = (user?.user_metadata ?? {}) as { grad_year?: unknown; prompt?: unknown };

  const metaYear = Number(meta.grad_year);
  if (isValidGradYear(metaYear)) {
    return {
      gradYear: metaYear,
      prompt: typeof meta.prompt === 'string' && meta.prompt ? meta.prompt : null,
      email,
    };
  }

  const [[, y], [, p], [, e]] = await AsyncStorage.multiGet([
    PENDING_GRAD_YEAR_KEY,
    PENDING_PROMPT_KEY,
    PENDING_EMAIL_KEY,
  ]);
  const storedYear = y ? parseInt(y, 10) : NaN;
  const emailOk = !e || e === email; // legacy entries have no email
  if (emailOk && isValidGradYear(storedYear)) {
    return { gradYear: storedYear, prompt: p || null, email };
  }
  return { gradYear: null, prompt: null, email };
}

/**
 * Create (or update) the caller's public.users row.
 * Tries the register_and_match RPC, then falls back to a direct upsert
 * (works if migration 004 hasn't been applied but RLS allows insert).
 * Returns null on success or the classified error.
 */
export async function registerUser(
  userId: string,
  email: string,
  gradYear: number,
  prompt: string | null,
): Promise<ClassifiedError | null> {
  const { error: rpcErr } = await supabase.rpc('register_and_match', {
    p_grad_year: gradYear,
    p_prompt: prompt,
  });
  if (!rpcErr) return null;
  logSupabaseError('rpc register_and_match', rpcErr);

  // A dead network won't be fixed by a second request – report it.
  const rpcKind = classifyError(rpcErr);
  if (rpcKind.kind === 'network') return rpcKind;

  const { error: upsertErr } = await supabase
    .from('users')
    .upsert(
      { id: userId, email, grad_year: gradYear, prompt, status: 'waiting' },
      { onConflict: 'id', ignoreDuplicates: false },
    );
  if (!upsertErr) return null;
  logSupabaseError('direct insert into users', upsertErr);

  // Prefer the more specific of the two failures.
  const upsertKind = classifyError(upsertErr);
  return upsertKind.kind === 'unknown' ? rpcKind : upsertKind;
}
