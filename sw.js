// Offline shell: the app opens without signal; the news itself always comes fresh.
// The app's own files are always re-checked with the server (cache: 'no-cache'), so the page and its
// script can never be from different versions; the browser's 10-minute cache is not trusted for them.
const CACHE = 'newspaper-v13';
const SHELL = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin !== location.origin && !u.host.startsWith('fonts.g')) return; // APIs: always live
  const mine = u.origin === location.origin;
  e.respondWith((mine ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request)).then(r => {
    const copy = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
