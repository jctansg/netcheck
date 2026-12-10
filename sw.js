/* Service worker for NetCheck — app shell offline cache. */
/** Cache name; bump this to invalidate the offline app shell. */
const CACHE = 'netcheck-v1';
/** Static assets cached on install. Large speed-test payloads are excluded. */
const SHELL = [
  './', './index.html', './style.css', './app.js', './i18n.js',
  './manifest.webmanifest', './icon.svg', './og-image.png',
  './zh.html', './hi.html', './es.html', './fr.html', './id.html',
  './pt.html', './ru.html', './ar.html', './ja.html', './ko.html', './vn.html'
];
/** Cache the app shell, then activate immediately. */
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
/** Remove stale caches and take control of open pages. */
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
/**
 * Network-first for same-origin files, with the cache as an offline fallback.
 * Speed-test `.bin` payloads bypass the cache entirely — caching them would be
 * both wasteful and misleading for a measurement.
 */
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.endsWith('.bin')) return; // speed-test payloads are never cached
  event.respondWith(
    fetch(request).then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy));
      }
      return res;
    }).catch(() => caches.match(request).then(hit => hit || Response.error()))
  );
});
