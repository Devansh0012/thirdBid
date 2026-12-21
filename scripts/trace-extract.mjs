// RC-only counterfactuals. Count the model's raw and corroborated proposals
// separately from values that actually changed in the final review.
export async function trace(pipeline) {
  const { starters } = pipeline.load("tests/eval/starter");
  const { ExtractionSchema, toParseResponse } = pipeline.load("src/server/ai/extract");
  const keys = pipeline.PolicySchema.keyof().options;
  const now = "2026-12-21T08:00:00Z";
  const counts = { fixtureCases: starters.length, schemaValid: 0, fullPolicyChecks: 0,
    ruleFields: 0, rawProposals: 0, verbatim: 0, projectedFields: 0, reconciledFields: 0,
    changesFromRules: 0, conflictsWithQuestions: 0, unknown: 0, normalizedBudgets: 0,
    inventedEvidenceRetained: 0, fallbackRecovered: 0 };
  // The pinned client emits model metadata. Keep the CLI output a single JSON object.
  const info = console.info;
  console.info = () => {};
  try {
    for (const {id, text, model} of starters) {
      pipeline.setAiParserForTests(null);
      const rules = await pipeline.run(text, now);
      const x = ExtractionSchema.parse(model);
      counts.schemaValid++;
      const raw = [x.item, x.quantity, x.deliveryCity, x.deliverBy, x.budget, x.maxAdvancePercent,
        x.requireWarranty, x.requireGstInvoice, x.minEligibleSuppliers].filter(Boolean);
      counts.rawProposals += raw.length;
      counts.verbatim += raw.filter(p => p.evidence && text.includes(p.evidence)).length;
      const projected = toParseResponse(x, text, now.slice(0,10));
      counts.projectedFields += Object.keys(projected.fields).length;
      pipeline.setAiParserForTests(async () => ({output_parsed:x}));
      const result = await pipeline.run(text, now);
      counts.ruleFields += Object.keys(rules.fields).length;
      counts.reconciledFields += Object.keys(result.fields).length;
      for (const k of keys) {
        counts.fullPolicyChecks++;
        if (result.fields[k] !== rules.fields[k]) counts.changesFromRules++;
        const f = result.review[k];
        if (f.status === "conflict" && f.question && !(k in result.fields)) counts.conflictsWithQuestions++;
        if (f.status === "unknown") counts.unknown++;
      }
      // Per-unit, whole order and crore all-inclusive examples.
      if (id <= 3 && result.fields.maxTotalPaise === [130000000,130000000,1200000000][id-1]) counts.normalizedBudgets++;
    }
    const {text,model} = starters[5];
    pipeline.setAiParserForTests(async () => ({output_parsed:{...model,deliveryCity:{value:"Pune",evidence:"in Pune"}}}));
    if ((await pipeline.run(text, now)).fields.deliveryCity) counts.inventedEvidenceRetained++;
    for (const simulate of [
      async () => ({output_parsed:{}}), async () => ({refusal:true,output_parsed:null}),
      async () => { throw Object.assign(Error(),{status:429}); },
      async () => { throw Object.assign(Error(),{name:"AbortError"}); },
    ]) {
      pipeline.setAiParserForTests(simulate);
      const fallback = await pipeline.run(text, now);
      if (fallback.method === "rules" && fallback.review.maxTotalPaise.status === "conflict" &&
          fallback.fields.maxTotalPaise === undefined) counts.fallbackRecovered++;
    }
    return counts;
  } finally { console.info = info; pipeline.setAiParserForTests(null); }
}
