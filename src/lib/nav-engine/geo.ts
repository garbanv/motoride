import type { LngLat } from "@/lib/routing/types";

const R = 6_371_008.8;
const RAD = Math.PI / 180;

export function distance(a: LngLat, b: LngLat): number {
  const dLat = (b[1] - a[1]) * RAD;
  const dLng = (b[0] - a[0]) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Initial bearing a → b, degrees [0, 360). */
export function bearing(a: LngLat, b: LngLat): number {
  const φ1 = a[1] * RAD, φ2 = b[1] * RAD, Δλ = (b[0] - a[0]) * RAD;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

/** Smallest absolute difference between two bearings, [0, 180]. */
export function angleDiff(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

export function cumulative(line: LngLat[]): number[] {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1]! + distance(line[i - 1]!, line[i]!));
  return cum;
}

/**
 * Project p onto segment a→b using a local equirectangular frame centred on p
 * (accurate to well under a meter at the scales that matter: tens to hundreds of meters).
 */
export function projectOnSegment(p: LngLat, a: LngLat, b: LngLat): { t: number; dist: number; point: LngLat } {
  const k = Math.cos(p[1] * RAD) * R * RAD;
  const m = R * RAD;
  const ax = (a[0] - p[0]) * k, ay = (a[1] - p[1]) * m;
  const bx = (b[0] - p[0]) * k, by = (b[1] - p[1]) * m;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  const px = ax + t * dx, py = ay + t * dy;
  return { t, dist: Math.hypot(px, py), point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] };
}

/** First vertex index i with cum[i] >= s (binary search). */
export function indexAt(cum: number[], s: number): number {
  let lo = 0, hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! < s) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function pointAt(line: LngLat[], cum: number[], s: number): LngLat {
  if (s <= 0) return line[0]!;
  const total = cum[cum.length - 1]!;
  if (s >= total) return line[line.length - 1]!;
  const i = Math.max(1, indexAt(cum, s));
  const a = line[i - 1]!, b = line[i]!;
  const seg = cum[i]! - cum[i - 1]!;
  const t = seg === 0 ? 0 : (s - cum[i - 1]!) / seg;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Bearing of the route at along-route distance s. */
export function bearingAt(line: LngLat[], cum: number[], s: number): number {
  const i = Math.min(line.length - 1, Math.max(1, indexAt(cum, s)));
  return bearing(line[i - 1]!, line[i]!);
}

/**
 * Best projection of p onto the line, searching only segments whose span overlaps [sFrom, sTo].
 * Optional preferred heading penalises segments pointing the other way (stacked hairpins,
 * out-and-back roads).
 */
export function matchOnLine(
  line: LngLat[],
  cum: number[],
  p: LngLat,
  sFrom: number,
  sTo: number,
  heading: number | null,
): { s: number; dist: number; segIndex: number } | null {
  if (line.length < 2) return null;
  const i0 = Math.max(1, indexAt(cum, Math.max(0, sFrom)));
  const i1 = Math.min(line.length - 1, indexAt(cum, sTo) + 1);
  let best: { s: number; dist: number; segIndex: number; cost: number } | null = null;
  for (let i = i0; i <= i1; i++) {
    const a = line[i - 1]!, b = line[i]!;
    const { t, dist } = projectOnSegment(p, a, b);
    let cost = dist;
    if (heading != null) {
      const d = angleDiff(heading, bearing(a, b));
      if (d > 100) cost += 60; // riding against this segment's direction
    }
    if (!best || cost < best.cost) best = { s: cum[i - 1]! + t * (cum[i]! - cum[i - 1]!), dist, segIndex: i - 1, cost };
  }
  return best ? { s: best.s, dist: best.dist, segIndex: best.segIndex } : null;
}
