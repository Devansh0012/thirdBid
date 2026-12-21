// Offline by default. See tests/eval/README.md for the locked-set protocol.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { posix } from "node:path";
import { parseArgs } from "node:util";
import { performance } from "node:perf_hooks";
import { z } from "zod";

const require = createRequire(import.meta.url);
const rc = "7e39e16506b4a6e739aac84f982a2c5b25bbae8c";
const base = "92eaf7355ea370df924613be0f9af8fc03c0590d";
const dev = "tests/eval/development.json";
const fixedCases = "14fc5e5b749e069d68779677faf76cca2ad6cde2";
const readAt = (ref, path) => ref
  ? execFileSync("git", ["show", ref + ":" + path], { encoding: "utf8" })
  : readFileSync(path, "utf8");

// Compile only the local extractor dependency tree. No checkout or changes to
// either worktree. The old parser reads new Date() even with an injected now.
function loadExtractor(ref) {
  const ts = require("typescript"); // Do not load the compiler until CLI safety checks pass.
  let instant;
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [instant])); }
    static now() { return instant; }
  }
  const cache = new Map();
  function load(path) {
    if (cache.has(path)) return cache.get(path);
    const exports = {};
    cache.set(path, exports);
    const tsFile = path + ".ts";
    const { outputText } = ts.transpileModule(readAt(ref, tsFile), {
      fileName: tsFile, compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
      },
    });
    function resolve(key) {
      if (key.startsWith("@/")) return load("src/" + key.slice(2));
      if (key.startsWith(".")) return load(posix.join(posix.dirname(path), key));
      return require(key);
    }
    new Function("require", "exports", "Date", outputText)(resolve, exports, Clock);
    return exports;
  }
  const { extractRequirements } = load("src/server/ai/extract");
  const { setAiParserForTests, configuredModel } = load("src/server/ai/client");
  return {
    ...load("src/lib/contract"), load, configuredModel, setAiParserForTests,
    run(text, now) {
      instant = Date.parse(now);
      return extractRequirements(text, new Date(instant));
    },
  };
}

function parseCases(raw, { PolicySchema, ParseRequestSchema }) {
  const keys = z.array(PolicySchema.keyof()).default([]);
  const schema = z.object({
    id: z.string().min(1), text: ParseRequestSchema.shape.text,
    expected: PolicySchema.partial().strict(), now: z.iso.datetime({ offset: true }).default("2026-12-21T08:00:00Z"),
    conflicts: keys, unknown: keys, allowedQuestions: keys,
    terms: z.array(z.enum(["tax_basis","invoice_optional","invite_count","quote_deadline",
      "delivery_anchor","payment_terms","multi_item","instruction_ignored","other"])).default([]),
  }).strict();
  const cases = z.array(schema).min(1).parse(JSON.parse(raw));
  if (new Set(cases.map(c => c.id)).size !== cases.length) throw Error("Duplicate case ID");
  for (const c of cases) {
    const requested = [...Object.keys(c.expected), ...c.conflicts, ...c.unknown];
    if (requested.length !== new Set(requested).size) throw Error("Overlapping expectations in " + c.id);
  }
  return cases;
}

const norm = v => typeof v === "string" ? v.trim().toLowerCase().replace(/\s+/g, " ") : v;
function score(cases, rows) {
  const totals = {
    cases: cases.length, correct: 0, expected: 0, missed: 0, wrong: 0, unsupportedAutofills: 0,
    conflictsCaught: 0, conflictsExpected: 0, unnecessaryQuestions: 0, termsFound: 0, termsExpected: 0,
    perField: {}, methods: {}, latencyMs: 0,
  };
  for (const [i, c] of cases.entries()) {
    const row = rows[i];
    const issues = [];
    totals.methods[row.method] = (totals.methods[row.method] ?? 0) + 1;
    totals.latencyMs += row.latencyMs;
    for (const [key, expected] of Object.entries(c.expected)) {
      const counts = totals.perField[key] ??= { correct: 0, expected: 0, missed: 0, wrong: 0 };
      const outcome = !(key in row.fields) ? "missed" : norm(row.fields[key]) === norm(expected) ? "correct" : "wrong";
      counts.expected++; totals.expected++;
      counts[outcome]++; totals[outcome]++;
      if (outcome !== "correct") issues.push(outcome + " " + key);
    }
    for (const key of Object.keys(row.fields)) if (!(key in c.expected)) {
      totals.unsupportedAutofills++;
      issues.push("unsupported " + key);
    }
    for (const key of c.conflicts) {
      totals.conflictsExpected++;
      const field = row.review?.[key];
      if (field?.status === "conflict" && field.question && !(key in row.fields)) totals.conflictsCaught++;
      else issues.push("unresolved conflict " + key);
    }
    for (const term of c.terms) {
      totals.termsExpected++;
      if (row.commercialTerms.some(t => t.kind === term && t.enforced === false)) totals.termsFound++;
      else issues.push("missing term " + term);
    }
    const permitted = [...c.conflicts, ...c.unknown, ...c.allowedQuestions].map(k => row.review?.[k]?.question);
    for (const q of row.questions) if (!permitted.includes(q)) {
      totals.unnecessaryQuestions++;
      issues.push("unmatched question");
    }
    row.issues = issues;
  }
  totals.accuracyPercent = totals.expected ? 100 * totals.correct / totals.expected : null;
  return totals;
}

