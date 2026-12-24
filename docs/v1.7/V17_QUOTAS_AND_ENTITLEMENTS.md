# V1.7 quotas and entitlements

Date: 2026-12-23
Rule: no commercial value was changed in this work. Proposed caps stay off. No live commercial quota change was made.

## Live defaults

- FREE: daily lead cap from `FREE_DAILY_CAP` (default 15), bonus unlocks added.
- PRO: monthly allowance from `PRO_MONTHLY_CAP` (runtime default 1500), GOD-TIER limit 30.
- AGENCY: fair-use via `AGENCY_FAIR_USE_CAP` (0 means off), GOD-TIER limit 200.
- OWNER: unlimited.
- Proposed and still disabled: `FREE_MONTHLY_CAP=0`, `FREE_BURST_LIMIT=0`, `PRO_BURST_LIMIT=0`, `AGENCY_FAIR_USE_CAP=0`. `PRO_MONTHLY_CAP` remains at its current value. No V1.4 proposal (FREE 300 per month, 15 per rolling 12 hours, PRO 3000, AGENCY 200 fair use) was applied.

## Charging event

One accepted unique lead for the account that is new to the workspace. Quantity is 1 on new lead acceptance, score-and-filter and manual add.

Not charged: duplicate save, DNC-suppressed submission, invalid input, plan preview, discovery job run before saving, provider failure with no accepted lead, replay with the same signed nonce or request id, admin adjustment rows in consumption sums.

## Ledger

Table `usage_ledger`: user_id, branch_id, event_type, meter, quantity, lead_id, job_id, idempotency_key, meta_json, created_at. Unique index on idempotency_key.

Keys in use:

- `lead_accept:<user_id>:<place_hash>` for manual add.
- `score_accept:<user_id>:<sha256(lead identity)[:32]>` for `/api/score-and-filter`.
- `legacy_consume:<user_id>:<sha256(request_id)[:32]>` for legacy `consume_quota`.
- `admin_adjust:<user_id>:<sha256(request_id or random)[:32]>` for audited owner adjustments, stored with `event_type='admin_adjustment'`.

Each path writes the ledger before moving the user counters. When the ledger table is missing on an old deployment, the code falls back to counters and reports `available:false` from the ledger helper. No silent reset exists.

## Reconciliation and adjustment (new in V1.7)

- `GET /api/admin/usage` and `GET /api/admin/usage/reconcile` return the UTC month and day, ledger availability, totals (counter and ledger daily and monthly, matched, mismatch) and per-user rows. Filters: `user_id`, `email`, `q`, `limit` (1 to 500), `mismatch=1`.
- Each user row compares admission counters (`daily_used`, `monthly_used`) with ledger sums excluding `admin_adjustment` rows.
- A mismatch means historical rows predate ledger writes or a direct database edit happened. Use an audited adjustment to correct drift.
- Adjustment semantics: an `admin_adjustment` row stores a baseline snapshot in `meta_json` (`counter_daily`, `counter_monthly`, `ledger_daily`, `ledger_monthly`, `at`). Expected counter = baseline counter + (current ledger excluding adjustment rows - baseline ledger). Daily baseline applies only if the adjustment happened on the same UTC day. Therefore removing a charge with a -1 adjustment leaves the account matched instead of creating a new artificial mismatch.
- `usage/adjust` requires non-zero whole quantity between -1000000 and 1000000 and reason of at least 3 characters; optional `request_id` up to 120 characters gives idempotency (`duplicate:true` on repeat). Counters clamp at zero; baseline is captured after the counter move; `admin_usage_adjust` event records before and after values, reason, quantity, idempotency key and request id.
- Adjustment rows are excluded from all consumption SUM queries (burst window, agency monthly fair use, ledger totals), so an adjustment does not consume allowance.

## Limit windows

- Daily window: UTC date. Resets on the first request of a new UTC day.
- Monthly window: UTC calendar month. Resets on the first request of a new UTC month.
- Burst window: rolling `BURST_WINDOW_HOURS` (default 12) computed from ledger rows when `FREE_BURST_LIMIT` or `PRO_BURST_LIMIT` is above zero.
- Over-limit responses: `QUOTA_EXCEEDED` 403, `BURST_LIMIT` 429 with retry_after, or `TIER_LOCKED` style redaction on the score path. The message states when access returns when known.

## Legacy path hardening (new in V1.7)

- `consume_quota` verifies HMAC-SHA256 when `signature` is present, enforces a 15 minute timestamp window and limits to 30 calls per minute per IP.
- `ENFORCE_LEGACY_CONSUME_SIGNATURE=true` rejects unsigned calls with 401 `SIGNATURE_REQUIRED`; default remains off for backward compatibility with old CLI builds. Legacy `auth_gatekeeper.consume_quota` signs when a secret is available and always sends `request_id`.
- Owner decision: enable strict mode after the CLI fleet is upgraded, or retire the legacy action in Phase 1.1.

## Remaining risk

Two authorities still exist by design: admission counters (`daily_used`, `monthly_used`) and ledger sums. New writes keep them aligned in normal operation; reconciliation and audited adjustment now expose and correct drift. Collapsing to one authority is Phase 1.1 backlog. Before enabling commercial caps, run `GET /api/admin/usage/reconcile?mismatch=1` on the target deployment and correct all mismatches with audited adjustments.

## GOD-TIER

Existing qualification is rule-based from lead evidence and tier. The plan allowance is enforced by `godLimitFor`. A full explanation UI with reasons, confidence and rule version is partial and should be completed before selling the feature as explainable.

## Completion update (2026-12-23)

The single quota authority is the guarded `users` daily and monthly counter shared by web and CLI. `usage_ledger` is the idempotent audit and reconciliation record, not a second admission path. v18 proves a parallel one-lead race has one success and one 403, a denied request charges nothing, and replaying the winning request id charges zero.
