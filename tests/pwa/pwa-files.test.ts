// NOTE: no `@jest-environment node` docblock: under jest-expo SDK 58 it makes the lazy winter globals throw at teardown.
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('PWA manifest + template', () => {
  const m = JSON.parse(read('public/manifest.webmanifest'));
  it('is installable', () => {
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBeTruthy();
    expect(m.name).toBe('Penn Pal');
    const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
    for (const i of m.icons) expect(fs.existsSync(path.join(root, 'public', i.src))).toBe(true);
    expect(m.icons.some((i: { purpose: string }) => i.purpose === 'maskable')).toBe(true);
  });
  it('theme colours come from the Sunroom tokens', () => {
    const { light } = require('../../lib/theme/tokens');
    expect(m.theme_color.toLowerCase()).toBe(light.accent.toLowerCase());
    expect(m.background_color.toLowerCase()).toBe(light.bg.toLowerCase());
  });
  it('template keeps Expo placeholders and links manifest + iOS tags', () => {
    const h = read('public/index.html');
    for (const s of ['%LANG_ISO_CODE%', '%WEB_TITLE%', 'rel="manifest"', 'apple-mobile-web-app-capable', 'apple-touch-icon', '<div id="root">'])
      expect(h).toContain(s);
  });
  it('vercel.json serves sw.js uncached and the manifest with the right type', () => {
    const v = JSON.parse(read('vercel.json'));
    const h = (src: string) => Object.fromEntries(v.headers.find((x: { source: string }) => x.source === src).headers.map((x: { key: string; value: string }) => [x.key, x.value]));
    expect(h('/sw.js')['Cache-Control']).toMatch(/no-cache/);
    expect(h('/manifest.webmanifest')['Content-Type']).toMatch(/application\/manifest\+json/);
  });
});

describe('service worker never touches API / message data', () => {
  function load() {
    const listeners: Record<string, (e: any) => void> = {};
    const self: any = { location: { origin: 'https://app.example' }, addEventListener: (t: string, f: any) => { listeners[t] = f; }, skipWaiting() {}, clients: { claim() {} } };
    vm.runInNewContext(read('public/sw.js'), { self, URL, caches: { open: () => new Promise(() => {}) }, fetch: () => { throw new Error('network'); } });
    return listeners.fetch;
  }
  const req = (url: string, o: { method?: string; mode?: string; headers?: Record<string, string> } = {}) => ({
    url, method: o.method ?? 'GET', mode: o.mode ?? 'no-cors',
    headers: { has: (k: string) => Object.keys(o.headers ?? {}).some((h) => h.toLowerCase() === k) },
  });
  const handled = (r: unknown) => { let called = false; load()({ request: r, respondWith: () => { called = true; } }); return called; };

  it('ignores Supabase, API-ish paths, POSTs, navigations, authorized + range requests', () => {
    expect(handled(req('https://abc.supabase.co/rest/v1/messages?select=*'))).toBe(false);
    expect(handled(req('https://abc.supabase.co/realtime/v1/websocket'))).toBe(false);
    expect(handled(req('https://app.example/rest/v1/messages'))).toBe(false);
    expect(handled(req('https://app.example/_expo/static/js/web/a.js', { method: 'POST' }))).toBe(false);
    expect(handled(req('https://app.example/chat', { mode: 'navigate' }))).toBe(false);
    expect(handled(req('https://app.example/', { mode: 'navigate' }))).toBe(false);
    expect(handled(req('https://app.example/_expo/static/js/web/a.js', { headers: { authorization: 'Bearer x' } }))).toBe(false);
    expect(handled(req('https://app.example/assets/x.ttf', { headers: { range: 'bytes=0-1' } }))).toBe(false);
    expect(handled(req('https://app.example/_expo/static/js/web/a.js?token=1'))).toBe(false);
  });
  it('caches hashed static assets only', () => {
    expect(handled(req('https://app.example/_expo/static/js/web/entry-abc.js'))).toBe(true);
    expect(handled(req('https://app.example/assets/fonts/Nunito.ttf'))).toBe(true);
    expect(handled(req('https://app.example/icons/icon-192.png'))).toBe(true);
  });
});
