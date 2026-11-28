import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { unshareWithUser } from "@/server/repositories/shares";
import { isUuid } from "@/lib/ids";

export const DELETE = handler(async (req: NextRequest, ctx: RouteContext<"/api/routes/[id]/shares/users/[userId]">) => {
  assertSameOrigin(req);
  const { id, userId } = await ctx.params;
  if (!isUuid(id) || !isUuid(userId)) throw new HttpError(404, "not_found", "Not found");
  const me = await requireApiUser();
  await unshareWithUser(me.id, id, userId);
  return json({ ok: true });
});
