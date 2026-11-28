import postgres from "postgres";

/**
 * Shared Postgres client. Raw, parameterized SQL only (tagged templates).
 * Deliberately free of `server-only` so CLI scripts (migrate, seed) can import it;
 * it is never imported from client components.
 *
 * Created lazily on first use, so importing this module never requires DATABASE_URL
 * (e.g. during `next build` in a container without database access).
 */

declare global {
  var __motorideSql: postgres.Sql | undefined;
}

function createClient() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return postgres(url, {
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    idle_timeout: 30,
    connect_timeout: 10,
    // int8 (bigint) as a plain JS number: the values we store (counters, client_seq) stay far
    // below 2^53, and JSON can't serialise a real BigInt. (postgres.BigInt would return BigInt.)
    types: {
      int8: { to: 20, from: [20], serialize: (x: number | bigint) => String(x), parse: (x: string) => Number(x) },
    },
    transform: { undefined: null },
    onnotice: () => {},
  });
}

let client: postgres.Sql | undefined;
function getClient(): postgres.Sql {
  // Reuse across hot reloads in dev.
  client ??= globalThis.__motorideSql ?? createClient();
  if (process.env.NODE_ENV !== "production") globalThis.__motorideSql = client;
  return client;
}

/** Behaves exactly like a `postgres.Sql` instance (tagged template calls, helpers, .begin, .json …). */
export const sql = new Proxy((() => {}) as unknown as postgres.Sql, {
  apply: (_target, _this, args) => (getClient() as unknown as (...a: unknown[]) => unknown)(...args),
  get: (_target, prop) => {
    const c = getClient();
    const value = Reflect.get(c, prop);
    return typeof value === "function" ? value.bind(c) : value;
  },
});

export type Sql = postgres.Sql;
export type TransactionSql = postgres.TransactionSql;
