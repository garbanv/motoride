import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { navigationSyncSchema } from "@/lib/validation/navigation";
import { getNavigationSession, upsertNavigationSession } from "@/server/repositories/navigation";
import { isUuid } from "@/lib/ids";

/** Idempotent snapshot upsert from the riding device (ordered by clientSeq). */
export const PUT = handler(async (req: NextRequest, ctx: RouteContext<"/api/navigation/sessions/[id]">) => {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Session not found");
  const me = await requireApiUser();
  const input = await parseJson(req, navigationSyncSchema);
  const result = await upsertNavigationSession(me.id, id, input);
  if (result === "forbidden") throw new HttpError(404, "not_found", "Session not found");
  return json({ ok: true, result });
});

export const GET = handler(async (_req: NextRequest, ctx: RouteContext<"/api/navigation/sessions/[id]">) => {
  const { id } = await ctx.params;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Session not found");
  const me = await requireApiUser();
  const session = await getNavigationSession(me.id, id);
  if (!session) throw new HttpError(404, "not_found", "Session not found");
  return json({ session });
});
