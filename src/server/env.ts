import { z } from "zod";
import { statSync } from "node:fs";

type Vars=Record<string,string|undefined>;
const sydney="fufnmchoipxsohtfghpx";
const stage=z.enum(["demo","staging","production"]);
const ai=z.enum(["off","synthetic","customer"]).default("off");
export const replayKey=z.base64().refine(s=>Buffer.from(s,"base64").length===32 &&
  Buffer.from(s,"base64").toString("base64")===s);

function checkUrl(value:string|undefined, hosted:boolean, blockSydney:boolean, db=false, cert=false) {
  if(!value) return !hosted;
  try {
    const u=new URL(value);
    if(!u.hostname || blockSydney && [u.hostname,u.username].some(v=>
      decodeURIComponent(v).toLowerCase().includes(sydney))) return false;
    if (!db) return !u.username && !u.password && (u.protocol==="https:" || (!hosted && u.protocol==="http:"));
    if (!["postgresql:","postgres:"].includes(u.protocol)) return false;
    for (const [k,v] of u.searchParams) {
      if (k==="sslmode" && v==="verify-full") continue;
      if (/^(ssl|host|user|connectionstring|service)/i.test(k)) return false;
    }
    return !hosted || u.searchParams.has("sslmode") || cert;
  } catch { return false; }
}

export function environmentChecks(env:Vars) {
  const mode=stage.safeParse(env.QUOTIENT_ENV??(env.NODE_ENV==="test"?"demo":undefined));
  const hosted=mode.data!=="demo";
  const nonprod=mode.data!=="production";
  const processing=ai.safeParse(env.QUOTIENT_AI_PROCESSING);
  let cert=false;
  if(env.PGSSLROOTCERT) {
    try { cert=statSync(env.PGSSLROOTCERT).isFile(); } catch { /* report only the variable */ }
  }
  const rules={
    QUOTIENT_ENV:mode.success,
    NEXT_PUBLIC_APP_URL:checkUrl(env.NEXT_PUBLIC_APP_URL,hosted,false),
    NEXT_PUBLIC_SUPABASE_URL:checkUrl(env.NEXT_PUBLIC_SUPABASE_URL,hosted,nonprod),
    DATABASE_URL:checkUrl(env.DATABASE_URL,hosted,nonprod,true,cert),
    PGSSLROOTCERT:!env.PGSSLROOTCERT || cert,
    SUPABASE_SECRET_KEY:!hosted || !!env.SUPABASE_SECRET_KEY?.trim(),
    IDEMPOTENCY_ENC_KEY:(!hosted && !env.IDEMPOTENCY_ENC_KEY) || replayKey.safeParse(env.IDEMPOTENCY_ENC_KEY).success,
    QUOTIENT_DEMO_MODE:!hosted || env.QUOTIENT_DEMO_MODE!=="1",
    ALLOW_DEV_SEED:!hosted || env.ALLOW_DEV_SEED!=="1",
    QUOTIENT_AI_PROCESSING:processing.success && (processing.data==="off" ||
      (processing.data==="synthetic" && nonprod) || (processing.data==="customer" && !nonprod)),
    QUOTIENT_AI_CUSTOMER_APPROVED:processing.data!=="customer" ||
      z.iso.date().safeParse(env.QUOTIENT_AI_CUSTOMER_APPROVED).success &&
      env.QUOTIENT_AI_CUSTOMER_APPROVED!<=new Date().toISOString().slice(0,10),
    QUOTIENT_AI_MONTHLY_USD:env.QUOTIENT_AI_MONTHLY_USD===undefined || env.QUOTIENT_AI_MONTHLY_USD==="25",
  };
  return {rules,mode:mode.data,processing:processing.data};
}

export function validateEnvironment(env:Vars) {
  const {rules,mode,processing}=environmentChecks(env);
  const invalid=Object.entries(rules).filter(([,pass])=>!pass).map(([key])=>key);
  if(invalid.length) throw Error("Invalid environment variables: "+invalid.join(", "));
  return Object.freeze({QUOTIENT_ENV:mode!,QUOTIENT_AI_PROCESSING:processing!});
}

let config:ReturnType<typeof validateEnvironment>|undefined;
export function startupEnvironment() {
  return config??=validateEnvironment(process.env);
}
