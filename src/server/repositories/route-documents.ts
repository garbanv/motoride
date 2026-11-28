import "server-only";
import { sql, type TransactionSql } from "@/server/db/client";
import { HttpError } from "@/server/http";
import type { ComputedLeg, ElevationProfile, LngLat, Maneuver, RoutingOptions, StopCategory, WaypointType } from "@/lib/routing/types";
import type { RouteDocumentInput } from "@/lib/validation/route";
import type { Visibility } from "@/lib/validation/profile";

/** Full route as needed by the builder, details page, GPX export and (later) navigation. */
export type RouteDocument = {
  id: string;
  ownerId: string;
  ownerUsername: string;
  ownerDisplayName: string;
  name: string;
  description: string | null;
  visibility: Visibility;
  routingOptions: RoutingOptions;
  distanceM: number | null;
  durationS: number | null;
  totalStopS: number;
  elevation: ElevationProfile | null;
  provider: string | null;
  version: number;
  archivedAt: Date | null;
  sourceRouteId: string | null;
  createdAt: Date;
  updatedAt: Date;
  waypoints: {
    id: string;
    sequence: number;
    type: WaypointType;
    name: string;
    description: string | null;
    category: StopCategory | null;
    lng: number;
    lat: number;
    snapped: LngLat | null;
    offsetM: number | null;
    stopDurationS: number | null;
    notes: string | null;
    metadata: Record<string, unknown>;
  }[];
  legs: (ComputedLeg & { fromWaypointId: string; toWaypointId: string })[];
  geometry: LngLat[];
};

function geojsonLine(coords: LngLat[]) {
  return JSON.stringify({ type: "LineString", coordinates: coords });
}

/** Concatenate leg geometries without duplicating the shared boundary points. */
export function joinLegs(legs: { geometry: LngLat[] }[]): LngLat[] {
  const out: LngLat[] = [];
  legs.forEach((l, i) => out.push(...(i === 0 ? l.geometry : l.geometry.slice(1))));
  return out;
}

async function writeChildren(tx: TransactionSql, routeId: string, doc: RouteDocumentInput) {
  await tx`DELETE FROM route_legs WHERE route_id = ${routeId}`;
  await tx`DELETE FROM waypoints WHERE route_id = ${routeId}`;

  const offsets = [0];
  for (const l of doc.computed.legs) offsets.push(offsets.at(-1)! + l.distanceM);

  const ids: string[] = [];
  for (const [i, w] of doc.waypoints.entries()) {
    const isStop = w.type === "STOP";
    const [snapLng, snapLat] = doc.computed.snapped[i]!;
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO waypoints (route_id, sequence, type, name, description, category, location, snapped_location,
                             route_offset_m, estimated_stop_duration_seconds, notes, metadata)
      VALUES (${routeId}, ${i}, ${w.type}, ${w.name || null}, ${w.description || null},
              ${isStop ? (w.category ?? null) : null},
              ST_SetSRID(ST_MakePoint(${w.lng}, ${w.lat}), 4326),
              ST_SetSRID(ST_MakePoint(${snapLng}, ${snapLat}), 4326),
              ${offsets[i]!}, ${isStop ? (w.stopDurationS ?? null) : null}, ${w.notes || null},
              ${tx.json((w.metadata ?? {}) as Parameters<typeof tx.json>[0])})
      RETURNING id`;
    ids.push(row!.id);
  }

  for (const [i, l] of doc.computed.legs.entries()) {
    await tx`
      INSERT INTO route_legs (route_id, leg_index, from_waypoint_id, to_waypoint_id, distance_meters, duration_seconds, geometry, maneuvers)
      VALUES (${routeId}, ${i}, ${ids[i]!}, ${ids[i + 1]!}, ${l.distanceM}, ${l.durationS},
              ST_SetSRID(ST_GeomFromGeoJSON(${geojsonLine(l.geometry)}), 4326),
              ${tx.json(l.maneuvers as unknown as Parameters<typeof tx.json>[0])})`;
  }
}

function routeColumns(doc: RouteDocumentInput) {
  const legs = doc.computed.legs;
  const geometry = joinLegs(legs);
  const totalStop = doc.waypoints.reduce((s, w) => s + (w.type === "STOP" ? (w.stopDurationS ?? 0) : 0), 0);
  const elev = doc.computed.elevation ?? null;
  return {
    geometry: geojsonLine(geometry),
    distance: legs.reduce((s, l) => s + l.distanceM, 0),
    duration: legs.reduce((s, l) => s + l.durationS, 0),
    totalStop,
    elev,
  };
}

export async function createRoute(ownerId: string, doc: RouteDocumentInput, sourceRouteId?: string | null): Promise<string> {
  return sql.begin(async (tx) => {
    const c = routeColumns(doc);
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO routes (owner_id, name, description, visibility, geometry, distance_meters, estimated_duration_seconds,
                          total_stop_seconds, elevation_gain_m, elevation_loss_m, elevation_profile,
                          routing_provider, routing_options, computed_at, source_route_id)
      VALUES (${ownerId}, ${doc.name}, ${doc.description || null}, ${doc.visibility},
              ST_SetSRID(ST_GeomFromGeoJSON(${c.geometry}), 4326), ${c.distance}, ${c.duration}, ${c.totalStop},
              ${c.elev?.gainM ?? null}, ${c.elev?.lossM ?? null}, ${c.elev ? tx.json(c.elev) : null},
              ${doc.computed.provider}, ${tx.json(doc.routingOptions)}, now(), ${sourceRouteId ?? null})
      RETURNING id`;
    await writeChildren(tx, row!.id, doc);
    return row!.id;
  });
}

