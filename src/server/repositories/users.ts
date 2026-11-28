import "server-only";
import { sql, type Sql, type TransactionSql } from "@/server/db/client";
import type { Preferences, UpdateProfileInput } from "@/lib/validation/profile";

type Db = Sql | TransactionSql;

export type UserRow = {
  id: string;
  username: string;
  email: string;
  displayName: string;
  bio: string | null;
  avatarKey: string | null;
  profileVisibility: "private" | "unlisted" | "public";
  emailVerifiedAt: Date | null;
  createdAt: Date;
};

// A function (not a constant) so importing this module never touches the DB client.
const USER_COLUMNS = () => sql`
  id, username::text AS username, email::text AS email, display_name AS "displayName", bio,
  avatar_key AS "avatarKey", profile_visibility AS "profileVisibility",
  email_verified_at AS "emailVerifiedAt", created_at AS "createdAt"`;

export async function findUserById(id: string, db: Db = sql): Promise<UserRow | null> {
  const [row] = await db<UserRow[]>`SELECT ${USER_COLUMNS()} FROM users WHERE id = ${id}`;
  return row ?? null;
}

export async function findUserByUsername(username: string): Promise<UserRow | null> {
  const [row] = await sql<UserRow[]>`SELECT ${USER_COLUMNS()} FROM users WHERE username = ${username}`;
  return row ?? null;
}

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  const [row] = await sql<UserRow[]>`SELECT ${USER_COLUMNS()} FROM users WHERE email = ${email}`;
  return row ?? null;
}

/** For login: look up by email or username, including the password hash. */
export async function findCredentials(
  identifier: string,
): Promise<{ id: string; passwordHash: string } | null> {
  const [row] = await sql<{ id: string; passwordHash: string }[]>`
    SELECT id, password_hash AS "passwordHash" FROM users
    WHERE email = ${identifier} OR username = ${identifier}
    LIMIT 1`;
  return row ?? null;
}

export async function getPasswordHash(userId: string): Promise<string | null> {
  const [row] = await sql<{ h: string }[]>`SELECT password_hash AS h FROM users WHERE id = ${userId}`;
  return row?.h ?? null;
}

export async function isUsernameOrEmailTaken(username: string, email: string) {
  const rows = await sql<{ username: boolean; email: boolean }[]>`
    SELECT (username = ${username}) AS username, (email = ${email}) AS email
    FROM users WHERE username = ${username} OR email = ${email}`;
  return {
    username: rows.some((r) => r.username),
    email: rows.some((r) => r.email),
  };
}

export async function insertUser(
  input: { username: string; email: string; displayName: string; passwordHash: string },
  db: Db = sql,
): Promise<UserRow> {
  const [row] = await db<UserRow[]>`
    INSERT INTO users (username, email, display_name, password_hash)
    VALUES (${input.username}, ${input.email}, ${input.displayName}, ${input.passwordHash})
    RETURNING ${USER_COLUMNS()}`;
  await db`INSERT INTO user_preferences (user_id) VALUES (${row!.id})`;
  return row!;
}

export async function updateUserProfile(userId: string, input: UpdateProfileInput): Promise<UserRow> {
  const patch: Record<string, unknown> = {};
  if (input.username !== undefined) patch.username = input.username;
  if (input.displayName !== undefined) patch.display_name = input.displayName;
  if (input.bio !== undefined) patch.bio = input.bio || null;
  if (input.profileVisibility !== undefined) patch.profile_visibility = input.profileVisibility;
  if (Object.keys(patch).length === 0) return (await findUserById(userId))!;
  const [row] = await sql<UserRow[]>`
    UPDATE users SET ${sql(patch)} WHERE id = ${userId} RETURNING ${USER_COLUMNS()}`;
  return row!;
}

export async function setAvatarKey(userId: string, key: string | null): Promise<string | null> {
  const [prev] = await sql<{ avatarKey: string | null }[]>`
    UPDATE users u SET avatar_key = ${key}
    FROM (SELECT avatar_key FROM users WHERE id = ${userId}) old
    WHERE u.id = ${userId}
    RETURNING old.avatar_key AS "avatarKey"`;
  return prev?.avatarKey ?? null;
}

export async function setPasswordHash(userId: string, passwordHash: string, db: Db = sql) {
  await db`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${userId}`;
}

// ───────────── preferences ─────────────

export async function getPreferences(userId: string): Promise<Preferences> {
  const [row] = await sql<Preferences[]>`
    SELECT units, theme, voice_enabled AS "voiceEnabled", voice_language AS "voiceLanguage",
           off_route_strategy AS "offRouteStrategy", auto_reroute AS "autoReroute",
           stop_approach_notice_m AS "stopApproachNoticeM", auto_depart_stops AS "autoDepartStops",
           routing_defaults AS "routingDefaults"
    FROM user_preferences WHERE user_id = ${userId}`;
  if (row) return row;
  // Self-heal if the row is missing (e.g. user created before preferences existed).
  await sql`INSERT INTO user_preferences (user_id) VALUES (${userId}) ON CONFLICT DO NOTHING`;
  return getPreferences(userId);
}

export async function updatePreferences(userId: string, input: Partial<Preferences>): Promise<Preferences> {
  const map: Record<keyof Preferences, string> = {
    units: "units",
    theme: "theme",
    voiceEnabled: "voice_enabled",
    voiceLanguage: "voice_language",
    offRouteStrategy: "off_route_strategy",
    autoReroute: "auto_reroute",
    stopApproachNoticeM: "stop_approach_notice_m",
    autoDepartStops: "auto_depart_stops",
    routingDefaults: "routing_defaults",
  };
  const patch: Record<string, unknown> = {};
  for (const [k, col] of Object.entries(map) as [keyof Preferences, string][]) {
    if (input[k] !== undefined) patch[col] = k === "routingDefaults" ? sql.json(input[k]) : input[k];
  }
  if (Object.keys(patch).length) {
    await sql`UPDATE user_preferences SET ${sql(patch)} WHERE user_id = ${userId}`;
  }
  return getPreferences(userId);
}
