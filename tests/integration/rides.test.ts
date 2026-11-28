/** Ride recording and history against a real Postgres (test database). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LngLat } from "@/lib/routing/types";
import type { NavigationSyncInput } from "@/lib/validation/navigation";
import { navigationSyncSchema } from "@/lib/validation/navigation";

const { sql } = await import("@/server/db/client");
const docs = await import("@/server/repositories/route-documents");
const nav = await import("@/server/repositories/navigation");
const rides = await import("@/server/repositories/rides");
const { hashPassword } = await import("@/server/auth/password");

let rider = "", other = "";
const P: LngLat[] = [[10.37, 46.47], [10.45, 46.53], [10.55, 46.67]];
const leg = (a: LngLat, b: LngLat, m: number) => ({ distanceM: m, durationS: Math.round(m / 14), geometry: [a, b], maneuvers: [] });
const T0 = Date.UTC(2026, 6, 1, 8, 0, 0);

beforeAll(async () => {
  await sql`DELETE FROM users WHERE email LIKE '%@rides.test.local'`;
  const h = await hashPassword("irrelevant-pass");
  [{ id: rider }] = await sql`INSERT INTO users (username, email, password_hash, display_name) VALUES ('rd_rider', 'rider@rides.test.local', ${h}, 'Rider') RETURNING id`;
  [{ id: other }] = await sql`INSERT INTO users (username, email, password_hash, display_name) VALUES ('rd_other', 'other@rides.test.local', ${h}, 'Other') RETURNING id`;
});
afterAll(async () => {
  await sql`DELETE FROM users WHERE email LIKE '%@rides.test.local'`;
  await sql.end();
});

/** A straight line of points every ~100 m heading north-east, one per 10 s. */
function points(from: number, n: number) {
  return Array.from({ length: n }, (_, k) => {
    const i = from + k;
    return [10.37 + i * 0.001, 46.47 + i * 0.0006, 1200 + i, T0 + i * 10_000] as [number, number, number, number];
  });
}

describe("ride recording", () => {
  it("stores the track in chunks, replaces the open chunk, and lists the ride", async () => {
    const routeId = await docs.createRoute(rider, {
      name: "Ride test",
      description: null,
      visibility: "private",
      routingOptions: { avoidHighways: 0.5, curvy: 0.5, avoidTolls: false, avoidFerries: false },
      waypoints: [
        { type: "START", lng: P[0]![0], lat: P[0]![1], name: "Bormio" },
        { type: "STOP", lng: P[1]![0], lat: P[1]![1], name: "Lunch", category: "food", stopDurationS: 1800 },
        { type: "DESTINATION", lng: P[2]![0], lat: P[2]![1], name: "Glurns" },
      ],
      computed: { provider: "valhalla", legs: [leg(P[0]!, P[1]!, 9000), leg(P[1]!, P[2]!, 17_000)], snapped: P, elevation: null },
    });
    const route = (await docs.getRouteDocument(routeId, rider))!;
    const sessionId = crypto.randomUUID();
    const base = (seq: number, track: NavigationSyncInput["track"], status: NavigationSyncInput["status"] = "active") =>
      navigationSyncSchema.parse({
        routeId, routeVersion: route.version, deviceId: "dev-1", clientSeq: seq, status, engineState: "NAVIGATING",
        currentWaypointId: route.waypoints[1]!.id, progressM: 5000, lastPosition: null, startedAt: T0, pausedAt: null,
        completedAt: status === "completed" ? T0 + 3_600_000 : null,
        progress: route.waypoints.map((w, i) => ({ waypointId: w.id, status: i === 0 ? "completed" : i === 1 && status === "completed" ? "completed" : "pending", completion: i === 1 && status === "completed" ? "manual_confirm" : i === 0 ? "passed" : null, completedAt: null, reachedAt: null })),
        snapshot: { eventLog: [{ t: T0, e: "START" }, { t: T0 + 60_000, e: "PASSED 1" }] },
        track,
      });

    // First sync: an open chunk of 10 points. Second: chunk 0 sealed at 20 points + a new open chunk 1.
    expect(await nav.upsertNavigationSession(rider, sessionId, base(1, [{ seq: 0, points: points(0, 10) }]))).toBe("stored");
    expect(await nav.upsertNavigationSession(rider, sessionId, base(2, [{ seq: 0, points: points(0, 20) }, { seq: 1, points: points(19, 6) }]))).toBe("stored");
    expect(await nav.upsertNavigationSession(rider, sessionId, base(3, [{ seq: 1, points: points(19, 11) }], "completed"))).toBe("stored");

    const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM navigation_track_chunks WHERE session_id = ${sessionId}`;
    expect(n).toBe(2);

    const list = await rides.listRides(rider);
    expect(list).toHaveLength(1);
    const r = list[0]!;
    expect(r).toMatchObject({ id: sessionId, routeName: "Ride test", status: "completed", stopsDone: 1, stopsTotal: 1 });
    // 29 steps of ~0.00117° ≈ 100 m each → ~2.9 km
    expect(r.riddenM).toBeGreaterThan(2500);
    expect(r.riddenM).toBeLessThan(3300);

    const d = (await rides.getRide(rider, sessionId))!;
    expect(d.track).toHaveLength(30); // 20 + 11, minus the shared point
    expect(d.waypoints.map((w) => w.completion)).toEqual(["passed", "manual_confirm", null]);
    expect(d.eventLog.map((e) => e.e)).toEqual(["START", "PASSED 1"]);
    expect(d.planned.length).toBeGreaterThan(1);

    const gpx = (await rides.getRideTrackPoints(rider, sessionId))!;
    expect(gpx.points).toHaveLength(30);
    expect(gpx.points[0]).toMatchObject({ ele: 1200, m: 0 });
    expect(gpx.points.at(-1)!.m).toBe(290);

    expect(await rides.getRide(other, sessionId)).toBeNull();
    expect(await rides.listRides(other)).toEqual([]);
  });
});
