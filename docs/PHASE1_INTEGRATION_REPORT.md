> Historical Pass 4 Phase 1 record (2026-12-19/20). References to `/next/`, legacy pages in `legacy_frontend/` and `NEW_FRONTEND_ENABLED` below describe the pre-migration state and no longer match the delivered app. Current canonical behavior: React at `/` and `/workspace/*`; the legacy frontend is removed and retired `/next*`, `/app*` or old `*.html` URLs return the branded 404. Assets are in `cloudflare_app/public/assets/`. See `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md`.

# RentaSweep Phase 1 - Source Integration Report

Date: 2026-12-20
Status: **integrated locally; local staging verification done; Cloudflare staging deploy BLOCKED (no Cloudflare credentials); production NOT touched.**

## 1. Archives inspected

| Archive | Role | Notes |
| --- | --- | --- |
| `rentasweep-v1.1.2-remediated-verified.zip` | Authoritative backend baseline (v1.1.2 + BE-20/21/22/23/24/26/10/08/12 fixes) | Working tree in `repo/` is this baseline |
| `rentasweep-v1_1_2-phase1-frontend.zip` | Phase 1 frontend package from Claude | Contains a full tree: the same backend, plus new React 18 + Vite + TS frontend, mock harness, mock screenshots, build notes |

I extracted the Phase 1 archive to a temporary folder and compared it with the baseline before changing anything.

## 2. Conflicts found and how they were resolved

| # | Conflict | Baseline (kept) | Phase 1 archive | Resolution |
| --- | --- | --- | --- | --- |
| C1 | `cloudflare_app/public/signup.html` | Signup creates account/session before upgrade request (earlier integration fix) | Older Phase 1 copy of the file | **Kept baseline.** New frontend does not use this page. |
| C2 | `cloudflare_app/public/workspace.html` | Invite UI shows "Invitation email sent to ..." (no credentials) (BE-20/21) | Older copy that prints `otp_code` / `magic_url` buttons | **Kept baseline.** Security fix preserved. |
| C3 | `cloudflare_app/src/html_assets.js` | Generated from the fixed baseline public HTML | Older generated copy | **Kept baseline.** |
| C4 | `cloudflare_app/wrangler.toml`, `wrangler.staging.toml` | Expanded `run_worker_first` (`/next/*`, `/robots.txt`, `/sitemap.xml`, `/install.sh`, `/install.ps1`, `/app`, `/app.html`, `/p/*`, `/workspace`, `/workspace/*`) | Shorter Phase 1 list | **Kept baseline.** |
| C5 | `tests/test_frontend_integration.mjs` | Checks prior preview frontend (tabs `/workspace/cli`, `/dnc`, `/billing`, API wiring incl. `/api/branches/members`) | Phase 1 copy (older "staging spike" title checks) | **Kept baseline file and updated checks** for the Phase 1 build/routes/endpoints (35 checks pass). |
| C6 | `docs/FRONTEND_REBUILD_HANDOFF.md`, `docs/STAGING.md`, `tools/verify_staging.mjs` | Newer baseline docs/tools (describe BE fixes, staging shell title) | Older copies | **Kept baseline.** New Phase 1 reports are separate (`docs/PHASE1_*.md`). |
| C7 | `cloudflare_app/public/next/**` | Previous preview frontend build | Old hello-world spike build (`client-*.js`, `site-*.js`, `workspace-*.js` tiny stubs) | **Replaced by fresh Vite build** of the Phase 1 frontend (`npm run build`). |
| C8 | `frontend/**` | Previous preview React workspace from an earlier pass | New Phase 1 React/Vite/TS app | **Replaced with Phase 1 frontend.** This is the frontend being integrated. |
| C9 | New files in Phase 1 archive | Not present in baseline | `docs/FRONTEND_PHASE1_BUILD_NOTES.md`, `docs/phase1-verification/*.png` (mock screenshots), `tools/frontend_verify/*` (mock harness) | **Added** to the baseline (context and reference only; mock results are not reported as real results). |

