# Change Log

Only behavior, contract, documentation, and release-relevant changes are listed. Dates are work dates in this workspace.

## 2026-12-21 - Pass 4 finalization: legacy frontend removed, runnable Starter

### Changed

- Removed the legacy frontend completely: `legacy_frontend/` folder, old HTML pages/assets, `cloudflare_app/public/lists.js`, and the obsolete `tools/frontend_verify/` mock harness.
- Removed obsolete Worker redirects and compatibility code: `LEGACY_HTML_REDIRECTS`, `/next*` 301, `/app` and `/app.html` 301, hash-router mode and the old hash URL shim. Retired paths now return the branded 404.
- Wrangler `run_worker_first` for both environments: removed `/next`, `/next/`, `/app`, `/app.html`; added `/index.html`. Kept `/hq`, `/hq.html`, `/admin*`, `/p/*`, `/workspace/*`, `/assets/*`, `/api/*`, `/hq` cloaking and shared Worker assets.
- React rebuilt with history-only routing: `app-C0yZ50tj.css`, `app-Djm0f0Fv.js`, `site-BUqSlmNG.js`, `workspace-Ohq8KIi8.js`. `hq.html`, `404.html`, `ui.js`, `styles.css`, `sw.js`, `manifest.json`, icons and OG image remain Worker-served.
- Tests updated for the removal: retired URLs and `lists.js` must be 404; active public HTML is only the shells, `hq.html` and `404.html`; the React bundles carry docs/legal/status copy.
- New reports: `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md` (route inventory, integration audit, final results) and `docs/pass4/PASS4_OWNER_TESTING_GUIDE.md` (Android-first owner test plan and staging steps).

### Verification

- Worker 10/10; Worker e2e 394/394; staging security 39/39; remediation 40/40; Pass 4 51/51; HTML audit 16/16; frontend integration 57/57; frontend unit 24/24; production build passed; Python 58/58; TUI 77/77; staging 21/21; CLI bundle 57 files verified; `sh -n install.sh` exit 0.
- Chromium headless browser probe on local staging with mocked provider/website fetch: 48/48. Retired paths 404, magic link sign-in, direct/refresh workspace routes, Discovery job + two saves + persistence, Leads reload, Connections error alert and no secret, Back/Forward, device deep links, keyboard focus, 0 overflow at 1440/768/390/360, axe 0 on `/`, Discovery and Connections, sign-out, no console errors.
- Cloudflare staging/D1, real email, live providers, OWNER `/hq` on staging, Windows/Termux/macOS, Firefox/WebKit/Safari, real devices, screen readers, GitHub Actions and production deploy remain unverified or blocked.

## 2026-12-20 - Pass 4 Phase 1 Starter completion (v1.1.2)

### Added

- Web discovery jobs: `POST /api/discovery/jobs`, `GET /api/discovery/jobs`, `GET /api/discovery/jobs/:id`. Jobs persist in the existing `jobs` table (`queued` -> `running` -> `completed`/`failed`) with provider attempts, counts, candidates, and error summary. Session auth, CSRF, hold block, tenant-scoped reads, and 10 runs/minute/IP creation limit apply.
- Server provider waterfall: Serper Maps -> SerpApi Maps -> DuckDuckGo HTML, with modes `api`, `hybrid` (default), and `free`. Candidate results are normalized, deduplicated, DNC-filtered, and audited through the existing SSRF-guarded `auditExternal` / `scoreLead` / `auditLead` path. Missing, blocked, and unreachable websites receive honest status; blocked/unreachable sites get no score.
- `GET /api/providers`: session-authenticated provider status with configured booleans only, no key values. Key storage is server-only; no user BYOK storage.
- Workspace `/workspace/discovery` and `/workspace/connections` pages with nav entries. Discovery saves candidates through `/api/leads/add-manual`; Connections shows provider state, setup secret names, and cost notes.
- `tests/test_pass4.mjs` (37 checks); added to `ci.yml` and `deploy-worker.yml`.
- `docs/pass4/` report set (14 files).

### Fixed

- `auditExternal` always returned `html: ""` due to a block-scope bug; live `/api/sandbox`, `/api/leads/add-manual`, and discovery audits now receive fetched HTML and produce evidence-backed findings. Existing suites pass unchanged.
- Discovery finding merge no longer duplicates scored and audit equivalents.

