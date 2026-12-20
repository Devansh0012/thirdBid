# Architecture

**Current implementation (21 Dec 2026)** — One Next.js application with strict TypeScript and Zod, Supabase Auth for organization users, PostgreSQL through `pg` (PGlite in tests), and polling for updates. The SQLite design below is the 19 Dec MVP and is kept for history; [PLAN.md](../PLAN.md) records the v2 decisions. No queue, vector store or separate agent service.

## Responsibilities

| Component | Responsibility |
| --- | --- |
| Buyer view | Confirm request, approve shortlist, view progress and approve the recommended order |
| Supplier view | Show only the invited RFQ, own submissions, corrections and own receipt |
| Request parser | Propose fields from text. Preserve supporting phrases and ask about missing fields. The buyer confirms the policy. |
| Discovery adapter | Suggest candidates from Crustdata Company Search. Use Company Identify for known domains. Preserve source and company ID. |
| Policy evaluator | Compare structured bid fields with the frozen policy using [these rules](product/POLICY.md). |
| Order service | Recheck the closed result and create or return the unique order in a transaction |

## Small data model

| Record | Essential fields and constraints |
| --- | --- |
| RFQ | ID, confirmed specification, policy snapshot, opening time, closing time, state |
| Supplier | Internal ID, display name, domain, optional Crustdata ID, source and buyer confirmation |
| Invitation | RFQ ID, supplier ID, token digest, expiry. Unique per RFQ and supplier. |
| Bid version | Invitation ID, revision, submitted fields, server time, findings. Unique per invitation and revision. |
| Order | PO number, unique RFQ ID, winning bid version, total paise, policy snapshot, approval time |

## Lifecycle

**Draft → Open → Closed → Ordered.** A closed request can remain on hold. The server closes bidding when its clock reaches the deadline, even if no browser is open. Store timestamps in UTC and display IST. Compare promised arrival as a calendar date at the delivery location.

The confirmation screen fixes candidate identities and the policy before opening. Generate a private invitation per supplier. Collect revisions until close, then calculate the result from the last accepted version for each supplier. The order references that exact version.

## Discovery failure

[Company Search](https://crustdata.com/apis/company-discovery) finds candidates. [Company Identify](https://docs.crustdata.com/company-docs/identify/introduction) helps detect repeated records. Show why each candidate appeared. A directory entry cannot prove stock or authorized reseller status.

Use the server-held key only. On timeout or ambiguity, let the buyer review or enter a supplier manually. Label recorded responses and fictional fixtures. Never attach a simulated quotation to a real company as if it made the offer.
