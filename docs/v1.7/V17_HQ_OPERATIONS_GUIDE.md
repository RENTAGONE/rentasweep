# V1.7 Owner HQ operations guide

Date: 2026-12-23
Route: `/hq` (alias `/admin` redirects to `/hq`). Access: authenticated OWNER plan with a valid session cookie; the console then asks for the admin secret in the gate (not stored). Anonymous and non-owner requests get a cloaked 404. Route cloaking is not the authorization; every `/api/admin/*` request also checks the admin secret and account state, and the console checks OWNER.

## Tabs and real data (15 tabs)

| Tab | Contents and actions | Safety |
| --- | --- | --- |
| Overview | Service health from D1 and config, user and lead counts, recent audit events and jobs | Read-only |
| Users | Search and filter by plan or status, inspect user, provision user, mint OTP or magic link, rotate sessions, reset devices, kick device, suspend or reactivate | Sensitive actions confirm and write audit events; invalid email rejected 400 before any row |
| Triage | Pending upgrade requests and payment evidence from D1, approve or reject with admin note, provision user | Approval changes plan and writes an event |
| Config | Categorized runtime settings with type, default, allowed range, safe-in-staging and owner-approval metadata; secrets masked | Range validated server side; save writes event; restart or redeploy requirement shown |
| Ops | Country packs list with status and coverage state; upload; impact preview; activate draft; archive with reason; restore; permanent delete with typed slug confirmation | Upload validates first, saves as draft; only active packs enter sessions and plan guards |
| Jobs | List, filter and inspect a job with partitions, provider attempts, failures and counts | Failed, empty and no-match states are distinct |
| Rules | Read-only registry for audit rules version 9.0.0 with id, version, applies_to, status, evidence requirement, editable:false and lifecycle | No edit toggle; safe editing is Phase 1.1 |
| Diagnostics | Configured vs verified for database, admin secret, session secret, email, Serper, SerpApi and payments | Never spends provider credits or prints secrets |
| Devices | Active, revoked, pending device codes, revoked session markers; kick device with audit event | Read plus revoke |
| Providers | Serper, SerpApi and DuckDuckGo rows with configured, verified, check reason and stored attempt counts; diagnostic checks | Read-only; no live probe |
| Taxonomy | Active audit-industry taxonomy with rules and keywords, version and lifecycle; read-only | No publish or edit control |
| Usage | Month and day, counter vs ledger totals, matched and mismatch counts, per-user rows, refresh, adjust usage form (quantity, reason, optional request id) | Adjustment writes ledger row, baseline, counters and `admin_usage_adjust` event; repeat request id is idempotent |
| Billing | Price labels, manual rails, gateway, payments and upgrade requests from D1 | Read-only; no live billing action |
| Security | Failed admin auth 24h, admin events 24h, suspended users, active and revoked devices, audit event feed | Read-only |
| Data | Row counts for 14 tables, cleanup candidates, retention notes, purge expired, export account data, delete account data | Export strips `api_key_hash`; delete needs exact confirm email and reason, refuses OWNER and branch-with-members, scope note states backups not covered |

## Config metadata

`GET /api/admin/config` returns `schema` rows with key, type, default, allowed, category, label, requires_redeploy, safe_in_staging and owner_approval. `POST /api/admin/config` accepts `{ KEY: value }` or `{ config: { KEY: value } }`. Out-of-range integers return 400 `INVALID_INPUT` with a message such as `invalid value for FREE_MONTHLY_CAP: must be from 0 to 1000000` and nothing is saved. Secret values are masked and never returned.

## Usage adjustment semantics

