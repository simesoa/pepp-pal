import { supabase } from '@/lib/supabase';

/**
 * Generated pseudonyms (migration 017). The server is the only place an alias
 * is created; the client never derives or sets one. The partner card contains
 * alias + mark seed + (only when both users consented and the school is large
 * enough) a school label and monogram. Never email, ids, domain or grad year.
 */
export type ShowSchoolMode = 'off' | 'mutual' | 'reveal';

export interface PartnerSchool { label: string; monogram: string | null }
export interface PartnerCard {
  alias: string | null;
  mark: number | null;
  school: PartnerSchool | null;
}
export interface MyIdentity {
  alias: string | null;
  mark: number | null;
  show_school: ShowSchoolMode;
  regens_left: number;
  regens_limit: number;
  min_school_users: number;
}

/** Seed string for PairMark from a server-issued mark number (fallback keeps the old per-pair mark). */
export function markSeed(mark: number | null | undefined, fallback: string): string {
  return typeof mark === 'number' ? `alias-mark-${mark}` : fallback;
}

export function parsePartnerCard(raw: unknown): PartnerCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const s = r.school && typeof r.school === 'object' ? (r.school as Record<string, unknown>) : null;
  return {
    alias: typeof r.alias === 'string' ? r.alias : null,
    mark: typeof r.mark === 'number' ? r.mark : null,
    school: s && typeof s.label === 'string'
      ? { label: s.label, monogram: typeof s.monogram === 'string' ? s.monogram : null }
      : null,
  };
}

export function parseMyIdentity(raw: unknown): MyIdentity | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const mode = r.show_school === 'mutual' || r.show_school === 'reveal' ? r.show_school : 'off';
  return {
    alias: typeof r.alias === 'string' ? r.alias : null,
    mark: typeof r.mark === 'number' ? r.mark : null,
    show_school: mode,
    regens_left: Number(r.regens_left ?? 0),
    regens_limit: Number(r.regens_limit ?? 0),
    min_school_users: Number(r.min_school_users ?? 25),
  };
}

export async function fetchPartnerCard(pairId: string): Promise<PartnerCard | null> {
  const { data, error } = await supabase.rpc('get_partner_card', { p_pair_id: pairId });
  return error ? null : parsePartnerCard(data);
}

export async function fetchMyIdentity(): Promise<MyIdentity | null> {
  const { data, error } = await supabase.rpc('get_my_identity');
  return error ? null : parseMyIdentity(data);
}

export async function setShowSchool(mode: ShowSchoolMode): Promise<boolean> {
  const { error } = await supabase.rpc('set_show_school', { p_mode: mode });
  return !error;
}

/** Returns the new identity, or 'limit' when the monthly cap is used, or null on any other failure. */
export async function regenerateAlias(): Promise<MyIdentity | 'limit' | null> {
  const { data, error } = await supabase.rpc('regenerate_my_alias');
  if (error) return /alias_limit_reached|PP429/.test(`${error.code} ${error.message}`) ? 'limit' : null;
  return parseMyIdentity(data);
}
