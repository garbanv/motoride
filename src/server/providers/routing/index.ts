import "server-only";
import { COVERAGE_NAME, inCoverage, parseCoverage, type Box } from "@/components/map/sources";
import type { ComputedRoute, LngLat, RoutingOptions, RoutingWaypoint } from "@/lib/routing/types";
import { ValhallaProvider } from "./valhalla";
import { RoutingError, type RoutingProvider } from "./types";

/**
 * Home region + rest of the world.
 *
 * Routes whose points all lie in the home region go to our own Valhalla (fast, unlimited, private).
 * Anything else goes to a worldwide Valhalla-compatible service (VALHALLA_FALLBACK_URL): the public
 * FOSSGIS server for personal use, or Stadia Maps (same API) for a commercial service. Without a
 * fallback, routes outside the home region fail with a clear message.
 */
export class RegionalRoutingProvider implements RoutingProvider {
  readonly id = "regional";
  constructor(
    private local: RoutingProvider,
    private coverage: Box[],
    private fallback: RoutingProvider | null,
  ) {}

  private pick(points: { lng: number; lat: number }[]): RoutingProvider | null {
    return points.every((p) => inCoverage(p.lng, p.lat, this.coverage)) ? this.local : this.fallback;
  }

  async route(waypoints: RoutingWaypoint[], options: RoutingOptions, extra?: Parameters<RoutingProvider["route"]>[2]): Promise<ComputedRoute[]> {
    const provider = this.pick(waypoints);
    if (!provider) {
      throw new RoutingError("outside_area", `This server only has routing for ${COVERAGE_NAME}. A point is outside that area.`);
    }
    try {
      return await provider.route(waypoints, options, extra);
    } catch (err) {
      if (provider === this.local && this.fallback && err instanceof RoutingError) {
        // The home region is a set of boxes, so its edges include a bit of the neighbours (e.g. southern
        // France). If our data has no road there, ask the worldwide service before giving up.
        if (err.code === "unreachable_point" || err.code === "no_route") return this.fallback.route(waypoints, options, extra);
        // Home engine down or still without data (e.g. a fresh server before the region is built):
        // keep riders routing through the worldwide service, but say so in the logs.
        if (err.code === "unavailable") {
          console.warn(`[routing] home engine unavailable (${err.message}); using ${this.fallback.id}`);
          return this.fallback.route(waypoints, options, extra);
        }
      }
      throw err;
    }
  }

  async elevation(geometry: LngLat[], signal?: AbortSignal) {
    const provider = this.pick(geometry.filter((_, i) => i % 50 === 0 || i === geometry.length - 1).map(([lng, lat]) => ({ lng, lat })));
    return (await provider?.elevation?.(geometry, signal)) ?? null;
  }
}

let instance: RoutingProvider | undefined;

/** The configured routing provider (Valhalla, optionally with a worldwide fallback). */
export function getRoutingProvider(): RoutingProvider {
  if (!instance) {
    const kind = process.env.ROUTING_PROVIDER ?? "valhalla";
    if (kind !== "valhalla") throw new Error(`Unknown ROUTING_PROVIDER: ${kind}`);
    const userAgent = process.env.GEOCODER_USER_AGENT ?? "MotoRide/0.1 (self-hosted route planner)";
    const local = new ValhallaProvider(process.env.VALHALLA_URL ?? "http://localhost:8002", { id: "valhalla-local", userAgent });
    const fallbackUrl = process.env.VALHALLA_FALLBACK_URL?.trim();
    // Stadia Maps takes its key as ?api_key=… on the same Valhalla endpoints.
    const fallback = fallbackUrl
      ? new ValhallaProvider(fallbackUrl, { id: "valhalla-worldwide", userAgent, timeoutMs: 30_000, query: process.env.VALHALLA_FALLBACK_API_KEY ? `api_key=${encodeURIComponent(process.env.VALHALLA_FALLBACK_API_KEY)}` : undefined })
      : null;
    const coverage = parseCoverage(process.env.ROUTING_COVERAGE ?? process.env.NEXT_PUBLIC_MAP_COVERAGE ?? "-9.8,35.1,4.6,44.0;-18.4,27.5,-13.2,29.6");
    instance = new RegionalRoutingProvider(local, coverage, fallback);
  }
  return instance;
}

export { RoutingError } from "./types";
