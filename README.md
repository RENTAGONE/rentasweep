# RentaSweep

RentaSweep finds local businesses with website conversion friction, audits their public websites, and helps a sales team track outreach from first contact to close.

This repository contains the complete product:

- `cloudflare_app/` - Cloudflare Worker API, D1 schema, owner console (`/hq`), and the canonical built React app at `public/` (`index.html`, `workspace/index.html`, `assets/*`).
- `frontend/` - React 18 + Vite + TypeScript frontend for the canonical public site (`/`) and workspace (`/workspace/*`).
- `client_v7_1/` - Python command line client for device pairing, discovery, auditing, lead sync, DNC, and export. The CLI is a first-class surface with the web app.
- `install.sh`, `install.ps1` - one-line installers served by the Worker at `/install.sh` and `/install.ps1`.
- `tests/`, `tools/` - automated tests, local staging harness, seed fixtures, packaging, and verification scripts.
- `docs/` - API contract, staging guide, engineering rulebook, task tracker, and release matrices.

## Start here

Read these first:

1. `docs/RentaSweep_Master_Engineering_Constitution.md` - rule hierarchy and change discipline.
2. `docs/engineering/architecture_map.md` - components, routes, data flow, and test inventory.
3. `docs/TASK_TRACKER.md` - completed work, open items, blockers, and next actions.
4. `docs/pass5/PASS5_OWNER_TESTING_GUIDE.md` - how the owner can run and test the Pass 5 build.
5. `docs/pass5/PASS5_KNOWN_LIMITATIONS.md` - what is verified locally and what remains blocked or unverified.
4. `docs/quality/release_acceptance_matrix.md` - what is verified and what is not.
5. `docs/API_CONTRACT.md` - Worker API behavior.
6. `docs/STAGING.md` - local and Cloudflare staging.
7. `docs/quality/release_candidate_v1.1.2.md` - release scope, checks, owner steps, rollback.
8. `docs/pass4/PASS4_INDEPENDENT_RELEASE_AUDIT.md` - Pass 4 audit, evidence, limits, and decision.
9. `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md` - root migration and rollback.
10. `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md` - legacy removal, route inventory, final checks.
11. `docs/pass4/PASS4_OWNER_TESTING_GUIDE.md` - Android-first owner test plan and staging steps.
12. `docs/pass4/PASS4_OWNER_ACTIONS.md` - exact owner actions before production.

## Local run (no Cloudflare account)

Node 22.5 or newer is needed because the local harness uses `node:sqlite` as a D1 stand-in.

```bash
# 1. Install dependencies from lockfiles
cd cloudflare_app && npm ci && cd ..
cd frontend && npm ci && npm run build && cd ..

# 2. Seed local staging fixtures (synthetic .invalid accounts)
node tools/seed_staging.mjs

# 3. Start the real Worker on local SQLite
PUBLIC_ORIGIN=http://localhost:3000 \
  node tools/dev_server.mjs --port 3000 --db .staging/rentasweep-staging.sqlite
```

URLs:

- Public site (canonical root): `http://localhost:3000/`
- Docs: `http://localhost:3000/docs`
- Login: `http://localhost:3000/login`
- Workspace: `http://localhost:3000/workspace/overview`
- Workspace discovery: `http://localhost:3000/workspace/discovery` (server-side discovery jobs; requires session)
- Workspace connections: `http://localhost:3000/workspace/connections` (provider status, server keys only)
- Device approval: `http://localhost:3000/device` or `http://localhost:3000/workspace/device`
- Owner console: `http://localhost:3000/hq` (OWNER session required)
- Health: `http://localhost:3000/api/health`

The legacy frontend is removed. Retired paths such as `/next/`, `/login.html`, `/workspace.html` and `/app` return the branded 404 page. `/hq`, Proof Cards, API routes and installers stay on the Worker.

The local dev server uses the placeholder session secret `dev-session-secret-change-me` and admin secret `dev-admin-secret`. Never use these outside local tests. Fixture accounts and how to authenticate them are described in `docs/STAGING.md`.

The local dev server has email auth off by default. New-account signup is disabled in the UI and returns `503 EMAIL_NOT_CONFIGURED` without a provider. With `EMAIL_AUTH_ENABLED=true` and `RESEND_API_KEY` or `BREVO_API_KEY` set, signup creates a pending account, sends a code plus magic link, and sets no session until `/api/auth/verify` succeeds.

## Web discovery and providers

Signed-in users can run discovery from `/workspace/discovery` with a location, business category, optional country, mode (`hybrid`, `api`, `free`), and a limit of 1-10 (UI offers 5 or 10). The Worker tries Serper, then SerpApi, then DuckDuckGo, audits candidate websites with the same scoring code as the rest of the product, and stores job state in the `jobs` table. Candidates enter the workspace only when the user saves one; that uses `POST /api/leads/add-manual` and the normal plan allowance.

Provider keys are server environment secrets: `SERPER_API_KEY` and/or `SERPAPI_API_KEY` on the Worker. There is no user BYOK storage. Without paid keys, `hybrid` and `free` modes use DuckDuckGo; provider errors are recorded and shown honestly. `GET /api/providers` returns configured booleans, modes and `user_keys_supported` only. The workspace `/connections` page shows the current state and setup secret names.