/** Replace a route the caller owns. `doc.version` must match (optimistic concurrency). */
export async function replaceRoute(ownerId: string, routeId: string, doc: RouteDocumentInput): Promise<number> {
  return sql.begin(async (tx) => {
    const c = routeColumns(doc);
    const [row] = await tx<{ version: number }[]>`
      UPDATE routes SET
        name = ${doc.name}, description = ${doc.description || null}, visibility = ${doc.visibility},
        geometry = ST_SetSRID(ST_GeomFromGeoJSON(${c.geometry}), 4326),
        distance_meters = ${c.distance}, estimated_duration_seconds = ${c.duration}, total_stop_seconds = ${c.totalStop},
        elevation_gain_m = ${c.elev?.gainM ?? null}, elevation_loss_m = ${c.elev?.lossM ?? null},
        elevation_profile = ${c.elev ? tx.json(c.elev) : null},
        routing_provider = ${doc.computed.provider}, routing_options = ${tx.json(doc.routingOptions)},
        computed_at = now(), version = version + 1
      WHERE id = ${routeId} AND owner_id = ${ownerId}
        ${doc.version ? tx`AND version = ${doc.version}` : tx``}
      RETURNING version`;
    if (!row) {
      const [exists] = await tx`SELECT version FROM routes WHERE id = ${routeId} AND owner_id = ${ownerId}`;
      if (!exists) throw new HttpError(404, "not_found", "Route not found");
      throw new HttpError(409, "version_conflict", "This route was changed elsewhere. Reload to see the latest version.");
    }
    await writeChildren(tx, routeId, doc);
    return row.version;
  });
}

/**
 * Load a route if the viewer may see it: owner, public/unlisted, or shared with them.
 * Pass `ownerOnly` for edit flows.
 */
