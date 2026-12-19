import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import type { Db, Sql } from "@/server/db";

export async function database(directory?:string, reopen=false) {
  const pg = new PGlite(directory);
  await pg.waitReady;
  if (!reopen) {
  await pg.exec(`
    CREATE ROLE authenticated;
    CREATE ROLE anon;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.uid',true)::uuid $$;
  `);
  for (const file of (await readdir("supabase/migrations")).filter(f => f.endsWith(".sql")).sort()) {
    await pg.exec(await readFile("supabase/migrations/" + file, "utf8"));
  }
  }
  function wrap(client: Pick<PGlite, "query">): Sql {
    return { async query<T>(sql: string, params?: unknown[]) { return (await client.query<T>(sql,params)).rows; } };
  }
  const db: Db = { ...wrap(pg), tx: run => pg.transaction(tx => run(wrap(tx))) };
  return { pg, db };
}
