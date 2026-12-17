/* Runehall static app-shell cache. API, auth, uploads, sockets, and audio are
 * never cached; only same-origin shell documents and hashed static assets are. */
const CACHE_NAME = "runehall-shell-v1";
const SHELL_URLS = [
  "/",
  "/offline.html",
  "/manifest.webmanifest",
  "/rune.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
];

function isPrivatePath(pathname) {
  return (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/uploads/") ||
    pathname.startsWith("/socket.io") ||
    pathname.startsWith("/audio-library/")
  );
}

function isHashedAsset(pathname) {
  return pathname.startsWith("/assets/");
}

function isCacheableAsset(pathname) {
  return (
    isHashedAsset(pathname) ||
    pathname === "/rune.svg" ||
    pathname === "/manifest.webmanifest" ||
    pathname.startsWith("/icons/")
  );
}

function isShellNavigation(pathname) {
  if (isPrivatePath(pathname)) return false;
  if (pathname === "/") return true;
  if (SHELL_URLS.includes(pathname) || isCacheableAsset(pathname)) return false;
  return !/\.[a-z0-9]+$/i.test(pathname);
}

async function precacheShell() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.allSettled(
    SHELL_URLS.filter((url) => url !== "/").map((url) =>
      cache.add(new Request(url, { cache: "reload" }))
    )
  );
  try {
    const rootResponse = await fetch("/", { cache: "reload" });
    if (!rootResponse.ok) return;
    const html = await rootResponse.clone().text();
    await cache.put("/", rootResponse);
    const assetUrls = Array.from(
      new Set(
        Array.from(html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g), (match) => match[1])
      )
    );
    await Promise.allSettled(
      assetUrls.map((url) => cache.add(new Request(url, { cache: "reload" })))
    );
  } catch {
    // The shell can still be cached on the next online visit.
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("runehall-shell-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin || isPrivatePath(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && isShellNavigation(url.pathname)) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          if (url.pathname === "/offline.html") {
            const offline = await cache.match("/offline.html");
            if (offline) return offline;
          }
          return (
            (await cache.match("/")) ||
            (await cache.match("/offline.html")) ||
            new Response("Runehall is offline.", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            })
          );
        })
    );
    return;
  }

  if (!isCacheableAsset(url.pathname)) return;
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      if (isHashedAsset(url.pathname)) {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response.ok) void cache.put(request, response.clone());
          return response;
        } catch {
          return new Response("", { status: 504, statusText: "Offline" });
        }
      }
      // No-cache shell assets (manifest, icons, rune) prefer the network so
      // deploy updates land, falling back to the precached copy offline.
      try {
        const response = await fetch(request);
        if (response.ok) void cache.put(request, response.clone());
        return response;
      } catch {
        const cached = await cache.match(request);
        return cached ?? new Response("", { status: 504, statusText: "Offline" });
      }
    })
  );
});
