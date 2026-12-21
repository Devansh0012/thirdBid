// Offline by default. See tests/eval/README.md for the locked-set protocol.
import { createHash } from "node:crypto";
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
const allowed = new Set([
  "61dcef6486b6eecd9694cfb11737aa41983955905e146052610c18636e21eac7",
  "6975e69585509628419d22ea7c94339f1141c9cbea8f0a95064ecd302dc5b355",
  "10adc23f175487ea73d5d9ad7bf24a6a052a65029e20e60e2f57e56649a11fd9",
]);
const categories = ["IT hardware","office furniture","electrical","industrial supplies","packaging",
  "office consumables","professional services","software subscriptions","logistics","maintenance"];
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
    category: z.enum(categories).optional(), id: z.string().min(1), text: ParseRequestSchema.shape.text,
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
    categories: {}, perField: {}, methods: {}, latencyMs: 0,
  };
  for (const [i, c] of cases.entries()) {
    const row = rows[i];
    const group = totals.categories[c.category ?? "unclassified"] ??= { cases:0, expected:0, correct:0 };
    group.cases++;
    const issues = [];
    totals.methods[row.method] = (totals.methods[row.method] ?? 0) + 1;
    totals.latencyMs += row.latencyMs;
    for (const [key, expected] of Object.entries(c.expected)) {
      const counts = totals.perField[key] ??= { correct: 0, expected: 0, missed: 0, wrong: 0 };
      const outcome = !(key in row.fields) ? "missed" : norm(row.fields[key]) === norm(expected) ? "correct" : "wrong";
      counts.expected++; totals.expected++; group.expected++; if (outcome === "correct") group.correct++;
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

function liveProvider(pipeline, ceiling) {
  const key = process.env.OPENAI_EVAL_API_KEY;
  if (!key || key === process.env.OPENAI_API_KEY) throw Error("Require a dedicated OPENAI_EVAL_API_KEY");
  const book = pipeline.load("scripts/eval-ledger").evalLedger(ceiling);
  const {budgetedParser} = pipeline.load("src/server/ai/client");
  return stats => {
    const parser = budgetedParser(key, book, stats);
    return async args => {
      try { return await parser(args); }
      catch (error) {
        if (!stats.attempts || !stats.chargedNano) stats.blocked = true;
        throw error;
      }
    };
  };
}

function readSynthetic(path, live) {
  const raw = readFileSync(path);
  if (live && !allowed.has(createHash("sha256").update(raw).digest("hex")))
    throw Error("Live evaluation accepts only pinned synthetic data");
  return JSON.parse(raw.toString("utf8"));
}

async function main() {
  const str = { type: "string" };
  const { values: opts } = parseArgs({ options: {
    trace: { type: "boolean" }, cases: str, out: str, "baseline-ref": str, live: { type: "boolean" }, "max-usd": str, limit: str,
  } });
  const ceiling = Number(opts["max-usd"]);
  if (opts.live && (!(ceiling > 0) || !Number.isFinite(ceiling))) throw Error("Require a positive --max-usd");
  if (opts.live && ceiling>10) throw Error("Maximum evaluation cap is $10");
  if (opts.live && opts["baseline-ref"]) throw Error("Historical revisions are offline only");
  if (opts.live && opts.cases) {
    try { readSynthetic(opts.cases,true); } catch { throw Error("Only pinned synthetic cases are allowed live"); }
  }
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
  const files = opts.cases ? [opts.cases] : [dev, "tests/eval/cycle2.json"];
  const all = parseCases(JSON.stringify(files.flatMap(p=>readSynthetic(p,opts.live))),candidate);
  const limit = Number(opts.limit ?? all.length);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > all.length) throw Error("Invalid --limit");
  const cases = all.slice(0, limit);
  const runs = ref ? { baseline: loadExtractor(base), candidate } : { candidate };
  const model = candidate.configuredModel();
  const provider = opts.live ? liveProvider(candidate, ceiling) : null;
  const result = { mode: provider ? "live" : "offline", baselineRef: ref ? base : null, summary: {} };
  for (const [name, pipeline] of Object.entries(runs)) {
    const rows = result[name] = [];
    for (const c of cases) {
      const stats = {};
      pipeline.setAiParserForTests(provider ? provider(stats) : null);
      const start = performance.now();
      const r = await pipeline.run(c.text, c.now);
      if (stats.blocked) throw Error("Evaluation blocked by ledger or budget guard");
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
  console.error(e instanceof z.ZodError ? "Invalid case schema" : /^(Require|Unsupported baseline|Invalid --limit|Only pinned|Maximum evaluation|Evaluation blocked|Duplicate case ID|Historical revisions|Live evaluation|Use --trace)/.test(e.message) ? e.message.split(" in ")[0] : "Evaluation failed. Check input and ledger.");

  process.exitCode = 1;
});
