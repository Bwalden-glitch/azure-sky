/* Bump CACHE whenever you change any file so phones pick up the update. */
const CACHE = "azure-sky-v1";
const ASSETS = ["./", "index.html", "style.css", "app.js", "config.js", "manifest.json",
  "img/cover.jpg", "img/gradient.jpg", "img/profile.jpg",
  "icons/icon-192.jpg", "icons/icon-512.jpg", "icons/icon-maskable-512.jpg", "icons/apple-touch-icon.png", "icons/icon-32.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
/* App files only: network first, cache as offline fallback. Dropbox/audio requests are never touched here
   (saved tracks live in IndexedDB). */
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || e.request.headers.has("range")) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok && res.status === 200) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("index.html"))));
});
