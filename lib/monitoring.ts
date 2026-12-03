/**
 * Penn Pal – crash / error reporting (Sentry)
 *
 * - No-op unless EXPO_PUBLIC_SENTRY_DSN is set.
 * - Privacy: PII (emails, message bodies, tokens) is scrubbed in beforeSend;
 *   user context is the anonymous Supabase user id ONLY (never email/IP).
 * - Never throws: monitoring must not break the app.
 *
 * Usage:
 *   initMonitoring();                  // once, module scope in app/_layout.tsx
 *   setMonitoringUser(session?.user.id)
 *   captureError(error, 'chat.send');  // e.g. for Supabase `error` objects
 */
import * as Sentry from '@sentry/react-native';

const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;

let enabled = false;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const JWT_RE = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g;
const SENSITIVE_KEYS = /^(content|body|message|messages|text|email|password|token|access_token|refresh_token|authorization|apikey|prompt)$/i;

export function scrubString(s: string): string {
  return s.replace(EMAIL_RE, '[email]').replace(JWT_RE, '[token]');
}

/** Recursively redact sensitive keys / patterns. Depth-limited. */
export function scrub(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubString(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth > 6) return '[truncated]';
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEYS.test(k) ? '[redacted]' : scrub(v, depth + 1);
  }
  return out;
}

// Typed loosely on purpose so we don't depend on Sentry's exported event types.
/* eslint-disable @typescript-eslint/no-explicit-any */
export function scrubEvent<T extends Record<string, any>>(event: T): T {
  const e: Record<string, any> = event;
  // Keep only the anonymous id
  if (e.user) e.user = e.user.id ? { id: e.user.id } : undefined;
  delete e.request?.cookies;
  delete e.request?.headers;
  if (e.request?.data) e.request.data = '[redacted]';
  if (e.request?.query_string) e.request.query_string = '[redacted]';
  if (typeof e.message === 'string') e.message = scrubString(e.message);
  e.exception?.values?.forEach((v: any) => {
    if (typeof v.value === 'string') v.value = scrubString(v.value);
  });
  if (Array.isArray(e.breadcrumbs)) {
    e.breadcrumbs = e.breadcrumbs.map((b: any) => ({
      ...b,
      message: typeof b.message === 'string' ? scrubString(b.message) : b.message,
      data: b.data ? scrub(b.data) : b.data,
    }));
  }
  if (e.extra) e.extra = scrub(e.extra);
  if (e.contexts) e.contexts = scrub(e.contexts);
  return event;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function initMonitoring(): void {
  if (enabled || !DSN) return;
  try {
    Sentry.init({
      dsn: DSN,
      enabled: !__DEV__,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      beforeSend: (event) => scrubEvent(event),
      beforeBreadcrumb: (b) => {
        // Network breadcrumbs may carry URLs with query params/ids
        if (b.category === 'xhr' || b.category === 'fetch') {
          return { ...b, data: undefined };
        }
        return b;
      },
    });
    enabled = true;
  } catch {
    enabled = false;
  }
}

/** Set (or clear, with null/undefined) the anonymous user id. */
export function setMonitoringUser(userId: string | null | undefined): void {
  if (!enabled) return;
  try {
    Sentry.setUser(userId ? { id: userId } : null);
  } catch {
    /* ignore */
  }
}

/**
 * Report a handled error (e.g. a Supabase PostgrestError) with a short
 * context tag. Accepts Error, Supabase-style `{ message, code }`, or string.
 * Never include message bodies or emails in `extra`; they're scrubbed anyway.
 */
export function captureError(
  error: unknown,
  context?: string,
  extra?: Record<string, string | number | boolean | null>,
): void {
  if (!enabled || !error) return;
  try {
    let err: Error;
    if (error instanceof Error) {
      err = error;
    } else if (typeof error === 'object' && 'message' in (error as object)) {
      const o = error as { message?: unknown; code?: unknown };
      err = new Error(String(o.message ?? 'Unknown error'));
      err.name = o.code ? `SupabaseError:${String(o.code)}` : 'SupabaseError';
    } else {
      err = new Error(String(error));
    }
    Sentry.withScope((scope) => {
      if (context) scope.setTag('context', context);
      if (extra) scope.setExtras(extra);
      Sentry.captureException(err);
    });
  } catch {
    /* ignore */
  }
}

/** Wraps a Supabase `{ error }` result: reports it and returns it unchanged. */
export function reportSupabaseError<T extends { error: unknown }>(result: T, context: string): T {
  if (result.error) captureError(result.error, context);
  return result;
}
