const CACHE_NAME = 'daily-filling-report-v4';
const APP_SHELL = ['./manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-512-maskable.png'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  const accept = req.headers.get('accept') || '';
  const isPage = req.mode === 'navigate' || accept.indexOf('text/html') !== -1;

  if (isPage) {
    event.respondWith(
      fetch(req)
        .then(res => {
          // Keep a page copy only when the server really served the app.
          // An error page (404 from the host, 5xx, a proxy page) must never
          // replace the last good copy, otherwise the app "disappears" for
          // that phone until its cache is cleared.
          if (res && res.ok && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put('./index.html', copy)).catch(() => {});
            return res;
          }
          return caches.match('./index.html').then(hit => hit || res);
        })
        .catch(() =>
          caches.match('./index.html').then(hit =>
            hit || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
          )
        )
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(cached => cached || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {}); }
      return res;
    }))
  );
});
