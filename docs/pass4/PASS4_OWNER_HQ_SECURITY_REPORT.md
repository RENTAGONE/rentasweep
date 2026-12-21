# Pass 4 Owner HQ Security Report

Date: 2026-12-20. Scope: `/hq`, `/hq.html`, `/admin`, `/admin.html`, `/api/admin/*`, `/api/admin/unlock`, `/api/admin/lock`, and related session behavior. Pass 4 made no change to `/hq` page source or admin handlers. Pass 3 fixes are preserved and re-verified by the existing suites.

## 1. Contract verified in source

| Control | Behavior | Source |
| --- | --- | --- |
| Cloaking | Anonymous and non-owner `GET` and `HEAD` for `/hq`, `/hq.html`, `/admin`, `/admin.html` return the cloaked 404 response | `cloudflare_app/src/worker.js` path cloak check covers GET and HEAD |
| Owner page | Only an OWNER session gets the HQ HTML with security headers | `handleFetch` HQ branch |
| Unlock | `POST /api/admin/unlock` requires an OWNER session, `ADMIN_SECRET`, and sets an admin vault cookie in addition to the session cookie | `handleAdminUnlock` |
| Admin cookie attributes | `rs_admin_session` is `HttpOnly`, `SameSite=Strict`, path scoped, expiry bound | `handleAdminUnlock` |
| Lock | `POST /api/admin/lock` increments the vault epoch and clears the admin cookie | `handleAdminLock` |
| Old cookie replay | Replay of the admin cookie after lock or session change fails; vault cookie without session fails | `adminGuard`, `sessionUserDetailed` |
| Direct API access | `/api/admin/*` requires the admin header or both the OWNER session and a valid admin vault cookie | `adminGuard` |
| Failed attempts | Failed unlock attempts are recorded; repeated failures lock the IP with `429 ADMIN_LOCKED` | `recordAdminFailure`, `handleAdminUnlock` |
| Secret exposure | Owner secret is never returned in responses, bundles, or public config | source review, tests |
| Rate limit | `/api/admin/*` shares the 10/min per-IP outer limiter; unlock failures have their own lockout | `handleFetch`, `handleAdminUnlock` |

## 2. Tests preserved and re-run

| Suite | Checks | What it covers | Result |
| --- | --- | --- | --- |
| `tests/test_worker_e2e.mjs` | 399 total (HQ subset) | Anonymous/non-owner GET and HEAD 404, owner GET 200, wrong secret 403, FREE unlock 403, vault cookie alone 403, both cookies 200, lock, replay 403, cookie attributes, CSP and frame headers | PASS |
| `tests/test_staging_security.mjs` | 39 total | Staging security checks including admin guard and token behavior | PASS |
| `tests/test_remediation.mjs` | 40 total | Admin/payment related regressions retained | PASS |
| `tests/test_pass4.mjs` | 51 total | New discovery/provider routes do not bypass session/hold/CSRF rules; admin suite unchanged and still passes | PASS |
| Browser probe (local staging, Chromium headless) | Pass 3 53 checks + Pass 4 23 checks | Pass 3: anonymous `/hq` cloaked 404, OWNER unlock, admin cookie `HttpOnly`/`SameSite=Strict`, lock. Pass 4 probe focused on Discovery/Connections and did not repeat the HQ flow | PASS for Pass 3 evidence; HQ flow not re-run in Pass 4 browser probe |
| `tools/verify_staging.mjs` | 21/21 | Seeded local staging includes owner and cloaked checks | PASS |

## 3. Pass 4 discovery security review

- Discovery routes require a browser session. Hold accounts get `403 ACCOUNT_ON_HOLD`. Pending/suspended users cannot obtain a session from `sessionUser`.
- `POST /api/discovery/jobs` is subject to the global CSRF check for cookie-authenticated writes.
- Job reads filter by `user_id = session user`; another user receives `404 NOT_FOUND` (tested).
- Discovery creation is limited to 10 requests/minute/IP (`429 RATE_LIMITED`, `retry_after: 60`, tested).
- Provider keys stay in Worker environment secrets. No key value appears in `/api/providers`, job payloads, results, or error text (tested).
- Candidate websites pass through `validatePublicUrl` and `fetchWithSsrfGuard` via `auditExternal`. Metadata/loopback URLs are marked `blocked` with no score and no fetch (tested with `169.254.169.254`).
- Job payload and results are bounded: location, category and country are cleaned and length-limited; limit is clamped to 1-10; results are capped; HTML is not stored in job results.
- No new admin or HQ function was added.

## 4. Limits

- Cloudflare edge behavior, real secret injection, and manual OWNER `/hq` walkthrough on Cloudflare staging are NOT-VERIFIED (no credentials).
- Admin lockout state is in-memory per isolate and is not durable across isolates.
- The admin vault cookie epoch is in-memory; a cold start invalidates old admin cookies and requires unlock again. This is the existing safe behavior.
- Discovery job state is synchronous in the current implementation; no cancellation endpoint exists.

## Final delivery addendum

- `/hq` page source and admin handlers were not changed by the canonical migration. `hq.html` stays in `cloudflare_app/public/` and is inlined by the Worker through regenerated `html_assets.js` (`hqHtml`, `notFoundHtml`, `staticAssets`). Legacy pages moved out of `public/` do not affect `/hq`.
- Final reruns from extracted archive: `tests/test_worker_e2e.mjs` 394/394 (including HQ cloak/unlock/lock/replay and canonical redirect checks); `tests/test_staging_security.mjs` 39/39; `tests/test_remediation.mjs` 40/40; `tests/test_pass4.mjs` 51/51; `tools/verify_staging.mjs` 21/21 (owner/HQ checks retained).
- Retired `/next*` and old `*.html` paths now return the branded 404 before the HQ branch; `/hq`, `/hq.html`, `/admin`, `/admin.html` keep cloak/owner logic unchanged (finalization 2026-12-21). `tests/test_frontend_integration.mjs` 57/57 confirms `/hq` checks remain and static assets are served.
- Cloudflare edge behavior and manual OWNER `/hq` walkthrough on staging remain NOT-VERIFIED (no credentials); see `PASS4_OWNER_ACTIONS.md`.
