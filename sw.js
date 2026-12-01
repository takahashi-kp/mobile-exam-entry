const CACHE = "mobile-exam-entry-v140";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=20261130-09",
  "./app.js?v=20261201-02",
  "./felica-payload.mjs?v=20261130-01",
  "./guidance.js?v=20260713-01",
  "./manifest.webmanifest"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  if (new URL(event.request.url).pathname === "/healthz") return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request).then((cached) => cached || caches.match("./index.html")))
  );
});
