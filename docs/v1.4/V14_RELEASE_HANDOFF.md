# V1.4 release handoff

Date: 2026-12-23. This is a source handoff of the uncommitted V1.4 worktree. Nothing was committed, pushed, deployed or migrated in production.

## What is in this handoff
- V1.4 implementation slice plus four verification fixes (DNC error copy, HQ rule version, diagnostics notes, invalid provision email).
- Final regression results, browser visual results, local workerd + D1 staging checks, load measurements and updated docs.
- Reproducible verification tools in `tools/`.
- Build outputs already regenerated in `cloudflare_app/public` and `cloudflare_app/src/html_assets.js`.

## Prerequisites
- Node.js 22 or newer (tests use `node:sqlite`).
- Python 3 with the CLI test dependencies already used by the repo.
- npm for the frontend.
- Optional for local Worker/D1 staging: network access for `npx wrangler@4.177.0`; no Cloudflare account is needed for `--local`.
- No production secrets are in this handoff.

## Exact build commands
Run from the repository root:

```sh
cd frontend
npm ci            # or npm install if the lockfile is already satisfied
npm test
npm run build
cd ..
python3 tools/build_html_assets.py
```

Expected build outputs:
- `cloudflare_app/public/index.html`
- `cloudflare_app/public/assets/app-0rkP0KUC.css`
- `cloudflare_app/public/assets/app-QMd0WHen.js`
- `cloudflare_app/public/assets/site-Dm45NuWY.js`
- `cloudflare_app/public/assets/workspace-DMWVSb7c.js`
- regenerated `cloudflare_app/src/html_assets.js`

Hashed asset names change on each rebuild; rebuild instead of editing the old hashed files.

## Exact test commands
Run from the repository root:

```sh
node tests/test_worker.mjs
node tests/test_html_audit.mjs
node tests/test_worker_e2e.mjs
node tests/test_pass4.mjs
node tests/test_pass5.mjs
node tests/test_remediation.mjs
node tests/test_staging_security.mjs
node tests/test_frontend_integration.mjs
node tests/test_v14.mjs
python3 -m unittest discover -s tests -p 'test_v7_1.py'
python3 -m unittest discover -s client_v7_1/tests -p 'test_rentasweep_tui.py'
sh -n install.sh
```

Final observed results: 10, 16, 395, 51, 79, 40, 39, 70, 57, 61, 80 passed; all exit 0; frontend 26 passed and 0 failed; build exit 0; installer syntax exit 0.

## Optional local Worker + D1 staging verification
These commands start a local workerd Worker with local D1, apply the schema, and run the staging and load harnesses. Use local-only throwaway secrets. Paths under `/tmp` keep runtime files out of the repo.

```sh
# terminal 1: from cloudflare_app, apply schema to fresh local D1
cd cloudflare_app
npx --yes wrangler@4.177.0 d1 execute rentasweep-staging --local --persist-to /tmp/v14_wrangler_state --config wrangler.staging.toml --file=./schema.sql

# terminal 1: start local staging Worker
npx --yes wrangler@4.177.0 dev --config wrangler.staging.toml --port 8790 --ip 127.0.0.1 --local --persist-to /tmp/v14_wrangler_state \
  --var SESSION_HMAC_SECRET:local-only-session-secret \
  --var ADMIN_SECRET:local-only-admin-secret \
  --var PUBLIC_ORIGIN:http://127.0.0.1:8790 \
  --var EMAIL_AUTH_ENABLED:false --var PAYMENTS_ENABLED:true --var PUBLIC_SIGNUP_ENABLED:true

# terminal 2: from repo root
STAGING_URL=http://127.0.0.1:8790 ADMIN_SECRET=local-only-admin-secret SESSION_HMAC_SECRET=local-only-session-secret node tools/verify_v14_staging.mjs
STAGING_URL=http://127.0.0.1:8790 ADMIN_SECRET=local-only-admin-secret SESSION_HMAC_SECRET=local-only-session-secret node tools/verify_v14_load.mjs
```

Set `LOAD_SKIP_WAIT=1` to skip the 61 second rate-limit window recovery wait. For a real staging URL, replace the URL and secrets with staging-only values. Do not point these harnesses at production.

Final observed results: staging harness 39 passed, 0 failed; load harness 13 passed, 0 failed. Load numbers and conditions are in `V14_TEST_REPORT.md`.

## Optional browser verification (already performed)
The browser pass used local `tools/dev_server.mjs` with a seeded SQLite fixture and headless Chromium at 1440x900 and 390x844. Runtime screenshots and SQLite files were kept outside the repository and are not shipped. The written results and fixed defects are in `V14_TEST_REPORT.md` and `V14_AUDIT_AND_DEFECT_REGISTER.md`.

