import type { NextRequest } from "next/server";
import { handler, HttpError, json } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { exploreQuerySchema } from "@/lib/validation/share";
import { explorePublicRoutes } from "@/server/repositories/routes";

/** GET /api/explore?q=&lng=&lat=&radiusKm=&bbox=w,s,e,n&minKm=&maxKm=&sort=&offset= */
export const GET = handler(async (req: NextRequest) => {
  await requireApiUser();
  const p = exploreQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!p.success) throw new HttpError(400, "bad_request", "Invalid filters");
  const { lng, lat, radiusKm, ...rest } = p.data;
  const near = lng != null && lat != null ? { lng, lat, radiusKm: radiusKm ?? 100 } : null;
  return json({ routes: await explorePublicRoutes({ ...rest, near }) });
});
