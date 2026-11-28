import type { NextRequest } from "next/server";
import { assertSameOrigin, clientIp, handler, json, parseJson } from "@/server/http";
import { forgotPasswordSchema } from "@/lib/validation/auth";
import { requestPasswordReset } from "@/server/services/auth";

export const POST = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const { email } = await parseJson(req, forgotPasswordSchema);
  await requestPasswordReset(email, { ip: clientIp(req), userAgent: req.headers.get("user-agent") });
  // Same response whether or not the account exists.
  return json({ ok: true });
});
