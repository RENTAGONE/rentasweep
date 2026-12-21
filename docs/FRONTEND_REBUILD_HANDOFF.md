> Historical snapshot (2026-12-19). Current behavior is tracked in `docs/TASK_TRACKER.md`, `docs/API_CONTRACT.md`, `docs/pass4/PASS4_INDEPENDENT_RELEASE_AUDIT.md`, and `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`. Pre-migration `/next/` and legacy page references below are superseded: the React app is canonical at `/` and `/workspace/*`; the legacy frontend is removed and retired `/next*` or old `*.html` paths return the branded 404. See `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md`.

# RentaSweep Frontend Rebuild - Backend Verification & Integration Handoff

> Historical snapshot from 2026-12-19. Current behavior is tracked in `docs/TASK_TRACKER.md`, `docs/API_CONTRACT.md`, and `docs/quality/release_candidate_v1.1.2.md`. Items listed as open in this snapshot (signup verification, DNC delete, deploy trigger) have since changed in source.

Date: 2026-12-19. Source archive: `rentasweep-v1.1.2-final.zip` (extracted to `repo/`). Working branch: `freebuff/5e57152988fded2a0f00c4c5` (workspace commit `b9b455a`, no git remote inside the archive).

## 1. Stage 0 - Preserve and prepare: **Verified and passed** (cloud staging deploy: **Blocked**)

| Item | Result |
| --- | --- |
| Repository / commit | Archive contains no `.git`. Wrapper repo commit `b9b455a` ("Import cloud project files"). Extracted source at `repo/`. No remote configured. |
| Production deployment | `https://rentasweep.re-edge.workers.dev` (from `wrangler.toml` `PUBLIC_ORIGIN`). Read-only `/api/health` returned `version: "1.1.0"`. Source archive is `1.1.2`, so live production lags source. |
| Worker version / secret requirements | Cloudflare API token/account id are not present in the workspace, so the exact Cloudflare Worker version id, bindings, and deployed secret names cannot be listed from Cloudflare. From source/config: binding `DB` (D1), automatic `ASSETS`; vars in `wrangler.toml`; secrets documented in `wrangler.toml`: `SESSION_HMAC_SECRET`, `ADMIN_SECRET`, `RESEND_API_KEY` or `BREVO_API_KEY`, `EMAIL_FROM`, optional `DISCORD_WEBHOOK`, `LS_WEBHOOK_SECRET`, `CHECKOUT_URL` (`SERPER_API_KEY` optional for hunt-owner). |
| Deployment process | `wrangler deploy` from `cloudflare_app/`; GitHub workflow `.github/workflows/deploy-worker.yml` deploys on push to `main` (applies schema, then deploy). No deploy performed. |
| Isolated staging | Created `cloudflare_app/wrangler.staging.toml` (Worker `rentasweep-staging`, D1 `rentasweep-staging`) and local SQLite staging at `.staging/rentasweep-staging.sqlite`. Cloud staging deploy blocked without credentials. |
| Production DB/accounts | Not touched. All tests use synthetic `.invalid` accounts in memory/SQLite. |
| Frontend integration without production impact | Vite spike builds to `cloudflare_app/public/next/`; `/next/` and `/workspace/*` are additive; `/workspace` switches to the new shell only with `NEW_FRONTEND_ENABLED=true` (staging config). Legacy `/workspace.html`, `/ui.js`, `/styles.css` remain. |
| Rollback workflow | Documented in `docs/STAGING.md`. Production deploy requires explicit approval; Cloudflare deployment rollback + additive schema only. |

## 2. Stage 1 - Security: **Fixed and regression-tested**

### BE-20 - Branch invitation account takeover: **Fixed and regression-tested**
**Pre-fix reproduction (isolated staging DB + temporary copy of original handler; credentials not printed):**
- Targeting an existing OWNER: `POST /api/branches/members` returned HTTP 200, `returnedOtp=true`, `returnedMagic=true`, magic URL used `/workspace?magic=`. DB changed `role: owner → rep`, `branch_id: null → 1`; `status` stayed active. The returned OTP verified at `/api/auth/verify` with HTTP 200 (session issued). **Account takeover confirmed.**
- Targeting an existing suspended PRO account: returned HTTP 200 with credentials; `role: member → rep`, `branch_id: null → 1`, `status: suspended → active` (disabled flag stayed 1 so verify returned 403). Silent account reactivation/overwrite confirmed.

