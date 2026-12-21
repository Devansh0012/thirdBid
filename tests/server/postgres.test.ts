import { randomUUID, randomInt } from "node:crypto";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { Pool } from "pg";

import { postgres, setTestDb } from "@/server/db";
import { financeDecision } from "@/server/comparison";
import { appLedger } from "@/server/ai/budget";

it.runIf(process.env.TEST_REAL_PG==="1")("migrates and seeds twice then races two independent Postgres sessions",async () => {
  const {default:EmbeddedPostgres} = await import("embedded-postgres");
  const port = randomInt(25000,48000);
  const password = randomUUID();
  const databaseDir = mkdtempSync(join(tmpdir(),"thirdbid-pg-"));
  const server = new EmbeddedPostgres({databaseDir,port,user:"postgres",password,authMethod:"scram-sha-256",
    postgresFlags:["-h","127.0.0.1","-k",databaseDir],persistent:false,onLog:()=>{},onError:()=>{}});
  const url = "postgresql://postgres:"+password+"@127.0.0.1:"+port+"/postgres";
  const pool = new Pool({connectionString:url,max:2});
  try {
    await server.initialise();
    await server.start();
    await pool.query(`
      CREATE ROLE authenticated;
      CREATE ROLE anon;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
      CREATE PUBLICATION supabase_realtime;
    `);
    for (let i=0;i<2;i++) execFileSync(process.execPath,["scripts/migrate.mjs"],{env:{...process.env,DATABASE_URL:url}});
    const store = postgres(pool);
    setTestDb(store);
    const reservations = await Promise.allSettled([appLedger().reserve(15e9),appLedger().reserve(15e9)]);
    expect(reservations.filter(r=>r.status==="fulfilled")).toHaveLength(1);
    expect((await pool.query("SELECT debited::text AS used FROM thirdbid_private.ai_spend_monthly")).rows).toEqual([{used:"15000000000"}]);
    const ids = await runSeedTwice(url,pool);
    expect((await pool.query("SELECT count(*)::int AS n FROM procurement_requests")).rows[0].n).toBe(5);
    expect((await pool.query("SELECT count(*)::int AS n FROM purchase_orders")).rows[0].n).toBe(2);
    const {rows:[pending]} = await pool.query(`SELECT a.id,r.org_id FROM approvals a JOIN procurement_requests r
      ON r.id=a.request_id WHERE a.status='PENDING'`);
    const pids = new Set<number>();
    let release!:()=>void;
    const ready = new Promise<void>(resolve => {release=resolve;});
    setTestDb({...store,tx:run=>store.tx(async sql=>{
      const [row] = await sql.query<{pid:number}>("SELECT pg_backend_pid() AS pid");
      pids.add(row!.pid);
      if (pids.size===2) release();
      await ready;
      return run(sql);
    })});
    const approve = () => financeDecision(pending.id,{orgId:pending.org_id,userId:ids.finance,role:"FINANCE_APPROVER"},{decision:"APPROVE"});
    const [a,b] = await Promise.all([approve(),approve()]);
    expect(pids.size).toBe(2);
    expect(a.order?.poNumber).toMatch(/^SANDBOX-PO-/);
    expect(a.order).toEqual(b.order);
    expect((await pool.query("SELECT count(*)::int AS n FROM purchase_orders WHERE approval_id=$1",[pending.id])).rows[0].n).toBe(1);
  } finally {
    await pool.end();
    await server.stop();
  }
},90000);

