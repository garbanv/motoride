import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { HttpError } from "@/server/http";
import { findUserById, type UserRow } from "@/server/repositories/users";
import { avatarUrl } from "@/server/providers/storage";
import { readSessionToken, validateSessionToken } from "./session";

/**
 * Data Access Layer for "who is calling". Every server read/write that depends on the
 * user goes through here. Reads the session cookie → must be called inside a <Suspense>
 * boundary when used from a Server Component (Cache Components).
 */

export type CurrentUser = {
  id: string;
  username: string;
  email: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  profileVisibility: UserRow["profileVisibility"];
};

export function toCurrentUser(u: UserRow): CurrentUser {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    displayName: u.displayName,
    bio: u.bio,
    avatarUrl: avatarUrl(u.avatarKey),
    profileVisibility: u.profileVisibility,
  };
}

/** Per-request memoized. Returns null when signed out. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = await readSessionToken();
  if (!token) return null;
  const session = await validateSessionToken(token);
  if (!session) return null;
  const user = await findUserById(session.userId);
  return user ? toCurrentUser(user) : null;
});

/** For pages: redirect to /login when signed out. */
export async function requireUser(returnTo?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(returnTo ? `/login?next=${encodeURIComponent(returnTo)}` : "/login");
  return user;
}

/** For route handlers: 401 when signed out. */
export async function requireApiUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "unauthenticated", "Please sign in");
  return user;
}
