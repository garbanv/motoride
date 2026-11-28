/**
 * Auth service against a real Postgres (test database). Mail is captured instead of sent.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const sentMail: { to: string; text: string }[] = [];
vi.mock("@/server/providers/mailer", () => ({
  getMailer: () => ({ send: async (m: { to: string; text: string }) => void sentMail.push(m) }),
}));

const { sql } = await import("@/server/db/client");
const auth = await import("@/server/services/auth");
const sessions = await import("@/server/auth/session");
const { HttpError } = await import("@/server/http");

const meta = { ip: "203.0.113.7", userAgent: "vitest" };
const input = { username: "it_rider", displayName: "IT Rider", email: "it.rider@test.local", password: "correct-horse-1" };

async function reset() {
  await sql`DELETE FROM users WHERE email LIKE '%@test.local'`;
  await sql`DELETE FROM auth_rate_limits`;
  sentMail.length = 0;
}

beforeEach(reset);
afterAll(async () => {
  await reset();
  await sql.end();
});

describe("register", () => {
  it("creates the user, default preferences and a valid session", async () => {
    const { user, session } = await auth.register(input, meta);
    expect(user.username).toBe("it_rider");
    const [prefs] = await sql`SELECT units, theme FROM user_preferences WHERE user_id = ${user.id}`;
    expect(prefs).toMatchObject({ units: "metric", theme: "dark" });
    const validated = await sessions.validateSessionToken(session.token);
    expect(validated?.userId).toBe(user.id);
  });

  it("stores only a hash of the session token and an argon2id password hash", async () => {
    const { user, session } = await auth.register(input, meta);
    const rows = await sql`SELECT token_hash FROM sessions WHERE user_id = ${user.id}`;
    expect(rows).toHaveLength(1);
    expect(Buffer.from(rows[0]!.token_hash).toString("base64url")).not.toBe(session.token);
    const [u] = await sql`SELECT password_hash FROM users WHERE id = ${user.id}`;
    expect(u!.password_hash).toMatch(/^\$argon2id\$/);
  });

  it("rejects duplicate username and email with field errors", async () => {
    await auth.register(input, meta);
    const err = await auth.register({ ...input, username: "IT_RIDER", email: "IT.Rider@test.local" }, meta).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(409);
    expect(err.fields).toMatchObject({ username: expect.any(String), email: expect.any(String) });
  });
});

describe("login", () => {
  it("accepts email or username, case-insensitively", async () => {
    await auth.register(input, meta);
    await expect(auth.login({ identifier: "IT.RIDER@test.local", password: input.password }, meta)).resolves.toBeTruthy();
    await expect(auth.login({ identifier: "it_rider", password: input.password }, meta)).resolves.toBeTruthy();
  });

  it("returns the same error for wrong password and unknown user", async () => {
    await auth.register(input, meta);
    const a = await auth.login({ identifier: "it_rider", password: "nope-nope-nope" }, meta).catch((e) => e);
    const b = await auth.login({ identifier: "ghost_rider", password: "nope-nope-nope" }, meta).catch((e) => e);
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.message).toBe(b.message);
  });

  it("rate-limits repeated failures for one account", async () => {
    await auth.register(input, meta);
    for (let i = 0; i < 10; i++) {
      await auth.login({ identifier: "it_rider", password: "wrong-wrong" }, meta).catch(() => {});
    }
    const err = await auth.login({ identifier: "it_rider", password: input.password }, meta).catch((e) => e);
    expect(err.status).toBe(429);
  });
});

describe("sessions", () => {
  it("invalidates on logout and rejects garbage tokens", async () => {
    const { session } = await auth.register(input, meta);
    await sessions.invalidateSession(session.token);
    expect(await sessions.validateSessionToken(session.token)).toBeNull();
    expect(await sessions.validateSessionToken("garbage")).toBeNull();
  });

  it("deletes and rejects expired sessions", async () => {
    const { user, session } = await auth.register(input, meta);
    await sql`UPDATE sessions SET expires_at = now() - interval '1 minute' WHERE user_id = ${user.id}`;
    expect(await sessions.validateSessionToken(session.token)).toBeNull();
    expect(await sql`SELECT 1 FROM sessions WHERE user_id = ${user.id}`).toHaveLength(0);
  });

  it("slides the expiry when close to expiring", async () => {
    const { user, session } = await auth.register(input, meta);
    await sql`UPDATE sessions SET expires_at = now() + interval '2 days' WHERE user_id = ${user.id}`;
    const v = await sessions.validateSessionToken(session.token);
    expect(v!.expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);
  });
});

describe("password reset", () => {
  it("emails a single-use link, signs out all devices and accepts the new password", async () => {
    const { session: oldSession } = await auth.register(input, meta);

    await auth.requestPasswordReset(input.email, meta);
    expect(sentMail).toHaveLength(1);
    const token = decodeURIComponent(sentMail[0]!.text.match(/token=([^\s]+)/)![1]!);

    const newSession = await auth.resetPassword(token, "brand-new-password", meta);
    expect(await sessions.validateSessionToken(oldSession.token)).toBeNull();
    expect(await sessions.validateSessionToken(newSession.token)).not.toBeNull();

    await expect(auth.resetPassword(token, "another-password-1", meta)).rejects.toMatchObject({ status: 400 });
    await expect(auth.login({ identifier: "it_rider", password: "brand-new-password" }, meta)).resolves.toBeTruthy();
  });

  it("does not reveal whether an email exists", async () => {
    await expect(auth.requestPasswordReset("nobody@test.local", meta)).resolves.toBeUndefined();
    expect(sentMail).toHaveLength(0);
  });

  it("rejects expired tokens", async () => {
    const { user } = await auth.register(input, meta);
    await auth.requestPasswordReset(input.email, meta);
    const token = decodeURIComponent(sentMail[0]!.text.match(/token=([^\s]+)/)![1]!);
    await sql`UPDATE password_reset_tokens SET expires_at = now() - interval '1 minute' WHERE user_id = ${user.id}`;
    await expect(auth.resetPassword(token, "brand-new-password", meta)).rejects.toMatchObject({ status: 400 });
  });
});