// Keep both the Auth endpoint and the CLI output directory isolated from real credentials.
async function runSeedTwice(databaseUrl:string,pool:Pool) {
  const cwd = mkdtempSync(join(tmpdir(),"thirdbid-cli-"));
  const accounts = new Map<string,{id:string;email:string;app_metadata:unknown}>();
  const api = createServer(async (req,res) => {
    res.setHeader("Content-Type","application/json");
    if (req.method==="GET") {
      res.end(JSON.stringify({users:[...accounts.values()]}));
      return;
    }
    let body="";
    for await (const chunk of req) body+=chunk;
    const data=JSON.parse(body);
    if (req.method==="POST") {
      const id=randomUUID();
      await pool.query("INSERT INTO auth.users VALUES ($1)",[id]);
      const user={id,email:data.email,app_metadata:data.app_metadata};
      accounts.set(id,user);
      res.end(JSON.stringify(user));
    } else {
      const id=req.url!.split("/").at(-1)!;
      res.end(JSON.stringify(accounts.get(id)));
    }
  });
  await new Promise<void>(resolve=>api.listen(0,"127.0.0.1",resolve));
  try {
    const address=api.address();
    if (!address || typeof address==="string") throw new Error("Auth stand-in unavailable");
    const env={...process.env,NODE_ENV:"development",QUOTIENT_ENV:"demo",ALLOW_DEV_SEED:"1",DATABASE_URL:databaseUrl,
      NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:"+address.port,SUPABASE_SERVICE_ROLE_KEY:randomUUID(),
      APP_BASE_URL:"http://localhost:3000"};
    const command = (mode:"production"|"development") => promisify(execFile)(process.execPath,[join(process.cwd(),"scripts/seed.mjs")],{cwd,env:{...env,NODE_ENV:mode}});
    await expect(command("production")).rejects.toMatchObject({code:1});
    const seed=async () => {
      const {stdout} = await command("development");
      const file=join(cwd,".demo-credentials.json");
      expect(statSync(file).mode & 0o777).toBe(0o600);
      const result=JSON.parse(readFileSync(file,"utf8"));
      expect(result.users.length).toBe(4);
      expect(result.invitations.length).toBe(3);
      expect(stdout.includes(result.users[0].password) || stdout.includes("#token=")).toBe(false);
      return result;
    };
    const first=await seed();
    const next=await seed();
    expect(first.invitations[0].url===next.invitations[0].url).toBe(false);
    expect(first.users[0].password===next.users[0].password).toBe(false);
    expect(accounts.size).toBe(4);
    return {finance:[...accounts.values()].find(u=>u.email.startsWith("finance."))!.id};
  } finally {
    api.close();
    rmSync(cwd,{recursive:true,force:true});
  }
}

it("Q3 blocks direct fixture entry before production data can be touched", async () => {
  const { seedFixtures } = await import("../../scripts/fixtures");
  const old = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = "production";
    await expect(seedFixtures({ query: async () => { throw new Error("Unexpected SQL"); } },
      { admin: randomUUID(), manager: randomUUID(), finance: randomUUID(), orbit: randomUUID() },
      "http://localhost:3000")).rejects.toThrow(/Demo seed requires/);
  } finally {
    if (old === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = old;
  }
});

it("Q3 seed requires matching explicit remote references for both services", async () => {
  const { checkSeedTargets } = await import("../../scripts/fixtures");
  const local = { NODE_ENV: "development", ALLOW_DEV_SEED: "1",
    DATABASE_URL: "postgresql://127.0.0.1:5432/postgres", NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" };
  const remote = { ...local, DATABASE_URL: "postgresql://db.sample.supabase.co/postgres",
    NEXT_PUBLIC_SUPABASE_URL: "https://sample.supabase.co" };
  expect(() => checkSeedTargets(local)).not.toThrow();
  expect(() => checkSeedTargets({ ...remote, ALLOW_REMOTE_DEMO_SEED: "sample" })).not.toThrow();
  for (const e of [remote, { ...remote, ALLOW_REMOTE_DEMO_SEED: "other" },
    { ...remote, DATABASE_URL: local.DATABASE_URL, ALLOW_REMOTE_DEMO_SEED: "sample" },
    { ...local, DATABASE_URL: local.DATABASE_URL + "?host=other.invalid" },
    { ...local, NODE_ENV: "production" }, { ...local, ALLOW_DEV_SEED: "" }]) {
    expect(() => checkSeedTargets(e)).toThrow(/Demo seed requires/);
  }
});

it("Q4 applies verified TLS to remote pg clients and blocks URL overrides", async () => {
  const { postgresConfig } = await import("@/server/db");
  const server = "postgresql://db.sample.supabase.co/postgres";
  expect(postgresConfig("postgresql://127.0.0.1:5432/postgres", "")).not.toHaveProperty("ssl");
  for (const url of [server, server+"?sslmode=verify-full", "postgresql://db.example.org/app"]) {
    const config = postgresConfig(url, "");
    expect(config.ssl).toMatchObject({ rejectUnauthorized: true });
    expect(config.connectionString).not.toContain("sslmode");
  }
  for (const option of ["sslmode=disable", "sslmode=require", "sslmode=no-verify", "ssl=false", "sslrootcert=local",
    "host=localhost", "sslmode=verify-full&sslmode=disable"]) {
    expect(() => postgresConfig(server+"?"+option,"")).toThrow(/PostgreSQL/);
  }
});
