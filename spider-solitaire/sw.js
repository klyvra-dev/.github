// Makes the installed game start instantly and work offline. VERSION is a hash of the files below, written by
// `npm run build`: when it changes, the browser downloads the new set and the next launch uses it.
const VERSION = 'spider-b9b44db4a7';
const FILES = ["./","index.html","manifest.webmanifest","src/app.js","src/engine.js","src/fonts.css","src/meta.js","src/solver.js","src/style.css","fonts/manrope-cyrillic.woff2","fonts/manrope-latin.woff2","fonts/outfit-latin.woff2","fonts/unbounded-cyrillic.woff2","fonts/unbounded-latin.woff2","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","icons/icon.svg"];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION)
  .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('spider-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit || fetch(e.request)));
});
