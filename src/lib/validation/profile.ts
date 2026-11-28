import { z } from "zod";
import { displayNameSchema, usernameSchema } from "./auth";
import { VOICE_LANGUAGES } from "@/lib/voice/languages";

export const VISIBILITIES = ["private", "unlisted", "public"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const updateProfileSchema = z
  .object({
    username: usernameSchema,
    displayName: displayNameSchema,
    bio: z.string().trim().max(500, "At most 500 characters").nullable(),
    profileVisibility: z.enum(["private", "public"]),
  })
  .partial();
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const OFF_ROUTE_STRATEGIES = ["next_waypoint", "rejoin_route", "manual"] as const;

export const preferencesSchema = z.object({
  units: z.enum(["metric", "imperial"]),
  theme: z.enum(["dark", "light", "system"]),
  voiceEnabled: z.boolean(),
  voiceLanguage: z.enum(VOICE_LANGUAGES),
  offRouteStrategy: z.enum(OFF_ROUTE_STRATEGIES),
  autoReroute: z.boolean(),
  stopApproachNoticeM: z.number().int().min(100).max(5000),
  autoDepartStops: z.boolean(),
  routingDefaults: z.object({
    avoidHighways: z.number().min(0).max(1),
    curvy: z.number().min(0).max(1),
    avoidTolls: z.boolean(),
    avoidFerries: z.boolean(),
  }),
});
export type Preferences = z.infer<typeof preferencesSchema>;
export const updatePreferencesSchema = preferencesSchema.partial();
