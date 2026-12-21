> Historical Pass 4 Phase 1 record (2026-12-19/20). References to `/next/` and `NEW_FRONTEND_ENABLED` below describe the pre-migration state and no longer match the delivered app. Current canonical behavior: React at `/`, `/workspace/*`, `/next/*` and legacy `*.html` redirect 301, legacy pages in `legacy_frontend/public/`, assets in `cloudflare_app/public/assets/`. See `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`.

# RentaSweep Phase 1 - Real Worker Integration Report (local staging)

Date: 2026-12-20
Environment: **local staging** - real `cloudflare_app/src/worker.js` served by `tools/dev_server.mjs` against SQLite (`tests/lib/d1_sqlite.mjs`, acting as D1) at `http://localhost:3000`; seeded via `tools/seed_staging.mjs`; `NEW_FRONTEND_ENABLED=true`; synthetic `.invalid` fixtures only. **Not Cloudflare staging** (no Cloudflare credentials available).

This report distinguishes real API calls from UI-only checks. Playwright drove the built Phase 1 frontend in Chromium; session cookies for fixture accounts were created with the staging session secret (email provider is not configured, so code e-mail could not be used). Raw outputs: `docs/phase1-staging-verification/*.json`, screenshots in the same folder.

## Summary

| Suite | Result |
| --- | --- |
| Frontend unit tests (real deps) | 22/22 pass |
| `tests/test_frontend_integration.mjs` | 35/35 pass |
| `tests/test_worker.mjs` | 9/9 pass |
| `tests/test_worker_e2e.mjs` | 367/367 pass |
| `tests/test_staging_security.mjs` | 39/39 pass |
| `tests/test_remediation.mjs` | 35/35 pass |
| `tools/verify_staging.mjs` (after reseed) | 19/19 pass |
| API probe against local staging Worker | pass (details below) |
| Browser functional flow (Chromium, real API) | 19 pass + 2 script-caused failures retested separately: device approve 1/1, device revoke 1/1, sign-out 1/1 → all functional steps passed |

## Feature-by-feature results (real Worker + D1 shim)

### Authentication and session lifecycle
- Fixture `/api/auth/me` for FREE, PRO, AGENCY, OWNER, branch member, on-hold: 200 with plan, role, status, branch info, `capabilities`, devices, quota. Suspended: 403 `ACCOUNT_SUSPENDED`; UI shows "We could not load your workspace / This account is suspended".
- **Signup (real):** UI form created a new `.invalid` account (`/api/auth/signup` 200, session cookie set) and landed on `/workspace/overview`; new account sees onboarding + empty state. API probe also created a second account and got `/api/upgrades/request` → 200 PENDING.
- **Verify (wrong code, real):** `/api/auth/verify` 401 → UI shows the generic "That code did not work" banner (no account enumeration) and clears the code field.
- **Sign-in by code / magic link: NOT VERIFIED.** Local staging has no email provider: `/api/auth/request-code` → 503 `EMAIL_NOT_CONFIGURED`; `/api/config` reports `email_auth_enabled: false`; the UI disables the login form with "Email sign-in is unavailable". Email delivery, OTP expiry, resend and magic-link landing were not exercised.
- **Sign out (real):** account menu → `/api/auth/logout` 200, `rs_session` cookie cleared, `/api/auth/me` 401, reload of `/workspace/account` redirects to `/next/#/login?return=...`. (This required the local staging harness fix FIXED-02 below.)
- **Suspected backend issue:** logout is stateless; replaying the old cookie value after sign-out still returns 200 from `/api/auth/me` (see bug list BUG-03).

### Workspace access and permissions
- Signed-out `/workspace/leads` redirects to `/next/#/login?return=%2Fworkspace%2Fleads`.
- PRO: nav shows Overview, Leads, Tools, Account (no Agency); direct `/workspace/agency` shows "Not available on your plan".
- AGENCY/OWNER: Agency nav visible; Agency page shows profile + branch summary.
- On-hold fixture: "Changes are paused" banner; Add lead has `aria-disabled=true`; server-side export returns 403 `ACCOUNT_ON_HOLD`.
- Suspended fixture: workspace error state with "This account is suspended".
- Branch member (member@): `/api/auth/me` shows branch 1 and branch_info; leads list returns the branch-scoped lead.

