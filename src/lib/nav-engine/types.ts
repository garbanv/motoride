/**
 * Navigation engine types. Everything here is plain JSON-serialisable data so a snapshot can be
 * persisted (IndexedDB / server) and replayed deterministically.
 */
import type { LngLat, Maneuver, StopCategory, WaypointType } from "@/lib/routing/types";

export type Fix = {
  lng: number;
  lat: number;
  /** Horizontal accuracy in meters (1σ as reported by the device). */
  accuracy: number;
  /** Degrees clockwise from north, if the device provides it. */
  heading?: number | null;
  /** m/s, if the device provides it. */
  speed?: number | null;
  /** Meters above sea level, if the device provides it (recorded in the ride track only). */
  altitude?: number | null;
  /** Epoch ms. The engine never reads the clock; time only comes from events. */
  timestamp: number;
};

export type NavWaypoint = {
  id: string;
  type: WaypointType;
  name: string;
  category?: StopCategory | null;
  stopDurationS?: number | null;
  notes?: string | null;
  /** Point on the road (snapped). */
  point: LngLat;
  /** Along-route distance from the start, meters. */
  offsetM: number;
};

export type NavManeuver = Maneuver & {
  /** Absolute along-route distance where the maneuver begins. */
  atS: number;
  legIndex: number;
};

export type RouteSnapshot = {
  routeId: string;
  version: number;
  name: string;
  line: LngLat[];
  /** Cumulative distance at each vertex of `line` (same length). */
  cum: number[];
  totalM: number;
  waypoints: NavWaypoint[];
  legs: { distanceM: number; durationS: number }[];
  maneuvers: NavManeuver[];
};

export type NavStatus =
  | "IDLE"
  | "NAVIGATING"
  | "APPROACHING_WAYPOINT"
  | "WAYPOINT_REACHED"
  | "APPROACHING_STOP"
  | "STOP_REACHED"
  | "STOPPED"
  | "PAUSED"
  | "ROUTE_COMPLETED"
  | "OFF_ROUTE";

export type WaypointProgressStatus = "pending" | "active" | "reached" | "completed" | "skipped";
export type Completion = "passed" | "proximity" | "rejoined_ahead" | "catch_up" | "manual_confirm" | "manual_skip";

export type WaypointProgress = {
  status: WaypointProgressStatus;
  completion?: Completion;
  reachedAt?: number;
  completedAt?: number;
};

export type Detour = {
  line: LngLat[];
  cum: number[];
  /** Index of the waypoint this detour leads to (or the original-route rejoin point). */
  targetIndex: number;
  /** When set, the detour ends at this along-route distance on the original line (rejoin strategy). */
  rejoinS?: number | null;
  distanceM: number;
  durationS: number;
  maneuvers: NavManeuver[];
  createdAt: number;
};

export type MatchedPosition = {
  fix: Fix;
  /** Along-route distance of the projection on the original route. */
  s: number;
  /** Distance from the original route, meters. */
  lateralM: number;
  segIndex: number;
  /** Fix is good enough to change waypoint state. */
  qualifying: boolean;
  onRoute: boolean;
  /** Heading actually used (device heading or derived from movement). */
  heading: number | null;
  speed: number | null;
};

export type NavConfig = {
  maxAccuracyForCompletion: number;
  viaCaptureRadiusMin: number;
  viaApproachDistance: number;
  stopApproachNotice: number;
  stopArrivalRadiusMin: number;
  stopDwellSeconds: number;
  autoDepartStops: boolean;
  onRouteDistBase: number;
  offRouteDistMin: number;
  offRouteMinFixes: number;
  offRouteMinSeconds: number;
  offRouteStrategy: "next_waypoint" | "rejoin_route" | "manual";
  autoReroute: boolean;
  rerouteMinIntervalS: number;
  matchWindowBackM: number;
  maxPlausibleSpeed: number;
  catchUpGapMs: number;
};

/** A notable moment for UI feedback (flash, toast, sound). Not a state. */
export type NavFlash =
  | { kind: "via_passed"; index: number; at: number }
  | { kind: "back_on_route"; at: number }
  | { kind: "stop_completed"; index: number; at: number };