### Verification and archive

- Worker unit 10/10; e2e 396/396; staging security 39/39; remediation 40/40; Pass 4 37/37; frontend integration 37/37; frontend unit 24/24; production build passed; Python legacy 58/58; TUI 77/77; local staging 19/19; CLI bundle 57 files verified; `sh -n install.sh` exit 0; Chromium browser probe 23/23 with axe 0 on Discovery and Connections.
- Final archive: `rentasweep-v1.1.2-pass4.zip` with `.sha256` sidecar. Pass 3 archive `rentasweep-v1.1.2-rc-certified.zip` is unchanged. Decision: Ready with owner blockers; no production deploy.

## 2026-12-20 - Pass 3 independent release certification (v1.1.2)

### Security and behavior fixes found by the independent audit

- Signed CLI request replay protection is now complete. Signed `GET /api/leads`, signed `GET /api/dnc`, signed `POST /api/dnc`, `/api/leads/sync` (and `/api/ingest`), and `/api/score-and-filter` all require a fresh timestamp and a single-use nonce stored in `sessions` with 7-day cleanup. The sync window stays ±120 s; other signed routes allow ±15 minutes. Missing, stale, and replayed nonces return 401.
- Pending and suspended accounts are rejected on all signed CLI routes. Hold accounts can read but cannot add or delete DNC entries (`403 ACCOUNT_ON_HOLD`).
- PRO can now clear a stored `webhook_url` by sending an empty string; a non-empty webhook and key rotation remain `403 TIER_LOCKED`. Regression added in `tests/test_remediation.mjs`.
- `/hq`, `/hq.html`, `/admin`, and `/admin.html` cloaking now applies to `HEAD` as well as `GET`; non-owner `HEAD` returns 404.
- Signup now checks the email provider HTTP response. A non-2xx Resend/Brevo response returns `502 EMAIL_SEND_FAILED`, stores a pending user, and sets no cookie.
- Unhandled Worker errors return only `{"ok":false,"error":"INTERNAL_ERROR"}`; internal messages stay in server logs.
- Removed the leftover unused `xmlns:c2pa` namespace attribute from `logo.svg`, `logo-lockup.svg`, `icon.svg`, and `og-card.svg`; regenerated `cloudflare_app/src/html_assets.js` to match.
- Updated `architecture_map.md`, `security_rules.md`, `API_CONTRACT.md`, brand asset sizes, and the release matrices to match actual code.

### Verification and archive

- Worker e2e 396/396; remediation 40/40; independent API probe 54/54; Chromium browser/a11y probe 53/53 with axe 0 on five pages.
- Real local staging export validation rechecked: Worker CSV/JSON, CLI CSV/XLSX/JSON, and legacy CSV; formula safety holds and phone numbers keep `+`.
- Added `docs/quality/independent_release_audit_v1.1.2.md` with baseline, discrepancy register, evidence, decision, and owner actions.
- Final clean archive is `rentasweep-v1.1.2-rc-certified.zip`; SHA-256 is in the `.sha256` sidecar.
- Decision: B. Release candidate ready with explicit owner blockers. Not deployed to production.

## 2026-12-20 - Master directive pass 3 (release candidate v1.1.2)

### Backend

- New signup accounts start `status='pending'` and get no session cookie. Signup sends OTP plus magic link when email is configured and returns `verification_required:true`. Without a provider or with `EMAIL_AUTH_ENABLED=false`, new-account signup returns `503 EMAIL_NOT_CONFIGURED`; existing-account signup still returns `existing:true`.
- Pending accounts are rejected on session routes (`ACCOUNT_PENDING`); `/api/auth/me` maps that to `403 EMAIL_NOT_VERIFIED`. `/api/auth/request-code` and `/api/auth/verify` still allow pending users. Verify sets `status='active', disabled=0` before issuing the session cookie.
- CSV formula safety: Worker CSV and CLI CSV/XLSX prefix `'` to text cells starting with `=`, `-`, `@`, tab, or CR. Leading `+` is kept only for phone-like values (`^\+[0-9][0-9() .-]*$`, 6-20 digits, max 32 chars); non-phone `+` formulas are prefixed. Legacy `storage.export_csv` uses the same rule. JSON stays raw.
- Agency profile tiers: FREE gets `403 TIER_LOCKED` on the whole route. PRO may save Proof Card branding fields and clear `webhook_url`, but a non-empty webhook or `rotate_api_key` gets `403 TIER_LOCKED`. AGENCY/OWNER keep full access.
- Tests: Worker e2e now includes pending signup/no cookie, pending cookie 403, mocked provider OTP capture, verify activation, one-signup verify, and CSV formula plus phone check. Remediation tests cover FREE/PRO agency profile behavior. Worker unit tests include CSV cell safety.

