/*
 * Service worker de l'application mobile.
 *
 *   - fichiers de l'application : mis en cache -> ouverture instantanée,
 *     même avec un réseau faible (index.html : réseau d'abord)
 *   - /api : JAMAIS mis en cache (le niveau de recharge doit être réel)
 *   - clic sur la notification « Recharge terminée » : rouvre l'application
 */
const CACHE = 'evse-mobile-v1';
const SHELL = ['/m/', '/m/manifest.webmanifest', '/m/icon.svg', '/m/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith('/m/')) return; // /api et le reste : réseau uniquement

  // Pages : réseau d'abord (mises à jour), cache si hors ligne
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('/m/', copy));
          return res;
        })
        .catch(() => caches.match('/m/')),
    );
    return;
  }

  // Fichiers (noms avec empreinte, donc immuables) : cache d'abord
  event.respondWith(
    caches.match(event.request).then(
      (hit) =>
        hit ??
        fetch(event.request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return res;
        }),
    ),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const open = clients.find((c) => c.url.includes('/m/'));
      return open ? open.focus() : self.clients.openWindow('/m/');
    }),
  );
});
