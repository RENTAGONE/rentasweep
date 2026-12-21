# Configuration Inventory

Status: source of truth for configuration review. Never put real secret values in this file.

## 1. Wrangler variables

| Variable | Production (`wrangler.toml`) | Staging (`wrangler.staging.toml`) | Purpose | Required | Secret | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `APP_BRAND_NAME` | `RentaSweep` | `RentaSweep Staging` | Public brand in headers, emails, errors | No | No | Keep staging distinct |
| `LATEST_VERSION` | `1.1.2` | `1.1.2-staging` | `/api/health` and config version | No | No | Live production still reports 1.1.0 until an approved deploy |
| `PUBLIC_ORIGIN` | `https://rentasweep.re-edge.workers.dev` | placeholder | CORS allowlist, CSRF allowlist, magic links, sitemap | Yes | No | Must match deployed origin |
| `SUPPORT_EMAIL` | `rentasweep.app@gmail.com` | `rentasweep.app@gmail.com` | Public support contact and email sender fallback | No | No | Legal pages now render runtime `support_email` |
| `GATEWAY` | `lemonsqueezy` | `lemonsqueezy` | Billing config label | No | No | Not proof checkout is configured |
| `PRICE_PRO`, `PRICE_AGENCY` | `$29/mo`, `$79/mo` | same | Public pricing strings | No | No | Landing and upgrade read `/api/config` |
| `DOWNLOAD_BASE` | release URL | release URL | Release asset base for installers | Yes for install | No | Current public release v1.0.1 has the old bundle; new v1.1.2 release pending. Installers also install packages explicitly |
| `PAYMENT_INSTRUCTIONS` | generic text | staging warning | Upgrade dialog copy | No | No | Staging says do not send real money |
| `SOCIAL_*` | empty | empty | Footer links when set | No | No | Empty hides or omits links |
| `PAY_BKASH_NUMBER`, `PAY_NAGAD_NUMBER`, `PAY_USDT_ADDRESS`, `PAY_USDT_NETWORK`, `PAY_PAYONEER_EMAIL` | empty except Payoneer | staging Payoneer | Manual payment rails | No | Sensitive business data, not secrets | Only configured rails with an account are shown |
| `UPDATE_NOTICE` | empty | `Staging environment` | Status page notice | No | No | Shown only when set |
| `PAYMENTS_ENABLED` | `true` | `true` | Gates payment submit and upgrade request | No | No | Default true in runtime config |
| `PUBLIC_SIGNUP_ENABLED` | `true` | `true` | Gates signup | No | No | When false, signup returns 403 |
| `EMAIL_AUTH_ENABLED` | `false` | `true` | Display/config hint; provider keys determine actual capability | No | No | Worker computes effective flag from provider keys and runtime override |
| `HUNT_OWNER_AGENCY_ENABLED` | absent (false) | `false` | Allows AGENCY to use Hunt Owner | No | No | OWNER always allowed |
| `NEW_FRONTEND_ENABLED` | removed | removed | Former feature flag; the React app is canonical at `/` and `/workspace/*` in all environments | No | No | Removed from Wrangler, dev server, verify script and docs in Pass 4 final |

## 2. Worker secrets

| Secret | Purpose | Required | Notes |
| --- | --- | --- | --- |
| `SESSION_HMAC_SECRET` or `HMAC_SECRET` | Browser cookie HMAC, CLI request signatures, signed session responses, device tokens | Yes for auth/CLI | Missing returns 503 on signup/session routes; local dev uses a placeholder |
| `ADMIN_SECRET` | Owner console header login and admin API header | Yes for admin | Header `x-admin-secret`; never expose to browser HTML |
| `RESEND_API_KEY` | Email provider (first priority) | Only for email sign-in/invites | Must be set with `EMAIL_FROM` |
| `BREVO_API_KEY` | Alternate email provider | Only for email sign-in/invites | Used when Resend is absent |
| `EMAIL_FROM` | Sender address for sign-in emails | Recommended with provider | Falls back to `SUPPORT_EMAIL` |
| `DISCORD_WEBHOOK` | Optional owner alerts | No | Outbound webhook URL |
| `LS_WEBHOOK_SECRET` | LemonSqueezy webhook signature | Only for LemonSqueezy | Missing causes webhook reject |
| `CHECKOUT_URL` | Hosted checkout link | No | Empty hides hosted checkout |
| `SERPER_API_KEY` | Optional owner lookup during Hunt Owner | No | Worker env only |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Deployment tooling | For deploy only | Not Worker runtime values |

