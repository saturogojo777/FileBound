/*
 * FileBound service worker — offline shell.
 *
 * Precaches the app shell (pages + manifest + icons). Static assets
 * (scripts, styles, fonts, images, workers) are cached at runtime,
 * same-origin only. User files are NEVER seen by the network layer —
 * they exist only in memory inside the page — so they can never be
 * cached here.
 *
 * Phase 2 note: add the bundled pdf.js worker URL to PRECACHE (or rely
 * on the runtime worker cache below, which covers it after first use).
 */
const SHELL_CACHE = 'filebound-shell-v2';
const ASSET_CACHE = 'filebound-assets-v2';

const PRECACHE = [
  '/',
  '/app/',
  '/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/privacy/',
  '/about/',
  '/offline/',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => Promise.allSettled(PRECACHE.map((url) => cache.add(url))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== ASSET_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Page navigations: network first, then cached page, then offline page.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return cached || caches.match('/offline/');
        }),
    );
    return;
  }

  // Static assets (including web workers): cache first, refresh in background.
  if (['script', 'style', 'image', 'font', 'worker'].includes(request.destination)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(ASSET_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      }),
    );
  }
});
