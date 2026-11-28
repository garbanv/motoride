import type { NextRequest } from "next/server";
import { handler, HttpError } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { getRideTrackPoints } from "@/server/repositories/rides";
import { gpxFilename, rideToGpx } from "@/lib/gpx/serialize";
import { isUuid } from "@/lib/ids";

/** Download the recorded track of one of your rides as GPX. */
export const GET = handler(async (_req: NextRequest, ctx: RouteContext<"/api/rides/[id]/gpx">) => {
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Ride not found");
  const me = await requireApiUser();
  const ride = await getRideTrackPoints(me.id, id);
  if (!ride) throw new HttpError(404, "not_found", "Ride not found");
  if (ride.points.length < 2) throw new HttpError(404, "no_track", "This ride has no recorded track");
  const name = `${ride.name ?? "Ride"} ${ride.startedAt.toISOString().slice(0, 10)}`;
  return new Response(rideToGpx({ name, startedAt: ride.startedAt, points: ride.points }), {
    headers: {
      "Content-Type": "application/gpx+xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${gpxFilename(name)}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