### Frontend and public metadata

- Public `/` is indexable: `robots=index,follow`, description, canonical `/`, Open Graph and Twitter tags, `/og-card.png`, `/icon.svg` favicon, and `/manifest.json`. Workspace HTML stays `noindex`.
- `cloudflare_app/public/manifest.json` lists `/icon.svg`, `/icon-192.png`, and `/icon-512.png`.
- Stripped embedded C2PA metadata from `logo.svg`, `logo-lockup.svg`, `icon.svg`, and `og-card.svg`. Rendered `og-card.png` (1200x630, 20 KB) from `og-card.svg` with headless Chromium and checked it visually. Added `docs/design-system/brand_assets.md`.
- Changelog now includes the current `v1.1.2` entry plus descriptions in the new site and legacy HTML.
- Signup redirects to `/verify` when `verification_required` is true. When `/api/config` reports `email_auth_enabled=false`, the header hides Log in and Create account, the landing page hides the Create account CTA and shows an unavailable note, and the signup form is disabled with a truthful banner.
- Rebuilt assets: `app-C0yZ50tj.css`, `site-JNbudcMO.js`, `workspace-EOiLJHrz.js`, `app-qXvLL-o1.js`.

### Release, docs, and CLI

- Added `.github/workflows/ci.yml` (Node and Python setup, frontend tests/build, five Node suites, two Python suites, `sh -n install.sh`, CLI bundle verify).
- `deploy-worker.yml` is now `workflow_dispatch` only. It runs tests, frontend build, installer syntax, and CLI bundle verify before remote schema and deploy. No push trigger.
- `build-macos.yml` default tag is `v1.1.2`; it writes flat `SHA256SUMS.txt`, uploads assets, downloads them back, and checks checksums.
- `cloudflare_app/wrangler.toml` `LATEST_VERSION` is `1.1.2` (production remains `1.1.0` until approved deploy). CLI `__version__` stays `1.0.0`; frontend private package stays `0.1.0`.
- Updated API contract, task tracker, release/security/interaction matrices, known limitations, export validation plan, CLI compatibility matrix, real user test plan, deployment checklist, README, and added `docs/quality/release_candidate_v1.1.2.md`.
- Invalidated stale installer E2E assertion for `rentasweep.exe`; tests now check `rentasweep-client.tar.gz` and `rentasweep.cmd`.

## 2026-12-20 - Master directive pass 2

### Backend

- Logout now revokes the presented browser session signature using a reserved `revoked_session:<sha256>` row in the existing `sessions` table. Replaying a logged-out cookie returns 401 `TOKEN_ROTATED`. New session cookies carry a random nonce (`id.nonce.signature`) so a fresh sign-in after logout works, while legacy two-part cookies remain accepted. CLI nonce cleanup leaves revocation rows alone; revocation rows expire after 31 days.
- Added `POST /api/dnc/delete` with `{ ids: number[] }` (max 100), session auth, CSRF, and owner-only deletion. Returns `{ ok, deleted }`.
- `GET /api/auth/me` now uses a separate 60 requests/min per-IP bucket instead of the shared 10/min auth bucket. Other auth routes keep 10/min.
- E2E tests added: logout revocation, `/me` reload burst, and DNC delete isolation. Worker e2e count increased to 373.

### Frontend

