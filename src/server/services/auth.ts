import "server-only";
import { sql } from "@/server/db/client";
import { HttpError } from "@/server/http";
import { getDummyHash, hashPassword, verifyPassword } from "@/server/auth/password";
import { rateLimit, resetRateLimit } from "@/server/auth/rate-limit";
import { createSession, invalidateAllUserSessions } from "@/server/auth/session";
import { generateToken, hashToken } from "@/server/auth/tokens";
import { getMailer } from "@/server/providers/mailer";
import {
  findCredentials,
  findUserByEmail,
  getPasswordHash,
  insertUser,
  isUsernameOrEmailTaken,
  setPasswordHash,
} from "@/server/repositories/users";
import type { LoginInput, RegisterInput } from "@/lib/validation/auth";
import { REGISTRATION_OPEN } from "@/lib/registration";

type RequestMeta = { ip: string | null; userAgent: string | null };

const RESET_TOKEN_TTL_MIN = 30;

export async function register(input: RegisterInput, meta: RequestMeta) {
  if (!REGISTRATION_OPEN) throw new HttpError(403, "registration_closed", "Sign-ups are closed. Ask the owner for an account.");
  // Configurable so automated test runs (many sign-ups from one address) aren't throttled.
  await rateLimit(`register:ip:${meta.ip ?? "unknown"}`, Number(process.env.RATE_LIMIT_REGISTER_PER_HOUR ?? 10), 60 * 60);

  const taken = await isUsernameOrEmailTaken(input.username, input.email);
  if (taken.username || taken.email) {
    const fields: Record<string, string> = {};
    if (taken.username) fields.username = "This username is taken";
    // Revealing email existence on sign-up is unavoidable UX-wise; it's rate-limited above.
    if (taken.email) fields.email = "An account with this email already exists";
    throw new HttpError(409, "conflict", "Please check the highlighted fields", fields);
  }

  const passwordHash = await hashPassword(input.password);
  let user;
  try {
    user = await sql.begin((tx) =>
      insertUser(
        { username: input.username, email: input.email, displayName: input.displayName, passwordHash },
        tx,
      ),
    );
  } catch (err) {
    // Race with a concurrent registration.
    if ((err as { code?: string }).code === "23505") {
      throw new HttpError(409, "conflict", "Username or email already in use");
    }
    throw err;
  }

  const session = await createSession(user.id, meta);
  return { user, session };
}

export async function login(input: LoginInput, meta: RequestMeta) {
  const identifier = input.identifier.toLowerCase();
  await rateLimit(`login:ip:${meta.ip ?? "unknown"}`, 30, 15 * 60);
  await rateLimit(`login:id:${identifier}`, 10, 15 * 60);

  const creds = await findCredentials(identifier);
  // Always run a hash verification so timing doesn't reveal whether the account exists.
  const ok = await verifyPassword(creds?.passwordHash ?? (await getDummyHash()), input.password);
  if (!creds || !ok) {
    throw new HttpError(401, "invalid_credentials", "Incorrect email/username or password");
  }

  await resetRateLimit(`login:id:${identifier}`);
  const session = await createSession(creds.id, meta);
  return { userId: creds.id, session };
}

/** Always resolves the same way, whether or not the email exists. */
export async function requestPasswordReset(email: string, meta: RequestMeta) {
  await rateLimit(`forgot:ip:${meta.ip ?? "unknown"}`, 10, 60 * 60);
  await rateLimit(`forgot:email:${email}`, 3, 60 * 60);

  const user = await findUserByEmail(email);
  if (!user) return;

  const token = generateToken();
  await sql`DELETE FROM password_reset_tokens WHERE user_id = ${user.id}`;
  await sql`
    INSERT INTO password_reset_tokens (token_hash, user_id, expires_at)
    VALUES (${hashToken(token)}, ${user.id}, now() + make_interval(mins => ${RESET_TOKEN_TTL_MIN}))`;

  const link = `${process.env.APP_URL ?? "http://localhost:3001"}/reset-password?token=${encodeURIComponent(token)}`;
  await getMailer().send({
    to: user.email,
    subject: "Reset your MotoRide password",
    text:
      `Hi ${user.displayName},\n\n` +
      `Someone (hopefully you) asked to reset your MotoRide password.\n` +
      `Open this link within ${RESET_TOKEN_TTL_MIN} minutes to choose a new one:\n\n${link}\n\n` +
      `If you didn't ask for this, you can ignore this email — your password won't change.\n`,
  });
}

export async function resetPassword(token: string, newPassword: string, meta: RequestMeta) {
  await rateLimit(`reset:ip:${meta.ip ?? "unknown"}`, 20, 60 * 60);
  const passwordHash = await hashPassword(newPassword);

  const userId = await sql.begin(async (tx) => {
    const [row] = await tx<{ userId: string }[]>`
      UPDATE password_reset_tokens SET used_at = now()
      WHERE token_hash = ${hashToken(token)} AND used_at IS NULL AND expires_at > now()
      RETURNING user_id AS "userId"`;
    if (!row) return null;
    await setPasswordHash(row.userId, passwordHash, tx);
    await tx`DELETE FROM password_reset_tokens WHERE user_id = ${row.userId}`;
    return row.userId;
  });
  if (!userId) throw new HttpError(400, "invalid_token", "This reset link is invalid or has expired");

  // A password reset signs out every device, then signs this one in.
  await invalidateAllUserSessions(userId);
  return createSession(userId, meta);
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  keepToken: string,
) {
  await rateLimit(`changepw:user:${userId}`, 10, 60 * 60);
  const current = await getPasswordHash(userId);
  if (!current || !(await verifyPassword(current, currentPassword))) {
    throw new HttpError(422, "validation_failed", "Current password is incorrect", {
      currentPassword: "Current password is incorrect",
    });
  }
  await setPasswordHash(userId, await hashPassword(newPassword));
  await invalidateAllUserSessions(userId, keepToken);
}
