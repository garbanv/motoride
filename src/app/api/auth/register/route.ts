import type { NextRequest } from "next/server";
import { assertSameOrigin, clientIp, handler, json, parseJson } from "@/server/http";
import { registerSchema } from "@/lib/validation/auth";
import { register } from "@/server/services/auth";
import { setSessionCookie } from "@/server/auth/session";
import { toCurrentUser } from "@/server/auth/current-user";

export const POST = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const input = await parseJson(req, registerSchema);
  const { user, session } = await register(input, {
    ip: clientIp(req),
    userAgent: req.headers.get("user-agent"),
  });
  await setSessionCookie(session.token, session.expiresAt);
  return json({ user: toCurrentUser(user) }, 201);
});
