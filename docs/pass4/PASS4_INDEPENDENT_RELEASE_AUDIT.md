# Pass 4 Independent Release Audit (final)

Date: 2026-12-20. Auditor role: a self-audit pass separate from feature tests, using the previous Pass 4 archive, Pass 3 archive as control, source review, updated tests, local staging browser probe, and archive inspection. This is not a third-party audit.

## 1. Decision

**EARLIER STAGE (2026-12-20). Superseded by the 2026-12-21 finalization: READY FOR OWNER TESTING. See `PASS4_LEGACY_REMOVAL_REPORT.md`.**

The final archive `rentasweep-v1.1.2-pass4-final.zip` contains one canonical RentaSweep React application at the domain root, retired `/next/`, preserved legacy rollback artifact, hardened discovery, and updated reports/tests. It is ready for owner staging review. It is not approved for production. Cloudflare staging/D1, real email delivery, live paid/free providers, real Windows/Termux/macOS devices, GitHub Actions runs, Firefox/WebKit/Safari, and screen reader testing remain externally blocked or unverified.

No production deploy, DNS change, secret change, destructive migration, commit, or push was made. No `/hq` page source was changed. Pass 5 was not started.

## 2. Audit of the previous Pass 4 delivery

| Item | Observed | Status |
| --- | --- | --- |
| Previous archive | `rentasweep-v1.1.2-pass4.zip`, 239 files | PASS |
| SHA-256 | `de35871257ebdeb8413e15353b471e6aaaed647aae40c733f4b7068b0ac9cb42`; `sha256sum -c` OK | PASS |
| Reports | 14 `docs/pass4/PASS4_*.md` files present | PASS |
| Claimed feature files | `frontend/src/features/app/Discovery.tsx`, `Connections.tsx`, `tests/test_pass4.mjs`, `cloudflare_app/src/worker.js` present | PASS |
| Exclusion scan | No `node_modules`, `.staging`, `__pycache__`, `.env`, SQLite or probe files | PASS |
| Gaps found in that delivery | (1) `/next/` still separate, root still legacy; (2) latent `stale_copyright` defect used nonexistent `copyright[2]` group; (3) discovery accepted `null`/array JSON body and one failing candidate audit failed the whole job; (4) Connections did not show server `modes`/`user_keys_supported`; (5) reports stated 14 files and 37-check counts, with browser Save not exercised because live providers failed | Closed in final delivery |

## 3. Source identity (final)

| Item | Value |
| --- | --- |
| Workspace | `/workspace/chats/5e57152988fded2a0f00c4c5`, project `repo/` |
| Branch / HEAD | `freebuff/5e57152988fded2a0f00c4c5`, HEAD `b9b455a Import cloud project files` |
| Worktree | Uncommitted; no commit or push |
| Pass 3 archive (unchanged) | `rentasweep-v1.1.2-rc-certified.zip`; SHA-256 `4ff5335a0dbb40013605ddbad44e6b2b2e9477d797fb04787884955c62fe0c51` |
| Previous Pass 4 archive (unchanged) | `rentasweep-v1.1.2-pass4.zip`; SHA-256 `de35871257ebdeb8413e15353b471e6aaaed647aae40c733f4b7068b0ac9cb42` |
| Final archive | `rentasweep-v1.1.2-pass4-final.zip`; SHA-256 in `rentasweep-v1.1.2-pass4-final.zip.sha256` (verify with `sha256sum -c`) |
| Final archive vs working tree | Extracted to `/tmp`; `diff -qr` against `repo/` excluding `node_modules`, `.git`, caches, `.staging` shows no differences after packaging |
| Versions | Worker/app `1.1.2`; staging `1.1.2-staging`; CLI `1.0.0`; frontend private `0.1.0` |
| Built frontend assets | `cloudflare_app/public/assets/`: `app-C0yZ50tj.css`, `app-BoXpzMWf.js`, `site-B4cn8xcb.js`, `workspace-SPYm55sA.js` |

## 4. Changes in the final delivery

