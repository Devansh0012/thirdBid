# Go-live runbook: update the existing live site (Supabase Free, Vercel)

Target: the current production deployment (`third-bid-wmhy.vercel.app`, Supabase project ref `fufnmchoipxsohtfghpx`, Sydney). This updates the project the owner previously asked us not to modify; the owner approved going live on 21 Dec 2026. For the Mumbai staging project, follow the same steps with that project's values and `QUOTIENT_ENV=staging` (see [staging runbook](staging.md)).

Release being deployed: branch `cycle2/experience` (fast-forward onto `feat/saas-upgrade`). Verified locally only. Fine for supervised sales demos; **not** yet a customer pilot (session revocation, idempotency, shared rate limits and the final extraction hybrid are unfinished).

Verified on 21 Dec 2026 from the operator machine: the downloaded CA (`Supabase Root 2021 CA`, valid to Apr 2031) verifies the Sydney and Mumbai session poolers; the app's PostgreSQL client connects through TLS with it and fails TLS without it (`SELF_SIGNED_CERT_IN_CHAIN`). The CA is committed as `certs/supabase-ca.crt` and bundled with every server function.

## What changes for users

- New look (Quotient), new review page, deadlines in IST, forgot/reset password, member removal.
- Supplier discovery never shows fictional suppliers; with no Crustdata key the buyer adds suppliers manually.
- RFQ document, round summary and supplier help are template/rules based (no AI).
- AI reading of requests is **off** unless you enable it (step 4.2). With it off, the rules reader proposes values and the buyer confirms or fills the rest.
- After bidding opens, a request's rules and item cannot be changed (database trigger). A request or organisation that has opened bidding cannot be deleted without an admin script that temporarily disables the trigger.

## Step 0. Decisions (write them down before starting)

1. Production URL: `https://third-bid-wmhy.vercel.app` or your custom domain.
2. AI reading in production: `off` (recommended until you approve customer data going to OpenAI) or `customer` with today's date as the approval.
3. New sign-ups on the live site: open (anyone can create an organisation) or closed (you invite users).
4. Maintenance window: about 20 minutes. Users may see errors between the migration (step 3) and the deploy (step 5).

## Step 1. Back up the database (Free plan: use `pg_dump`)

Free projects have no dashboard backups, but `pg_dump` works on any plan.

1. Install the client (one time):
   ```bash
   sudo apt install -y postgresql-client      # Ubuntu 26.04 gives version 18; it can dump older servers
   pg_dump --version
   ```
2. In Supabase → Project → **Connect** → Session pooler, copy the connection string (port 5432). You need the database password (Project Settings → Database → reset it if unknown; resetting does not affect the app if you update `DATABASE_URL` in Vercel too).
3. Run, without putting the password in your shell history:
   ```bash
   mkdir -p ~/quotient-backups && chmod 700 ~/quotient-backups
   read -s -p "DB password: " PGPASSWORD; export PGPASSWORD; echo
   export PGSSLMODE=verify-full PGSSLROOTCERT=$HOME/Downloads/prod-ca-2021.crt
   POOLER="postgresql://postgres.fufnmchoipxsohtfghpx@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres"
   pg_dump "$POOLER" -n public -n thirdbid_private --no-owner --no-privileges -Fc -f ~/quotient-backups/app-$(date +%F).dump
   pg_dump "$POOLER" --data-only -t auth.users -t auth.identities -Fc -f ~/quotient-backups/auth-$(date +%F).dump
   pg_restore --list ~/quotient-backups/app-$(date +%F).dump | grep -c "TABLE DATA"   # expect roughly 15 or more
   ls -lh ~/quotient-backups
   unset PGPASSWORD
   ```
   Keep these files private (they contain all customer data and password hashes). Copy them to an encrypted location.

## Step 2. Supabase dashboard settings

| Where | Setting | Value |
| --- | --- | --- |
| Authentication → URL Configuration | Site URL | `https://<production-host>` |
| | Redirect URLs | add `https://<production-host>/auth/callback` (needed for email confirmation and the new password reset) |
| Authentication → Sign In / Providers → Email | Confirm email | On |
| | Allow new users to sign up | per decision 3 |
| Authentication → Sessions (or Project Settings → JWT) | Access token (JWT) expiry | **900 seconds** (limits how long a stolen token works until server-side revocation ships) |
| | Refresh token rotation | On (default), reuse interval 10 s |
| Authentication → Emails → SMTP | Custom SMTP | Optional now. The built-in sender is rate-limited (a few emails per hour); configure your own SMTP before a pilot so password resets arrive |
| Database → Settings → SSL configuration | Enforce SSL on incoming connections | On |
| Project Settings → General | Note the region (Sydney) and Postgres version | for records |

Nothing else changes in Supabase. Do not run `npm run db:seed` against this project.

## Step 3. Merge and migrate (from your laptop)

```bash
cd ~/Desktop/thirdBid
git status                                  # must be clean
git fetch origin
git switch feat/saas-upgrade
git merge --ff-only cycle2/experience       # fast-forward only; stops if history diverged
npm ci
npm run typecheck && npm test               # expect 605 passed, 1 skipped
```

Export the production values in this terminal only (never into a file in the repo):

