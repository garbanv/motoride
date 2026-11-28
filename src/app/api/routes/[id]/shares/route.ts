import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { createShareSchema } from "@/lib/validation/share";
import { createShareLink, listShareLinks, listUserShares } from "@/server/repositories/shares";
import { isUuid } from "@/lib/ids";

type Ctx = RouteContext<"/api/routes/[id]/shares">;

/** Owner's sharing overview: active links + riders it's shared with. */
export const GET = handler(async (_req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Route not found");
  const me = await requireApiUser();
  const [links, users] = await Promise.all([listShareLinks(me.id, id), listUserShares(me.id, id)]);
  return json({ links, users });
});

export const POST = handler(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Route not found");
  const me = await requireApiUser();
  const input = await parseJson(req, createShareSchema);
  return json({ link: await createShareLink(me.id, id, input) }, 201);
});
