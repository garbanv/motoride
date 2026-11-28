/** Route model shared by client and server. Coordinates are [lng, lat]; meters / seconds. */

export const WAYPOINT_TYPES = ["START", "VIA", "STOP", "DESTINATION"] as const;
export type WaypointType = (typeof WAYPOINT_TYPES)[number];

export const STOP_CATEGORIES = ["fuel", "food", "lodging", "viewpoint", "rest", "attraction", "repair", "other"] as const;
export type StopCategory = (typeof STOP_CATEGORIES)[number];

export type LngLat = [number, number];

export type RoutingOptions = {
  /** 0 = use motorways freely, 1 = avoid them. */
  avoidHighways: number;
  /** 0 = fastest, 1 = prefer twisty / minor roads. */
  curvy: number;
  avoidTolls: boolean;
  avoidFerries: boolean;
};

export const DEFAULT_ROUTING_OPTIONS: RoutingOptions = {
  avoidHighways: 0.5,
  curvy: 0.5,
  avoidTolls: false,
  avoidFerries: false,
};

/** Input to the router: one per waypoint, in order. */
export type RoutingWaypoint = { lng: number; lat: number; type: WaypointType };

export type Maneuver = {
  type: number; // Valhalla maneuver type code (provider-neutral enough for v1)
  instruction: string;
  verbalPre?: string;
  streetNames?: string[];
  distanceM: number;
  durationS: number;
  /** Index into the leg geometry where the maneuver begins. */
  beginShapeIndex: number;
};

export type ComputedLeg = {
  distanceM: number;
  durationS: number;
  geometry: LngLat[];
  maneuvers: Maneuver[];
};

export type ComputedRoute = {
  provider: string;
  distanceM: number;
  durationS: number;
  geometry: LngLat[];
  /** legs[i] goes from waypoint i to waypoint i+1. */
  legs: ComputedLeg[];
  /** Waypoint positions snapped to the road network, one per waypoint. */
  snapped: LngLat[];
  /** Along-route distance of each waypoint from the start (route_offset_m). */
  offsetsM: number[];
};

export type ElevationProfile = {
  /** [distanceM, elevationM][] downsampled for display. */
  points: [number, number][];
  gainM: number;
  lossM: number;
  minM: number;
  maxM: number;
};
