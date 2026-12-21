# Pass 4 Release Checklist (final)

Date: 2026-12-20. Candidate: RentaSweep Phase 1 Starter, v1.1.2. Status: **READY WITH OWNER BLOCKERS**. Local only; not deployed.

## 1. Artifacts

| Artifact | Path | Notes |
| --- | --- | --- |
| Final clean Pass 4 archive | `rentasweep-v1.1.2-pass4-legacy-removed.zip` (workspace root, outside `repo/`) | 1 file per source file, entries under `repo/`; excludes dependencies, caches, databases, probes, screenshots, old archives |
| Checksum sidecar | `rentasweep-v1.1.2-pass4-legacy-removed.zip.sha256` | `sha256sum -c` must print OK |
| Pre-removal final archive (rollback point, unchanged) | `rentasweep-v1.1.2-pass4-final.zip` + `.sha256` | SHA-256 `9d49e553a94ad2aa894a1d4125d535c22f15ce3dfaa28a8986531b1570b43495`; still contains legacy_frontend |
| Pre-migration archive (rollback point, unchanged) | `rentasweep-v1.1.2-pass4.zip` + `.sha256` | SHA-256 `de35871257ebdeb8413e15353b471e6aaaed647aae40c733f4b7068b0ac9cb42` |
| Pass 3 archive (unchanged) | `rentasweep-v1.1.2-rc-certified.zip` + `.sha256` | SHA-256 `4ff5335a0dbb40013605ddbad44e6b2b2e9477d797fb04787884955c62fe0c51` |
| CLI source bundle | built by `python3 tools/package_cli.py --verify` | 57 files; verified CLI 1.0.0 |
| Pass 4 Markdown reports | `repo/docs/pass4/PASS4_*.md` | 17 files (14 original + canonical migration + legacy removal/route inventory + owner testing guide) |

## 2. Source identity

- Branch: `freebuff/5e57152988fded2a0f00c4c5`.
- HEAD commit: `b9b455a Import cloud project files`.
- Worktree is uncommitted and not pushed. Record a commit hash after owner review if a commit is made.
- Versions: Worker/app `1.1.2`, staging `1.1.2-staging`, CLI `1.0.0`, frontend private `0.1.0`.
- Canonical frontend assets: `cloudflare_app/public/assets/app-C0yZ50tj.css`, `app-Djm0f0Fv.js`, `site-BUqSlmNG.js`, `workspace-Ohq8KIi8.js`; shells `public/index.html`, `public/workspace/index.html`.
- Legacy frontend: removed completely (`legacy_frontend/`, old HTML pages, `lists.js`, `/next*` and old `*.html` redirects, hash compatibility). Retired paths return branded 404. Only React shells, `hq.html`, `404.html`, `ui.js`, `styles.css`, `sw.js`, `manifest.json`, icons and OG images remain public. Rollback uses Git history, Worker deployment rollback and the earlier archives.

## 3. Build and verification commands (run in `repo/`)

```bash
cd cloudflare_app && npm ci && cd ..
cd frontend && npm ci && npm test && npm run build && cd ..
node tests/test_worker.mjs
node tests/test_worker_e2e.mjs
node tests/test_staging_security.mjs
node tests/test_remediation.mjs
node tests/test_pass4.mjs
node tests/test_html_audit.mjs
node tests/test_frontend_integration.mjs
python3 -m unittest discover -s tests -p 'test_v7_1.py'
python3 -m unittest discover -s client_v7_1/tests -p 'test_rentasweep_tui.py'
node tools/seed_staging.mjs && node tools/verify_staging.mjs
sh -n install.sh
python3 tools/package_cli.py --out /tmp/rentasweep-cli-final.tar.gz --verify
```

Remove `repo/.staging`, `__pycache__`, `.pyc`, `browser_audit_p4` and any `repo/:memory:` file before packaging. Rebuild the frontend after any frontend source change before packaging. Final results from the extracted archive: Worker 10/10, e2e 394/394, staging security 39/39, remediation 40/40, Pass 4 51/51, HTML audit 16/16, frontend integration 57/57, frontend unit 24/24, Python 58/58, TUI 77/77, staging 21/21, CLI bundle 57 files verified, `sh -n` exit 0.

## 4. Local staging and browser verification (done)

- Seed: `node tools/seed_staging.mjs` -> `.staging/rentasweep-staging.sqlite` with synthetic `.invalid` accounts and 6 leads.
- Verify: `node tools/verify_staging.mjs` -> 21/21 (canonical root, workspace shell, retired `/next/` branded 404, APIs, owner/HQ cloak checks).
- Dev server: `PUBLIC_ORIGIN=http://localhost:3000 SERPER_API_KEY=test-browser-key node tools/dev_server.mjs --port 3000 --db .staging/rentasweep-staging.sqlite`. `NEW_FRONTEND_ENABLED` no longer exists.
- Browser probe: Chromium headless shell, temporary outside repo, deleted before packaging. 48/48 checks: canonical routes and refresh, retired paths 404, magic link, Discovery job with mocked provider, two candidate saves, duplicate save, reload/reopen, Leads persistence, Connections truthfulness/no secret, Back/Forward, 0 overflow at 1440/768/390/360, axe WCAG A/AA 0 on `/`, Discovery, Connections, sign-out, device deep links, `/api/auth/me`, no unexpected console errors. SQLite confirmed one completed discovery job with 2 candidates and saved lead rows.
- Unmocked run: DuckDuckGo returned HTTP 403 in the sandbox; the UI showed the honest failure and persisted the job.

