import type { NextRequest } from "next/server";
import { handler, HttpError, json } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { getGeocoder } from "@/server/providers/geocoding";
import { memoryRateLimit } from "@/server/rate-limit-memory";

export const GET = handler(async (req: NextRequest) => {
  const me = await requireApiUser();
  memoryRateLimit(`georev:${me.id}`, 60, 60_000);
  const lng = Number(req.nextUrl.searchParams.get("lng")), lat = Number(req.nextUrl.searchParams.get("lat"));
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new HttpError(400, "bad_request", "lng and lat are required");
  }
  try {
    return json({ place: await getGeocoder().reverse(lng, lat) });
  } catch {
    return json({ place: null });
  }
});
