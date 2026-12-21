# Demo boundaries

Use fictional bids and sandbox orders. No real supplier outreach, funds, bank details or personal documents.

- Keep the buyer view in an owner-only session. Separate it from invitation sessions. Never project live buyer credentials.
- Give each supplier a distinct, expiring invitation. Redeem it once, store only its digest, and keep the resulting session scoped to that supplier and RFQ. A link is a demo access mechanism, not identity proof.
- Keep the supplier session available for reading its own receipt after close. Stop writes at the common server deadline.
- Before close, omit prices, findings, bid history and rankings from buyer responses. Never expose competitor data in a supplier response. Keep tokens and bid contents out of logs.
- Keep provider keys server-side. Treat all pasted text as data. Only confirmed buyer input sets policy. A model cannot approve an order.
- Label the prototype’s sealed bidding as application-level access control. A database administrator could inspect stored prices. Do not claim independently verifiable secrecy.
- Use a new fictional case for each rehearsal. Do not publish invitation links or embed real credentials in recordings.

If any private price appears early, stop the round, invalidate the invitations, fix the access check and rerun the isolation tests with fresh data.

## Phase 2 — multi-tenant SaaS (Supabase)

- **Identity.** Organization users sign in with Supabase Auth (email + password, confirmed email). The server verifies the session JWT locally against the project's ES256 JWKS (`auth.getClaims()`), and `src/middleware.ts` refreshes sessions and guards `/app/**`. Suppliers still use single-use invitation links. A link is access, not identity.
- **Authorization.** Every API route resolves the caller's membership in the active organization (`tb_org` cookie, validated against `organization_members`) and checks the permission matrix in `src/lib/contract.ts`. Queries are always scoped by `org_id`; other tenants' records return 404 or 403.
- **Separation of duties.** Finance approval is mandatory for every purchase order. The recommender cannot decide (app 403 `SELF_APPROVAL` plus the DB `CHECK (decided_by <> requested_by)`). One PO per request is enforced by `UNIQUE(purchase_orders.request_id)`.
- **Sealed bids at the database.** RLS is enabled on all tables, and `anon`/`authenticated` lose all table privileges except self-row SELECT on profiles, memberships and notifications. No table is in the `supabase_realtime` publication. The publishable key therefore cannot read bids, invitations, approvals, orders or audit logs through PostgREST or Realtime (verified: 401 on every table). The server reads through `DATABASE_URL` as a privileged role: anyone with database credentials or dashboard access can still read prices. This is application-level confidentiality, not cryptographic sealing.
- **Secrets.** `SUPABASE_SECRET_KEY`, `DATABASE_URL`, `OPENAI_API_KEY` and `CRUSTDATA_API_KEY` are server-only and live in `.env.local` (gitignored). Only `NEXT_PUBLIC_*` values reach the browser. The Supabase session cookie is readable by page JavaScript (an `@supabase/ssr` design), so do not add third-party scripts.
- **Demo data.** `npm run db:seed` refuses to run unless `ALLOW_DEV_SEED=1` and outside production. It creates `@thirdbid.example` users pre-confirmed (no email is sent) with random passwords, written only to `.demo-credentials.json` (mode 0600, gitignored). Rerunning it rotates passwords and supplier links. Never run it against a project with real users.
- **AI and discovery.** Model output is a proposal: amounts are converted to paise in code, evidence must be a verbatim quote, numeric disagreements become buyer questions, and the buyer confirms every rule. Crustdata results are candidates only. No outreach is sent, and simulated quotes are never attached to real companies.

## Pilot hardening (21 Dec 2026, branch `pilot/experience`)

- **Demo isolation.** Fictional suppliers appear only with `QUOTIENT_DEMO_MODE=1` outside production. A provider error, missing key or empty search returns an explicit `UNAVAILABLE`, `NOT_CONFIGURED` or `EMPTY` state with no suppliers. Opening a round with fictional or recorded suppliers is refused outside demo mode, and mixed rounds are refused everywhere. The supplier "rehearsal" offer filler shows only when the server marks the round as a demo.
- **Seed guard.** `npm run db:seed` and the fixture entry point require `ALLOW_DEV_SEED=1`, refuse production, and accept only loopback database and auth URLs. A remote target needs `ALLOW_REMOTE_DEMO_SEED=<project-ref>` that matches both hosts exactly, plus verified TLS. Poolers are refused, so the existing hosted project cannot be seeded without a deliberate code change.
- **Database TLS.** Non-loopback PostgreSQL connections verify the server certificate and hostname by default. A custom CA can be supplied with `PGSSLROOTCERT`. Weaker `sslmode` overrides in the URL are rejected. **Open:** the handshake against the hosted Supabase pooler with its CA has not been tested.
- **Policy immutability.** Migration `202612210001_freeze_policy.sql` rejects changes to a request's policy snapshot and items once it leaves DRAFT (SQLSTATE 23514). Verified on PGlite and embedded PostgreSQL. **Not applied to the hosted project**; applying it needs the owner's approval.
- **Cross-site requests.** State-changing API routes refuse requests whose `Origin` does not match the host or whose `Sec-Fetch-Site` is cross-site or same-site. Behind a proxy, the proxy must pass the original host and scheme.
- **Rate limits.** Per-process, per-minute limits on parsing, discovery, AI generation, member invites, invitation redemption and bids (429). They reset on restart and are not shared between instances, so a deployment needs limits at the edge too.
- **Member removal.** Admins can remove members (the last admin cannot be removed). Because membership is checked on every request, a removed member loses access on their next call even with a still-valid token.
- **Session revocation (open, high).** Access tokens are verified locally until they expire (1 hour). Signing out elsewhere revokes refresh tokens but not an already issued access token. Options (shorter token lifetime, a server-side session check on privileged actions) need an auth decision.
