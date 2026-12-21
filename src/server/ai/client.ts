// Only buyer request extraction may reach the direct provider.
import { appLedger, guarded, type Ledger, type CallStats } from "./budget";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";

export const EXTRACTION_TIMEOUT_MS = 20_000;
export const FALLBACK_MODEL = "gpt-5.4-mini";

export type AiOk<T> = { ok: true; data: T; model: string; ms: number };
export type AiFail = { ok: false; reason: "not_configured" | "http_error" | "timeout" | "invalid_output" | "refused" | "error"; status?: number };
export type AiResult<T> = AiOk<T> | AiFail;

type Parser = (args: { model: string; instructions: string; input: string; format: ReturnType<typeof zodTextFormat>; timeoutMs: number; effort: "minimal" | "low" | "medium" }) => Promise<{ output_parsed: unknown; refusal?: boolean }>;

let testParser: Parser | null | undefined;
/** Test seam: inject a fake parser (or null to force "not configured"). */
export function setAiParserForTests(p: Parser | null | undefined) {
  if (process.env.NODE_ENV !== "test") throw new Error("Test only");
  testParser = p;
}

// Defence in depth for invited synthetic environments. This screen is not
// sufficient to authorize customer data or replace upstream data classification.
export function appPermits(task:string,text:string,env:Record<string,string|undefined>) {
  if (task !== "extract_requirements" || env.QUOTIENT_AI_PROCESSING !== "synthetic" ||
      !["demo","staging"].includes(env.QUOTIENT_ENV ?? "")) return false;
  return !/@|(?:\+?91[ -]?)?[6-9](?:[ -]?\d){9}\b|\b(?:confidential|private|contact|phone|email|mobile|address|aadhaar|pan card|supplier price|vendor price|quoted|quotation from|bid from|offered by)\b/i.test(text);
}

export function budgetedParser(key:string, ledger:Ledger, stats:CallStats, local=false):Parser {
  const client = new OpenAI({apiKey:key,maxRetries:0,baseURL:local ? "http://127.0.0.1:54400/v1" : "https://api.openai.com/v1",
    logLevel:"off",fetchOptions:{redirect:"error"}});
  return async ({ model, instructions, input, format, timeoutMs, effort }) => {
    const body = {model,instructions,input,text:{format},reasoning:{effort},store:false,service_tier:"default" as const};
    // Evaluation injects a fixed calendar clock. Use elapsed time across retries.
    const deadline=performance.now()+timeoutMs;
    const signal=AbortSignal.timeout(timeoutMs);
    const response = await guarded(ledger,body,limit=>{
      const remaining=Math.floor(deadline-performance.now());
      if (remaining<=0 || signal.aborted) throw new OpenAI.APIConnectionTimeoutError();
      return client.responses.create({...body,max_output_tokens:limit},{timeout:remaining,signal,maxRetries:0});
    },stats);
    const refusal = response.output?.some(o=>o.type==="message" && o.content.some(c=>c.type==="refusal"));
    if (refusal || response.status !== "completed") return {output_parsed:null,refusal};
    try { return {output_parsed:JSON.parse(response.output_text)}; }
    catch { return {output_parsed:null}; }
  };
}

function sdkParser(task:string,text:string): Parser | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key || !appPermits(task,text,process.env) || key===process.env.OPENAI_EVAL_API_KEY) return null;
  const endpoint=process.env.OPENAI_BASE_URL;
  const local=process.env.QUOTIENT_ENV==="demo" && endpoint==="http://127.0.0.1:54400/v1" && key==="local-fake";
  if (!local && (key==="local-fake" || (endpoint && endpoint!=="https://api.openai.com/v1"))) return null;
  return budgetedParser(key,appLedger(),{},local);
}

export function configuredModel() {
  return process.env.OPENAI_MODEL?.trim() || FALLBACK_MODEL;
}



export async function structured<T>(opts: {
  task: string;
  schema: z.ZodType<T>;
  instructions: string;
  input: string;
  timeoutMs?: number;
  effort?: "minimal" | "low" | "medium";
}): Promise<AiResult<T>> {
  const parser = testParser === undefined ? sdkParser(opts.task,opts.input) : testParser;
  if (!parser) return { ok: false, reason: "not_configured" };
  const format = zodTextFormat(opts.schema as never, opts.task.replace(/[^a-z0-9_]/gi, "_").slice(0, 60));
  const model = configuredModel();
  const t0 = Date.now();
  try {
    const out = await parser({ model, instructions: opts.instructions, input: opts.input, format, timeoutMs: opts.timeoutMs ?? 25000, effort: opts.effort ?? "low" });
    if (out.refusal) { return { ok: false, reason: "refused" }; }
    const parsed = opts.schema.safeParse(out.output_parsed); // strict re-validation at the boundary
    if (!parsed.success) { return { ok: false, reason: "invalid_output" }; }
    return { ok: true, data: parsed.data, model, ms: Date.now() - t0 };
  } catch (e) {
    const status = (e as { status?: number } | null)?.status;
    const name = e instanceof Error ? e.name : "";
    const timeout = e instanceof OpenAI.APIConnectionTimeoutError || e instanceof OpenAI.APIUserAbortError
      || name.includes("Timeout") || name === "AbortError";
    const reason = timeout ? "timeout" : status || e instanceof OpenAI.APIConnectionError ? "http_error" : "error";
    return { ok: false, reason, status };
  }
}

export { todayIST } from "../india-date";

/** Every rupee amount / percentage / integer in `text` must appear in `allowed` (normalized). Guards AI prose against invented figures. */
export function numbersAreGrounded(text: string, allowed: string[]): boolean {
  const norm = (s: string) => s.replace(/[₹,\s]/g, "").replace(/rs\.?/i, "").toLowerCase();
  const pool = new Set(allowed.map(norm));
  const hits = text.match(/₹\s?[\d,]+(?:\.\d+)?(?:\s?(?:lakh|crore|cr))?|\b\d[\d,]*(?:\.\d+)?\s?%|\b\d[\d,]{2,}(?:\.\d+)?\b/gi) ?? [];
  return hits.every((h) => pool.has(norm(h)));
}
