// Disposable local infrastructure for browser QA: embedded PostgreSQL + a local Supabase Auth stand-in.
// Usage: node tests/e2e/local-stack.mjs [--fresh]   (writes .local-stack/env, keeps running until Ctrl-C)
// Then:  node --env-file=.local-stack/env node_modules/next/dist/bin/next start -p 3000
// Nothing here talks to a remote service. Provider keys are deliberately left blank.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import pg from "pg";
import EmbeddedPostgres from "embedded-postgres";
import { startLocalAuth } from "./local-auth.mjs";

const root = resolve(new URL("../..", import.meta.url).pathname);
const dir = join(root, ".local-stack");
const pgPort = Number(process.env.LOCAL_PG_PORT ?? 54329);
const authPort = Number(process.env.LOCAL_AUTH_PORT ?? 54321);
if (process.argv.includes("--fresh")) rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true, mode: 0o700 });
const dataDir = join(dir, "pg");
const fresh = !existsSync(join(dataDir, "PG_VERSION"));
const password = "local-only-" + (process.env.LOCAL_PG_PASSWORD ?? "qa");
const server = new EmbeddedPostgres({ databaseDir: dataDir, port: pgPort, user: "postgres", password, authMethod: "scram-sha-256",
  postgresFlags: ["-h", "127.0.0.1", "-k", dataDir], persistent: true, onLog: () => {}, onError: () => {} });
if (fresh) await server.initialise();
await server.start();
const url = `postgresql://postgres:${password}@127.0.0.1:${pgPort}/postgres`;
const pool = new pg.Pool({ connectionString: url, max: 2 });
await pool.query("CREATE TABLE IF NOT EXISTS auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now())").catch(() => {});
if (fresh) {
  await pool.query(`CREATE ROLE authenticated; CREATE ROLE anon; CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE TABLE auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now());
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
    CREATE PUBLICATION supabase_realtime;`);
}
const secret = "local-secret-" + randomBytes(16).toString("hex");
const env = {
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${authPort}`,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "local-publishable-key",
  SUPABASE_SECRET_KEY: secret,
  DATABASE_URL: url,
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  APP_BASE_URL: "http://localhost:3000",
  OPENAI_API_KEY: "",
  CRUSTDATA_API_KEY: "",
  ALLOW_DEV_SEED: "1",
  QUOTIENT_ENV: "demo",
  IDEMPOTENCY_ENC_KEY: randomBytes(32).toString("base64"),
};
// Migrations validate the whole environment, so run them with the same demo environment the app gets.
execFileSync(process.execPath, [join(root, "scripts/migrate.mjs")], { env: { ...process.env, ...env }, stdio: "inherit" });
const auth = await startLocalAuth({ port: authPort, pool, secret });
writeFileSync(join(dir, "env"), Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
console.log(`Local stack ready. Postgres :${pgPort}, auth stand-in :${authPort}. Env file: .local-stack/env (auth users reset on restart: run with --fresh).`);
const stop = async () => { auth.server.close(); await pool.end(); await server.stop(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
