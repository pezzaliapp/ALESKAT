// ─── ALESKAT Service Worker ──────────────────────────────────────────────────
// Strategia: network-first con timeout → sempre l'ultima versione quando sei
// online, avvio istantaneo e gioco completo quando sei offline.
// Nessun ricaricamento forzato a metà partita.
const VERSION = '4.0.0';
const CACHE   = `aleskat-${VERSION}`;
const TIMEOUT_MS = 3000;

const APP_FILES = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './fonts/orbitron-latin-500-normal.woff2',
  './fonts/orbitron-latin-700-normal.woff2',
  './fonts/orbitron-latin-900-normal.woff2',
  './fonts/rajdhani-latin-500-normal.woff2',
  './fonts/rajdhani-latin-700-normal.woff2',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(APP_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('aleskat-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
    // Compatibilità con le versioni precedenti dell'app (si aggiornano da sole)
    const clients = await self.clients.matchAll({ type: 'window' });
    clients.forEach(c => c.postMessage({ type: 'aleskat:updated', version: VERSION }));
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const network = fetch(req, { cache: 'no-store' }).then(res => {
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    });
    const timeout = new Promise(resolve => setTimeout(resolve, TIMEOUT_MS, null));
    try {
      const res = await Promise.race([network, timeout]);
      if (res) return res;
    } catch (_) { /* offline */ }
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
    try { return await network; } catch (_) { return Response.error(); }
  })());
});
