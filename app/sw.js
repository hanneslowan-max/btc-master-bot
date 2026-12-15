// BTC Terminal service worker.
// Shell files: served from cache (fast start, works offline). Engine data: network first,
// falling back to the last copy seen. Requests to exchanges are never intercepted.
// The two placeholders below are filled in by tools/build_dashboard.mjs.
const BUILD_ID = '__BUILD_ID__';
const PRECACHE = "__PRECACHE__";
const SHELL_CACHE = 'btc-terminal-shell-' + BUILD_ID;
const DATA_CACHE = 'btc-terminal-data';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    if (Array.isArray(PRECACHE)) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.addAll(PRECACHE.map(u => new Request(u, { cache: 'reload' })));
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('btc-terminal-shell-') && key !== SHELL_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.includes('/data/')) {
    event.respondWith((async () => {
      const cache = await caches.open(DATA_CACHE);
      try {
        const fresh = await fetch(req, { cache: 'no-store' });
        if (fresh.ok) await cache.put(url.pathname, fresh.clone());
        return fresh;
      } catch (err) {
        const old = await cache.match(url.pathname);
        if (old) return old;
        throw err;
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      return await fetch(req);
    } catch (err) {
      if (req.mode === 'navigate') {
        const home = await cache.match('./');
        if (home) return home;
      }
      throw err;
    }
  })());
});
