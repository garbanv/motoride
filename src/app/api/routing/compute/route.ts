import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { computeRequestSchema } from "@/lib/validation/route";
import { getRoutingProvider, RoutingError } from "@/server/providers/routing";
import { memoryRateLimit } from "@/server/rate-limit-memory";

/** Compute a route (and alternatives for plain A→B) for the builder. Elevation for the main route only. */
export const POST = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const me = await requireApiUser();
  memoryRateLimit(`route:${me.id}`, 60, 60_000);
  const input = await parseJson(req, computeRequestSchema);
  const provider = getRoutingProvider();
  try {
    const routes = await provider.route(input.waypoints, input.options, {
      alternatives: input.alternatives ?? 0,
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(25_000)]),
    });
    const elevation =
      input.withElevation && provider.elevation ? await provider.elevation(routes[0]!.geometry, req.signal) : null;
    return json({ routes, elevation });
  } catch (err) {
    if (err instanceof RoutingError) {
      const status = err.code === "unavailable" ? 503 : 422;
      throw new HttpError(status, err.code, err.message, err.waypointIndex != null ? { waypoint: String(err.waypointIndex) } : undefined);
    }
    throw err;
  }
});
