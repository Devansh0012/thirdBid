# Integration QA — 19 Dec 2026 (17:00 IST)

Build: branch `feat/saas-upgrade`, production build (`npm run build && npm start`). Live Supabase Postgres and Auth (ap-southeast-2), OpenAI `gpt-5.4-mini` (Responses API), Crustdata API `2025-11-01`. Automation: puppeteer-core with system Chrome, one isolated browser context per participant. Suppliers are fictional (`*.example`); no outreach was sent.

## Primary scenario — five participants (manager, finance, suppliers A/B/C)

Buyer text: the 50 × MacBook Air M5 request from the QA brief ("within 10 days", ₹60 lakh, 30% advance, warranty + GST).

| Result | Check | Evidence |
| --- | --- | --- |
| PASS | OpenAI extraction is real (Responses API model output) | model=gpt-5.4-mini |
| PASS | Extracted quantity 50, Bengaluru, ₹60 lakh, 30%, warranty+GST | {"q":50,"c":"Bengaluru","t":600000000,"a":30,"w":true,"g":true} |
| PASS | 'within 10 days' resolved to IST today + 10 | 2026-12-29 (expected 2026-12-29) |
| PASS | Spec captured (24GB, 512GB, 15-inch) | MacBook Air M5 laptops, RAM: 24GB, Storage: 512GB SSD, Display size: 15-inch |
| PASS | Unstated min-eligible flagged as missing or filled from org default | missing=["minEligibleSuppliers"] |
| PASS | Crustdata discovery LIVE (cache bypassed) | LIVE, 10 companies, e.g. Laptop Menu Private Limited; 4 Genius Minds; HYBRID SYSTEMS |
| PASS | Every relevance claim quotes the company record | 22 evidence items |
| PASS | Deadline = opensAt + 90 s (server-set) | opens 2026-12-19T11:23:29.058Z closes 2026-12-19T11:24:59.058Z |
| PASS | Supplier A receives advance violation (100% vs 30%) | You requested 100% upfront. This buyer allows up to 30%. Revise to 30% or lower before close. |
| PASS | Supplier sessions isolated (B sees only its own quote) | B sees supplier=Supplier B — QA Fictional, versions=1 |
| PASS | Supplier cookie cannot read buyer API |  |
| PASS | Supplier B cannot take over A's used link | 409 INVITE_USED |
| PASS | Buyer sees no prices/findings before close (API + UI) | respondedCount=3 |
| PASS | A's original and revised quotes both preserved | rev1:100%:INELIGIBLE rev2:30%:ELIGIBLE |
| PASS | Bid ~2 s before deadline accepted; bid after deadline rejected | before=201 after=409 BIDDING_CLOSED |
| PASS | Supplier A wins at ₹52 lakh after correction | Supplier A — QA Fictional 520000000 |
| PASS | Upfront exposure ₹15.6 lakh | 156000000 |
| PASS | Buyer sees both A revisions after close |  |
| PASS | Finance receives approval request (notification + queue) | unread=15 |
| PASS | Exactly one PO after 3 concurrent duplicate approvals | responses 200/200/200, PO SANDBOX-PO-203EB6F9 |
| PASS | Supplier A receives and acknowledges the order |  |
| PASS | Suppliers B and C see no order |  |
| PASS | Dashboard reflects completion | ordered 8→9, approved +52 lakh |

Page errors and 5xx responses during the run: 0.

## Persistence (server stopped and restarted, new browser process, cookies restored)

| Result | Check | Evidence |
| --- | --- | --- |
| PASS | Buyer session survives browser + server restart | GET rfq 200 |
| PASS | Request, revisions, decision persisted |  |
| PASS | PO persisted with acknowledgement | SANDBOX-PO-203EB6F9 ACKNOWLEDGED |
| PASS | Supplier A session survives restart; sees its order | 200 SANDBOX-PO-203EB6F9 |

## Edge and failure cases

