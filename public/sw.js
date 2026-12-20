// Minimal service worker for homescreen installability (D-40).
// No offline caching in MVP: network requests pass straight through.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  // Let the browser handle the request normally (no cache interception).
});