### Leads
- Listing fields from `GET /api/leads`: real response has `pipeline_status`, `deal_value`, `deal_currency`, `notes`, `friction_score`, `sniper_tags`, `followup_due`, `proof_id`, `proof_views`, `locked`, `leak_summary`, `defect_flags_json` (string), `channels_json` (string), `payload_json` (string).
- Search, status filter, sort (highest friction / newest / views / follow-up), pagination offset/limit, sniper tags (`DIRECT_MOBILE`, `RECEPTION`, ...), `followup_due=1`, `hot_view=1`, `q=` all accepted by the real API and returned consistent counts. UI search/filter/sort verified in browser (real requests; URL reflects `?sort=newest` etc.). With the small seeded data set only single-page paging was exercised in UI; API offset paging was verified (`limit=1&offset=1`).
- Lead detail drawer: opens from row (desktop `role=complementary`) and card (mobile `role=dialog`, `aria-modal=true`); Escape closes; focus moves into drawer.
- Notes + deal value: drawer change status with existing values preserved `deal_value=1500`, `deal_currency=USD`; saving a new note + deal value + Pitched persisted (`notes="Phase1 browser note keep"`, `deal_value=2200`, `deal_currency=USD`, `next_followup_at` returned by server).
- Add lead (real `add-manual`): created "Phase1 UI Lead" (id 7, score 100); dialog showed "Lead added"; row appeared.
- Bulk status: selecting the row and confirming "Set 1 to Pitched" returned `updated=1, requested=1`; UI banner "1 of 1 leads were set to Pitched"; API confirmed status.
- CSV export: browser download `rentasweep-leads.csv` (4,275 bytes) contains "Staging Pro Lead". JSON export via API returns `{ok, format, count, leads}`.
- Bulk delete: confirm dialog → "Leads deleted", API confirmed the created lead was removed (stillThere=false).
- Pitch generation: `POST /api/leads/pitch` → 200 with initial_pitch / footer / day3_followup / cold_email; UI rendered template with the real lead's name, city and defect label.
- **Confirmed backend data-loss (escalated, not changed):** sending `POST /api/leads/status` with only `{id, status}` erased `notes` and reset `deal_value`/`deal_currency` (see BUG-01). The Phase 1 UI always re-sends notes/deal value, so the UI path did not lose data.
- **Contract mismatch:** the API returns `defect_flags_json` / `payload_json` strings, not `money_leaks` / `defect_codes` arrays; the drawer therefore shows only `leak_summary` under "Audit findings" (BUG-04).

### Tools / CLI endpoints
- Tools page (PRO): CLI install commands, DNC list and DNC add worked (new entry visible after reload); Webhook section hidden because `caps.webhooks=false`. Referrals section shown (`referrals=true`), code `RS-REF-PR01`, cap 5.
- DNC add via UI created entry `phase1-browser-dnc.example.invalid`; DNC list shows it.
- Webhook tests: PRO blocked `403 TIER_LOCKED webhook test requires AGENCY or OWNER`; AGENCY with no saved URL → `400 INVALID_INPUT a safe http or https webhook_url is required` (SSRF guard on; no outbound ping attempted).
- Device pairing: `/next/#/device?code=RS-STG1` approved a real pending code (`approved=true`, banner "Device approved", DB `device_codes.status=approved`). CLI poll endpoint (`/api/auth/device/poll`) created the device row and returned a token (token not printed). Account page then listed the paired device ("cli") and revoke removed it (`devicesAfter=0`).
- DNC duplicates: adding the same domain/phone twice created two rows (BE-25 out of scope; BUG-07).

### Agency and branch capability gating
- AGENCY profile save + branch mint worked: contact persisted; `POST /api/branches/mint` created "Phase1 Browser Branch" (id 3) and `/api/branches/summary` listed "Staging Manila Branch, Phase1 Browser Branch".
- PRO `/api/branches/summary` → 403 `TIER_LOCKED`. PRO `/api/leads/push-webhook` → 403 `TIER_LOCKED`.
- Branch member invite was not exposed in the new frontend (deliberate) and `/api/branches/members` is not called by the built bundle (asserted by test).

### Account, usage, payments
- Profile name save persisted ("Staging Pro Renamed").
- Plan/usage rendered from `/api/auth/me` (PRO: 0 of 1,500; FREE: 0 of 15).
- Upgrade request via Account form: real `POST /api/upgrades/request` → recorded; `/api/upgrades/mine` count went 1 → 2 with status `PENDING`; history table rendered.
- Payment config: `/api/config` reports configured rails (Payoneer shown; unconfigured rails hidden by the client rule). Payments routes are gated by `PAYMENTS_ENABLED` (covered by remediation tests).
- Proof Card: `/p/pf_staging_pro` returned 200 with real rendered Proof Card ("EXECUTIVE FORENSIC | AUDIT BRIEF | Staging Pro Lead ..."); screenshot `public-proof-card-1440.png`.
- Version consistency note: local dev server env sets `LATEST_VERSION=1.0.0` and `EMAIL_AUTH_ENABLED=false` while staging verify uses `1.1.2-staging`/`EMAIL_AUTH_ENABLED=true`; this is harness configuration, not app behaviour.

## FIXED-02 - Local staging harness dropped `rs_session` clear on sign-out (P2 infrastructure, fixed)

- **File:** `tools/dev_server.mjs`
- **Repro:** click Sign out; response carried `set-cookie: rs_session=; Max-Age=0` and `set-cookie: rs_admin_session=; Max-Age=0`; local server forwarded only the last header, so `document.cookie` still contained `rs_session` and `/api/auth/me` stayed 200 after sign-out.
- **Fix:** forward `response.headers.getSetCookie()` as an array to `res.writeHead`.
- **Verified:** after restart, logout returns both `Set-Cookie` headers; browser sign-out leaves `document.cookie=""`, `/api/auth/me` 401, workspace reload redirects to login. Worker code unchanged; Cloudflare edge header handling remains to be verified on real staging.

## Rate limit observation

`/api/auth/me` (and all `/api/auth/*`) is limited to 10 requests per minute per IP per path. Repeated full-page reloads during testing hit `429 RATE_LIMITED`, which the UI renders as "Too many requests" with a retry hint. This is the real Worker policy; see BUG-13.

## NOT verified (explicit)

- Cloudflare staging deploy (no credentials); real Cloudflare `ASSETS`/edge caching, `/p/:proof_id`, `/robots.txt`, CSP headers live.
- Email provider flows: request-code, OTP login, resend, magic link.
- `/hq` visual/runtime audit (unchanged; only existing automated protection checks were run).
- CLI binary execution against staging (only its HTTP endpoints: device start/approve/poll/revoke, sync signatures covered by existing tests).
