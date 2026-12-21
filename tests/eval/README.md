# Extraction evaluation

Run from the repository root with Node 22 after npm ci. No secrets or running app are needed for the offline commands.

```sh
npm test -- tests/eval tests/lead/ai-extract.test.ts
node scripts/eval-extract.mjs --baseline-ref 92eaf735
node scripts/eval-extract.mjs --cases /absolute/path/cases.json --baseline-ref 92eaf735 --out /tmp/quotient-fresh-results.json
```

The runner loads the original TypeScript directly from the local Git object at 92eaf7355ea370df924613be0f9af8fc03c0590d. Run from a clean, frozen candidate and record its SHA and the input file checksum before scoring. Both revisions run with the same dependencies, a case-specific clock and no provider. The output file must be new. Its baseline and candidate arrays contain normalized fields, review, questions, commercialTerms, method, fallbackReason, latencyMs and issues by id. Baseline review and unavailable metadata are null. The default offline set combines 45 original cases and 61 new cases in cycle2.json across ten categories. All are synthetic development data. The independent reviewer keeps the locked set outside the repository, runs it only after freeze and replaces it after any critical correction.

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

## C6.1 pipeline trace at 7e39e16

Run `node scripts/eval-extract.mjs --trace` and `npm test -- tests/server/routes.test.ts -t C6.1`. The trace loads the pinned release candidate and its nine starter fixtures directly from Git. The route check uses the working tree with PGlite and a controlled date. No network model or real buyer is involved.

| Stage | Observed contribution | Failure mode |
| --- | --- | --- |
| Buyer input and rules | POST requests/parse validates text and buyer context. Rules populated 14/81 slots on nine short fixtures. On the separate original 45 development cases they matched 50/50 expected values and surfaced 19/19 conflicts. | Sparse fixtures exercise individual fields. They do not estimate production coverage. |
| Structured extraction | 9/9 simulated objects passed the extraction schema. They proposed 17 policy values. | A valid shape can still misinterpret amount scope or omit a second item. |
| Evidence and normalization | 17/17 proposals had verbatim quotes. The rules-backed projection retained 15/17. One extra invented city was rejected. Three of three checked budgets normalized to the expected paise totals. | A quoted cap may compete with a second cap. The projection itself calls the rules parser and cannot serve as a model-only baseline. |
| Reconciliation | Final review retained 14 fields, with zero changes from rules across 81 slots. Invalid output, refusal, throttling and timeout retained the conflict in 4/4 simulations. | The method label records model participation. It does not establish that the model added a correct field. |
| Clarification | 3/3 conflicting slots had an explicit question. 64/81 slots were unknown. The UI supplies generic questions for missing fields. | A single split request can prompt for two fields. An unknown value does not imply the buyer supplied ambiguous evidence. |
| Organisation defaults and review | In the route fixture, eight stated/derived values left warranty missing despite a saved default. An explicit zero advance survived a 30% default. The review component overlays corrections, recomputes an unedited per-unit cap and keys confirmation to text, title and candidate. | Read-only UI inspection. API tests emulate the final buyer edits and do not exercise browser interaction. Advisory terms stay in the review only. |
| Persistence | No RFQ after parsing. Incomplete payload rejected with 422. A complete policy with accepted false warranty and quantity edited from 20 to 12 was stored once with cap 78,000,000 paise. | The server validates the final policy, but the checkbox, source evidence and correction history are not persisted. |
