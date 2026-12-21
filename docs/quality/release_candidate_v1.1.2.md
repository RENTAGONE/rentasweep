# Release Candidate v1.1.2

Date: 2026-12-21 (finalization). Status: **READY FOR OWNER TESTING (Release Candidate); NOT DEPLOYED.** LOCAL STAGING VERIFIED. Production remains on `1.1.0` until owner approval and staging verification. Finalization evidence: `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md`. Owner test plan: `docs/pass4/PASS4_OWNER_TESTING_GUIDE.md`. Earlier audit: `docs/pass4/PASS4_INDEPENDENT_RELEASE_AUDIT.md`. Canonical migration: `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`. Final clean archive: `rentasweep-v1.1.2-pass4-legacy-removed.zip` with `.sha256` sidecar; `rentasweep-v1.1.2-pass4-final.zip` (pre-removal), `rentasweep-v1.1.2-pass4.zip` (pre-migration) and Pass 3 archive kept unchanged.

## Pass 4 final additions

- Canonical frontend: one React application at `/` and `/workspace/*`. The legacy frontend is removed: old HTML pages, `lists.js`, `/next*` and old `*.html` redirects and hash compatibility are gone; retired paths return the branded 404. `/device` and `/workspace/device` remain; `NEW_FRONTEND_ENABLED` is removed.
- Web discovery workflow: `POST /api/discovery/jobs`, `GET /api/discovery/jobs`, `GET /api/discovery/jobs/:id`; persisted `jobs` state; server provider waterfall Serper -> SerpApi -> DuckDuckGo with `api`, `hybrid`, `free` modes; normalization, dedupe, DNC filter, SSRF-guarded audit and canonical score. Saving a candidate uses `/api/leads/add-manual`.
- Discovery hardening: `null`/array JSON bodies rejected with 400; malformed provider JSON, timeouts, empty first provider and partial provider failure fall back safely; a failing candidate audit becomes `unreachable` without failing the job; limit clamped 1-10.
- Workspace pages `/workspace/discovery` and `/workspace/connections`; Connections shows server `modes`, `user_keys_supported`, configured booleans and no key values.
- Audit fixes: `auditExternal` returns fetched HTML; `stale_copyright` parses all `20xx` years and flags max year < 2024.
- Tests: `tests/test_pass4.mjs` 51/51; new `tests/test_html_audit.mjs` 16/16; `tests/test_frontend_integration.mjs` 57/57; `tests/test_worker_e2e.mjs` 394/394; browser probe 48/48 with axe 0 on `/`, Discovery, Connections and 0 overflow 1440/768/390/360. Browser verified Discovery job, both candidate saves, duplicate message, reload/reopen, Leads page, Connections states and no secret, auth/logout/reset, device deep links, history, and session cookie using a local mock provider.
- Real browser discovery submit without paid keys returned an honest Failed job because DuckDuckGo answered HTTP 403 in this sandbox; live paid/free provider results are NOT VERIFIED.
- 17 Pass 4 reports under `docs/pass4/` (14 original + canonical migration + legacy removal/route inventory + owner testing guide), including `PASS4_OWNER_ACTIONS.md` and `PASS4_RELEASE_CHECKLIST.md`. No canonical Master Project Vault exists in this workspace; owner must place the records in it.

## What is in this candidate

- Signup requires email verification before a session (BUG-07): pending account, no signup cookie, OTP plus magic link, verify activates before cookie. Without a provider, new-account signup returns 503 `EMAIL_NOT_CONFIGURED` and the UI shows signup unavailable.
- CSV/XLSX formula safety with phone preservation across Worker, CLI, and legacy CSV export.
- Agency profile tiering (S-01): FREE denied; PRO branding fields only; PRO webhook/key rotation denied; AGENCY/OWNER full.
- Logout revocation, DNC delete, `/api/auth/me` 60/min bucket, CLI dependency/installer fixes, device name fix from earlier passes.
- Public metadata and SEO, OG image `og-card.png` 1200x630, cleaned SVG brand assets, manifest icons 192/512, current changelog entry.
- CI workflow, manual-only deploy workflow with prechecks, release workflow checksum verification and default tag `v1.1.2`, `LATEST_VERSION = "1.1.2"`.
- Signed CLI replay protection is complete on all signed routes: timestamp window plus single-use nonce for signed queries, DNC bodies, sync, and score-and-filter. Pending/suspended users are blocked on signed routes; hold users cannot write DNC.
- PRO may clear a stored webhook URL; `/hq` cloaking covers HEAD; signup fails closed when the email provider returns non-2xx; unhandled errors do not expose internal `detail`; leftover C2PA namespace attribute removed from SVGs.
- Updated API contract, trackers, acceptance matrices, known limitations, deployment checklist, README, brand asset manifest, this release note, and Pass 4 reports.

## Versions