// Live mode uses one explicit model with no SDK retries or model substitution.
// Reserve a full operator-certified context window before every request, even
// when the provider returns no usage. Never recycle unused funds on failures.
async function liveProvider(model, ceiling, calls) {
  const env = process.env;
  if (env.EVAL_APPROVED_MODEL !== model || !env.OPENAI_API_KEY)
    throw Error("Live evaluation requires OPENAI_API_KEY and matching EVAL_APPROVED_MODEL");
  const context = Number(env.EVAL_CONTEXT_TOKENS);
  const input = Number(env.EVAL_INPUT_USD_PER_MILLION);
  const output = Number(env.EVAL_OUTPUT_USD_PER_MILLION);
  if (!Number.isSafeInteger(context) || context <= 0 || ![input, output].every(n => n > 0 && Number.isFinite(n)))
    throw Error("Set the approved context limit and input/output price ceilings");
  const outputLimit = 2048;
  const reservation = Math.ceil(context * input + outputLimit * output);
  const cap = Math.floor(ceiling * 1e6);
  if (reservation * calls > cap) throw Error("Budget too small for all calls. Reduce --limit or leave live mode off.");
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ maxRetries: 0, baseURL: "https://api.openai.com/v1" });
  let reserved = 0;
  return stats => async args => {
    if (args.model !== model || stats.attempted || reserved + reservation > cap)
      throw Error("Request outside the approved comparison");
    stats.attempted = true;
    reserved += reservation;
    stats.reservedUsd = reservation / 1e6;
    const response = await client.responses.parse({
      model, instructions: args.instructions, input: args.input, text: { format: args.format },
      max_output_tokens: outputLimit, reasoning: { effort: args.effort }, store: false,
    }, { timeout: args.timeoutMs });
    if (response.usage) {
      const { input_tokens, output_tokens } = response.usage;
      stats.usage = { input_tokens, output_tokens };
      stats.estimatedUsd = (input_tokens * input + output_tokens * output) / 1e6;
    }
    return { output_parsed: response.output_parsed,
      refusal: response.output.some(o => o.type === "message" && o.content.some(c => c.type === "refusal")) };
  };
}

async function main() {
  const str = { type: "string" };
  const { values: opts } = parseArgs({ options: {
    trace: { type: "boolean" }, cases: str, out: str, "baseline-ref": str, live: { type: "boolean" }, "max-usd": str, limit: str,
  } });
  const ceiling = Number(opts["max-usd"]);
  if (opts.live && (!(ceiling > 0) || !Number.isFinite(ceiling))) throw Error("Require a positive --max-usd");
  if (opts.live && opts.cases) throw Error("Only pinned synthetic development cases are allowed live");
  const ref = opts["baseline-ref"];
  if (ref !== undefined && (ref.length < 8 || !base.startsWith(ref))) throw Error("Unsupported baseline SHA");
  process.env.NODE_ENV = "test"; // Enable the explicit parser seam. No implicit SDK calls.
  if (opts.trace) {
    if (Object.keys(opts).length !== 1) throw Error("Use --trace alone");
    const { trace } = await import("./trace-extract.mjs");
    const report = await trace(loadExtractor(rc));
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  const candidate = loadExtractor();
  const all = parseCases(opts.live || opts.cases ? readAt(opts.live ? fixedCases : undefined, opts.cases ?? dev)
    : JSON.stringify([dev, "tests/eval/cycle2.json"].flatMap(p => JSON.parse(readAt(undefined,p)))), candidate);
  const limit = Number(opts.limit ?? all.length);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > all.length) throw Error("Invalid --limit");
  const cases = all.slice(0, limit);
  const runs = ref ? { baseline: loadExtractor(base), candidate } : { candidate };
  const model = candidate.configuredModel();
  const provider = opts.live ? await liveProvider(model, ceiling, cases.length * Object.keys(runs).length) : null;
  const result = { mode: provider ? "live" : "offline", baselineRef: ref ? base : null, summary: {} };
  for (const [name, pipeline] of Object.entries(runs)) {
    const rows = result[name] = [];
    for (const c of cases) {
      const stats = {};
      pipeline.setAiParserForTests(provider ? provider(stats) : null);
      const start = performance.now();
      const r = await pipeline.run(c.text, c.now);
      rows.push({
        id: c.id, fields: r.fields, review: r.review ?? null, questions: r.questions,
        commercialTerms: r.commercialTerms ?? [], method: r.method, fallbackReason: r.fallbackReason ?? null,
        latencyMs: performance.now() - start, model: provider ? model : null,
        promptVersion: provider ? (r.ai?.promptVersion ?? (name === "baseline" ? base : "review-v1")) : null,
        ...stats,
      });
    }
    result.summary[name] = score(cases, rows);
  }
  if (opts.out) writeFileSync(opts.out, JSON.stringify(result, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  console.log(JSON.stringify(result.summary, null, 2));
}
main().catch(e => {
  console.error(e instanceof z.ZodError ? "Invalid case schema at " + e.issues[0]?.path.join(".") : e.message);
  process.exitCode = 1;
});
