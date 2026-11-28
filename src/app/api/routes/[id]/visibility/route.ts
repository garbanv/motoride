import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { visibilitySchema } from "@/lib/validation/share";
import { setVisibility } from "@/server/repositories/shares";
import { isUuid } from "@/lib/ids";

export const PATCH = handler(async (req: NextRequest, ctx: RouteContext<"/api/routes/[id]/visibility">) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Route not found");
  const me = await requireApiUser();
  const { visibility } = await parseJson(req, visibilitySchema);
  await setVisibility(me.id, id, visibility);
  return json({ visibility });
});
