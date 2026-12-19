const CACHE = 'jorea-v1';
const SHELL = ['./', 'index.html', 'css/style.css', 'js/engine.js', 'js/gate.js', 'js/fx.js', 'js/app.js', 'manifest.webmanifest',
  'assets/icon-192.png', 'assets/icon-512.png', 'assets/apple-touch-icon.png', 'data/index.json'];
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
  // الصفحة والأكواد: الأحدث من الشبكة أولاً (تصل التحديثات فوراً)، وبدون إنترنت من الكاش
  if (r.mode === 'navigate' || /\.(html|js|css|webmanifest)$/.test(u.pathname) || u.pathname.endsWith('/')) {
    e.respondWith(fetch(r, { cache: 'no-cache' }).then(res => put(r, res)).catch(() => caches.match(r, { ignoreSearch: true }).then(h => h || caches.match('index.html') || caches.match('./'))));
    return;
  }
  // قاعدة الأدوية: من الكاش فوراً ثم تحديث بالخلفية
  if (u.pathname.includes('/data/')) {
    e.respondWith(caches.match(r).then(hit => { const net = fetch(r).then(res => put(r, res)).catch(() => hit); return hit || net; }));
    return;
  }
  e.respondWith(caches.match(r, { ignoreSearch: true }).then(hit => hit || fetch(r).then(res => put(r, res))));
});
