// Service worker mínimo: permite instalar la app (PWA y APK) y muestra un
// aviso si no hay internet. No guarda datos de Firebase: siempre se leen en línea.
const CACHE = 'alquilados-v1';
const OFFLINE = './offline.html';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, './icons/icon-192.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

// Solo interviene en la navegación de páginas: primero la red, y sin conexión muestra el aviso.
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});
