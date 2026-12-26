/* Программа целиком сохраняется в телефоне и открывается без интернета. При обновлении файлов смените номер. */
const NAME = 'uchet-2';
const FILES = ['./', 'index.html', 'local.js', 'xlsx.js', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-180.png'];
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(NAME);
  await c.addAll(FILES);
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('uchet-') && k !== NAME) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const ours = new URL(e.request.url).origin === location.origin;
  if (!ours && !/fonts\.(googleapis|gstatic)\.com/.test(e.request.url)) return;
  e.respondWith((async () => {
    const c = await caches.open(NAME), hit = await c.match(e.request.url, { ignoreSearch: ours, ignoreVary: true });
    if (hit) return hit;
    const r = await fetch(ours ? e.request : new Request(e.request.url, { mode: 'cors' }));
    if (r.ok) await c.put(e.request.url, r.clone());
    return r;
  })());
});
