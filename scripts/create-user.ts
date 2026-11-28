/**
 * Create a rider account (sign-ups are closed while testing).
 *
 *   Local:      npm run user:create -- --username marta --email marta@example.com --name "Marta"
 *   Production: docker compose -f docker-compose.prod.yml exec app node tools/create-user.mjs --username … --email … --name …
 *
 * Prints a one-time password; the rider changes it in Settings → Account.
 * `--reset-password` gives an existing account (by username) a new one-time password instead.
 */
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { hashPassword } from "../src/server/auth/password";
import { sql } from "../src/server/db/client";
import { displayNameSchema, emailSchema, usernameSchema } from "../src/lib/validation/auth";

const { values } = parseArgs({
  options: {
    username: { type: "string" },
    email: { type: "string" },
    name: { type: "string" },
    "reset-password": { type: "boolean", default: false },
  },
});

/** Readable, ~72 bits: three groups of four from an unambiguous alphabet. */
function oneTimePassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(12);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
}

async function main() {
  const username = usernameSchema.parse(values.username);
  const password = oneTimePassword();
  const passwordHash = await hashPassword(password);

  if (values["reset-password"]) {
    const rows = await sql`UPDATE users SET password_hash = ${passwordHash} WHERE username = ${username} RETURNING id`;
    if (!rows.length) throw new Error(`No user "${username}"`);
    await sql`DELETE FROM sessions WHERE user_id = ${rows[0]!.id}`;
    console.log(`New one-time password for ${username}: ${password}`);
    return;
  }

  const email = emailSchema.parse(values.email);
  const displayName = displayNameSchema.parse(values.name ?? username);
  const [taken] = await sql`SELECT 1 FROM users WHERE username = ${username} OR email = ${email}`;
  if (taken) throw new Error("That username or email already has an account");

  await sql.begin(async (tx) => {
    const [user] = await tx`
      INSERT INTO users (username, email, display_name, password_hash)
      VALUES (${username}, ${email}, ${displayName}, ${passwordHash}) RETURNING id`;
    await tx`INSERT INTO user_preferences (user_id) VALUES (${user!.id})`;
  });
  console.log(`Created ${username} <${email}>`);
  console.log(`One-time password: ${password}   (change it in Settings → Account)`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => sql.end());
