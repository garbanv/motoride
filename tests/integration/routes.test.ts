/** Route persistence against a real Postgres (test database). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LngLat } from "@/lib/routing/types";
import type { RouteDocumentInput } from "@/lib/validation/route";

const { sql } = await import("@/server/db/client");
const docs = await import("@/server/repositories/route-documents");
const routes = await import("@/server/repositories/routes");
const collections = await import("@/server/repositories/collections");
const { hashPassword } = await import("@/server/auth/password");

let alice = "", bob = "";

const leg = (a: LngLat, b: LngLat, m: number) => ({ distanceM: m, durationS: Math.round(m / 14), geometry: [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as LngLat, b], maneuvers: [] });
const P: LngLat[] = [[10.37, 46.47], [10.45, 46.53], [10.55, 46.67], [10.56, 47.14]];

function doc(patch: Partial<RouteDocumentInput> = {}): RouteDocumentInput {
  return {
    name: "Stelvio test",
    description: "desc",
    visibility: "private",
    routingOptions: { avoidHighways: 0.5, curvy: 0.5, avoidTolls: false, avoidFerries: false },
    waypoints: [
      { type: "START", lng: P[0]![0], lat: P[0]![1], name: "Bormio" },
      { type: "VIA", lng: P[1]![0], lat: P[1]![1], name: "Stelvio" },
      { type: "STOP", lng: P[2]![0], lat: P[2]![1], name: "Glurns", category: "food", stopDurationS: 3600, notes: "Lunch" },
      { type: "DESTINATION", lng: P[3]![0], lat: P[3]![1], name: "Landeck" },
    ],
    computed: {
      provider: "valhalla",
      legs: [leg(P[0]!, P[1]!, 10_000), leg(P[1]!, P[2]!, 20_000), leg(P[2]!, P[3]!, 50_000)],
      snapped: P,
      elevation: { points: [[0, 1200], [80_000, 800]], gainM: 1500, lossM: 1900, minM: 800, maxM: 2757 },
    },
    ...patch,
  };
}

beforeAll(async () => {
  await sql`DELETE FROM users WHERE email LIKE '%@routes.test.local'`;
  const h = await hashPassword("irrelevant-pass");
  [{ id: alice }] = await sql`INSERT INTO users (username, email, password_hash, display_name) VALUES ('rt_alice', 'alice@routes.test.local', ${h}, 'Alice') RETURNING id`;
  [{ id: bob }] = await sql`INSERT INTO users (username, email, password_hash, display_name) VALUES ('rt_bob', 'bob@routes.test.local', ${h}, 'Bob') RETURNING id`;
});
afterAll(async () => {
  await sql`DELETE FROM users WHERE email LIKE '%@routes.test.local'`;
  await sql.end();
});

describe("route documents", () => {
  it("stores waypoints, legs, offsets, totals and geometry", async () => {
    const id = await docs.createRoute(alice, doc());
    const r = (await docs.getRouteDocument(id, alice))!;
    expect(r.distanceM).toBe(80_000);
    expect(r.totalStopS).toBe(3600);
    expect(r.waypoints.map((w) => [w.type, w.offsetM])).toEqual([["START", 0], ["VIA", 10_000], ["STOP", 30_000], ["DESTINATION", 80_000]]);
    expect(r.legs).toHaveLength(3);
    expect(r.legs[1]!.fromWaypointId).toBe(r.waypoints[1]!.id);
    expect(r.geometry).toHaveLength(7); // 3 legs × 3 points, shared boundaries counted once
    expect(r.elevation?.gainM).toBe(1500);
    expect(r.waypoints[2]).toMatchObject({ category: "food", stopDurationS: 3600, notes: "Lunch" });
  });

  it("enforces visibility and ownership", async () => {
    const id = await docs.createRoute(alice, doc());
    expect(await docs.getRouteDocument(id, bob)).toBeNull();
    expect(await docs.getRouteDocument(id, null)).toBeNull();
    await sql`UPDATE routes SET visibility = 'public' WHERE id = ${id}`;
    expect(await docs.getRouteDocument(id, bob)).not.toBeNull();
    expect(await docs.getRouteDocument(id, bob, { ownerOnly: true })).toBeNull();
    await expect(docs.replaceRoute(bob, id, doc())).rejects.toMatchObject({ status: 404 });
    await expect(docs.deleteRoute(bob, id)).rejects.toMatchObject({ status: 404 });
  });

  it("uses optimistic concurrency on update", async () => {
    const id = await docs.createRoute(alice, doc());
    const v2 = await docs.replaceRoute(alice, id, doc({ name: "Renamed", version: 1 }));
    expect(v2).toBe(2);
    await expect(docs.replaceRoute(alice, id, doc({ name: "Stale", version: 1 }))).rejects.toMatchObject({ status: 409 });
    expect((await docs.getRouteDocument(id, alice))!.name).toBe("Renamed");
  });

  it("duplicates another rider's public route without touching the original", async () => {
    const id = await docs.createRoute(alice, doc({ visibility: "public" }));
    const copyId = await docs.duplicateRoute(bob, id);
    const copy = (await docs.getRouteDocument(copyId, bob))!;
    expect(copy).toMatchObject({ ownerId: bob, visibility: "private", sourceRouteId: id, name: "Stelvio test" });
    expect(copy.waypoints.map((w) => w.type)).toEqual(["START", "VIA", "STOP", "DESTINATION"]);
    expect(copy.legs).toHaveLength(3);
    const orig = (await docs.getRouteDocument(id, alice))!;
    expect(orig.ownerId).toBe(alice);
    await expect(docs.duplicateRoute(bob, (await docs.createRoute(alice, doc())))).rejects.toMatchObject({ status: 404 });
  });

  it("archives, searches and filters by collection", async () => {
    await sql`DELETE FROM routes WHERE owner_id = ${alice}`;
    const a = await docs.createRoute(alice, doc({ name: "Dolomites loop" }));
    const b = await docs.createRoute(alice, doc({ name: "Coastal run" }));
    await docs.setArchived(alice, b, true);

    expect((await routes.listOwnRoutes(alice)).map((r) => r.id)).toEqual([a]);
    expect((await routes.listOwnRoutes(alice, { archived: true })).map((r) => r.id)).toEqual([b]);
    expect((await routes.listOwnRoutes(alice, { q: "dolomit" })).map((r) => r.id)).toEqual([a]);
    expect((await routes.listOwnRoutes(alice, { q: "Glurns" })).map((r) => r.id)).toEqual([a]); // matches a waypoint name

    const c = await collections.createCollection(alice, "Alps 2027");
    await collections.addToCollection(alice, c.id, a);
    expect((await routes.listOwnRoutes(alice, { collectionId: c.id })).map((r) => r.id)).toEqual([a]);
    await expect(collections.createCollection(alice, "Alps 2027")).rejects.toMatchObject({ status: 409 });
    await expect(collections.addToCollection(bob, c.id, a)).rejects.toMatchObject({ status: 404 });
  });
});
