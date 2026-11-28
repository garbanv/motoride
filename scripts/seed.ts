/**
 * Development seed data. Idempotent: wipes and recreates the seed users.
 *   npm run db:seed
 *
 * Dev accounts (password for both: "motoride-dev"):
 *   rider@motoride.local  (username: rider)  — owns sample routes
 *   friend@motoride.local (username: friend) — owns one public route
 *
 * Route geometry here is a straight-line placeholder between waypoints
 * (routing_provider = 'seed'); real routes come from the routing provider in Phase 2.
 */
import { hashPassword } from "../src/server/auth/password";
import { sql } from "../src/server/db/client";

const DEV_PASSWORD = "motoride-dev";

type Wp = {
  type: "START" | "VIA" | "STOP" | "DESTINATION";
  name: string;
  lng: number;
  lat: number;
  category?: string;
  stopMin?: number;
  notes?: string;
};

const ROUTES: {
  owner: string;
  name: string;
  description: string;
  visibility: "private" | "unlisted" | "public";
  waypoints: Wp[];
}[] = [
  {
    owner: "rider",
    name: "Stelvio & Reschen loop",
    description: "Classic alpine day: the 48 hairpins of the Stelvio, lunch in Glurns, back over the Reschen Pass.",
    visibility: "public",
    waypoints: [
      { type: "START", name: "Bormio", lng: 10.3707, lat: 46.4669 },
      { type: "VIA", name: "Passo dello Stelvio", lng: 10.4527, lat: 46.5287 },
      { type: "VIA", name: "Prad am Stilfserjoch", lng: 10.5917, lat: 46.6187 },
      { type: "STOP", name: "Lunch in Glurns", lng: 10.5552, lat: 46.6716, category: "food", stopMin: 60, notes: "Walled town, park by the gate." },
      { type: "VIA", name: "Reschenpass", lng: 10.5317, lat: 46.8352 },
      { type: "STOP", name: "Fuel in Nauders", lng: 10.5021, lat: 46.8913, category: "fuel", stopMin: 10 },
      { type: "DESTINATION", name: "Landeck", lng: 10.5654, lat: 47.1394 },
    ],
  },
  {
    owner: "rider",
    name: "Sunday coffee run",
    description: "Short private loop for testing.",
    visibility: "private",
    waypoints: [
      { type: "START", name: "Home", lng: 11.3426, lat: 44.4949 },
      { type: "VIA", name: "Hill road junction", lng: 11.2961, lat: 44.4301 },
      { type: "STOP", name: "Coffee", lng: 11.2551, lat: 44.3897, category: "food", stopMin: 20 },
      { type: "DESTINATION", name: "Home", lng: 11.3426, lat: 44.4949 },
    ],
  },
  {
    owner: "friend",
    name: "Gardesana Occidentale",
    description: "Lake Garda west shore with tunnels and the Tremosine detour.",
    visibility: "public",
    waypoints: [
      { type: "START", name: "Salò", lng: 10.5205, lat: 45.6066 },
      { type: "VIA", name: "Tremosine — Strada della Forra", lng: 10.7505, lat: 45.7744 },
      { type: "STOP", name: "Viewpoint Pieve", lng: 10.7604, lat: 45.7735, category: "viewpoint", stopMin: 15 },
      { type: "DESTINATION", name: "Riva del Garda", lng: 10.8418, lat: 45.8858 },
    ],
  },
];

async function main() {
  const passwordHash = await hashPassword(DEV_PASSWORD);

  await sql.begin(async (tx) => {
    await tx`DELETE FROM users WHERE email IN ('rider@motoride.local', 'friend@motoride.local')`;

    const users = await tx<{ id: string; username: string }[]>`
      INSERT INTO users (username, email, password_hash, display_name, bio, email_verified_at)
      VALUES
        ('rider',  'rider@motoride.local',  ${passwordHash}, 'Demo Rider', 'Twisties over highways.', now()),
        ('friend', 'friend@motoride.local', ${passwordHash}, 'Riding Friend', NULL, now())
      RETURNING id, username`;
    const userId = Object.fromEntries(users.map((u) => [u.username, u.id]));
    await tx`INSERT INTO user_preferences (user_id) SELECT id FROM users WHERE id = ANY(${Object.values(userId)})`;

    for (const r of ROUTES) {
      const lineWkt = `LINESTRING(${r.waypoints.map((w) => `${w.lng} ${w.lat}`).join(",")})`;
      const totalStop = r.waypoints.reduce((s, w) => s + (w.stopMin ?? 0) * 60, 0);
      const [route] = await tx<{ id: string }[]>`
        INSERT INTO routes (owner_id, name, description, visibility, geometry, distance_meters,
                            estimated_duration_seconds, total_stop_seconds, routing_provider, computed_at)
        SELECT ${userId[r.owner]}, ${r.name}, ${r.description}, ${r.visibility}, g,
               round(ST_Length(g::geography))::int,
               round(ST_Length(g::geography) / 13.9)::int,   -- ~50 km/h placeholder
               ${totalStop}, 'seed', now()
        FROM (SELECT ST_GeomFromText(${lineWkt}, 4326) AS g) s
        RETURNING id`;

      const wpIds: string[] = [];
      for (const [i, w] of r.waypoints.entries()) {
        await tx`
          INSERT INTO waypoints (route_id, sequence, type, name, category, location, snapped_location,
                                 route_offset_m, estimated_stop_duration_seconds, notes)
          SELECT ${route.id}, ${i}, ${w.type}, ${w.name}, ${w.category ?? null}, p, p,
                 round(ST_LineLocatePoint(r.geometry, p) * ST_Length(r.geometry::geography))::int,
                 ${w.stopMin != null ? w.stopMin * 60 : null}, ${w.notes ?? null}
          FROM routes r, (SELECT ST_SetSRID(ST_MakePoint(${w.lng}, ${w.lat}), 4326) AS p) pt
          WHERE r.id = ${route.id}
          RETURNING id`.then(([row]) => wpIds.push(row!.id));
      }
      // Straight-line legs (placeholder geometry) so seeded routes behave like real ones.
      for (let i = 0; i < r.waypoints.length - 1; i++) {
        const a = r.waypoints[i]!, b = r.waypoints[i + 1]!;
        await tx`
          INSERT INTO route_legs (route_id, leg_index, from_waypoint_id, to_waypoint_id, distance_meters, duration_seconds, geometry)
          SELECT ${route.id}, ${i}, ${wpIds[i]!}, ${wpIds[i + 1]!},
                 round(ST_Length(g::geography))::int, round(ST_Length(g::geography) / 13.9)::int, g
          FROM (SELECT ST_MakeLine(ST_SetSRID(ST_MakePoint(${a.lng}, ${a.lat}), 4326),
                                   ST_SetSRID(ST_MakePoint(${b.lng}, ${b.lat}), 4326)) AS g) s`;
      }
    }
  });

  console.log(`Seeded users rider / friend (password "${DEV_PASSWORD}") and ${ROUTES.length} routes.`);
  await sql.end();
}

main().catch(async (err) => {
  console.error(err);
  await sql.end();
  process.exit(1);
});
