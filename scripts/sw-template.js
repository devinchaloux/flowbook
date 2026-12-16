/* Flowbook service worker, written by scripts/service-worker.mjs at build time. */
/* global self, caches, URL, Response */
const VERSION = __VERSION__;
const FILES = __FILES__;
const CACHE = `flowbook-${VERSION}`;
const scope = new URL(self.registration.scope);
const urlOf = (file) => new URL(file, scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const older = (await caches.keys()).filter((k) => k.startsWith('flowbook-') && k !== CACHE);
      for (const file of FILES) {
        const url = urlOf(file);
        // Built files have the content in their name: reuse the copy from the last version.
        const hashed = /-[\w-]{8}\.\w+$/.test(file);
        let kept;
        if (hashed) for (const key of older) kept ??= await (await caches.open(key)).match(url);
        const response = kept ?? (await fetch(url, { cache: 'reload' }));
        // A failed download fails the install; the browser tries again later.
        if (!response.ok) throw new Error(`Could not download ${file}`);
        await cache.put(url, response);
      }
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('flowbook-') && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

// The page asks for this when the person chooses to load the new version.
self.addEventListener('message', (event) => {
  if (event.data === 'update') void self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  let path = url.pathname.slice(scope.pathname.length);
  // Pages: the editor and the viewer (links carry their data after the #).
  if (path === '' || path.endsWith('/')) path += 'index.html';
  if (!FILES.includes(path)) return;
  event.respondWith(
    (async () => {
      const cached = await caches.match(urlOf(path), { cacheName: CACHE });
      return cached ?? fetch(request);
    })(),
  );
});