- Tools DNC table supports removing entries with confirmation. Bulk DNC copy now says entries can be removed on Tools.
- Header hides Log in when `/api/config` reports email auth disabled.
- Legal and 500 pages use runtime `support_email` instead of a hardcoded address.
- Docs page expanded with current install, Termux, Windows, pairing, secret, sweep, sync, status, export, DNC, update, and troubleshooting instructions.
- Replaced em dash characters in score/contact labels with ASCII colon/hyphen copy. Rebuilt assets: `app-C0yZ50tj.css`, `app-DZZ95Z2-.js`, `site-gvWG6lbO.js`, `workspace-MwYalrSn.js`.

### CLI and release

- `client_v7_1/requirements.txt` now requires `rich`, `requests`, and `openpyxl` (requests was imported unconditionally but only listed as a comment).
- `install.sh` installs required packages even when downloading an older bundle, and creates `rentagone` as a compatibility alias for `rentasweep`. It does not install `rg`.
- `install.ps1` rewritten to download `rentasweep-client.tar.gz`, use Python 3.9+ in an isolated venv, install required packages, and create `rentasweep.cmd` and `rentagone.cmd`. It no longer points at the missing `rentasweep-windows-x64.exe` asset.
- `tools/package_cli.py` added to build and verify the source bundle with a SHA-256 digest.
- `build-macos.yml` now builds/verifies the source bundle, writes `SHA256SUMS.txt`, and uploads assets.
- CLI pairing `device/start` now sends `device_name` (host name based) so paired devices show a useful name.

### Documentation and hygiene

- Added master rulebook, architecture map, configuration inventory, engineering/design/product rules, quality matrices, known limitations, change log, and living task tracker.
- Normalized em/en dashes in existing Markdown docs. Updated tests so `.staging` local state is ignored by repository hygiene scans.
- Removed screenshot and raw verification capture folders, caches, and build/test bloat from the source tree and deliverable archive.

## Earlier work (preserved)

- Phase 1 React/Vite/TS frontend integrated with real build (`npm ci`, `tsc --noEmit`, Vite).
- Fixed BUG-01 status partial update, BUG-02 768 px header overflow, BUG-04 findings parser, BUG-05 brand accessible name, BUG-06 DNC dedupe, BUG-08 month formatting, BUG-09 device name and device id, BUG-10 mobile header spacing, N-01 device list `device_id`.
- Fixed real React 18 ref typing build blocker and local dev server multi-`Set-Cookie` forwarding.

## Pass 4 final delivery (2026-12-20, archive `rentasweep-v1.1.2-pass4-final.zip`)

- Canonical frontend migration (partly superseded 2026-12-21: legacy frontend, redirects and hash compatibility removed): React app at `/` and `/workspace/*`; `/next/*` and legacy `*.html` redirect 301; hash URL and magic-link compatibility; `/device` and `/workspace/device`; legacy pages in `legacy_frontend/public/`; `NEW_FRONTEND_ENABLED` removed; Vite base `/` into `cloudflare_app/public/` (`assets/app-C0yZ50tj.css`, `app-BoXpzMWf.js`, `site-B4cn8xcb.js`, `workspace-SPYm55sA.js`); `html_assets.js` exports only `hqHtml`, `notFoundHtml`, `staticAssets`; Wrangler/dev/verify tooling and docs updated.
- Audit fixes: `auditExternal` already returned HTML from the original Pass 4 fix; `stale_copyright` now parses all `20xx` years and flags max year < 2024. Added `tests/test_html_audit.mjs` 16/16 fixtures.
- Discovery hardening: `null`/array body -> 400; per-candidate audit failure -> `unreachable` fallback; timeout/malformed/empty-first/partial provider fallbacks tested. `tests/test_pass4.mjs` 51/51.
- Connections displays server `modes` and `user_keys_supported`; no key values.
- Tests: Worker 10/10; e2e 394/394; staging security 39/39; remediation 40/40; Pass 4 51/51; HTML audit 16/16; frontend integration 57/57; frontend unit 24/24; Python 58/58; TUI 77/77; staging 21/21; CLI bundle 57 files verified; `sh -n install.sh` exit 0; browser probe 48/48.
- Final archive `rentasweep-v1.1.2-pass4-final.zip` + `.sha256`; previous `rentasweep-v1.1.2-pass4.zip` and Pass 3 archive unchanged. Decision: Ready with owner blockers; no production deploy.
