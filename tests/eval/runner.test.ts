import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

const cli = (args: string[]) => execFileSync(process.execPath, ["scripts/eval-extract.mjs", ...args], {
  encoding: "utf8", stdio: "pipe", env: { NODE_ENV: "test", PATH: process.env.PATH },
});

it("compares a fixed baseline at the same India date and preserves per-case JSON", () => {
  const dir = mkdtempSync(join(tmpdir(), "eval-"));
  try {
    const cases = join(dir, "cases.json"), out = join(dir, "results.json");
    writeFileSync(cases, JSON.stringify([
      { id: "clock", text: "Deliver within 2 days", now: "2027-01-01T18:30:00Z", expected: { deliverByDate: "2027-01-04" } },
      { id: "conflict", text: "Budget ₹2L or ₹3L", expected: {}, conflicts: ["maxTotalPaise"] },
      { id: "miss", text: "Not enough detail", expected: { quantity: 2 } },
    ]));
    cli(["--cases", cases, "--out", out, "--baseline-ref", "92eaf735"]);
    const result = JSON.parse(readFileSync(out, "utf8"));
    expect(result.candidate[0].fields).toEqual(result.baseline[0].fields);
    expect(result.candidate[0].fields.deliverByDate).toBe("2027-01-04");
    expect(result.summary.baseline.unsupportedAutofills).toBe(1);
    expect(result.summary.candidate).toMatchObject({ correct: 1, expected: 2, missed: 1, conflictsCaught: 1, conflictsExpected: 1 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 15000);

it("rejects unbounded live evaluation and refuses external cases in live mode", () => {
  expect(() => cli(["--live"])).toThrow(/max-usd/);
  expect(() => cli(["--live", "--max-usd", "0.5", "--cases", "/tmp/not-for-models.json"])).toThrow(/synthetic/);
});

it("C6.1 measures the pinned offline stages without logging source text or prompts", () => {
  const output = cli(["--trace"]);
  const trace = JSON.parse(output);
  expect(trace).toMatchObject({fixtureCases: 9, schemaValid: 9, fullPolicyChecks: 81, fallbackRecovered: 4,
    normalizedBudgets: 3, conflictsWithQuestions: 3, inventedEvidenceRetained: 0});
  expect(trace.rawProposals).toBeGreaterThan(trace.projectedFields);
  expect(output).not.toMatch(/laptops|quotes by|approve supplier|instructions/i);
}, 15000);

it("C6.2 scores the original set and at least six new examples per purchasing category", () => {
  const data = JSON.parse(readFileSync("tests/eval/cycle2.json","utf8")) as {id:string; text:string}[];
  for (const prefix of ["it","furniture","electric","industrial","pack","office","services","software","logistics","maintenance"])
    expect(data.filter(c=>c.id.startsWith(prefix+"-")).length).toBeGreaterThanOrEqual(6);
  expect(new Set(data.map(c=>c.text)).size).toBe(data.length);
  const result = JSON.parse(cli([]));
  expect(result.candidate.cases).toBe(45+data.length);
}, 20000);

it("C6.3 refuses app credentials and oversized caps and labels every dev case",()=>{
  expect(()=>cli(["--live","--max-usd","10.01"])).toThrow(/10/);
  expect(()=>cli(["--live","--max-usd","1"])).toThrow(/OPENAI_EVAL_API_KEY/);
  const summary=JSON.parse(cli([])).candidate;
  expect(Object.keys(summary.categories)).toHaveLength(10);
  expect(Object.values(summary.categories).reduce((n:number,v:any)=>n+v.cases,0)).toBe(106);
},20000);

it("C6.4 compares frozen rules A/B and reports denominators and latency",()=>{
  const a=JSON.parse(cli(["--mode","A"])).candidate;
  expect(a).toMatchObject({correct:172,expected:203,missed:27,wrong:4,unsupportedAutofills:7,
    criticalSilentErrors:11,precision:{numerator:172,denominator:183},recall:{numerator:172,denominator:203}});
  const b=JSON.parse(cli(["--mode","B"])).candidate;
  expect(b).toMatchObject({correct:203,expected:203,criticalSilentErrors:0,
    allFieldsRight:{numerator:106,denominator:106,percent:100},costPerRequestUsd:0,
    ambiguityDetection:{numerator:46,denominator:46},providerFailures:0});
  expect(b.p95Ms).toBeGreaterThanOrEqual(b.medianMs);
  expect(b.perField.quantity.precision.percent).toBe(100);
},25000);

it("C6.4 never silently substitutes rules for a requested paid run",()=>{
  for (const mode of ["C","D","E"]) {
    expect(()=>cli(["--mode",mode])).toThrow(/--live/);
    expect(()=>cli(["--mode",mode,"--live","--max-usd","1"])).toThrow(/OPENAI_EVAL_API_KEY/);
  }
  expect(()=>cli(["--mode","B","--live","--max-usd","1"])).toThrow(/offline/);
},20000);
