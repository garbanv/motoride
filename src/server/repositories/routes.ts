import "server-only";
import { sql } from "@/server/db/client";
import type { Visibility } from "@/lib/validation/profile";

export type RouteSummary = {
  id: string;
  name: string;
  description: string | null;
  visibility: Visibility;
  distanceMeters: number | null;
  durationSeconds: number | null;
  totalStopSeconds: number;
  viaCount: number;
  stopCount: number;
  startName: string | null;
  endName: string | null;
  /** Simplified [lng, lat][] for a lightweight sketch (no map tiles needed). */
  sketch: [number, number][] | null;
  ownerUsername: string;
  ownerDisplayName: string;
  updatedAt: Date;
};

// A function (not a constant) so importing this module never touches the DB client.
const SUMMARY_SELECT = () => sql`
  r.id, r.name, r.description, r.visibility,
  r.distance_meters AS "distanceMeters",
  r.estimated_duration_seconds AS "durationSeconds",
  r.total_stop_seconds AS "totalStopSeconds",
  r.updated_at AS "updatedAt",
  u.username::text AS "ownerUsername",
  u.display_name AS "ownerDisplayName",
  (SELECT count(*)::int FROM waypoints w WHERE w.route_id = r.id AND w.type = 'VIA')  AS "viaCount",
  (SELECT count(*)::int FROM waypoints w WHERE w.route_id = r.id AND w.type = 'STOP') AS "stopCount",
  (SELECT w.name FROM waypoints w WHERE w.route_id = r.id AND w.type = 'START') AS "startName",
  (SELECT w.name FROM waypoints w WHERE w.route_id = r.id AND w.type = 'DESTINATION') AS "endName",
  (ST_AsGeoJSON(ST_SimplifyPreserveTopology(r.geometry, 0.002), 5)::jsonb -> 'coordinates') AS sketch`;

/**
 * The caller's routes. With `collectionId`, lists that collection instead — which may include
 * bookmarked routes by other riders, as long as they are still visible to the caller.
 */
export async function listOwnRoutes(
  userId: string,
  opts: { limit?: number; archived?: boolean; q?: string; collectionId?: string } = {},
): Promise<RouteSummary[]> {
  const q = opts.q?.trim();
  return sql<RouteSummary[]>`
    SELECT ${SUMMARY_SELECT()}
    FROM routes r JOIN users u ON u.id = r.owner_id
    WHERE ${
      opts.collectionId
        ? sql`EXISTS (SELECT 1 FROM collection_routes cr JOIN collections c ON c.id = cr.collection_id
                      WHERE cr.route_id = r.id AND c.id = ${opts.collectionId} AND c.owner_id = ${userId})
              AND (r.owner_id = ${userId} OR r.visibility IN ('public', 'unlisted'))`
        : sql`r.owner_id = ${userId}`
    }
      ${opts.archived ? sql`AND r.archived_at IS NOT NULL` : sql`AND r.archived_at IS NULL`}
      ${
        q
          ? sql`AND (r.search @@ websearch_to_tsquery('simple', ${q}) OR r.name ILIKE ${"%" + q.replace(/[%_\\]/g, "\\$&") + "%"}
                     OR EXISTS (SELECT 1 FROM waypoints w WHERE w.route_id = r.id AND w.name ILIKE ${"%" + q.replace(/[%_\\]/g, "\\$&") + "%"}))`
          : sql``
      }
    ORDER BY r.updated_at DESC
    LIMIT ${opts.limit ?? 50}`;
}

/** Recent public routes by other riders (dashboard "from the community"). */
export async function listRecentPublicRoutes(excludeUserId: string | null, limit = 6): Promise<RouteSummary[]> {
  return sql<RouteSummary[]>`
    SELECT ${SUMMARY_SELECT()}
    FROM routes r JOIN users u ON u.id = r.owner_id
    WHERE r.visibility = 'public' AND r.archived_at IS NULL
      ${excludeUserId ? sql`AND r.owner_id <> ${excludeUserId}` : sql``}
    ORDER BY r.updated_at DESC
    LIMIT ${limit}`;
}

