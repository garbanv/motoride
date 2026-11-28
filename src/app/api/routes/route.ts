import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { routeDocumentSchema, routeListQuerySchema } from "@/lib/validation/route";
import { createRoute } from "@/server/repositories/route-documents";
import { listOwnRoutes } from "@/server/repositories/routes";

export const GET = handler(async (req: NextRequest) => {
  const me = await requireApiUser();
  const parsed = routeListQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) throw new HttpError(400, "bad_request", "Invalid filters");
  const { q, archived, collection } = parsed.data;
  return json({ routes: await listOwnRoutes(me.id, { q, archived: archived === "true", collectionId: collection }) });
});

export const POST = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const me = await requireApiUser();
  const doc = await parseJson(req, routeDocumentSchema);
  const id = await createRoute(me.id, doc);
  return json({ id, version: 1 }, 201);
});
