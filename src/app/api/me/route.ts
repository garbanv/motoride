import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, HttpError, json, parseJson } from "@/server/http";
import { requireApiUser, toCurrentUser } from "@/server/auth/current-user";
import { updateProfileSchema } from "@/lib/validation/profile";
import { findUserByUsername, updateUserProfile } from "@/server/repositories/users";

export const GET = handler(async () => {
  const user = await requireApiUser();
  return json({ user });
});

export const PATCH = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const me = await requireApiUser();
  const input = await parseJson(req, updateProfileSchema);
  if (input.username && input.username.toLowerCase() !== me.username.toLowerCase()) {
    if (await findUserByUsername(input.username)) {
      throw new HttpError(409, "conflict", "This username is taken", { username: "This username is taken" });
    }
  }
  const updated = await updateUserProfile(me.id, input);
  return json({ user: toCurrentUser(updated) });
});
