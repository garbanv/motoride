import "server-only";
import { decodePolyline, encodePolyline } from "@/lib/geo/polyline";
import { resample } from "@/lib/geo/measure";
import { summarizeElevation } from "@/lib/routing/elevation";
import type { ComputedLeg, ComputedRoute, LngLat, Maneuver, RoutingOptions, RoutingWaypoint } from "@/lib/routing/types";
import { RoutingError, type RoutingProvider } from "./types";

type VLeg = {
  shape: string;
  summary: { length: number; time: number };
  maneuvers: {
    type: number;
    instruction: string;
    verbal_pre_transition_instruction?: string;
    street_names?: string[];
    length: number;
    time: number;
    begin_shape_index: number;
  }[];
};
type VTrip = { legs: VLeg[]; summary: { length: number; time: number } };

/**
 * Valhalla adapter (motorcycle costing).
 * VIA → `break_through`: the route passes through without a stop or U-turn, but still produces a
 * leg boundary, which gives every waypoint an exact along-route offset. STOP/START/DESTINATION → `break`.
 */
export class ValhallaProvider implements RoutingProvider {
  constructor(
    private baseUrl: string,
    private opts: { id?: string; userAgent?: string; timeoutMs?: number; query?: string } = {},
  ) {}

  get id() {
    return this.opts.id ?? "valhalla";
  }

  async route(
    waypoints: RoutingWaypoint[],
    options: RoutingOptions,
    extra: { alternatives?: number; language?: string; startHeading?: number; signal?: AbortSignal } = {},
  ): Promise<ComputedRoute[]> {
    if (waypoints.length < 2) throw new RoutingError("bad_request", "A route needs a start and a destination");

    const body = {
      locations: waypoints.map((w, i) => ({
        lat: w.lat,
        lon: w.lng,
        type: w.type === "VIA" ? "break_through" : "break",
        ...(i === 0 && extra.startHeading != null ? { heading: Math.round(extra.startHeading), heading_tolerance: 45 } : {}),
      })),
      costing: "motorcycle",
      costing_options: { motorcycle: costingFor(options) },
      directions_options: { units: "kilometers", language: extra.language ?? "en-US" },
      // Valhalla only computes alternatives for plain A→B requests.
      ...(waypoints.length === 2 && extra.alternatives ? { alternates: extra.alternatives } : {}),
    };

    const data = await this.post<{ trip: VTrip; alternates?: { trip: VTrip }[] }>("/route", body, extra.signal);
    const trips = [data.trip, ...(data.alternates ?? []).map((a) => a.trip)];
    return trips.map((t) => toComputedRoute(t));
  }

  async elevation(geometry: LngLat[], signal?: AbortSignal) {
    if (geometry.length < 2) return null;
    const sampled = resample(geometry, 1000);
    const data = await this.post<{ range_height?: [number, number | null][] }>(
      "/height",
      { encoded_polyline: encodePolyline(sampled), shape_format: "polyline6", range: true, resample_distance: 50 },
      signal,
    ).catch(() => null); // elevation is optional; never fail the route for it
    return data?.range_height ? summarizeElevation(data.range_height) : null;
  }

  private async post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.baseUrl.replace(/\/$/, "") + path + (this.opts.query ? `?${this.opts.query}` : ""), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(this.opts.userAgent ? { "User-Agent": this.opts.userAgent } : {}) },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(this.opts.timeoutMs ?? 20_000)]) : AbortSignal.timeout(this.opts.timeoutMs ?? 20_000),
      });
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
      throw new RoutingError("unavailable", "The routing service isn't reachable right now");
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) throw mapValhallaError(json);
    return json as T;
  }
}

function costingFor(o: RoutingOptions) {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return {
    // Twistiness has no direct knob in Valhalla; approximate by discouraging motorways and primary roads.
    use_highways: clamp(Math.min(1 - o.avoidHighways, 1 - o.curvy * 0.8)),
    use_primary: clamp(1 - o.curvy * 0.9),
    use_tolls: o.avoidTolls ? 0 : 0.5,
    use_ferry: o.avoidFerries ? 0 : 0.5,
    use_trails: 0, // paved roads only
  };
}

export function toComputedRoute(t: VTrip): ComputedRoute {
  const legs: ComputedLeg[] = t.legs.map((l) => ({
    distanceM: Math.round(l.summary.length * 1000),
    durationS: Math.round(l.summary.time),
    geometry: decodePolyline(l.shape, 6),
    maneuvers: l.maneuvers.map(
      (m): Maneuver => ({
        type: m.type,
        instruction: m.instruction,
        verbalPre: m.verbal_pre_transition_instruction,
        streetNames: m.street_names,
        distanceM: Math.round(m.length * 1000),
        durationS: Math.round(m.time),
        beginShapeIndex: m.begin_shape_index,
      }),
    ),
  }));

  const geometry: LngLat[] = [];
  for (const [i, l] of legs.entries()) geometry.push(...(i === 0 ? l.geometry : l.geometry.slice(1)));

  const snapped: LngLat[] = legs.map((l) => l.geometry[0]!);
  snapped.push(legs[legs.length - 1]!.geometry.at(-1)!);

  const offsetsM = [0];
  for (const l of legs) offsetsM.push(offsetsM.at(-1)! + l.distanceM);

  return {
    provider: "valhalla",
    distanceM: Math.round(t.summary.length * 1000),
    durationS: Math.round(t.summary.time),
    geometry,
    legs,
    snapped,
    offsetsM,
  };
}

function mapValhallaError(json: { error_code?: number; error?: string } | null): RoutingError {
  const code = json?.error_code;
  const msg = json?.error ?? "Routing failed";
  const idx = /location (\d+)|index (\d+)/i.exec(msg);
  const at = idx ? Number(idx[1] ?? idx[2]) : undefined;
  if (code === 171 || code === 170) return new RoutingError("unreachable_point", "One of the points isn't near a rideable road", at);
  if (code === 154 || code === 150) return new RoutingError("too_far", "The route is too long for the routing service");
  if (code === 442 || code === 443) return new RoutingError("no_route", "No road route connects these points");
  return new RoutingError("bad_request", msg);
}
