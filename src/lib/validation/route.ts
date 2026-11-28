import { z } from "zod";
import { STOP_CATEGORIES, WAYPOINT_TYPES } from "@/lib/routing/types";
import { VISIBILITIES } from "./profile";

const lng = z.number().gte(-180).lte(180);
const lat = z.number().gte(-90).lte(90);
const coord = z.tuple([lng, lat]);

export const routingOptionsSchema = z.object({
  avoidHighways: z.number().min(0).max(1),
  curvy: z.number().min(0).max(1),
  avoidTolls: z.boolean(),
  avoidFerries: z.boolean(),
});

export const waypointInputSchema = z.object({
  type: z.enum(WAYPOINT_TYPES),
  lng,
  lat,
  name: z.string().trim().max(120).default(""),
  description: z.string().trim().max(2000).nullish(),
  category: z.enum(STOP_CATEGORIES).nullish(),
  stopDurationS: z.number().int().min(0).max(7 * 86400).nullish(),
  notes: z.string().trim().max(2000).nullish(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type WaypointInput = z.infer<typeof waypointInputSchema>;

const maneuverSchema = z.object({
  type: z.number().int(),
  instruction: z.string().max(500),
  verbalPre: z.string().max(500).optional(),
  streetNames: z.array(z.string().max(200)).max(10).optional(),
  distanceM: z.number().int().min(0),
  durationS: z.number().int().min(0),
  beginShapeIndex: z.number().int().min(0),
});

export const computedSchema = z.object({
  provider: z.string().max(40),
  legs: z
    .array(
      z.object({
        distanceM: z.number().int().min(0),
        durationS: z.number().int().min(0),
        geometry: z.array(coord).min(2).max(100_000),
        maneuvers: z.array(maneuverSchema).max(5000),
      }),
    )
    .min(1),
  snapped: z.array(coord),
  elevation: z
    .object({
      points: z.array(z.tuple([z.number(), z.number()])).max(2000),
      gainM: z.number(),
      lossM: z.number(),
      minM: z.number(),
      maxM: z.number(),
    })
    .nullish(),
});

/** Full route document as saved by the builder. Geometry is rebuilt from legs on the server. */
export const routeDocumentSchema = z
  .object({
    name: z.string().trim().min(1, "Give the route a name").max(120),
    description: z.string().trim().max(5000).nullish(),
    visibility: z.enum(VISIBILITIES),
    routingOptions: routingOptionsSchema,
    waypoints: z.array(waypointInputSchema).min(2, "Add a start and a destination").max(500),
    computed: computedSchema,
    version: z.number().int().positive().optional(),
  })
  .superRefine((doc, ctx) => {
    const n = doc.waypoints.length;
    doc.waypoints.forEach((w, i) => {
      const expected = i === 0 ? ["START"] : i === n - 1 ? ["DESTINATION"] : ["VIA", "STOP"];
      if (!expected.includes(w.type)) {
        ctx.addIssue({ code: "custom", path: ["waypoints", i, "type"], message: `Waypoint ${i + 1} must be ${expected.join(" or ")}` });
      }
    });
    if (doc.computed.legs.length !== n - 1 || doc.computed.snapped.length !== n) {
      ctx.addIssue({ code: "custom", path: ["computed"], message: "Route geometry doesn't match the waypoints; recalculate the route" });
    }
  });
export type RouteDocumentInput = z.infer<typeof routeDocumentSchema>;

export const computeRequestSchema = z.object({
  waypoints: z.array(z.object({ lng, lat, type: z.enum(WAYPOINT_TYPES) })).min(2).max(500),
  options: routingOptionsSchema,
  alternatives: z.number().int().min(0).max(3).optional(),
  withElevation: z.boolean().optional(),
});

export const routeListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  archived: z.enum(["true", "false"]).optional(),
  collection: z.uuid().optional(),
});

export const collectionSchema = z.object({
  name: z.string().trim().min(1, "Required").max(80),
  description: z.string().trim().max(500).nullish(),
});
