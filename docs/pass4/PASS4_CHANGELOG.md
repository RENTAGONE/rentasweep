# Pass 4 Changelog

## 2026-12-21 - Finalization: legacy frontend removed (final clean archive)

Status: **COMPLETED LOCALLY. Ready for owner testing. NOT DEPLOYED.** Source started from `rentasweep-v1.1.2-pass4-final.zip` (SHA-256 `9d49e553a94ad2aa894a1d4125d535c22f15ce3dfaa28a8986531b1570b43495`), verified before edits.

### Removed

- `legacy_frontend/` entirely (all old HTML pages and assets plus its README).
- `cloudflare_app/public/lists.js` and its `staticAssets` entry.
- `tools/frontend_verify/` old mock harness.
- Worker `LEGACY_HTML_REDIRECTS`, `/next*` 301, `/app` and `/app.html` 301 handlers.
- React hash-router mode and the old hash URL compatibility shim.
- Wrangler `run_worker_first` entries `/next`, `/next/`, `/app`, `/app.html`.

### Changed

- `cloudflare_app/src/worker.js`: single canonical React app; retired paths return the branded 404; `/index.html` added to `PUBLIC_APP_ROUTES`; `/hq`, `/admin`, Proof Cards, API, installers and shared assets retained.
- `cloudflare_app/src/html_assets.js` regenerated without `lists.js`.
- `frontend/src/router.tsx`, `frontend/src/site.tsx`, `frontend/src/features/site/SiteApp.tsx`, `frontend/src/features/app/WorkspaceApp.tsx`: history-only routing.
- Rebuilt public assets: `app-C0yZ50tj.css`, `app-Djm0f0Fv.js`, `site-BUqSlmNG.js`, `workspace-Ohq8KIi8.js`.
- `cloudflare_app/wrangler.toml`, `cloudflare_app/wrangler.staging.toml`, `tools/dev_server.mjs`, `tools/verify_staging.mjs`, `tools/build_html_assets.py`, `frontend/scripts/clean-build.mjs`.
- Tests updated for removal: `tests/test_worker_e2e.mjs`, `tests/test_frontend_integration.mjs`, `tests/test_v7_1.py`, `client_v7_1/tests/test_rentasweep_tui.py`.
- Docs updated across README, deployment/staging/API/engineering/quality/pass4 reports; new `PASS4_LEGACY_REMOVAL_REPORT.md` and `PASS4_OWNER_TESTING_GUIDE.md`; historical Phase 1 banners updated.

### Final verification (this source tree)

Worker 10/10; Worker e2e 394/394; staging security 39/39; remediation 40/40; Pass 4 51/51; HTML audit 16/16; frontend integration 57/57; frontend unit 24/24; production build passed; Python 58/58; TUI 77/77; staging 21/21; CLI bundle 57 files verified; `sh -n install.sh` exit 0; Chromium headless browser probe 48/48 (local staging, mocked provider/website fetch, outside repo).

### Archive

`rentasweep-v1.1.2-pass4-legacy-removed.zip` + `.sha256` sidecar. Earlier archives kept unchanged.

## Earlier record: 2026-12-20 canonical migration and hardening

Date: 2026-12-20. Baseline: Pass 3 certified (`rentasweep-v1.1.2-rc-certified.zip`, SHA-256 `4ff5335a0dbb40013605ddbad44e6b2b2e9477d797fb04787884955c62fe0c51`).

## Pass 4 original delivery (archive `rentasweep-v1.1.2-pass4.zip`, unchanged)

- Worker discovery API: `POST /api/discovery/jobs`, `GET /api/discovery/jobs`, `GET /api/discovery/jobs/:id`, `GET /api/providers`; `jobs` persistence; Serper -> SerpApi -> DuckDuckGo waterfall; normalization; dedupe; DNC filter; SSRF-guarded candidate audit; bounded concurrency (3); 10/min creation limit.
- `auditExternal` HTML scope fix: fetched `html` is now returned, so live audits include HTML-derived findings.
- Workspace React pages `/workspace/discovery` and `/workspace/connections`; typed API wrappers; nav and copy updates.
- Tests: `tests/test_pass4.mjs` (37 checks); expanded frontend integration (37 checks).
- CI/deploy workflows include `test_pass4.mjs`; dev server accepts optional provider keys.
- Docs: 14 Pass 4 reports; API contract, architecture, matrices, tracker and README updates.

## Pass 4 final delivery (archive `rentasweep-v1.1.2-pass4-final.zip`)

### Canonical frontend migration

- Promoted the React application to the canonical root (`/`) and `/workspace/*`; removed `NEW_FRONTEND_ENABLED` from code, Wrangler configs, dev server, verify script and active docs.
- `frontend/vite.config.ts`: `base: "/"`; multi-page inputs `index.html` and `workspace/index.html`; output into `cloudflare_app/public/`; new `frontend/scripts/clean-build.mjs`.
- Built assets: `app-C0yZ50tj.css`, `app-BoXpzMWf.js`, `site-B4cn8xcb.js`, `workspace-SPYm55sA.js` under `cloudflare_app/public/assets/`.
- Worker `PUBLIC_APP_ROUTES` serves the React shell with CSP/no-cache for canonical public routes and `/workspace/*`; `/workspace/device` uses the public shell for the Device page; `/hq` remains Worker-inlined from `hq.html`.
- `/next`, `/next/`, `/next/*` -> 301 `/`; legacy `*.html` -> 301 canonical paths; old hash links (`/#/login`, `/next/#/login`, etc.) map to real paths; old magic links auto-verify in React; `return` and legacy `next` parameters are honored; `/device` supports `?code=`.
- `html_assets.js` regenerated to export only `hqHtml`, `notFoundHtml`, `staticAssets`.
- Legacy HTML pages and assets moved to `legacy_frontend/public/` with `legacy_frontend/README.md`; shared assets needed by `/hq`, 404 and service worker remain in `cloudflare_app/public/`.
- Both Wrangler files, `tools/dev_server.mjs`, `tools/verify_staging.mjs` and CI workflows updated for canonical paths.