Backend files (`cloudflare_app/src/worker.js`, `audit_engine.js`, `schema.sql`, `client_v7_1/**`, `tests/test_worker*.mjs`, `tests/test_staging_security.mjs`, `tests/test_remediation.mjs`) were **identical** between the two archives and are unchanged. `/hq` (`cloudflare_app/public/hq.html`, `/hq` routes) is unchanged.

## 3. Required integration changes made

1. Replaced `repo/frontend/` with the Phase 1 frontend (authoritative new frontend).
2. Fixed a real React 18 typing build error in `frontend/src/features/site/Landing.tsx` (see Build report, FIXED-01).
3. Rebuilt `cloudflare_app/public/next/` with `cd frontend && npm ci && npm run build` (real dependencies, real `tsc`).
4. Updated `tests/test_frontend_integration.mjs` to assert the Phase 1 entry titles, the real Phase 1 routes (`/workspace/overview|leads|tools|agency|account`), the shared API chunk wiring, and the absence of the deliberately unexposed `/api/branches/members` call.
5. Fixed `tools/dev_server.mjs` to forward all `Set-Cookie` headers (local staging sign-out bug, see Staging report FIXED-02). This is the local staging harness only; `worker.js` is unchanged.
6. Reseeded and re-ran local staging verification. All existing suites still pass.

## 4. Architecture as integrated (unchanged Worker rules)

| URL | Served by | Notes |
| --- | --- | --- |
| `/next/` and `/next/#/...` | Worker → `/next/index.html` | Public site + auth pages, hash router (`/next/#/login`, `/next/#/signup`, `/next/#/verify`, `/next/#/device`, `/next/#/docs`, ...) |
| `/workspace/overview`, `/leads`, `/tools`, `/agency`, `/account` | Worker → `/next/workspace/index.html` | New app, history router |
| `/workspace` (exact) | Legacy `workspace.html` unless `NEW_FRONTEND_ENABLED=true` | Staging local run used `NEW_FRONTEND_ENABLED=true` |
| `/workspace/device` | Legacy device page | Preserved |
| `/login`, `/signup`, `/verify`, `/docs`, ... | Legacy pages | Preserved as fallback |
| `/p/:proof_id` | Worker-rendered Proof Card | Preserved and verified locally |
| `/hq` | Owner-cloaked HQ | Untouched |

No API contract, schema, or Worker route was changed in this pass.

## 5. Changed-file list