```bash
read -s -p "DB password: " DBPW; echo
export QUOTIENT_ENV=production
export NEXT_PUBLIC_APP_URL=https://<production-host>
export NEXT_PUBLIC_SUPABASE_URL=https://fufnmchoipxsohtfghpx.supabase.co
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key>
export SUPABASE_SECRET_KEY=<secret key>
export DATABASE_URL="postgresql://postgres.fufnmchoipxsohtfghpx:${DBPW}@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=verify-full"
export PGSSLROOTCERT=certs/supabase-ca.crt
export IDEMPOTENCY_ENC_KEY=$(openssl rand -base64 32); echo "$IDEMPOTENCY_ENC_KEY"   # copy into Vercel in step 4
export QUOTIENT_AI_PROCESSING=off
node scripts/check-env.mjs                  # every line must be PASS; it never prints values
npm run db:migrate                          # applies 202612210001_freeze_policy.sql and 202612210002_ai_spend.sql
```

If `db:migrate` fails, nothing is applied (one transaction). Read the message, fix, rerun. Then `unset DBPW SUPABASE_SECRET_KEY DATABASE_URL`.

## Step 4. Vercel settings (Project → Settings)

4.1 General and Git
- **Git → Production Branch**: note it. If it is `feat/saas-upgrade`, pushing that branch deploys production (step 5).
- **General → Node.js Version**: 22.x.
- **Functions → Function Region**: `syd1` (Sydney), next to the database. Wrong region adds ~300 ms per query.
- **Deployment Protection**: production stays public; keep Vercel Authentication on Preview deployments.

4.2 Environment Variables (scope: **Production**; also Preview if you use previews against the same database, which is not recommended)

| Name | Value | Notes |
| --- | --- | --- |
| `QUOTIENT_ENV` | `production` | Read at build time too; set before deploying |
| `NEXT_PUBLIC_APP_URL` | `https://<production-host>` | https only |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://fufnmchoipxsohtfghpx.supabase.co` | unchanged |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | existing value | unchanged |
| `SUPABASE_SECRET_KEY` | existing value | Sensitive |
| `DATABASE_URL` | session pooler URL **ending in `?sslmode=verify-full`** | Sensitive; this is the change from today |
| `PGSSLROOTCERT` | `certs/supabase-ca.crt` | file ships with the build |
| `IDEMPOTENCY_ENC_KEY` | the value printed in step 3 | Sensitive; 32 bytes base64 |
| `QUOTIENT_AI_PROCESSING` | `off` (or `customer`) | decision 2 |
| `QUOTIENT_AI_CUSTOMER_APPROVED` | `YYYY-MM-DD` | only with `customer` |
| `OPENAI_API_KEY` | production project key, only if AI is `customer` | never the evaluation key |
| `OPENAI_MODEL` | `gpt-5.4-mini` | |
| `CRUSTDATA_API_KEY` | **remove or leave empty** | otherwise searches spend paid credits |
| `ALLOW_DEV_SEED` | `0` | |
| `QUOTIENT_DEMO_MODE` | `0` | |

Remove stale variables that no longer apply (for example an old `OPENAI_MODEL=gpt-5-mini`).

## Step 5. Deploy

- If the production branch is `feat/saas-upgrade`: `git push origin feat/saas-upgrade`.
- Otherwise: `npx vercel link` (confirm the project name), then `npx vercel deploy --prod`.

Watch the build log until "Ready". Then open the function logs.

## Step 6. Smoke test (10 minutes)

1. `curl -sI https://<production-host>/` → 200, no `X-Robots-Tag` header (production is indexable); `/robots.txt` disallows `/app`, `/api`, `/invite`, `/supplier`.
2. `curl -s -o /dev/null -w "%{http_code}" https://<production-host>/api/me` → 401.
3. Vercel → Logs: no `Invalid environment variables` and no `SELF_SIGNED_CERT_IN_CHAIN`.
4. Sign in as an existing user; dashboard loads; organisation switcher works.
5. Create a request with a synthetic text; confirm; open bidding with a deadline a few minutes ahead and one supplier added manually (use your own second browser as the supplier; never a real supplier); submit a quote; after close, recommend; approve with a different user.
6. Forgot password with your own address: the email arrives and the reset works (if the built-in mailer is rate-limited, note it and set SMTP).
7. Sign out → `/app` redirects to sign-in.

## Step 7. Rollback

- **App**: Vercel → Deployments → previous production deployment → **Instant Rollback** (seconds, no rebuild). The old build tolerates the two new database objects.
- **Database** (only if needed):
  ```sql
  DROP TRIGGER IF EXISTS freeze_item ON public.procurement_items;
  DROP TRIGGER IF EXISTS freeze_policy ON public.procurement_requests;
  DROP FUNCTION IF EXISTS public.guard_published_item();
  DROP FUNCTION IF EXISTS public.guard_published_request();
  DROP TABLE IF EXISTS thirdbid_private.ai_spend_monthly;
  DELETE FROM thirdbid_private.migrations WHERE name IN ('202612210001_freeze_policy.sql','202612210002_ai_spend.sql');
  ```
- **Data**: restore from step 1 with `pg_restore --clean --if-exists --no-owner -d "$POOLER" ~/quotient-backups/app-<date>.dump` (last resort; it replaces current data).

## Known gaps after this deploy

Server-side session revocation (a stolen token works until the 900 s expiry), idempotent create/open, shared rate limits across instances, extraction accuracy below the 95% target, no alerting, no automated backups on Free, deletion of opened requests blocked by the freeze trigger.
