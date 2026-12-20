# Quotient

Quotient (repository and internal identifiers: `thirdbid`) helps a buyer find suppliers, collect private quotes without requiring vendor accounts, and choose the lowest delivered price that meets the buyer’s rules.

**Status (21 Dec 2026)** — A working Next.js app (Supabase Auth, PostgreSQL, optional OpenAI and Crustdata) built during the 19 Dec 2026 ContextCon sprint, now being hardened for a supervised pilot with one Indian purchasing team. Orders are sandbox records; nothing is sent to suppliers automatically. See [PLAN.md](PLAN.md) for the current phase and evidence.

## The product in one minute

A startup needs 50 laptops. Its cheapest supplier wants 100% upfront. The buyer allows 30%. ThirdBid highlights the exact conflicting term, lets the supplier revise before the deadline, and shows the buyer which bids qualify. The buyer approves one sandbox purchase order.

Suppliers can participate through an invitation link even if they have never used ThirdBid. Everyone gets the same requirements, correction rights and deadline. Only the supplier sees their price before close.

## Start here

| If you are… | Read |
| --- | --- |
| Aligning on what to deliver | [Product brief](docs/product/PRD.md) and [quotation rules](docs/product/POLICY.md) |
| Starting a coding session | [Agent instructions](AGENTS.md) and [build plan](PLAN.md) |
| Connecting the UI and backend | [Architecture](docs/architecture.md), [API](docs/api.md) and [design decisions](docs/adr/001-mvp.md) |
| Reviewing data access | [Security boundaries](SECURITY.md) and [operations and pilot readiness](docs/operations.md) |
| Testing or presenting | [Acceptance tests](docs/testing.md) and [demo runbook](docs/runbooks/demo.md) |

**Scope limit** — ThirdBid checks the contents of a quotation against a buyer’s policy. It does not certify a vendor’s identity, solvency, reputation or legal compliance. All demo bids and orders are fictional.
