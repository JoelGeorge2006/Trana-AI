/* Trana AI companion service worker.
 * Network first for everything; the last good copy is kept so the tap-only
 * cards still open with poor signal on site. Also handles alert taps. */
const CACHE = "trana-v2";
const SHELL = ["/app", "/logo.png", "/icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  const keep = req.mode === "navigate" || url.pathname === "/api/state" || url.pathname.startsWith("/_next/static") || url.pathname.startsWith("/icons") || url.pathname === "/logo.png";
  if (!keep) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("/app") : Response.error()))),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || "/app";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) if (new URL(w.url).pathname === "/app") { w.navigate(target); return w.focus(); }
      return self.clients.openWindow(target);
    }),
  );
});
