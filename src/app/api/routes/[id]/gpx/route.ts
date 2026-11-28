import type { NextRequest } from "next/server";
import { handler, HttpError } from "@/server/http";
import { getCurrentUser } from "@/server/auth/current-user";
import { getRouteDocument } from "@/server/repositories/route-documents";
import { gpxFilename, routeToGpx } from "@/lib/gpx/serialize";
import { isUuid } from "@/lib/ids";

/** Download a route as GPX 1.1 (route + stops + full track). */
export const GET = handler(async (_req: NextRequest, ctx: RouteContext<"/api/routes/[id]/gpx">) => {
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Route not found");
  const me = await getCurrentUser();
  const route = await getRouteDocument(id, me?.id ?? null);
  if (!route) throw new HttpError(404, "not_found", "Route not found");
  const gpx = routeToGpx({
    name: route.name,
    description: route.description,
    waypoints: route.waypoints.map((w) => ({
      type: w.type,
      lng: w.lng,
      lat: w.lat,
      name: w.name,
      notes: w.notes,
      category: w.category,
      stopDurationS: w.stopDurationS,
    })),
    geometry: route.geometry,
  });
  return new Response(gpx, {
    headers: {
      "Content-Type": "application/gpx+xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${gpxFilename(route.name)}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
