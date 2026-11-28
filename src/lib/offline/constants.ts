/** Cache names shared by the app and the service worker. */
export const OFFLINE_MAP_CACHE = "mr-offline-map-v1"; // tiles/fonts/icons for downloaded routes (never auto-evicted)
export const MAP_CACHE = "mr-map-v1"; // tiles seen while browsing (LRU, evictable)
export const OUTBOX_SYNC_TAG = "motoride-outbox";
