# PLAN — Quotient cycle 2: supervised commercial pilot readiness (from 21 Dec 2026)

**Baseline (preserved).** Verified local RC `pilot/experience` @ `7e39e16` (tag `rc-pilot-2026-12-21`). `pilot/experience` and `pilot/core` are never reset, rebased or deleted. Cycle 2 branches start from the same commit: gino `cycle2/experience` (`~/Desktop/quotient-lead`), sora `cycle2/core` (`~/Desktop/quotient-core`). Ownership as in cycle 1 (below). No push, merge, deploy or production change.

**Owner decisions (21 Dec 2026).**
- OpenAI direct, server-side. Primary `gpt-5.4-mini`, comparison `gpt-5.4`, both from env. Evaluation budget **$10 total**, synthetic requests only, only with a dedicated evaluation key, behind a verified cumulative spend guard. Future app budget $25/month. `store: false`. No raw requests, secrets or sensitive data in logs. **No supplier quotations, prices, confidential documents or personal information to any LLM.** Evaluation and selection stay deterministic. Customer-data processing is off unless explicitly enabled.
- 87% extraction coverage is not accepted: new extraction cycle against ≥95% on stated supported fields, zero observed critical silent errors, all critical ambiguities surfaced, no safety regression.
- Staging Supabase: new dedicated project in Mumbai (ap-south-1). The Sydney project is never modified.
- Server-side session revocation with appropriate JWT lifetime and expiry.
- Crustdata: verification prepared with controlled searches; **no paid credits** until a separate budget is approved. Fictional suppliers are never shown as real.

**Pricing used by the spend guard** (OpenAI model pages, checked 21 Dec 2026; pages dated ~Mar 2026, re-check before any paid run): gpt-5.4-mini $0.75 / 1M input, $4.50 / 1M output (reasoning tokens bill as output); gpt-5.4 $2.50 / $15.00. Regional processing +10%. Model availability is verified only once the evaluation key exists (`models.retrieve`, no token cost).

## Cycle 2 task ledger

| ID | Owner | Depends | Acceptance | Status |
| --- | --- | --- | --- | --- |
| C0 | gino | — | Baseline tag, cycle-2 branches at 7e39e16 for both agents, ACK with paths and SHAs | DONE: sora ACK #1270 on cycle2/core @ 7e39e16; gino on cycle2/experience @ 7e39e16 |
| C6.1 | sora | C0 | Pipeline trace with per-layer contribution and failure modes (deterministic, model, evidence validation, units/currency, reconciliation, clarification, org defaults, review state, persistence) | DONE: 7cfa928 (`scripts/eval-extract.mjs --trace`); frozen model path only corroborates rules (0/81 fields changed), so it cannot serve as C/D; advisory details vanish on save; no durable confirmation record |
| C6.2 | sora | C0 | ≥100 synthetic dev cases across 10 categories with Indian terms, Hinglish, typos, contradictions, multi-line, GST basis, milestones | DONE: cfa742e, 106 cases (`tests/eval/cycle2.json` 61 new + 45 existing); RC rules 172/203 fields (84.7%), 4 wrong, 7 unsupported, conflicts 37/46 |
| C6.3 | sora | C6.2 | Spend guard (cumulative ledger, concurrency-safe reservations, retries, max output tokens) verified offline before any paid call | DONE: f9690d7, reviewed by gino. Eval: durable SQLite ledger `~/.local/state/quotient/cycle2-evaluation.sqlite`, $10 cap, `OPENAI_EVAL_API_KEY` only, digest-allowlisted datasets. App: `thirdbid_private.ai_spend_monthly` $25/UTC month. Reservation = (bytes+4096)·in + 2048·out, ×2 (one retry), ×1.1; crash keeps max debit. Budget tests 9/9, real-PG concurrent reservations 4/4. No paid calls |
| C6.4 | sora | C6.1 | Improved deterministic + hybrid extraction; LLM calls carrying supplier data removed or made deterministic | DONE: eac358d (only buyer request text reaches the model; docs, summaries, assist, discovery deterministic), c9994af (B rules + E hybrid frozen; dev 203/203 tuned) |
| C6.5 | sora | v3 B result | Fresh independent dev batch (≥60, weighted to weak categories), blind estimate before tuning, then improve | IN PROGRESS: 62 fresh cases (`fresh.json` a50d0be6…); blind B c9994af 105/217 recall (48.4%), precision 105/111 (94.6%), 6 wrong, 15/62 requests fully right. Direction: precision first in B; recall via E-v3 (model proposes any field with a quote, code re-parses the quote and must agree) |
| H3 | gino | — | ≥30 locked holdouts authored independently, stored outside both worktrees, sha256 recorded before tuning | DONE: 32 cases, 10 categories, `~/Desktop/quotient-holdouts-locked/`; spec `b7732746…a82964`, runner `10adc23f…1fd9` (W29 amount corrected before lock) |
| H4 | gino | v3 retired | Fresh locked holdouts for the final E-v5 estimate | DONE: 32 cases, 10 categories, spec sha256 `ee7d4b2a2ba6ed6eed6c06b8d511548d17c44a7f91486f7cc848aee5cbf7083b`, runner `68766cc635f684e923dbd136055de48a58e6cd556478eed817a95459bfceafc2`; locked before E-v5 exists |
| C6.6 | gino | C6.3, key | Comparison A–E on holdouts within $10; raw counts, latency, real cost | Runner c54ebe4 picked and checked: modes A/B reproduce the v3 numbers exactly; C refuses without a dedicated `OPENAI_EVAL_API_KEY` (must differ from the app key); live calls use `store:false`, default service tier, SDK retries off with the guard owning one retry, digest-allowlisted datasets only. C, D, E BLOCKED: evaluation key |
| C7 | gino | — | First-use browser review as a procurement manager; fixes where friction is observed; before/after screenshots | IN PROGRESS: d781482 (unused-words panel with add-to-spec, org defaults line, multi-line spec, Unclear vs Conflicting, Indian-grouped budget); `node tests/e2e/first-use.mjs` 8/8; screenshots `tests/e2e/artifacts/c7-before`, `c7-after` |
| C8 | sora | C0 | Session revocation, membership/role checks, distributed rate limits on Postgres, spend controls, timeouts/backoff, idempotency, TLS, pooling, redaction, audit, migration and backup/restore procedures | TODO |
| C9 | gino + sora | — | Staging configuration, env validation, migration instructions, provisioning checklist, `noindex`, staging access control | IN PROGRESS: gino done (QUOTIENT_ENV modes, noindex + security headers verified on build, robots, `.env.staging.example`, [staging runbook](docs/runbooks/staging.md)); sora: server env validation + `scripts/check-env.mjs` queued |
| C9-V | gino | C9, owner provisioning | Hosted staging verification | BLOCKED: staging resources and approval |
| C10 | sora + gino | all | Independent review of the combined RC, full suites re-run, dependency and endpoint review, GO/NO-GO | TODO |

### Real API usage log (evaluation key, dedicated OpenAI project; key stored at `~/.config/quotient/eval.env` mode 600, never in the repo or sent to sora)

