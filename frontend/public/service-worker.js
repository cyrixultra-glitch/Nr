/* F150//TUNE service worker.
   Strategy:
   - App shell (HTML/JS/CSS/fonts): cache-first w/ stale-while-revalidate
   - API calls: network-first w/ offline JSON fallback for /api/engines + /api/vehicles
   - Icons / manifest: cache-first
*/
const SHELL_CACHE = "f150-tune-shell-v4";
const RUNTIME_CACHE = "f150-tune-runtime-v4";

const SHELL_ASSETS = [
  "/",
  "/manifest.json",
  "/icons/icon-192.svg",
  "/icons/icon-512.svg",
  "/icons/icon-maskable.svg",
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== SHELL_CACHE && k !== RUNTIME_CACHE).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

function isApiRequest(url) {
  return url.pathname.startsWith("/api/");
}

function isNavigation(req) {
  return req.mode === "navigate" || (req.method === "GET" && req.headers.get("accept")?.includes("text/html"));
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Same-origin only — never intercept cross-origin (fonts, analytics, etc.)
  if (url.origin !== self.location.origin) return;

  // Navigation requests → network-first w/ shell fallback (so PWA opens offline)
  if (isNavigation(req)) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          const copy = resp.clone();
          caches.open(SHELL_CACHE).then((c) => c.put("/", copy)).catch(() => {});
          return resp;
        })
        .catch(() => caches.match("/").then((c) => c || new Response("OFFLINE", { status: 503 })))
    );
    return;
  }

  // API → network-first, cache success for offline replay
  if (isApiRequest(url)) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp.ok) {
            const copy = resp.clone();
            caches.open(RUNTIME_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.match(req).then((c) => c || new Response(JSON.stringify({ offline: true }), {
          status: 503, headers: { "Content-Type": "application/json" }
        })))
    );
    return;
  }

  // Static assets → cache-first
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((resp) => {
        if (resp.ok) {
          const copy = resp.clone();
          caches.open(SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return resp;
      }).catch(() => cached);
    })
  );
});
