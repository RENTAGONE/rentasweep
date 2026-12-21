# Database Rules

## 1. Engine and ownership

- Production and staging use Cloudflare D1. Local tests and local staging use `tests/lib/d1_sqlite.mjs` over `node:sqlite`; results prove Worker SQL behavior with a D1-compatible shim, not Cloudflare D1 production behavior.
- `cloudflare_app/schema.sql` is the canonical schema. `ensureSchema` in Worker applies additive migrations once per isolate. Keep both in sync when adding tables, columns, or indexes.
- No destructive migration (DROP or destructive ALTER) without explicit owner approval and a backup plan.

## 2. Table rules

| Table | Ownership key | Rules |
| --- | --- | --- |
| `users` | `id` | Email unique and lower-case. Plan, role, branch, status, token_version, quota counters, capability overrides, agency profile are authoritative. |
| `devices` | `user_id` | Device hash unique; revocation is `revoked_at`; device cap counts active rows. |
| `leads` | `user_id` (+ `branch_id` scope for members) | Unique `(user_id, place_hash)`. Every read/update/delete filters by owner except admin. Pipeline status enum must stay in sync with Worker. |
| `dnc_list` | `user_id` | Dedupe by domain or phone per user. Delete filters by `user_id` and id list. |
| `auth_tokens` | `user_id`, `email` | Store hashes only; single-use `used_at`; expire after 15 minutes. Never store raw OTP or magic token. |
| `device_codes` | `approved_user_id` | Short-lived pairing rows; delete after issue or expiry. |
| `sessions` | `nonce` | Holds signed-session nonces and reserved `revoked_session:<hash>` rows. CLI replay cleanup removes old non-revoked rows; revocation rows stay for 31 days. |
| `upgrade_requests`, `payments` | `user_id` | Status transitions only through validated routes/admin. Unique payment `(provider, trx_id)` prevents duplicate submission. |
| `country_packs` | `slug` | Real pack data is server-side; client ships remote-only stub only. |
| `events`, `meta` | operator | `meta` holds runtime config override JSON; admin-only writes. |

## 3. Query rules

- Use indexed columns for hot paths: lead list by `(user_id, branch_id, pipeline_status, pitched_at)`, friction, sync time, proof ID, follow-up; DNC by scope; devices by user; auth tokens by email and expiry.
- Use bound parameters for all values. Never interpolate request data into SQL. Dynamic placeholders are allowed only for `IN (?, ?, ...)` from a validated integer list.
- Limit list routes (leads max 200 per page, DNC max 200, exports max 2000, bulk max 100 ids, sync max 100 leads).
- Partial updates must read existing record and update only provided fields. Use `changes` for affected-row counts.
- Return counts from real changed rows. Never report requested rows as changed.
- JSON columns (`defect_flags_json`, `payload_json`, `channels_json`, `feature_overrides_json`, `default_channels_json`) are text in D1. Parsers must tolerate malformed or empty strings.

## 4. Integrity and privacy

- Tenant isolation is a Level 0 rule: no cross-account read, update, delete, export, Proof Card leak, or DNC leak.
- Keep public synthetic fixtures clearly marked `.invalid` or `@rentagone.test`. Never seed or test against production data.
- Database files (`*.sqlite`, `*.db`), logs, account files, and secrets are gitignored and excluded from source archives.
- Backups or exports of D1 must never be placed in the repository.

## 5. Migration procedure

1. Add additive DDL to `schema.sql` and matching idempotent DDL to `ensureSchema` when needed.
2. Add or update tests covering fresh schema and Worker route behavior.
3. Mark the migration as requiring Cloudflare staging execution; do not run against production without approval.
4. Document rollback: additive columns and tables are backward-compatible; application rollback is a Worker deploy rollback.