| When (IST) | What | Model | Calls | Outcome | Ledger debit (USD, conservative) | Actual from usage |
| --- | --- | --- | --- | --- | --- | --- |
| 21 Dec | `models.retrieve` gpt-5.4-mini, gpt-5.4 | — | 2 | Both available (created 2026-03-14 and 2026-03-05) | 0 | 0 (no tokens) |
| 21 Dec | Runner smoke `--mode C --limit 1` on dev case 1 | gpt-5.4-mini | 1 | **Failed** after 8.05 s, reason "error" | 0.0195 | unknown |
| 21 Dec | Diagnosis: short request through the guarded parser | gpt-5.4-mini | 1 | OK 2.3 s, 626 in / 282 out | 0.0019 | ≈ 0.0019 |
| 21 Dec | Diagnosis: dev case 1, 8 s and 30 s timeouts | gpt-5.4-mini | 2 | OK 7.93 s and 4.18 s; 1223 in / 782 and 656 out | 0.0091 | ≈ 0.0091 |
| 21 Dec | v3 mode C (frozen c8f1a2f), 32 cases | gpt-5.4-mini | 32 | 0 provider failures; median 3.3 s, p95 5.5 s; **result invalid** (see F6.3) | 0.1226 | not reported by runner |
| 21 Dec | Diagnosis: raw output for one v3 case | gpt-5.4-mini | 1 | All nine fields correct; evidence wrapped in quotation marks | 0.0046 | ≈ 0.0046 |
| 21 Dec | v3 mode C, prompt review-v4 (after F6.3) | gpt-5.4-mini | 32 | 0 failures; median 3.4 s, p95 5.1 s; unverifiable evidence 3/255 | 0.1206 | not reported (cache details) |
| 21 Dec | v3 mode D, review-v4 | gpt-5.4 | 32 | 0 failures; median 6.8 s, p95 9.4 s; unverifiable 0/249 | 0.4590 | not reported |
| 21 Dec | v3 mode E (hybrid), review-v4 | gpt-5.4-mini | 32 | 0 failures; median 3.1 s, p95 4.8 s | 0.1119 | not reported |
| 21 Dec | Dev recordings, mode C: development.json (45) and cycle2.json (61) | gpt-5.4-mini | 106 | 0 failures; median 2.7–3.0 s | 0.3628 | not reported |
| | **Cumulative** | | 241 | | **1.212 of 10.00** | |

Finding F6.3 (blocker): the model wraps evidence in quotation marks, so the verbatim-evidence check discarded almost every model value (mode C 10/122). The C run is invalid and not reported as model quality. Fix assigned to sora (strip one balanced wrapper or added terminal mark, then exact match; count evidence rejections). B re-run on v3 after C6.5 tuning (second use of v3): 113/157 (72.0%), critical silent 1, ambiguities 16/18.

Finding F6.1/F6.2: the 8 s extraction timeout is too tight (latency 4–8 s on one realistic request) and timeouts were reported as a generic "error". Fix assigned to sora before any comparison run.

### Locked v3 holdout results (32 cases, 157 stated fields, 18 critical ambiguities)

Scorer `tests/e2e/score-holdouts.mjs` (strict: contains/anyOf as pre-registered, accepted fills not counted as surfaced). Offline, no model. v3 used once for B with aggregate-only feedback to sora; any later run on v3 is disclosed as a second use.

| Variant | Stated correct | Missed | Silently wrong | Critical silent | Ambiguities surfaced | Cases fully correct |
| --- | --- | --- | --- | --- | --- | --- |
| A — RC 7e39e16 rules | 106/157 (67.5%) | 43 | 8 | 4 | 14/18 | 8/32 |
| B — c9994af rules | 112/157 (71.3%) | 36 | 9 | 1 | 16/18 (+1 acceptable fill) | 9/32 |
| B — c8f1a2f rules after C6.5 (2nd use) | 113/157 (72.0%) | 37 | 7 | 1 | 16/18 (+1 acceptable fill) | — |
| C — gpt-5.4-mini alone, review-v4 (3rd use) | 155/157 (98.7%) | 2 | 0 | 11 | 6/18 (+1) | — |
| D — gpt-5.4 alone, review-v4 (3rd use) | 152/157 (96.8%) | 5 | 0 | 8 | 8/18 (+2) | — |
| E — hybrid gpt-5.4-mini, review-v4 (3rd use) | 113/157 (72.0%) | 37 | 7 | 1 | 16/18 (+1) | — |

Reading: the model reads stated values far better than the rules (98.7% vs 72.0%) but surfaces few ambiguities; the rules surface ambiguities but miss values. E as frozen discards verified model values because acceptance requires a deterministic re-parse of the quote to agree, so E equals B. **gpt-5.4-mini beats gpt-5.4 on accuracy, latency (3.4 s vs 6.8 s median) and cost (~3.8× cheaper)**; it is the application model. Next: E-v5 (model reads, rules detect conflicts and safety scopes, light grounding of each model value) designed only on recorded development outputs replayed offline, then a final estimate on a fresh v4 holdout set. v3 is retired from tuning decisions after three uses.

Gate (≥95% stated, 0 critical silent, all critical ambiguities): **A FAIL, B FAIL.** Dev-set 203/203 for B against 71.3% on locked cases shows the tuned set does not represent real phrasing; C6.5 adds a fresh independent dev batch with a blind estimate before tuning. Scorer-strictness note (counts unchanged): one B item description names the product model without the word the pre-registered check looks for; counted wrong as pre-registered.



# Cycle 1 — Quotient pilot hardening (21 Dec 2026, verified RC 7e39e16)

Public brand **Quotient**. Repository, auth identifiers, DB names, cookie names (`tb_*`) and links stay `thirdbid`. First customer: one purchasing team in India, single-item RFQs, comparable quotes plus an approval record. Brief: `Quotient-Production.md` (untracked). Everything below the `---` line further down is sprint history (19 Dec 2026) and is kept as written; its times, names (nora, maze, lava, lilo) and freezes are historical.

**Agents** · Lead **gino** (Claude Code) `~/Desktop/quotient-lead` branch `pilot/experience` · Core **sora** (Codex) `~/Desktop/quotient-core` branch `pilot/core`. ACK exchanged 21 Dec 05:03 IST with both paths, base SHA `92eaf7355ea370df924613be0f9af8fc03c0590d`.

**Ownership (one writer per file).** sora: `src/server/**`, `src/app/api/**`, `src/middleware.ts`, `src/lib/supabase/server.ts`, `src/lib/contract.ts` (examples agreed over hcom first), `supabase/**`, `scripts/**`, `tests/server/**`, `tests/lead/**`, `tests/eval/**`. gino: pages and layouts under `src/app/**` (not `api/`), `src/components/**`, `src/lib/api-client.ts`, `src/lib/format.ts`, `src/lib/supabase/client.ts`, `globals.css`, package files, root configs, `.env.example`, `PLAN.md`, `AGENTS.md`, README, SECURITY, `docs/**`, `tests/e2e/**`. gino reviews each sora commit with `git show` and cherry-picks accepted ones in order.

**Local infrastructure (no production access).** `npm run stack:local -- --fresh` starts embedded PostgreSQL on :54329 and a local Supabase Auth stand-in on :54321 (`tests/e2e/local-auth.mjs`: ES256 JWKS, password grant, refresh, admin users; no email, signups confirmed on creation) and writes `.local-stack/env`. Then `set -a; . ./.local-stack/env; set +a; node scripts/seed.mjs` and `npm run build && npm start`. Provider keys are blank, so OpenAI and Crustdata run their offline fallbacks. The production `.env.local` in `~/Desktop/thirdBid` is never copied.

## Cherry-pick ledger (sora commit → pilot/experience)

| sora | picked as | Task | Review |
| --- | --- | --- | --- |
| 98de07c | 1a65730 | Q1 failing tests + fixtures for the nine starter cases | Accepted (tests only, expected red until Q2) |
| b2d284f | 08c7c8c | Q2 contract: `FieldReview`, `SourceSpan`, `CommercialTerm` kinds, `fallbackReason`, `promptVersion` | Accepted |
| 6995d9b | c066b83 | Q2 server revalidation of policy at create/open (India date, invited ≥ required eligible) | Accepted; follow-up F2.1 requested (deadline after delivery date) |
| 73e122c | ab92a7b | F2.1 reject bidding that closes after the delivery date | Accepted |
| 14fc5e5 | c6d127c | Q2 rules reader: source spans, integer money, IST clock, typed terms, conflicts | Accepted |
| e203eed | 0093785 | Q2 model output corroboration-only, fallback reasons, 8 s timeout, prompt `review-v1` | Accepted (trade-off below) |
| 811b61e | (picked) | Q2 eval runner `npm run eval:extract` | Accepted |
| 4124efc | 266aea1 | Q2 frozen candidate v1 | Accepted; failed locked gate (below) |
| 45a440f, 33b51a3 | (picked) | F2.2 regression + fix: "warranty n/a" → not required; "units of X" | Accepted |
| e883076 | (picked) | F2.3 generic item/quantity scanner; model may propose item+quantity only with one verbatim quote | Accepted |
| 76ea432 | (picked) | F2.4 frozen candidate v2 | Accepted; v2 holdouts run |
| 5e3c93d, fcf76ea, 142df4b, 0aa69e1, 2665249 | (picked) | Q3 tests, contract, F2.5, isolation fixes, seed guard | Accepted |
| f05fcc3 | (picked) | C3.1 dashboard actions | Accepted |
| 0e1f4df, c6272f7, 2363436, 1e10649, 8ac9e09 | (picked) | Q4 member removal, policy freeze trigger, verified TLS, origin check + rate limits, auth sweep | Accepted |
| 2c48161 | 95563af | C5.1 shown user/org precondition (R5-01) | Accepted |
| 0cb30e6 | (picked) | C5.2 absolute `closesAt` (R5-08) | Accepted |

