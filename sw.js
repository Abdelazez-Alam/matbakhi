const V = 'matbakhi-v7';
const SHELL = ['./', 'index.html', 'css/style.css', 'js/app.js', 'js/views.js', 'js/utils.js', 'js/schema.js', 'js/store.js',
  'js/logic.js', 'js/ui.js', 'js/planner.js', 'js/monitor.js', 'js/env.js', 'js/admin.js', 'js/health.js', 'js/backup.js', 'js/importflow.js', 'js/prefs.js', 'js/version.js', 'js/firebase.js', 'js/firebase-config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
const SDK = ['app', 'auth', 'firestore'].map((n) => `https://www.gstatic.com/firebasejs/10.14.1/firebase-${n}.js`);

self.addEventListener('install', (e) => {
  const files = [...SHELL, ...SDK].map((u) => new Request(u, { cache: 'reload' }));
  e.waitUntil(caches.open(V).then((c) => c.addAll(files)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('matbakhi-') && k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  const sameOrigin = u.origin === location.origin;
  const sdk = u.origin === 'https://www.gstatic.com' && u.pathname.startsWith('/firebasejs/');
  if (!sameOrigin && !sdk) return; // Firestore/Auth تمر مباشرة
  if (sdk) {
    e.respondWith(caches.match(r, { ignoreVary: true }).then((hit) => hit || fetch(r).then((res) => {
      if (res.ok) { const cp = res.clone(); caches.open(V).then((c) => c.put(r, cp)); }
      return res;
    })));
    return;
  }
  e.respondWith((r.mode === 'navigate' ? fetch(r) : fetch(r, { cache: 'no-cache' })).then((res) => {
    if (res.ok) { const cp = res.clone(); caches.open(V).then((c) => c.put(r, cp)); }
    return res;
  }).catch(() => caches.match(r).then((hit) => hit || (r.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
