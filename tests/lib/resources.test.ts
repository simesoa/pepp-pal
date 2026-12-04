import fs from 'fs';
import path from 'path';
import {
  FALLBACK_RESOURCES, pickHandoffResource, pickNationalHandoff, safeWebUrl, smsUrl, telUrl, RESOURCES_ROUTE, type Resource,
} from '@/lib/resources';

const base: Resource = { id: 'x', scope: 'school', kind: 'counseling', name: 'N', phone: '555-0100', text_number: null, text_keyword: null, url: null, hours: null, notes: null };

describe('resource URLs', () => {
  it('builds tel/sms links', () => {
    expect(telUrl('(555) 010-0100')).toBe('tel:5550100100');
    expect(telUrl('+1 800-662-4357')).toBe('tel:+18006624357');
    expect(smsUrl('741741', 'HOME', 'ios')).toBe('sms:741741&body=HOME');
    expect(smsUrl('741741', 'HOME', 'android')).toBe('sms:741741?body=HOME');
    expect(smsUrl('988', null, 'ios')).toBe('sms:988');
  });
  it('only allows https web links', () => {
    expect(safeWebUrl('https://988lifeline.org')).toBe('https://988lifeline.org');
    expect(safeWebUrl('http://x.com')).toBeNull();
    expect(safeWebUrl('javascript:alert(1)')).toBeNull();
    expect(safeWebUrl(null)).toBeNull();
  });
});

describe('warm handoff', () => {
  const list: Resource[] = [
    { ...base, id: 'a', scope: 'global', kind: 'crisis_line', name: '988', phone: '988' },
    { ...base, id: 'b', kind: 'campus_police' },
    { ...base, id: 'c', kind: 'crisis_line' },
    { ...base, id: 'd', kind: 'counseling' },
  ];
  it('prefers the school counseling line', () => expect(pickHandoffResource(list)?.id).toBe('d'));
  it('falls back to a school crisis line', () => expect(pickHandoffResource(list.filter((r) => r.id !== 'd'))?.id).toBe('c'));
  it('returns null with no school contact and national picks 988', () => {
    expect(pickHandoffResource(list.filter((r) => r.scope === 'global'))).toBeNull();
    expect(pickNationalHandoff(list)?.id).toBe('a');
  });
  it('fallback set contains 988', () => expect(pickNationalHandoff(FALLBACK_RESOURCES)?.phone).toBe('988'));
});

describe('wiring', () => {
  const read = (f: string) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
  it('entry points link only through the route constant', () => {
    expect(RESOURCES_ROUTE).toBe('/(app)/resources');
    for (const f of ['components/ChatMenuModal.tsx', 'components/SafetyModal.tsx', 'app/(app)/settings.tsx']) {
      expect(read(f)).toContain('RESOURCES_ROUTE');
    }
  });
  it('resources screen never sends ids or school to the server', () => {
    const src = read('hooks/useResources.ts');
    expect(src).toContain("rpc('get_my_resources')");
    expect(src).not.toMatch(/rpc\('get_my_resources',/);
  });
  it('migration is RLS-on, search_path-pinned and grants nothing to anon', () => {
    const sql = read('supabase/migrations/023_campus_resources_care.sql');
    expect(sql).toMatch(/school_resources enable row level security/);
    expect(sql).toMatch(/care_alerts enable row level security/);
    expect(sql).not.toMatch(/to anon/);
    expect((sql.match(/security definer set search_path = public/g) ?? []).length).toBeGreaterThanOrEqual(8);
  });
});
