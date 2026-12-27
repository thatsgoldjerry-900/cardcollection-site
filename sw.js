/* IanBadeer.com service worker: makes repeat visits fast.
   - Code, fonts and images (their addresses carry a ?v= or a fixed file name): kept on the phone, so they download once.
   - Data files (data/*.json): shown from the phone at once, then refreshed in the background. A visitor sees an update on their next visit.
   - Pages (HTML) and the Google-hosted card images always come from the network / the browser's own cache.
   Bump CACHE when this file's rules change; old caches are deleted on activation. */
const CACHE = "ib-static-v1";
const STATIC_EXT = /\.(?:js|css|woff2|webp|jpe?g|png|svg)$/i;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("ib-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;   // Google images and other hosts: browser cache only
  const path = url.pathname;
  if (req.cache === "no-cache") return;   // files the page wants current: the network (revalidated), never the saved copy

  // Data files: show the saved copy at once, refresh it behind the scenes.
  if (/\/data\/[^/]+\.json$/.test(path)) {
    e.respondWith(caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      const fresh = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
      if (cached) { e.waitUntil(fresh); return cached; }
      return (await fresh) || new Response("{}", { status: 503, headers: { "Content-Type": "application/json" } });
    }));
    return;
  }

  // Code, fonts and images: cache first, so a return visit downloads nothing new.
  if (STATIC_EXT.test(path) || /\/assets\/fonts\//.test(path)) {
    e.respondWith(caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    }));
  }
  // Everything else (pages) goes to the network as normal.
});
