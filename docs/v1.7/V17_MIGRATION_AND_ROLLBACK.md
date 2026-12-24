# V1.7 migration and rollback

Date: 2026-12-23

## Schema changes in this worktree

None. No new table, column or index was added in V1.7. `usage_ledger` already exists in `cloudflare_app/schema.sql` and is created by the Worker cold-start schema pass; pack status and archive columns (`status`, `archived_at`, `archived_by`, `archive_reason`) already exist in `schema.sql` and the Worker ALTER TABLE list. New features reuse existing columns:

- `usage_ledger.meta_json` stores the adjustment baseline snapshot.
- `country_packs.status` uses `draft`, `active` and `archived`; archived metadata columns are reused.
- `events` stores new admin event kinds and meta fields.
- No production D1 migration is required for these code paths beyond an existing deployment already at schema level with `usage_ledger` and pack status columns.

## Worker, frontend and client deploy notes

- `cloudflare_app/src/worker.js` changed. `cloudflare_app/src/audit_engine.js` exports `INDUSTRY_KEYWORDS`. `cloudflare_app/src/html_assets.js` regenerated from `cloudflare_app/public/hq.html`.
- Frontend rebuilt. Current asset hashes in `cloudflare_app/public/assets/`: `site-CfGwV_D8.js`, `workspace-CWdzk1lv.js`, `app-BpSu6AD7.js`, `app-0rkP0KUC.css`. `cloudflare_app/public/index.html` points to the current hashed bundles.
- `cloudflare_app/public/hq.html` changed (7 new tabs, config metadata, pack draft and activate, usage adjustment, data operations).
- Client changes: `client_v7_1/rentasweep_tui/cli.py`, `ingest.py`, `demo.py` and `client_v7_1/auth_gatekeeper.py`; backward compatible with older Workers except new commands require matching server endpoints when not in demo mode.
- New tools: `tools/verify_v17_staging.mjs`, `tools/verify_email_live.mjs`, `tools/benchmark_scraping.mjs`; `tools/verify_v14_staging.mjs` pack payload updated; `tools/dev_server.mjs` routes updated.

## Staging procedure (not yet run; requires owner approval and credentials)

1. Confirm the staging Cloudflare account, Worker name and staging D1 id in `cloudflare_app/wrangler.staging.toml`. Replace placeholders outside version control if needed.
2. Export staging D1 before change: `wrangler d1 export <staging-db> --remote --config cloudflare_app/wrangler.staging.toml --output staging-backup.sql`.
3. Confirm `usage_ledger` and pack status columns exist in staging. No new V1.7 migration is needed; apply `schema.sql` only if the staging database is missing existing tables or columns. Test the schema pass on staging first.
4. Deploy the staging Worker: `wrangler deploy --config cloudflare_app/wrangler.staging.toml`.
5. Set staging vars and secrets with `wrangler secret put`, never in files. Keep proposed caps at 0. Do not enable `ENFORCE_LEGACY_CONSUME_SIGNATURE` until CLI fleet uses signed requests.
6. Run the staging checks with secrets only in the shell:
   - `STAGING_URL=... ADMIN_SECRET=... SESSION_HMAC_SECRET=... node tools/verify_v17_staging.mjs --out /tmp/v17_staging.json`
   - `STAGING_URL=... ADMIN_SECRET=... SESSION_HMAC_SECRET=... node tools/verify_v14_staging.mjs`
   - `STAGING_URL=... ADMIN_SECRET=... SESSION_HMAC_SECRET=... node tools/verify_v14_load.mjs`
7. Run one live provider benchmark and one real email test after keys and spend cap are approved. Export production packs to staging and review before accuracy checks.
8. Repeat the browser walkthrough on staging, including signed-in `/` redirect, `/refund`, `/cookies`, `/hq` owner gate and all tabs.
9. Test rollback on staging: redeploy the previous Worker version with `wrangler rollback` or previous bundle and confirm sessions, leads and usage are intact.

## Rollback

- Worker: `wrangler rollback --config cloudflare_app/wrangler.staging.toml` or deploy the previous bundle. No schema rollback is needed; new ledger rows and pack draft status values are valid existing-schema rows.
- If old Worker code is restored, it ignores `admin_adjustment` rows and pack `draft` status (old `allPacks` may treat draft as active if it does not filter status; confirm old bundle behaviour before rollback or archive draft rows). Prefer archiving test drafts before rollback.
- Frontend: restore the previous `cloudflare_app/public/index.html` and site assets from version control or the previous archive. `/refund` and `/cookies` fall back to 404 on old code, which is acceptable during rollback.
- HQ: restore previous `hq.html` and `html_assets.js` together with the previous Worker, because new tabs call new admin endpoints that do not exist on the old Worker.
- Client: reinstall the previous release or revert the changed client files. `request_id` and signatures are additive; old Workers ignore the signature field or reject it only if sent to a handler that does not verify it. New CLI commands against old Workers fail clearly; demo mode still works offline.
- Data: adjustment and ledger rows remain valid. If an adjustment must be reversed, use `usage/adjust` with the opposite quantity and a new reason and request id, or restore the D1 backup if the backup was taken before the change. Reconciliation shows drift after any rollback; run `GET /api/admin/usage/reconcile?mismatch=1` and correct with an audited adjustment.
- Backup deletion cannot be undone by the Worker. Follow `V17_DATA_OPERATIONS_RUNBOOK.md`; restore from the pre-change export if needed.

## Production

No production migration, deploy, secret change or quota change was performed or is authorized by this report. Production work needs explicit owner approval. Before any production rollout: close gates G6, G7, G10, G11 and G12, run the full staging sequence, complete owner approvals, and take a fresh production D1 export with a recorded restore test.
