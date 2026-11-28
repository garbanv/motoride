import { z } from "zod";
import { usernameSchema } from "./auth";
import { VISIBILITIES } from "./profile";

export const createShareSchema = z.object({
  allowCopy: z.boolean().default(true),
  expiresInDays: z.number().int().min(1).max(365).nullish(),
});

export const shareWithUserSchema = z.object({ username: usernameSchema });
export const visibilitySchema = z.object({ visibility: z.enum(VISIBILITIES) });

const num = (min: number, max: number) => z.coerce.number().min(min).max(max);
export const exploreQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  lng: num(-180, 180).optional(),
  lat: num(-90, 90).optional(),
  radiusKm: num(1, 1000).optional(),
  bbox: z
    .string()
    .regex(/^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){3}$/)
    .transform((v) => v.split(",").map(Number) as [number, number, number, number])
    .optional(),
  minKm: num(0, 5000).optional(),
  maxKm: num(0, 5000).optional(),
  sort: z.enum(["recent", "nearest", "shortest", "longest"]).optional(),
  offset: z.coerce.number().int().min(0).max(1000).optional(),
});
