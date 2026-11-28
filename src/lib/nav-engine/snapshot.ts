import type { ComputedLeg, LngLat, StopCategory, WaypointType } from "@/lib/routing/types";
import { cumulative } from "./geo";
import type { NavManeuver, RouteSnapshot } from "./types";

/** Valhalla maneuver types that mean "start" (1–3) and "destination" (4–6). */
const START_TYPES = new Set([1, 2, 3]);
const DEST_TYPES = new Set([4, 5, 6]);

export type SnapshotInput = {
  routeId: string;
  version: number;
  name: string;
  waypoints: {
    id: string;
    type: WaypointType;
    name: string;
    category?: StopCategory | null;
    stopDurationS?: number | null;
    notes?: string | null;
    lng: number;
    lat: number;
    snapped?: LngLat | null;
  }[];
  legs: ComputedLeg[];
};

/**
 * Freeze a saved route into what the engine needs. Maneuvers get absolute positions, and the
 * router's "you have arrived" / "head north" maneuvers at VIA boundaries are dropped: a VIA is
 * ridden through, never arrived at.
 */
export function buildRouteSnapshot(input: SnapshotInput): RouteSnapshot {
  const line: LngLat[] = [];
  const legStart: number[] = [];
  const legCums: number[][] = [];
  input.legs.forEach((leg, i) => {
    legStart.push(line.length === 0 ? 0 : line.length - 1);
    legCums.push(cumulative(leg.geometry));
    line.push(...(i === 0 ? leg.geometry : leg.geometry.slice(1)));
  });
  const cum = cumulative(line);
  const totalM = cum[cum.length - 1] ?? 0;

  // Waypoint offsets from leg boundaries (measured on the same line as matching uses).
  const offsets = [0];
  input.legs.forEach((_, i) => {
    const endIdx = legStart[i]! + input.legs[i]!.geometry.length - 1;
    offsets.push(cum[Math.min(endIdx, cum.length - 1)]!);
  });

  const maneuvers: NavManeuver[] = [];
  input.legs.forEach((leg, li) => {
    const startCum = cum[legStart[li]!]!;
    const isLast = li === input.legs.length - 1;
    const endsAtVia = !isLast && input.waypoints[li + 1]?.type === "VIA";
    const startsAtVia = li > 0 && input.waypoints[li]?.type === "VIA";
    for (const m of leg.maneuvers) {
      if (endsAtVia && DEST_TYPES.has(m.type)) continue;
      if (startsAtVia && START_TYPES.has(m.type)) continue;
      maneuvers.push({ ...m, legIndex: li, atS: startCum + (legCums[li]![m.beginShapeIndex] ?? 0) });
    }
  });

  return {
    routeId: input.routeId,
    version: input.version,
    name: input.name,
    line,
    cum,
    totalM,
    waypoints: input.waypoints.map((w, i) => ({
      id: w.id,
      type: w.type,
      name: w.name,
      category: w.category ?? null,
      stopDurationS: w.stopDurationS ?? null,
      notes: w.notes ?? null,
      point: w.snapped ?? [w.lng, w.lat],
      offsetM: offsets[i] ?? 0,
    })),
    legs: input.legs.map((l) => ({ distanceM: l.distanceM, durationS: l.durationS })),
    maneuvers,
  };
}