| ID | Finding | Resolution | Evidence |
| --- | --- | --- | --- |
| F-01 | Root still served legacy HTML; modern React app lived at `/next/`; `NEW_FRONTEND_ENABLED` gated `/workspace` | Promoted React app to root and `/workspace/*`; `/next/*` 301; legacy `*.html` 301; hash URL compatibility; magic-link auto-verify with return; `/device` and `/workspace/device`; legacy pages moved to `legacy_frontend/public/`; Wrangler/dev/verify/build tooling and docs updated | `test_frontend_integration.mjs` 57/57; browser probe 48/48; migration report |
| F-02 | Latent `stale_copyright` defect: used nonexistent `copyright[2]` regex group, so stale copyright never fired | Parse all `20xx` years in the match; flag when max year < 2024; fixture tests added | `tests/test_html_audit.mjs` 16/16 |
| F-03 | Discovery accepted `null`/array JSON body without validation; a thrown candidate audit failed the whole job | Reject non-object bodies with 400; wrap per-candidate audit and return `unreachable` fallback | `tests/test_pass4.mjs` 51/51 |
| F-04 | Connections did not show provider `modes` or BYOK boundary from API | Display server `modes` and `user_keys_supported`; browser confirms "Supported modes: api, hybrid, free. Browser-provided provider keys: not supported." | Browser probe; integration tests |
| F-05 | Previous browser evidence could not exercise candidates or Save due live provider failure | Added local mock provider/website preload (outside repo, deleted) and real browser job + Save + duplicate + persistence + Leads verification; SQLite rows checked | Browser probe 48/48; SQLite job/lead rows |
| F-06 | Reports and docs had stale `/next/` and test counts | Updated all 14 reports plus new migration report; updated README/architecture/checklists/limitations | Documentation review |

## 5. Security evidence for new/changed code

| Control | Procedure | Result | Status |
| --- | --- | --- | --- |
| Session requirement | Anonymous discovery create, provider status | 401 `SESSION_MISSING` | PASS |
| CSRF | Cookie POST with no Origin | 403 `CSRF_REJECTED` | PASS |
| Validation | Missing category, bad mode, `null` body, array body | 400 `INVALID_INPUT` | PASS |
| Hold account | Hold user creates job | 403 `ACCOUNT_ON_HOLD` | PASS |
| No paid key in api mode | `mode=api` with empty keys | 503 `PROVIDER_NOT_CONFIGURED`, no job | PASS |
| Tenant isolation | Other user GET job; list jobs; other user save/target | 404 `NOT_FOUND`; empty list; no cross-tenant write | PASS |
| Rate limit | 11 create attempts from one IP | 11th returns 429 `RATE_LIMITED`, `retry_after: 60` | PASS |
| SSRF | Provider returns metadata URL; audit fixture URL | `blocked`, score null, host not fetched | PASS (mocked) |
| Secret redaction | Response text of `/api/providers` with test keys | Neither key value present; browser never shows key | PASS |
| DNC | DNC domain and DNC phone in provider results | Skipped and counted | PASS (mocked) |
| Provider failure | Serper 500 -> SerpApi; both fail -> DuckDuckGo; timeout; malformed JSON; empty first provider; api all fail | Fallback recorded; failed job has no candidates and error summary | PASS (mocked) |
| Partial candidate failure | One candidate audit throws | Job completes; that candidate is `unreachable`; others intact | PASS |
| Legacy/next redirects | `/next/*`, legacy `*.html`, old hash links | 301/canonical route; no API loss | PASS (local) |
| HQ isolation | `/hq` cloak, unlock, lock, replay | Existing tests pass; no `/hq` source change | PASS (local) |

## 6. Full test results (final source, re-run from extracted final archive)

| Command | Result |
| --- | --- |
| `node tests/test_worker.mjs` | 10/10 |
| `node tests/test_worker_e2e.mjs` | 394/394 |
| `node tests/test_staging_security.mjs` | 39/39 |
| `node tests/test_remediation.mjs` | 40/40 |
| `node tests/test_pass4.mjs` | 51/51 |
| `node tests/test_html_audit.mjs` | 16/16 |
| `node tests/test_frontend_integration.mjs` | 57/57 |
| `cd frontend && npm test` | 24/24, 0 skipped |
| `cd frontend && npm run build` | Passed |
| `python3 -m unittest discover -s tests -p test_v7_1.py` | 58/58 |
| `python3 -m unittest discover -s client_v7_1/tests -p test_rentasweep_tui.py` | 77/77 |
| `node tools/seed_staging.mjs && node tools/verify_staging.mjs` | 21/21 |
| `python3 tools/package_cli.py --out /tmp/rentasweep-cli-final.tar.gz --verify` | 57 files, CLI 1.0.0 verified |
| `sh -n install.sh` | exit 0 |
| Browser probe, Chromium headless, local staging, temporary outside repo | 48/48; axe WCAG A/AA 0 on `/`, Discovery, Connections; 0 overflow 1440/768/390/360; no unexpected console/page errors |