## 3. Database binding

- Binding: `DB`, D1. Production config still contains placeholder `database_id`; it must be replaced before a real deploy. Staging config also has a placeholder until created.
- Schema: `cloudflare_app/schema.sql`. Worker `ensureSchema` applies additive `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, and `ALTER TABLE ... ADD COLUMN` migrations once per isolate. No destructive migration is automated.
- Local staging: `.staging/rentasweep-staging.sqlite` created by `tools/seed_staging.mjs`; never commit or ship it.

## 4. Frontend build configuration

- `frontend/vite.config.ts`: base `/`, inputs `index.html` and `workspace/index.html`, output `../cloudflare_app/public/`, cleaned by `frontend/scripts/clean-build.mjs` (keeps `hq.html`, `404.html`, shared legacy assets), dev proxy `/api`, `/verify`, `/p` to `http://localhost:8787`.
- No frontend environment variables are required. All runtime settings come from `/api/config` and `/api/auth/me`; no secret may be placed in `VITE_*` variables.
- `PUBLIC_ORIGIN` for the local dev server must include the Vite origin (`http://localhost:5173`) when using the proxy, because CSRF checks Origin.

## 5. CLI configuration

| Item | Resolution order | Stored where | Notes |
| --- | --- | --- | --- |
| API URL | `--api`, `RENTASWEEP_API_URL`, `RENTAGONE_API_URL`, config `backend_url`, account `backend_url` | Config or account JSON | Must start with `http://` or `https://` |
| Account file | `--account`, `RENTASWEEP_ACCOUNT_FILE`, config `account_file`, default `./rentagone_account.json` | Mode 0600 atomic write | CLI logout removes this file only |
| HMAC secret | `--hmac-secret`, `RENTASWEEP_HMAC_SECRET`, `RENTAGONE_HMAC_SECRET`, config `session_hmac_secret` | Never in account file | Placeholder values are rejected |
| Config file | `RENTASWEEP_CONFIG`, else `./serp_config.json` (or alongside client) | JSON | Defaults: min rating 3.8, min reviews 3, page limit 20, 3 pages per query, target 25 |
| Device ID | Config `device_id`, account `device_id` | Config/account | Stable per install; logout does not erase device ID |
| Custom places | `markets/custom_places.json` under bundle/user path | JSON | Not shipped |
| Export directory | `--out`, `RENTASWEEP_OUT`, default `out` | Local folder | Doctor checks it is writable |

## 6. Environment separation and startup checks

- Test fixtures use only `.invalid` or `@rentagone.test` / `@example.com` synthetic addresses; production data must never be used for destructive tests.
- `dev_server.mjs` defaults: `SESSION_HMAC_SECRET=dev-session-secret-change-me`, `ADMIN_SECRET=dev-admin-secret`, `PUBLIC_ORIGIN=http://localhost:3000`, `EMAIL_AUTH_ENABLED=false`; optional `SERPER_API_KEY`/`SERPAPI_API_KEY` are passed through when set. Startup prints the local secrets; never reuse them outside local tests. With email auth off, new-account signup returns 503 and the UI disables signup.
- Staging config sets `PAYMENT_INSTRUCTIONS` to a no-real-money warning and uses synthetic `.invalid` fixtures.
- Missing `SESSION_HMAC_SECRET` fails signup/session explicitly. Missing email provider makes `request-code` and new-account `signup` return 503 `EMAIL_NOT_CONFIGURED`, and `/api/config` reports `email_auth_enabled: false`. Missing admin secret makes admin header auth fail closed.
- Production `deploy-worker.yml` is manual only (`workflow_dispatch`). It runs tests, frontend build, installer syntax, and CLI bundle verification before applying `schema.sql` to production D1 and deploying. It needs GitHub secrets and owner approval; do not add a push trigger without review. `.github/workflows/ci.yml` runs the same gate on push and pull request.
