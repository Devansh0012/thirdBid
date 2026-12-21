# Hosted staging runbook (Mumbai)

Status: **prepared, not provisioned.** Nothing in this document has been created, deployed or verified against a hosted service. Each step that costs money, creates an external resource or changes infrastructure needs the owner's explicit go-ahead.

Staging is a separate copy of Quotient for supervised testing with test accounts and synthetic data. It never shares a database, auth project, API key or URL with production, and it never touches the existing Sydney Supabase project (ref `fufnmchoipxsohtfghpx`).

## What the owner provisions manually

| # | Resource | Settings | Hand back to the team |
| --- | --- | --- | --- |
| 1 | **Supabase project** "quotient-staging" | Region **South Asia (Mumbai) ap-south-1**; Postgres version as offered; a strong DB password kept in your password manager | Project ref, publishable key, secret key (share through a password manager, not chat), session-pooler connection string |
| 2 | Supabase Auth settings | Email provider on; **"Allow new users to sign up" off** (test users are invited); confirm email on; Site URL = staging URL; Redirect URLs = `https://<staging-host>/auth/callback`; JWT expiry **900 s**; refresh token rotation on, reuse interval 10 s; custom SMTP optional (default Supabase email is rate-limited, fine for a few test accounts) | Confirmation that these are set |
| 3 | Supabase database SSL | Download the CA certificate (Database settings → SSL configuration); keep "Enforce SSL" on | The CA file |
| 4 | Supabase backups | Note the plan's backup type (daily vs PITR); on Free there are no downloadable backups, so the restore rehearsal uses `pg_dump`/`pg_restore` with a client matching the project's Postgres major version | Plan name and Postgres version |
| 5 | **Vercel project** "quotient-staging" (separate from production) | Git integration **off** (deploys only by explicit CLI command from a reviewed SHA); framework Next.js; Node 22; region **bom1 (Mumbai)** for functions; Deployment Protection **on** (Vercel Authentication, or Password Protection if on Pro) | Project name and the staging URL |
| 6 | Vercel environment variables | Copy every key from `.env.staging.example` into the **Production** environment of the *staging* project (this project has no other environment) with staging values | Confirmation, not the values |
| 7 | **OpenAI** | A separate project "quotient-staging-eval" with its own API key; project budget/limit **$10** for the evaluation cycle (raise to $25/month only when approved for the app); data controls: no training on API data (default) | The key, through a password manager |
| 8 | Crustdata | **Nothing yet.** Needs a separate credit budget approval | — |
| 9 | Test identities | Two or three mailboxes you control (for example `you+quotient-buyer@…`, `you+quotient-approver@…`) for auth, recovery and logout tests; no real suppliers | The addresses |

Estimated cost: Supabase Free or Pro ($25/month) depending on backup needs; Vercel Hobby is not for commercial use, so a commercial pilot needs Vercel Pro ($20/user/month); OpenAI capped at $10 for evaluation. Confirm current prices before purchasing.

## Environment and modes

`QUOTIENT_ENV` is explicit: `demo` (local, fictional), `staging` (hosted, test accounts, synthetic data) or `production`. Non-production responses carry `X-Robots-Tag: noindex, nofollow, noarchive` and `robots.txt` disallows everything. AI processing is off unless `QUOTIENT_AI_PROCESSING` is `synthetic` (staging tests) or `customer` (needs written owner approval). The server validates the environment at start-up and refuses to run if staging points at the Sydney project, uses non-HTTPS URLs, lacks TLS verification or is missing required secrets.

## Migration procedure (staging)

1. From the reviewed SHA, on the operator's machine: `git status` clean, `npm ci`, `npm run typecheck`, `npm test`.
2. Point only at staging: export the staging `DATABASE_URL` and `PGSSLROOTCERT` in the shell (never in a file in the repo). Run the environment check (see "Verification" step 0).
3. `npm run db:migrate`. The runner takes an advisory lock, applies files in order inside one transaction and refuses a changed migration. Record the applied list (`SELECT name FROM thirdbid_private.migrations`).
4. Do **not** run `npm run db:seed` against staging. Create test users by invitation from the first admin, who signs up once while sign-ups are briefly enabled (or is created from the Supabase dashboard).
5. Rollback of a migration: migrations are additive. To undo `202612210001_freeze_policy.sql`, drop its triggers and functions in a reviewed SQL script; rehearse on a disposable database first.

## Deployment procedure (staging)

1. Owner approves the exact SHA.
2. `vercel deploy --prod` from a clean checkout of that SHA, linked to the **staging** Vercel project (`vercel link` confirms the project name before deploying).
3. Smoke check: `/` returns 200 with `X-Robots-Tag`; `/robots.txt` disallows all; `/api/me` without a session returns 401; the deployment is behind Vercel protection.
4. Rollback: `vercel rollback <previous-deployment-url>` (instant, no rebuild). Database rollback follows the migration procedure.

## Verification on staging (after provisioning and approval)

| # | Check | How |
| --- | --- | --- |
| 0 | Environment refuses unsafe config | Run the env check with a Sydney URL and with `sslmode=disable`: both must fail |
| 1 | Real auth, email confirmation, recovery | Controlled mailboxes; sign up via invite, confirm, sign in, forgot password, reset, sign in with new password |
| 2 | Logout and token revocation | Sign in on two browsers; "sign out of all devices" on one; the other's next API call is refused within one request; JWT expiry 900 s honoured |
| 3 | HTTPS and proxy | Origin check passes for the real host; cross-origin POST refused; cookies `Secure`, `SameSite=Lax` |
| 4 | Database TLS | Connection with `verify-full` and the CA succeeds; with a wrong CA fails |
| 5 | Migration correctness | Applied list matches the repo; policy-freeze trigger rejects a post-open edit |
| 6 | Sessions and organisation switching | Two orgs, cross-tab switch reloads the other tab; stale tab writes refused |
| 7 | Supplier invitation redemption | Test suppliers are colleagues on test mailboxes or phones; never genuine external suppliers |
| 8 | Multiple concurrent users | Buyer, approver and three supplier sessions in parallel; concurrent approvals produce one order |
| 9 | Real OpenAI | Synthetic requests only, within the spend guard; latency and cost recorded |
| 10 | Real Crustdata | Only after a separate approval and budget |
| 11 | Full lifecycle | Request → review → invite → quotes → revision → close → recommend → approve → sandbox order |
| 12 | Provider outage and recovery | Invalid OpenAI key or blocked egress → rules fallback shown; restore → model reading resumes |
| 13 | Backup and restore | `pg_dump` with the matching client → restore into a scratch project or local Postgres of the same major version → row counts and constraints match |

Record each result with date, SHA, operator and evidence in PLAN.md. A check that was not run is reported as not run.
