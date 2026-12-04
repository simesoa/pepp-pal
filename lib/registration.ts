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
import { MIN_SIGNUP_AGE } from '@/lib/config';
import { recordPendingTermsAcceptance } from '@/lib/consent';

export const PENDING_GRAD_YEAR_KEY = '@pennpal:pending_grad_year';
export const PENDING_PROMPT_KEY = '@pennpal:pending_prompt';
export const PENDING_EMAIL_KEY = '@pennpal:pending_email';

export const MIN_GRAD_YEAR = 2024;
export const MAX_GRAD_YEAR = 2040;

/** auth user_metadata key set at signUp once the user ticked the age box. */
export const AGE_CONFIRMED_META_KEY = 'age_confirmed_min';

export type ErrorKind = 'network' | 'permission' | 'schema' | 'domain' | 'unknown';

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

  // Server-side .edu verification (migration 011)
  if (msg.includes('email_domain_not_allowed')) {
    const reason = msg.split('email_domain_not_allowed:')[1]?.trim().split(/\s/)[0];
    return { kind: 'domain', title: 'Email not accepted', message: domainProblemMessage(reason) };
  }

  // Ban evasion (migration 019): deliberately generic, never says why.
  if (msg.includes('signup_unavailable')) {
    return { kind: 'domain', title: 'Signup unavailable', message: "We couldn't complete signup with this email. Please contact support if you think this is a mistake." };
  }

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

// ---------------------------------------------------------------------------
// .edu verification (mirrors email_domain_problem() in migration 011; the
// server is authoritative, this only gives fast, friendly feedback).
// ---------------------------------------------------------------------------

/** Starter list of disposable/fake .edu domains; keep in sync with the DB blocklist seed. */
export const BLOCKED_EDU_DOMAINS = [
  'fake.edu',
  'example.edu',
  'mailinator.edu',
  'tempmail.edu',
  'blocked.edu',
];

export function domainProblemMessage(reason?: string | null): string {
  switch (reason) {
    case 'format':
      return 'Please enter a valid email address.';
    case 'not_edu':
      return 'Please use your school (.edu) email address.';
    case 'blocked':
      return "That email domain isn't accepted. Please use your official school email.";
    case 'not_allowlisted':
      return "Penn Pal isn't open at your school yet — join the waitlist.";
    default:
      return "We couldn't verify that email. Please use your official school email.";
  }
}

/** cs.upenn.edu -> upenn.edu (same rule as normalize_school_domain()). */
export function normalizeSchoolDomain(email: string): string | null {
  const at = email.indexOf('@');
  if (at < 0) return null;
  const parts = email.slice(at + 1).trim().toLowerCase().split('.');
  return parts.slice(-2).join('.') || null;
}

/** Synchronous checks. Returns a reason code, or null if the email looks OK. */
export function localEmailProblem(email: string): string | null {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return 'format';
  if (!e.endsWith('.edu')) return 'not_edu';
  const domain = e.split('@')[1];
  const root = normalizeSchoolDomain(e);
  if (BLOCKED_EDU_DOMAINS.includes(domain) || (root && BLOCKED_EDU_DOMAINS.includes(root))) {
    return 'blocked';
  }
  return null;
}

/**
 * Full check: local rules first, then the server (covers admin-edited
 * blocklist and strict allowlist mode). Fails open if the RPC is missing or
 * unreachable – register_and_match enforces it again server-side.
 * Returns a friendly message, or null if OK.
 */
export async function checkEmailAllowed(email: string): Promise<string | null> {
  return (await checkEmailAllowedDetail(email)).message;
}

/** As checkEmailAllowed, plus the reason code ('not_allowlisted' => offer the waitlist). */
export async function checkEmailAllowedDetail(email: string): Promise<{ message: string | null; reason: string | null }> {
  const local = localEmailProblem(email);
  if (local) return { message: domainProblemMessage(local), reason: local };
  const { data, error } = await supabase.rpc('check_email_domain', { p_email: email.trim() });
  if (error) {
    logSupabaseError('rpc check_email_domain (ignored; server re-checks)', error);
    return { message: null, reason: null };
  }
  const res = data as { ok?: boolean; reason?: string | null } | null;
  return res && res.ok === false
    ? { message: domainProblemMessage(res.reason), reason: res.reason ?? null }
    : { message: null, reason: null };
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
/**
 * Record the age confirmation server-side (migration 015). Best effort and
 * backwards compatible: a missing RPC just logs. Only called when the user
 * actually confirmed at signup (flag in auth metadata).
 */
export async function recordAgeConfirmation(minAge: number = MIN_SIGNUP_AGE): Promise<void> {
  try {
    const { error } = await supabase.rpc('record_age_confirmation', { p_min_age: minAge });
    if (error) logSupabaseError('rpc record_age_confirmation (ignored)', error);
  } catch (e) {
    logSupabaseError('rpc record_age_confirmation (ignored)', e);
  }
}

async function recordPendingAgeConfirmation(): Promise<void> {
  try {
    const { data } = await supabase.auth.getUser();
    const meta = (data?.user?.user_metadata ?? {}) as Record<string, unknown>;
    const min = Number(meta[AGE_CONFIRMED_META_KEY]);
    if (Number.isFinite(min) && min >= 13) await recordAgeConfirmation(min);
  } catch {
    /* non-fatal */
  }
  await recordPendingTermsAcceptance(); // migration 019: same checkbox, same moment
}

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
  if (!rpcErr) {
    await recordPendingAgeConfirmation();
    return null;
  }
  logSupabaseError('rpc register_and_match', rpcErr);

  // A dead network won't be fixed by a second request – report it.
  const rpcKind = classifyError(rpcErr);
  if (rpcKind.kind === 'network' || rpcKind.kind === 'domain') return rpcKind;

  const { error: upsertErr } = await supabase
    .from('users')
    .upsert(
      { id: userId, email, grad_year: gradYear, prompt, status: 'waiting' },
      // Insert-only recovery: migration 014 revokes client UPDATE on users,
      // and an existing row needs no change (register_and_match owns updates).
      { onConflict: 'id', ignoreDuplicates: true },
    );
  if (!upsertErr) {
    await recordPendingAgeConfirmation();
    return null;
  }
  logSupabaseError('direct insert into users', upsertErr);

  // Prefer the more specific of the two failures.
  const upsertKind = classifyError(upsertErr);
  return upsertKind.kind === 'unknown' ? rpcKind : upsertKind;
}
