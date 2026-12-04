/* Penn Pal service worker — STATIC ASSET CACHING ONLY.
 *
 * Privacy rule (anonymity is the product): this worker must never see, store or replay
 * message data, auth tokens, Supabase/API responses or HTML pages. It therefore:
 *   - handles only same-origin GET requests under /_expo/static/ (content-hashed JS/CSS),
 *     /assets/ (fonts/images from the bundle) and /icons/;
 *   - lets everything else (navigations, Supabase REST/Realtime/Auth on other origins,
 *     any request carrying Authorization, Range requests) go straight to the network by
 *     NOT calling respondWith();
 *   - caches only successful basic (same-origin) responses.
 * No push handlers, no background sync. Bump VERSION to drop old caches.
 */
const VERSION = 'pp-static-v1';
const STATIC_PREFIXES = ['/_expo/static/', '/assets/', '/icons/'];

function isCacheable(request) {
  if (request.method !== 'GET') return false;
  if (request.headers.has('authorization') || request.headers.has('range')) return false;
  if (request.mode === 'navigate') return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  if (url.search && !url.pathname.startsWith('/assets/')) return false;
  return STATIC_PREFIXES.some((p) => url.pathname.startsWith(p));
}

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!isCacheable(request)) return; // network, untouched
  event.respondWith(
    caches.open(VERSION).then((cache) =>
      cache.match(request).then((hit) => hit || fetch(request).then((res) => {
        if (res && res.ok && res.type === 'basic') cache.put(request, res.clone());
        return res;
      })),
    ),
  );
});
