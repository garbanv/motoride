import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { resolveShareToken } from "@/server/repositories/shares";
import { copyRouteDocument } from "@/server/repositories/route-documents";

/** Copy a shared route into the caller's account (if the link allows copying). Original untouched. */
export const POST = handler(async (req: NextRequest, ctx: RouteContext<"/api/shared/[token]/copy">) => {
  assertSameOrigin(req);
  const me = await requireApiUser();
  const { token } = await ctx.params;
  const res = await resolveShareToken(token);
  if (!res) throw new HttpError(404, "not_found", "This link is invalid, expired or was revoked");
  if (!res.allowCopy && res.route.ownerId !== me.id) throw new HttpError(403, "copy_not_allowed", "The owner didn't allow copies of this route");
  return json({ id: await copyRouteDocument(me.id, res.route) }, 201);
});
