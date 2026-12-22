# Pass 5 Owner HQ and Security Report

## Access model
- Owner is a distinct role represented by the `OWNER` plan and owner checks, not a customer subscription entitlement. Owner operations work without any customer plan purchase.
- Owner provisioning is server-controlled through the protected admin route with the deployment `ADMIN_SECRET` (`/api/admin/users/provision`) or equivalent trusted bootstrap flow. Customer signup ignores `plan`, `role`, `is_admin` and override fields in the request body.
- `/hq` cloaks for anonymous and customer sessions with the branded 404. `/api/admin/*` independently enforces authorization; hidden navigation is not treated as security.
- Owner vault unlock: `POST /api/admin/unlock` sets an admin session cookie for the OWNER session; `/api/admin/lock` clears it. Unlock is rate limited and failures are logged in the audit feed (`admin_auth_failed`).
- Owner sessions for `/hq` require an authenticated OWNER session plus a valid admin vault cookie for admin calls, or the admin secret header on trusted server-side/provisioning calls.

## HQ modules present
| Module | Status in Pass 5 |
| --- | --- |
| Overview | Extended: users, plans, leads, devices, pending payments/upgrades, audit feed preview, plus new `jobs`, `failed_jobs`, `providers`, `rules_version` in the API response. |
| Users / Accounts | Existing account lookup, plan/role state, suspend/reactivate, device/session controls, audit trail (preserved). |
| Triage | Existing upgrade/payment/DNC triage actions (preserved). |
| Config / Feature flags | Existing real runtime configuration overrides via server config; no frontend-only flags. |
| Ops | Existing branches summary and operational controls (preserved). |
| Jobs | New: list by status (completed, failed, queued, running), provider used, counts, error summary, provider attempts, detail sheet with candidates. |
| Rules | New: read-only audit registry v8.0.0, rule metadata, six industry families, provider status and secret presence booleans. |
| Diagnostics | New: version, rules version, users, leads, runtime flags, job counts by status, latest failure, and database reports (plans, accounts, bands, jobs, payments, upgrade requests, provider usage). |

## Honest boundaries
- Rules and country packs are not editable from HQ because no safe preview/approval/rollback store exists in this build. The UI states this explicitly instead of rendering inert controls.
- Provider test workflows beyond existing configuration/status were not added; no unapproved provider was introduced.
- Cost reporting is limited to data the database actually has; no fabricated cost or growth metrics.
- Audit feed records privileged actions from the existing admin audit table; the new read-only endpoints do not mutate state.

## Security controls and tests
- `tests/test_pass5.mjs`: anonymous, normal customer session and wrong admin secret are rejected on owner endpoints; a customer cannot provision an owner account; provisioning with a wrong secret is rejected; rules endpoint is read-only; diagnostics exposes secret presence booleans but not secret values; job list/detail and reports return real database data; missing job returns 404; HQ cloaking returns 404.
- Existing `tests/test_staging_security.mjs` (39 checks) and `tests/test_worker_e2e.mjs` (394 checks) cover owner unlock/lock, cloaking, CSRF, rate limits, session handling, device approval/revocation and other auth paths; both passed after Pass 5 changes.
- Browser check on the local dev server: OWNER magic-link login, `/hq` unlock through the form, and Jobs, Rules, Diagnostics tabs loaded real API data. This was local SQLite/Node, not Cloudflare staging.

## Not verified
- Real Cloudflare staging OWNER `/hq` walk-through, real D1 admin sessions and Cloudflare Access/DNS behavior are NOT VERIFIED (no credentials).
- Owner bootstrap against a real deployment remains an owner action; see `PASS5_OWNER_ACTIONS.md`.
