import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, json } from "@/server/http";
import { clearSessionCookie, invalidateSession, readSessionToken } from "@/server/auth/session";

export const POST = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const token = await readSessionToken();
  if (token) await invalidateSession(token);
  await clearSessionCookie();
  return json({ ok: true });
});
