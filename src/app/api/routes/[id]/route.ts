import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json, parseJson } from "@/server/http";
import { getCurrentUser, requireApiUser } from "@/server/auth/current-user";
import { routeDocumentSchema } from "@/lib/validation/route";
import { deleteRoute, getRouteDocument, replaceRoute } from "@/server/repositories/route-documents";
import { isUuid } from "@/lib/ids";

export const GET = handler(async (_req: NextRequest, ctx: RouteContext<"/api/routes/[id]">) => {
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Route not found");
  const me = await getCurrentUser();
  const route = await getRouteDocument(id, me?.id ?? null);
  if (!route) throw new HttpError(404, "not_found", "Route not found");
  return json({ route });
});

export const PUT = handler(async (req: NextRequest, ctx: RouteContext<"/api/routes/[id]">) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Route not found");
  const me = await requireApiUser();
  const doc = await parseJson(req, routeDocumentSchema);
  const version = await replaceRoute(me.id, id, doc);
  return json({ id, version });
});

export const DELETE = handler(async (req: NextRequest, ctx: RouteContext<"/api/routes/[id]">) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Route not found");
  const me = await requireApiUser();
  await deleteRoute(me.id, id);
  return json({ ok: true });
});
