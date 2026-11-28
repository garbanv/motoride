import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { addToCollection, removeFromCollection } from "@/server/repositories/collections";
import { isUuid } from "@/lib/ids";

type Ctx = RouteContext<"/api/collections/[id]/routes/[routeId]">;

export const PUT = handler(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  const { id, routeId } = await ctx.params;
  if (!isUuid(id) || !isUuid(routeId)) throw new HttpError(404, "not_found", "Not found");
  const me = await requireApiUser();
  await addToCollection(me.id, id, routeId);
  return json({ ok: true });
});

export const DELETE = handler(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  const { id, routeId } = await ctx.params;
  if (!isUuid(id) || !isUuid(routeId)) throw new HttpError(404, "not_found", "Not found");
  const me = await requireApiUser();
  await removeFromCollection(me.id, id, routeId);
  return json({ ok: true });
});
