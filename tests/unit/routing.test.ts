import { describe, expect, it } from "vitest";
import { decodePolyline, encodePolyline } from "@/lib/geo/polyline";
import { haversine, pointAtDistance, simplify } from "@/lib/geo/measure";
import { summarizeElevation } from "@/lib/routing/elevation";
import { bestInsertIndex, normalizeTypes, type DraftWaypoint } from "@/lib/routing/waypoints";
import { routeDocumentSchema } from "@/lib/validation/route";
import type { LngLat } from "@/lib/routing/types";

const wp = (id: string, type: DraftWaypoint["type"], lng: number, lat = 46): DraftWaypoint => ({ id, type, lng, lat, name: id });

describe("polyline6", () => {
  it("round-trips coordinates", () => {
    const coords: LngLat[] = [[10.370712, 46.466912], [10.452701, 46.528712], [-3.703791, 40.416775]];
    const back = decodePolyline(encodePolyline(coords));
    back.forEach((c, i) => {
      expect(c[0]).toBeCloseTo(coords[i]![0], 6);
      expect(c[1]).toBeCloseTo(coords[i]![1], 6);
    });
  });
});

describe("normalizeTypes", () => {
  it("forces START first, DESTINATION last, VIA/STOP between", () => {
    const out = normalizeTypes([wp("a", "VIA", 1), wp("b", "DESTINATION", 2), wp("c", "STOP", 3), wp("d", "START", 4)]);
    expect(out.map((w) => w.type)).toEqual(["START", "VIA", "STOP", "DESTINATION"]);
  });
  it("clears stop fields when a stop becomes the destination", () => {
    const out = normalizeTypes([wp("a", "START", 1), { ...wp("b", "STOP", 2), category: "food", stopDurationS: 3600 }]);
    expect(out[1]).toMatchObject({ type: "DESTINATION", category: null, stopDurationS: null });
  });
  it("keeps stops as stops in the middle", () => {
    const out = normalizeTypes([wp("a", "START", 1), { ...wp("b", "STOP", 2), category: "food" }, wp("c", "DESTINATION", 3)]);
    expect(out[1]).toMatchObject({ type: "STOP", category: "food" });
  });
});

describe("bestInsertIndex", () => {
  it("inserts a new point into the gap it belongs to", () => {
    const route = [wp("a", "START", 0), wp("b", "VIA", 1), wp("c", "DESTINATION", 2)];
    expect(bestInsertIndex(route, [0.5, 46])).toBe(1);
    expect(bestInsertIndex(route, [1.6, 46])).toBe(2);
  });
});

describe("geometry helpers", () => {
  it("finds a point along a line", () => {
    const line: LngLat[] = [[10, 46], [10.1, 46]];
    const total = haversine(line[0]!, line[1]!);
    expect(pointAtDistance(line, total / 2)![0]).toBeCloseTo(10.05, 4);
    expect(pointAtDistance(line, total * 2)).toEqual([10.1, 46]);
  });
  it("simplifies collinear points away", () => {
    const line: LngLat[] = Array.from({ length: 50 }, (_, i) => [10 + i * 0.001, 46] as LngLat);
    expect(simplify(line, 5)).toHaveLength(2);
  });
});

describe("summarizeElevation", () => {
  it("ignores noise below the threshold and counts real climbs", () => {
    const raw: [number, number | null][] = [[0, 1000], [100, 1003], [200, 998], [300, 1200], [400, 1100], [500, null]];
    const p = summarizeElevation(raw, 8)!;
    expect(p.gainM).toBe(200);
    expect(p.lossM).toBe(100);
    expect(p.maxM).toBe(1200);
    expect(p.points.at(-1)).toEqual([400, 1100]);
  });
});

describe("routeDocumentSchema", () => {
  const leg = { distanceM: 1000, durationS: 60, geometry: [[10, 46], [10.01, 46]] as LngLat[], maneuvers: [] };
  const base = {
    name: "Test",
    visibility: "private",
    routingOptions: { avoidHighways: 0.5, curvy: 0.5, avoidTolls: false, avoidFerries: false },
    waypoints: [
      { type: "START", lng: 10, lat: 46, name: "A" },
      { type: "STOP", lng: 10.01, lat: 46, name: "B", category: "food", stopDurationS: 600 },
      { type: "DESTINATION", lng: 10.02, lat: 46, name: "C" },
    ],
    computed: { provider: "valhalla", legs: [leg, leg], snapped: [[10, 46], [10.01, 46], [10.02, 46]] },
  };
  it("accepts a consistent document", () => {
    expect(routeDocumentSchema.safeParse(base).success).toBe(true);
  });
  it("rejects misplaced types and mismatched legs", () => {
    const badType = { ...base, waypoints: [{ ...base.waypoints[0], type: "VIA" }, ...base.waypoints.slice(1)] };
    expect(routeDocumentSchema.safeParse(badType).success).toBe(false);
    const badLegs = { ...base, computed: { ...base.computed, legs: [leg] } };
    expect(routeDocumentSchema.safeParse(badLegs).success).toBe(false);
  });
});
