const CACHE = 'jorea-v6-doses';
const SHELL = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(SHELL.map(u => c.add(u)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const put = (r, res) => { if (res && res.ok) { const a = res.clone(); caches.open(CACHE).then(c => c.put(r, a)); } return res; };
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url); if (u.origin !== location.origin) return;
  // قاعدة الأدوية الخارجية (إن أُضيفت لاحقاً): من الكاش فوراً ثم تحديث بالخلفية
  if (u.pathname.includes('/data/')) {
    e.respondWith(caches.match(r).then(hit => { const net = fetch(r).then(res => put(r, res)).catch(() => hit); return hit || net; }));
    return;
  }
  // الصفحة والأكواد والمانيفست: الأحدث من الشبكة أولاً، وبدون إنترنت من الكاش
  if (r.mode === 'navigate' || /\.(html|js|css|json|webmanifest)$/.test(u.pathname) || u.pathname.endsWith('/')) {
    e.respondWith(fetch(r, { cache: 'no-cache' }).then(res => put(r, res)).catch(() => caches.match(r, { ignoreSearch: true }).then(h => h || caches.match('index.html') || caches.match('./'))));
    return;
  }
  e.respondWith(caches.match(r, { ignoreSearch: true }).then(hit => hit || fetch(r).then(res => put(r, res))));
});
