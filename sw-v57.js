const BUILD = 57;
const SCOPE = new URL(self.registration.scope);
const PREFIX = `dfr:${SCOPE.pathname}:`;
const CACHE = `${PREFIX}${BUILD}`;
const PAGE = new URL('index.html', SCOPE).href;
const LOGO = new URL('dfr-splash-logo.png', SCOPE).href;
const DEADLINE_MS = 4000;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await freshPage();
    if (!response.ok || !(response.headers.get('content-type') || '').includes('text/html')) {
      throw new Error('App page not ready');
    }
    const html = await response.clone().text();
    if (!html.includes(`<meta name="dfr-build" content="${BUILD}">`)) throw new Error('App and worker build mismatch');
    await (await caches.open(CACHE)).put(PAGE, response);
    const logoResponse = await fetch(new URL('dfr-splash-logo.png', SCOPE), { cache:'reload', credentials:'same-origin' });
    if (!logoResponse.ok || !(logoResponse.headers.get('content-type') || '').includes('image/png')) {
      throw new Error('Splash logo not ready');
    }
    await (await caches.open(CACHE)).put(LOGO, logoResponse);
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && Number(key.slice(PREFIX.length)) < BUILD).map(key => caches.delete(key)));
  })());
});
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'DFR_APPLY_UPDATE') event.waitUntil(self.skipWaiting());
});
function freshPage(signal) {
  const url = new URL(PAGE);
  url.searchParams.set('dfr_fresh', Date.now().toString(36));
  return fetch(url, { cache:'no-store', credentials:'same-origin', signal });
}
async function pageResponse() {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), DEADLINE_MS);
  try {
    const response = await freshPage(abort.signal);
    if (response.ok && (response.headers.get('content-type') || '').includes('text/html')) {
      await (await caches.open(CACHE)).put(PAGE, response.clone()).catch(() => {});
      return response;
    }
  } catch (_) {} finally { clearTimeout(timer); }
  const cached = await (await caches.open(CACHE)).match(PAGE);
  return cached || new Response('Offline. Open the app again when connected.', { status:503, headers:{'Content-Type':'text/plain; charset=utf-8'} });
}
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method === 'GET' && request.url === LOGO) {
    event.respondWith((async () => {
      const cached = await (await caches.open(CACHE)).match(LOGO);
      return cached || fetch(request);
    })());
    return;
  }
  if (request.mode !== 'navigate' || request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === SCOPE.origin && (url.pathname === SCOPE.pathname || url.pathname === new URL(PAGE).pathname)) event.respondWith(pageResponse());
});