**Remediation (`cloudflare_app/src/worker.js`, `handleBranchMembers`):**
- Existing account (any plan, role or status, including OWNER and suspended): returns `409 ACCOUNT_EXISTS`; no UPDATE is run; role/branch/status/disabled/token_version are unchanged; no auth token is created; no credential is returned.
- New account: requires a configured email provider (`RESEND_API_KEY` or `BREVO_API_KEY`); otherwise `503 EMAIL_NOT_CONFIGURED` before creating anything. Creates FREE user in the branch with requested role (`branch_lead|rep`), generates 32-byte magic token + 6-digit OTP, sends them only to the invitee's email, and returns `{ok:true,invited:true,email,role,branch_id,email_sent:true,expires_at}` with **no** `otp_code`/`magic_url`. If dispatch fails, the new user and token are removed and `502 EMAIL_SEND_FAILED` is returned.
- Invalid email/role: `400 INVALID_INPUT`; unknown branch: `404 BRANCH_FORBIDDEN`; another agency's branch: `403 BRANCH_FORBIDDEN`; non-manager: `403 TIER_LOCKED`; no session: `401 SESSION_MISSING`.
- Authorization and branch ownership checks preserved (OWNER may invite to any branch; AGENCY only to its own).

**Regression tests:**
- `tests/test_staging_security.mjs` (39 checks): existing FREE/PRO/OWNER/branch-member/suspended targets → 409, unchanged rows, zero tokens, no credential in response, verification attempt fails; new-account invite → no credential to inviter, email goes to invitee, `/verify` magic link verifies into branch-scoped session, token is single-use; invalid/foreign/non-manager cases; suspended remains suspended; missing provider fails closed.
- `tests/test_worker_e2e.mjs` updated branch-invite test (now 367 checks) uses a mock email provider and verifies the magic flow.

### BE-21 - Invalid invitation magic URL: **Fixed and regression-tested**
- `handleBranchMembers` now builds `PUBLIC_ORIGIN + "/verify?magic=" + token + "&email=" + encodeURIComponent(email)` (also uses `request.url` origin fallback).
- Verified end-to-end in `tests/test_staging_security.mjs` and `tests/test_worker_e2e.mjs`: email contains `/verify?magic=...`, token verifies at `/api/auth/verify` into a session, token cannot be reused. Old `/workspace?magic=` is asserted absent.
- Do not expose an invitation UI until both fixes are verified - both now pass automated staging tests; cloud staging deploy is pending credentials.

## 3. Stage 2 - BE-01 Verified API contract: **Verified and passed** (full contract in `docs/API_CONTRACT.md`)

Highlights from live read-only production checks + source + local staging:
- `/api/auth/me` now exposes `capabilities` (BE-26) derived from Worker plan/override rules.
- `HUNT_OWNER_AGENCY_ENABLED`: `false` in live production; default false; runtime override supported.
- Email sign-in: enabled on production (`email_auth_enabled: true`); supported by `RESEND_API_KEY` or `BREVO_API_KEY` (Resend tried first), sender `EMAIL_FROM`/`SUPPORT_EMAIL`. Exact provider is not disclosed by the API.
- Canonical payment submission: `POST /api/upgrades/request` (session); legacy `POST /api/payments/submit` remains.
- `PAYMENTS_ENABLED` previously gated nothing server-side; now gates both payment write routes with `403 FEATURE_DISABLED`.
- Production amounts/rails: FREE `$0`, PRO `$29/mo`, AGENCY `$79/mo`; bKash/Nagad (BDT) and USDT TRC20 (USD) accounts are **not configured**, Payoneer (USD) is configured; no fixed amount constants.
- CLI `/api/leads/batch`: **not live** (404 in source and production). Live routes are `/api/leads/sync` and `/api/ingest`.
- Currency defaults: BDT for bKash/Nagad, USD for USDT/Payoneer; branch totals not currency-aware (BE-25).
- `?email=` is unused/rejected for browser session routes but still required for signed CLI query routes (`/api/leads`, `/api/dnc`) and legacy `/api/payments/submit`; **do not remove**.
- Error responses for hold, maintenance, payload-too-large, CSRF, tier-locked, feature-disabled, quota and rate-limit are catalogued in `docs/API_CONTRACT.md` §5.

