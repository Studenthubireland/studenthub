
const CACHE_NAME = "studenthub-app-v1";

const APP_FILES = [
    "./",
    "./index.html",
    "./manifest.json",
    "./studenthub-icon.svg"
];

self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(APP_FILES))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys().then(keys =>
            Promise.all(
                keys
                    .filter(key => key.startsWith("studenthub-app-") && key !== CACHE_NAME)
                    .map(key => caches.delete(key))
            )
        ).then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", event => {
    const request = event.request;
    const url = new URL(request.url);

    // Never cache Supabase, API requests or external services.
    if (
        request.method !== "GET" ||
        url.origin !== self.location.origin ||
        url.pathname.includes("/rest/") ||
        url.pathname.includes("/auth/") ||
        url.pathname.includes("/storage/") ||
        url.pathname.includes("/functions/")
    ) {
        return;
    }

    // For page navigation, try the network first.
    if (request.mode === "navigate") {
        event.respondWith(
            fetch(request).then(response => {
                if (response.ok) {
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then(cache =>
                        cache.put(request, copy)
                    );
                }
                return response;
            }).catch(async () => {
                return await caches.match(request) ||
                    await caches.match("./index.html") ||
                    Response.error();
            })
        );
        return;
    }

    // For local static files, use the cache when available.
    event.respondWith(
        caches.match(request).then(cached => {
            if (cached) return cached;

            return fetch(request).then(response => {
                if (response.ok) {
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then(cache =>
                        cache.put(request, copy)
                    );
                }
                return response;
            });
        })
    );
});
