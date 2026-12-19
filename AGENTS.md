# AGENTS.md

## Project

ThirdBid is a planned procurement tool for buyers and invited suppliers. The MVP ends with one buyer-approved sandbox order or an explanation of why it cannot proceed.

This repository starter contains specifications only. The proposed stack is one local Next.js app with strict TypeScript, Zod and SQLite. No deployment is configured.

Read [PLAN.md](PLAN.md) for tasks, [PRD.md](docs/product/PRD.md) for scope and [POLICY.md](docs/product/POLICY.md) for decisions. Read the [MVP ADR](docs/adr/001-mvp.md) before changing the design.

## Commands

Run from the repository root. The following checks were verified on the documentation pack with Python 3.

- Check the instruction length and linked files on disk with the command below.
- App commands verified 19 Dec 2026 on Node 22 with npm: `npm install`, `npm test` (Vitest), `npm run typecheck`, `npm run build`, `npm start` (port 3000) and `npm run dev`. Phase 2 (Supabase): `npm run db:migrate` and `ALLOW_DEV_SEED=1 npm run db:seed` were verified against the live project. Both read `.env.local`; see `.env.example`. `npm test` runs on PGlite with no credentials. `TEST_REAL_PG=1 npm test -- tests/server/postgres.test.ts` runs the two-connection PO race on embedded Postgres. No lint wrapper exists. Keep TypeScript on 5.x: TypeScript 7 breaks loading `next.config.ts`.

```sh
python3 -c "from pathlib import Path as P; import re; assert len(P('AGENTS.md').read_text().splitlines()) < 150; assert all((p.parent / t).is_file() for p in [*P('.').glob('*.md'), *P('docs').rglob('*.md')] for t in re.findall(r'\]\(([^):#]+\.md)\)', p.read_text()))"
```

## Repo map

- [README.md](README.md) is the entry point. [PLAN.md](PLAN.md) tracks ownership and delivery.
- [docs/product/](docs/product/PRD.md) defines buyer and supplier behavior.
- [Architecture](docs/architecture.md) and [API](docs/api.md) describe the target implementation.
- [Security](SECURITY.md), [tests](docs/testing.md) and [demo](docs/runbooks/demo.md) define release checks.
- Follow more specific AGENTS.md instructions when a subdirectory provides them.

## Code conventions

- Narrow unknown external data at the boundary. Keep model output separate from confirmed buyer policy.
- Use integer paise, explicit percentages, server deadlines and typed reason codes.
- Implement one pure quotation evaluator. Reuse it for preview, comparison and final approval.
- Keep supplier prices out of buyer responses before close. Never rely on UI hiding alone.
- Keep credentials server-side. Log request IDs and outcomes only.

## Testing and done

Write a failing regression test before a bug fix. Unit-test rules and integration-test permissions, deadlines and retries. Use fictional fixtures and mock network providers. Never weaken a test to get a pass.

A change is done when affected tests and available type, lint and build checks pass, the user flow is exercised, and the handoff names any untested behavior. Documentation changes must pass the check above.

## Git and review

Use a branch per task once Git is initialized. Prefer small Conventional Commits. Include task ID, behavior, test evidence, risks and rollback in the PR. Leave merges and releases to the human owner.

## Decision table

| Situation | Action |
| --- | --- |
| Policy meaning unclear | Ask the buyer to clarify. Keep the bid out of automatic selection. |
| API or schema change | Coordinate with the other builder and update the contract before integration. |
| Scope or trust boundary changes | Document the trade-off in the ADR and get human review. |
| Unrelated defect | Record it in the handoff. Keep the patch focused. |

## Boundaries

**Always** use synthetic bids, respect the deadline and keep revision history.

**Ask first** before adding external paid services, changing shared infrastructure or deleting existing work.

**Never** send real invitations, place real orders, expose secrets, add vendor background screening or let a model select a winner in this MVP.

## Product development flow

Frame the user problem, compare alternatives, record the decision, build a small end-to-end change, verify it and update the relevant docs. Keep release notes in the PR.

## Multi-agent team

The lead owns scope and integration. The backend builder owns rules, persistence and routes. The frontend builder owns buyer and vendor views. Either teammate can run QA on the other’s work.

Claim a task in PLAN.md before editing. Use separate branches or worktrees. Agree on shared files first. Handoff with task ID, branch, result, tests and blocker. No specific agent or messaging service is required.
