# Pass 4 Implementation Report

> Finalization note (2026-12-21): the legacy frontend was removed after this report. Retired `/next*`, `/app*` and old `*.html` paths return the branded 404; hash compatibility was removed. See `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md` for the final state and checks.

Date: 2026-12-20. Baseline: Pass 3 certified source (`rentasweep-v1.1.2-rc-certified.zip`).

## What changed

### Worker (`cloudflare_app/src/worker.js`)

1. Added the server-side discovery job workflow:
   - `POST /api/discovery/jobs`, `GET /api/discovery/jobs`, `GET /api/discovery/jobs/:id`.
   - Persists job state in the existing `jobs` table: `queued` -> `running` -> `completed` or `failed`, with `payload_json` and `result_json`.
   - Session auth, CSRF for POST, hold-account block, tenant-scoped reads (404 for another user's job), 10 runs/minute/IP creation limit.
   - Job ids are generated as a safe integer (`Date.now() * 1000 + random`) because the local D1 shim does not return `last_row_id`.
2. Added the approved provider waterfall inside the Worker:
   - Serper Maps (`https://google.serper.dev/maps`, `x-api-key`) -> SerpApi Maps (`https://serpapi.com/search.json`, `engine=google_maps`) -> DuckDuckGo HTML (`https://html.duckduckgo.com/html/`, `result__a` parsing).
   - Modes: `api`, `hybrid` (default), `free`. Provider attempts and the provider that answered are recorded on every job.
   - Paid providers are skipped when their server key is missing. `api` mode with no key fails before job creation with `503 PROVIDER_NOT_CONFIGURED`.
   - Provider fetch timeout 10 s with `AbortController`. Error summaries contain only controlled codes.
3. Added normalization, deduplication, DNC filtering and canonical auditing:
   - Provider results are normalized to name, address, phone, website, place id, category, rating, reviews, source provider.
   - Dedupe uses place id, then normalized domain, then phone digits, then name + address. DNC matches are skipped and counted.
   - Websites are fetched with the existing SSRF-guarded `auditExternal` path. Scores come from the existing `scoreLead` / `auditLead` definitions. Thresholds stay 70-100 critical, 40-69 amber, below 40 green; higher means more friction.
   - Blocked, unreachable and invalid websites get `friction_score: null` and no findings. Missing websites keep the documented canonical score 100 with `no_site`.
   - Candidate audit fetches run with bounded concurrency (3).
4. Added `GET /api/providers`: returns the priority list, mode list, and configured booleans for Serper, SerpApi, DuckDuckGo. It never returns a key value. `key_storage: "server"` and `user_keys_supported: false` state the BYOK boundary.
5. Fixed a real Pass 3 latent defect in `auditExternal`: the fetched `html` variable was block-scoped inside `try`, so `typeof html` on the undeclared outer name returned `"undefined"` and the function always returned `html: ""`. Live audits (`/api/sandbox`, `/api/leads/add-manual`, discovery) therefore never produced HTML-based findings and used the "no verifiable conversion problem" summary. `html` is now declared before `try` and returned. Existing Worker tests still pass (10/10, 396/396, 39/39, 40/40).
6. Discovery candidate findings merge scored defect codes with `auditLead` evidence codes without duplicates (for example `no_mobile_viewport` and `NOT_MOBILE` are not both listed for the same finding).

### Frontend

- Added `/workspace/discovery` (`frontend/src/features/app/Discovery.tsx`): location, category, country, mode, limit form; validation; real job submission; job status and provider attempts; candidate table with score badge, evidence summary, and per-candidate "Save to workspace" through `/api/leads/add-manual`; recent runs list with reopen.
- Added `/workspace/connections` (`frontend/src/features/app/Connections.tsx`): provider waterfall table, configured states, server key storage boundary, setup secret names and cost notes. No key input exists.
- Added nav entries and titles in `AppShell.tsx` and `WorkspaceApp.tsx`; updated Overview and Tools discovery wording.
- Added typed API wrappers and types (`startDiscovery`, `getDiscoveryJob`, `listDiscoveryJobs`, `getProviders`).
- Rebuilt the frontend after the Pass 4 final canonical migration: `cloudflare_app/public/assets/app-C0yZ50tj.css`, `app-BoXpzMWf.js`, `site-B4cn8xcb.js`, `workspace-SPYm55sA.js` (the original Pass 4 build under `public/next/` is superseded; see `PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`).

### Tests and tooling

- Added `tests/test_pass4.mjs` (37 checks in the original delivery; expanded to 51 in the final delivery): auth/CSRF/validation/hold/no-key `api`; Serper query normalization; audit evidence and score bands; no-website, blocked and metadatas; dedupe and DNC; job persistence and tenant isolation; save-to-workspace quota and dedupe; rerun already-saved; Serper -> SerpApi fallback; paid failures -> DuckDuckGo; `api` all-failed job; hybrid no-key skip; provider status no-secret check; creation rate limit. Final additions: empty results, malformed provider JSON, provider timeout fallback, partial/empty-first fallback, unreachable candidate fallback, limit clamping, `null`/array body validation, DNC phone, quota exhaustion, tenant-isolated save, provider modes.
- Updated `tests/test_frontend_integration.mjs` to assert the new endpoints are in the built bundles and the new workspace shell routes respond (37 checks in the original delivery; 55 checks in the final delivery for canonical routes, redirects, `/next/` retirement, legacy artifact, HQ and assets).
- Added `node tests/test_pass4.mjs` to `.github/workflows/ci.yml` and `.github/workflows/deploy-worker.yml` (workflow files are static here; not executed on GitHub).
- `tools/dev_server.mjs` now passes optional `SERPER_API_KEY` and `SERPAPI_API_KEY` from the local environment to the Worker (empty by default).

### Documentation

- Added `docs/pass4/` report set (14 files in the original delivery; 15 files in the final delivery, listed in `PASS4_RELEASE_CHECKLIST.md`).
- Updated `docs/API_CONTRACT.md`, `docs/engineering/architecture_map.md`, `docs/quality/release_acceptance_matrix.md`, `docs/quality/security_acceptance_matrix.md`, `docs/quality/interaction_acceptance_matrix.md`, `docs/quality/known_limitations.md`, `docs/quality/change_log.md`, `docs/quality/release_candidate_v1.1.2.md`, `docs/TASK_TRACKER.md`, and `README.md`.
- No canonical Master Project Vault file exists in this repository or workspace. Project state is recorded in `docs/` and the root handoff/context files; this gap is stated in the baseline and audit reports.

## What was intentionally not changed

- CLI scoring is not duplicated: the CLI still syncs raw leads to the Worker, and the Worker computes the canonical score. Web discovery uses the same Worker functions.
- No new provider was added. Provider order remains Serper, SerpApi, DuckDuckGo.
- No user BYOK storage was added. The safe documented boundary is server environment secrets only.
- No schema migration was needed; the existing `jobs` table is reused.
- No production or Cloudflare staging deploy. No commit or push. No change to `/hq` page source.

## Final delivery addendum (canonical migration and hardening)

- Canonical frontend: the React app is served at `/` and `/workspace/*`; `/next/*` and legacy `*.html` redirect 301; old hash URLs and magic links are mapped; `/device` and `/workspace/device` use the Device page; `NEW_FRONTEND_ENABLED` removed; legacy pages moved to `legacy_frontend/public/`. See `PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`.
- `frontend/vite.config.ts` uses `base: "/"` with inputs `index.html` and `workspace/index.html` into `cloudflare_app/public/`; `frontend/scripts/clean-build.mjs` removes only generated build entries before each build.
- `tools/build_html_assets.py` regenerated `cloudflare_app/src/html_assets.js` to export only `hqHtml`, `notFoundHtml`, `staticAssets`.
- Audit fix: `stale_copyright` used a nonexistent `copyright[2]` group; it now parses all `20xx` years in the match and flags max year < 2024. New `tests/test_html_audit.mjs` (16 checks) covers good/friction/HTTP error/slow/dead-link/503/SSRF/large/single-year/multi-year fixtures.
- Discovery hardening: reject `null`/array JSON body with 400; wrap per-candidate audit so a failure returns an `unreachable` fallback without failing the whole job.
- Connections page shows server-provided `modes` and `user_keys_supported` values.
- Final tests (from extracted archive): Worker 10/10; e2e 394/394; staging security 39/39; remediation 40/40; Pass 4 51/51; HTML audit 16/16; frontend integration 57/57; frontend unit 24/24; production build passed; Python 58/58; TUI 77/77; staging 21/21; CLI bundle 57 files verified; `sh -n install.sh` exit 0; browser probe 48/48.
- Final archive: `rentasweep-v1.1.2-pass4-final.zip` + sidecar. Previous `rentasweep-v1.1.2-pass4.zip` kept unchanged as rollback point.
