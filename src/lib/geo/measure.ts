import type { LngLat } from "@/lib/routing/types";

const R = 6_371_008.8;
const toRad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in meters. */
export function haversine(a: LngLat, b: LngLat): number {
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function lineLength(coords: LngLat[]): number {
  let d = 0;
  for (let i = 1; i < coords.length; i++) d += haversine(coords[i - 1]!, coords[i]!);
  return d;
}

/** Evenly resample a line to at most `n` points (keeps first and last). */
export function resample(coords: LngLat[], n: number): LngLat[] {
  if (coords.length <= n) return coords;
  const step = (coords.length - 1) / (n - 1);
  const out: LngLat[] = [];
  for (let i = 0; i < n; i++) out.push(coords[Math.round(i * step)]!);
  return out;
}

export function bbox(coords: LngLat[]): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of coords) {
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  }
  return [w, s, e, n];
}

/** Douglas–Peucker simplification on an equirectangular projection (good enough for display/GPX import). */
export function simplify(coords: LngLat[], toleranceM: number): LngLat[] {
  if (coords.length < 3) return coords;
  const k = Math.cos(toRad(coords[0]![1]));
  const xy = coords.map(([lng, lat]) => [toRad(lng) * R * k, toRad(lat) * R] as const);
  const keep = new Uint8Array(coords.length);
  keep[0] = keep[coords.length - 1] = 1;
  const stack: [number, number][] = [[0, coords.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let maxD = 0, idx = -1;
    const [ax, ay] = xy[a]!, [bx, by] = xy[b]!;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i]!;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > toleranceM && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return coords.filter((_, i) => keep[i]);
}

/** The coordinate `distanceM` along a line (clamped to its ends). */
export function pointAtDistance(coords: LngLat[], distanceM: number): LngLat | null {
  if (coords.length === 0) return null;
  let acc = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1]!, b = coords[i]!;
    const d = haversine(a, b);
    if (acc + d >= distanceM) {
      const t = d === 0 ? 0 : (distanceM - acc) / d;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    acc += d;
  }
  return coords[coords.length - 1]!;
}