## 4. Stage 3 - BE-08 Worker asset serving and routing: **Fixed and regression-tested** (cloud deploy **Blocked**)

Changes:
- `handleFetch` serves the built public spike at `/next/` and the authenticated shell for `/workspace/*` from `/next/workspace/index.html` via `env.ASSETS`. `/workspace` itself serves the shell only when `NEW_FRONTEND_ENABLED=true`, otherwise legacy HTML.
- Hashed assets under `/next/assets/*` (and `/assets/*`) are served with `cache-control: public, max-age=31536000, immutable`.
- HTML responses (clean routes, app shell, `/next/`, `/hq`, branded 404, Proof Cards, ASSETS-served HTML) now carry CSP, `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: no-referrer`, and appropriate cache headers (`no-store` for app/legacy Worker HTML, `no-cache` for asset HTML).
- CSP: `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`. Allows legacy inline scripts/styles and Proof Card Google Fonts.
- Preserved: `/api/*` routing, `/hq` OWNER protection/cloaking, `/p/:proof_id` Proof Cards, `/ui.js`, `/styles.css`, `/workspace/device`, branded 404 and existing `offline.html`.
- **Discovered production routing defect:** `wrangler.toml` `run_worker_first` did not include `/p/*`, so Cloudflare assets served a static 404 for `/p/seedpf78014` on production (confirmed live). Added `"/p/*"`, `"/workspace"`, `"/workspace/*"`, `"/next"`, `"/next/"` to `run_worker_first` in both `wrangler.toml` and `wrangler.staging.toml`. Not deployed.
- Vite + React + TypeScript app under `frontend/` (builds to `cloudflare_app/public/next/` with hashed assets). The public page (`/next/`) runs the live audit through `/api/sandbox` and loads pricing from `/api/config`. The workspace app is wired to the real Worker API: Leads (filters, add, status, notes, deal value, pitch, hunt owner, bulk actions, DNC, export, focus mode), CLI & Sweep (command builder, device approve/revoke), DNC, Agency & Branches (profile, webhook test, API key rotation, mint branch, invite with the remediated no-credential contract, branch ledger, referrals), Account & Billing (profile name, upgrade request with config rails, history).
- Client routes served by the shell: `/workspace`, `/workspace/leads`, `/workspace/cli`, `/workspace/dnc`, `/workspace/agency`, `/workspace/billing`. `/workspace/device` stays the legacy device page.
- Legacy fixes in the same pass: `workspace.html` invite UI now shows the email-sent result instead of the removed `otp_code`/`magic_url`; `signup.html` upgrade form creates the session via `/api/auth/signup` before calling `/api/upgrades/request`; `run_worker_first` also covers `/next/*`, `/robots.txt`, `/sitemap.xml`, `/install.sh`, `/install.ps1`, `/app`, `/app.html`.
- Build: `cd frontend && npm ci && npm run build`.
- Tests: `tests/test_frontend_integration.mjs` (35 checks) covers `/next/`, hashed asset + immutable caching, `/workspace/*` shell for every route, API wiring in the built bundles, `/workspace` legacy vs flag, `/workspace/device`, clean public pages with CSP, `/robots.txt`, `/sitemap.xml`, `/install.sh`, `/app` redirect, `/api/health` & `/api/config`, `/hq` anonymous cloak + OWNER access, Proof Card + CSP, legacy assets, branded 404, offline asset, legacy invite/signup wiring. All pass. Browser smoke on local staging (Playwright): workspace loaded real fixture data; tabs routed; lead note/status/pitch worked; DNC form added an entry; invite API returned `409 ACCOUNT_EXISTS` for an existing account, `503 EMAIL_NOT_CONFIGURED` with no provider, and no credential fields; signup + upgrade request returned `PENDING`; `/login`, `/signup`, `/docs`, `/device`, `/p/seedpf78014`, `/next/` loaded 200.