Environment: Linux container, Node v24.22.1, npm 11.19.1, Python 3.12.3; local SQLite D1 shim; mocked provider and website fetches for automated discovery tests and browser probe; real local DuckDuckGo request returned HTTP 403.

## 7. Changed-file inventory (relative to previous Pass 4 archive)

- New: `legacy_frontend/public/*` (legacy pages and assets), `legacy_frontend/README.md`, `frontend/scripts/clean-build.mjs`, `tests/test_html_audit.mjs`, `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`, `cloudflare_app/public/assets/*`, `cloudflare_app/public/index.html`, `cloudflare_app/public/workspace/index.html`.
- Updated source/config: `cloudflare_app/src/worker.js`, `cloudflare_app/src/html_assets.js`, `cloudflare_app/wrangler.toml`, `cloudflare_app/wrangler.staging.toml`, `frontend/vite.config.ts`, `frontend/package.json`, `frontend/index.html`, `frontend/src/router.tsx`, `frontend/src/site.tsx`, `frontend/src/features/site/{SiteApp,Auth}.tsx`, `frontend/src/features/app/{AppShell,Connections,Leads,Overview,Tools}.tsx`, `tools/{build_html_assets.py,dev_server.mjs,verify_staging.mjs}`, `.github/workflows/{ci.yml,deploy-worker.yml}`.
- Updated tests: `tests/test_frontend_integration.mjs`, `tests/test_worker_e2e.mjs`, `tests/test_pass4.mjs`, `tests/test_v7_1.py`, `client_v7_1/tests/test_rentasweep_tui.py`.
- Updated docs: all `docs/pass4/PASS4_*.md`, `README.md`, `DEPLOYMENT_CHECKLIST.md`, `docs/API_CONTRACT.md`, `docs/STAGING.md`, engineering/quality/tracker docs.
- Removed from active build: `cloudflare_app/public/next/*`, legacy `cloudflare_app/public/*.html` pages except `hq.html` and `404.html`; preserved in `legacy_frontend/public/` and the previous archive.

## 8. Verified / simulated / externally unverified / blocked

**Verified locally (real code paths, local SQLite, Chromium):**
- All suites in section 6 and all browser checks in section 6.
- Canonical root routing, direct navigation, refresh, redirects, auth guard, magic link, one-time code, sign-out, device deep links, history, responsive overflow, axe, session cookie, discovery job + Save + duplicate + persistence + Leads, Connections display and secret boundary.
- Archive extraction, file inventory, exclusion scan, checksum.

**Locally simulated (mocked external I/O):**
- Serper, SerpApi and DuckDuckGo HTTP responses (unit tests and browser probe).
- Candidate website fetches (mock clinic HTML in tests and browser probe).
- Admin provisioning stands in for real email delivery (`/api/admin/users/provision` returns code/magic URL).

**Externally unverified or blocked (owner action required; see `PASS4_OWNER_ACTIONS.md`):**
1. Cloudflare staging deployment, routing rules and real D1 behavior (no `CLOUDFLARE_API_TOKEN`/account id).
2. Live Serper and SerpApi keys/quotas; DuckDuckGo free fallback got HTTP 403 from this sandbox.
3. Real email delivery (Resend/Brevo), expiry and replay against a real inbox.
4. OWNER `/hq` manual walkthrough on Cloudflare staging.
5. Windows PowerShell install, Termux device, macOS binary, Linux real-machine install.
6. Fresh `v1.1.2` GitHub release assets and checksums; GitHub Actions execution.
7. Firefox, WebKit/Safari, physical mobile device, screen reader (NVDA/VoiceOver).
8. Production deploy, DNS, production secrets and production D1: prohibited without explicit owner approval; not touched.
9. Canonical Master Project Vault file is absent from the repository/workspace; not claimed as updated.

## 9. Sign-off terms

- This audit certifies the local candidate and the evidence above only.
- Do not describe this as a production release.
- Production deploy needs the owner actions in `PASS4_OWNER_ACTIONS.md` and explicit approval.
