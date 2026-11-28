import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, handler, HttpError, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { setArchived } from "@/server/repositories/route-documents";
import { isUuid } from "@/lib/ids";

export const POST = handler(async (req: NextRequest, ctx: RouteContext<"/api/routes/[id]/archive">) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Route not found");
  const me = await requireApiUser();
  const { archived } = await parseJson(req, z.object({ archived: z.boolean() }));
  await setArchived(me.id, id, archived);
  return json({ archived });
});
