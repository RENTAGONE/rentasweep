# Pass 4 Finalization: Legacy Removal, Route Inventory and Release Report

Date: 2026-12-21. Status: **COMPLETED LOCALLY. Ready for owner testing. Production deploy NOT DONE.**

## 1. Source identity

| Item | Value |
| --- | --- |
| Starting source of truth | `rentasweep-v1.1.2-pass4-final.zip`, SHA-256 `9d49e553a94ad2aa894a1d4125d535c22f15ce3dfaa28a8986531b1570b43495` (verified before edits) |
| Workspace | `/workspace/chats/5e57152988fded2a0f00c4c5`, project `repo/` |
| Branch / HEAD | `freebuff/5e57152988fded2a0f00c4c5`, HEAD `b9b455a` |
| Worktree | Uncommitted; no commit, push or deploy |
| Final clean archive | `rentasweep-v1.1.2-pass4-legacy-removed.zip` in the workspace root, with `.sha256` sidecar |
| Earlier archives kept unchanged | `rentasweep-v1.1.2-pass4-final.zip` (pre-removal), `rentasweep-v1.1.2-pass4.zip` (pre-migration), `rentasweep-v1.1.2-rc-certified.zip` (Pass 3) |
| Versions | Worker/app `1.1.2`; staging `1.1.2-staging`; CLI `1.0.0`; frontend private `0.1.0` |
| Built React assets | `cloudflare_app/public/assets/app-C0yZ50tj.css`, `app-Djm0f0Fv.js`, `site-BUqSlmNG.js`, `workspace-Ohq8KIi8.js` |

## 2. Legacy frontend removal

### Removed from the delivered application

- Entire `legacy_frontend/` folder: all old HTML pages (`index.html`, `workspace.html`, `login.html`, `signup.html`, `verify.html`, `logout.html`, `device.html`, `docs.html`, `changelog.html`, `status.html`, `privacy.html`, `terms.html`, `500.html`, `offline.html`, `hq.html`, `404.html`), old assets and `legacy_frontend/README.md`.
- `cloudflare_app/public/lists.js` (market list script used only by the old workspace page). Also removed from the Worker `staticAssets` map and `tools/build_html_assets.py`.
- `tools/frontend_verify/` (obsolete mock harness that built and tested the retired `/next/` mount).
- Worker code: `LEGACY_HTML_REDIRECTS` map and its 301 handler, `/next`, `/next/`, `/next/*` 301 handler, `/app` and `/app.html` 301 handler.
- React compatibility code: old hash URL mapping in `frontend/src/site.tsx` and the unused hash router mode in `frontend/src/router.tsx`. The router is history-only at `/` and `/workspace/*`.
- Wrangler `run_worker_first`: removed `/next`, `/next/`, `/app`, `/app.html`; added `/index.html` so the Worker serves the React shell with security headers. Both `wrangler.toml` and `wrangler.staging.toml` updated.
- `tools/dev_server.mjs`: removed `/app` and `/admin` redirect blocks and `/next` Worker-path handling.
- `tools/verify_staging.mjs`: `/next/` now checks for a branded 404, not a 301.

### Retained on purpose (server functionality)

| Path | File | Why it stays |
| --- | --- | --- |
| `/hq`, `/hq.html` | `cloudflare_app/public/hq.html` (Worker-inlined) | Owner console. Cloaked 404 for non-owners. Existing tests and security controls unchanged. |
| `/admin`, `/admin.html` | Worker redirect to `/hq` after OWNER check | Owner alias, not a user frontend. |
| Branded 404 | `cloudflare_app/public/404.html` (Worker-inlined) | Unknown routes and cloaked `/hq` responses. |
| `/ui.js`, `/styles.css` | `cloudflare_app/public/` | Required by `hq.html` and `404.html`. |
| `/sw.js`, `/manifest.json`, icons, logos, `og-card.*` | `cloudflare_app/public/` | PWA metadata, icons and social image. |
| `/p/:proofId` | Worker-rendered Proof Card | Public shareable links. |
| `/install.sh`, `/install.ps1`, `/robots.txt`, `/sitemap.xml` | Worker | CLI installers and metadata. |
| `/api/*` | Worker | All API contracts unchanged. |

### Retired URLs now return the branded 404 (no redirect)

`/next`, `/next/`, `/next/*`, `/app`, `/app.html`, `/index.html` was replaced by a React shell route, `/workspace.html`, `/login.html`, `/signup.html`, `/verify.html`, `/logout.html`, `/device.html`, `/docs.html`, `/changelog.html`, `/status.html`, `/privacy.html`, `/terms.html`, `/offline.html`, `/500.html`, `/lists.js`.