export async function getRouteDocument(
  routeId: string,
  viewerId: string | null,
  opts: { ownerOnly?: boolean } = {},
): Promise<RouteDocument | null> {
  const [r] = await sql<(Omit<RouteDocument, "waypoints" | "legs" | "geometry"> & { geometry: { coordinates: LngLat[] } | null })[]>`
    SELECT r.id, r.owner_id AS "ownerId", u.username::text AS "ownerUsername", u.display_name AS "ownerDisplayName",
           r.name, r.description, r.visibility, r.routing_options AS "routingOptions",
           r.distance_meters AS "distanceM", r.estimated_duration_seconds AS "durationS",
           r.total_stop_seconds AS "totalStopS", r.elevation_profile AS elevation,
           r.routing_provider AS provider, r.version, r.archived_at AS "archivedAt",
           r.source_route_id AS "sourceRouteId", r.created_at AS "createdAt", r.updated_at AS "updatedAt",
           ST_AsGeoJSON(r.geometry, 6)::jsonb AS geometry
    FROM routes r JOIN users u ON u.id = r.owner_id
    WHERE r.id = ${routeId}
      AND ${
        opts.ownerOnly
          ? sql`r.owner_id = ${viewerId}`
          : sql`(r.visibility IN ('public', 'unlisted')
                 ${viewerId ? sql`OR r.owner_id = ${viewerId}
                   OR EXISTS (SELECT 1 FROM route_user_shares s WHERE s.route_id = r.id AND s.user_id = ${viewerId})` : sql``})`
      }`;
  if (!r) return null;

  const waypoints = await sql<RouteDocument["waypoints"]>`
    SELECT id, sequence, type, coalesce(name, '') AS name, description, category,
           ST_X(location) AS lng, ST_Y(location) AS lat,
           CASE WHEN snapped_location IS NULL THEN NULL
                ELSE jsonb_build_array(ST_X(snapped_location), ST_Y(snapped_location)) END AS snapped,
           route_offset_m AS "offsetM", estimated_stop_duration_seconds AS "stopDurationS", notes, metadata
    FROM waypoints WHERE route_id = ${routeId} ORDER BY sequence`;

  const legs = await sql<(Omit<RouteDocument["legs"][number], "geometry"> & { geometry: { coordinates: LngLat[] } })[]>`
    SELECT from_waypoint_id AS "fromWaypointId", to_waypoint_id AS "toWaypointId",
           distance_meters AS "distanceM", duration_seconds AS "durationS",
           ST_AsGeoJSON(geometry, 6)::jsonb AS geometry, maneuvers
    FROM route_legs WHERE route_id = ${routeId} ORDER BY leg_index`;

  return {
    ...r,
    geometry: r.geometry?.coordinates ?? [],
    waypoints,
    legs: legs.map((l) => ({ ...l, geometry: l.geometry.coordinates, maneuvers: l.maneuvers as Maneuver[] })),
  };
}

export async function deleteRoute(ownerId: string, routeId: string) {
  const rows = await sql`DELETE FROM routes WHERE id = ${routeId} AND owner_id = ${ownerId} RETURNING id`;
  if (!rows.length) throw new HttpError(404, "not_found", "Route not found");
}

export async function setArchived(ownerId: string, routeId: string, archived: boolean) {
  const rows = await sql`
    UPDATE routes SET archived_at = ${archived ? sql`now()` : null}
    WHERE id = ${routeId} AND owner_id = ${ownerId} RETURNING id`;
  if (!rows.length) throw new HttpError(404, "not_found", "Route not found");
}

/** Copy a route the caller can see into their own account (private). The original is untouched. */
export async function duplicateRoute(callerId: string, routeId: string): Promise<string> {
  const src = await getRouteDocument(routeId, callerId);
  if (!src) throw new HttpError(404, "not_found", "Route not found");
  return copyRouteDocument(callerId, src);
}

/** Copy an already-authorised route document into the caller's account as a new private route. */
export async function copyRouteDocument(callerId: string, src: RouteDocument): Promise<string> {
  if (src.legs.length !== src.waypoints.length - 1) {
    throw new HttpError(422, "needs_recalculation", "This route has no road geometry yet; open it in the planner and save it first.");
  }
  const own = src.ownerId === callerId;
  return createRoute(
    callerId,
    {
      name: (own ? `${src.name} (copy)` : src.name).slice(0, 120),
      description: src.description,
      visibility: "private",
      routingOptions: src.routingOptions,
      waypoints: src.waypoints.map((w) => ({
        type: w.type,
        lng: w.lng,
        lat: w.lat,
        name: w.name,
        description: w.description,
        category: w.category,
        stopDurationS: w.stopDurationS,
        notes: w.notes,
        metadata: w.metadata,
      })),
      computed: {
        provider: src.provider ?? "unknown",
        legs: src.legs.map(({ distanceM, durationS, geometry, maneuvers }) => ({ distanceM, durationS, geometry, maneuvers })),
        snapped: src.waypoints.map((w) => w.snapped ?? [w.lng, w.lat]),
        elevation: src.elevation,
      },
    },
    src.id,
  );
}
