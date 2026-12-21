import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import pg from "pg";
import { createJiti } from "jiti";

const { startupEnvironment } = await createJiti(import.meta.url).import("../src/server/env.ts");
startupEnvironment();
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL for db:migrate");
const { postgresConfig } = await createJiti(import.meta.url).import("../src/server/db.ts");
const client = new pg.Client(postgresConfig(process.env.DATABASE_URL));
const folder = new URL("../supabase/migrations/", import.meta.url);
try {
  await client.connect();
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(39832021)");
  await client.query("CREATE SCHEMA IF NOT EXISTS thirdbid_private");
  await client.query("CREATE TABLE IF NOT EXISTS thirdbid_private.migrations (name text PRIMARY KEY, checksum text NOT NULL)");
  for (const file of (await readdir(folder)).filter(f => f.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(file, folder), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const { rows } = await client.query("SELECT checksum FROM thirdbid_private.migrations WHERE name=$1", [file]);
    if (rows.length) {
      if (rows[0].checksum !== checksum) throw new Error("Applied migration changed");
      continue;
    }
    await client.query(sql);
    await client.query("INSERT INTO thirdbid_private.migrations VALUES ($1,$2)", [file, checksum]);
  }
  await client.query("COMMIT");
  console.log("ThirdBid migrations complete");
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("Migration failed", err.code ?? "Check migration files and connection");
  process.exitCode = 1;
} finally { await client.end(); }
