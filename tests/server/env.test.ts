import { spawnSync } from "node:child_process";
import { expect,it } from "vitest";
import { validateEnvironment } from "../../src/server/env";

const staging={
  QUOTIENT_ENV:"staging", NEXT_PUBLIC_APP_URL:"https://buyer.invalid",
  NEXT_PUBLIC_SUPABASE_URL:"https://test.invalid",SUPABASE_SECRET_KEY:"fake-secret",
  DATABASE_URL:"postgresql://postgres.test:fake-secret@db.invalid/db?sslmode=verify-full",
  IDEMPOTENCY_ENC_KEY:Buffer.alloc(32,7).toString("base64"),
};
const sydney="fufnmchoipxsohtfghpx";
it("C9 requires explicit environment outside tests and defaults AI off",()=>{
  expect(()=>validateEnvironment({})).toThrow("QUOTIENT_ENV");
  expect(validateEnvironment({NODE_ENV:"test"}).QUOTIENT_AI_PROCESSING).toBe("off");
  expect(validateEnvironment(staging).QUOTIENT_ENV).toBe("staging");
  expect(validateEnvironment({QUOTIENT_ENV:"demo"}).QUOTIENT_ENV).toBe("demo");
});
it.each([
  ["QUOTIENT_ENV","prod"],["NEXT_PUBLIC_APP_URL","http://buyer.invalid"],["NEXT_PUBLIC_SUPABASE_URL","http://db.invalid"],
  ["DATABASE_URL","postgresql://db.invalid/db"],["DATABASE_URL",staging.DATABASE_URL+"&sslmode=disable"],
  ["DATABASE_URL",staging.DATABASE_URL+"&user=postgres."+sydney],
  ["SUPABASE_SECRET_KEY"," "],["IDEMPOTENCY_ENC_KEY",Buffer.alloc(31).toString("base64")],
  ["IDEMPOTENCY_ENC_KEY","!".repeat(44)],["QUOTIENT_DEMO_MODE","1"],["ALLOW_DEV_SEED","1"],
  ["QUOTIENT_AI_PROCESSING","other"],["QUOTIENT_AI_PROCESSING","customer"],
  ["QUOTIENT_AI_MONTHLY_USD","5"],
])("C9 rejects %s in hosted environments",(key,v)=>{
  for(const QUOTIENT_ENV of ["staging","production"]) {
    const bad={...staging,QUOTIENT_ENV,[key]:v};
    expect(()=>validateEnvironment(bad)).toThrow(key==="QUOTIENT_AI_PROCESSING" && v==="customer" && QUOTIENT_ENV==="production"?"QUOTIENT_AI_CUSTOMER_APPROVED":key);
  }
});
it.each(["staging","demo"])("C9 refuses Sydney in %s even when encoded",QUOTIENT_ENV=>{
  for(const DATABASE_URL of [staging.DATABASE_URL.replace("postgres.test","postgres."+sydney),
    staging.DATABASE_URL.replace("db.invalid","db."+sydney+".invalid"),staging.DATABASE_URL.replace("postgres.test","postgres.%66"+sydney.slice(1))])
    expect(()=>validateEnvironment({...staging,QUOTIENT_ENV,DATABASE_URL})).toThrow("DATABASE_URL");
  expect(()=>validateEnvironment({...staging,QUOTIENT_ENV,NEXT_PUBLIC_SUPABASE_URL:"https://"+sydney+".supabase.co"})).toThrow("NEXT_PUBLIC_SUPABASE_URL");
});
it("C9 gates AI use by environment and date",()=>{
  const customer={...staging,QUOTIENT_ENV:"production",QUOTIENT_AI_PROCESSING:"customer"};
  expect(()=>validateEnvironment({...customer,QUOTIENT_AI_CUSTOMER_APPROVED:"2026-02-31"})).toThrow("QUOTIENT_AI_CUSTOMER_APPROVED");
  expect(validateEnvironment({...customer,QUOTIENT_AI_CUSTOMER_APPROVED:"2026-12-01"}).QUOTIENT_ENV).toBe("production");
  expect(()=>validateEnvironment({...customer,QUOTIENT_AI_PROCESSING:"synthetic"})).toThrow("QUOTIENT_AI_PROCESSING");
  expect(validateEnvironment({...staging,QUOTIENT_AI_PROCESSING:"synthetic"}).QUOTIENT_AI_PROCESSING).toBe("synthetic");
});
it("C9 CLI reports pass/fail by key without printing any values",()=>{
  for(const valid of [true,false]) {
    const env={...staging,...(!valid?{DATABASE_URL:"fake-secret",IDEMPOTENCY_ENC_KEY:"fake-secret"}:{})};
    const r=spawnSync(process.execPath,["scripts/check-env.mjs"],{env:{...env,NODE_ENV:"production"},encoding:"utf8"});
    expect(r.status).toBe(valid?0:1);
    expect(r.stdout).toContain("PASS NEXT_PUBLIC_APP_URL");
    expect(r.stdout).toContain((valid?"PASS":"FAIL")+" DATABASE_URL");
    expect(r.stdout+r.stderr).not.toMatch(/fake-secret|buyer.invalid|db.invalid/);
  }
});
it.each(["migrate","seed"])("C9 %s refuses Sydney before any connection",script=>{
  // Deliberately unreachable loopback. The denied project is encoded in the username.
  const env={NODE_ENV:"development" as const,QUOTIENT_ENV:"demo",ALLOW_DEV_SEED:"1",SUPABASE_SECRET_KEY:"fake-secret",
    NEXT_PUBLIC_SUPABASE_URL:"http://localhost:1",DATABASE_URL:"postgresql://postgres."+sydney+":fake-secret@localhost:1/db"};
  const r=spawnSync(process.execPath,["scripts/"+script+".mjs"],{env,encoding:"utf8"});
  expect(r.status).toBe(1);
  expect(r.stderr).toContain("Invalid environment variables: DATABASE_URL");
  expect(r.stderr).not.toMatch(/fake-secret|fufnmchoipxsohtfghpx/);
});
