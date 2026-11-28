import type { NextRequest } from "next/server";
import { assertSameOrigin, clientIp, handler, json, parseJson } from "@/server/http";
import { loginSchema } from "@/lib/validation/auth";
import { login } from "@/server/services/auth";
import { setSessionCookie } from "@/server/auth/session";

export const POST = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const input = await parseJson(req, loginSchema);
  const { session } = await login(input, { ip: clientIp(req), userAgent: req.headers.get("user-agent") });
  await setSessionCookie(session.token, session.expiresAt);
  return json({ ok: true });
});