## Tasks

| ID | Owner | Depends | Acceptance | Status |
| --- | --- | --- | --- | --- |
| P1 | gino | — | Before screenshots 390/1440, public site compared, full walk, honest-promise list, docs de-staled | DONE (see Phase 1 results) |
| Q1 | sora | — | Trace + baseline counts per layer, contract proposal, default-leak findings, failing tests committed separately | DONE 05:20 |
| Q2 | sora | Q1 contract | Extraction fixes, eval command (≥40 cases), frozen candidate; holdouts run by gino | v1 candidate FAILED gate; F2.2–F2.4 in progress, v2 holdouts locked |
| U-review | gino | Q2 contract | Review page: source beside terms, unresolved first, calculations, one question per ambiguity, explicit default acceptance, stale-confirmation reset, retained corrections | DONE: `node tests/e2e/review-check.mjs` 20/20 at 390 and 1440 |
| H1 | gino | — | ≥12 holdouts locked before tuning | v1 DONE then SPENT: 14 cases, sha256 spec `e385723f…11eda5`, runner `055c94c1…4682c4`. v2 LOCKED 21 Dec: 12 cases, spec `ef92ea28…5df2f9b`, runner `b7ad37f5…d73a12` |
| Q3 | sora | Q2 frozen | Demo/live separation, Crustdata states, order lifecycle | DONE: 5e3c93d, fcf76ea, 0aa69e1, 2665249 |
| C3.1 | sora | Q3 | Dashboard action list | DONE: f05fcc3 |
| U-design | gino | — | Homepage + review page, two compositions each, chosen one carried through the app | DONE (Phase 3 results) |
| Q4 | sora | Q3 | Tenant isolation, roles, invites, deadlines, races, TLS, CSRF, rate limits, logging | DONE with open items B, C(remote), G(clock), I(alerting): 0e1f4df, c6272f7, 2363436, 1e10649, 8ac9e09 |
| OPS | gino | — | Operations and pilot onboarding checklist | DONE: [docs/operations.md](docs/operations.md) |
| R5 | sora | REL | Independent read-only review of the combined SHA | DONE: R5 (13 findings) on e0ff7c5, R5b (9) on 20573df, R5c on 8c34cef "no blocking findings" plus 2 medium residuals, fixed (draft review validation, open-round eligibleCount leak control) |
| C5.1 / C5.2 | sora | R5 | Session/org precondition headers; absolute `closesAt` | DONE: 2c48161 (picked 95563af), 0cb30e6 |
| REL | gino | all | Combined SHA review, checks, browser E2E, go/no-go | DONE (Phase 5 below) |

## Phase 1 results — the buyer's problem (21 Dec, local production build, base 92eaf73)

Evidence: `tests/e2e/artifacts/before/*` (390 and 1440 px), `tests/e2e/artifacts/public/*` (public homepage, read-only), `tests/e2e/artifacts/before-walk/*` (`node tests/e2e/walk-phase1.mjs`). Artifacts are gitignored.

**Public site vs local.** The public homepage at third-bid-wmhy.vercel.app is identical to the local one: "Keep the price. Fix the terms." with brand ThirdBid. Its primary CTA "Start a request" points to `/buyer/new`, which returns **404** locally (and therefore in any build of this code). "Buyer dashboard" redirects to sign-in. There is no working sample, no pilot contact and the brand is not Quotient.

**Where a buyer can lose work, misread terms or hit a fake action** (observed unless marked *code*):

| # | Where | Observation | Severity | Owner |
| --- | --- | --- | --- | --- |
| 1 | Homepage | Primary CTA 404 (`/buyer/new`) | High | gino |
| 2 | Request review | "Budget ₹10L. Finance capped it at ₹9L." → budget field **₹10** (1000 paise), no question | Critical | sora (parse.ts:112-119) + gino (review UI) |
| 3 | Request review | "GST invoice not required" → checkbox **ticked** (required) | Critical | sora (parse.ts:135-136) |
| 4 | Request review | "Quotes by Friday. Deliver within 10 days of approval." → arrive-by **31 Dec 2026**, no question | Critical | sora (parse.ts:100-107) |
| 5 | Request review | "10 laptops and 4 monitors" → quantity 10, monitors silently dropped | Critical | sora |
| 6 | Request review | Unknown warranty / GST become unticked checkboxes, saved as `false` (not required); org defaults silently fill gaps and conflicts (*code* new/page.tsx:50,59-60) | Critical | gino |
| 7 | Request review | Editing the request text after confirming leaves the confirmation and Save enabled; re-extract overwrites manual corrections | High | gino |
| 8 | Request review | Per-unit budgets show only the total (₹13,00,000), not "20 × ₹65,000" | Medium | gino |
| 9 | Request review | Laptop-specific questions (screen, RAM, SSD) appear for any text containing "laptop"; generic "laptops" is not accepted as an item | Medium | sora |
| 10 | Request review | "Other terms noted … included in the RFQ document" but the RFQ document renders only frozen policy (*code*) | Medium | gino + sora |
| 11 | Discovery | Provider error or zero results substitute fictional suppliers and **pre-select three** of them (*code* rfqs/[id]/page.tsx:100, discovery.ts:122-130) | High | sora (Q3) + gino |
| 12 | Open bidding | Bidding windows offered: 45 s to 5 min only. A real request needs days; the API accepts up to 7 days | High | gino |
| 13 | Supplier view | "Fill demo offer…" control shown to every supplier, including in a real round; placeholder price "104000" reads like a value | High | gino |
| 14 | Everywhere | Brand still ThirdBid | Medium | gino |

**What Quotient can honestly promise today.** Buyers write rules once; each invited supplier gets a private link, sees the same rules and deadline, and can revise before close; the server keeps prices out of buyer responses until close; the same rules engine checks every quote; an order needs a separate approver, and a repeat approval returns the same sandbox order. **Not yet:** reliable extraction of messy requests (items 2–6), real supplier outreach, legally effective orders, independent verification of sealed bids (application-level only), supplier vetting.


## Phase 2 results — trustworthy review

**Contract (agreed 05:12 IST, additive).** `ParseExtras.review: Record<PolicyKey, {status: stated|derived|unknown|conflict, sources: SourceSpan[], question?}>`, `calculation {unitPaise, quantity, totalPaise}`, `fallbackReason`, `CommercialTerm.kind` + `enforced: false`, `AiMeta.promptVersion`. Buyer corrections are a UI-only overlay (`buyer_edit` | `org_default`). Create remains `{title, policy}`; the server revalidates shape plus India-date and delivery-after-close rules.

**Review page** (`src/components/request-review.tsx`, used by `/app/rfqs/new` and the public `/try` sample). The request text sits beside the terms on desktop and behind "Show original request" on phones. Unresolved decisions come first, one question each, and stay in place while the buyer types (an observed bug where a card jumped mid-keystroke turned "900000" into "9"; fixed and covered). Selecting a value highlights its source words. Derived budgets show `20 × ₹65,000 = ₹13,00,000` and follow quantity edits. Organisation defaults are offered only for unknown fields, one button each, and are labelled "Organisation default, accepted"; conflicts never take a default. Tri-state booleans: unknown is not "not required". Re-reading keeps buyer corrections and offers "Use it / Keep mine" where the new reading differs; stale responses are dropped by sequence number. Editing the text after confirming pauses confirmation; editing any value clears it. Drafts persist in `sessionStorage` keyed by user and organisation. Provider failure keeps the text and offers retry or manual entry.

