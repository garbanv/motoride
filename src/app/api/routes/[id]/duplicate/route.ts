import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { duplicateRoute } from "@/server/repositories/route-documents";
import { isUuid } from "@/lib/ids";

/** Copy a visible route (own or another rider's) into the caller's account. */
export const POST = handler(async (req: NextRequest, ctx: RouteContext<"/api/routes/[id]/duplicate">) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Route not found");
  const me = await requireApiUser();
  return json({ id: await duplicateRoute(me.id, id) }, 201);
});
