/* Plain map constants, free of MapLibre imports so offline code can use them without the map bundle. */

/**
 * Map source. "self" (default): our own Protomaps extract served through /tiles, with fonts and
 * icons from /map-assets, so everything is same-origin and can be downloaded for offline rides.
 * "openfreemap": the public OpenFreeMap styles (fine online, not allowed for offline bulk download).
 */
export const MAP_SOURCE = (process.env.NEXT_PUBLIC_MAP_SOURCE ?? "self") as "self" | "openfreemap";
export const TILESET = process.env.NEXT_PUBLIC_MAP_TILESET ?? "iberia";

/** Tiles exist up to this zoom; MapLibre over-zooms beyond it. */
export const TILE_MAX_ZOOM = 15;
export const TILE_URL_TEMPLATE = `/tiles/${TILESET}/{z}/{x}/{y}.mvt`;

/**
 * Area the self-hosted data covers (map tiles and the routing engine are built from the same
 * region): one or more boxes "west,south,east,north" separated by ";". Set it with the region.
 */
export type Box = { west: number; south: number; east: number; north: number };

export function parseCoverage(spec: string): Box[] {
  return spec
    .split(";")
    .map((b) => b.split(",").map(Number))
    .filter((n) => n.length === 4 && n.every(Number.isFinite))
    .map(([west, south, east, north]) => ({ west: west!, south: south!, east: east!, north: north! }));
}

export const COVERAGE: Box[] = parseCoverage(process.env.NEXT_PUBLIC_MAP_COVERAGE ?? "-9.8,35.1,4.6,44.0;-18.4,27.5,-13.2,29.6");
export const COVERAGE_NAME = process.env.NEXT_PUBLIC_MAP_COVERAGE_NAME ?? "Spain and Portugal";

export function inCoverage(lng: number, lat: number, boxes: Box[] = COVERAGE) {
  return boxes.some((b) => lng >= b.west && lng <= b.east && lat >= b.south && lat <= b.north);
}
