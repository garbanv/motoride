import type { NextRequest } from "next/server";
import { handler, HttpError, json } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { getGeocoder } from "@/server/providers/geocoding";
import { memoryRateLimit } from "@/server/rate-limit-memory";

/** GET /api/geocode?q=…&lng=…&lat=… (results biased towards lng/lat, e.g. the map centre). */
export const GET = handler(async (req: NextRequest) => {
  const me = await requireApiUser();
  memoryRateLimit(`geo:${me.id}`, 60, 60_000);
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") ?? "").trim();
  if (q.length < 2 || q.length > 200) return json({ places: [] });
  const lng = Number(sp.get("lng")), lat = Number(sp.get("lat"));
  const near = Number.isFinite(lng) && Number.isFinite(lat) && sp.has("lng") ? { lng, lat } : undefined;
  try {
    return json({ places: await getGeocoder().search(q, { near, lang: sp.get("lang") ?? "en" }) });
  } catch {
    throw new HttpError(503, "geocoder_unavailable", "Place search is unavailable right now");
  }
});