| Component | Version | Note |
| --- | --- | --- |
| Worker/app (`wrangler.toml` `LATEST_VERSION`) | 1.1.2 | Production `/api/health` still reports 1.1.0 until approved deploy |
| Frontend private package | 0.1.0 | Internal Vite app; hashed assets carry the build (`app-C0yZ50tj.css`, `app-Djm0f0Fv.js`, `site-BUqSlmNG.js`, `workspace-Ohq8KIi8.js`) |
| CLI (`__version__`) | 1.0.0 | Kept separate from app version; release tag uses `v1.1.2` |
| Release tag default | v1.1.2 | `build-macos.yml` manual/tag default |

## Verified locally (Linux container, local staging, Chromium headless shell, extracted final archive)

- Worker unit 10/10; Worker e2e 394/394; staging security 39/39; remediation 40/40; Pass 4 51/51; HTML audit 16/16; frontend integration 57/57.
- Frontend unit 24/24; production build passed; assets match `cloudflare_app/public/assets/`: `app-C0yZ50tj.css`, `app-Djm0f0Fv.js`, `site-BUqSlmNG.js`, `workspace-Ohq8KIi8.js`.
- Python legacy 58/58; TUI 77/77; CLI bundle 57 files verified as `RentaSweep CLI 1.0.0 (python)`; `sh -n install.sh` exit 0.
- `verify_staging.mjs` 21/21. Final browser probe 48/48: canonical routes/refresh, retired `/next/`, `/login.html`, `/workspace.html`, `/app` 404, magic link, Discovery job with mocked provider, two candidate saves + duplicate + persistence + Leads, Connections states/modes/no secret, Back/Forward, 0 overflow at 1440/768/390/360, axe WCAG A/AA 0 on `/`, Discovery, Connections, sign-out, device deep links, `/api/auth/me`, no unexpected console/page errors. SQLite confirmed completed job and saved lead rows.
- Pass 3 browser/a11y evidence (53/53, axe 0 on 5 pages, HQ unlock/lock) retained; `/hq` source unchanged in Pass 4.
- Pass 3 parsed export evidence retained; export code unchanged in Pass 4.

## Not verified or blocked

- No Cloudflare staging deploy (no `CLOUDFLARE_API_TOKEN` / account id in workspace); Cloudflare asset edge, `run_worker_first` and real D1 behavior unverified.
- No live email provider delivery (local email auth off; mocked provider/provisioned admin helper only).
- No real Windows PowerShell, real Android Termux, real macOS binary, WebKit/Safari, Firefox, screen reader, or physical device run.
- No live paid SERP provider run; DuckDuckGo returned HTTP 403 in this sandbox.
- GitHub Actions workflows and release workflow were not executed here; fresh `v1.1.2` assets are not published.
- Manual `/hq` walkthrough on Cloudflare staging and owner production approval are still required.

## Owner steps before production

1. Add project secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
2. Create isolated staging D1, set `database_id` in `wrangler.staging.toml`, apply `schema.sql`, set staging secrets including `SESSION_HMAC_SECRET`, `ADMIN_SECRET`, email provider key, `EMAIL_FROM`, `PUBLIC_ORIGIN`, optional `SERPER_API_KEY`/`SERPAPI_API_KEY`.
3. Deploy staging only, run smoke checks from `DEPLOYMENT_CHECKLIST.md`, and test real OTP/magic-link signup and verification with a test inbox.
4. Run `build-macos.yml` for tag `v1.1.2`; verify release asset URLs and checksums; run installers on real Linux/Windows/Termux/macOS test machines.
5. Run the manual OWNER `/hq` walkthrough on staging: anonymous/non-owner GET and HEAD 404, unlock, admin cookie attributes, lock, old admin cookie replay 403.
6. Verify canonical routing on staging: `/` React build and metadata, direct/refresh on `/docs`, `/login`, `/workspace/*`, retired `/next/` and old `*.html` paths return the branded 404, `/device`, Discovery job/Save, Connections.
7. Review the production diff and approve production deploy. After deploy, confirm `/api/health` version `1.1.2`, root metadata and OG image, real signup verification, Discovery/Save, CSV safety, HQ unlock/lock, and keep the previous Worker deployment id for rollback.

## Rollback

- Worker: Cloudflare dashboard -> Worker -> Deployments -> rollback to previous verified version (currently 1.1.0), or `npx wrangler rollback <version-id> --config wrangler.staging.toml` for staging.
- Frontend: roll back the Worker deployment to the previous version, or restore source from `rentasweep-v1.1.2-pass4-final.zip` (pre-removal) or `rentasweep-v1.1.2-pass4.zip` (pre-migration). Git history also holds the old files. There is no `NEW_FRONTEND_ENABLED` flag.
- Database: no schema migration in this candidate. Do not run destructive SQL; restore from backup only if corruption occurs.
- CLI: rerun installer with a previous release asset; user account/config files stay in their working folder.
