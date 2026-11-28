/**
 * Minimal SQL migration runner.
 *   npm run db:migrate         apply pending db/migrations/*.sql in order
 *   npm run db:migrate -- --status
 *   npm run db:reset           drop everything and re-apply (dev only)
 *
 * Each migration runs in its own transaction; a checksum guards against
 * editing a migration after it was applied.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";

const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");
const LOCK_ID = 727_1001;

async function main() {
  const args = new Set(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = postgres(url, { max: 1, onnotice: () => {} });

  try {
    if (args.has("--reset")) {
      if (process.env.NODE_ENV === "production") throw new Error("Refusing to reset in production");
      console.log("⚠ dropping schema public");
      await sql.unsafe(
        "DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO public;",
      );
    }

    await sql`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       text PRIMARY KEY,
        checksum   text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`;

    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
    const applied = new Map(
      (await sql<{ name: string; checksum: string }[]>`SELECT name, checksum FROM schema_migrations`).map(
        (r) => [r.name, r.checksum],
      ),
    );

    if (args.has("--status")) {
      for (const f of files) console.log(`${applied.has(f) ? "✔" : "·"} ${f}`);
      return;
    }

    await sql`SELECT pg_advisory_lock(${LOCK_ID})`;
    let count = 0;
    for (const file of files) {
      const body = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
      const checksum = createHash("sha256").update(body).digest("hex");
      const prev = applied.get(file);
      if (prev) {
        if (prev !== checksum) throw new Error(`Migration ${file} was modified after being applied`);
        continue;
      }
      process.stdout.write(`→ ${file} … `);
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`INSERT INTO schema_migrations (name, checksum) VALUES (${file}, ${checksum})`;
      });
      console.log("ok");
      count++;
    }
    await sql`SELECT pg_advisory_unlock(${LOCK_ID})`;
    console.log(count ? `Applied ${count} migration(s).` : "Database is up to date.");
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
