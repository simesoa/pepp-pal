/**
 * Campus / national support resources (migration 023).
 * Pure helpers: URL building + ordering. No identity, no network.
 */

/** Route to the Resources screen. Other surfaces (crisis card, SafetyModal, chat menu) link ONLY via this constant. */
export const RESOURCES_ROUTE = '/(app)/resources' as const;
/** Param value that turns on the "Talk to someone now" handoff section. */
export const RESOURCES_HANDOFF_PARAM = 'handoff';

export type ResourceKind =
  | 'counseling' | 'crisis_line' | 'campus_police' | 'health_services' | 'title_ix' | 'ombuds' | 'other';

export const RESOURCE_KINDS: ResourceKind[] = [
  'counseling', 'crisis_line', 'health_services', 'campus_police', 'title_ix', 'ombuds', 'other',
];

export interface Resource {
  id: string;
  scope: 'school' | 'global';
  kind: ResourceKind;
  name: string;
  phone: string | null;
  text_number: string | null;
  text_keyword: string | null;
  url: string | null;
  hours: string | null;
  notes: string | null;
}

/** tel: link; keeps digits and a leading + only. */
export function telUrl(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

/** sms: link; iOS separates the body with '&', others with '?'. */
export function smsUrl(number: string, keyword: string | null | undefined, os: string): string {
  const n = number.replace(/[^\d]/g, '');
  return keyword ? `sms:${n}${os === 'ios' ? '&' : '?'}body=${encodeURIComponent(keyword)}` : `sms:${n}`;
}

/** Only ever open https links from server data. */
export function safeWebUrl(url: string | null | undefined): string | null {
  return url && /^https:\/\/[^\s/]+/i.test(url) ? url : null;
}

/** Warm handoff: the caller's school counseling line first, else the first school crisis line, else null. */
export function pickHandoffResource(list: Resource[]): Resource | null {
  const school = list.filter((r) => r.scope === 'school' && (r.phone || r.text_number));
  return (
    school.find((r) => r.kind === 'counseling') ??
    school.find((r) => r.kind === 'crisis_line') ??
    null
  );
}

/** The always-available national line used when a school has none: 988. */
export function pickNationalHandoff(list: Resource[]): Resource | null {
  return list.find((r) => r.scope === 'global' && r.phone === '988') ?? list.find((r) => r.scope === 'global' && r.kind === 'crisis_line') ?? null;
}

export const CARE_CONCERNS = ['low_mood', 'distress', 'withdrawn', 'mentioned_harm', 'other'] as const;
export type CareConcern = typeof CARE_CONCERNS[number];

/** Minimal built-in fallback shown if the RPC is unavailable (migration missing/offline). Real public numbers only. */
export const FALLBACK_RESOURCES: Resource[] = [
  { id: 'fb-988', scope: 'global', kind: 'crisis_line', name: '988 Suicide & Crisis Lifeline', phone: '988', text_number: '988', text_keyword: null, url: 'https://988lifeline.org', hours: '24/7', notes: null },
  { id: 'fb-ctl', scope: 'global', kind: 'crisis_line', name: 'Crisis Text Line', phone: null, text_number: '741741', text_keyword: 'HOME', url: 'https://www.crisistextline.org', hours: '24/7', notes: null },
];