## 5. Cloudflare staging (owner; NOT DONE)

Use an isolated staging Worker and D1 only. Never use production D1 for staging.

1. Add project secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
2. Create a staging D1 database; put its id in `cloudflare_app/wrangler.staging.toml`.
3. Apply `cloudflare_app/schema.sql` to staging D1 only. No new migration is needed.
4. Set staging secrets: `SESSION_HMAC_SECRET`, `ADMIN_SECRET`, one email provider key (`RESEND_API_KEY` or `BREVO_API_KEY`), `EMAIL_FROM`, `PUBLIC_ORIGIN`. Optional discovery secrets: `SERPER_API_KEY`, `SERPAPI_API_KEY`.
5. Deploy staging only: `npx wrangler deploy --config wrangler.staging.toml`, or run the manual `Deploy Worker` workflow (manual trigger only). Confirm `run_worker_first` includes `/`, canonical public paths, `/workspace/*`, `/assets/*`, `/hq`, `/hq.html`, and legacy `/*.html` redirects.
6. Run the smoke list in `DEPLOYMENT_CHECKLIST.md` and the canonical checks below.
7. Verify real signup OTP/magic link with a test inbox: send, verify, expiry, replay, logout, old-cookie replay.
8. Verify `/api/providers` shows expected configured booleans and no key values.
9. Run one discovery job with a paid provider key if available: candidates, audit status, Save to workspace, quota decrement, dedupe on repeat. If only free mode is available, test one free run and record the real result.
10. Run manual OWNER `/hq`: anonymous and non-owner GET and HEAD 404, unlock, admin cookie attributes, lock, old admin cookie replay 403.
11. Confirm `/api/health` reports `1.1.2`; `/` serves the React build with canonical link; `/docs`, `/privacy`, `/changelog`, `/login`, `/verify`, `/device` load directly and refresh; `/workspace/leads` redirects to `/login?return=...`; retired `/next/`, `/login.html`, `/workspace.html` and `/app` return the branded 404; `/workspace/discovery` and `/workspace/connections` load after sign-in; `/og-card.png`, service worker, Proof Cards and CSV export work; mobile widths have no overflow.

## 6. GitHub release assets (owner; NOT DONE)

1. Run `.github/workflows/build-macos.yml` for tag `v1.1.2` or dispatch it with the default tag.
2. Verify `rentasweep-client.tar.gz`, `rentasweep-macos-arm64.tar.gz`, and flat `SHA256SUMS.txt` download and checksum.
3. Test `install.sh` on real Linux and Termux, `install.ps1` on real Windows, and the macOS binary on a real Mac.
4. Do not label the release as stable production approval until production checks pass.

## 7. Production deployment (prohibited without owner approval)

1. Review the diff between the deployed production Worker and this candidate.
2. Confirm production D1 `database_id` and `PUBLIC_ORIGIN` in `cloudflare_app/wrangler.toml`.
3. Confirm production secrets: `SESSION_HMAC_SECRET`, `ADMIN_SECRET`, email provider, `EMAIL_FROM`, `PUBLIC_ORIGIN`, optional `SERPER_API_KEY`, `SERPAPI_API_KEY`.
4. Confirm schema compatibility: `jobs` table exists in production; `ensureSchema` also creates it if missing.
5. Get explicit owner approval.
6. Deploy via the manual `Deploy Worker` workflow or `npx wrangler deploy`. Keep the previous Worker deployment for rollback.
7. Post-deploy checks: `/api/health` reports `1.1.2`; signup/verify works; login/logout revocation works; root serves React with canonical metadata; `/docs`, `/privacy`, `/changelog`, `/login`, `/verify`, `/device`, `/workspace/*` load directly; retired `/next/` and old `*.html` return the branded 404; `/og-card.png` loads; Discovery loads and runs; `/api/providers` shows expected state; Save to workspace works; `/hq` cloaking and unlock/lock work; Proof Cards work; CSV export formula safety holds.

## 8. Rollback

- Worker: Cloudflare dashboard -> Worker -> Deployments -> rollback to the previous verified deployment (production currently `1.1.0`), or `npx wrangler rollback <version-id> --config wrangler.staging.toml` for staging.
- Frontend: redeploy the previous Worker deployment, or restore source from `rentasweep-v1.1.2-pass4-final.zip` (pre-removal) or `rentasweep-v1.1.2-pass4.zip` (pre-migration). Git history also holds the old files.
- Database: no Pass 4 schema migration. Discovery jobs use the existing `jobs` table. Do not run destructive SQL; restore from backup only if a destructive change was made by mistake.
- Status: do not mark the release verified until the owner actions in `PASS4_OWNER_ACTIONS.md` are done.
