# Release Candidate v1.1.2

Date: 2026-12-20. Status: **B. RELEASE CANDIDATE READY WITH EXPLICIT OWNER BLOCKERS** after independent certification. LOCAL STAGING VERIFIED, NOT DEPLOYED. Production remains on `1.1.0` until owner approval and staging verification. Full evidence: `docs/quality/independent_release_audit_v1.1.2.md`.

## What is in this candidate

- Signup requires email verification before a session (BUG-07): pending account, no signup cookie, OTP plus magic link, verify activates before cookie. Without a provider, new-account signup returns 503 `EMAIL_NOT_CONFIGURED` and the UI shows signup unavailable.
- CSV/XLSX formula safety with phone preservation across Worker, CLI, and legacy CSV export.
- Agency profile tiering (S-01): FREE denied; PRO branding fields only; PRO webhook/key rotation denied; AGENCY/OWNER full.
- Logout revocation, DNC delete, `/api/auth/me` 60/min bucket, CLI dependency/installer fixes, device name fix from earlier passes.
- Public metadata and SEO, OG image `og-card.png` 1200x630, cleaned SVG brand assets, manifest icons 192/512, current changelog entry.
- CI workflow, manual-only deploy workflow with prechecks, release workflow checksum verification and default tag `v1.1.2`, `LATEST_VERSION = "1.1.2"`.
- Signed CLI replay protection is complete on all signed routes: timestamp window plus single-use nonce for signed queries, DNC bodies, sync, and score-and-filter. Pending/suspended users are blocked on signed routes; hold users cannot write DNC.
- PRO may clear a stored webhook URL; `/hq` cloaking covers HEAD; signup fails closed when the email provider returns non-2xx; unhandled errors do not expose internal `detail`; leftover C2PA namespace attribute removed from SVGs.
- Updated API contract, trackers, acceptance matrices, known limitations, deployment checklist, README, brand asset manifest, this release note, and the independent certification audit report.

## Versions

| Component | Version | Note |
| --- | --- | --- |
| Worker/app (`wrangler.toml` `LATEST_VERSION`) | 1.1.2 | Production `/api/health` still reports 1.1.0 until approved deploy |
| Frontend private package | 0.1.0 | Internal Vite app; hashed assets carry the build |
| CLI (`__version__`) | 1.0.0 | Kept separate from app version; release tag uses `v1.1.2` |
| Release tag default | v1.1.2 | `build-macos.yml` manual/tag default |

## Verified locally (Linux container, local staging, Chromium headless shell)

Independent certification pass results (reproduced from the current tree):

- Worker unit 10/10; Worker e2e 396/396; staging security 39/39; remediation 40/40; frontend integration 35/35.
- Independent API probe outside the repo: 54/54 checks (pending signup, OTP expiry/replay, logout revocation, legacy cookie replay, CSRF, tenant isolation, entitlement tiers, agency profile, `/hq` GET+HEAD cloak/unlock/lock/replay, DNC ownership, signed replay/staleness, export safety).
- Frontend unit 24/24; production build passed and assets match committed `public/next/`: `app-C0yZ50tj.css`, `site-JNbudcMO.js`, `workspace-EOiLJHrz.js`, `app-qXvLL-o1.js`.
- Python legacy 59/59; TUI 77/77; CLI bundle 57 files verified as `RentaSweep CLI 1.0.0 (python)`; `sh -n install.sh` exit 0.
- Linux source install smoke from the packaged bundle: exit 0; `rentasweep --version` and `rentagone --version` both report `RentaSweep CLI 1.0.0 (python)`.
- `verify_staging.mjs` 19/19. Chromium browser/a11y probe 53/53; axe 0 on 5 pages; 0 overflow at 360-1440; keyboard/focus/dialog checks, drawer save persistence, HQ unlock/lock/replay passed; 0 unexpected console errors.
- Export smoke on real local staging: Worker CSV/JSON, CLI CSV/XLSX/JSON, and legacy CSV parsed with Python `csv`, `json`, and openpyxl. Formula `=SUM(1,1)` became `'=SUM(1,1)` in tabular exports (XLSX cell type `s`); phone numbers kept `+`; JSON raw. CLI XLSX also neutralized `+1+cmd|' /C calc'!A0`.
- `tools/build_html_assets.py` regenerated deterministic embedded legacy assets after the SVG cleanup.

## Not verified or blocked

- No Cloudflare staging deploy (no `CLOUDFLARE_API_TOKEN` / account id in workspace).
- No live email provider delivery (local email auth off; mocked provider tests only, including a mocked 503 failure that now returns 502 `EMAIL_SEND_FAILED`).
- No real Windows PowerShell, real Android Termux, real macOS binary, WebKit/Safari, screen reader, or paid SERP provider run.
- GitHub Actions workflows and release workflow were not executed here; fresh `v1.1.2` assets are not published.
- Manual `/hq` walkthrough on Cloudflare staging and owner production approval are still required.

## Owner steps before production

1. Add project secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
2. Create isolated staging D1, set `database_id` in `wrangler.staging.toml`, apply `schema.sql`, set staging secrets including `SESSION_HMAC_SECRET`, `ADMIN_SECRET`, email provider key, `EMAIL_FROM`, `PUBLIC_ORIGIN`.
3. Deploy staging only, run smoke checks from `DEPLOYMENT_CHECKLIST.md`, and test real OTP/magic-link signup and verification with a test inbox.
4. Run `build-macos.yml` for tag `v1.1.2`; verify release asset URLs and checksums; run installers on real Linux/Windows/Termux/macOS test machines.
5. Run the manual `Deploy Worker` workflow for staging first (or `npx wrangler deploy --config wrangler.staging.toml`), then run the manual OWNER `/hq` walkthrough on staging: anonymous/non-owner GET and HEAD 404, unlock, admin cookie attributes, lock, old admin cookie replay 403.
6. Review the production diff and approve production deploy. After deploy, confirm `/api/health` version `1.1.2`, `/next/` metadata and OG image, real signup verification, CSV safety, HQ unlock/lock, and keep the previous Worker deployment id for rollback.

## Rollback

- Worker: Cloudflare dashboard -> Worker -> Deployments -> rollback to previous verified version (currently 1.1.0), or `npx wrangler rollback <version-id> --config wrangler.staging.toml` for staging.
- Frontend: redeploy previous Worker plus `public/next/` assets; `NEW_FRONTEND_ENABLED=false` only reverts exact `/workspace` to legacy, not `/workspace/*`.
- Database: no schema migration in this candidate. Do not run destructive SQL; restore from backup only if corruption occurs.
- CLI: rerun installer with a previous release asset; user account/config files stay in their working folder.
