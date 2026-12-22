// ============================================================================
// NutriTrack Pro — Service Worker Offline-First (01. Aplicativo/sw.js)
// v6-8: Network-First para HTML/CSS/JS (evita HTML novo com CSS velho em cache!)
// ============================================================================

const CACHE_NAME = "nutritrack-v6-8";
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

async function networkFirstWithCacheFallback(req, cacheKey, timeoutMs = 3000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const netRes = await fetch(cacheKey || req, {
      cache: "no-store",
      signal: controller.signal
    });
    clearTimeout(timer);
    if (netRes && netRes.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(cacheKey || req, netRes.clone());
      return netRes;
    }
  } catch (e) {
    clearTimeout(timer);
  }
  const cached = await caches.match(cacheKey || req, { ignoreSearch: true });
  return cached || new Response("Offline", { status: 503, statusText: "Offline" });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // 1. Ignora cross-origin (ex.: Open Food Facts)
  if (url.origin !== self.location.origin) return;

  // 2. Rotas /api/* locais: sempre Network-Only (nunca cachear)
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(req, { cache: "no-store" }));
    return;
  }

  // 3. Navegação / HTML: Network-First com timeout 3s
  if (req.mode === "navigate") {
    event.respondWith(networkFirstWithCacheFallback(req, "./index.html", 3000));
    return;
  }

  // 4. CSS e JS locais (exceto vendor): Network-First para nunca misturar HTML novo com CSS/JS antigo
  const isCodeAsset = (url.pathname.endsWith(".css") || url.pathname.endsWith(".js"))
    && !url.pathname.includes("/vendor/")
    && !url.pathname.endsWith("/sw.js");
  if (isCodeAsset) {
    event.respondWith(networkFirstWithCacheFallback(req, req, 3000));
    return;
  }

  // 5. Imagens, ícones, manifest e vendor: Cache-First com fallback de rede
  event.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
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
});
