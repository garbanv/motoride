import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { changePasswordSchema } from "@/lib/validation/auth";
import { changePassword } from "@/server/services/auth";
import { readSessionToken } from "@/server/auth/session";

/** Change password; signs out every other device. */
export const POST = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const me = await requireApiUser();
  const { currentPassword, newPassword } = await parseJson(req, changePasswordSchema);
  await changePassword(me.id, currentPassword, newPassword, (await readSessionToken())!);
  return json({ ok: true });
});
