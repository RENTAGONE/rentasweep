# Pass 5 Release Candidate Manifest

## Candidate
- Name: RentaSweep v1.1.2 Pass 5 owner-testable build
- Archive: `rentasweep-v1.1.2-pass5.zip` (created from the repository source tree)
- Checksum: `rentasweep-v1.1.2-pass5.zip.sha256` (SHA-256 of the archive, created after archiving)
- Baseline: `rentasweep-v1.1.2-pass4-legacy-removed.zip`, SHA-256 `7d4456b8524febc1ff95d0376bb431f3ed70bc81aaea0fa99f9af95244649669`
- Branch: `freebuff/5e57152988fded2a0f00c4c5`
- Source HEAD: `b9b455a` with uncommitted Pass 5 work; not committed, not pushed
- Production deployment: not performed and not authorized

## Included source components
- `cloudflare_app/`: Worker (`src/worker.js`, `src/audit_engine.js`, `src/html_assets.js`), D1 schema, Wrangler config, built React assets and brand/static assets, owner HQ HTML.
- `frontend/`: React 18 + Vite + TypeScript source, tests, lockfile, build scripts.
- `client_v7_1/`: Python CLI, TUI, market packs, providers, tests and guides.
- `tests/`, `tools/`: Worker/API/frontend/Pass 5 tests, staging seed/verify, dev server, CLI packager, HTML asset builder.
- `install.sh`, `install.ps1`, `README.md`, `docs/` including all Pass 5 reports.
- `node_modules/`, `.staging/`, caches, build caches and prior archives are excluded from the archive.

## Build and dependency information
- Frontend dependencies: `frontend/package-lock.json` installed with `npm ci`; build via `npm run build` (`tsc --noEmit`, clean build script, Vite 6 build).
- Worker test dependencies: `cloudflare_app/package-lock.json` installed with `npm ci`.
- Python CLI: `client_v7_1/requirements.txt`; CLI bundle packaging via `python3 tools/package_cli.py --verify`.
- No dependency versions were upgraded during Pass 5.

## Verification summary (local, mocked where network/provider is required)
- Node suites: Worker 10/10, HTML audit 16/16, Worker E2E 394/394, Pass 4 51/51, remediation 40/40, staging security 39/39, frontend integration 70/70, Pass 5 79/79.
- Frontend unit tests 25/25; production build passed.
- Python CLI tests 61/61; TUI tests 77/77; local staging seed/verify 21/21; CLI bundle 57 files verified.
- Manual local browser checks: new public pages, workspace routes, lead detail deep link, HQ unlock and Jobs/Rules/Diagnostics tabs, landing narrow viewport screenshot.
- Not verified live: Cloudflare staging/D1, provider keys, email delivery, social activity, production routing, other browsers/OS/devices, full accessibility scan.

## Reproducible build steps
1. `cd frontend && npm ci && npm run build`
2. `cd ../cloudflare_app && npm ci`
3. From repository root: `node tests/test_worker.mjs`, `node tests/test_worker_e2e.mjs`, `node tests/test_pass4.mjs`, `node tests/test_pass5.mjs`, `node tests/test_frontend_integration.mjs`, `node tests/test_html_audit.mjs`, `node tests/test_remediation.mjs`, `node tests/test_staging_security.mjs`.
4. `cd frontend && npm test -- --run`
5. `python3 tests/test_v7_1.py`; `cd client_v7_1 && python3 -m unittest discover -s tests -q`
6. `node tools/seed_staging.mjs`; `node tools/verify_staging.mjs`; `python3 tools/package_cli.py --out /tmp/rentasweep-client.tar.gz --verify`

## Owner testing and actions
- Testing guide: `docs/pass5/PASS5_OWNER_TESTING_GUIDE.md`.
- Limitations: `docs/pass5/PASS5_KNOWN_LIMITATIONS.md`.
- Required owner actions before staging/production: `docs/pass5/PASS5_OWNER_ACTIONS.md`.
- Required reports count: 21 Pass 5 Markdown reports in `docs/pass5/`.
