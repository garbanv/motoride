import type { NavConfig } from "./types";

/** Defaults from docs/03-navigation-engine.md §7. All tunable, per-user overridable. */
export const DEFAULT_NAV_CONFIG: NavConfig = {
  maxAccuracyForCompletion: 50,
  viaCaptureRadiusMin: 35,
  viaApproachDistance: 500,
  stopApproachNotice: 1000,
  stopArrivalRadiusMin: 60,
  stopDwellSeconds: 20,
  autoDepartStops: false,
  onRouteDistBase: 25,
  offRouteDistMin: 40,
  offRouteMinFixes: 3,
  offRouteMinSeconds: 8,
  offRouteStrategy: "next_waypoint",
  autoReroute: true,
  rerouteMinIntervalS: 20,
  matchWindowBackM: 300,
  maxPlausibleSpeed: 90,
  catchUpGapMs: 30_000,
};
