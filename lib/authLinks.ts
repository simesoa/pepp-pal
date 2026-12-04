/**
 * Central auth-link helper: builds the redirect URLs we hand to Supabase
 * (signup confirmation, password reset) and parses the links that come back,
 * on web, in Expo Go / dev builds, and in production native builds.
 *
 * Link shapes handled:
 *  - PKCE:     <base>/auth/callback?code=…           (and /auth/reset-password?code=…)
 *  - Implicit: <base>/auth/callback#access_token=…&refresh_token=…&type=signup|recovery|email_change
 *  - Errors:   …#error=access_denied&error_code=otp_expired&error_description=…  (or in the query)
 * <base> is pennpal:// (build), exp://host:port/--/ (Expo Go) or https://SITE_URL (universal link).
 */
import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import { SITE_URL } from '@/lib/config';

export const CALLBACK_PATH = 'auth/callback';
export const RESET_PATH = 'auth/reset-password';

export type AuthLinkType = 'signup' | 'recovery' | 'email_change' | 'magiclink' | 'invite' | string;

export type ParsedAuthLink =
  | { kind: 'code'; code: string; route: 'callback' | 'reset'; type?: AuthLinkType }
  | { kind: 'tokens'; accessToken: string; refreshToken: string; route: 'callback' | 'reset'; type?: AuthLinkType }
  | { kind: 'error'; code?: string; description: string; expired: boolean; route: 'callback' | 'reset' }
  | { kind: 'none' };

const SITE_PLACEHOLDER = /TODO/i;

/** Origin for web redirect URLs: configured SITE_URL, else the current origin (local dev / previews). */
function webBase(): string {
  if (!SITE_PLACEHOLDER.test(SITE_URL)) return SITE_URL;
  if (typeof window !== 'undefined' && window.location?.origin) return window.location.origin;
  return SITE_URL;
}

function buildRedirect(path: string): string {
  if (Platform.OS === 'web') return `${webBase()}/${path}`;
  // createURL yields pennpal://<path> in builds, exp://<host>/--/<path> in Expo Go.
  return Linking.createURL(path);
}

export const getConfirmRedirectUrl = (): string => buildRedirect(CALLBACK_PATH);
export const getResetRedirectUrl = (): string => buildRedirect(RESET_PATH);

function splitUrl(url: string): { base: string; params: Record<string, string> } {
  const hashIdx = url.indexOf('#');
  const beforeHash = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
  const hash = hashIdx >= 0 ? url.slice(hashIdx + 1) : '';
  const qIdx = beforeHash.indexOf('?');
  const base = qIdx >= 0 ? beforeHash.slice(0, qIdx) : beforeHash;
  const query = qIdx >= 0 ? beforeHash.slice(qIdx + 1) : '';
  const params: Record<string, string> = {};
  // Query first, hash wins on conflict (Supabase puts tokens/errors in the hash).
  for (const part of [query, hash]) {
    if (!part) continue;
    try {
      new URLSearchParams(part).forEach((v, k) => { params[k] = v; });
    } catch {
      /* malformed – ignore */
    }
  }
  return { base, params };
}

function routeOf(base: string, siteUrl: string): 'callback' | 'reset' | null {
  const m = /(?:^|[/:])auth\/(callback|reset-password)\/?$/.exec(base);
  if (!m) return null;
  // Universal links: only accept our own https host.
  const web = /^https?:\/\/([^/]+)/i.exec(base);
  if (web) {
    let host = '';
    try { host = new URL(siteUrl).host; } catch { /* placeholder */ }
    if (!host || web[1].toLowerCase() !== host.toLowerCase()) return null;
  }
  return m[1] === 'callback' ? 'callback' : 'reset';
}

/** Parse an incoming URL. Returns {kind:'none'} for anything that is not an auth link. */
export function parseAuthUrl(url: string | null | undefined, siteUrl: string = SITE_URL): ParsedAuthLink {
  if (!url || typeof url !== 'string') return { kind: 'none' };
  const { base, params } = splitUrl(url.trim());
  const route = routeOf(base, siteUrl);
  if (!route) return { kind: 'none' };

  if (params.error || params.error_code || params.error_description) {
    const code = params.error_code || params.error;
    const description = (params.error_description || params.error || 'Link is invalid').replace(/\+/g, ' ');
    const expired = code === 'otp_expired' || /expired|invalid|already/i.test(description);
    return { kind: 'error', code, description, expired, route };
  }
  if (params.access_token && params.refresh_token) {
    return { kind: 'tokens', accessToken: params.access_token, refreshToken: params.refresh_token, route, type: params.type };
  }
  if (params.code) return { kind: 'code', code: params.code, route, type: params.type };
  return { kind: 'none' };
}

export type AuthLinkResult =
  | { status: 'confirmed' }   // signup / email_change / magiclink – session established
  | { status: 'recovery' }    // password recovery – session established, show reset form
  | { status: 'error'; message: string; expired: boolean };

interface AuthApi {
  exchangeCodeForSession(code: string): Promise<{ error: { message: string } | null }>;
  setSession(s: { access_token: string; refresh_token: string }): Promise<{ error: { message: string } | null }>;
}

/** Complete an auth link against supabase.auth. Returns null when the URL is not an auth link. */
export async function handleAuthUrl(url: string, auth: AuthApi, siteUrl: string = SITE_URL): Promise<AuthLinkResult | null> {
  const link = parseAuthUrl(url, siteUrl);
  if (link.kind === 'none') return null;
  if (link.kind === 'error') return { status: 'error', message: link.description, expired: link.expired };

  const isRecovery = link.type === 'recovery' || (link.type === undefined && link.route === 'reset');
  try {
    const { error } =
      link.kind === 'code'
        ? await auth.exchangeCodeForSession(link.code)
        : await auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken });
    if (error) {
      return { status: 'error', message: error.message, expired: /expired|invalid|already|used/i.test(error.message) };
    }
  } catch (e) {
    return { status: 'error', message: e instanceof Error ? e.message : 'Unknown error', expired: false };
  }
  return { status: isRecovery ? 'recovery' : 'confirmed' };
}

// ── Last-result store (screens mounted by the router read this) ─────────────
let lastResult: AuthLinkResult | null = null;
const subscribers = new Set<(r: AuthLinkResult | null) => void>();

export function getLastAuthLinkResult(): AuthLinkResult | null {
  return lastResult;
}
export function setLastAuthLinkResult(r: AuthLinkResult | null): void {
  lastResult = r;
  subscribers.forEach((fn) => fn(r));
}
export function subscribeAuthLinkResult(fn: (r: AuthLinkResult | null) => void): () => void {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
}
