import "server-only";
import { HttpError } from "@/server/http";

/** In-memory sliding window for cheap, high-frequency endpoints (search-as-you-type, routing). */
const hits = new Map<string, number[]>();

export function memoryRateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= limit) throw new HttpError(429, "rate_limited", "Slow down a little and try again");
  list.push(now);
  hits.set(key, list);
  if (hits.size > 10_000) hits.delete(hits.keys().next().value!);
}
