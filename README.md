# RentaSweep

RentaSweep finds local businesses with website conversion friction, audits their public websites, and helps a sales team track outreach from first contact to close.

This repository contains the complete product:

- `cloudflare_app/` - Cloudflare Worker API, D1 schema, legacy pages, owner console, and built React assets under `public/next/`.
- `frontend/` - React 18 + Vite + TypeScript frontend for the public site (`/next/`) and workspace (`/workspace/*`).
- `client_v7_1/` - Python command line client for device pairing, discovery, auditing, lead sync, DNC, and export.
- `install.sh`, `install.ps1` - one-line installers served by the Worker at `/install.sh` and `/install.ps1`.
- `tests/`, `tools/` - automated tests, local staging harness, seed fixtures, packaging, and verification scripts.
- `docs/` - API contract, staging guide, engineering rulebook, task tracker, and release matrices.

## Start here

Read these first:

1. `docs/RentaSweep_Master_Engineering_Constitution.md` - rule hierarchy and change discipline.
2. `docs/engineering/architecture_map.md` - components, routes, data flow, and test inventory.
3. `docs/TASK_TRACKER.md` - completed work, open items, blockers, and next actions.
4. `docs/quality/release_acceptance_matrix.md` - what is verified and what is not.
5. `docs/API_CONTRACT.md` - Worker API behavior.
6. `docs/STAGING.md` - local and Cloudflare staging.
7. `docs/quality/release_candidate_v1.1.2.md` - release scope, checks, owner steps, rollback.
8. `docs/quality/independent_release_audit_v1.1.2.md` - independent certification audit, evidence, discrepancy register, decision B and owner blockers.

## Local run (no Cloudflare account)

Node 22.5 or newer is needed because the local harness uses `node:sqlite` as a D1 stand-in.

```bash
# 1. Install dependencies from lockfiles
cd cloudflare_app && npm ci && cd ..
cd frontend && npm ci && npm run build && cd ..

# 2. Seed local staging fixtures (synthetic .invalid accounts)
node tools/seed_staging.mjs

# 3. Start the real Worker on local SQLite
PUBLIC_ORIGIN=http://localhost:3000 NEW_FRONTEND_ENABLED=true \
  node tools/dev_server.mjs --port 3000 --db .staging/rentasweep-staging.sqlite
```

URLs:

- Public site: `http://localhost:3000/next/`
- Workspace: `http://localhost:3000/workspace/overview`
- Legacy login fallback: `http://localhost:3000/login`
- Owner console: `http://localhost:3000/hq` (OWNER session required)
- Health: `http://localhost:3000/api/health`

The local dev server uses the placeholder session secret `dev-session-secret-change-me` and admin secret `dev-admin-secret`. Never use these outside local tests. Fixture accounts and how to authenticate them are described in `docs/STAGING.md`.

The local dev server has email auth off by default. New-account signup is disabled in the UI and returns `503 EMAIL_NOT_CONFIGURED` without a provider. With `EMAIL_AUTH_ENABLED=true` and `RESEND_API_KEY` or `BREVO_API_KEY` set, signup creates a pending account, sends a code plus magic link, and sets no session until `/api/auth/verify` succeeds.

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
node tests/test_worker.mjs
node tests/test_worker_e2e.mjs
node tests/test_staging_security.mjs
node tests/test_remediation.mjs
node tests/test_frontend_integration.mjs
cd frontend && npm test && npm run build
cd ..
python3 -m unittest discover -s tests -p 'test_v7_1.py'
python3 -m unittest discover -s client_v7_1/tests -p 'test_rentasweep_tui.py'
node tools/verify_staging.mjs
sh -n install.sh
python3 tools/package_cli.py --out /tmp/rentasweep-client.tar.gz --verify
```

Python tests need `rich`, `requests`, and `openpyxl` installed: `python3 -m pip install -r client_v7_1/requirements.txt`.

The same checks run in `.github/workflows/ci.yml` on push, pull request, and manual dispatch.

## CLI release assets

- Source bundle: `rentasweep-client.tar.gz`, built by `python3 tools/package_cli.py --verify`.
- macOS compiled binary: `rentasweep-macos-arm64.tar.gz`, built by `.github/workflows/build-macos.yml`.
- `.github/workflows/build-macos.yml` builds both, verifies the source bundle, writes flat `SHA256SUMS.txt`, uploads assets on a tag or manual dispatch (default tag `v1.1.2`), then downloads and checks the checksums.
- `.github/workflows/ci.yml` runs tests, frontend build, installer syntax, and CLI bundle verification on push, pull request, and manual dispatch.
- `.github/workflows/deploy-worker.yml` is manual only (`workflow_dispatch`). It runs tests and the frontend build before applying the schema and deploying. It needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets and owner approval. No push trigger exists.
- Current app version is `1.1.2` in `cloudflare_app/wrangler.toml`; live production still reports `1.1.0` until an approved deploy. CLI package version stays `1.0.0`; the release tag uses the app version.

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
- Production data and production deploy require explicit owner approval.
- Client `markets/country_packs.json` is a remote-only stub; real country packs come from the server session.
