# Operations and pilot readiness

Status as of 21 Dec 2026 (cycle 2, branch `cycle2/experience`). Each control is marked **Verified** (observed locally, with evidence in [PLAN.md](../PLAN.md)), **Partial**, or **Open** (not verified, so it blocks the release level named in PLAN.md). Nothing here has been checked against the deployed site or the shared Supabase project.

## Data sent to third parties

| Provider | Trigger | Data sent | Data not sent | Retention controls |
| --- | --- | --- | --- | --- |
| OpenAI (Responses API, `store: false`) | Buyer presses **Read request**, only when `QUOTIENT_AI_PROCESSING` is `synthetic` (demo/staging) or `customer` (production with dated owner approval) | The buyer's request text exactly as typed, plus fixed instructions and schema | Org name, user identity, supplier names, quotes, prices, documents | `store: false`. Spend capped by the app ledger ($25 per UTC month) and, for evaluation, a $10 cumulative ledger. OpenAI abuse-monitoring retention per account terms: **Open** |
| OpenAI | Discovery, RFQ document, post-close summary, supplier assistance | **Nothing.** Since cycle 2 (eac358d) these are deterministic | Everything | — |
| Crustdata | Supplier discovery, Identify, Enrich | Search query built from item and city; a company domain or name the buyer typed | Prices, buyer identity, policy | Responses cached in `provider_cache`; searches stored in `supplier_searches` per request. Cost cap per call: **Open** (no spend ceiling is enforced in code). |
| Supabase | Every request | Account emails, names, all application data | — | Existing project: Sydney (`aws-1-ap-southeast-2`), never modified by this work. Staging: dedicated Mumbai project (ap-south-1), planned, see [staging runbook](runbooks/staging.md). Production region for an Indian customer: **Open** (owner decision). |

## Controls checklist

| Area | Control | Status |
| --- | --- | --- |
| Account recovery | "Forgot password" sends a Supabase recovery link; `/reset-password` sets a new password | **Partial**: flow verified against the local auth stand-in; email delivery from the real Supabase project not tested |
| Member removal | Admin removes a member; access ends on the next request because membership is checked per request | **Open**: API requested from core (Q4) |
| Tenant switching | Org switcher reloads all views under the new tenant; server validates membership on every call | **Verified** in the 19 Dec QA; re-run in Phase 5 |
| Session revocation | Sign-out revokes the refresh token. The access token (JWT, 1 h) is verified locally, so a stolen token stays usable until expiry | **Partial**: documented trade-off |
| Accessible errors | Errors use `role="alert"`, keep the user's input and offer a retry | **Partial**: review page and auth verified; full audit in Phase 5 |
| Redacted telemetry | Server logs request IDs and outcomes only | **Open**: core audit in Q4 |
| Alert ownership | Who is paged when a provider or the database fails | **Open**: no alerting exists. Pilot runs supervised during business hours |
| Provider cost caps | OpenAI and Crustdata spend limits | **Open**: set account-level limits in each provider console before the pilot |
| Retention and deletion | Deleting an organisation cascades to requests, bids, artifacts | **Open**: no deletion UI or documented procedure; handle by support request |
| Backup restore | Restore rehearsal from a Supabase backup | **Open**: not rehearsed |
| Rollback | Revert the release commit and redeploy the previous build; migrations are additive | **Partial**: documented in PLAN.md release section |
| Environment separation | Local stack (`npm run stack:local`) never reads production credentials | **Verified** locally; production and staging separation is **Open** |

## Pilot onboarding checklist

1. Written agreement with the pilot buyer naming: the purchasing team, the approver, the data that leaves Quotient (table above), and that orders are sandbox records.
2. Privacy sign-off from the customer for OpenAI and Crustdata processing, or run with both keys unset.
3. Supplier communication sign-off: the buyer sends each private link personally and tells suppliers who runs the request and how quotes are used. Quotient sends nothing.
4. Order authority sign-off: Quotient's approval is an internal record. The real purchase order is issued outside Quotient by someone with authority to commit spend.
5. Accounts: one organisation for the customer; the buyer as procurement manager; a different person as finance approver.
6. Support contact: a named person and a response window during the pilot (to be filled in before the pilot starts; there is no public support address yet).
7. Provider spend limits set in the OpenAI and Crustdata consoles.
8. A supervised first request with a Quotient team member present, using a real but low-risk purchase.
9. After the first request, record friction using the usability script in PLAN.md before adding features.
