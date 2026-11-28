import "server-only";
import { sql } from "@/server/db/client";
import type { LngLat, WaypointType } from "@/lib/routing/types";

/**
 * Ride history: navigation sessions seen from the rider's side (what was ridden, how each waypoint
 * was completed, the engine's event log). The completion data doubles as the input for tuning the
 * engine's thresholds against real rides.
 */

export type RideStatus = "active" | "paused" | "completed" | "abandoned";

export type RideSummary = {
  id: string;
  routeId: string | null;
  routeName: string | null;
  status: RideStatus;
  startedAt: Date;
  endedAt: Date;
  /** Length of the recorded track (0 when nothing was recorded). */
  riddenM: number;
  /** Planned distance covered according to the engine. */
  progressM: number;
  stopsDone: number;
  stopsTotal: number;
  viasPassed: number;
  viasSkipped: number;
};

// A function, not a constant: building the fragment at import time would need DATABASE_URL during `next build`.
const summaryColumns = () => sql`
  s.id, s.route_id AS "routeId", r.name AS "routeName", s.status,
  s.started_at AS "startedAt", COALESCE(s.completed_at, s.last_position_at, s.updated_at) AS "endedAt",
  s.progress_m AS "progressM",
  COALESCE((SELECT SUM(ST_Length(ST_Force2D(c.track)::geography)) FROM navigation_track_chunks c WHERE c.session_id = s.id), 0)::float8 AS "riddenM",
  (SELECT count(*) FROM navigation_progress p JOIN waypoints w ON w.id = p.waypoint_id
     WHERE p.session_id = s.id AND w.type = 'STOP' AND p.status = 'completed')::int AS "stopsDone",
  (SELECT count(*) FROM waypoints w WHERE w.route_id = s.route_id AND w.type = 'STOP')::int AS "stopsTotal",
  (SELECT count(*) FROM navigation_progress p JOIN waypoints w ON w.id = p.waypoint_id
     WHERE p.session_id = s.id AND w.type = 'VIA' AND p.status = 'completed')::int AS "viasPassed",
  (SELECT count(*) FROM navigation_progress p JOIN waypoints w ON w.id = p.waypoint_id
     WHERE p.session_id = s.id AND w.type IN ('VIA','STOP') AND p.status = 'skipped')::int AS "viasSkipped"`;

export async function listRides(userId: string, limit = 50): Promise<RideSummary[]> {
  return sql<RideSummary[]>`
    SELECT ${summaryColumns()}
    FROM navigation_sessions s LEFT JOIN routes r ON r.id = s.route_id
    WHERE s.user_id = ${userId}
    ORDER BY s.started_at DESC
    LIMIT ${limit}`;
}

export type RideWaypoint = {
  id: string;
  position: number;
  type: WaypointType;
  name: string;
  lng: number;
  lat: number;
  status: "pending" | "active" | "reached" | "completed" | "skipped";
  completion: string | null;
  reachedAt: Date | null;
  completedAt: Date | null;
};

export type RideDetail = RideSummary & {
  routeVersion: number;
  currentRouteVersion: number | null;
  planned: LngLat[];
  track: LngLat[];
  waypoints: RideWaypoint[];
  eventLog: { t: number; e: string }[];
};

export async function getRide(userId: string, id: string): Promise<RideDetail | null> {
  const [s] = await sql<(RideSummary & { routeVersion: number; currentRouteVersion: number | null; planned: string | null; snapshot: { eventLog?: { t: number; e: string }[] } })[]>`
    SELECT ${summaryColumns()}, s.route_version AS "routeVersion", r.version AS "currentRouteVersion",
           ST_AsGeoJSON(r.geometry)::text AS planned, s.snapshot
    FROM navigation_sessions s LEFT JOIN routes r ON r.id = s.route_id
    WHERE s.id = ${id} AND s.user_id = ${userId}`;
  if (!s) return null;

  const [track, waypoints] = await Promise.all([
    sql<{ coords: string }[]>`
      SELECT ST_AsGeoJSON(ST_Force2D(track), 6)::text AS coords FROM navigation_track_chunks
      WHERE session_id = ${id} ORDER BY chunk_seq`,
    s.routeId
      ? sql<RideWaypoint[]>`
          SELECT w.id, w.sequence AS position, w.type, w.name, ST_X(w.location) AS lng, ST_Y(w.location) AS lat,
                 COALESCE(p.status, 'pending') AS status, p.completion, p.reached_at AS "reachedAt", p.completed_at AS "completedAt"
          FROM waypoints w LEFT JOIN navigation_progress p ON p.waypoint_id = w.id AND p.session_id = ${id}
          WHERE w.route_id = ${s.routeId}
          ORDER BY w.sequence`
      : Promise.resolve([] as RideWaypoint[]),
  ]);

  const line: LngLat[] = [];
  for (const c of track) {
    const pts = (JSON.parse(c.coords) as { coordinates: LngLat[] }).coordinates;
    // Each chunk repeats the previous chunk's last point; skip the duplicate.
    line.push(...(line.length ? pts.slice(1) : pts));
  }
  const { planned, snapshot, ...summary } = s;
  return {
    ...summary,
    planned: planned ? (JSON.parse(planned) as { coordinates: LngLat[] }).coordinates : [],
    track: line,
    waypoints,
    eventLog: Array.isArray(snapshot?.eventLog) ? snapshot.eventLog.slice(-300) : [],
  };
}

/** Track points with altitude and time, for GPX export. */
export async function getRideTrackPoints(userId: string, id: string) {
  const [s] = await sql<{ name: string | null; startedAt: Date }[]>`
    SELECT r.name, s.started_at AS "startedAt" FROM navigation_sessions s LEFT JOIN routes r ON r.id = s.route_id
    WHERE s.id = ${id} AND s.user_id = ${userId}`;
  if (!s) return null;
  const rows = await sql<{ lng: number; lat: number; ele: number; m: number }[]>`
    SELECT ST_X(d.geom) AS lng, ST_Y(d.geom) AS lat, ST_Z(d.geom) AS ele, ST_M(d.geom) AS m
    FROM navigation_track_chunks c, LATERAL ST_DumpPoints(c.track) d
    WHERE c.session_id = ${id}
    ORDER BY c.chunk_seq, d.path[1]`;
  const points = rows.filter((p, i) => i === 0 || p.m !== rows[i - 1]!.m);
  return { name: s.name, startedAt: s.startedAt, points };
}
