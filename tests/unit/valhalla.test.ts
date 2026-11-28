import { describe, expect, it } from "vitest";
import { encodePolyline } from "@/lib/geo/polyline";
import { toComputedRoute } from "@/server/providers/routing/valhalla";
import type { LngLat } from "@/lib/routing/types";

describe("Valhalla response mapping", () => {
  it("joins legs, snaps waypoints to leg ends and computes along-route offsets", () => {
    const l1: LngLat[] = [[10, 46], [10.01, 46], [10.02, 46]];
    const l2: LngLat[] = [[10.02, 46], [10.03, 46]];
    const trip = {
      summary: { length: 3.2, time: 300 },
      legs: [
        { shape: encodePolyline(l1), summary: { length: 2.1, time: 200 }, maneuvers: [{ type: 1, instruction: "Go", length: 2.1, time: 200, begin_shape_index: 0 }] },
        { shape: encodePolyline(l2), summary: { length: 1.1, time: 100 }, maneuvers: [] },
      ],
    };
    const r = toComputedRoute(trip);
    expect(r.geometry).toHaveLength(4); // shared boundary point not duplicated
    expect(r.snapped).toEqual([[10, 46], [10.02, 46], [10.03, 46]]);
    expect(r.offsetsM).toEqual([0, 2100, 3200]);
    expect(r.legs[0]!.maneuvers[0]).toMatchObject({ instruction: "Go", distanceM: 2100, durationS: 200 });
  });
});