## File manifest

### Changed implementation files
| Path | Role |
| --- | --- |
| `cloudflare_app/src/worker.js` | Rate buckets, ledger and usage, DNC, discovery v1, pack archive, diagnostics, provision email validation |
| `cloudflare_app/src/audit_engine.js` | Audit rules v9.0.0, archetype applicability, evidence and honest copy |
| `cloudflare_app/schema.sql` | Additive `usage_ledger` and pack archive columns |
| `cloudflare_app/public/hq.html` | HQ config, packs, jobs, rules, diagnostics and error fixes |
| `cloudflare_app/src/html_assets.js` | Regenerated embedded HQ asset |
| `cloudflare_app/public/index.html` | Rebuilt frontend entry |
| `cloudflare_app/public/assets/app-0rkP0KUC.css` | Rebuilt CSS |
| `cloudflare_app/public/assets/app-QMd0WHen.js` | Rebuilt app bundle |
| `cloudflare_app/public/assets/site-Dm45NuWY.js` | Rebuilt public site bundle |
| `cloudflare_app/public/assets/workspace-DMWVSb7c.js` | Rebuilt workspace bundle |
| `frontend/src/api/types.ts` | Usage, plan preview and discovery types |
| `frontend/src/api/endpoints.ts` | Plan preview, usage and discovery endpoints |
| `frontend/src/features/app/Discovery.tsx` | Multi-dimension composer, preview, run and save states |
| `frontend/src/features/app/Audits.tsx` | Responsive audit cards and scope note |
| `frontend/src/features/app/Leads.tsx` | Add lead optional details disclosure |
| `frontend/src/features/app/Account.tsx` | Usage display from `/api/usage` |
| `frontend/src/features/site/Pages.tsx` | Responsive pricing plan cards |
| `frontend/src/lib/contact.ts` | Mobile/WhatsApp label separation |
| `frontend/src/lib/errors.ts` | Specific DNC error title and message |
| `frontend/src/styles/app.css` | Plan and audit card styles |
| `client_v7_1/rentasweep_tui/cli.py` | Demo pairing skip, status limits, offline message |
| `client_v7_1/rentasweep_tui/session.py` | Session summary limit fields |
| `client_v7_1/rentasweep_tui/geo.py` | Coordinate place name and raw input |
| `client_v7_1/rentasweep_tui/wizard.py` | Repeat command and READY output |

### Tests and verification tools
| Path | Role |
| --- | --- |
| `tests/test_v14.mjs` | New V1.4 suite, 57 checks, including final verification fixes |
| `tests/test_pass5.mjs` | Rules version 9.0.0 assertion |
| `tests/test_worker_e2e.mjs` | Unconfirmed pack delete then confirmed delete contract |
| `frontend/tests/lib.test.ts` | Contact label and DNC error tests |
| `client_v7_1/tests/test_rentasweep_tui.py` | CLI/TUI V1.4 fixes |
| `tools/verify_v14_staging.mjs` | New 39-check staging integration harness |
| `tools/verify_v14_load.mjs` | New 13-check load and reliability harness |

### Documentation
| Path | Role |
| --- | --- |
| `docs/v1.4/V14_TEST_REPORT.md` | Final verified results and PASS/FAIL/NOT TESTED table |
| `docs/v1.4/V14_AUDIT_AND_DEFECT_REGISTER.md` | Defect register D1-D17 and unproven items |
| `docs/v1.4/V14_MIGRATION_AND_ROLLBACK.md` | Additive migration, rollback and security evidence |
| `docs/v1.4/V14_KNOWN_LIMITATIONS.md` | Blockers vs accepted limitations |
| `docs/v1.4/V14_OWNER_ACTIONS_AND_APPROVALS.md` | Owner decisions and approvals |
| `docs/v1.4/V14_CONTINUATION_PLAN.md` | Remaining staging and follow-up steps |
| `docs/v1.4/V14_CHANGES_AND_FILES.md` | Grouped change summary |
| `docs/v1.4/V14_RELEASE_HANDOFF.md` | This handoff, manifest and commands |
| `docs/TASK_TRACKER.md` | V1.4 final verification section |

## Release readiness summary
- Ready for owner review and a controlled staging rollout.
- NOT ready for unrestricted production release until the blockers in `V14_KNOWN_LIMITATIONS.md` close: remote Cloudflare staging deploy and D1 migration, controlled live provider test, production pack review, and real email delivery test if email auth is enabled.
- If the owner enables the proposed monthly/rolling caps, legacy CLI ledger wiring must be completed first.
- No commit or push was made. Review and commit when approved.
