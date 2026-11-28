/// <reference lib="webworker" />
/**
 * MotoRide service worker (bundled by @serwist/turbopack, served at /serwist/sw.js).
 *
 *  - App shell precached (incl. /offline, /saved and /ride, which work with no network).
 *  - Map tiles/fonts/icons: the offline-download cache first (never auto-evicted), then a
 *    browsing cache (LRU), then the network.
 *  - Pages: network first (6 s), last good copy when offline, /offline fallback otherwise.
 *  - /api/*: never cached (per-user data); offline writes go through the IndexedDB outbox,
 *    replayed here by Background Sync where the browser supports it.
 *
 * NOTE: a service worker cannot access geolocation. Navigation keeps running in the page;
 * see docs/01-architecture.md §8 for platform limits.
 */
import { defaultCache } from "@serwist/turbopack/worker";
import {
  CacheFirst,
  CacheableResponsePlugin,
  ExpirationPlugin,
  NetworkFirst,
  NetworkOnly,
  Serwist,
  type PrecacheEntry,
  type RouteHandlerCallbackOptions,
  type SerwistGlobalConfig,
} from "serwist";
import { MAP_CACHE, OFFLINE_MAP_CACHE, OUTBOX_SYNC_TAG } from "../lib/offline/constants";
import { flushOutbox } from "../lib/offline/outbox";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}
declare const self: ServiceWorkerGlobalScope;

const browsingMap = new CacheFirst({
  cacheName: MAP_CACHE,
  plugins: [new CacheableResponsePlugin({ statuses: [200] }), new ExpirationPlugin({ maxEntries: 4000, maxAgeSeconds: 30 * 86400 })],
});

/** Downloaded-for-offline map data wins; otherwise the normal (evictable) cache-first path. */
async function mapHandler(opts: RouteHandlerCallbackOptions): Promise<Response> {
  const cache = await caches.open(OFFLINE_MAP_CACHE);
  const hit = await cache.match(opts.request, { ignoreSearch: true });
  return hit ?? browsingMap.handle(opts);
}

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // /ride?route=<id>&… must match the precached /ride page (static assets are content-hashed,
  // so ignoring query strings for precache lookups is safe).
  precacheOptions: { ignoreURLParametersMatching: [/.*/] },
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    { matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/api/"), handler: new NetworkOnly() },
    { matcher: ({ url, sameOrigin }) => sameOrigin && (url.pathname.startsWith("/tiles/") || url.pathname.startsWith("/map-assets/")), handler: mapHandler },
    {
      matcher: ({ request, url, sameOrigin }) => request.mode === "navigate" && sameOrigin && !url.pathname.startsWith("/api/"),
      handler: new NetworkFirst({
        cacheName: "pages-html",
        networkTimeoutSeconds: 6,
        plugins: [new CacheableResponsePlugin({ statuses: [200] }), new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 7 * 86400 })],
      }),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [{ url: "/offline", matcher: ({ request }) => request.destination === "document" }],
  },
});

// Background Sync (Chromium): replay queued writes even if no MotoRide tab is open.
self.addEventListener("sync", (event) => {
  const e = event as ExtendableEvent & { tag: string };
  if (e.tag === OUTBOX_SYNC_TAG) e.waitUntil(flushOutbox().then((r) => (r.offline ? Promise.reject(new Error("still offline")) : undefined)));
});

serwist.addEventListeners();