| Result | Check | Evidence |
| --- | --- | --- |
| FAIL | Stale revision rejected without changing accepted offer |  |
| PASS | A refuses to revise → HOLD, 2 eligible < 3 | Only 2 eligible suppliers. Need 3. Open a fresh round. |
| PASS | No recommendation/approval possible on hold | 409 APPROVAL_BLOCKED |
| PASS | Insufficient eligible quotations (1 of 3 quoted) → HOLD | Only 1 eligible suppliers. Need 3. Open a fresh round. |
| PASS | Tied lowest totals → HOLD for buyer review | Lowest eligible totals are tied. Buyer review required. |
| PASS | Tie cannot be recommended | 409 |
| PASS | Expired invitation (after close) rejected | 409 INVITE_EXPIRED |
| PASS | Forged invitation token rejected | 403 INVITE_INVALID |
| PASS | Concurrent first approvals by two approvers → exactly one PO | finance=200 admin=200 → 1 PO SANDBOX-PO-BEEA2464 |
| PASS | Unauthenticated API → 401 |  |
| PASS | Finance cannot create requests → 403 | 403 |
| PASS | Manager cannot decide approvals → 403 | 403 FORBIDDEN |
| PASS | Finance cannot recommend → 403 | 403 |
| PASS | Supplier cookie cannot reach buyer/finance APIs → 401 | 401/401 |
| PASS | Protected page redirects to sign-in |  |
| PASS | Orbit cannot read/act on Acme data | rfq 404, decide 403, PO 404, insights 404, candidates 404 |
| PASS | Orbit lists/dashboard contain no Acme records | orbit orders=0 |
| PASS | OpenAI failure → rules fallback still extracts | method=rules, missing=["minEligibleSuppliers"] |
| PASS | Crustdata failure → labelled DEMO fallback with sanitized error | DEMO: /company/search 401 unauthorized |
| PASS | Enrichment failure degrades gracefully | Contact discovery unavailable (/person/search 401 unauthorized). Enrichment unavailable (/ |
| PASS | RFQ document falls back to template when OpenAI fails |  |
| PASS | Insights available (cached or deterministic) during OpenAI outage | deterministic summary |
| PASS | No credentials in server logs |  |

The stale-revision row failed in the combined run because the round had already closed when that step ran, so the server answered BIDDING_CLOSED (also a 409). Re-checked in isolation on an open round: the repeated `expectedRevision: 0` got 409 STALE_REVISION, the correct `expectedRevision: 1` got 201, and the stored versions are 1 and 2. The behavior is correct.

Provider failures ran on a second instance (port 3001) started with invalid `OPENAI_API_KEY`/`CRUSTDATA_API_KEY` in its environment. Neither invalid key appears in that server log.

## Layout

There is no horizontal overflow at 390 px or 1366 px on 11 app pages for the manager and finance roles, or on the supplier pages (`/supplier`, `/supplier/order`, `/invite`, `/sign-in`, `/sign-up`, `/`) at 390 px. Page errors: 0.

## Defects found and fixed in this pass

1. The rules fallback missed plural "GST invoices" (an AI miss on one run was not backfilled). Fixed regex with a regression test (failed before, passes after).
2. Supplier-assist prose could leak field identifiers (`advancePercent`). The model now receives plain-language term names; unit test added and checked live.
3. Discovery test setup could exceed the 10 s hook timeout in full parallel runs. Raised to 30 s; full suite green twice (56 passed, 1 opt-in skipped).
4. QA harness only: switched to DOM clicks (a coordinate click raced a polling re-render).

## Known limitations

- AI extraction is non-deterministic run to run. Missing fields are backfilled by the rules parser and every field needs buyer confirmation; `minEligibleSuppliers` is never inferred and must be entered.
- `gpt-5-mini` is deprecated on this account (404). The app falls back to `gpt-5.4-mini`.
- DB round trip is about 300 ms (India → Sydney region). Pages load in about 0.3–0.6 s; a Mumbai project would be faster.
- Crustdata contact emails and phones for people need Contact Enrich (enterprise); only names, titles and profile URLs are shown. Company-level email and phone appear when Crustdata returns them.
- Sealed bidding is application-level access control; database administrators can read prices.
- Not tested: new-user email sign-up confirmation (it would send a real email); profile editing (not built).
- The demo organization now contains many QA rounds and POs.
