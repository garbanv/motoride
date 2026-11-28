import { bearing, distance } from "./geo";
import type { NavManeuver, NavState, NavWaypoint } from "./types";

/** Derived values for the UI. Pure functions of state; never stored. */

export function activeWaypoint(s: NavState): NavWaypoint | null {
  return s.route.waypoints[s.activeIndex] ?? null;
}

/** Remaining distance to the active target (along the detour when following one). */
export function distanceToActive(s: NavState): number | null {
  const w = activeWaypoint(s);
  if (!w) return null;
  const d = s.offRoute.detour;
  if (s.status === "OFF_ROUTE" && d) return Math.max(0, d.distanceM - s.offRoute.detourS);
  if (s.status === "OFF_ROUTE" && s.position) return distance([s.position.fix.lng, s.position.fix.lat], w.point);
  return Math.max(0, w.offsetM - s.progressS);
}

export function remainingDistance(s: NavState): number {
  return Math.max(0, s.route.totalM - s.progressS);
}

/** Remaining riding time plus planned (or remaining) stop time, seconds. */
export function remainingSeconds(s: NavState): number {
  const { legs, waypoints } = s.route;
  let ride = 0;
  for (let i = 0; i < legs.length; i++) {
    const start = waypoints[i]!.offsetM, end = waypoints[i + 1]!.offsetM;
    if (s.progressS >= end) continue;
    const frac = s.progressS <= start ? 1 : (end - s.progressS) / Math.max(1, end - start);
    ride += legs[i]!.durationS * frac;
  }
  let stops = 0;
  waypoints.forEach((w, i) => {
    if (w.type !== "STOP") return;
    const st = s.wp[i]!.status;
    if (st === "completed" || st === "skipped") return;
    const planned = w.stopDurationS ?? 0;
    if (i === s.activeIndex && s.status === "STOPPED" && s.stop.confirmedAt && s.position) {
      stops += Math.max(0, planned - (s.position.fix.timestamp - s.stop.confirmedAt) / 1000);
    } else stops += planned;
  });
  return Math.round(ride + stops);
}

export function etaTimestamp(s: NavState, now: number): number {
  return now + remainingSeconds(s) * 1000;
}

/** The next turn instruction ahead of the rider (on the detour while following one). */
export function nextManeuver(s: NavState): { maneuver: NavManeuver; distanceM: number } | null {
  const d = s.offRoute.detour;
  if (s.status === "OFF_ROUTE" && d) {
    const m = d.maneuvers.find((x) => x.atS > s.offRoute.detourS + 5);
    return m ? { maneuver: m, distanceM: m.atS - s.offRoute.detourS } : null;
  }
  const m = s.route.maneuvers.find((x) => x.atS > s.progressS + 5);
  return m ? { maneuver: m, distanceM: m.atS - s.progressS } : null;
}

/** The next STOP still to come (could be the active target). */
export function nextStop(s: NavState): { index: number; waypoint: NavWaypoint; distanceM: number } | null {
  for (let i = s.activeIndex; i < s.route.waypoints.length; i++) {
    const w = s.route.waypoints[i]!;
    if (w.type === "STOP" && (s.wp[i]!.status === "active" || s.wp[i]!.status === "pending" || s.wp[i]!.status === "reached")) {
      return { index: i, waypoint: w, distanceM: Math.max(0, w.offsetM - s.progressS) };
    }
  }
  return null;
}

/** Fallback guidance when no detour is available: straight-line distance and bearing to the target. */
export function crowFlies(s: NavState): { distanceM: number; bearing: number } | null {
  const w = activeWaypoint(s);
  if (!w || !s.position) return null;
  const p: [number, number] = [s.position.fix.lng, s.position.fix.lat];
  return { distanceM: distance(p, w.point), bearing: bearing(p, w.point) };
}

export function isFinished(status: NavState["status"]) {
  return status === "ROUTE_COMPLETED" || status === "IDLE";
}