- `usage` or `usage/reconcile` GET supports `user_id`, `email`, `q`, `limit` (1 to 500) and `mismatch=1`. It returns `month`, `day`, `ledger_available`, totals and per-user rows with counter and ledger daily and monthly values and `matched` boolean.
- Admission counters (`users.daily_used`, `users.monthly_used`) remain the live admission values. `usage_ledger` is the audit and reconciliation record.
- `usage/adjust` POST takes `user_id` or `email`, non-zero whole `quantity` from -1000000 to 1000000, `reason` of at least 3 characters and optional `request_id` up to 120 characters.
- It writes one `admin_adjustment` row with idempotency key `admin_adjust:<user_id>:<sha256(request_id or random)[:32]>`, moves daily and monthly counters with a lower clamp at zero, resets the month if needed, stores a baseline snapshot in the row meta, and returns `duplicate:true` on a repeated request id.
- Baseline reconciliation: expected counter = baseline counter plus ledger activity after the baseline, excluding adjustment rows. The daily baseline applies only when the adjustment happened on the same UTC day. Adjustment rows never count as consumption in burst or agency monthly sums.
- Every non-duplicate adjustment writes `admin_usage_adjust` with before and after counters, reason, quantity, idempotency key and request id.

## Pack lifecycle

1. Upload validates every pack before any write. Invalid slug, name, country, zone or coordinates returns 400 `INVALID_INPUT` with `details` and saves nothing.
2. Valid upload upserts the pack with `status='draft'` and clears archive fields.
3. Pack list shows status, archived metadata, coverage_state and ISO.
4. `packs/activate` validates the stored pack and sets `status='active'`.
5. `packs/archive` needs a reason, keeps the row and sets archived metadata; archived and draft packs are excluded from active sessions and plan guards.
6. `packs/restore` sets active.
7. `packs/delete` permanently deletes only when `confirm_slug` equals slug. Normal operations should use archive.

## Data operations safeguards

- `data-ops/summary` returns counts, cleanup candidates and retention notes. Deletion from D1 is immediate; Cloudflare backups and point-in-time recovery copies are outside Worker control.
- `data-ops/purge-expired` deletes expired or used auth tokens, expired device codes, revoked session markers older than 31 days and old signing nonces, then writes `admin_data_ops_purge`.
- `data-ops/export-user` needs email, returns a bundle of active D1 rows, removes `api_key_hash`, truncates device hashes, writes `admin_data_ops_export`; returns 404 if not found.
- `data-ops/delete-user` needs email, matching `confirm_email` (else 400 `CONFIRM_REQUIRED`) and reason (at least 3 characters). Refuses OWNER (403 `OWNER_PROTECTED`) and a branch owner with other members (409 `BRANCH_HAS_MEMBERS`). Deletes active D1 rows in related tables and writes `admin_data_ops_delete_user` with a scope note. It does not delete backups, provider copies or customer webhook deliveries.
- Follow `V17_DATA_OPERATIONS_RUNBOOK.md` for request intake, execution, evidence and backup retention.

## Audit and safety

Privileged admin actions write to the events table with actor, action, target, timestamp, detail, result and request id where supplied. `logAdminEvent` auto-adds `request_id` and `result` to meta. Admin secret values, password hashes, OTPs, session tokens and provider keys are never exposed in HQ responses. Browser tests forbid literal `x-admin-secret` and `localStorage.setItem` in `hq.html`.

## Known limitations

- Rule editing, taxonomy editing, approval, publish and rollback are not implemented. Do not add a fake toggle. They are Phase 1.1 backlog.
- Config changes that need redeploy are visible but not applied by the Worker.
- Provider health is configured vs verified only. No live probe button exists because diagnostics must not spend credits.
- Security audit feed is read-only with a kind filter; there is no export button.
- Billing tab is read-only; payment approvals stay in Triage.
- Adjustment removes drift but two records (counters and ledger) remain by design; collapsing to one authority is Phase 1.1.
- Browser run recorded two benign console noise classes: `/favicon.ico` 404 on dev server and a pre-gate `/api/admin/config` 403 probe. The console works after unlocking; no page errors occurred.

## Completion update (2026-12-23)

HQ rules display the Part 6.9 read-only fallback assessment and limitation. HQ taxonomy supports lifecycle transitions, impact preview, history and rollback with audit events. Pack lists include provenance, validation and coverage fields. Full config dependency review remains an owner gate.
