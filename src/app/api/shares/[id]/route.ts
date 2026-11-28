import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { revokeShareLink } from "@/server/repositories/shares";
import { isUuid } from "@/lib/ids";

/** Revoke a share link (it stops working immediately). */
export const DELETE = handler(async (req: NextRequest, ctx: RouteContext<"/api/shares/[id]">) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Share link not found");
  const me = await requireApiUser();
  await revokeShareLink(me.id, id);
  return json({ ok: true });
});
