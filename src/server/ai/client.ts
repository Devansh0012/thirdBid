/**
 * OpenAI access (nora). Official SDK, Responses API, Structured Outputs with strict Zod validation.
 * - Server-only; key from OPENAI_API_KEY. Logs task, model, outcome and latency only (never content or keys).
 * - Bounded retries (SDK maxRetries=1 for 429/5xx/timeouts), per-call timeout.
 * - If the configured model is deprecated/unavailable (404), retries once with FALLBACK_MODEL.
 * - Returns { ok:false } instead of throwing so every caller can fall back to deterministic logic.
 */
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";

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

let client: OpenAI | undefined;
function sdkParser(): Parser | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  client ??= new OpenAI({ apiKey: key, maxRetries: 1 });
  return async ({ model, instructions, input, format, timeoutMs, effort }) => {
    const r = await client!.responses.parse(
      { model, instructions, input, text: { format }, reasoning: { effort }, store: false },
      { timeout: timeoutMs },
    );
    const refusal = r.output?.some((o) => o.type === "message" && o.content?.some((c) => c.type === "refusal"));
    return { output_parsed: r.output_parsed, refusal };
  };
}

export function configuredModel() {
  return process.env.OPENAI_MODEL?.trim() || FALLBACK_MODEL;
}

const log = (task: string, outcome: string, extra: Record<string, unknown> = {}) =>
  console.info(JSON.stringify({ event: "ai", task, outcome, ...extra }));

export async function structured<T>(opts: {
  task: string;
  schema: z.ZodType<T>;
  instructions: string;
  input: string;
  timeoutMs?: number;
  effort?: "minimal" | "low" | "medium";
}): Promise<AiResult<T>> {
  const parser = testParser === undefined ? sdkParser() : testParser;
  if (!parser) return { ok: false, reason: "not_configured" };
  const format = zodTextFormat(opts.schema as never, opts.task.replace(/[^a-z0-9_]/gi, "_").slice(0, 60));
  const models = [configuredModel(), ...(configuredModel() === FALLBACK_MODEL ? [] : [FALLBACK_MODEL])];
  for (const [i, model] of models.entries()) {
    const t0 = Date.now();
    try {
      const out = await parser({ model, instructions: opts.instructions, input: opts.input, format, timeoutMs: opts.timeoutMs ?? 25000, effort: opts.effort ?? "low" });
      if (out.refusal) { log(opts.task, "refused", { model }); return { ok: false, reason: "refused" }; }
      const parsed = opts.schema.safeParse(out.output_parsed); // strict re-validation at the boundary
      if (!parsed.success) { log(opts.task, "invalid_output", { model }); return { ok: false, reason: "invalid_output" }; }
      log(opts.task, "ok", { model, ms: Date.now() - t0 });
      return { ok: true, data: parsed.data, model, ms: Date.now() - t0 };
    } catch (e) {
      const status = (e as { status?: number }).status;
      const name = (e as Error).name;
      if (status === 404 && i < models.length - 1) { log(opts.task, "model_unavailable_fallback", { model, fallback: models[i + 1] }); continue; }
      const reason = name.includes("Timeout") || name === "AbortError" ? "timeout" : status ? "http_error" : "error";
      log(opts.task, reason, { model, status, ms: Date.now() - t0 });
      return { ok: false, reason, status };
    }
  }
  return { ok: false, reason: "error" };
}

/** IST "today" for relative date resolution. */
export function todayIST(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Every rupee amount / percentage / integer in `text` must appear in `allowed` (normalized). Guards AI prose against invented figures. */
export function numbersAreGrounded(text: string, allowed: string[]): boolean {
  const norm = (s: string) => s.replace(/[₹,\s]/g, "").replace(/rs\.?/i, "").toLowerCase();
  const pool = new Set(allowed.map(norm));
  const hits = text.match(/₹\s?[\d,]+(?:\.\d+)?(?:\s?(?:lakh|crore|cr))?|\b\d[\d,]*(?:\.\d+)?\s?%|\b\d[\d,]{2,}(?:\.\d+)?\b/gi) ?? [];
  return hits.every((h) => pool.has(norm(h)));
}
