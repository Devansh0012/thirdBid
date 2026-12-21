import { readFileSync } from "node:fs";
import { Pool, type PoolClient } from "pg";
import { createHash, randomBytes } from "node:crypto";

export const token = () => randomBytes(32).toString("hex");
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export interface Sql {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}
export interface Db extends Sql {
  tx<T>(run: (sql: Sql) => Promise<T>): Promise<T>;
}

function queries(client: Pool | PoolClient): Sql {
  return { async query<T>(sql: string, params?: unknown[]) {
    return (await client.query(sql, params)).rows as T[];
  } };
}

export function postgres(pool: Pool): Db {
  return {
    ...queries(pool),
    async tx(run) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await run(queries(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    },
  };
}

/** pg URL TLS parameters can replace the supplied ssl object. Handle them here. */
export function postgresConfig(raw: string, rootCert = process.env.PGSSLROOTCERT) {
  const invalid = new Error("Invalid PostgreSQL URL or insecure connection options.");
  let uri: URL;
  try { uri = new URL(raw); } catch { throw invalid; }
  if (!["postgres:", "postgresql:"].includes(uri.protocol) || !uri.hostname) throw invalid;
  for (const [key, value] of uri.searchParams) {
    if (key === "sslmode" && value === "verify-full") continue;
    if (/^(ssl|host|connectionstring|service)/i.test(key)) throw invalid;
  }
  const verify = uri.searchParams.has("sslmode");
  uri.searchParams.delete("sslmode");
  const connectionString = uri.href;
  if (!verify && ["127.0.0.1", "localhost", "[::1]"].includes(uri.hostname)) return { connectionString };
  const ca = rootCert ? readFileSync(rootCert, "utf8") : undefined;
  return { connectionString, ssl: { rejectUnauthorized: true, ca } };
}

let instance: Db | undefined;
export function setTestDb(value: Db) {
  if (process.env.NODE_ENV !== "test") throw new Error("Test only");
  instance = value;
}
export function db(): Db {
  if (!instance) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL missing");
    const pool = new Pool({ ...postgresConfig(process.env.DATABASE_URL), max: 5, min: 1,
      idleTimeoutMillis: 90000, connectionTimeoutMillis: 8000 });
    pool.on("error", () => console.error("Idle PostgreSQL connection lost"));
    instance = postgres(pool);
  }
  return instance;
}

export function money(value: number | string): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new RangeError("Unsafe paise amount");
  return result;
}