## 5. Stage 4 - BE-12 Staging and fixtures: **Verified and passed** (local); **Blocked** (cloud staging deploy)

- Local staging: `.staging/rentasweep-staging.sqlite` seeded by `tools/seed_staging.mjs`. Fixtures cover FREE, PRO, AGENCY, OWNER, branch member, suspended, on-hold; locked/unlocked leads; proof views; DNC; pending/approved upgrade+payment history; minimal country pack.
- `tools/verify_staging.mjs` passes **19/19** checks through the real Worker: `/api/config`, every fixture `/api/auth/me` state, hold export block, FREE locked/unlocked lead list, PRO history, AGENCY branch summary + DNC + Proof Card, SSRF webhook guard, branch member scoping, `/next/` public build, `/workspace/*` shell, `/api/health`.
- Dev origin strategy: Vite `localhost:5173` with proxy to `localhost:8787`; set `PUBLIC_ORIGIN=http://localhost:5173` for CSRF. Documented in `docs/STAGING.md`.
- `?email=` assessment: unused for browser session auth but required for CLI signed queries; **not removed**.
- Cloud staging (`rentasweep-staging` Worker + separate D1) config ready in `wrangler.staging.toml`; deploy blocked on missing Cloudflare credentials.

## 6. Stage 5 - Additional audited defects

| Ticket | Status | Change | Evidence |
| --- | --- | --- | --- |
| BE-22 | **Fixed and regression-tested** | `handleLeadsAddManual` deduplicates by `place_hash` before quota/god-limit checks; updates existing lead without consuming quota; returns `created`/`duplicate`. | `tests/test_remediation.mjs`: first add consumes 1; duplicate add returns 200 `duplicate:true`, same id, `daily_used` stays 1, remaining 0; new lead with quota 0 returns 403 `QUOTA_EXCEEDED`. |
| BE-23 | **Fixed and regression-tested** | `handleLeadsBulk` validates status, schedules `pitched_at`/`next_followup_at`/`followup_step` like single status (Day 2, advance Day 5, clears on non-Pitched), returns real changed/inserted counts and `requested`. | `tests/test_remediation.mjs`: ids `[owned, missing]` → `updated:1, requested:2`; Day 2/Day 5 timing; Demo clears follow-up and preserves `pitched_at`; suppressed real count; invalid status 400. |
| BE-24 | **Fixed and regression-tested** | `handleAgencyProfile` replaces fields when present (empty string clears) and validates non-empty `webhook_url` with the SSRF-safe `webhookTarget`; non-AGENCY/OWNER webhook → 403 `TIER_LOCKED`. | `tests/test_remediation.mjs`: save, clear four fields, reject loopback/javascript/metadata URLs and confirm nothing stored, FREE webhook 403. |
| BE-26 | **Fixed and regression-tested** | `/api/auth/me` adds `capabilities` (plan, quotas, god tier, max devices, branch_management, referral_cap, feature flags computed by Worker rules/overrides, OWNER preview). | `tests/test_remediation.mjs`: FREE/PRO/AGENCY/OWNER limits and gates; overrides reflected; `HUNT_OWNER_AGENCY_ENABLED=true` unlocks AGENCY hunt; OWNER preview updates capability plan while branch_management stays true. |
| BE-10 | **Fixed and regression-tested** (contract resolved) | Canonical route documented as `POST /api/upgrades/request`; `PAYMENTS_ENABLED` now gates both `/api/upgrades/request` and `/api/payments/submit` with `403 FEATURE_DISABLED`; session identity enforced on canonical route; rails/amounts verified. | `tests/test_remediation.mjs`: `/api/config` shape; canonical request uses session account even when body email differs; legacy route works when enabled; both return 403 when disabled and write no rows. |
| BE-25 | **Not yet tested / out of scope** | Not implemented (separate assessment): DNC deletion/duplicate handling and currency-aware branch totals remain unchanged. | Noted in `docs/API_CONTRACT.md`. |

