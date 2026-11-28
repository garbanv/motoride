import "server-only";
import type { ComputedRoute, ElevationProfile, LngLat, RoutingOptions, RoutingWaypoint } from "@/lib/routing/types";

/** Provider-independent routing interface. Swap implementations without touching callers. */
export interface RoutingProvider {
  readonly id: string;
  /** Main route first, then alternatives (alternatives only when the provider supports them). */
  route(
    waypoints: RoutingWaypoint[],
    options: RoutingOptions,
    extra?: { alternatives?: number; language?: string; startHeading?: number; signal?: AbortSignal },
  ): Promise<ComputedRoute[]>;
  elevation?(geometry: LngLat[], signal?: AbortSignal): Promise<ElevationProfile | null>;
}

export class RoutingError extends Error {
  constructor(
    public code: "no_route" | "unreachable_point" | "too_far" | "unavailable" | "bad_request" | "outside_area",
    message: string,
    public waypointIndex?: number,
  ) {
    super(message);
  }
}
