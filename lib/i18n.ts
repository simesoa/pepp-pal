import { I18n } from 'i18n-js';
import { getLocales } from 'expo-localization';
import en from '@/locales/en.json';

type Dict = typeof en;
type Path<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Path<T[K], `${P}${K}.`>;
}[keyof T & string];
/** Compile-time checked translation keys, derived from locales/en.json. */
export type TranslationKey = Path<Dict>;

export const SUPPORTED_LOCALES = ['en'] as const;

export const i18n = new I18n({ en });
i18n.defaultLocale = 'en';
i18n.enableFallback = true;

function detectLocale(): string {
  try {
    const code = getLocales()[0]?.languageCode ?? 'en';
    return (SUPPORTED_LOCALES as readonly string[]).includes(code) ? code : 'en';
  } catch {
    return 'en';
  }
}
i18n.locale = detectLocale();

export function setLocale(locale: string) { i18n.locale = locale; }
export function getLocale(): string { return i18n.locale; }

/** t('common.cancel'), t('ui.toast.dismiss'), t('foo.count', { count: 2 }). */
export function t(key: TranslationKey, options?: Record<string, unknown>): string {
  return i18n.t(key, options);
}