## CLI

```bash
# macOS, Linux, Termux (Python 3.9+ required)
curl -fsSL http://localhost:3000/install.sh | sh

# Windows PowerShell (Python 3.9+ required)
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

The installer creates an isolated virtual environment, installs `rich`, `requests`, and `openpyxl`, and adds `rentasweep` plus the alias `rentagone` to the user path. It does not install `rg`.

```bash
rentasweep --version
rentasweep login
rentasweep --doctor
rentasweep sweep --place "Banani" --niche "dentist" --limit 10 --free --yes
rentasweep sync
rentasweep leads --limit 20
rentasweep export --format xlsx
rentasweep dnc list
```

Account and config files live in the folder where you run the CLI, so rerunning the installer to update does not erase them. CLI logout removes the local account file only; revoke the device on the Account page to remove server trust. See `client_v7_1/SETUP_GUIDE.md` and `client_v7_1/RENTASWEEP_TUI.md`.

## Run the checks

```bash
cd cloudflare_app && npm ci && cd ..
node tests/test_worker.mjs
node tests/test_worker_e2e.mjs
node tests/test_staging_security.mjs
node tests/test_remediation.mjs
node tests/test_pass4.mjs
node tests/test_html_audit.mjs
node tests/test_frontend_integration.mjs
cd frontend && npm test && npm run build
cd ..
python3 -m unittest discover -s tests -p 'test_v7_1.py'
python3 -m unittest discover -s client_v7_1/tests -p 'test_rentasweep_tui.py'
node tools/seed_staging.mjs && node tools/verify_staging.mjs
sh -n install.sh
python3 tools/package_cli.py --out /tmp/rentasweep-client.tar.gz --verify
```

Python tests need `rich`, `requests`, and `openpyxl` installed: `python3 -m pip install -r client_v7_1/requirements.txt`.

The same checks run in `.github/workflows/ci.yml` on push, pull request, and manual dispatch. Pass 4 final results: Worker 10/10, e2e 394/394, staging security 39/39, remediation 40/40, Pass 4 51/51, HTML audit 16/16, frontend integration 57/57, frontend unit 24/24, Python 58/58, TUI 77/77, staging 21/21, CLI bundle 57 files verified, `sh -n` exit 0.

## CLI release assets

- Source bundle: `rentasweep-client.tar.gz`, built by `python3 tools/package_cli.py --verify`.
- macOS compiled binary: `rentasweep-macos-arm64.tar.gz`, built by `.github/workflows/build-macos.yml`.
- `.github/workflows/build-macos.yml` builds both, verifies the source bundle, writes flat `SHA256SUMS.txt`, uploads assets on a tag or manual dispatch (default tag `v1.1.2`), then downloads and checks the checksums.
- `.github/workflows/ci.yml` runs tests, frontend build, installer syntax, and CLI bundle verification on push, pull request, and manual dispatch.
- `.github/workflows/deploy-worker.yml` is manual only (`workflow_dispatch`). It runs tests and the frontend build before applying the schema and deploying. It needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets and owner approval. No push trigger exists.
- Current app version is `1.1.2` in `cloudflare_app/wrangler.toml`; live production still reports `1.1.0` until an approved deploy. CLI package version stays `1.0.0`; the release tag uses the app version.

## Pass 4 final clean archive

- `rentasweep-v1.1.2-pass4-legacy-removed.zip` with sidecar `rentasweep-v1.1.2-pass4-legacy-removed.zip.sha256` (verify with `sha256sum -c`). These files live in the workspace root outside `repo/`.
- This archive starts from `rentasweep-v1.1.2-pass4-final.zip` (SHA-256 `9d49e553a94ad2aa894a1d4125d535c22f15ce3dfaa28a8986531b1570b43495`), kept unchanged. The pre-migration archive `rentasweep-v1.1.2-pass4.zip` and Pass 3 `rentasweep-v1.1.2-rc-certified.zip` are also kept unchanged.
- Reports: 17 files under `docs/pass4/`; legacy removal and route inventory in `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md`; changed-file inventory in `docs/pass4/PASS4_CHANGELOG.md` and `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md`.

## Plans

Plan limits and capabilities are enforced by the Worker and reported by `/api/auth/me` and `/api/config`.

| Plan | Allowance | Main differences |
| --- | --- | --- |
| FREE | 15 unlocked leads per rolling UTC day | Redacted locked rows; no webhooks, Hunt Owner, or branch management |
| PRO | 1500 leads per calendar month | Track C unlocked, Proof Card branding, more devices |
| AGENCY | Unlimited | Branch management, webhooks, agency profile |
| OWNER | Unlimited | Admin console, all packs, owner tools |

Prices shown on the site come from runtime config (`PRICE_PRO`, `PRICE_AGENCY`). Payment rails appear only when configured. Upgrade requests require owner review; no payment success is simulated.

## Data safety

- No database, log, account file, secret, `.env`, screenshot, or cache is shipped in source archives.
- Fixtures use synthetic `.invalid` and `@rentagone.test` addresses only.
- Provider keys stay in server environment secrets; `/api/providers` returns booleans only.
- Production data and production deploy require explicit owner approval.
- Client `markets/country_packs.json` is a remote-only stub; real country packs come from the server session.
