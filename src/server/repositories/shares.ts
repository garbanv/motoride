import "server-only";
import { randomBytes } from "node:crypto";
import { sql } from "@/server/db/client";
import { HttpError } from "@/server/http";
import { getRouteDocument, type RouteDocument } from "./route-documents";

export type ShareLink = {
  id: string;
  token: string;
  allowCopy: boolean;
  expiresAt: Date | null;
  viewCount: number;
  createdAt: Date;
};

export type UserShare = { userId: string; username: string; displayName: string; createdAt: Date };

async function assertOwner(ownerId: string, routeId: string) {
  const [r] = await sql`SELECT 1 FROM routes WHERE id = ${routeId} AND owner_id = ${ownerId}`;
  if (!r) throw new HttpError(404, "not_found", "Route not found");
}

/** 128-bit unguessable token, URL-safe (22 chars). */
function newToken() {
  return randomBytes(16).toString("base64url");
}

export async function createShareLink(
  ownerId: string,
  routeId: string,
  opts: { allowCopy: boolean; expiresInDays?: number | null },
): Promise<ShareLink> {
  await assertOwner(ownerId, routeId);
  const [row] = await sql<ShareLink[]>`
    INSERT INTO route_shares (route_id, shared_by, share_token, allow_copy, expires_at)
    VALUES (${routeId}, ${ownerId}, ${newToken()}, ${opts.allowCopy},
            ${opts.expiresInDays ? sql`now() + make_interval(days => ${opts.expiresInDays})` : null})
    RETURNING id, share_token AS token, allow_copy AS "allowCopy", expires_at AS "expiresAt",
              view_count AS "viewCount", created_at AS "createdAt"`;
  return row!;
}

export async function listShareLinks(ownerId: string, routeId: string): Promise<ShareLink[]> {
  await assertOwner(ownerId, routeId);
  return sql<ShareLink[]>`
    SELECT id, share_token AS token, allow_copy AS "allowCopy", expires_at AS "expiresAt",
           view_count AS "viewCount", created_at AS "createdAt"
    FROM route_shares
    WHERE route_id = ${routeId} AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
    ORDER BY created_at DESC`;
}

export async function revokeShareLink(ownerId: string, shareId: string) {
  const rows = await sql`
    UPDATE route_shares s SET revoked_at = now()
    FROM routes r
    WHERE s.id = ${shareId} AND r.id = s.route_id AND r.owner_id = ${ownerId} AND s.revoked_at IS NULL
    RETURNING s.id`;
  if (!rows.length) throw new HttpError(404, "not_found", "Share link not found");
}

/**
 * Resolve a share token. A valid link grants *view* access to the route whatever its visibility
 * (that's the point of sharing a private route); copying depends on `allowCopy`.
 */
export async function resolveShareToken(token: string, opts: { countView?: boolean } = {}): Promise<{ route: RouteDocument; allowCopy: boolean } | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const [share] = await sql<{ id: string; routeId: string; ownerId: string; allowCopy: boolean }[]>`
    SELECT s.id, s.route_id AS "routeId", r.owner_id AS "ownerId", s.allow_copy AS "allowCopy"
    FROM route_shares s JOIN routes r ON r.id = s.route_id
    WHERE s.share_token = ${token} AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at > now())`;
  if (!share) return null;
  // Load as the owner (the link stands in for their permission).
  const route = await getRouteDocument(share.routeId, share.ownerId, { ownerOnly: true });
  if (!route) return null;
  if (opts.countView) await sql`UPDATE route_shares SET view_count = view_count + 1 WHERE id = ${share.id}`;
  return { route, allowCopy: share.allowCopy };
}

// ───────────── sharing with named riders ─────────────

export async function shareWithUser(ownerId: string, routeId: string, username: string): Promise<UserShare> {
  await assertOwner(ownerId, routeId);
  const [user] = await sql<{ id: string; username: string; displayName: string }[]>`
    SELECT id, username::text AS username, display_name AS "displayName" FROM users WHERE username = ${username}`;
  if (!user) throw new HttpError(404, "not_found", "No rider with that username", { username: "No rider with that username" });
  if (user.id === ownerId) throw new HttpError(422, "validation_failed", "That's you", { username: "That's you" });
  const [row] = await sql<{ createdAt: Date }[]>`
    INSERT INTO route_user_shares (route_id, user_id, shared_by) VALUES (${routeId}, ${user.id}, ${ownerId})
    ON CONFLICT (route_id, user_id) DO UPDATE SET shared_by = EXCLUDED.shared_by
    RETURNING created_at AS "createdAt"`;
  return { userId: user.id, username: user.username, displayName: user.displayName, createdAt: row!.createdAt };
}

export async function listUserShares(ownerId: string, routeId: string): Promise<UserShare[]> {
  await assertOwner(ownerId, routeId);
  return sql<UserShare[]>`
    SELECT u.id AS "userId", u.username::text AS username, u.display_name AS "displayName", s.created_at AS "createdAt"
    FROM route_user_shares s JOIN users u ON u.id = s.user_id
    WHERE s.route_id = ${routeId} ORDER BY s.created_at DESC`;
}

export async function unshareWithUser(ownerId: string, routeId: string, userId: string) {
  await assertOwner(ownerId, routeId);
  await sql`DELETE FROM route_user_shares WHERE route_id = ${routeId} AND user_id = ${userId}`;
}

export async function setVisibility(ownerId: string, routeId: string, visibility: "private" | "unlisted" | "public") {
  const rows = await sql`UPDATE routes SET visibility = ${visibility} WHERE id = ${routeId} AND owner_id = ${ownerId} RETURNING id`;
  if (!rows.length) throw new HttpError(404, "not_found", "Route not found");
}
