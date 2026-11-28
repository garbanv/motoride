import { z } from "zod";

const status = z.enum(["pending", "active", "reached", "completed", "skipped"]);
const completion = z.enum(["passed", "proximity", "rejoined_ahead", "catch_up", "manual_confirm", "manual_skip"]);

export const navigationSyncSchema = z.object({
  routeId: z.uuid(),
  routeVersion: z.number().int().positive(),
  deviceId: z.string().min(1).max(64),
  clientSeq: z.number().int().nonnegative(),
  status: z.enum(["active", "paused", "completed", "abandoned"]),
  engineState: z.string().max(40),
  currentWaypointId: z.string().max(64).nullable(),
  progressM: z.number().min(0),
  lastPosition: z
    .object({ lng: z.number(), lat: z.number(), accuracy: z.number().nonnegative(), timestamp: z.number() })
    .nullable(),
  startedAt: z.number(),
  pausedAt: z.number().nullable(),
  completedAt: z.number().nullable(),
  progress: z
    .array(
      z.object({
        waypointId: z.string().max(64),
        status,
        completion: completion.nullish(),
        reachedAt: z.number().nullish(),
        completedAt: z.number().nullish(),
      }),
    )
    .max(500),
  /** Engine state without the route geometry (the route is referenced by id + version). */
  snapshot: z.record(z.string(), z.unknown()),
  /** Recorded GPS track, in numbered chunks ([lng, lat, altitude, epoch ms] per point). */
  track: z
    .array(
      z.object({
        seq: z.number().int().min(0).max(100_000),
        points: z
          .array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90), z.number().min(-1000).max(10_000).nullable(), z.number()]))
          .min(2)
          .max(400),
      }),
    )
    .max(100)
    .default([]),
});
export type NavigationSyncInput = z.infer<typeof navigationSyncSchema>;
