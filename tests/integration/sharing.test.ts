/** Sharing & discovery against a real Postgres (test database). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LngLat } from "@/lib/routing/types";
import type { RouteDocumentInput } from "@/lib/validation/route";

const { sql } = await import("@/server/db/client");
const docs = await import("@/server/repositories/route-documents");
const shares = await import("@/server/repositories/shares");
const routes = await import("@/server/repositories/routes");
const { hashPassword } = await import("@/server/auth/password");

let owner = "", other = "", third = "";

function doc(name: string, start: LngLat, km: number, visibility: "private" | "unlisted" | "public" = "private"): RouteDocumentInput {
  const end: LngLat = [start[0] + km / 76, start[1]]; // ~km east at 46°N
  const mid: LngLat = [(start[0] + end[0]) / 2, start[1]];
  const leg = (a: LngLat, b: LngLat) => ({ distanceM: Math.round((km * 1000) / 2), durationS: 600, geometry: [a, b], maneuvers: [] });
  return {
    name,
    description: null,
    visibility,
    routingOptions: { avoidHighways: 0.5, curvy: 0.5, avoidTolls: false, avoidFerries: false },
    waypoints: [
      { type: "START", lng: start[0], lat: start[1], name: `${name} start` },
      { type: "STOP", lng: mid[0], lat: mid[1], name: "Café Alpino", category: "food", stopDurationS: 1800 },
      { type: "DESTINATION", lng: end[0], lat: end[1], name: `${name} end` },
    ],
    computed: { provider: "valhalla", legs: [leg(start, mid), leg(mid, end)], snapped: [start, mid, end] },
  };
}

beforeAll(async () => {
  await sql`DELETE FROM users WHERE email LIKE '%@share.test.local'`;
  const h = await hashPassword("irrelevant-pass");
  const mk = async (u: string) =>
    (await sql`INSERT INTO users (username, email, password_hash, display_name) VALUES (${u}, ${u + "@share.test.local"}, ${h}, ${u}) RETURNING id`)[0]!.id as string;
  owner = await mk("sh_owner");
  other = await mk("sh_other");
  third = await mk("sh_third");
});
afterAll(async () => {
  await sql`DELETE FROM users WHERE email LIKE '%@share.test.local'`;
  await sql.end();
});

describe("share links", () => {
  it("grant view access to a private route, count views, and can be revoked", async () => {
    const id = await docs.createRoute(owner, doc("Secret pass", [10, 46], 80));
    expect(await docs.getRouteDocument(id, other)).toBeNull();

    const link = await shares.createShareLink(owner, id, { allowCopy: true });
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const res = await shares.resolveShareToken(link.token, { countView: true });
    expect(res?.route.id).toBe(id);
    expect(res?.route.waypoints.map((w) => w.type)).toEqual(["START", "STOP", "DESTINATION"]);
    expect((await shares.listShareLinks(owner, id))[0]!.viewCount).toBe(1);

    await shares.revokeShareLink(owner, link.id);
    expect(await shares.resolveShareToken(link.token)).toBeNull();
  });

  it("expire, reject garbage tokens and can't be managed by others", async () => {
    const id = await docs.createRoute(owner, doc("Expiring", [10, 46], 50));
    const link = await shares.createShareLink(owner, id, { allowCopy: false, expiresInDays: 1 });
    expect((await shares.resolveShareToken(link.token))?.allowCopy).toBe(false);
    await sql`UPDATE route_shares SET expires_at = now() - interval '1 minute' WHERE id = ${link.id}`;
    expect(await shares.resolveShareToken(link.token)).toBeNull();
    expect(await shares.resolveShareToken("not a token!")).toBeNull();
    await expect(shares.createShareLink(other, id, { allowCopy: true })).rejects.toMatchObject({ status: 404 });
    await expect(shares.revokeShareLink(other, link.id)).rejects.toMatchObject({ status: 404 });
  });

  it("copying from a link creates an independent private copy", async () => {
    const id = await docs.createRoute(owner, doc("Copy me", [10, 46], 60));
    const link = await shares.createShareLink(owner, id, { allowCopy: true });
    const res = (await shares.resolveShareToken(link.token))!;
    const copyId = await docs.copyRouteDocument(other, res.route);
    const copy = (await docs.getRouteDocument(copyId, other))!;
    expect(copy).toMatchObject({ ownerId: other, visibility: "private", sourceRouteId: id, name: "Copy me" });
    // Editing the copy never touches the original.
    await docs.replaceRoute(other, copyId, { ...doc("Changed", [10, 46], 60), version: 1 });
    expect((await docs.getRouteDocument(id, owner))!.name).toBe("Copy me");
  });
});

describe("sharing with named riders", () => {
  it("gives exactly that rider access and lists it as shared with them", async () => {
    const id = await docs.createRoute(owner, doc("For a friend", [10, 46], 70));
    await shares.shareWithUser(owner, id, "sh_other");
    expect(await docs.getRouteDocument(id, other)).not.toBeNull();
    expect(await docs.getRouteDocument(id, third)).toBeNull();
    expect((await routes.listSharedWithMe(other)).map((r) => r.id)).toContain(id);
    await expect(shares.shareWithUser(owner, id, "nobody_here")).rejects.toMatchObject({ status: 404 });
    await expect(shares.shareWithUser(owner, id, "sh_owner")).rejects.toMatchObject({ status: 422 });
    await shares.unshareWithUser(owner, id, other);
    expect(await docs.getRouteDocument(id, other)).toBeNull();
  });
});

describe("explore", () => {
  it("lists only public routes and filters by text, length, distance from me and map area", async () => {
    await sql`DELETE FROM routes WHERE owner_id IN (${owner}, ${other})`;
    const alps = await docs.createRoute(owner, doc("Dolomites day", [11.8, 46.5], 180, "public"));
    const short = await docs.createRoute(owner, doc("Lake loop", [10.7, 45.7], 60, "public"));
    const far = await docs.createRoute(other, doc("Pyrenees", [0.5, 42.7], 300, "public"));
    await docs.createRoute(owner, doc("Hidden", [11.8, 46.5], 100, "private"));
    await docs.createRoute(owner, doc("Unlisted", [11.8, 46.5], 100, "unlisted"));

    const ids = async (q: Parameters<typeof routes.explorePublicRoutes>[0]) => (await routes.explorePublicRoutes(q)).map((r) => r.id).filter((x) => [alps, short, far].includes(x)).sort();
    expect(await ids({})).toEqual([alps, short, far].sort());
    expect(await ids({ q: "dolomites" })).toEqual([alps]);
    expect(await ids({ q: "Café Alpino" })).toEqual([alps, short, far].sort()); // waypoint names
    expect(await ids({ minKm: 100, maxKm: 250 })).toEqual([alps]);
    expect(await ids({ near: { lng: 11.5, lat: 46.4, radiusKm: 60 } })).toEqual([alps]);
    expect(await ids({ bbox: [-1, 42, 2, 43.5] })).toEqual([far]);
    const nearest = await routes.explorePublicRoutes({ near: { lng: 10.6, lat: 45.6, radiusKm: 1000 }, sort: "nearest" });
    expect(nearest.filter((r) => [alps, short, far].includes(r.id)).map((r) => r.id)).toEqual([short, alps, far]);
    expect(nearest[0]!.distanceFromMeM).toBeGreaterThan(0);
  });

  it("public profiles respect profile visibility", async () => {
    expect(await routes.getPublicProfile("sh_owner", other)).toMatchObject({ username: "sh_owner" });
    await sql`UPDATE users SET profile_visibility = 'private' WHERE id = ${owner}`;
    expect(await routes.getPublicProfile("sh_owner", other)).toBeNull();
    expect(await routes.getPublicProfile("sh_owner", owner)).not.toBeNull(); // you can always see your own
  });
});
