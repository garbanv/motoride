"use client";

import { pointAt } from "@/lib/nav-engine/geo";
import type { Fix, NavState, RouteSnapshot } from "@/lib/nav-engine";

/**
 * Where fixes come from. The engine doesn't care: real GPS, a simulator, or (later) a native
 * background-location plugin behind the same interface.
 */
export interface GeoSource {
  readonly kind: "device" | "simulated";
  start(onFix: (fix: Fix) => void, onError: (message: string) => void): void;
  stop(): void;
  /** Clock consistent with fix timestamps (simulated time runs faster). */
  now(): number;
}

export function deviceGeoSource(): GeoSource {
  let watchId: number | null = null;
  return {
    kind: "device",
    now: () => Date.now(),
    start(onFix, onError) {
      if (!("geolocation" in navigator)) {
        onError("This device has no GPS / location support.");
        return;
      }
      watchId = navigator.geolocation.watchPosition(
        (p) =>
          onFix({
            lng: p.coords.longitude,
            lat: p.coords.latitude,
            accuracy: p.coords.accuracy,
            heading: p.coords.heading != null && !Number.isNaN(p.coords.heading) ? p.coords.heading : null,
            speed: p.coords.speed != null && !Number.isNaN(p.coords.speed) ? p.coords.speed : null,
            altitude: p.coords.altitude,
            timestamp: p.timestamp,
          }),
        (e) =>
          onError(
            e.code === e.PERMISSION_DENIED
              ? "Location permission is off. Allow location for MotoRide in your browser settings."
              : e.code === e.TIMEOUT
                ? "Waiting for GPS…"
                : "GPS unavailable right now.",
          ),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
      );
    },
    stop() {
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
      watchId = null;
    },
  };
}

export type SimScenario = "route" | "detour";

/**
 * Desk-testing simulator (`?sim=route|detour&speed=8`): rides the planned line at a steady
 * speed, holds still while the engine is at a stop, and for "detour" leaves the road for a
 * while after the second via point. Time is simulated (1 fix per simulated second).
 */
export function simulatedGeoSource(
  route: RouteSnapshot,
  opts: { scenario: SimScenario; multiplier: number; getState: () => NavState | null; startS?: number },
): GeoSource {
  const SPEED = 16; // m/s ≈ 58 km/h
  let s = opts.startS ?? 0;
  let simNow = Date.now();
  let timer: ReturnType<typeof setInterval> | null = null;
  const vias = route.waypoints.filter((w) => w.type === "VIA");
  const detourFrom = (vias[1]?.offsetM ?? route.totalM * 0.4) + 300;
  const detourTo = Math.min(route.totalM - 100, detourFrom + 2500);
  const lateral = (x: number) => (opts.scenario === "detour" && x > detourFrom && x < detourTo ? 350 : 0);

  return {
    kind: "simulated",
    now: () => simNow,
    start(onFix) {
      // Keep ~20 UI updates/s at most: at high multipliers each tick covers several simulated
      // seconds (fixes arrive a few seconds apart, like sparse real GPS).
      const simSecondsPerTick = Math.max(1, Math.round(opts.multiplier / 20));
      const intervalMs = Math.max(50, (1000 * simSecondsPerTick) / opts.multiplier);
      const tick = () => {
        simNow += 1000 * simSecondsPerTick;
        const st = opts.getState();
        const holding = st && (st.status === "STOP_REACHED" || st.status === "STOPPED" || st.status === "PAUSED");
        if (!holding && s < route.totalM) s = Math.min(route.totalM, s + SPEED * simSecondsPerTick);
        const [lng, lat] = pointAt(route.line, route.cum, s);
        onFix({
          lng,
          lat: lat + lateral(s) / 111_195,
          accuracy: 6,
          speed: holding ? 0 : SPEED,
          heading: null,
          timestamp: simNow,
        });
      };
      tick();
      timer = setInterval(tick, intervalMs);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
