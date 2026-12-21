import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { mkdir, open, rename } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { createJiti } from "jiti";
import pg from "pg";

const { startupEnvironment } = await createJiti(import.meta.url).import("../src/server/env.ts");
startupEnvironment();
const env = process.env;
const SECRET = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
if (env.NODE_ENV === "production" || env.VERCEL_ENV === "production" || env.ALLOW_DEV_SEED !== "1") {
  throw new Error("Demo seed requires ALLOW_DEV_SEED=1 outside production.");
}
if (!env.NEXT_PUBLIC_SUPABASE_URL || !SECRET || !env.DATABASE_URL) {
  throw new Error("Configure Supabase URL, service role key and DATABASE_URL for demo seed.");
}

const jiti = createJiti(import.meta.url,{alias:{"@":fileURLToPath(new URL("../src",import.meta.url))}});
const { accounts, seedFixtures, checkSeedTargets } = await jiti.import("./fixtures.ts");
checkSeedTargets(env);
const { postgres, postgresConfig } = await jiti.import("../src/server/db.ts");
const { auth: { admin } } = createClient(env.NEXT_PUBLIC_SUPABASE_URL,SECRET,
  {auth:{persistSession:false,autoRefreshToken:false}});
const pool = new pg.Pool({ ...postgresConfig(env.DATABASE_URL), max: 1 });
try {
  await pool.query("SELECT id FROM procurement_requests LIMIT 0");
  const existing = new Map();
  for (let page=1; ;page++) {
    const {data,error} = await admin.listUsers({page,perPage:100});
    if (error) throw error;
    for (const user of data.users) existing.set(user.email?.toLowerCase(),user);
    if (data.users.length<100) break;
  }
  const ids = {};
  const users = [];
  for (const account of accounts) {
    const user = existing.get(account.email);
    if (user && user.app_metadata.thirdbid_fixture !== true) throw new Error("Non-demo account conflict");
    const password = randomBytes(24).toString("base64url")+"a1!";
    const result = user ? await admin.updateUserById(user.id,{password,email_confirm:true})
      : await admin.createUser({email:account.email,password,email_confirm:true,
          app_metadata:{thirdbid_fixture:true},user_metadata:{full_name:account.name}});
    if (result.error) throw result.error;
    ids[account.key] = result.data.user.id;
    users.push({...account,password});
  }
  const invitations = await postgres(pool).tx(sql => seedFixtures(sql,ids,env.APP_BASE_URL || "http://localhost:3000"));
  const file = ".demo-credentials.json";
  const temp = "supabase/.temp";
  await mkdir(temp,{recursive:true,mode:0o700});
  const staging = temp+"/credentials-"+randomBytes(8).toString("hex");
  const handle = await open(staging,"wx",0o600);
  try { await handle.writeFile(JSON.stringify({users,invitations},null,2)+"\n"); }
  finally { await handle.close(); }
  await rename(staging,file);
  console.log("Demo ready. Open .demo-credentials.json locally. Keep it private.");
} catch (error) {
  console.error("Seed failed. Check demo auth, migration and database settings.",error.code ?? error.status ?? "");
  process.exitCode=1;
} finally { await pool.end(); }
