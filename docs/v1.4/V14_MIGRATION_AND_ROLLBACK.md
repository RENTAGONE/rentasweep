# V1.4 migration, security and rollback

## Migration
- All schema changes are additive: one new table and four new columns on `country_packs`.
- `schema.sql` contains the fresh-install definition. The Worker `ensureSchema` pass adds missing columns via `SCHEMA_ALTERS` and creates the ledger table in `SCHEMA_STATEMENTS` on cold start.
- No row is rewritten, no column is dropped, no data is deleted by the migration.
- Verified on 2026-12-23: `schema.sql` applied cleanly on a fresh local workerd D1 database with `wrangler d1 execute ... --local --file=./schema.sql`. Tables `usage_ledger`, `devices`, `dnc_list`, `jobs`, `users` and `country_packs` were present; `country_packs` had the new archive columns.
- Before a production deploy, the owner should take a D1 export and may apply `schema.sql` manually (`wrangler d1 execute <db> --remote --file=./schema.sql`). Applying it is safe to repeat.
- Remote D1 migration was NOT run: no Cloudflare credentials or remote database exist in this workspace.

## Rollback
- Code rollback: deploy the previous Worker bundle and frontend assets. The added columns and `usage_ledger` rows are ignored by older code, so no database rollback is needed.
- Pack archive is reversible via `POST /api/admin/packs/restore` (HQ Restore button); no row is removed by archive. Verified locally in browser and on local workerd D1: archive with reason produced 0 active / 1 archived, restore produced 1 active / 0 archived.
- Runtime config changes take effect immediately through the config cache; set the new keys back to 0 to stop enforcing monthly or rolling caps. In verification, `PRO_MONTHLY_CAP` was saved 1500 -> 1501 -> 1500 with 200 responses; after restore no cap override remained and the proposal keys stayed 0 (not enforced).
- Ledger rows are billing evidence. Do not delete them casually.
- The old Worker bundle does not read the new `country_packs` archive columns; it will treat archived rows as ordinary rows if rolled back. If a pack was archived before a rollback, restore it first or accept that the old bundle will list it again.

## Verification evidence
- Fresh local D1 schema apply: exit 0.
- `tools/verify_v14_staging.mjs` against local workerd + D1: 39 passed, 0 failed.
- `tools/verify_v14_load.mjs` against local workerd + D1: 13 passed, 0 failed.
- `tools/verify_v14_load.mjs` and staging check do not run against production and refuse to run without explicit environment variables.

## Security notes
- No auth, session, OTP, device approval, tenant isolation or HQ check was weakened.
- Device polling is rate limited separately at 120/min per IP; start remains 10/min, approve and revoke 20/min. Measured in local workerd: 10 start allowed then 429; 130 concurrent polls gave 120 allowed and 10 limited; window recovery after 61 s returned 200.
- DNC is enforced on add-manual, export and webhook push, not only discovery and sync. Cross-tenant DNC isolation verified live.
- Permanent pack delete still exists for OWNER/admin but requires `confirm_slug` equal to the slug and logs an audit event; unconfirmed delete returns 400 `CONFIRM_REQUIRED` and the HQ UI sends no request when the typed slug does not match.
- Secret values are never returned by diagnostics; checks show configured and verified separately. Verified on local workerd: response did not contain admin or session secret values.
- Tenant isolation checked live: second tenant could not list, read by id, export or list jobs of the first tenant; cross-tenant job detail returned 404/403.
- SSRF: add-manual with a loopback admin URL returned 400 "URL is not allowed" in 30 ms.
- Proposal limits are not live until an authorized owner saves them in HQ config. They were not enabled during verification.

## Local-only verification secrets
The local workerd run used temporary CLI `--var` values for `SESSION_HMAC_SECRET` and `ADMIN_SECRET`. They were not written to any file in the repo and are not production secrets.
