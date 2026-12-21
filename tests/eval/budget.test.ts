import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { evalLedger } from "../../scripts/eval-ledger";
import { appLedger, guarded, costNano, MAX_OUTPUT, reserveNano } from "@/server/ai/budget";
import { database } from "../server/pglite";
import { setTestDb } from "@/server/db";

const model = "gpt-5.4-mini";
const payload = {model,input:"10 chairs",instructions:"Extract",text:{format:{}}};
const dir = () => mkdtempSync(join(tmpdir(),"eval-budget-"));
const folders:string[] = [];
function ledger(cap=10) {
  const folder=dir(); folders.push(folder);
  return evalLedger(cap,folder);
}
afterEach(()=>{for (const f of folders.splice(0)) rmSync(f,{recursive:true,force:true});});

it("C6.3 reserves the full retry envelope with reasoning counted once, regional uplift and explicit output limit",()=>{
  expect(costNano(model,1000,1000,false)).toBe(5_250_000);
  expect(costNano("gpt-5.4",1000,1000,true)).toBe(19_250_000);
  expect(reserveNano(payload,1,true)).toBe(2*costNano(model,4096+Buffer.byteLength(JSON.stringify(payload)),MAX_OUTPUT,true));
  expect(()=>costNano("other",1,1,false)).toThrow();
  expect(()=>reserveNano(payload,2,true)).toThrow();
  expect(()=>ledger(10.01)).toThrow();
});

it("C6.3 serializes separate SQLite connections, survives reopen and never refunds twice",async()=>{
  const a=ledger(),b=evalLedger(10,folders[0]!);
  const attempts=await Promise.allSettled([a.reserve(6e9),b.reserve(6e9)]);
  expect(attempts.filter(v=>v.status==="fulfilled")).toHaveLength(1);
  const done=attempts.find(v=>v.status==="fulfilled")!.value;
  await done(1e9);
  await expect(done(0)).rejects.toThrow();
  const reopened=evalLedger(10,folders[0]!);
  await reopened.reserve(9e9);
  await expect(a.reserve(1)).rejects.toThrow(/budget/i);
});

it.each(["refusal","incomplete","completed"])("C6.3 settles %s and charges unknown attempts conservatively",async status=>{
  const book=ledger();
  const send=vi.fn().mockRejectedValueOnce({status:503}).mockResolvedValueOnce({
    status:status==="incomplete"?status:"completed",refusal:status==="refusal",usage:{input_tokens:100,output_tokens:MAX_OUTPUT}});
  const stats:Record<string,number>={};
  await guarded(book,payload,send,stats);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0]![0]).toBe(MAX_OUTPUT);
  expect(stats.chargedNano).toBe(reserveNano(payload,0,true)+costNano(model,100,MAX_OUTPUT,true));
  expect(stats.unknownAttempts).toBe(1);
  await book.reserve(10e9-stats.chargedNano!);
  await expect(book.reserve(1)).rejects.toThrow();
});

it("C6.3 stops before sending, holds missing usage, does not retry a permanent refusal",async()=>{
  const send=vi.fn().mockResolvedValue({status:"completed"});
  await expect(guarded(ledger(0.001),payload,send,{})).rejects.toThrow(/budget/i);
  expect(send).not.toHaveBeenCalled();
  const stats:Record<string,number>={};
  await guarded(ledger(),payload,send,stats);
  expect(stats.chargedNano).toBe(reserveNano(payload,0,true));
  send.mockRejectedValue({status:400});
  await expect(guarded(ledger(),payload,send,{})).rejects.toMatchObject({status:400});
  expect(send).toHaveBeenCalledTimes(2);
});

it("C6.3 atomically enforces a separate monthly app budget in PostgreSQL",async()=>{
  const store=await database();
  try {
    setTestDb(store.db);
    const a=appLedger();
    const done=await a.reserve(20e9);
    await expect(appLedger().reserve(6e9)).rejects.toThrow(/budget/i);
    await done(1e9);
    await appLedger().reserve(24e9);
    await expect(a.reserve(1)).rejects.toThrow();
  } finally { await store.pg.close(); }
},30000);

it("C6.3 stops before SDK requests for disabled, ineligible or sensitive inputs",async()=>{
  const {appPermits} = await import("@/server/ai/client");
  const env={QUOTIENT_AI_PROCESSING:"synthetic",QUOTIENT_ENV:"staging"};
  expect(appPermits("extract_requirements","12 chairs",env)).toBe(true);
  expect(appPermits("extract_requirements","12 chairs",{})).toBe(false);
  expect(appPermits("supplier_assist","12 chairs",env)).toBe(false);
  expect(appPermits("extract_requirements","12 chairs",{...env,QUOTIENT_ENV:"production"})).toBe(false);
  for (const text of ["Contact qa@example.org","Call +91 9876543210","Supplier quoted ₹300","confidential contract"])
    expect(appPermits("extract_requirements",text,env)).toBe(false);
});

it("C6.3 verifies the actual SDK payload and cutoff handling with a simulated response",async()=>{
  const {budgetedParser} = await import("@/server/ai/client");
  const {zodTextFormat} = await import("openai/helpers/zod");
  const {ExtractionSchema} = await import("@/server/ai/extract");
  const stats:Record<string,number>={};
  const fetcher = vi.fn(async (_url:string, init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    expect(body).toMatchObject({max_output_tokens:2048,store:false,input:payload.input,model,service_tier:"default"});
    return Response.json({status:"incomplete",incomplete_details:{reason:"max_output_tokens"},output:[],
      output_text:'{"quantity":1}',usage:{input_tokens:512,output_tokens:2048}});
  });
  vi.stubGlobal("fetch",fetcher);
  try {
    const send=budgetedParser("synthetic-test",ledger(),stats);
    const result=await send({...payload,effort:"low",timeoutMs:1000,format:zodTextFormat(ExtractionSchema,"test")});
    expect(result.output_parsed).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(stats.chargedNano).toBe(costNano(model,512,2048,true));
  } finally { vi.unstubAllGlobals(); }
});

it("C6.4 separates measured cached usage from the conservative debit",async()=>{
  const stats:Record<string,unknown>={};
  await guarded(ledger(),payload,async()=>({usage:{input_tokens:100,output_tokens:10,input_tokens_details:{cached_tokens:50}}}),stats);
  expect(stats.usageNano).toBe(86250);
  expect(stats.chargedNano).toBe(132000);
  expect(stats.settled).toBe(true);
});
