import type { NextRequest } from "next/server";
import { assertSameOrigin, clientIp, handler, json, parseJson } from "@/server/http";
import { resetPasswordSchema } from "@/lib/validation/auth";
import { resetPassword } from "@/server/services/auth";
import { setSessionCookie } from "@/server/auth/session";

export const POST = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const { token, password } = await parseJson(req, resetPasswordSchema);
  const session = await resetPassword(token, password, {
    ip: clientIp(req),
    userAgent: req.headers.get("user-agent"),
  });
  await setSessionCookie(session.token, session.expiresAt);
  return json({ ok: true });
});
