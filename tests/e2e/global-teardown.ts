import postgres from "postgres";

/** Remove accounts created by the e2e suite. */
export default async function teardown() {
  const sql = postgres(process.env.DATABASE_URL ?? "postgres://motoride:motoride@localhost:5441/motoride", { max: 1 });
  await sql`DELETE FROM users WHERE email LIKE ${"%@e2e.test.local"}`;
  await sql`DELETE FROM auth_rate_limits`;
  await sql.end();
}
