// ============================================================================
// NutriTrack Pro — Service Worker Offline-First (app/sw.js)
// ============================================================================

const CACHE_NAME = "nutritrack-v6-7";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./css/styles.css",
  "./vendor/chart.umd.min.js",
  "./js/data.js",
  "./js/state.js",
  "./js/charts.js",
  "./js/bridge.js",
  "./js/sync.js",
  "./js/app.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // 1. Rotas /api/* locais: sempre Network-Only (nunca cachear); ignora cross-origin
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(req, { cache: "no-store" }));
    return;
  }

  // 2. Navegação / HTML: Network-First com timeout 4s (usando URL string, nunca fetch(req, {signal}))
  if (req.mode === "navigate") {
    event.respondWith((async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const netRes = await fetch("./index.html", {
          cache: "no-store",
          signal: controller.signal
        });
        clearTimeout(timer);
        if (netRes && netRes.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put("./index.html", netRes.clone());
          return netRes;
        }
      } catch (e) {
        clearTimeout(timer);
      }
      const cached = await caches.match("./index.html");
      return cached || new Response("Offline", { status: 503, statusText: "Offline" });
    })());
    return;
  }

  // 3. Assets estáticos locais: Cache-First com fallback de rede
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cached = await caches.match(req);
      if (cached) return cached;
      try {
        const netRes = await fetch(req);
        if (netRes && netRes.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(req, netRes.clone());
        }
        return netRes;
      } catch (e) {
        return new Response("", { status: 503 });
      }
    })());
  }
});