Files changed for the above: `cloudflare_app/src/worker.js`; tests `tests/test_worker_e2e.mjs`, `tests/test_remediation.mjs`, `tests/test_staging_security.mjs`, `tests/test_frontend_integration.mjs`.

## 7. Stage 6 - Production safety

- **No production deployment, D1 change, secret change, or configuration change was made.**
- Only read-only GET/POST probes were sent to production (health, config, unauthenticated auth/leads/dnc/referrals, `/hq`, `/p/seedpf78014`, `/workspace`, static assets, 404, and `/api/auth/request-code` for a non-existent `.invalid` email which sends no email).
- Source-only production config edit: `cloudflare_app/wrangler.toml` `run_worker_first` adds `/p/*`, `/workspace`, `/workspace/*`, `/next`, `/next/`. It has no effect until an approved deploy.
- Production safety workflow and rollback are in `docs/STAGING.md`.

## 8. Test evidence (final run)

| Command | Result |
| --- | --- |
| `node tests/test_worker.mjs` | PASS - 9 checks |
| `node tests/test_worker_e2e.mjs` | PASS - 367 checks |
| `node tests/test_staging_security.mjs` | PASS - 39 checks |
| `node tests/test_remediation.mjs` | PASS - 35 checks |
| `node tests/test_frontend_integration.mjs` | PASS - 35 checks |
| `node tools/verify_staging.mjs` | PASS - 19/19 checks |
| `cd frontend && npm run build` | PASS - Vite 6.4.6 build, hashed assets emitted to `cloudflare_app/public/next/` |
| `node tools/seed_staging.mjs` | PASS - 7 fixture accounts, 6 leads, 2 DNC, 2 payments, 2 upgrade requests |
| Local `dev_server.mjs` staging smoke | `/api/health` 200, `/next/` 200, `/workspace/leads` 200, `/workspace/device` 200 |

## 9. Known limitations / blockers

1. **Cloud staging not deployed**: `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` are missing, and no Wrangler login exists. Cloud staging commands are ready in `docs/STAGING.md`.
2. **Production lags source**: live `/api/health` reports `1.1.0`; source is `1.1.2`. Exact Worker version id, bound D1 id, and secret names could not be read without Cloudflare credentials.
3. **Live production Proof Cards broken by asset routing**: `/p/seedpf78014` returned static 404 because `/p/*` was absent from `run_worker_first`. Fixed in source config, unverified on Cloudflare staging until deploy.
4. **Email provider identity** (Resend vs Brevo) cannot be confirmed without sending a real email; API only reports email auth enabled and the generic request-code response.
5. **New frontend is functional and browser-smoke-tested on local staging**, not on cloud staging or production. `/workspace` still serves the legacy UI unless `NEW_FRONTEND_ENABLED=true`; the legacy UI remains available at `/workspace.html`. No full visual design review or cloud staging run was done.
6. **BE-25** (DNC deletion/duplication, currency-aware branch totals) and V112 open security items (signup session before email verification, legacy body-email routes other than the branch invite) are outside the agreed scope here and remain open.
7. Tests run on Node's `node:sqlite` D1 adapter, not real Cloudflare D1/workerd; run the same suites against cloud staging after credentials are provided.

## 10. Frontend readiness

Ready for frontend work now (verified against local staging):
- Authentication (`/api/config`, `/api/auth/signup|verify|logout|me|profile`, device pairing), leads list/status/bulk/delete/export/pitch/add-manual, DNC, agency profile, branch mint/summary, remediated branch invite contract, referrals, upgrade request/payment history, capabilities in `/api/auth/me`, payment gating.

Blocked or limited:
- Cloud staging URL/accounts for the frontend team are blocked on Cloudflare credentials.
- Invitation UI should wait for cloud staging verification, even though both BE-20/BE-21 pass local automated tests.
- Hunt Owner for AGENCY is unavailable while `HUNT_OWNER_AGENCY_ENABLED=false` on production (OWNER works).
- Payment rails show as unconfigured (bKash/Nagad/USDT) on production; Payoneer is the only configured rail.
- BE-25 features (DNC deletion, per-currency branch totals) have no backend contract yet.
