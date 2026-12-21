import { db } from "../db";

// Standard Responses API text rates, pinned 2026-12-21 in nanodollars/token.
// https://developers.openai.com/api/docs/models/gpt-5.4-mini
// https://developers.openai.com/api/docs/models/gpt-5.4
// Reasoning is included in output_tokens. No tools, premium tier or long contexts.
const rates = new Map([["gpt-5.4-mini",[750,4500]],["gpt-5.4",[2500,15000]]]);
export const MAX_OUTPUT = 2048;
export interface Ledger { reserve(nano:number):Promise<(spent:number)=>Promise<void>> }
export function validDebit(n:number,limit:number) {
  if (!Number.isSafeInteger(n) || n<0 || n>limit) throw Error("Invalid budget debit");
}
export function costNano(model:string,input:number,output:number,regional:boolean) {
  const rate=rates.get(model);
  if (!rate) throw Error("Unpriced model");
  validDebit(input,64_000);
  validDebit(output,MAX_OUTPUT);
  return Math.ceil((input*rate[0]!+output*rate[1]!)*(regional?11:10)/10);
}

// Upper estimate for bounded text-only input: one token per serialized UTF-8
// byte INCLUDING schema and instructions, plus framing allowance. No file inputs.
export function reserveNano(body:{model:string}, retries:number, regional:boolean) {
  validDebit(retries,1);
  const input=Buffer.byteLength(JSON.stringify(body))+4096;
  return (1+retries)*costNano(body.model,input,MAX_OUTPUT,regional);
}

export function appLedger():Ledger {
  return {async reserve(nano) {
    validDebit(nano,25e9);
    const [row]=await db().query<{bucket:string}>(`
      INSERT INTO thirdbid_private.ai_spend_monthly AS s(bucket,debited)
      VALUES (to_char(now() AT TIME ZONE 'UTC','YYYY-MM'),$1)
      ON CONFLICT (bucket) DO UPDATE SET debited=s.debited+EXCLUDED.debited
        WHERE s.debited+EXCLUDED.debited<=25000000000 RETURNING bucket`,[nano]);
    if (!row) throw Error("App budget exhausted");
    let settled=false;
    return async actual=>{
      validDebit(actual,nano);
      if (settled) throw Error("Already settled");
      settled=true;
      await db().query("UPDATE thirdbid_private.ai_spend_monthly SET debited=debited-$1 WHERE bucket=$2",[nano-actual,row.bucket]);
    };
  }};
}

type Usage = {input_tokens:number;output_tokens:number;input_tokens_details?:{cached_tokens:number}|null};
export type CallStats = {attempts?:number;reservedNano?:number;chargedNano?:number;unknownAttempts?:number;usage?:Usage;usageNano?:number;settled?:boolean};
type ProviderResponse = {usage?:Usage|null;status?:string|null};
export async function guarded<T extends ProviderResponse>(ledger:Ledger, body:{model:string},
  send:(limit:number)=>Promise<T>, stats:CallStats, retries=1, regional=true):Promise<T> {
  const reservation=reserveNano(body,retries,regional);
  const single=reservation/(retries+1);
  const settle=await ledger.reserve(reservation);
  stats.reservedNano=reservation;
  stats.unknownAttempts=0;
  let debit=0;
  try {
    for(let i=0;;i++){
      stats.attempts=i+1;
      let result:T;
      try { result=await send(MAX_OUTPUT); }
      catch (e) {
        // Interrupted or rejected attempts may have reached the provider.
        debit+=single;
        stats.unknownAttempts++;
        const status=(e as {status?:number})?.status;
        if (i>=retries || !(status===429 || status===408 || (status && status>=500))) throw e;
        await new Promise(resolve=>setTimeout(resolve,100*2**i+Math.floor(Math.random()*100)));
        continue;
      }
      const usage=result.usage;
      if (!usage) {
        debit+=single;
        stats.unknownAttempts++;
      } else {
        // Never release headroom for malformed or out-of-envelope usage.
        const cost=costNano(body.model,usage.input_tokens,usage.output_tokens,regional);
        validDebit(cost,single);
        stats.usage={input_tokens:usage.input_tokens,output_tokens:usage.output_tokens};
        const cached=usage.input_tokens_details?.cached_tokens;
        if (cached!==undefined) {
          validDebit(cached,usage.input_tokens);
          stats.usage.input_tokens_details={cached_tokens:cached};
          stats.usageNano=costNano(body.model,usage.input_tokens-cached,usage.output_tokens,false)
            +costNano(body.model,cached,0,false)/10;
        }
        debit+=cost;
      }
      return result;
    }
  } catch(e) {
    if (stats.unknownAttempts!==stats.attempts) debit=reservation;
    throw e;
  } finally {
    stats.chargedNano=debit;
    await settle(debit);
    stats.settled=true;
  }
}
