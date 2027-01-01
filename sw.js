// ---------------------------------------------------------------------------
// sw.js - the "service worker": saves the app on your device so it opens
// with no internet (handy in a garage or parking lot).
// When you change any file, bump VERSION so phones pick up the new copy.
// ---------------------------------------------------------------------------
const VERSION = 'obd-dash-v3';
const FILES = [
  './', './index.html', './styles.css', './manifest.json',
  './js/app.js', './js/ble.js', './js/elm327.js', './js/pids.js', './js/units.js',
  './js/dtc.js', './js/dtc-codes.js', './js/simulator.js', './js/gauge.js', './js/extras.js', './js/health.js', './js/parts.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// The app asks for this when you tap "Update now".
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });

// Use the saved copy first (instant and offline), then check online for a newer one.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const saved = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request).then((res) => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    }).catch(() => saved || cache.match('./index.html'));
    return saved || fresh;
  }));
});
