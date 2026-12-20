# Extraction evaluation

Run from the repository root with Node 22 after npm ci. No secrets or running app are needed for the offline commands.

```sh
npm test -- tests/eval tests/lead/ai-extract.test.ts
node scripts/eval-extract.mjs --baseline-ref 92eaf735
node scripts/eval-extract.mjs --cases /absolute/path/cases.json --baseline-ref 92eaf735 --out /tmp/quotient-fresh-results.json
```

The runner loads the original TypeScript directly from the local Git object at 92eaf7355ea370df924613be0f9af8fc03c0590d. Run from a clean, frozen candidate and record its SHA and the input file checksum before scoring. Both revisions run with the same dependencies, a case-specific clock and no provider. The output file must be new. Its baseline and candidate arrays contain normalized fields, review, questions, commercialTerms, method, fallbackReason, latencyMs and issues by id. Baseline review and unavailable metadata are null. The default 45 synthetic cases are development data. The independent reviewer keeps the locked set outside the repository, runs it only after freeze and replaces it after any critical correction.

Use a JSON array of objects like these.

```json
[
  {"id":"a","text":"2 chairs at ₹400 each","expected":{"itemDescription":"chairs","quantity":2,"maxTotalPaise":80000}},
  {"id":"b","text":"Budget ₹1L or ₹2L","expected":{},"conflicts":["maxTotalPaise"]},
  {"id":"c","text":"Deliver within 2 days of approval","expected":{},"unknown":["deliverByDate"],"terms":["delivery_anchor"]}
]
```

Use unique string IDs and list all unambiguous supported fields in expected. Type and range checks use PolicySchema. Optional now is an ISO timestamp with timezone, default 2026-12-21T08:00:00Z. Optional conflicts, unknown and allowedQuestions are arrays of Policy keys. Optional terms lists CommercialTermKind values. Compare strings ignoring case and repeated whitespace. A wrong value for an expected key counts as wrong, an omitted value as missed, and any extra key as an unsupported autofill. A conflict requires an absent value and a field-specific conflict question. Unnecessary questions counts prompts without a matching review question for a conflict, unknown or allowed key. This is a proxy, especially for legacy unstructured prompts. Check ambiguous wording and critical errors independently against the source. The pilot gate requires zero silent critical errors, all critical ambiguities surfaced and at least 95% correct across expected values. Report counts, including misses. Field accuracy alone cannot establish readiness.

## Provider checks

Vitest covers simulated structured responses and failures separately. Live measurements require explicit human approval of model, input and output upper rates, maximum context tokens and total cost. Use a dedicated provider project with a matching spending limit. Supply OPENAI_API_KEY privately through the process environment. The selected OPENAI_MODEL (or application default) must equal EVAL_APPROVED_MODEL. Set EVAL_CONTEXT_TOKENS to the model's full maximum context and EVAL_INPUT_USD_PER_MILLION and EVAL_OUTPUT_USD_PER_MILLION to approved upper rates including applicable surcharges. Unverified ceilings make the comparison unsafe. Do not run it if they are unavailable.

```sh
node scripts/eval-extract.mjs --baseline-ref 92eaf735 --live --max-usd "$APPROVED_USD" --limit 1 --out /tmp/quotient-fresh-live.json
```

Live mode sends only the pinned development fixture text in file order, never external cases or expectations. Each revision uses the same single configured model, one request per case, no retries, and a 2048 output-token cap. The reservation uses a full context at the stated input rate plus the output cap for every call, rounded up to microdollars. The run refuses insufficient funds before any call. This bound depends on correct operator-supplied limits. For usage reported by the provider, estimatedUsd is computed from returned counts at those rates. Actual billing may differ. No usage means unknown cost. Review individual methods, fallbacks, latency, prompt version and model in the output. Rules fallbacks in a live run are pipeline outcomes and provide no evidence of model quality.
