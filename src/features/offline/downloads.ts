"use client";

import { buildRouteSnapshot, type NavConfig, type RouteSnapshot } from "@/lib/nav-engine";
import { OFFLINE_MAP_CACHE } from "@/lib/offline/constants";
import { table } from "@/lib/offline/db";
import { asVoiceLanguage, type VoiceLanguage } from "@/lib/voice/languages";
import { corridorTiles, mapAssetUrls } from "@/lib/offline/tiles";
import { TILE_URL_TEMPLATE } from "@/components/map/sources";
import type { Units } from "@/lib/format";
import type { RoutingOptions } from "@/lib/routing/types";
import type { Preferences } from "@/lib/validation/profile";

/** A route saved on this device: everything needed to open and ride it with no connection. */
export type OfflineRoute = {
  routeId: string;
  name: string;
  version: number;
  distanceM: number | null;
  durationS: number | null;
  ownerDisplayName: string;
  savedAt: number;
  snapshot: RouteSnapshot;
  settings: { units: Units; voice: boolean; voiceLanguage?: VoiceLanguage; config: Partial<NavConfig>; routingOptions: RoutingOptions };
  /** Cached URLs (tiles + map assets), to clean up on removal. */
  urls: string[];
  bytes: number;
};

export const offlineRoutes = table<OfflineRoute>("offlineRoutes");

export type DownloadProgress = { done: number; total: number; bytes: number };

/**
 * Save a route for offline use. Map data goes into a cache the service worker serves first and
 * never evicts on its own; the route itself goes into IndexedDB.
 */
export async function downloadRoute(routeId: string, onProgress: (p: DownloadProgress) => void, signal?: AbortSignal): Promise<OfflineRoute> {
  const [routeRes, prefsRes] = await Promise.all([
    fetch(`/api/routes/${routeId}`, { credentials: "same-origin", signal }),
    fetch("/api/me/preferences", { credentials: "same-origin", signal }),
  ]);
  if (!routeRes.ok) throw new Error("Couldn't load the route");
  const { route } = await routeRes.json();
  const prefs: Preferences | null = prefsRes.ok ? (await prefsRes.json()).preferences : null;
  if (!route.legs?.length) throw new Error("This route has no road geometry yet");

  const snapshot = buildRouteSnapshot({ routeId: route.id, version: route.version, name: route.name, waypoints: route.waypoints, legs: route.legs });

  const tileUrls = corridorTiles(snapshot.line).map((t) => TILE_URL_TEMPLATE.replace("{z}/{x}/{y}", t));
  const urls = [...mapAssetUrls(), ...tileUrls];
  const cache = await caches.open(OFFLINE_MAP_CACHE);
  let done = 0, bytes = 0;
  onProgress({ done, total: urls.length, bytes });

  // Bounded concurrency; tiles already cached (shared with other downloads) are skipped.
  const queue = [...urls];
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      signal?.throwIfAborted();
      const hit = await cache.match(url);
      if (hit) {
        bytes += Number(hit.headers.get("content-length") ?? 0);
      } else {
        const res = await fetchWithRetry(url, signal);
        // 204/404: no data for that tile (outside the extract) — fine, nothing to store.
        if (res.ok) {
          const body = await res.arrayBuffer();
          bytes += body.byteLength;
          await cache.put(url, new Response(body, { headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/octet-stream", "Content-Length": String(body.byteLength) } }));
        }
      }
      done += 1;
      if (done % 10 === 0 || done === urls.length) onProgress({ done, total: urls.length, bytes });
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));

  const record: OfflineRoute = {
    routeId: route.id,
    name: route.name,
    version: route.version,
    distanceM: route.distanceM,
    durationS: route.durationS,
    ownerDisplayName: route.ownerDisplayName,
    savedAt: Date.now(),
    snapshot,
    settings: {
      units: prefs?.units ?? "metric",
      voice: prefs?.voiceEnabled ?? true,
      voiceLanguage: asVoiceLanguage(prefs?.voiceLanguage),
      routingOptions: { ...(prefs?.routingDefaults ?? { avoidHighways: 0.5, curvy: 0.5, avoidTolls: false, avoidFerries: false }), ...route.routingOptions },
      config: prefs
        ? {
            stopApproachNotice: prefs.stopApproachNoticeM,
            autoDepartStops: prefs.autoDepartStops,
            offRouteStrategy: prefs.offRouteStrategy,
            autoReroute: prefs.autoReroute && prefs.offRouteStrategy !== "manual",
          }
        : {},
    },
    urls,
    bytes,
  };
  await offlineRoutes.put(record);
  // Ask the browser not to evict our storage under pressure (best effort; may prompt on some browsers).
  void navigator.storage?.persist?.().catch(() => false);
  return record;
}

async function fetchWithRetry(url: string, signal?: AbortSignal, attempts = 3): Promise<Response> {
  for (let i = 0; ; i++) {
    try {
      return await fetch(url, { signal });
    } catch (err) {
      if (signal?.aborted || i >= attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
}

/** Remove a download; map data still used by other downloaded routes is kept. */
export async function removeDownload(routeId: string) {
  const all = await offlineRoutes.all();
  const target = all.find((r) => r.routeId === routeId);
  if (!target) return;
  const stillUsed = new Set(all.filter((r) => r.routeId !== routeId).flatMap((r) => r.urls));
  const cache = await caches.open(OFFLINE_MAP_CACHE);
  await Promise.all(target.urls.filter((u) => !stillUsed.has(u)).map((u) => cache.delete(u)));
  await offlineRoutes.remove(routeId);
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e?.usage != null && e.quota != null ? { usage: e.usage, quota: e.quota } : null;
  } catch {
    return null;
  }
}

export function formatBytes(n: number) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