export async function getOwnRouteStats(userId: string) {
  const [row] = await sql<{ routes: number; totalMeters: number; stops: number; archived: number }[]>`
    SELECT count(*)::int AS routes,
           (SELECT count(*)::int FROM routes a WHERE a.owner_id = ${userId} AND a.archived_at IS NOT NULL) AS archived,
           coalesce(sum(distance_meters), 0)::int AS "totalMeters",
           (SELECT count(*)::int FROM waypoints w JOIN routes r2 ON r2.id = w.route_id
             WHERE r2.owner_id = ${userId} AND r2.archived_at IS NULL AND w.type = 'STOP') AS stops
    FROM routes WHERE owner_id = ${userId} AND archived_at IS NULL`;
  return row!;
}

export type RouteDetail = RouteSummary & {
  ownerId: string;
  createdAt: Date;
  waypoints: {
    id: string;
    sequence: number;
    type: "START" | "VIA" | "STOP" | "DESTINATION";
    name: string | null;
    category: string | null;
    notes: string | null;
    stopSeconds: number | null;
    offsetM: number | null;
  }[];
};

/** Visibility-checked read: owner, public, unlisted (by id) or shared with the viewer. */
export async function getRouteForViewer(routeId: string, viewerId: string | null): Promise<RouteDetail | null> {
  const [route] = await sql<(RouteSummary & { ownerId: string; createdAt: Date })[]>`
    SELECT ${SUMMARY_SELECT()}, r.owner_id AS "ownerId", r.created_at AS "createdAt"
    FROM routes r JOIN users u ON u.id = r.owner_id
    WHERE r.id = ${routeId}
      AND (
        r.visibility IN ('public', 'unlisted')
        ${viewerId ? sql`OR r.owner_id = ${viewerId}
          OR EXISTS (SELECT 1 FROM route_user_shares s WHERE s.route_id = r.id AND s.user_id = ${viewerId})` : sql``}
      )`;
  if (!route) return null;
  const waypoints = await sql<RouteDetail["waypoints"]>`
    SELECT id, sequence, type, name, category, notes,
           estimated_stop_duration_seconds AS "stopSeconds", route_offset_m AS "offsetM"
    FROM waypoints WHERE route_id = ${routeId} ORDER BY sequence`;
  return { ...route, waypoints };
}

// ───────────── discovery ─────────────

export type ExploreQuery = {
  q?: string;
  near?: { lng: number; lat: number; radiusKm: number } | null;
  bbox?: [number, number, number, number] | null;
  minKm?: number | null;
  maxKm?: number | null;
  sort?: "recent" | "nearest" | "shortest" | "longest";
  limit?: number;
  offset?: number;
  excludeOwnerId?: string | null;
};

export type ExploreResult = RouteSummary & { distanceFromMeM: number | null; startPoint: [number, number] | null };

