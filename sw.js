// Garde l'appli disponible hors connexion et affiche les notifications envoyées par GitHub.
const CACHE = "glucides-v39";
const FILES = ["./", "index.html", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (/googleapis\.com|firebaseio\.com|fcmregistrations|openfoodfacts\.org/.test(u.hostname)) return; // trafic Firebase : jamais en cache
  // Fichiers de l'appli : toujours redemandés au serveur (sinon le téléphone peut garder l'ancienne version jusqu'à 10 minutes)
  const app = u.origin === location.origin && (e.request.mode === "navigate" || /\.(html|js|json|webmanifest|svg)$|\/$/.test(u.pathname));
  e.respondWith((app ? fetch(u.href, { cache: "no-cache", credentials: "same-origin" }) : fetch(e.request)).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {}); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match("index.html"))));
});
self.addEventListener("push", e => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (x) { p = { data: { body: e.data ? e.data.text() : "" } }; }
  const d = p.data || {}, n = p.notification || {};
  const title = d.title || n.title || "Gluci'Louise";
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || n.body || "", icon: "icon-192.png", badge: "icon-192.png",
    tag: d.tag || n.tag || undefined, renotify: true, data: { link: d.link || "./" }
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const link = (e.notification.data && e.notification.data.link) || "./";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(l => l.length ? l[0].focus() : self.clients.openWindow(link)));
});
