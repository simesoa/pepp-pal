import fs from 'fs';
import path from 'path';
import en from '@/locales/en.json';

const ROOT = path.join(__dirname, '../..');
const SCAN_DIRS = ['app', 'components', 'lib', 'hooks', 'context'];

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === 'node_modules' ? [] : walk(p);
    return /\.(ts|tsx)$/.test(d.name) ? [p] : [];
  });
}

function flatten(o: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === 'object' ? flatten(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

const defined = new Set(flatten(en));
const namespaces = Object.keys(en);
// Prefixes of plural/nested objects are also valid targets (i18n-js `count` plurals).
const definedPrefixes = new Set([...defined].flatMap((k) => k.split('.').map((_, i, a) => a.slice(0, i + 1).join('.'))));

// Matches any string literal that looks like `<namespace>.<path>`, so keys stored in
// data tables (e.g. `{ key: 'chat.menu.reportSpam' }`) and `t('…')` calls are both covered.
const literal = new RegExp(`['"\`]((?:${namespaces.join('|')})(?:\\.[A-Za-z0-9_]+)+)['"\`]`, 'g');

describe('i18n keys', () => {
  const used = new Map<string, string>(); // key -> first file
  for (const dir of SCAN_DIRS) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const file of walk(abs)) {
      if (file.endsWith('lib/i18n.ts')) continue;
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        // Error-context labels ('admin.analytics.load') and doc comments look like keys but aren't.
        if (/captureError\(|logSupabaseError\(|^\s*(\*|\/\/)/.test(line)) continue;
        for (const m of line.matchAll(literal)) if (!used.has(m[1])) used.set(m[1], path.relative(ROOT, file));
      }
    }
  }

  it('finds a healthy number of key usages (guards against the scan silently breaking)', () => {
    expect(used.size).toBeGreaterThan(200);
  });

  it('every translation key used in code exists in locales/en.json', () => {
    const missing = [...used].filter(([k]) => !definedPrefixes.has(k)).map(([k, f]) => `${k}  (${f})`);
    expect(missing).toEqual([]);
  });

  it('has every track namespace', () => {
    for (const ns of ['common', 'ui', 'auth', 'status', 'waiting', 'banned', 'chat', 'safety', 'settings', 'policy', 'public', 'reveal', 'onboarding', 'admin', 'errorState']) {
      expect(en).toHaveProperty(ns);
    }
  });

  it('has no empty strings', () => {
    const empty = [...defined].filter((k) => k.split('.').reduce((o: any, p) => o?.[p], en as any) === '');
    expect(empty).toEqual([]);
  });
});