### Audit and discovery hardening

- Fixed latent `stale_copyright` defect: it used nonexistent `copyright[2]` group; now parses all `20xx` years in the match and flags max year < 2024.
- Added `tests/test_html_audit.mjs` (16 checks) with representative HTML fixtures: good, friction, no-website, HTTP error, slow, dead links, 503, SSRF/private host, large body, single-year and multi-year stale copyright.
- Discovery rejects `null`/array JSON bodies with 400.
- Per-candidate audit failures are isolated: a thrown audit returns an `unreachable` fallback; the job still completes.
- `tests/test_pass4.mjs` expanded from 37 to 51 checks: empty results, malformed provider JSON, provider timeout fallback, partial/empty-first fallback, unreachable candidate fallback, limit clamping, null/array validation, DNC phone, quota exhaustion, tenant-isolated save, provider modes metadata.
- Connections page shows server-provided `modes` and `user_keys_supported` values.

### Tests and verification

- `tests/test_frontend_integration.mjs` expanded from 37 to 55 checks: canonical routes, redirects, `/next/` retirement, workspace shell, legacy artifact, HQ and assets, Wrangler config checks, bundle copy checks.
- `tests/test_worker_e2e.mjs` expanded from 396 to 394 checks: ASSETS shim, canonical route/redirect checks; legacy checks read rollback artifact.
- `tools/verify_staging.mjs`: 21/21 checks (was 19).
- Browser probe (Chromium headless, local staging, mocked provider/website preload outside repo): 48/48 checks. Verified canonical direct navigation/refresh, `/next/#/login` -> `/login`, magic link and code + return, Discovery job, both candidates saved, duplicate save message, persisted job reopen, Leads page, Connections states and no secret, Back/Forward, 0 overflow at 1440/768/390/360, axe WCAG A/AA 0 on `/`, Discovery and Connections, sign-out, device deep links, `/api/auth/me`, no unexpected console errors. SQLite confirmed a completed job with 2 candidates and saved leads.
- Final suite totals: Worker 10/10; e2e 394/394; staging security 39/39; remediation 40/40; Pass 4 51/51; HTML audit 16/16; frontend integration 57/57; frontend unit 24/24; production build passed; Python 58/58; TUI 77/77; staging 21/21; CLI bundle 57 files verified; `sh -n install.sh` exit 0.

### Documentation

- Updated all 14 Pass 4 reports and added `PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md` (15 total).
- Updated `README.md`, `DEPLOYMENT_CHECKLIST.md`, `docs/API_CONTRACT.md`, `docs/STAGING.md`, engineering/quality/tracker docs and active frontend docs for canonical routing and final evidence.
- API contracts unchanged by the migration; `/api/providers` already returned `modes` and `user_keys_supported`.

### Packaging

- Final archive: `rentasweep-v1.1.2-pass4-final.zip` + `.sha256` sidecar. Previous archives `rentasweep-v1.1.2-pass4.zip` and `rentasweep-v1.1.2-rc-certified.zip` are not overwritten.
- Archive verified by extraction, `diff -qr`, exclusion scan and SHA-256 check; all final test suites re-run from the extracted archive.

## Changed files relative to previous Pass 4 archive

- Added (2026-12-20; legacy artifact later removed 2026-12-21): `legacy_frontend/public/*`, `legacy_frontend/README.md`, `frontend/scripts/clean-build.mjs`, `tests/test_html_audit.mjs`, `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`, `cloudflare_app/public/assets/*`, `cloudflare_app/public/index.html`, `cloudflare_app/public/workspace/index.html`.
- Changed source/config: `cloudflare_app/src/worker.js`, `cloudflare_app/src/html_assets.js`, `cloudflare_app/wrangler.toml`, `cloudflare_app/wrangler.staging.toml`, `frontend/vite.config.ts`, `frontend/package.json`, `frontend/index.html`, `frontend/src/router.tsx`, `frontend/src/site.tsx`, `frontend/src/features/site/SiteApp.tsx`, `frontend/src/features/site/Auth.tsx`, `frontend/src/features/app/AppShell.tsx`, `frontend/src/features/app/Connections.tsx`, `frontend/src/features/app/Leads.tsx`, `frontend/src/features/app/Overview.tsx`, `frontend/src/features/app/Tools.tsx`, `tools/build_html_assets.py`, `tools/dev_server.mjs`, `tools/verify_staging.mjs`, `.github/workflows/ci.yml`, `.github/workflows/deploy-worker.yml`.
- Changed tests: `tests/test_frontend_integration.mjs`, `tests/test_worker_e2e.mjs`, `tests/test_pass4.mjs`, `tests/test_v7_1.py`, `client_v7_1/tests/test_rentasweep_tui.py`.
- Changed docs: all `docs/pass4/PASS4_*.md`, `README.md`, `DEPLOYMENT_CHECKLIST.md`, `docs/API_CONTRACT.md`, `docs/STAGING.md`, `docs/engineering/*`, `docs/quality/*`, `docs/TASK_TRACKER.md`, `docs/FRONTEND_*`.
- Removed from active public tree: `cloudflare_app/public/next/*` and legacy HTML pages except `hq.html` and `404.html` (preserved in `legacy_frontend/public/` and previous archive).
