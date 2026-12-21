# Staging Environment and Fixtures (Stage 0 / BE-12)

## Isolation model
- **Production**: `cloudflare_app/wrangler.toml` Worker `rentasweep`, D1 `rentasweep`, public `https://rentasweep.re-edge.workers.dev`. Not modified or deployed in this work.
- **Cloud staging**: `cloudflare_app/wrangler.staging.toml` Worker `rentasweep-staging`, separate D1 `rentasweep-staging`, brand `RentaSweep Staging`, `NEW_FRONTEND_ENABLED=true`.
- **Local staging (verified now)**: SQLite database at `.staging/rentasweep-staging.sqlite` (gitignored), seeded with `tools/seed_staging.mjs`, served by `tools/dev_server.mjs` with the real Worker code.

Cloud staging deployment is **blocked** until a Cloudflare API token and account id are available in this workspace (no `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` and no `.wrangler` login). Nothing was pushed or deployed.

## Create cloud staging (when credentials are available)
```bash
cd cloudflare_app
npx wrangler d1 create rentasweep-staging
# paste the printed database_id into wrangler.staging.toml
npx wrangler d1 execute rentasweep-staging --remote --config wrangler.staging.toml --file=./schema.sql
npx wrangler secret put SESSION_HMAC_SECRET --config wrangler.staging.toml
npx wrangler secret put ADMIN_SECRET --config wrangler.staging.toml
npx wrangler secret put BREVO_API_KEY --config wrangler.staging.toml   # or RESEND_API_KEY
npx wrangler secret put EMAIL_FROM --config wrangler.staging.toml
npx wrangler deploy --config wrangler.staging.toml
```
Update `PUBLIC_ORIGIN` in `wrangler.staging.toml` to the printed staging URL before deploying. Use only synthetic `.invalid` emails when testing invitations.

## Local staging (verified)
```bash
# 1. Build the Vite integration spike into cloudflare_app/public/next
cd frontend && npm ci && npm run build && cd ..

# 2. Seed the isolated staging DB (safe fixture accounts only)
node tools/seed_staging.mjs

# 3. Verify fixtures and Worker routes against staging (19/19 checks)
node tools/verify_staging.mjs

# 4. Run local staging server on http://localhost:8787
PUBLIC_ORIGIN=http://localhost:5173 NEW_FRONTEND_ENABLED=true \
  node tools/dev_server.mjs --port 8787 --db .staging/rentasweep-staging.sqlite

# 5. Optional frontend dev server with API proxy on http://localhost:5173
cd frontend && npm run dev
```

### Development origin and proxy
- Vite dev server: `http://localhost:5173`. `frontend/vite.config.ts` proxies `/api`, `/verify`, `/p` to `http://localhost:8787`.
- Set `PUBLIC_ORIGIN=http://localhost:5173` for `dev_server.mjs` so CSRF allows cookie writes through the Vite proxy (`Origin: http://localhost:5173`).
- `dev_server.mjs` provides an ASSETS-compatible file shim so `NEW_FRONTEND_ENABLED=true` serves the built `/workspace` shell locally.
- On cloud staging the Vite build is served from the same Worker origin (`/next/` assets, `/workspace/*` shell), so no cross-origin proxy is needed.

## Fixtures (`tools/seed_staging.mjs`)

All emails use the reserved `.invalid` TLD. No credentials are stored or printed.

| Email | Plan | Role | Branch | Status | Other |
| --- | --- | --- | --- | --- | --- |
| `free@staging.rentasweep.invalid` | FREE | member | null | active | locked god lead + unlocked lead, pending upgrade/payment |
| `pro@staging.rentasweep.invalid` | PRO | member | null | active | approved upgrade/payment history, proof views lead |
| `agency@staging.rentasweep.invalid` | AGENCY | owner | owns branch 1 | active | branch lead, DNC record, referral row, proof views |
| `owner@staging.rentasweep.invalid` | OWNER | owner | owns branch 2 | active | OWNER-only routes/HQ |
| `member@staging.rentasweep.invalid` | FREE | rep | branch 1 | active | branch-scoped lead |
| `suspended@staging.rentasweep.invalid` | PRO | member | null | suspended, disabled=1 | blocked at `/api/auth/me` |
| `hold@staging.rentasweep.invalid` | PRO | member | null | hold, payout_hold=1 | blocked on export/add-manual with `ACCOUNT_ON_HOLD` |

Fixture coverage also includes: locked and unlocked leads, proof views (`proof_views` counters and Proof Card render), DNC records, pending and approved upgrade requests/payments, minimal country pack `dhaka_bd` (BDT).

## Authentication for local testing
Fixtures have no passwords. Two safe ways to authenticate:
1. Issue a sign-in code through `/api/auth/request-code` with a staging email provider; or
2. In local tests/tools, compute the `rs_session` cookie from `SESSION_HMAC_SECRET` (see `tools/verify_staging.mjs` helper `cookieFor`). `dev_server.mjs` uses the development placeholder secret and prints it at startup. Never use production secrets or production accounts for this.

`tools/verify_staging.mjs` derives cookies in memory and never prints them.

## Production preservation and rollback workflow

Before any deployment change, this is the proposed workflow:
1. All development and tests run against `.staging` or the staging Worker. No production deploy from feature branches.
2. Merge to production only after the staging acceptance suite passes:
   - `node tests/test_worker.mjs`
   - `node tests/test_worker_e2e.mjs`
   - `node tests/test_staging_security.mjs`
   - `node tests/test_remediation.mjs`
   - `node tests/test_frontend_integration.mjs`
   - `node tools/verify_staging.mjs`
   - `sh -n install.sh` and `python3 tools/package_cli.py --out /tmp/rentasweep-client.tar.gz --verify`
   - `.github/workflows/ci.yml` is green (workflow file exists; first GitHub run pending)
3. Frontend builds are never pushed directly to production. The Worker serves the `/next/` public build and the `/workspace/*` app shell from the deployed asset bundle. `/workspace` itself switches to the new shell only when `NEW_FRONTEND_ENABLED=true` (staging config), so production stays on the legacy workspace until explicitly approved.
4. Rollback:
   - Cloud staging: `npx wrangler deployments list --config wrangler.staging.toml`, then `npx wrangler rollback <version-id> --config wrangler.staging.toml` (or delete the staging Worker/D1; it holds no production data).
   - Production: if an approved production deploy fails, use Cloudflare dashboard → Worker → Deployments → Rollback to the previous version (`rentasweep` currently reports version `1.1.0`). Source candidate is `1.1.2`. Because D1 migrations in this change are additive/Worker-created, no destructive schema rollback is needed; `ensureSchema` only creates missing tables/columns/indexes.
   - Keep production `wrangler.toml` changes (run_worker_first `/p/*`, `/workspace`, `/next`) staged until approved; they take effect only on deploy.
5. No destructive D1 migration, secret change, or production configuration change is made without explicit approval.
6. Production deploy workflow `.github/workflows/deploy-worker.yml` is manual only (`workflow_dispatch`) and runs tests plus frontend build before remote schema/deploy. It is not triggered by push.

## Current production check (read-only)
- `GET https://rentasweep.re-edge.workers.dev/api/health` → `200 {"ok":true,"service":"rentasweep","version":"1.1.0","sandbox":"ok"}`.
- `/api/config` → `payments_enabled=true`, `email_auth_enabled=true`, `HUNT_OWNER_AGENCY_ENABLED=false`, prices `$29/mo`/`$79/mo`.
- Production was not modified.
