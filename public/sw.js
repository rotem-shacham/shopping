// Keeps the app opening in a store with no reception.
const CACHE = 'shopping-1';
const FILES = ['/app.js', '/store.js', '/core.js', '/dict.js', '/style.css', '/vendor/preact.js', '/fonts/fredoka-he.woff2', '/fonts/fredoka-la.woff2', '/icons/192.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (/\/(ws|state|ops)$/.test(url.pathname)) return;
  const photo = /\/photo\/[a-z0-9]+$/i.test(url.pathname);
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request, { ignoreVary: true });
    if (photo && hit) return hit;
    const net = fetch(e.request).then((r) => {
      if (r.ok && r.status === 200) e.waitUntil(c.put(e.request, r.clone()));
      return r;
    });
    if (!hit) return net;
    // Newest version when the network answers quickly, saved copy when it doesn't
    net.catch(() => {});
    return Promise.race([net.catch(() => hit), new Promise((ok) => setTimeout(() => ok(hit), 2500))]);
  })());
});