**Replaced (new frontend, 43 files):**
- `frontend/package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `workspace/index.html`
- `frontend/src/**` (api, features/app, features/site, lib, state, styles, ui, router.tsx, site.tsx, workspace.tsx)
- `frontend/tests/client.test.ts`, `frontend/tests/lib.test.ts`

**Edited in this pass:**
- `frontend/src/features/site/Landing.tsx` - `AuditBox` `inputRef` prop type changed to `React.RefObject<HTMLInputElement>` (React 18 build fix)
- `cloudflare_app/public/next/**` - rebuilt output (old spike assets removed): `index.html`, `workspace/index.html`, `assets/app-CfX8TClj.css`, `assets/app-DO55WKc5.js`, `assets/site-WHEciFYm.js`, `assets/workspace-w_5_uilp.js`
- `tests/test_frontend_integration.mjs` - updated to Phase 1 expectations
- `tools/dev_server.mjs` - preserve multiple `Set-Cookie` headers
- `docs/FRONTEND_PHASE1_BUILD_NOTES.md` - added actual build result (supersedes "could not run Vite" note)
- `docs/PHASE1_INTEGRATION_REPORT.md`, `docs/PHASE1_BUILD_VERIFICATION.md`, `docs/PHASE1_STAGING_INTEGRATION_REPORT.md`, `docs/PHASE1_VISUAL_AUDIT.md`, `docs/PHASE1_ACCESSIBILITY_BROWSER_REPORT.md`, `docs/PHASE1_BUG_LIST.md` - new reports
- `docs/phase1-staging-verification/**` - new staging screenshots and raw JSON results (real Worker + local SQLite staging)

**Added from Phase 1 archive (reference):**
- `docs/FRONTEND_PHASE1_BUILD_NOTES.md`, `docs/phase1-verification/*.png` (mock-data screenshots), `tools/frontend_verify/*` (mock harness)

**Unchanged:** `cloudflare_app/src/worker.js`, `cloudflare_app/src/audit_engine.js`, `cloudflare_app/schema.sql`, `cloudflare_app/wrangler*.toml`, all legacy `cloudflare_app/public/*.html|js|css`, `cloudflare_app/public/hq.html`, `cloudflare_app/src/html_assets.js`, `client_v7_1/**`, `tests/test_worker*.mjs`, `tests/test_staging_security.mjs`, `tests/test_remediation.mjs`, `tools/verify_staging.mjs`, `tools/seed_staging.mjs`.

## 6. Deployment and rollback instructions (staging only; production needs explicit approval)

### Cloudflare staging (not run here - blocked: no `CLOUDFLARE_API_TOKEN` / account in this environment)

1. Save `CLOUDFLARE_API_TOKEN` (Workers + D1 edit) as a Freebuff project secret.
2. Create the staging D1 database: `cd cloudflare_app && npx wrangler d1 create rentasweep-staging`.
3. Put the returned `database_id` into `cloudflare_app/wrangler.staging.toml` and confirm `NEW_FRONTEND_ENABLED = "true"`.
4. Apply schema to staging D1 only: `npx wrangler d1 execute rentasweep-staging --config wrangler.staging.toml --file schema.sql --remote`.
5. Set staging secrets/vars (email provider, session HMAC, admin secret). Never use production values.
6. Deploy staging only: `npx wrangler deploy --config wrangler.staging.toml`.
7. Verify on the staging URL: `/next/`, `/next/#/login`, `/workspace/leads`, `/workspace/device`, `/login`, `/hq` (cloaked), `/p/seedpf78014`, `/robots.txt`, `/sitemap.xml`, CSP headers; then run API checks with staging fixture accounts only.
8. Do **not** deploy `wrangler.toml` to production until findings in `docs/PHASE1_BUG_LIST.md` are triaged and the owner approves.

### Local staging (used in this audit)

```
cd repo
node tools/seed_staging.mjs
PUBLIC_ORIGIN=<preview-origin> NEW_FRONTEND_ENABLED=true node tools/dev_server.mjs --port 3000 --db .staging/rentasweep-staging.sqlite
node tools/verify_staging.mjs
```

### Rollback

- **Quick frontend opt-out (no rebuild):** deploy with `NEW_FRONTEND_ENABLED=false`. Exact `/workspace` returns to legacy `workspace.html`; all legacy pages (`/login`, `/signup`, `/verify`, `/docs`, `/workspace/device`, `/hq`, `/p/:id`) were never changed. Note: `/workspace/*` sub-routes still return the new shell because the Worker's BE-08 rule serves `/next/workspace/index.html` for them.
- **Full rollback:** redeploy the previous verified package (`rentasweep-v1.1.2-remediated-verified.zip`) or restore the previous Worker + `cloudflare_app/public/next/` from it. That package contains the prior verified Worker and build output.
- **Local rollback:** keep `_backup/frontend-pre-phase1` (not shipped in the zip) or extract `frontend/` and `cloudflare_app/public/next/` from the previous zip.

## 7. Honest limits

- Cloudflare staging could not be deployed: no Cloudflare credentials exist in this environment. All "real Worker" results are from the real `worker.js` running on the local staging dev server with SQLite standing in for D1.
- One-time-code sign-in, magic links and email delivery were not verified end to end because local staging has no email provider.
- WebKit/Safari, real screen readers, real mobile devices and Lighthouse were not run.
- The known backend status-route data-loss issue is documented and escalated, not changed.
