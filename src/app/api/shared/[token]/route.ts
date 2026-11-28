import type { NextRequest } from "next/server";
import { handler, HttpError, json } from "@/server/http";
import { resolveShareToken } from "@/server/repositories/shares";
import { memoryRateLimit } from "@/server/rate-limit-memory";
import { clientIp } from "@/server/http";

/** Read a shared route by link token. No sign-in needed to view. */
export const GET = handler(async (req: NextRequest, ctx: RouteContext<"/api/shared/[token]">) => {
  memoryRateLimit(`shared:${clientIp(req) ?? "unknown"}`, 120, 60_000); // token guessing
  const { token } = await ctx.params;
  const res = await resolveShareToken(token);
  if (!res) throw new HttpError(404, "not_found", "This link is invalid, expired or was revoked");
  const { ownerId: _o, ...route } = res.route;
  void _o;
  return json({ route, allowCopy: res.allowCopy });
});
