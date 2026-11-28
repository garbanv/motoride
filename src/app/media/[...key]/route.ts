import type { NextRequest } from "next/server";
import { getStorage } from "@/server/providers/storage";

/**
 * Read-only access to public media (profile photos) for setups where no reverse proxy serves the
 * bucket directly, e.g. Coolify. With the Caddy setup, Caddy answers /media itself and this route
 * is never reached. Only keys under `public/` are served; there is no write method here.
 */
export async function GET(_req: NextRequest, ctx: RouteContext<"/media/[...key]">) {
  const { key: parts } = await ctx.params;
  const safe = (p: string) => /^[A-Za-z0-9._-]+$/.test(p) && p !== "." && p !== "..";
  if (parts[0] !== "public" || !parts.every(safe)) {
    return new Response("Not found", { status: 404 });
  }
  const obj = await getStorage().get(parts.join("/"));
  if (!obj) return new Response("Not found", { status: 404 });

  const headers = new Headers({
    "Content-Type": obj.contentType ?? "application/octet-stream",
    "Cache-Control": obj.cacheControl ?? "public, max-age=86400",
    "X-Content-Type-Options": "nosniff",
  });
  if (obj.contentLength != null) headers.set("Content-Length", String(obj.contentLength));
  if (obj.etag) headers.set("ETag", obj.etag);
  return new Response(obj.body, { headers });
}