Rollback does not use a second frontend in the product. Git history and the earlier archives above hold the old code.

## 3. Canonical route inventory

Route status columns: **Impl** = route exists in the final app; **Tested** = checked in the final local test run; **Status** = honest state.

### Public routes

| Route | Surface | Impl | Tested | Status | Notes |
| --- | --- | --- | --- | --- | --- |
| `/` | React public shell | Yes | Yes | Complete | Landing, public website audit form (`/api/sandbox`), canonical `/`, OG tags, no `/next` links. Browser probe checked direct load. |
| `/index.html` | React public shell | Yes | Yes | Complete | Serves the same shell with CSP; no raw static HTML response. |
| `/docs` | React public shell | Yes | Yes | Complete | Install and CLI docs. Direct load and refresh tested. |
| `/changelog` | React public shell | Yes | Yes | Complete | Release entries. Direct load and refresh tested. |
| `/status` | React public shell | Yes | Yes | Complete | Live `/api/health` and `/api/config` checks; 429 mapped to a rate-limit message. Direct load and refresh tested. |
| `/privacy` | React public shell | Yes | Yes | Complete | Support email and deletion policy copy. Direct load and refresh tested. |
| `/terms` | React public shell | Yes | Yes | Complete | Refund policy and support email. Direct load and refresh tested. |

### Authentication routes

| Route | Surface | Impl | Tested | Status | Notes |
| --- | --- | --- | --- | --- | --- |
| `/login` | React public shell | Yes | Yes | Complete locally; live email blocked | Requests a one-time code through `/api/auth/request-code`. Direct load and refresh tested. Live email delivery needs a provider key. |
| `/signup` | React public shell | Yes | Yes | Complete locally; live email blocked | Calls `/api/auth/signup`. Shows closed state when email auth or public signup is off. Direct load and refresh tested. Live email delivery blocked. |
| `/verify` | React public shell | Yes | Yes | Complete locally; live email blocked | Handles one-time code and `/verify?magic=...&email=...` magic links. Magic link sign-in tested in the browser probe with a provisioned test account; token removed from URL; `return` path honored. |
| `/device` | React public shell | Yes | Yes | Complete | CLI pairing approval page. Signed-out guidance and `?code=` prefill tested. |
| `/logout` | React public shell | Yes | Yes | Complete | Calls `/api/auth/logout`; confirms sign-out; workspace requires login after sign-out (browser probe). |
| `/workspace/device` | React public shell | Yes | Yes | Complete | CLI deep link served by the public shell. `?code=` prefill tested; session required to approve. |

### Workspace routes

All workspace routes use the React workspace shell at `/workspace/*`, history routing, session cookie + `/api/auth/me`. Signed-out visitors go to `/login?return=<path>`.

| Route | Impl | Tested | Status | Notes |
| --- | --- | --- | --- | --- |
| `/workspace` | Yes | Yes | Complete | Client redirects to `/workspace/overview`. Shell served for any signed-in state. |
| `/workspace/overview` | Yes | Yes | Complete | Dashboard. Direct load and refresh in browser probe. |
| `/workspace/discovery` | Yes | Yes | Complete with mocked provider; live providers blocked | Form, `/api/providers` status, synchronous job run, candidates, Save to workspace, recent runs. Browser probe ran a job against a mocked Serper response (`Provider: Serper. Found 2, unique 2, audited 1`) and saved both candidates. Live Serper/SerpApi/DDG not verified. |
| `/workspace/leads` | Yes | Yes | Complete | Lead list, filters, add manual, bulk status, DNC, delete, export, lead drawer. Saved candidates persisted and appeared after reload in browser probe. |
| Lead details and audit results | Yes (in-page drawer) | API and Proof Card tested; drawer not re-opened in final probe | Implemented | Opened from a Leads row as `LeadDrawer` (not a separate URL route). It shows audit facts, findings, notes, status, pitch, Proof Card link. Worker endpoints and `/p/:id` tested; the drawer click path was not part of the final 48-check browser probe. |
| `/workspace/tools` | Yes | Yes | Complete | Companion tools: webhook test (plan gated), DNC management, account tools. Direct load and refresh in browser probe. |
| `/workspace/connections` | Yes | Yes | Complete | Provider waterfall status, configured booleans, modes, `user_keys_supported`, server setup names; no key values. Provider 503 error state shows an alert (browser probe). |
| `/workspace/agency` | Yes | Route shell only for PRO; branch features need AGENCY | Implemented; plan-gated | Nav item appears when `caps.manageBranches` is true. Branch profile, webhook URL, branch management not exercised in final browser probe; Worker branch tests pass. |
| `/workspace/account` | Yes | Yes | Complete | Profile, plan, devices and session controls. Direct load and refresh in browser probe. |