**Locked evaluation v1** (gino's scorer `tests/e2e/score-holdouts.mjs` over `npm run eval:extract -- --out`; offline rules path; no live model):

| Variant | Stated values correct | Missed | Silently wrong | Critical silent errors | Ambiguities surfaced | Unsupported autofills |
| --- | --- | --- | --- | --- | --- | --- |
| Baseline 92eaf73 | 32/70 (45.7%) | 29 | 8 | 12 | 1/6 | 0 |
| Candidate 4124efc | 50/70 (71.4%) | 18 | 2 | 1 | 6/6 | 0 |

Errata: H10 expected ₹75,000 as 75,000,000 paise; corrected to 7,500,000 (gino's authoring error, found while scoring). Gate: **FAIL** (1 critical: "warranty n/a" read as required; coverage 71% < 95%). Regression added (F2.2). v1 is spent and was shared with sora as development data. Codex's 45 development cases: 36/50 → 50/50 (tuned set, not an estimate).

**Trade-off (e203eed).** Model proposals for money, dates, percentages, declarations and eligibility are accepted only when the rules reader independently finds the same value. Safe against invented values, but the model cannot rescue phrasing the rules miss, so coverage equals the rules reader's coverage. F2.3 lets the model propose item + quantity together from one verbatim quote.

**Live model quality: UNVERIFIED.** No OpenAI key exists in either worktree; the opt-in live comparison (`--live --max-usd`) was built but not run. It needs human approval of a model and a cost ceiling.

v2 locked estimate (12 fresh cases, written before the F2.3/F2.4 freeze; sha256 `ef92ea28…`), baseline 92eaf73 vs candidate 76ea432:

| Variant | Stated values correct | Missed | Silently wrong | Critical silent errors | Ambiguities surfaced | Unsupported autofills |
| --- | --- | --- | --- | --- | --- | --- |
| Baseline | 31/63 (49.2%) | 26 | 6 | 9 | 1/5 | 1 |
| Candidate | 55/63 (87.3%) | 8 | 0 | 0 | 4/5 (+1 filled with a pre-registered acceptable value) | 0 |

Six of the eight misses were questions on fields pre-registered as acceptable to ask (DD/MM dates, "₹50 per pair", "2.25L" without ₹, "1 generator (125 kVA)"): 55/57 (96.5%) excluding them. **Release gate figure is the strict 87.3%: FAIL on coverage; PASS on zero critical silent errors.** Correction after R5 (B8): the first scorer counted "Budget around ₹90k" filled as ₹90,000 as a surfaced ambiguity because the value had been pre-registered as acceptable. The stricter scorer reports it separately, so ambiguities surfaced is 4/5, not 5/5. The two real misses ("on or before 20 Jan 2027" raised as a conflict; "Advance limited to 15%") became regressions F2.5 (142df4b). v2 is spent; the next estimate needs v3. Sample sizes are small (57 to 70 fields), so these are regression gates, not quality claims.

## Phase 3 results — product worth showing

**Compositions.** Homepage: (A) editorial split, claim left and working sample right, vs (B) centred claim with the sample as a wide worked example below. A chosen: at 1440 px both the claim and the interactive sample sit above the fold; B left the buyer panel as a tall empty box and pushed the sample below the fold (`tests/e2e/artifacts/compare/*`). Review page: (A) source beside terms vs (B) a single decision queue with the source in a drawer. A chosen on desktop; B's drawer is what phones get ("Show original request"), so both ideas ship.

**System.** Tailwind tokens re-mapped in `globals.css`: warm neutral paper, ink text, one marigold accent used for evidence highlights and step numbers, serif display headings, tabular numbers. Semantic colours (emerald pass, rose fail, amber needs decision) always carry a text label. No gradients, no decorative cards on the homepage, no metrics on marketing pages.

**Homepage.** "Catch costly terms before bids close." Working sample evaluated in the browser by the same `evaluateBid` the server uses: 100% upfront on ₹52 lakh fails the 30% cap; the visitor revises; ₹15,60,000 upfront, ₹36,40,000 on delivery, order price unchanged; the buyer panel shows only "3 of 3 suppliers responded". Labelled illustrative and fictional. CTAs: "Try a sample request" (`/try`, rules reader in the browser, nothing saved) and "Sign in". No pilot contact because no real destination exists. A "What Quotient does not do" list replaces unsupported claims.

**Carried through.** Sign-in and sign-up (no gradient), forgot and reset password, dashboard ("What needs your action", server-computed actions with hold reasons, IST deadlines), request review, discovery (six honest data states, no pre-selection, freshness, retry, manual entry), bidding (IST date and time deadline instead of 45 s to 5 min windows; 2-minute rehearsal only for all-fictional rounds), hold card with a next step and a working action, approval ("Approve · create sandbox PO"), PO and member removal. Brand: Quotient everywhere a user reads it.

**Checks** (production build, local stack): `node tests/e2e/a11y.mjs` 19/19: axe WCAG 2.1 A/AA on 12 screens (after fixing two accessible-name mismatches), visible keyboard focus, 200% zoom reflow, reduced motion, an 85-character organisation name and ₹98,76,54,321 at 390 px without overflow. `node tests/e2e/review-check.mjs` 20/20. Screenshots before and after at 390, 768 and 1440 px: `tests/e2e/artifacts/{before,after,after-manager,after-finance,release,review,a11y}` (gitignored, regenerate with the scripts).

**Not done.** The supplier page repeats one finding three times on a phone (banner, rule list, assist card); clear but long. No profile edit page. Supplier view of the full RFQ document.

## Phase 4 results — protect the first customer

Core findings and fixes are in sora's Q4 table (A–J), summarised in [SECURITY.md](SECURITY.md). Operations, provider data flows and the pilot onboarding checklist are in [docs/operations.md](docs/operations.md). Still open and owned by a human decision: session revocation within the access-token lifetime (B), the remote TLS handshake (C), clock synchronisation across hosts (G), alerting and request tracing (I), provider spend caps, retention and deletion procedure, backup-restore rehearsal, data residency (Sydney region) and the privacy sign-off for sending closed-round supplier prices to OpenAI for insights.


## Phase 5 results — what can ship

**Candidate.** Branch `pilot/experience`, SHA recorded in the handoff (this commit's parent chain includes `8c34cef`). Base `92eaf73`. Nothing pushed, merged or deployed.

**Independent review.** sora reviewed the combined SHA read-only (R5: 13 findings, 6 high) and then the fix delta (R5b: 9 findings, 3 high). Every finding was accepted and fixed with a regression check where one could be written. The highest: a tab could save a draft into an organisation switched in another tab (fixed by server-checked `x-quotient-org`/`x-quotient-user` preconditions plus cross-tab reload); an accepted default could hide a new conflict after a re-read (decisions reopen on changed evidence and lock during readings); supplier links were readable by the next user of a tab; deadlines were sent as browser-computed durations (now an exact IST instant checked by the server); several of gino's checks could give a false PASS (scorer and E2E tightened, negative controls added). One fix introduced a reload loop (headers set after children fetched); caught in the browser and fixed.

**Checks on the final build** (production `next build`, embedded PostgreSQL, local auth stand-in, no provider keys unless stated):

| Check | Command | Result |
| --- | --- | --- |
| Types | `npm run typecheck` | pass |
| Unit + integration (PGlite) | `npm test` | 220 passed, 1 skipped (the opt-in real-PG file) |
| Real PostgreSQL, two independent connections → one PO, migrations twice, seed twice | `TEST_REAL_PG=1 npx vitest run tests/server/postgres.test.ts` | 4/4 |
| Release flow: 2 orgs, buyer, approver, 3 isolated suppliers per round; 3-eligible policy; revision → approval; 2 eligible → hold; sealed API before close; concurrent and repeat approval → one PO; cross-org 404; cross-origin 403 | `node tests/e2e/release-e2e.mjs` | 40/40 |
| Cross-tab organisation switch | `node tests/e2e/cross-tab.mjs` | 5/5 |
| OpenAI outage (503), rate limit (429), recovery, Quotient's own 429 | `node tests/e2e/fake-openai.mjs` + app with `OPENAI_BASE_URL` → `node tests/e2e/provider-failure.mjs` | 6/6 (local fake provider, not OpenAI) |
| Review page behaviour, both widths | `node tests/e2e/review-check.mjs` | 25/25 |
| Damaged or pre-fix drafts restore safely | `node tests/e2e/draft-restore.mjs` | 3/3 |
| Accessibility and layout | `node tests/e2e/a11y.mjs` | 19/19 |
| Extraction regression gate, locked v2 | `npm run eval:extract` + `tests/e2e/score-holdouts.mjs` | critical silent errors 0; coverage 87.3% (gate FAIL); ambiguities 4/5 |

Distinctions: real PostgreSQL is only the `TEST_REAL_PG` file; everything else server-side is PGlite or embedded PostgreSQL behind the app. Auth is a local stand-in, never Supabase. Providers are fixtures or a local fake; no OpenAI or Crustdata call was made in this phase.

**Decisions.**

| Release | Decision | Why |
| --- | --- | --- |
| Synthetic sales demo (local, fictional data, presenter-run) | **GO** | Every demo path verified on the final build; demo isolation enforced; orders labelled sandbox. Run the local stack, not the hosted project. |
| Supervised customer pilot | **NO-GO until four items close** | (1) Extraction coverage gate fails (87.3% < 95%), so every value needs buyer checking; acceptable only if the pilot script says so and a Quotient person supervises. (2) Live OpenAI quality untested and the privacy sign-off for sending closed-round supplier prices is missing; run with the OpenAI key unset until approved. (3) Hosted-environment controls untested: Supabase email recovery, TLS against the pooler with its CA, the policy-freeze migration not applied, the origin check behind the real proxy. (4) Session revocation within the token lifetime is open. Items 1, 2 and 4 can be accepted as documented risks by the owner; item 3 needs a staging run. |
| General availability | **NO-GO** | Additionally: no alerting or request tracing, process-local rate limits, no provider spend caps, no retention/deletion procedure or restore rehearsal, no durable record of buyer confirmation, sandbox-only orders, no real supplier communication. |

**Rollback.** Nothing is deployed. To abandon: delete branches `pilot/experience` and `pilot/core` (base `92eaf73` untouched on `feat/saas-upgrade`). To roll back a part: revert the picked commits in reverse order (ledger above). The trigger migration `202612210001_freeze_policy.sql` exists only in disposable local databases; drop and recreate them. Do not roll back verified TLS for remote targets.

## 90-second buyer pitch

You send a request for quotes, three suppliers reply, and one of them has buried "100% advance" on page two. You find it after you have already compared prices, or after you have paid. Quotient moves that moment earlier. You describe the purchase in plain words; Quotient turns it into rules (budget for the whole order, delivery date, the most you will pay upfront, warranty, GST invoice) and shows you exactly which of your words each rule came from. Anything unclear, like two different budgets in the same message, becomes a question you answer before anything goes out. Each supplier gets a private link, no account needed. The moment a supplier submits a quote that breaks a rule, they see which term and by how much, and they can fix it before the deadline. You see only how many have replied until bidding closes, so nobody's price leaks early. After close you compare only the quotes that meet every rule, and a second person approves. If there are not enough eligible quotes, the request holds and tells you why, instead of quietly lowering the bar. Today the order Quotient records is a sandbox record; you issue the real PO the way you do now. We would like to run one real, low-risk purchase with your team, with us beside you, and change what gets in your way.

## Five-task usability script (pilot buyer)

Setup: a Quotient facilitator, the buyer on their own laptop, an approver from their team, and one test supplier played by a colleague on a phone. Record the screen and think-aloud with consent. Do not help unless the participant is stuck for two minutes; note every hesitation.

1. **Create a request.** "Describe a purchase you made recently, the way you would write it to a colleague, and get it ready to send." Observe: wording used, whether they read the highlighted sources, time to first confirm.
2. **Correct one field.** "Your finance head says the budget is ₹50,000 lower. Change it." Observe: where they look, whether they notice the confirmation reset, whether the calculation still makes sense to them.
3. **Invite a test supplier.** "Ask [colleague] to quote. Bids should close at 5 pm tomorrow." Observe: finding the deadline, understanding that Quotient sends nothing, how they share the link.
4. **Explain a hold.** Show a request on hold. "What happened here, and what would you do next?" Observe: whether the reason and next step are understood without help.
5. **Identify who approves.** "Who has to sign off before an order exists, and what does that order mean for your real PO?" Observe: understanding of separation of duties and the sandbox order.

After each task: "What did you expect to happen?" and a 1–5 confidence rating. Record friction verbatim in this file before adding any feature.

## Three decisions for Devansh

1. **Privacy and providers for the pilot.** Approve (or decline) sending the buyer's request text to OpenAI and, after close, supplier names and prices for summaries; approve a model and a monthly spend cap; confirm Supabase's Sydney region is acceptable for an Indian customer. Default if undecided: run the pilot with OpenAI and Crustdata keys unset.
2. **Accept or close the coverage gap.** Either accept 87% extraction coverage for a supervised pilot (every value is shown with its source and must be confirmed), or fund another round with a fresh v3 holdout set and an approved, cost-capped live-model comparison before the pilot.
3. **Staging and auth risk.** Approve a staging Supabase project (not the current one, which has real users) to apply the policy-freeze migration and test email recovery, TLS against the pooler, and the origin check behind the real proxy; and decide whether to shorten access-token lifetime or add a server-side session check to close the revocation gap.

---

# PLAN — ThirdBid Phase 2: multi-tenant SaaS (branch `feat/saas-upgrade`)

Lead **nora** (Claude Code) · Backend **maze** (Codex) · Frontend **lava** (Cursor). Contract **v2** frozen 14:05 IST in `src/lib/contract.ts` (additions only; v1 shapes still valid). MVP baseline: commit `945ca6c`, tag `mvp-sqlite-checkpoint`. Human approved Supabase, real auth, Postgres, AI integrations (19 Dec 2026).

## Architecture decisions (v2)

| Decision | Why / trade-off |
| --- | --- |
| Still one Next.js app. No microservices. | Same deploy unit; the existing evaluator and UI carry over. |
| **Supabase Auth** (email + password) through `@supabase/ssr` cookies. `src/middleware.ts` refreshes the session and redirects signed-out users away from `/app/**`. Server routes resolve the user with `supabase.auth.getUser()` (verified call), never trusting client claims. | Persistent sessions with refresh are built in. |
| **Postgres via `pg` on the server** (`DATABASE_URL`, session pooler) for all app data. Transactions use `BEGIN … SELECT … FOR UPDATE`. One `Db` interface `{ query, tx }`, with PGlite in tests. | Real transactions and row locks, and tests run with no credentials. supabase-js is used for auth only. |
| **RLS enabled on every table.** No anon/authenticated policies on bid, invitation, approval, order or audit tables, so PostgREST and Realtime return nothing. Only `profiles`, `organization_members` and `notifications` get self-row SELECT policies. Bid tables are excluded from the `supabase_realtime` publication. | Sealed bids stay hidden even from a user holding the anon key plus their JWT. A DB superuser can still read prices (documented in SECURITY.md). |
| Tenant isolation on the server: every query filters by `org_id` from the validated active-org membership. Cross-org lookups return 404/403. | Defense in depth with RLS. |
| Roles: `ORGANIZATION_ADMIN`, `PROCUREMENT_MANAGER`, `FINANCE_APPROVER` (memberships). `SUPPLIER` = registration-free invitation session (unchanged MVP flow). Matrix = `PERMISSIONS` in contract. | Suppliers still need no account. |
| Award flow: manager **recommends** (must equal `decide()` result) → PENDING approval + notifications to finance → finance **APPROVE/REJECT** → PO in the same transaction → supplier **acknowledges**. DB `CHECK (decided_by <> requested_by)` + app 403 SELF_APPROVAL. | Separation of duties enforced in two layers. |
| DB guarantees: `UNIQUE(purchase_orders.request_id)`, partial unique index for one PENDING approval per request, `UNIQUE(quotation_id, revision)`, `UNIQUE(request_id, supplier_id)` on invitations, `UNIQUE(org_id, norm_key)` on suppliers, money in `bigint` paise with `CHECK > 0`. | One PO per request even under concurrent requests from separate processes. |
| AI: OpenAI structured output proposes fields + evidence; the buyer confirms; falls back to the rules parser. A model never sets policy or picks a winner. | Messy-data track; safe fallback. |
| Live updates: 3–5 s polling of `/api/notifications`, `/api/dashboard`, `/api/rfqs/:id`. | No realtime surface exposed to bid data. |
| Demo credentials: `npm run db:seed` (dev only, `ALLOW_DEV_SEED=1`) creates users through the Supabase Admin API with random passwords and writes them to `.demo-credentials.json` (gitignored, mode 600). Rerunning is idempotent and rotates passwords and supplier links. | No passwords in git. |

## Schema (`supabase/migrations/*.sql`, owner maze)

`profiles`(id = auth.users.id, email, full_name) · `organizations`(id, name, slug UNIQUE) · `organization_members`(org_id, user_id, role, UNIQUE(org_id,user_id)) · `member_invites`(org_id, email, role, token_digest, expires_at, accepted_at) · `procurement_policies`(org_id UNIQUE, defaults jsonb, finance_approval_required) · `procurement_requests`(id, org_id, created_by, title, state, policy_snapshot jsonb frozen at open, opens_at, closes_at) · `procurement_items`(request_id, description, quantity, spec jsonb), one row in the MVP · `suppliers`(org_id, name, domain, norm_key, crustdata_id, source) · `supplier_invitations`(request_id, supplier_id, token_digest, expires_at, redeemed_at, session_digest, session_expires_at) · `quotations`(invitation_id UNIQUE, latest_revision) · `quotation_revisions`(quotation_id, revision, fields jsonb, unit_price_paise, total_paise, advance_percent, advance_paise, eligibility, findings jsonb, submitted_at). Policy findings are consolidated into this jsonb, frozen per revision. · `approvals`(request_id, revision_id, requested_by, note, status, decided_by, decided_at, comment) · `purchase_orders`(po_number UNIQUE, request_id UNIQUE, approval_id UNIQUE, revision_id, total_paise, advance_paise, status, acknowledged_at) · `notifications`(org_id, user_id, kind, title, body, href, read_at) · `audit_logs`(org_id, actor_type, actor_id, action, entity, entity_id, metadata jsonb with no prices before close). Indexes on every FK and `(org_id, state)`, `(user_id, read_at)`.

## API v2 (all `/api`, errors `{error:{code,message}}`, codes in `ERROR_STATUS_V2`)

Kept from v1 (now org-scoped and role-checked): `GET/POST /rfqs`, `GET /rfqs/:id` (returns `BuyerRfqViewV2`), `POST /rfqs/:id/open`, `GET /rfqs/:id/candidates`, `POST /requests/parse`, `POST /invites/redeem`, `GET /supplier/rfq` (`SupplierRfqViewV2`), `POST /supplier/bids`. Removed: `POST /buyer/session`, `POST /rfqs/:id/approve`.
New: `GET /me`, `POST /me/active-org`, `POST /orgs`, `GET /orgs/members`, `POST /orgs/members/invites`, `POST /orgs/members/accept`, `PATCH /orgs/members/:userId`, `GET|PUT /orgs/policy`, `POST /rfqs/:id/recommend`, `GET /approvals`, `POST /approvals/:id/decision`, `GET /orders`, `POST /supplier/orders/acknowledge`, `GET /notifications`, `POST /notifications/read`, `GET /audit`, `GET /dashboard`.

## Phase 5 — integration QA (16:45–17:10 IST)

Results: [docs/qa/2026-12-19-integration-qa.md](docs/qa/2026-12-19-integration-qa.md). Primary five-participant scenario 23/23, persistence 4/4, edge cases 22/23 (the one failure was a harness timing artifact, re-verified correct in isolation), layout scan clean. Fixed: plural "GST invoices" in the rules fallback, field identifiers in supplier-assist prose, flaky test hook timeout.

## Phase 4 — enterprise UI (16:25 IST)

| ID | Owner | Scope | Status |
| --- | --- | --- | --- |
| B5 | lilo | Clarify decision + migration 0003, dashboard extras, `linkOpened`, PO document APIs + tests | DONE 16:30: 54 tests + real-PG race; migration applied live |
| U3 | nora (no live Cursor worker) | Shell (collapsible sidebar, breadcrumbs, account menu), dashboard metrics + status chart + activity, request creation examples/loading, discovery search/filters, live bidding with QR + link status, side-by-side comparison, finance clarify/history, printable PO | DONE 16:50 |

Verified 16:35–16:50 IST, production build, real Supabase/OpenAI/Crustdata, headless Chrome:
- Regression: the full multi-session flow re-passed on the new UI (sealed view, 403s, one PO under concurrent retry, acknowledgement, Orbit isolation, admin SELF_APPROVAL 403).
- New: the dashboard metrics come from the DB (approved value, response rate 26/35, violations, status breakdown, 12 activity entries). Live bidding shows QR codes and per-supplier "link opened" while `responded` stays null. Finance "Ask a question" → manager sees it and re-requests → finance approves, with history shown. The PO document page prints to PDF (47 KB). The winning supplier acknowledges and views the PO; the losing supplier gets 404. Account-menu sign-out → 401. Collapsible sidebar works.
- Layout: no horizontal overflow on 11 pages × 2 roles at 390 px and 1366 px. Fixed a mobile overflow caused by the comparison table's minimum width inside the grid.
- Not done: a profile edit page (the account menu shows the profile only); a dedicated supplier-side RFQ document view.

Trade-off: during bidding the buyer sees per-supplier "link opened" (no bid data). Submission status stays aggregate-only until close.

## Phase 3 — AI + data integrations (nora, 15:15–16:25 IST)

| Capability | Implementation | Guardrail |
| --- | --- | --- |
| 1–3 Extraction, missing fields, clarification questions | `src/server/ai/extract.ts`: OpenAI SDK `responses.parse` + `zodTextFormat`, category-agnostic schema (specs, commercial terms, relative dates, ₹ units, per-unit budgets) | Verbatim evidence required. Paise and dates computed in code. Per-unit wording forces per-unit scope. Disagreement with the rules parser becomes a buyer question. Rules parser is the fallback. |
| 4 Discovery query | `src/server/discovery.ts` `generateQuery` | Industries validated with Crustdata Autocomplete; rules query fallback |
| 5 RFQ document | `src/server/ai/documents.ts` `generateRfqDocument`, `POST/GET /api/rfqs/:id/rfq-document` | Commercial terms rendered from the frozen policy. AI prose with any figure not in the policy → template. |
| 6 Relevance explanations | `explainRelevance` + `verifyEvidence` | Each quote must appear verbatim in the named Crustdata field; claims of stock or authorization without matching text are dropped |
| 7 + 10 Comparison and decision summaries | `generateInsights`, `GET /api/rfqs/:id/insights` (closed only), shown to buyer and finance | Facts and decision from the rules engine; every figure in the text validated; deterministic fallback |
| 8 + 9 Violation explanations and counteroffers | `computeCounteroffer` (code) + `generateSupplierAssist`, `GET /api/supplier/assist` | Values computed in code, verified to make the bid eligible; the supplier applies and submits explicitly |
| Crustdata | `src/server/crustdata.ts`: Company Search, Identify, Enrich, Autocomplete, Person Search (domain filter) | Cache (`provider_cache`), in-flight de-dupe, timeouts, one retry on 429/5xx, stale-cache fallback, sanitized errors. LIVE, CACHED and DEMO labels. Runs persisted in `supplier_searches`. AI outputs in `ai_artifacts`. Contact Enrich (emails) is enterprise-only and not called. |

Live verification 15:50 IST (furniture request, not laptops): extraction 3.9 s; discovery returned 10 real Pune-area office-chair manufacturers, all with verified evidence (1.56 credits); Enrich LIVE with company email and phone (2 credits); Person Search via domain verified separately (0.26 credits for 2 profiles); RFQ document, supplier assist and insights all from `gpt-5.4-mini` and grounded; applying the suggested revision made supplier A eligible. Model note: `gpt-5-mini` returns 404 "deprecated", so the app falls back to `gpt-5.4-mini`.

## Live environment checks (14:35 IST)

- Supabase DB reachable only via the session pooler `aws-1-ap-southeast-2.pooler.supabase.com:5432` (direct host is IPv6-only). `.env.local` updated; original line kept commented, backup `.env.local.bak`.
- `npm run db:migrate` applied `202612190001_initial.sql`: 15 tables, RLS on all; grants to `authenticated` only SELECT on profiles/organization_members/notifications (policy-filtered); realtime publication has no public tables; publishable key gets 401 on every table via REST.
- `SUPABASE_SECRET_KEY` rejected by the Auth admin API (401), so the seed cannot run yet.
- `OPENAI_MODEL=gpt-5-mini` is not available on the account (404); `gpt-5.4-mini` works.

## Live E2E log (14:50–15:00 IST, production build, real Supabase, headless Chrome, 6 isolated sessions)

- Seed: 4 users (Acme admin/manager/finance, Orbit manager), 3 supplier links; credentials only in `.demo-credentials.json` (0600). Users are `@thirdbid.example`, created pre-confirmed (no email sent).
- Manager signs in → creates RFQ with live OpenAI extraction (AI, evidence-checked) → live Crustdata candidates shown, none selected; 3 fictional suppliers added manually → opens 45 s round.
- 3 supplier sessions (390 px, no account) submit; buyer API while open: state OPEN, 3 responded, results/decision absent, no price in payload; supplier cookie on buyer API → 401.
- A revises 100% → 30%; after close manager recommends with a note → finance bell shows new unread → finance reviews and approves. Manager calling decide → 403 FORBIDDEN.
- Two concurrent re-approvals → same `SANDBOX-PO-6824A7C9`; exactly 1 PO for the RFQ (₹52,00,000, ₹15.6 lakh upfront).
- Supplier A acknowledges; B sees no order; manager view flips to "Acknowledged by supplier"; manager notifications include PO_ISSUED, APPROVAL_DECIDED, PO_ACKNOWLEDGED.
- Orbit manager: Acme RFQ → 404, Acme approval decision → 403, 0 orders, Acme RFQ absent from list.
- DB-level (rolled-back transactions): self-approval UPDATE rejected by `approvals_check`; second PO for a request rejected by `purchase_orders_request_id_key`.
- Auth: `?next=` honoured, session shared across tabs and survives reload, sign-out → `/api/me` 401 and `/app/orders` → `/sign-in`.
- Bugs found and fixed: AI advisory questions blocked saving (gate now only on missing spec); org switcher reloaded on empty value; discovery timeout raised to 12 s; auth moved from `getUser()` (620 ms/request) to local `getClaims()` (ES256 JWKS).
- Open: latency (dashboard 2.1 s, RFQ detail 3.2 s) → S4. Supabase auth cookie is readable by JS by design of `@supabase/ssr` (no httpOnly); mitigated by no third-party scripts.

## Ownership (exclusive paths, same working dir, branch `feat/saas-upgrade`)

| Owner | Paths |
| --- | --- |
| nora | `src/lib/contract.ts`, `package.json`, lockfile, all root configs, `.env.example`, `PLAN.md`, `AGENTS.md`, `SECURITY.md`, `docs/**`, `src/server/ai/**`, `src/server/parse.ts`, `src/server/discovery.ts`, `src/app/api/requests/**`, `src/app/api/rfqs/[id]/candidates/**`, `tests/lead/**`, `tests/e2e/**` |
| maze | `supabase/**`, `scripts/**`, `src/middleware.ts`, `src/lib/supabase/server.ts`, `src/server/**` (except nora files), `src/app/api/**` (except nora routes), `tests/server/**` |
| lava | `src/app/**` pages and layouts (not `api/`), `src/components/**`, `src/lib/api-client.ts`, `src/lib/format.ts`, `src/lib/supabase/client.ts` |

Dependencies: ask nora (only nora runs `npm install`). Nobody runs `next build` or `next dev` except nora (port 3000); use `npm test` / `npm run typecheck`.

## Tasks

| ID | Owner | Depends | Acceptance | Status |
| --- | --- | --- | --- | --- |
| S1 | maze | contract v2 | Migrations + `Db` (pg/PGlite) + auth/session helpers + middleware + RBAC + tenant scoping; port existing rfq/supplier/evaluator code to async Postgres **without changing evaluator behavior**; all 23 existing tests still pass (ported to PGlite) | DONE 14:20 |
| S2 | maze | S1 | Recommend → approval → PO → acknowledge, notifications, audit, dashboard, orders, members/invites, org policy. Tests: cross-org isolation (org B gets 404/403 on org A's RFQ/approval/PO), SUPPLIER and FINANCE cannot write RFQs, self-approval 403 + DB CHECK, concurrent PO creation from 2 separate connections → 1 PO, RLS denies anon/authenticated SELECT on bid tables | DONE: 22 PGlite tests + opt-in real-Postgres 2-connection PO race (`TEST_REAL_PG=1`) |
| S3 | maze | S1 | `npm run db:migrate`, `npm run db:seed` (idempotent, dev-only): Acme (admin, manager, finance), Orbit (manager), 3 fictional suppliers with invite links, history (closed + ordered + acknowledged RFQs, a pending approval, a hold with a policy violation, notifications); writes `.demo-credentials.json` (0600) | DONE (mock-auth tested); live run BLOCKED on a valid SUPABASE_SECRET_KEY |
| U1 | lava | contract v2 | Auth screens (sign up/in/out, session-aware header), onboarding (create org / accept invite `/join#token=`), org switcher, protected `/app/**` routes, role-aware nav | built by nora (lava unreachable) |
| U2 | lava | U1 | Move buyer UI under `/app` (dashboard from `/api/dashboard`, RFQ list/new/detail with **Recommend** instead of Approve), finance approvals dashboard (approve/reject + comment), orders page, notifications bell (poll 5 s), members/policy settings (admin), supplier portal keeps `/invite` → `/supplier` with PO acknowledge. Responsive at 390 px | built by nora (lava unreachable); tsc + next build pass; browser check pending seed |
| N1 | nora | contract v2 | OpenAI structured extraction with rules fallback + tests (mocked network) | DONE: live `gpt-5.4-mini` OK; model reports amount+unit, code converts to paise (live model mis-scaled ₹60 lakh by 10× before this); numeric disagreements with rules → buyer question |
| N2 | nora | — | Crustdata live search against real API docs, Identify for known domains, mocked tests | DONE: `POST /company/search` (Bearer + x-api-version 2025-11-01) live → 8 Indian suppliers; Identify wired to manual add |
| S4 | lilo (Codex, new 15:00) | S1 | Cut DB round trips (DB in Sydney, ~300 ms each): every endpoint < 1 s warm, shapes and authz unchanged. Paths: `src/server/**` except parse/discovery/evaluator/ai, `src/app/api/**` except nora routes, `tests/server/**` (transferred from maze, stale) | DONE 15:05: 40 tests; live warm latency me 304 ms, dashboard 315 ms (was 2.1 s), notifications 303 ms, RFQ detail 329 ms (was 3.2 s), lists ~600 ms; full live E2E re-passed with 0 errors |
| N3 | nora | S1–U2 | Integration, review, multi-session E2E (manager → 3 suppliers → recommend → finance notified → approve → PO → supplier ack → dashboards) in headless Chrome against Supabase | DONE 14:53 live: see log below |

---

# Phase 1 record — ThirdBid hackathon MVP (19 Dec 2026, IST)

Lead: **nora** (Claude Code). Backend: **maze** (Codex). Frontend: **lava** (Cursor). Contract: **v1** (`src/lib/contract.ts`).

## Decisions

| Decision | Trade-off |
| --- | --- |
| One Next.js 15 app (App Router), strict TS, Zod, better-sqlite3 file DB `data/thirdbid.db`, Tailwind v4, Vitest | Fastest path to a rehearsable local demo. No deploy. |
| One shared working directory, **exclusive path ownership** (no worktrees) | Repo has no commits yet, so worktrees cannot see docs. Isolation is enforced by path ownership + ACK before GO. Nobody edits outside their paths; no global formatting; only lead runs `npm install`. |
| Buyer = owner session cookie `tb_buyer` (random token, digest stored). Supplier = cookie `tb_supplier` from one-time invite redemption (digest stored, expiring). | Demo uses separate browser profiles/incognito per supplier. Link is access, not identity. |
| Deadline computed from server clock on every read/write (`now >= closesAt` ⇒ closed). | Closes even if no browser is open; no cron needed. |
| One pure evaluator `src/server/evaluator.ts` (`evaluateBid`, `decide`) reused for supplier receipt, buyer comparison and approval recheck. | Single source of truth for policy. |
| Request parsing is rule-based (regex) with evidence phrases; buyer confirms every field. Optional model path only if a key exists. | Works offline; model never sets policy. |
| Discovery: Crustdata Company Search if `CRUSTDATA_API_KEY` set, else clearly labeled fictional fallback. | Demo never depends on network. |

## API (all under `/api`, JSON, errors `{error:{code,message}}`, codes in contract)

| Route | Owner | Notes |
| --- | --- | --- |
| POST /buyer/session | maze | Creates/returns buyer cookie. Idempotent. |
| GET /rfqs | maze | Buyer's RFQ list (`RfqSummary[]`). |
| POST /rfqs | maze | `CreateRfqInput` → `{id}` (DRAFT). |
| GET /rfqs/:id | maze | `BuyerRfqView`; counts only before close. |
| POST /rfqs/:id/open | maze | `OpenRfqInput` → `{closesAt, invitations: Invitation[]}`. Dedup by normalized domain/name → 409 DUPLICATE_SUPPLIER. Freezes policy. |
| POST /invites/redeem | maze | `{token}` → sets `tb_supplier`; `{rfqId}`. Single use. |
| GET /supplier/rfq | maze | `SupplierRfqView`. |
| POST /supplier/bids | maze | `BidSubmission` → `BidReceipt` (201). 409 BIDDING_CLOSED / STALE_REVISION, 422 VALIDATION_FAILED. |
| POST /rfqs/:id/approve | maze | `{bidVersionId}` → `PurchaseOrder`. Re-evaluates; idempotent (same PO on retry). 409 APPROVAL_BLOCKED. |
| POST /requests/parse | nora | `{text}` → `ParseResponse`. |
| GET /rfqs/:id/candidates | nora | `CandidatesResponse` (live or labeled fallback). |

Example: `POST /api/supplier/bids` `{"expectedRevision":0,"matchesSpecAndQuantity":true,"unitPricePaise":10400000,"arrivalDate":"2026-12-26","advancePercent":100,"manufacturerWarranty":true,"gstInvoice":true}` → 201 `{"id":"…","revision":1,"totalPaise":520000000,"advancePaise":520000000,"eligibility":"INELIGIBLE","findings":[…6 rules…, {"rule":"ADVANCE","status":"FAIL","field":"advancePercent","actual":100,"expected":"<= 30%","message":"Advance exceeds the 30% limit. Revise to 30% or lower before close."}]}`.

## Data model (SQLite, owner maze)

buyers(id, token_digest) · rfqs(id, buyer_id, title, policy_json, state, created_at, opens_at, closes_at) · suppliers(id, rfq_id, name, domain, norm_key UNIQUE per rfq, crustdata_id, source) · invitations(id, rfq_id, supplier_id UNIQUE per rfq, token_digest, expires_at, redeemed_at, session_digest) · bid_versions(id, invitation_id, revision, fields_json, total_paise, eligibility, findings_json, submitted_at, UNIQUE(invitation_id, revision)) · orders(po_number, rfq_id UNIQUE, bid_version_id, total_paise, policy_json, approved_at).

## Tasks

| ID | Owner | Exclusive paths | Depends | Acceptance | Status |
| --- | --- | --- | --- | --- | --- |
| T0 | nora | package.json, lockfile, tsconfig, next/postcss/vitest config, `src/app/layout.tsx`, `src/app/globals.css`, `src/lib/contract.ts`, PLAN.md | — | `npm run typecheck` passes; app boots | DONE 13:38 (TS pinned to 5.x: TS 7 breaks next.config loading) |
| T1 | maze | `src/server/**` (except files below), `src/app/api/**` (except nora routes), `tests/server/**` | T0 | Vitest: 100% advance FAIL, 30% PASS, boundaries (case 08), multi-violation (09), UNKNOWN (10), deadline/stale (11), tie (12), concurrent approve → one PO (13), buyer sees counts only (03), cross-supplier 403 (04) | DONE 13:40 — 21 tests; lead HTTP e2e PASS |
| T2 | nora (lava exited 08:01 UTC before ACK) | `src/app/page.tsx`, `src/app/buyer/**`, `src/app/invite/**`, `src/app/supplier/**`, `src/components/**`, `src/lib/api-client.ts`, `src/lib/format.ts` | T0, contract v1 | Buyer: create from text → confirm → shortlist → open → countdown/counts → compare → approve PO. Supplier: redeem link → form → findings → revise → receipt/order. Mobile ≤ 390px usable. | DONE 13:50: headless Chrome (puppeteer-core, system Chrome) drives both flows; supplier views at 390px |
| T3 | nora | `src/server/parse.ts`, `src/server/discovery.ts`, `src/app/api/requests/**`, `src/app/api/rfqs/[id]/candidates/**`, `tests/lead/**` | T0 | Demo text parses all 9 fields with evidence; missing screen size flagged; discovery falls back with label | DONE — 6 tests |
| T5 | maze | same as T1 | T1 | Human-readable finding text in ₹; short PO no.; case 02 test; read-only UI QA | DONE 13:48: 23 tests; review findings fixed by nora |
| T4 | nora | — (review) | T1–T3 | Hold flow + order flow pass end-to-end in browser and via curl; leakage/isolation/deadline/duplicate checks recorded below | todo |

## Milestones (IST)

13:35 architecture + ownership · 14:15 first integrated flow · 15:00 core complete · 15:45 feature freeze · 16:15 tests/polish · 16:30 demo ready · 17:00 code freeze.

## Verification log

13:40 IST, `npm run dev` on :3000, curl script (fresh RFQ each run):
- Order flow PASS: parse gave all 9 fields; fictional candidates labeled; A rev1 100% INELIGIBLE (ADVANCE FAIL), B/C ELIGIBLE; stale expectedRevision 409; reused invite 409 INVITE_USED; buyer view while open showed counts 3/3, `responded` null, no results/decision, 0 price matches; supplier cookie on a buyer route 401, buyer cookie on a supplier route 401; A rev2 30% → ELIGIBLE, total ₹52L, advance ₹15.6L; late bid 409 BIDDING_CLOSED; decision RECOMMENDED A rev2; 2 concurrent approvals → same PO; state ORDERED; A sees PO, B sees null.
- Hold flow PASS: A unchanged → 2 eligible, HOLD INSUFFICIENT_ELIGIBLE, approve → 409 APPROVAL_BLOCKED.
- All page routes return 200 in dev.

13:50 IST, production build (`npm run build && npm start`), headless Chrome UI run with a fresh RFQ each time:
- Order flow PASS (UI): extract → confirm → 3 fictional suppliers preselected → 45 s window → 3 isolated mobile supplier contexts submit demo offers A/B/C → A sees "Advance exceeds policy" with 100% / ₹52 lakh and a one-click revise to 30% → buyer sees 3/3 responses and no prices while open → A revision 2 → after close: recommendation A rev 2, ₹15.6 lakh upfront, both versions visible → Approve → SANDBOX-PO-74937AD3; Retry + reload → same PO; A's page shows the award.
- Hold flow PASS (UI): ON HOLD "Only 2 eligible suppliers. Need 3." and no approve button.
- Fixed from maze's review: pinned base revision (stale tab gets 409 + reload), no cross-session fallback on reused invite, case 01 blocks save until spec is clarified, clipboard fallback, readable finding values, "Remaining balance" label, session race on first parse.
- Dev-mode only: an intermittent `Unexpected end of JSON input` 500 during on-demand compile. Demo runs the production build.

Gaps / untested: live Crustdata call (no key; fallback path tested with mocked fetch); the model-based parse path does not exist (rules only); concurrent approval tested in-process + 2 parallel HTTP calls, not multi-process; case 01 UI gating checked by code review only.
