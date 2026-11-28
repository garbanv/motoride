import type { NextRequest } from "next/server";
import { assertSameOrigin, handler, json, parseJson } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { collectionSchema } from "@/lib/validation/route";
import { createCollection, listCollections } from "@/server/repositories/collections";

export const GET = handler(async () => {
  const me = await requireApiUser();
  return json({ collections: await listCollections(me.id) });
});

export const POST = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const me = await requireApiUser();
  const { name, description } = await parseJson(req, collectionSchema);
  return json({ collection: await createCollection(me.id, name, description) }, 201);
});