### Backend and shareable routes

| Route | Impl | Tested | Status | Notes |
| --- | --- | --- | --- | --- |
| `/hq` (and `/hq.html`, `/admin`, `/admin.html`) | Yes | Worker tests and staging verify | Implemented; local Worker tested; manual browser walkthrough blocked | OWNER-only console. Cloaked 404 for anon/non-OWNER. Manual owner unlock/lock walkthrough on Cloudflare staging remains an owner action. |
| `/p/:proofId` | Yes | Worker, staging and integration tests | Complete | Public Worker-rendered Proof Card, view counter, CSP, noindex not required. |
| `/api/*` | Yes | All Worker suites | Complete for existing contracts | Auth, leads, DNC, discovery, providers, upgrades, payments, admin, health, config, export. No contract change in this final step. |
| `/install.sh`, `/install.ps1` | Yes | Integration, staging and installer checks | Complete locally; real OS runs blocked | CLI installers. `sh -n install.sh` exit 0. Windows/Termux/macOS runs need owner testing. |
| `/robots.txt`, `/sitemap.xml`, `/og-card.png`, `/sw.js`, `/manifest.json` | Yes | Integration and staging tests | Complete | Metadata and assets retained. |

## 4. Frontend and backend integration audit

| Area | API contract | Result |
| --- | --- | --- |
| Signup | `POST /api/auth/signup` | React form wired; closed/email-off states shown. Live email not verified (no provider key). |
| Login code request | `POST /api/auth/request-code` | React form wired; email-off state shown. Live delivery not verified. |
| OTP and magic-link verify | `POST /api/auth/verify` | Magic link verified in browser probe; OTP verified by Worker suites and earlier Pass 4 browser probe. |
| Logout and session | `POST /api/auth/logout`, `GET /api/auth/me` | Browser probe: sign-out confirmed, workspace redirects to login, no stale session. |
| Device pairing | `/api/auth/device/start`, `/poll`, `/approve`, `/revoke` | Device pages prefilled and Worker suites pass; CLI login flow unchanged. |
| Workspace data | `/api/leads`, `/api/config`, `/api/upgrades/mine`, `/api/branches/summary` | Wired in built bundles; Worker suites pass. |
| Web discovery | `POST /api/discovery/jobs`, `GET /api/discovery/jobs`, `GET /api/discovery/jobs/:id` | Browser probe: job completed, counts, candidates, persistence. Worker suites cover failure, empty, timeout, malformed, dedupe, DNC, rate limit. |
| Candidate audit and save | `POST /api/leads/add-manual` | Browser probe saved both candidates; leads persisted and listed after reload. Worker suites cover duplicate, quota, DNC, tenant isolation, blocked/unreachable scoring. |
| Leads, dedupe, DNC | `/api/leads*`, `/api/dnc` | Worker e2e, remediation and staging suites pass; DNC filter tested in Pass 4 tests. |
| Plans, quotas, restrictions | `/api/auth/me`, `/api/config`, upgrade routes | Worker suites pass; quota/dedupe paths covered. Payments remain owner-review only; no simulated success. |
| Connections and providers | `GET /api/providers` | Browser probe confirms modes line, server-only storage text, no key value; 503 shows error alert. Live provider keys not verified. |
| Proof Cards | Worker `/p/:id`, `/api/leads` proof fields | Worker, staging and integration tests pass. |
| Owner/HQ | Cloaked `/hq`, `/api/admin/*` | Worker tests pass; live staging manual walkthrough blocked. |
| CLI first-class surface | Python `client_v7_1` + `rentasweep_tui` | Not removed or demoted. Python 58/58, TUI 77/77, CLI bundle 57 files verified. All CLI endpoints unchanged. |

## 5. Final quality checks (run on this source tree)

| Check | Result |
| --- | --- |
| `node tests/test_worker.mjs` | 10/10 |
| `node tests/test_worker_e2e.mjs` | 394/394 |
| `node tests/test_staging_security.mjs` | 39/39 |
| `node tests/test_remediation.mjs` | 40/40 |
| `node tests/test_pass4.mjs` | 51/51 |
| `node tests/test_html_audit.mjs` | 16/16 |
| `node tests/test_frontend_integration.mjs` | 57/57 |
| `cd frontend && npm test` | 24/24 |
| `cd frontend && npm run build` | Passed (`tsc --noEmit`, clean build, Vite 6.4.6) |
| `python3 -m unittest discover -s tests -p 'test_v7_1.py'` | 58/58 |
| `python3 -m unittest discover -s client_v7_1/tests -p 'test_rentasweep_tui.py'` | 77/77 |
| `node tools/seed_staging.mjs && node tools/verify_staging.mjs` | 21/21 |
| `python3 tools/package_cli.py --out /tmp/rentasweep-client.tar.gz --verify` | 57 files, CLI 1.0.0 verified |
| `sh -n install.sh` | Exit 0 |
| Chromium headless browser probe, local staging, mocked provider and website fetch | 48/48 |

