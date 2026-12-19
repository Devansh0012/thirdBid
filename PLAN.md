# PLAN — ThirdBid hackathon sprint (19 Dec 2026, IST)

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
