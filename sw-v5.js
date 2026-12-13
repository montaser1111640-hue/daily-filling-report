// Daily Filling Report service worker.
// File name stays sw-v5.js on purpose: phones that still hold the old worker
// only ever re-check this exact URL, so a new file name would never reach them.
// The version identity lives in CACHE_NAME below.
const VERSION = 'v6';
const CACHE_NAME = 'daily-filling-report-v6';
const PAGE_URL = './index.html';
const NET_TIMEOUT_MS = 4000;
const APP_SHELL = ['./app.webmanifest', './gf-192.png', './gf-512.png', './gf-maskable-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
      .then(() => {
        // Ask open pages to pick up the new build. The page reloads itself
        // once; a page from an older build simply ignores this message and
        // gets the fresh copy on its next open.
        return self.clients.matchAll({ type: 'window' }).then(list => {
          list.forEach(c => { try { c.postMessage({ type: 'dfr-sw-activated', version: VERSION }); } catch (e) {} });
        });
      })
  );
});

function networkFirstPage(req) {
  return new Promise(resolve => {
    let settled = false;
    const done = res => { if (!settled) { settled = true; resolve(res); } };

    const timer = setTimeout(() => {
      // Slow or dead network: answer from the last good copy instead of
      // leaving him staring at a blank screen.
      caches.match(PAGE_URL).then(hit => done(hit || offlinePage())).catch(() => done(offlinePage()));
    }, NET_TIMEOUT_MS);

    // cache: 'no-store' is the point of this rewrite. Without it the browser's
    // own HTTP cache can hand back the previous index.html for minutes after a
    // publish, which is exactly the "still the old build" report.
    fetch(req, { cache: 'no-store', credentials: 'same-origin' })
      .then(res => {
        clearTimeout(timer);
        if (res && res.ok && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(PAGE_URL, copy)).catch(() => {});
          done(res);
        } else {
          // A 404 from the host or a proxy page must never replace the last
          // good copy.
          caches.match(PAGE_URL).then(hit => done(hit || res));
        }
      })
      .catch(() => {
        clearTimeout(timer);
        caches.match(PAGE_URL).then(hit => done(hit || offlinePage()));
      });
  });
}

function offlinePage() {
  return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  const accept = req.headers.get('accept') || '';
  const isPage = req.mode === 'navigate' || accept.indexOf('text/html') !== -1;

  if (isPage) {
    event.respondWith(networkFirstPage(req));
    return;
  }

  // Everything else: cache first, then network, and keep a copy.
  event.respondWith(
    caches.match(req).then(cached => cached || fetch(req).then(res => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => offlinePage()))
  );
});
