import "server-only";
import { sql } from "@/server/db/client";
import { HttpError } from "@/server/http";

/**
 * Fixed-window rate limiter backed by Postgres (good enough for auth endpoints in v1).
 * Throws 429 when `limit` is exceeded within `windowSec`.
 */
export async function rateLimit(bucket: string, limit: number, windowSec: number) {
  const [row] = await sql<{ count: number; windowEnds: Date }[]>`
    INSERT INTO auth_rate_limits (bucket, count, window_ends)
    VALUES (${bucket}, 1, now() + make_interval(secs => ${windowSec}))
    ON CONFLICT (bucket) DO UPDATE SET
      count       = CASE WHEN auth_rate_limits.window_ends < now() THEN 1 ELSE auth_rate_limits.count + 1 END,
      window_ends = CASE WHEN auth_rate_limits.window_ends < now()
                         THEN now() + make_interval(secs => ${windowSec})
                         ELSE auth_rate_limits.window_ends END
    RETURNING count, window_ends AS "windowEnds"`;
  if (row!.count > limit) {
    const retryAfter = Math.max(1, Math.ceil((row!.windowEnds.getTime() - Date.now()) / 1000));
    throw new HttpError(429, "rate_limited", `Too many attempts. Try again in ${formatWait(retryAfter)}.`);
  }
}

export async function resetRateLimit(bucket: string) {
  await sql`DELETE FROM auth_rate_limits WHERE bucket = ${bucket}`;
}

function formatWait(sec: number) {
  return sec < 90 ? `${sec} seconds` : `${Math.ceil(sec / 60)} minutes`;
}
