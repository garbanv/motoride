/**
 * Creates (if needed) and migrates the test database before the suite runs.
 * Uses TEST_DATABASE_URL or postgres://…/motoride_test on the docker-compose Postgres.
 */
import { execFileSync } from "node:child_process";
import postgres from "postgres";

export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://motoride:motoride@localhost:5441/motoride_test");
  const dbName = url.pathname.slice(1);
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const sql = postgres(admin.toString(), { max: 1, onnotice: () => {} });
  try {
    const [exists] = await sql`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
    if (!exists) await sql.unsafe(`CREATE DATABASE "${dbName}"`);
  } finally {
    await sql.end();
  }
  execFileSync("npx", ["tsx", "scripts/migrate.ts"], {
    env: { ...process.env, DATABASE_URL: url.toString() },
    stdio: "inherit",
  });
}