export type NavState = {
  schemaVersion: 1;
  status: NavStatus;
  pausedFrom: NavStatus | null;
  route: RouteSnapshot;
  config: NavConfig;
  activeIndex: number;
  wp: WaypointProgress[];
  position: MatchedPosition | null;
  progressS: number;
  /** Per-target detector memory, reset whenever the active target changes. */
  detector: {
    aheadCount: number;
    minDist: number | null;
    recedeCount: number;
    approachAnnounced: boolean;
  };
  stop: { arrivedAt: number | null; dwellSince: number | null; overshoot: boolean; departSince: number | null; confirmedAt: number | null };
  offRoute: {
    count: number;
    since: number | null;
    onCount: number;
    detour: Detour | null;
    /** Progress along the detour line, meters. */
    detourS: number;
    lastRerouteAt: number | null;
    rerouteInFlight: boolean;
    rerouteFailures: number;
    /** No connection or reroute disabled: UI shows bearing + crow-flies distance instead. */
    fallback: boolean;
  };
  /** Next fix may jump far along the route (after a gap / pause): allow global re-acquisition. */
  catchUp: boolean;
  lastFixAt: number | null;
  flash: NavFlash | null;
  stats: { startedAt: number; movingS: number; pausedS: number; distanceM: number; lastAt: number };
  eventLog: { t: number; e: string }[];
};

export type NavEvent =
  | { type: "START"; route: RouteSnapshot; config?: Partial<NavConfig>; now: number }
  | { type: "GPS_FIX"; fix: Fix }
  | { type: "TICK"; now: number }
  | { type: "PAUSE"; now: number }
  | { type: "RESUME"; now: number }
  | { type: "STOP_NAV"; now: number }
  | { type: "CONFIRM_ARRIVAL"; now: number }
  | { type: "CONFIRM_DEPARTURE"; now: number }
  | { type: "SKIP_STOP"; now: number }
  | { type: "SKIP_WAYPOINT"; now: number }
  | { type: "UNDO_LAST"; now: number }
  | { type: "TURN_BACK_TO_STOP"; now: number }
  | { type: "REQUEST_REROUTE"; now: number }
  | { type: "REROUTE_RESULT"; detour: Omit<Detour, "cum" | "createdAt">; now: number }
  | { type: "REROUTE_FAILED"; reason: "offline" | "error"; now: number }
  | { type: "APP_RESUMED"; now: number; gapMs: number }
  | { type: "CONFIG_CHANGED"; config: Partial<NavConfig>; now: number };

export type AnnounceKind =
  | "start"
  | "via_passed"
  | "approaching_stop"
  | "arrived_stop"
  | "passed_stop"
  | "stop_completed"
  | "off_route"
  | "back_on_route"
  | "rerouted"
  | "completed";

/** A waypoint as spoken: the device turns it into words in the rider's language and units. */
export type SpokenTarget = { name: string; type: WaypointType; category: StopCategory | null; distM: number };

/** Structured announcement; rendering to text lives in `src/lib/voice` (language + units). */
export type Phrase =
  | { kind: "start"; next: SpokenTarget | null }
  | { kind: "via_passed"; names: string[]; next: SpokenTarget | null }
  | { kind: "approaching_stop"; target: SpokenTarget }
  | { kind: "arrived_stop"; name: string }
  | { kind: "passed_stop"; name: string }
  | { kind: "stop_completed"; skipped: boolean; name: string; next: SpokenTarget | null }
  | { kind: "off_route"; target: { name: string } | null }
  | { kind: "back_on_route" }
  | { kind: "rerouted"; name: string }
  | { kind: "completed"; destination: { name: string } | null };

export type NavEffect =
  | { type: "persist"; immediate: boolean }
  | { type: "sync" }
  | { type: "announce"; kind: AnnounceKind; say: Phrase }
  | { type: "vibrate"; pattern: number[] }
  | {
      type: "reroute";
      from: { lng: number; lat: number; heading: number | null };
      /** Never contains completed or skipped waypoints (invariant 2). */
      to: { lng: number; lat: number; type: WaypointType };
      targetIndex: number;
      rejoinS: number | null;
    }
  | { type: "wakeLock"; on: boolean };
