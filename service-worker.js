"use strict";

const CACHE_PREFIX = "cap-savoir-manager-";
const CACHE_NAME = `${CACHE_PREFIX}v19`;

const FILES_TO_CACHE = [
  "./",
  "./index.html",
  "./favicon.ico",
  "./favicon.svg",
  "./manifest.json",
  "./assets/brand/cap-savoir-mark.png",
  "./assets/brand/source/cap-savoir-horizontal.png.png",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/pwa-192x192.png",
  "./assets/icons/pwa-512x512.png",
  "./assets/icons/pwa-maskable-512x512.png",
  "./assets/fonts/plus-jakarta-sans-latin.woff2",
  "./assets/fonts/plus-jakarta-sans-latin-ext.woff2",
  "./assets/fonts/jetbrains-mono-latin.woff2",
  "./assets/fonts/jetbrains-mono-latin-ext.woff2"
];

// Installation : mise en cache des ressources essentielles du shell Vite/PWA
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(FILES_TO_CACHE);
    }).catch((error) => {
      console.error("Échec de mise en cache des ressources essentielles :", error);
      throw error;
    })
  );

  self.skipWaiting();
});

// Activation : ne supprimer que les anciennes versions du cache de cette application.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
    })
  );

  self.clients.claim();
});

// Réseau d'abord avec mise en cache opportuniste des bundles Vite et repli hors ligne.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);

  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  const isNavigation = event.request.mode === "navigate";
  const isStaticAsset = /\.(?:html|css|js|json|svg|ico|png|jpg|webp|woff2|webmanifest)$/i.test(url.pathname);
  if (!isNavigation && !isStaticAsset) return;

  event.respondWith(
    (async () => {
      if (/\/favicon\.(?:ico|svg)$/i.test(url.pathname)) {
        const cachedIcon = await caches.match(event.request).catch(() => null);
        if (cachedIcon) return cachedIcon;
      }

      let response;
      try {
        response = await fetch(event.request);
      } catch {
        const cached = await caches.match(event.request).catch(() => null);
        if (cached) return cached;

        if (isNavigation) {
          const appShell = await caches.match("./index.html").catch(() => null);
          if (appShell) return appShell;
        }

        return new Response("Ressource statique indisponible hors connexion.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      }

      if (!response || !response.ok) return response;
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(event.request, response.clone());
      } catch (cacheError) {
        console.warn("La ressource a été chargée, mais pas ajoutée au cache hors ligne :", cacheError);
      }
      return response;
    })().catch((error) => {
      console.error("Échec du traitement d'une ressource statique :", error);
      return new Response("La ressource n'a pas pu être traitée par le cache local.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    })
  );
});
