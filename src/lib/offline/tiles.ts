import type { LngLat } from "@/lib/routing/types";

/**
 * Which map tiles to download for a route: a corridor around the line, wider at low zoom
 * (overview) and narrow at street zoom (only what you see while riding).
 */
export type CorridorPlan = { minZoom: number; maxZoom: number; bufferM: number }[];

export const DEFAULT_CORRIDOR: CorridorPlan = [
  { minZoom: 0, maxZoom: 7, bufferM: 25_000 },
  { minZoom: 8, maxZoom: 10, bufferM: 10_000 },
  { minZoom: 11, maxZoom: 12, bufferM: 5_000 },
  { minZoom: 13, maxZoom: 14, bufferM: 2_500 },
  { minZoom: 15, maxZoom: 15, bufferM: 1_000 },
];

const RAD = Math.PI / 180;
const M_PER_DEG_LAT = 111_195;

export function tileFor(lng: number, lat: number, z: number): [number, number] {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const latR = Math.max(-85.0511, Math.min(85.0511, lat)) * RAD;
  const y = Math.floor(((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n);
  return [Math.min(n - 1, Math.max(0, x)), Math.min(n - 1, Math.max(0, y))];
}

/** Approximate tile edge length in meters at a latitude. */
export function tileSizeM(z: number, lat: number) {
  return (40_075_016 * Math.cos(lat * RAD)) / 2 ** z;
}

/** "z/x/y" keys covering every point within `bufferM` of the line, per the plan. */
export function corridorTiles(line: LngLat[], plan: CorridorPlan = DEFAULT_CORRIDOR): string[] {
  const out = new Set<string>();
  if (line.length === 0) return [];
  for (const { minZoom, maxZoom, bufferM } of plan) {
    for (let z = minZoom; z <= maxZoom; z++) {
      const step = Math.max(50, Math.min(bufferM, tileSizeM(z, line[0]![1]) / 2));
      for (const [lng, lat] of densify(line, step)) {
        const dLat = bufferM / M_PER_DEG_LAT;
        const dLng = bufferM / (M_PER_DEG_LAT * Math.cos(lat * RAD));
        const [x0, y0] = tileFor(lng - dLng, lat + dLat, z);
        const [x1, y1] = tileFor(lng + dLng, lat - dLat, z);
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.add(`${z}/${x}/${y}`);
      }
    }
  }
  return [...out];
}

/** Points along the line no further apart than `stepM`. */
function densify(line: LngLat[], stepM: number): LngLat[] {
  const pts: LngLat[] = [line[0]!];
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!, [bx, by] = line[i]!;
    const d = Math.hypot((bx - ax) * M_PER_DEG_LAT * Math.cos(ay * RAD), (by - ay) * M_PER_DEG_LAT);
    const n = Math.ceil(d / stepM);
    for (let k = 1; k <= n; k++) pts.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return pts;
}

/** Fonts/icons the map needs offline (Latin label ranges; non-Latin scripts fall back to online). */
export function mapAssetUrls(): string[] {
  const fonts = ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"];
  const ranges = ["0-255", "256-511", "512-767", "768-1023", "7680-7935", "8192-8447"];
  const sprites = ["dark", "dark@2x", "light", "light@2x"].flatMap((s) => [`/map-assets/sprites/${s}.json`, `/map-assets/sprites/${s}.png`]);
  return [...fonts.flatMap((f) => ranges.map((r) => `/map-assets/fonts/${encodeURIComponent(f)}/${r}.pbf`)), ...sprites];
}
