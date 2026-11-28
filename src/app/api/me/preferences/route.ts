import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { updatePreferencesSchema } from "@/lib/validation/profile";
import { getPreferences, updatePreferences } from "@/server/repositories/users";

export const GET = handler(async () => {
  const me = await requireApiUser();
  return json({ preferences: await getPreferences(me.id) });
});

export const PATCH = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const me = await requireApiUser();
  const input = await parseJson(req, updatePreferencesSchema);
  return json({ preferences: await updatePreferences(me.id, input) });
});
