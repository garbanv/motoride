import { haversine } from "@/lib/geo/measure";
import type { LngLat, StopCategory, WaypointType } from "./types";

/** Waypoint as edited in the builder (client-side id, plain lat/lng). */
export type DraftWaypoint = {
  id: string;
  type: WaypointType;
  lng: number;
  lat: number;
  name: string;
  description?: string;
  category?: StopCategory | null;
  stopDurationS?: number | null;
  notes?: string;
  metadata?: Record<string, unknown>;
};

/**
 * Roles follow position: first = START, last = DESTINATION, everything between is VIA or STOP.
 * A START/DESTINATION that moves into the middle becomes a VIA. With a single point it is the START.
 */
export function normalizeTypes(wps: DraftWaypoint[]): DraftWaypoint[] {
  return wps.map((w, i) => {
    let type: WaypointType;
    if (i === 0) type = "START";
    else if (i === wps.length - 1) type = "DESTINATION";
    else type = w.type === "STOP" ? "STOP" : "VIA";
    if (type === w.type) return w;
    // Stop-only fields are cleared when a point stops being a STOP.
    return type === "STOP" ? { ...w, type } : { ...w, type, category: null, stopDurationS: null };
  });
}

/**
 * Where to insert a new intermediate point so the plan stays sensible:
 * the gap whose straight-line detour is smallest. Returns the index to insert at (1..n-1).
 */
export function bestInsertIndex(wps: { lng: number; lat: number }[], p: LngLat): number {
  if (wps.length < 2) return wps.length;
  let best = 1, bestCost = Infinity;
  for (let i = 0; i < wps.length - 1; i++) {
    const a: LngLat = [wps[i]!.lng, wps[i]!.lat];
    const b: LngLat = [wps[i + 1]!.lng, wps[i + 1]!.lat];
    const cost = haversine(a, p) + haversine(p, b) - haversine(a, b);
    if (cost < bestCost) {
      bestCost = cost;
      best = i + 1;
    }
  }
  return best;
}

export function newWaypointId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

export const STOP_CATEGORY_LABEL: Record<StopCategory, string> = {
  fuel: "Fuel",
  food: "Food",
  lodging: "Lodging",
  viewpoint: "Viewpoint",
  rest: "Rest",
  attraction: "Attraction",
  repair: "Repair",
  other: "Other",
};

/** Sensible default stop length by category (seconds). */
export const DEFAULT_STOP_DURATION_S: Record<StopCategory, number> = {
  fuel: 10 * 60,
  food: 60 * 60,
  lodging: 0,
  viewpoint: 15 * 60,
  rest: 20 * 60,
  attraction: 45 * 60,
  repair: 30 * 60,
  other: 15 * 60,
};
