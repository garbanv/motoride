import { describe, expect, it } from "vitest";
import { corridorTiles, tileFor, tileSizeM } from "@/lib/offline/tiles";
import type { LngLat } from "@/lib/routing/types";

describe("tile math", () => {
  it("matches known slippy-map coordinates", () => {
    expect(tileFor(0, 0, 1)).toEqual([1, 1]);
    expect(tileFor(10.4532, 46.5287, 12)).toEqual([2166, 1448]); // Passo dello Stelvio
    expect(tileSizeM(15, 46.5)).toBeGreaterThan(800);
    expect(tileSizeM(15, 46.5)).toBeLessThan(900);
  });
});

describe("corridorTiles", () => {
  const line: LngLat[] = [
    [10.37, 46.47],
    [10.45, 46.53],
    [10.56, 46.67],
  ];
  it("covers the route at every zoom without duplicates, narrower at high zoom", () => {
    const tiles = corridorTiles(line);
    expect(new Set(tiles).size).toBe(tiles.length);
    for (const z of [0, 5, 10, 13, 15]) expect(tiles.some((t) => t.startsWith(`${z}/`))).toBe(true);
    // Every route vertex's own z15 tile is included.
    for (const [lng, lat] of line) expect(tiles).toContain(`15/${tileFor(lng, lat, 15).join("/")}`);
    // A point 20 km away is in the overview zooms but not at street level.
    const far = tileFor(10.37 + 0.27, 46.47, 15).join("/");
    expect(tiles).not.toContain(`15/${far}`);
  });

  it("stays a sensible size for a ~30 km route", () => {
    const n = corridorTiles(line).length;
    expect(n).toBeGreaterThan(100);
    expect(n).toBeLessThan(3000);
  });
});
