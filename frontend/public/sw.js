/* FitHub PWA - Service Worker: caché del shell + respaldo offline de respuestas API. */
const VERSION = "fithub-v1";
const SHELL_CACHE = VERSION + "-shell";
const API_CACHE = VERSION + "-api";
const SHELL = [
  "/",
  "/index.html",
  "/manifest.json",
  "/offline.html",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png"
];

const API_PREFIXES = [
  "/health",
  "/admin",
  "/socios",
  "/riesgo",
  "/vistas",
  "/kpis",
  "/ml",
  "/pagos",
  "/fitchain"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== API_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function esApi(url) {
  return API_PREFIXES.some((p) => url.pathname === p || url.pathname.startsWith(p + "/"));
}

async function redDeOCache(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const guardada = await cache.match(request);
    if (guardada) {
      const copia = new Response(guardada.body, { status: 200, headers: guardada.headers });
      copia.headers.set("X-FitHub-Cache", "offline");
      return copia;
    }
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin && !esApi(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(SHELL_CACHE);
        return (await cache.match("/index.html")) || (await cache.match("/offline.html")) || Response.error();
      })
    );
    return;
  }

  if (esApi(url)) {
    event.respondWith(redDeOCache(request, API_CACHE));
    return;
  }

  event.respondWith(
    caches.match(request).then((guardada) => {
      const actualizada = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, response.clone()));
          }
          return response;
        })
        .catch(() => guardada || Response.error());
      return guardada || actualizada;
    })
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});
