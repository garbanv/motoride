import type { NextRequest } from "next/server";
import { handler, HttpError, json } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { collectionsForRoute } from "@/server/repositories/collections";
import { isUuid } from "@/lib/ids";

/** Which of my collections contain this route. */
export const GET = handler(async (_req: NextRequest, ctx: RouteContext<"/api/routes/[id]/collections">) => {
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Route not found");
  const me = await requireApiUser();
  return json({ collectionIds: (await collectionsForRoute(me.id, id)).map((c) => c.id) });
});
