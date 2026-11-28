import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, handler, HttpError, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { routingOptionsSchema } from "@/lib/validation/route";
import { WAYPOINT_TYPES } from "@/lib/routing/types";
import { getRoutingProvider, RoutingError } from "@/server/providers/routing";
import { memoryRateLimit } from "@/server/rate-limit-memory";

const schema = z.object({
  from: z.object({ lng: z.number().gte(-180).lte(180), lat: z.number().gte(-90).lte(90), heading: z.number().min(0).max(360).nullable() }),
  to: z.object({ lng: z.number().gte(-180).lte(180), lat: z.number().gte(-90).lte(90), type: z.enum(WAYPOINT_TYPES) }),
  options: routingOptionsSchema,
});

/**
 * Navigation reroute: from the rider's position (respecting direction of travel) to ONE target —
 * the engine's next relevant waypoint. Completed waypoints are never part of the request.
 */
export const POST = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const me = await requireApiUser();
  memoryRateLimit(`reroute:${me.id}`, 20, 60_000);
  const { from, to, options } = await parseJson(req, schema);
  try {
    const [route] = await getRoutingProvider().route(
      [
        { lng: from.lng, lat: from.lat, type: "START" },
        { lng: to.lng, lat: to.lat, type: "DESTINATION" },
      ],
      options,
      { startHeading: from.heading ?? undefined, signal: AbortSignal.any([req.signal, AbortSignal.timeout(15_000)]) },
    );
    return json({ route });
  } catch (err) {
    if (err instanceof RoutingError) throw new HttpError(err.code === "unavailable" ? 503 : 422, err.code, err.message);
    throw err;
  }
});
