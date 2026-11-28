/* =========================================================
   sw.js — permite abrir a app sem rede
   - Ficheiros da app: tenta a rede primeiro (para receber atualizações)
     e, se falhar, usa a última cópia guardada.
   - Chart.js e tipos de letra (CDN): usa a cópia guardada, se existir.
   - API do GitHub: nunca passa por aqui (sempre direto).
   ========================================================= */
const CACHE = 'gestao-banca-v1';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/crypto.js', 'js/bank.js', 'js/insights.js', 'js/storage.js', 'js/charts.js',
  'js/sync.js', 'js/app.js', 'js/boot.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'
];
const CDN = ['https://cdn.jsdelivr.net/', 'https://fonts.googleapis.com/', 'https://fonts.gstatic.com/'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req, { cache: 'no-store' });
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const page = await cache.match('index.html');
      if (page) return page;
    }
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = req.url;
  if (CDN.some((p) => url.startsWith(p))) { e.respondWith(cacheFirst(req)); return; }
  if (new URL(url).origin === self.location.origin) e.respondWith(networkFirst(req));
  // Tudo o resto (ex.: api.github.com) segue direto para a rede
});
