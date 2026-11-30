const VERSION = "snow-trip-v16-20261201";
const SHELL_CACHE = VERSION + "-shell";
const RUNTIME_CACHE = VERSION + "-runtime";
const FIREBASE_CACHE = VERSION + "-firebase-modules";
const ROUTE_PREVIEW_DOCUMENT = "./route-preview/?embedded=1&v=20261201";
const ROUTE_PREVIEW_PATH = new URL("./route-preview/", self.location.href).pathname;
const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./enhancements.css?v=20261130",
  "./app.js",
  "./app-v2.js?v=20261201-route-map",
  "./day-route.js",
  "./day-route.js?v=2",
  "./route-places.js",
  "./route-places.js?v=1",
  "./day-route.css?v=2",
  "./firebase-config.js",
  "./manifest.webmanifest",
  "./og-snow-trip.png",
  "./itinerary-2026-2027.png",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  ROUTE_PREVIEW_DOCUMENT,
  "./route-preview/daily-embed.js?v=20261201",
  "./route-preview/preview.js?v=20261201",
  "./route-preview/preview.css?v=20261201",
  "./route-preview/public-map.js?v=20261201",
  "./route-preview/read-trip.js",
  "./route-preview/walking.js",
  "./route-preview/route-model.js",
  "./route-preview/rail-match.js",
  "./route-preview/official-points.js",
  "./route-preview/rail-paths.json",
  "./route-preview/bus-paths.json",
  "./route-preview/zao-bus-paths.json",
  "./route-preview/tazawa-bus-paths.json",
  "./route-preview/other-bus-paths.json",
  "./route-preview/sendai-walk-paths.json",
  "./route-preview/city-walk-paths.json",
  "./route-preview/zao-ropeway-paths.json"
];

self.addEventListener("install",(event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL)));
});

self.addEventListener("activate",(event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith("snow-trip-") && ![SHELL_CACHE,RUNTIME_CACHE,FIREBASE_CACHE].includes(key)).map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

function isFirebaseDataRequest(url) {
  return [
    "firestore.googleapis.com",
    "identitytoolkit.googleapis.com",
    "securetoken.googleapis.com",
    "firebaseinstallations.googleapis.com"
  ].some((host) => url.hostname === host || url.hostname.endsWith("." + host));
}

async function networkFirst(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put(request,response.clone());
    return response;
  } catch {
    const path = new URL(request.url).pathname;
    const routePreview = path === ROUTE_PREVIEW_PATH || path === ROUTE_PREVIEW_PATH + "index.html";
    const fallback = routePreview ? ROUTE_PREVIEW_DOCUMENT : "./index.html";
    return (await cache.match(request)) || (await caches.match(fallback)) || Response.error();
  }
}

async function staleWhileRevalidate(request,cacheName,event) {
  const cache = await caches.open(cacheName);
  const cached = (await cache.match(request)) ||
    (cacheName === RUNTIME_CACHE ? await (await caches.open(SHELL_CACHE)).match(request) : null);
  const network = fetch(request).then(async (response) => {
    if (response && response.ok) await cache.put(request,response.clone());
    return response;
  }).catch(() => null);
  if (cached) { event.waitUntil(network); return cached; }
  return (await network) || Response.error();
}

self.addEventListener("fetch",(event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (isFirebaseDataRequest(url)) return;
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
    return;
  }
  if (url.hostname === "www.gstatic.com" && url.pathname.includes("/firebasejs/")) {
    event.respondWith(staleWhileRevalidate(request,FIREBASE_CACHE,event));
    return;
  }
  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(request,RUNTIME_CACHE,event));
  }
});

self.addEventListener("message",(event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});
