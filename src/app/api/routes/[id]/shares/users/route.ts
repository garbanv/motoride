import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { shareWithUserSchema } from "@/lib/validation/share";
import { shareWithUser } from "@/server/repositories/shares";
import { memoryRateLimit } from "@/server/rate-limit-memory";
import { isUuid } from "@/lib/ids";

export const POST = handler(async (req: NextRequest, ctx: RouteContext<"/api/routes/[id]/shares/users">) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Route not found");
  const me = await requireApiUser();
  memoryRateLimit(`share-user:${me.id}`, 30, 60_000); // limits username probing
  const { username } = await parseJson(req, shareWithUserSchema);
  return json({ user: await shareWithUser(me.id, id, username) }, 201);
});
