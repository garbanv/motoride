import "server-only";
import { sql } from "@/server/db/client";
import type { NavigationSyncInput } from "@/lib/validation/navigation";

/**
 * Upsert a navigation session snapshot from a device. Writes are idempotent and ordered by
 * client_seq: stale or replayed snapshots are ignored. The device is the source of truth.
 */
export async function upsertNavigationSession(userId: string, id: string, input: NavigationSyncInput): Promise<"stored" | "stale" | "forbidden"> {
  return sql.begin(async (tx) => {
    const [existing] = await tx<{ userId: string; clientSeq: number }[]>`
      SELECT user_id AS "userId", client_seq AS "clientSeq" FROM navigation_sessions WHERE id = ${id} FOR UPDATE`;
    if (existing && existing.userId !== userId) return "forbidden";
    if (existing && existing.clientSeq >= input.clientSeq) return "stale";

    // Only one active session per device: a new ride on this device ends any previous one.
    if (!existing && (input.status === "active" || input.status === "paused")) {
      await tx`UPDATE navigation_sessions SET status = 'abandoned'
               WHERE user_id = ${userId} AND device_id = ${input.deviceId} AND status IN ('active','paused')`;
    }

    const pos = input.lastPosition;
    const posSql = pos ? tx`ST_SetSRID(ST_MakePoint(${pos.lng}, ${pos.lat}), 4326)` : tx`NULL`;
    const [routeOk] = await tx`SELECT 1 FROM routes WHERE id = ${input.routeId}`;
    const routeId = routeOk ? input.routeId : null;
    const wpIds = new Set(
      (await tx<{ id: string }[]>`SELECT id FROM waypoints WHERE route_id = ${input.routeId}`).map((r) => r.id),
    );
    const currentWp = input.currentWaypointId && wpIds.has(input.currentWaypointId) ? input.currentWaypointId : null;

    await tx`
      INSERT INTO navigation_sessions (id, user_id, route_id, route_version, status, engine_state, current_waypoint_id,
        progress_m, last_position, last_position_accuracy_m, last_position_at, snapshot, client_seq, device_id,
        started_at, paused_at, completed_at)
      VALUES (${id}, ${userId}, ${routeId}, ${input.routeVersion}, ${input.status}, ${input.engineState}, ${currentWp},
        ${Math.round(input.progressM)}, ${posSql}, ${pos?.accuracy ?? null}, ${pos ? new Date(pos.timestamp) : null},
        ${tx.json(input.snapshot as Parameters<typeof tx.json>[0])}, ${input.clientSeq}, ${input.deviceId},
        ${new Date(input.startedAt)}, ${input.pausedAt ? new Date(input.pausedAt) : null}, ${input.completedAt ? new Date(input.completedAt) : null})
      ON CONFLICT (id) DO UPDATE SET
        status = EXCLUDED.status, engine_state = EXCLUDED.engine_state, current_waypoint_id = EXCLUDED.current_waypoint_id,
        progress_m = EXCLUDED.progress_m, last_position = EXCLUDED.last_position,
        last_position_accuracy_m = EXCLUDED.last_position_accuracy_m, last_position_at = EXCLUDED.last_position_at,
        snapshot = EXCLUDED.snapshot, client_seq = EXCLUDED.client_seq, paused_at = EXCLUDED.paused_at,
        completed_at = EXCLUDED.completed_at`;

    for (const p of input.progress) {
      if (!wpIds.has(p.waypointId)) continue;
      await tx`
        INSERT INTO navigation_progress (session_id, waypoint_id, status, completion, reached_at, completed_at)
        VALUES (${id}, ${p.waypointId}, ${p.status}, ${p.completion ?? null},
                ${p.reachedAt ? new Date(p.reachedAt) : null}, ${p.completedAt ? new Date(p.completedAt) : null})
        ON CONFLICT (session_id, waypoint_id) DO UPDATE SET
          status = EXCLUDED.status, completion = EXCLUDED.completion,
          reached_at = EXCLUDED.reached_at, completed_at = EXCLUDED.completed_at`;
    }
    // Track chunks: the open chunk is re-sent until sealed, so later versions replace earlier ones.
    // M holds seconds since the ride started, Z the altitude (0 when the device gave none).
    const t0 = input.startedAt;
    for (const c of input.track) {
      const xs = c.points.map((p) => p[0]);
      const ys = c.points.map((p) => p[1]);
      const zs = c.points.map((p) => p[2] ?? 0);
      const ms = c.points.map((p) => (p[3] - t0) / 1000);
      await tx`
        INSERT INTO navigation_track_chunks (session_id, chunk_seq, track)
        SELECT ${id}, ${c.seq}, ST_SetSRID(ST_MakeLine(ARRAY(
          SELECT ST_MakePoint(x, y, z, m) FROM unnest(${xs}::float8[], ${ys}::float8[], ${zs}::float8[], ${ms}::float8[])
            WITH ORDINALITY AS p(x, y, z, m, i) ORDER BY i)), 4326)
        ON CONFLICT (session_id, chunk_seq) DO UPDATE SET track = EXCLUDED.track`;
    }
    return "stored";
  });
}

export async function getNavigationSession(userId: string, id: string) {
  const [row] = await sql`
    SELECT id, route_id AS "routeId", status, engine_state AS "engineState", progress_m AS "progressM",
           client_seq AS "clientSeq", snapshot, updated_at AS "updatedAt"
    FROM navigation_sessions WHERE id = ${id} AND user_id = ${userId}`;
  return row ?? null;
}
