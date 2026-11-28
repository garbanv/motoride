import "server-only";
import { sql } from "@/server/db/client";
import { HttpError } from "@/server/http";

export type Collection = { id: string; name: string; description: string | null; routeCount: number };

export function listCollections(ownerId: string) {
  return sql<Collection[]>`
    SELECT c.id, c.name, c.description,
           (SELECT count(*)::int FROM collection_routes cr WHERE cr.collection_id = c.id) AS "routeCount"
    FROM collections c WHERE c.owner_id = ${ownerId} ORDER BY lower(c.name)`;
}

export async function createCollection(ownerId: string, name: string, description?: string | null) {
  try {
    const [row] = await sql<Collection[]>`
      INSERT INTO collections (owner_id, name, description) VALUES (${ownerId}, ${name}, ${description ?? null})
      RETURNING id, name, description, 0 AS "routeCount"`;
    return row!;
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw new HttpError(409, "conflict", "You already have a collection with that name", { name: "Already exists" });
    }
    throw err;
  }
}

export async function renameCollection(ownerId: string, id: string, name: string, description?: string | null) {
  const rows = await sql`UPDATE collections SET name = ${name}, description = ${description ?? null}
                         WHERE id = ${id} AND owner_id = ${ownerId} RETURNING id`;
  if (!rows.length) throw new HttpError(404, "not_found", "Collection not found");
}

export async function deleteCollection(ownerId: string, id: string) {
  const rows = await sql`DELETE FROM collections WHERE id = ${id} AND owner_id = ${ownerId} RETURNING id`;
  if (!rows.length) throw new HttpError(404, "not_found", "Collection not found");
}

/** Add any route the owner can see (own routes or other riders' visible ones, as bookmarks). */
export async function addToCollection(ownerId: string, collectionId: string, routeId: string) {
  const [ok] = await sql`
    SELECT 1 FROM collections c, routes r
    WHERE c.id = ${collectionId} AND c.owner_id = ${ownerId} AND r.id = ${routeId}
      AND (r.owner_id = ${ownerId} OR r.visibility IN ('public', 'unlisted')
           OR EXISTS (SELECT 1 FROM route_user_shares s WHERE s.route_id = r.id AND s.user_id = ${ownerId}))`;
  if (!ok) throw new HttpError(404, "not_found", "Collection or route not found");
  await sql`INSERT INTO collection_routes (collection_id, route_id) VALUES (${collectionId}, ${routeId}) ON CONFLICT DO NOTHING`;
}

export async function removeFromCollection(ownerId: string, collectionId: string, routeId: string) {
  await sql`
    DELETE FROM collection_routes cr USING collections c
    WHERE cr.collection_id = c.id AND c.id = ${collectionId} AND c.owner_id = ${ownerId} AND cr.route_id = ${routeId}`;
}

export function collectionsForRoute(ownerId: string, routeId: string) {
  return sql<{ id: string }[]>`
    SELECT c.id FROM collections c JOIN collection_routes cr ON cr.collection_id = c.id
    WHERE c.owner_id = ${ownerId} AND cr.route_id = ${routeId}`;
}
