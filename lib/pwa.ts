/**
 * "Add to Home Screen" helpers for the web build. Pure / SSR-safe: every function
 * tolerates a missing `window`. Nothing here touches user data; the only thing
 * persisted is a single dismissal flag in localStorage.
 */
export const INSTALL_HINT_DISMISSED_KEY = 'pp.installHint.dismissed.v1';

export type InstallPlatform = 'ios' | 'android' | 'other';

interface Env {
  userAgent?: string;
  maxTouchPoints?: number;
  standaloneNav?: boolean;
  standaloneMedia?: boolean;
}

export function detectPlatform(ua: string, maxTouchPoints = 0): InstallPlatform {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  // iPadOS 13+ reports as Macintosh but has touch points.
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

/** True on phones/tablets (iOS or Android) in a regular browser tab, not already installed. */
export function shouldOfferInstall(env: Env): boolean {
  if (env.standaloneNav || env.standaloneMedia) return false;
  return detectPlatform(env.userAgent ?? '', env.maxTouchPoints ?? 0) !== 'other';
}

export function readEnv(): Env {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return {};
  return {
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    standaloneNav: (navigator as unknown as { standalone?: boolean }).standalone === true,
    standaloneMedia: typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches,
  };
}

export function isInstallHintDismissed(): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(INSTALL_HINT_DISMISSED_KEY) === '1'; }
  catch { return false; }
}

export function dismissInstallHint(): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(INSTALL_HINT_DISMISSED_KEY, '1'); }
  catch { /* private mode: the hint just reappears next visit */ }
}
