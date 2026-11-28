import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { collectionSchema } from "@/lib/validation/route";
import { deleteCollection, renameCollection } from "@/server/repositories/collections";
import { isUuid } from "@/lib/ids";

export const PATCH = handler(async (req: NextRequest, ctx: RouteContext<"/api/collections/[id]">) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Collection not found");
  const me = await requireApiUser();
  const { name, description } = await parseJson(req, collectionSchema);
  await renameCollection(me.id, id, name, description);
  return json({ ok: true });
});

/** Deletes the collection only; routes in it are kept. */
export const DELETE = handler(async (req: NextRequest, ctx: RouteContext<"/api/collections/[id]">) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Collection not found");
  const me = await requireApiUser();
  await deleteCollection(me.id, id);
  return json({ ok: true });
});
