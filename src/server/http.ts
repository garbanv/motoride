import "server-only";
import { unstable_rethrow } from "next/navigation";
import { connection, type NextRequest } from "next/server";
import { z } from "zod";

/** Small helpers shared by route handlers. */

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
    public fields?: Record<string, string>,
  ) {
    super(message ?? code);
  }
}

export function json<T>(data: T, init?: number | ResponseInit) {
  return Response.json(data, typeof init === "number" ? { status: init } : init);
}

export function errorResponse(err: unknown) {
  if (err instanceof HttpError) {
    return json({ error: { code: err.code, message: err.message, fields: err.fields } }, err.status);
  }
  console.error(err);
  return json({ error: { code: "internal", message: "Something went wrong" } }, 500);
}

/**
 * Wrap a handler so thrown HttpErrors become JSON responses.
 * - `connection()`: every API response is per-request (sessions, user data), never prerendered.
 * - `unstable_rethrow`: let Next.js's internal control-flow errors (prerender bail-outs,
 *   redirects) pass through instead of turning them into 500s.
 */
export function handler<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    await connection();
    try {
      return await fn(...args);
    } catch (err) {
      unstable_rethrow(err);
      return errorResponse(err);
    }
  };
}

/** CSRF defence for cookie-authenticated mutations: require a same-origin Origin header. */
export function assertSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) throw new HttpError(403, "bad_origin", "Missing origin");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, "bad_origin", "Invalid origin");
  }
  if (originHost !== host) throw new HttpError(403, "bad_origin", "Cross-origin request rejected");
}

export async function parseJson<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, "invalid_json", "Request body must be JSON");
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "_";
      fields[key] ??= issue.message;
    }
    throw new HttpError(422, "validation_failed", "Please check the highlighted fields", fields);
  }
  return result.data;
}

export function clientIp(req: NextRequest): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return req.headers.get("x-real-ip");
}
