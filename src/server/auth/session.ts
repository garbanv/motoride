import "server-only";
import { cookies } from "next/headers";
import { sql } from "@/server/db/client";
import { generateToken, hashToken } from "./tokens";

export const SESSION_COOKIE = "mr_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days, sliding
const RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000; // extend when < 15 days left
const LAST_SEEN_RESOLUTION_MS = 5 * 60 * 1000;

export type SessionInfo = { userId: string; expiresAt: Date };

export async function createSession(
  userId: string,
  meta: { userAgent?: string | null; ip?: string | null } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await sql`
    INSERT INTO sessions (token_hash, user_id, expires_at, user_agent, ip)
    VALUES (${hashToken(token)}, ${userId}, ${expiresAt}, ${meta.userAgent?.slice(0, 400) ?? null}, ${meta.ip ?? null})`;
  return { token, expiresAt };
}

/** Validates a raw session token. Extends the expiry (sliding) and bumps last_seen_at cheaply. */
export async function validateSessionToken(token: string): Promise<SessionInfo | null> {
  if (!token || token.length > 100) return null;
  const tokenHash = hashToken(token);
  const [row] = await sql<{ userId: string; expiresAt: Date; lastSeenAt: Date }[]>`
    SELECT user_id AS "userId", expires_at AS "expiresAt", last_seen_at AS "lastSeenAt"
    FROM sessions WHERE token_hash = ${tokenHash}`;
  if (!row) return null;

  const now = Date.now();
  if (row.expiresAt.getTime() <= now) {
    await sql`DELETE FROM sessions WHERE token_hash = ${tokenHash}`;
    return null;
  }

  const renew = row.expiresAt.getTime() - now < RENEW_THRESHOLD_MS;
  const touch = now - row.lastSeenAt.getTime() > LAST_SEEN_RESOLUTION_MS;
  if (renew || touch) {
    const expiresAt = renew ? new Date(now + SESSION_TTL_MS) : row.expiresAt;
    await sql`UPDATE sessions SET last_seen_at = now(), expires_at = ${expiresAt} WHERE token_hash = ${tokenHash}`;
    return { userId: row.userId, expiresAt };
  }
  return { userId: row.userId, expiresAt: row.expiresAt };
}

export async function invalidateSession(token: string) {
  await sql`DELETE FROM sessions WHERE token_hash = ${hashToken(token)}`;
}

export async function invalidateAllUserSessions(userId: string, exceptToken?: string) {
  if (exceptToken) {
    await sql`DELETE FROM sessions WHERE user_id = ${userId} AND token_hash <> ${hashToken(exceptToken)}`;
  } else {
    await sql`DELETE FROM sessions WHERE user_id = ${userId}`;
  }
}

export async function deleteExpiredSessions() {
  await sql`DELETE FROM sessions WHERE expires_at < now()`;
}

// ───────────── cookie helpers (Route Handlers / Server Functions only) ─────────────

export function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
}

export async function clearSessionCookie() {
  (await cookies()).set(SESSION_COOKIE, "", { ...sessionCookieOptions(new Date(0)), maxAge: 0 });
}

export async function readSessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}
