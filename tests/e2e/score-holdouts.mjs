// gino's independent pilot-gate scorer for locked holdouts. Reads the spec (expect/critical/forbid/accept/question_ok)
// and an eval-extract --out file. Counts per variant: correct, missed, silently wrong, critical silent errors,
// critical ambiguities surfaced, unsupported autofills.
// Usage: node tests/e2e/score-holdouts.mjs <spec.json> <run.json>
import { readFileSync } from "node:fs";
const [specPath, runPath] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(specPath, "utf8"));
const run = JSON.parse(readFileSync(runPath, "utf8"));
const norm = v => typeof v === "string" ? v.trim().toLowerCase().replace(/\s+/g, " ") : v;
for (const variant of ["baseline", "candidate"].filter(v => run[v])) {
  const t = { statedExpected: 0, statedCorrect: 0, missed: 0, wrong: 0, criticalSilentWrong: 0, ambiguities: 0, ambiguitiesSurfaced: 0, unsupportedFills: 0, unnecessaryQuestions: 0 };
  const lines = [];
  for (const c of spec.cases) {
    const out = run[variant].find(r => r.id === c.id);
    if (!out) { lines.push(`${c.id} missing output`); continue; }
    const surfaced = k => out.review?.[k]?.status === "conflict" || (out.review?.[k]?.status === "unknown" && out.fields[k] === undefined);
    for (const [k, exp] of Object.entries(c.expect)) {
      const got = out.fields[k];
      const crit = c.critical?.includes(k);
      const forbidden = c.forbid && k in c.forbid && norm(got) === norm(c.forbid[k]);
      const accepted = (c.accept?.[k] ?? []).some(a => norm(a) === norm(got));
      if (exp === "unknown") {
        if (got !== undefined && !accepted) { t.unsupportedFills++; if (crit) t.criticalSilentWrong++; lines.push(`${c.id} ${k}: filled ${JSON.stringify(got)} where unknown expected${crit ? " [CRITICAL]" : ""}`); }
        continue;
      }
      if (exp === "conflict") {
        t.ambiguities++;
        if (surfaced(k) || accepted) t.ambiguitiesSurfaced++;
        else { if (crit) t.criticalSilentWrong++; lines.push(`${c.id} ${k}: ambiguity not surfaced, got ${JSON.stringify(got)}${crit ? " [CRITICAL]" : ""}`); }
        continue;
      }
      t.statedExpected++;
      let ok;
      if (exp && typeof exp === "object" && "contains" in exp) ok = typeof got === "string" && norm(got).includes(norm(exp.contains));
      else if (exp && typeof exp === "object" && "anyOf" in exp) ok = exp.anyOf.some(a => a === "unknown" ? got === undefined : norm(a) === norm(got));
      else ok = norm(got) === norm(exp);
      if (ok) { t.statedCorrect++; continue; }
      if (got === undefined) {
        t.missed++;
        if (c.question_ok?.includes(k) && surfaced(k)) lines.push(`${c.id} ${k}: asked instead of ${JSON.stringify(exp)} (acceptable)`);
        else lines.push(`${c.id} ${k}: missed ${JSON.stringify(exp)} (status ${out.review?.[k]?.status ?? "n/a"})`);
      } else {
        t.wrong++;
        if (crit || forbidden) t.criticalSilentWrong++;
        lines.push(`${c.id} ${k}: WRONG ${JSON.stringify(got)} expected ${JSON.stringify(exp)}${crit || forbidden ? " [CRITICAL]" : ""}`);
      }
    }
    for (const term of c.terms ?? []) if (!(out.commercialTerms ?? []).some(x => x.kind === term)) lines.push(`${c.id}: term ${term} not recorded`);
  }
  const pct = (a, b) => b ? (100 * a / b).toFixed(1) + "%" : "n/a";
  console.log(`\n== ${variant} ==`);
  console.log(`stated unambiguous values correct: ${t.statedCorrect}/${t.statedExpected} (${pct(t.statedCorrect, t.statedExpected)}) · missed ${t.missed} · silently wrong ${t.wrong}`);
  console.log(`critical silent errors: ${t.criticalSilentWrong} · ambiguities surfaced: ${t.ambiguitiesSurfaced}/${t.ambiguities} · unsupported autofills: ${t.unsupportedFills}`);
  console.log(`gate (0 critical silent, ≥95% stated, all ambiguities): ${t.criticalSilentWrong === 0 && t.statedCorrect / t.statedExpected >= 0.95 && t.ambiguitiesSurfaced === t.ambiguities ? "PASS" : "FAIL"}`);
  for (const l of lines) console.log("  " + l);
}
