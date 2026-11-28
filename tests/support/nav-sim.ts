/**
 * Deterministic ride simulator for engine tests: synthetic routes and GPS tracks.
 */
import { buildRouteSnapshot, reduce, type Fix, type NavEffect, type NavEvent, type NavState, type RouteSnapshot } from "@/lib/nav-engine";
import { cumulative, pointAt } from "@/lib/nav-engine/geo";
import type { LngLat, WaypointType } from "@/lib/routing/types";

const M_PER_DEG_LAT = 111_195;
export const T0 = Date.UTC(2026, 5, 1, 8, 0, 0);

/** Seeded PRNG (mulberry32) so "noisy" tests are reproducible. */
export function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r: () => number) {
  return Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
}

/** A winding road heading east from (10°E, 46.5°N): one vertex every 50 m. */
export function windingLine(lengthM: number, start: LngLat = [10, 46.5]): LngLat[] {
  const kx = M_PER_DEG_LAT * Math.cos((start[1] * Math.PI) / 180);
  const pts: LngLat[] = [];
  for (let d = 0; d <= lengthM; d += 50) {
    const y = Math.sin(d / 900) * 250; // gentle S-bends, ±250 m
    pts.push([start[0] + d / kx, start[1] + y / M_PER_DEG_LAT]);
  }
  return pts;
}

/** Out-and-back: east for half the distance, then back west on the same road. */
export function outAndBackLine(halfM: number): LngLat[] {
  const out = windingLine(halfM);
  return [...out, ...out.slice(0, -1).reverse()];
}

/**
 * Build a RouteSnapshot from a line and waypoint specs at along-route distances.
 * Legs are split at the waypoints, exactly like a router response.
 */
export function makeRoute(line: LngLat[], wps: { at: number; type: WaypointType; name: string; stopMin?: number; offRoadM?: number }[]): RouteSnapshot {
  const cum = cumulative(line);
  const idxAt = (s: number) => cum.findIndex((c) => c >= s - 1e-6);
  const legs = wps.slice(0, -1).map((w, i) => {
    const a = idxAt(w.at), b = idxAt(wps[i + 1]!.at);
    const geometry = line.slice(a, b + 1);
    const dist = cum[b]! - cum[a]!;
    return { distanceM: Math.round(dist), durationS: Math.round(dist / 15), geometry, maneuvers: [] };
  });
  return buildRouteSnapshot({
    routeId: "r1",
    version: 1,
    name: "Test route",
    waypoints: wps.map((w, i) => {
      const p = line[idxAt(w.at)]!;
      const off = (w.offRoadM ?? 0) / M_PER_DEG_LAT;
      return {
        id: `w${i}`,
        type: w.type,
        name: w.name,
        category: w.type === "STOP" ? "food" : null,
        stopDurationS: w.stopMin != null ? w.stopMin * 60 : null,
        lng: p[0],
        lat: p[1] + off,
        snapped: [p[0], p[1] + off],
      };
    }),
    legs,
  });
}

export type TrackOpts = {
  from: number;
  to: number;
  speed?: number; // m/s
  interval?: number; // s between fixes
  accuracy?: number;
  noise?: number; // σ meters
  seed?: number;
  /** Lateral offset (m, perpendicular-ish via latitude) as a function of along-route distance. */
  lateral?: (s: number) => number;
  t0?: number;
};

/** Fixes along the route line (optionally offset sideways, e.g. for detours). */
export function track(route: RouteSnapshot, o: TrackOpts): Fix[] {
  const r = rng(o.seed ?? 1);
  const speed = o.speed ?? 15, interval = o.interval ?? 1, acc = o.accuracy ?? 6, sigma = o.noise ?? 0;
  const out: Fix[] = [];
  let t = o.t0 ?? T0;
  const dir = o.to >= o.from ? 1 : -1;
  for (let s = o.from; dir > 0 ? s <= o.to : s >= o.to; s += dir * speed * interval) {
    const [lng, lat] = pointAt(route.line, route.cum, s);
    const lat2 = lat + ((o.lateral?.(s) ?? 0) + gauss(r) * sigma) / M_PER_DEG_LAT;
    const lng2 = lng + (gauss(r) * sigma) / (M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180));
    out.push({ lng: lng2, lat: lat2, accuracy: acc, speed, heading: null, timestamp: t });
    t += interval * 1000;
  }
  return out;
}

export function stay(point: LngLat, seconds: number, t0: number, accuracy = 6): Fix[] {
  return Array.from({ length: seconds }, (_, i) => ({ lng: point[0], lat: point[1], accuracy, speed: 0, heading: null, timestamp: t0 + i * 1000 }));
}

/** Runs events through the reducer, recording every state and effect. */
export class Ride {
  state: NavState;
  effects: NavEffect[] = [];
  history: NavState[] = [];

  constructor(route: RouteSnapshot, config = {}) {
    const r = reduce(null, { type: "START", route, config, now: T0 - 1000 });
    this.state = r.state;
    this.effects.push(...r.effects);
    this.history.push(r.state);
  }

  send(e: NavEvent) {
    const r = reduce(this.state, e);
    this.state = r.state;
    this.effects.push(...r.effects);
    this.history.push(r.state);
    return r;
  }

  feed(fixes: Fix[]) {
    for (const fix of fixes) this.send({ type: "GPS_FIX", fix });
    return this;
  }

  get lastT() {
    return this.state.position?.fix.timestamp ?? T0;
  }

  status(i: number) {
    return this.state.wp[i]!.status;
  }

  reroutes() {
    return this.effects.filter((e): e is Extract<NavEffect, { type: "reroute" }> => e.type === "reroute");
  }
}