### Browser probe results (48/48)

- `/` renders the React landing page; canonical is `/`; no `/next` links.
- Direct load and refresh for `/docs`, `/changelog`, `/status`, `/privacy`, `/terms`, `/login`, `/signup`, `/device`.
- `/next/`, `/login.html`, `/workspace.html`, `/app` return branded 404 with no redirect.
- Signed-out `/workspace/leads` redirects to `/login?return=%2Fworkspace%2Fleads`.
- Provisioned magic link signs in and lands at `/workspace/overview`; token removed from URL.
- Direct load and refresh for `/workspace/overview`, `/workspace/discovery`, `/workspace/leads`, `/workspace/tools`, `/workspace/connections`, `/workspace/account`.
- Discovery with mocked Serper: `Provider: Serper. Found 2, unique 2, audited 1`; both candidates shown; Save to workspace works for both; job persisted as `completed`; saved leads persisted and appeared on the Leads page after reload and refresh.
- Connections shows `Supported modes: api, hybrid, free.`, `not supported`, `Configured on server`, and never shows the test key value. A forced 503 on `/api/providers` shows an alert, not fake data.
- Back and Forward work between Overview and Discovery.
- `/workspace/device?code=RS-ABCD` and `/device?code=RS-WXYZ` prefill the device code.
- Tab focuses the visible "Skip to content" link on Overview.
- No horizontal overflow at 1440, 768, 390 and 360 px on `/`, Discovery and Connections.
- axe WCAG 2 A/AA: 0 violations on `/`, Discovery and Connections.
- Logout confirms; `/workspace/overview` then redirects to login.
- No unexpected console or page errors.

The mocked provider response and mocked website fetch ran from a temporary preload outside the repository. They are **simulated provider results**, not live provider verification.

## 6. What was not verified and remains blocked

- Cloudflare staging and production deployment, D1, custom domain, asset-edge `run_worker_first` behavior (no `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`).
- Live Serper/SerpApi and live DuckDuckGo results (no keys; DuckDuckGo returned HTTP 403 from this sandbox in earlier runs). Mocked results are not real provider results.
- Real email delivery of sign-in codes and magic links (no Resend/Brevo key).
- Manual OWNER `/hq` browser walkthrough on Cloudflare staging.
- Windows PowerShell, Android Termux, macOS binary, GitHub Actions runs, fresh `v1.1.2` release assets.
- Firefox, WebKit/Safari, physical Android/iOS devices, screen reader.
- Production D1, DNS, secrets and deploy (explicit owner approval required).
- Canonical Master Project Vault file is absent from the repository/workspace.

## 7. Build and launch (reproducible)

```bash
# 1. Install from lockfiles
cd cloudflare_app && npm ci --no-audit --no-fund && cd ..
cd frontend && npm ci --no-audit --no-fund && npm run build && cd ..

# 2. Seed the local staging database (synthetic .invalid accounts)
node tools/seed_staging.mjs

# 3. Verify the Worker routes and fixtures
node tools/verify_staging.mjs

# 4. Start the complete app locally
PUBLIC_ORIGIN=http://localhost:8787 \
  node tools/dev_server.mjs --port 8787 --db .staging/rentasweep-staging.sqlite
```

Open `http://localhost:8787/`. The build is reproducible from `frontend/` source; do not hand-edit `cloudflare_app/public/assets/*`.

## 8. Staging deployment (owner controlled)

`docs/pass4/PASS4_OWNER_TESTING_GUIDE.md` has the exact commands and the Android-first test plan. Summary:

1. Provide `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as project secrets (or GitHub repository secrets).
2. Create an isolated staging D1 and paste its id into `cloudflare_app/wrangler.staging.toml`.
3. Set `PUBLIC_ORIGIN` to the staging URL.
4. Apply `cloudflare_app/schema.sql` to staging D1 only.
5. Set worker secrets: `SESSION_HMAC_SECRET`, `ADMIN_SECRET`, `RESEND_API_KEY` or `BREVO_API_KEY`, `EMAIL_FROM`, optional `SERPER_API_KEY` / `SERPAPI_API_KEY`.
6. Deploy only staging: `npx wrangler deploy --config wrangler.staging.toml`.

Do not deploy production from this work.
