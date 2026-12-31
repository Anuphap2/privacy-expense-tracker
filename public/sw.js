const SHELL_CACHE = "dogsearch-shell-v25";
const OCR_CACHE = "dogsearch-ocr-v1";
const SHARE_CACHE = "slip-share-target-v1";
const SHARE_INDEX_URL = "/__shared_slips_index__.json";

const OCR_CACHEABLE_HOSTS = new Set([
  "tessdata.projectnaptha.com",
  "cdn.jsdelivr.net",
]);

const FONT_CACHE = "dogsearch-fonts-v1";
const FONT_HOSTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);

const APP_SHELL_URLS = [
  "/",
  "/manifest.json",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL_URLS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== SHARE_CACHE && key !== OCR_CACHE && key !== FONT_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function handleShareTarget(request) {
  try {
    const formData = await request.formData();
    const files = [];

    const slipEntries = formData.getAll("slip");
    for (const entry of slipEntries) {
      if (entry && typeof entry === "object" && "arrayBuffer" in entry) {
        files.push(entry);
      }
    }

    if (files.length === 0) {
      for (const [, value] of formData.entries()) {
        if (value && typeof value === "object" && "arrayBuffer" in value) {
          files.push(value);
        }
      }
    }

    if (files.length > 0) {
      const cache = await caches.open(SHARE_CACHE);
      const manifest = [];

      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        const key = `/__shared_slip__/${Date.now()}-${i}`;
        const contentType = file.type || "image/png";
        const fileName = file.name || `shared-slip-${i + 1}.png`;
        await cache.put(
          key,
          new Response(file, {
            headers: {
              "Content-Type": contentType,
              "X-Slip-Name": encodeURIComponent(fileName),
            },
          })
        );
        manifest.push({ key, name: fileName, type: contentType });
      }

      await cache.put(
        SHARE_INDEX_URL,
        new Response(JSON.stringify(manifest), {
          headers: { "Content-Type": "application/json" },
        })
      );
    }
  } catch {
    // Redirect safely without leaking image data to the server
  }

  return Response.redirect("/?shared=true", 303);
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  if (url.pathname === "/share-target" && event.request.method === "POST") {
    event.respondWith(handleShareTarget(event.request));
    return;
  }

  if (event.request.method !== "GET") {
    return;
  }

  // Cache-First for Tesseract WASM & fast Thai/Eng traineddata so mobile PWA never re-downloads OCR models
  if (
    OCR_CACHEABLE_HOSTS.has(url.hostname) &&
    (url.pathname.includes("tesseract") || url.pathname.endsWith(".traineddata.gz"))
  ) {
    event.respondWith(
      caches.open(OCR_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((response) => {
            if (response.ok) {
              cache.put(event.request, response.clone());
            }
            return response;
          });
        })
      )
    );
    return;
  }

  // Cache-first fonts, so the app opens in its own typeface right away and offline
  if (FONT_HOSTS.has(url.hostname)) {
    event.respondWith(
      caches.open(FONT_CACHE).then((cache) =>
        cache.match(event.request).then(
          (cached) =>
            cached ||
            fetch(event.request).then((response) => {
              if (response.ok || response.type === "opaque") {
                cache.put(event.request, response.clone());
              }
              return response;
            })
        )
      )
    );
    return;
  }

  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/downloads/")
  ) {
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(() => caches.match("/").then((cached) => cached || Response.error()))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(event.request).then((response) => {
        if (response.ok && (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/"))) {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      });
    })
  );
});