/** Public route discovery (PostGIS: start within radius, intersecting the map view, length range). */
export async function explorePublicRoutes(o: ExploreQuery): Promise<ExploreResult[]> {
  const q = o.q?.trim();
  const like = q ? "%" + q.replace(/[%_\\]/g, "\\$&") + "%" : null;
  const me = o.near ? sql`ST_SetSRID(ST_MakePoint(${o.near.lng}, ${o.near.lat}), 4326)::geography` : null;
  const order =
    o.sort === "nearest" && me
      ? sql`ORDER BY ST_Distance(r.start_point::geography, ${me}) ASC`
      : o.sort === "shortest"
        ? sql`ORDER BY r.distance_meters ASC NULLS LAST`
        : o.sort === "longest"
          ? sql`ORDER BY r.distance_meters DESC NULLS LAST`
          : sql`ORDER BY r.updated_at DESC`;
  return sql<ExploreResult[]>`
    SELECT ${SUMMARY_SELECT()},
           ${me ? sql`round(ST_Distance(r.start_point::geography, ${me}))::int` : sql`NULL::int`} AS "distanceFromMeM",
           CASE WHEN r.start_point IS NULL THEN NULL ELSE jsonb_build_array(ST_X(r.start_point), ST_Y(r.start_point)) END AS "startPoint"
    FROM routes r JOIN users u ON u.id = r.owner_id
    WHERE r.visibility = 'public' AND r.archived_at IS NULL AND r.geometry IS NOT NULL
      ${o.excludeOwnerId ? sql`AND r.owner_id <> ${o.excludeOwnerId}` : sql``}
      ${
        q
          ? sql`AND (r.search @@ websearch_to_tsquery('simple', ${q}) OR r.name ILIKE ${like}
                     OR EXISTS (SELECT 1 FROM waypoints w WHERE w.route_id = r.id AND w.name ILIKE ${like}))`
          : sql``
      }
      ${me ? sql`AND ST_DWithin(r.start_point::geography, ${me}, ${o.near!.radiusKm * 1000})` : sql``}
      ${o.bbox ? sql`AND r.geometry && ST_MakeEnvelope(${o.bbox[0]}, ${o.bbox[1]}, ${o.bbox[2]}, ${o.bbox[3]}, 4326)` : sql``}
      ${o.minKm != null ? sql`AND r.distance_meters >= ${o.minKm * 1000}` : sql``}
      ${o.maxKm != null ? sql`AND r.distance_meters <= ${o.maxKm * 1000}` : sql``}
    ${order}
    LIMIT ${Math.min(o.limit ?? 24, 60)} OFFSET ${o.offset ?? 0}`;
}

/** Routes other riders shared with me by name. */
export async function listSharedWithMe(userId: string, limit = 12): Promise<RouteSummary[]> {
  return sql<RouteSummary[]>`
    SELECT ${SUMMARY_SELECT()}
    FROM route_user_shares s JOIN routes r ON r.id = s.route_id JOIN users u ON u.id = r.owner_id
    WHERE s.user_id = ${userId} AND r.archived_at IS NULL
    ORDER BY s.created_at DESC LIMIT ${limit}`;
}

export type PublicProfile = {
  id: string;
  username: string;
  displayName: string;
  bio: string | null;
  avatarKey: string | null;
  createdAt: Date;
  publicRoutes: number;
  totalMeters: number;
};

/** A rider's public profile (null when private, unless the viewer is that rider). */
export async function getPublicProfile(username: string, viewerId: string | null): Promise<PublicProfile | null> {
  const [p] = await sql<(PublicProfile & { visibility: string })[]>`
    SELECT u.id, u.username::text AS username, u.display_name AS "displayName", u.bio, u.avatar_key AS "avatarKey",
           u.created_at AS "createdAt", u.profile_visibility AS visibility,
           (SELECT count(*)::int FROM routes r WHERE r.owner_id = u.id AND r.visibility = 'public' AND r.archived_at IS NULL) AS "publicRoutes",
           (SELECT coalesce(sum(distance_meters), 0)::int FROM routes r WHERE r.owner_id = u.id AND r.visibility = 'public' AND r.archived_at IS NULL) AS "totalMeters"
    FROM users u WHERE u.username = ${username}`;
  if (!p) return null;
  if (p.visibility === "private" && p.id !== viewerId) return null;
  return p;
}

export async function listPublicRoutesBy(ownerId: string, limit = 50): Promise<RouteSummary[]> {
  return sql<RouteSummary[]>`
    SELECT ${SUMMARY_SELECT()} FROM routes r JOIN users u ON u.id = r.owner_id
    WHERE r.owner_id = ${ownerId} AND r.visibility = 'public' AND r.archived_at IS NULL
    ORDER BY r.updated_at DESC LIMIT ${limit}`;
}
