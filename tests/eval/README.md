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

The default run is offline. Only the designated operator may use live evaluation after separate key provisioning and guard verification. Use a dedicated project, a dedicated OPENAI_EVAL_API_KEY and one OS account on one durable machine. Do not use the application key. Only SHA-256 pinned synthetic JSON bytes are accepted for live runs. The runner checks the same bytes it parses. Keep results private. They can contain verbatim synthetic evidence.

The CLI uses Node 22 SQLite in `~/.local/state/quotient/cycle2-evaluation.sqlite` so independent commands and worktrees share atomic debits without network credentials. Preserve that file across retries, key rotation and upgrades. There is no reset option. A different host, home directory, deleted ledger or direct project use outside this tool defeats local accounting. Do not split a run across machines. `--max-usd` is a cumulative ceiling up to $10, including prior runs. The app has a separate PostgreSQL cap of $25 per UTC month, shared by all processes on that database. Apply the spend migration before enabling synthetic app traffic.

The standard direct Responses rates pinned 2026-12-21 are [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) $0.75/$4.50 and [GPT-5.4](https://developers.openai.com/api/docs/models/gpt-5.4) $2.50/$15 per million input/output tokens. Reserve at uncached rates with a conservative 10% regional margin. The estimated input ceiling is UTF-8 bytes of the serialized text request including instructions and schema plus 4096 framing tokens. Reject above 64,000 estimated tokens. Each attempt caps generation at 2,048 tokens including reasoning. One transient retry is reserved in advance. SDK retries and model substitution are disabled. A crash holds the full reservation. A missing usage record or failed attempt retains that attempt’s maximum. Reported usage settles each successful response, including refusals and truncation. Debits include margin and ignore cache discounts, so they are ceilings, not invoices. Recheck prices and framing before authorizing use. The cap depends on those bounds and a dedicated ledger.

App processing is off by default. Synthetic extraction requires QUOTIENT_AI_PROCESSING=synthetic in a demo or staging environment isolated to synthetic users and requests. Never paste actual customer material. The app screens obvious sensitive patterns but cannot identify all personal data or supplier material in prose. Customer processing remains disabled. The local provider stand-in requires demo mode, the literal local-fake key and the fixed loopback URL.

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

## Cycle 2 comparisons

Use the same clean revision and dependencies for B through E. Start in the repository root on Node 22 with node:sqlite support. The designated operator supplies the dedicated key outside the shell history. The commands below use the two original synthetic development files by default. To use one approved dataset add `--cases PATH`. Use a new output path for each run.

```sh
node scripts/eval-extract.mjs --mode A --out /tmp/rules-a.json
node scripts/eval-extract.mjs --mode B --out /tmp/rules-b.json
# Only after explicit operator approval and budget checks
node scripts/eval-extract.mjs --mode C --live --max-usd 10 --out /tmp/mini-c.json
node scripts/eval-extract.mjs --mode D --live --max-usd 10 --out /tmp/full-d.json
node scripts/eval-extract.mjs --mode E --live --max-usd 10 --out /tmp/hybrid-e.json
```

A runs the rules at 7e39e16. B runs working-tree rules. C uses OPENAI_MODEL (gpt-5.4-mini), D uses OPENAI_COMPARE_MODEL (gpt-5.4) and E uses OPENAI_MODEL with the app's reconciliation and fallback. Other model names are rejected. C and D use the extraction prompt with extra labels for question fields, conflict flags and commercial term kinds. They require a contiguous quote and valid field types and normalize units, amounts and dates from the model's own declarations. They never corroborate against rule values. A provider failure yields no proposals in C/D. Only E can fall back to rules. No request text, results or filenames are sent as metadata. The buyer's synthetic text is the only user input.

Precision counts correct normalized values per proposal. Recall counts them per expected value. Exact value accuracy uses expected keys with a proposal as its denominator. All-fields accuracy requires no missed, wrong or additional values. A failed model-only call always fails this measure. Conflict and question measures are separate. The conservative critical silent count includes **every** wrong or additional policy value with no field-specific question. This overcounts relative to a reviewer who preregisters a narrower critical subset or acceptable alternatives. Provider recovery counts explicit rules fallback per failed live request. Median and nearest-rank p95 include processing and retries.

Cost uses reported tokens including cache hits at 10% of standard input price. Missing cache details or unmeasured attempts make the request cost and complete-run average unknown. The conservative ledger debit remains separate. Invoice adjustments are outside this measure.

## C6.5 additional development sample

Use `--mode B --cases tests/eval/fresh.json` for the separate 62-case synthetic development sample. The default two-file set of 106 stays comparable. The new sample is offline only. Before tuning on this sample, c9994af scored 105/217 expected values, six wrong, 106 missed, no unsupported fills, 11/11 conflicts detected and 15/62 requests with all fields correct. It was authored after aggregate category feedback. It cannot substitute for a locked set.

In review-v3, a model can locate evidence. The server requires an independently verified span, rejects conflicting context and keeps the buyer in control of the final policy. Model-only runs still use their own scope and values. Both modes have a 20 second provider time budget shared by retries. Ledger operations, local processing and backoff can add overhead.

The review-v4 evidence check first accepts a literal match. It can remove surrounding whitespace, one pair of matching quotation marks and a terminal sentence mark when added by the provider. It never rewrites internal characters. For schema-valid model results, evidenceProposals counts policy proposals, specifications and commercial terms. unverifiableEvidence counts those without an exact substring after this check. The corresponding rate excludes provider and schema failures. Validation of meaning, units and conflicts may reject further proposals.
