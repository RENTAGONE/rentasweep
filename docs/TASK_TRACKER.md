## V1.4 master build slice (uncommitted)

- Device pairing gets dedicated rate buckets; CLI demo no longer pairs on every command; coordinate places and repeat commands keep real input; READY shows country/pack and coordinates.
- Usage ledger plus atomic guarded increments and opt-in runtime caps; `/api/usage`; usage in `/api/auth/me` and signed session. Proposal values are not live until the owner saves them in HQ.
- DNC enforced on add-manual, export and webhook push.
- Discovery v1 plan preview and multi-country/location/niche jobs with target scopes, partitions, dedupe and warnings; web composer, plan JSON download and single-query CLI command.
- Audit engine v9.0.0 with archetype applicability, evidence items, coverage and honest wording.
- HQ tab error reset, grouped searchable config, pack archive/restore/impact, field-bound provision errors, jobs empty vs error state, rule cards, configured vs verified diagnostics.
- Frontend contact label fix, audit cards, pricing cards, optional fields disclosure, account usage. CLI status shows monthly/burst limits when set.
- New `tests/test_v14.mjs` (57 checks); updated existing tests for version, delete confirmation, contact label and DNC error copy.
- Final verification 2026-12-23: headless Chromium desktop/mobile checks on pricing, Discovery, Audits, Leads, Account, device approval and every HQ tab; fixed D14 DNC error copy, D15 HQ rule version, D16 diagnostics notes, D17 invalid provision email. Local workerd + D1 schema apply passed; `tools/verify_v14_staging.mjs` 39/39; `tools/verify_v14_load.mjs` 13/13 with measured numbers; full regression passed (Node suites, Python 61 + TUI 80, frontend 26 + build, installer syntax).
- Release blockers before production: remote Cloudflare staging deploy and D1 migration, controlled live provider test, production country-pack review, real email delivery if email auth is enabled. Legacy CLI ledger wiring is required before enabling proposed caps.
- Reports and handoff manifest in `docs/v1.4/`, including `V14_TEST_REPORT.md` and `V14_RELEASE_HANDOFF.md`. No deploy, migration, commit or push.

# RentaSweep Living Task Tracker

Updated: 2026-12-20 after Pass 4 (Phase 1 Starter completion). This file records exact progress, blockers, and next actions so work can resume without repeating earlier steps. Pass 4 evidence: `docs/pass4/PASS4_INDEPENDENT_RELEASE_AUDIT.md`; Pass 3 evidence: `docs/quality/independent_release_audit_v1.1.2.md`.

Status values: DONE (code + check evidence), PARTIAL (some evidence missing), BLOCKED (external dependency), OPEN (not started), VERIFIED-STAGING-LOCAL (real Worker + SQLite D1 shim only), NOT-VERIFIED.

## Current execution summary

- Master directive received: finish product gaps, verify them, update the rulebook and trackers, and prepare a clean release package without asking the owner to repeat information.
- Earlier Phase 1 frontend integration, bug fixes, and master directive pass 2 are preserved (BUG-01, 02, 04, 05, 06, 08, 09, 10, 12, N-01, logout revocation, DNC delete, rate-limit bucket, support email, CLI dependency and installer fixes).
- Master directive pass added: signup verification before a session (BUG-07), CSV formula safety with phone preservation, FREE/PRO agency-profile tier rules (S-01), installer assertion correction, public metadata/SEO and OG image, SVG metadata cleanup, changelog content, CI workflow, manual-only deploy workflow with prechecks, release workflow checksum verification and default tag `v1.1.2`, version bump to `1.1.2` in Wrangler config, brand asset manifest, browser re-probe including HQ unlock/lock/replay, docs/tracker refresh, and a new clean archive.
- Independent certification pass adds: fixes A-01 to A-08 (signed CLI timestamp/nonce on all signed routes; suspended/hold on signed/DNC paths; PRO clear webhook; `/hq` HEAD cloak; email provider HTTP status fail-closed; no internal `detail` on unhandled errors; leftover `xmlns:c2pa` removed; stale docs corrected), new e2e/remediation regressions, 54-check independent API probe, 53-check Chromium browser probe, parsed export revalidation, Linux source install smoke, `docs/quality/independent_release_audit_v1.1.2.md`, and archive `rentasweep-v1.1.2-rc-certified.zip` with `.sha256` sidecar.
- Pass 4 adds: web discovery jobs (`POST/GET /api/discovery/jobs`, `GET /api/discovery/jobs/:id`) with persisted `jobs` state and the Serper -> SerpApi -> DuckDuckGo waterfall; `GET /api/providers`; workspace `/discovery` and `/connections` pages; 37-check `tests/test_pass4.mjs`; the `auditExternal` HTML return bug fix; Pass 4 report set in `docs/pass4/`; archive `rentasweep-v1.1.2-pass4.zip` with sidecar. The Pass 3 archive is unchanged.
- No production deploy. No Cloudflare staging deploy. No schema migration. `/hq` page source was not modified in Pass 3 or Pass 4.

## Work items

| ID | Task | Priority | Status | Evidence / notes | Next action |
| --- | --- | --- | --- | --- | --- |
| R-001 | Create persistent engineering/design/product/quality rulebook | P1 | DONE | `docs/RentaSweep_Master_Engineering_Constitution.md` and linked docs | Keep updated on behavior changes |
| R-002 | Create architecture map and configuration inventory | P1 | DONE | `docs/engineering/architecture_map.md`, `configuration_inventory.md` | Update when routes/config change |
| R-003 | Create living tracker and release acceptance matrix | P1 | DONE | This file and `docs/quality/release_acceptance_matrix.md` | Update after each work block |
| BUG-01 | Status route erased omitted note/deal fields | P1 | DONE | Worker partial update; e2e checks pass | None |
| BUG-02 | Landing 768 px overflow | P2 | DONE | CSS breakpoint fix; browser probe 0 overflow at 1440/768/390/360 | Recheck after CSS changes |
| BUG-03 | Logout did not revoke copied session cookie | P2 security | DONE | `revoked_session:<hash>` row in `sessions`; new cookies use `id.nonce.signature` (legacy two-part cookies still accepted); replay rejected with 401 `TOKEN_ROTATED`; fresh cookie after logout works | Verify on Cloudflare staging after deploy |
| BUG-04 | Drawer did not show structured findings | P2 | DONE | `leadFindings` parser + unit test + browser check | None |
| BUG-05 | Brand link accessible-name mismatch | P2 a11y | DONE | aria-label removed; axe 0 in latest probe | Re-run axe after frontend changes |
| BUG-06 | DNC duplicates and no remove action | P2 | DONE | Dedupe + `POST /api/dnc/delete` + Tools remove UI + e2e isolation check | None |
| BUG-07 | Signup creates session before email verification | P2 security/product | DONE | New signup creates `status='pending'` and sets no cookie; returns `verification_required:true`; `/api/auth/verify` activates the user before issuing the cookie; pending sessions get `ACCOUNT_PENDING` / `/api/auth/me` `EMAIL_NOT_VERIFIED`; signup returns `503 EMAIL_NOT_CONFIGURED` without a provider; provider non-2xx returns `502 EMAIL_SEND_FAILED` with no cookie; e2e checks pass. Live provider delivery NOT-VERIFIED. | Configure staging email provider and test real delivery |
| BUG-08 | Month reset label wrong | P3 | DONE | `formatDate("2026-12")` unit test | None |
| BUG-09 | Paired device name/ID wrong | P3 | DONE | Worker stores device name; CLI sends `device_name`; `/api/auth/me` uses `device_hash AS device_id` | Verify new pairing on a real device |
| BUG-10 | Mobile topbar brand collision | P3 | DONE | CSS gap/padding fix; browser probe 0 overflow at 360/390 | Recheck mobile |
| BUG-12 | `/api/auth/me` 10/min rate limit locked workspace reloads | P3 policy | DONE | Separate 60/min bucket; e2e burst check (12 reloads) passes | Reconfirm over 60/min returns 429 |
| BUG-13 | Signed-out landing logs expected 401 probe | P3 noise | OPEN low | Harmless browser network entry; HttpOnly cookie prevents client check; probe filters expected 401/403 auth responses | Leave or add a non-authenticated config hint later |
| BUG-14 | Manual lead without website gets score 100 | P3 | RESOLVED AS INTENDED | Docs define missing website as maximum 100 friction | None |
| S-01 | PRO can call agency profile route | P3 decision | DONE | FREE gets `403 TIER_LOCKED`; PRO can save Proof Card branding fields and clear a stored `webhook_url`, but non-empty webhook or key rotation gets `403 TIER_LOCKED`; AGENCY/OWNER retain full access; remediation tests + independent probe pass | None |
| S-02 | Login link shown when email auth off | P3 truth | DONE | Header hides Log in and Create account when `email_auth_enabled=false`; landing hides Create account and shows unavailable note; signup form disabled with truthful banner; browser check passes | None |
| S-04 | Legal support email differed from runtime support email | P2 truth | DONE | Legal and 500 page use runtime `support_email` | None |
| UI-01 | Public metadata and SEO | P2 | DONE | Canonical `/` has `robots=index,follow`, description, canonical `/`, OG/Twitter tags, favicon, manifest; workspace stays noindex; browser check passed. Canonical is fixed to `/next/` because the site uses hash routes. | Recheck after public page edits |
| UI-02 | Brand assets and OG image | P2 | DONE | C2PA metadata block and leftover `xmlns:c2pa` namespace attribute removed from 4 SVGs; `html_assets.js` regenerated; `og-card.png` 1200x630 rendered from `og-card.svg` with headless Chromium and viewed; manifest lists 192/512 PNG icons; `docs/design-system/brand_assets.md` updated with current byte sizes | Regenerate OG PNG if card copy changes |
| UI-03 | Changelog content | P3 truth | DONE | Current `v1.1.2` entry and descriptions added in `content.ts`, `SiteApp.tsx`, and legacy `changelog.html`; browser check passed | Keep current with released changes |
| CLI-01 | Requirements omitted imported `requests` and optional XLSX package | P1 CLI | DONE | `requirements.txt` includes rich, requests, openpyxl; installer always installs them | Publish new release bundle |
| CLI-02 | Windows installer pointed at missing 404 exe | P1 CLI | DONE (static) | `install.ps1` downloads `rentasweep-client.tar.gz`, venv, launchers; Windows execution NOT-VERIFIED | Test on a real Windows machine |
| CLI-03 | Release workflow did not publish the source bundle installers use | P1 CLI | DONE (workflow static) | `build-macos.yml` runs `tools/package_cli.py`, writes flat `SHA256SUMS.txt`, uploads assets, downloads and checks checksums after upload; default tag `v1.1.2` | Run workflow on next tag; verify GitHub release |
| CLI-04 | CLI pairing did not send device name | P3 | DONE | `start_pairing` sends `device_name` | Browser/CLI check |
| CLI-05 | macOS/Linux/Termux source install works | P1 CLI | VERIFIED-STAGING-LOCAL (Linux) | Packaged bundle -> install.sh -> `rentasweep --version` and alias pass; real Termux NOT-VERIFIED | Test on Termux device |
| CLI-06 | Windows source install | P1 CLI | NOT-VERIFIED | PowerShell syntax not runnable here | Test on Windows |
| CLI-07 | Compiled macOS binary workflow | P2 | NOT-VERIFIED | Workflow exists; cannot run macOS runner here | Tag build on GitHub |
| CLI-08 | CLI version and app version policy | P3 | DONE (documented) | Keep CLI `__version__` 1.0.0 (installer asset line) and app/Worker version `1.1.2` (`wrangler.toml` `LATEST_VERSION`); frontend `package.json` stays private 0.1.0. Release tag default is `v1.1.2`. Documented in `docs/quality/change_log.md` and `cli_compatibility_matrix.md`. | Bump CLI version only with a separate CLI compatibility review |
| CI-01 | CI workflow | P1 release | DONE (workflow static) | `.github/workflows/ci.yml` runs on push, pull request, manual dispatch: Node, frontend test/build, five Worker/integration suites, Python suites, `sh -n install.sh`, CLI bundle `--verify`. GitHub Actions run NOT-VERIFIED here. | Push and observe first CI run |
| CI-02 | Deploy workflow safety | P1 release | DONE (workflow static) | `.github/workflows/deploy-worker.yml` is `workflow_dispatch` only; runs all tests, frontend build, installer syntax, CLI bundle verify before remote schema and deploy; no push trigger. Workflow run NOT-VERIFIED here. | Owner adds Cloudflare secrets and runs manually on staging first |
| DOC-01 | Customer docs updated to current commands/install | P2 | DONE | `SiteApp docs`, `SETUP_GUIDE.md`, `README.md` | Keep in sync with CLI |
| DOC-02 | API contract updated for new routes/limits | P2 | DONE | `docs/API_CONTRACT.md` updated for pending signup, verify activation, pending errors, CSV safety, agency profile tiers | Keep in sync with Worker |
| TEST-01 | Full automated suite after this pass | P1 | DONE | See verification block below | Re-run after any further edit |
| TEST-02 | Cloudflare staging deploy and live smoke tests | P1 | BLOCKED | No `CLOUDFLARE_API_TOKEN` / account in workspace | Add project secrets, create D1, set secrets, deploy staging |
| TEST-03 | Email OTP and magic-link flows | P1 | BLOCKED (delivery), DONE (mocked flow) | No email provider configured locally; Worker e2e uses mocked provider fetch with `RESEND_API_KEY` and captures OTP; local browser has email auth off | Configure staging Resend/Brevo and test delivery + expiry |
| TEST-04 | WebKit/Safari and screen-reader testing | P2 | NOT-VERIFIED | WebKit libraries unavailable; no screen reader | Run on real macOS/iOS and NVDA/VoiceOver |
| TEST-05 | Real discovery provider live run | P2 | NOT-VERIFIED | No Serper/SerpApi key in workspace; free provider depends on live DuckDuckGo | Run controlled fixture and one approved live provider test |
| TEST-06 | Proof Card live Cloudflare routing and view tracking | P1 | VERIFIED-STAGING-LOCAL (Worker), NOT-VERIFIED (Cloudflare) | Local Worker test; production still old | Verify after staging deploy |
| TEST-07 | HQ manual visual and workflow audit | P2 | DONE (automated browser local), NOT-VERIFIED (Cloudflare) | `/hq` page source untouched; Worker cloaks GET and HEAD for anon/non-owner; Chromium + independent probe: 404 cloaked, owner gate, unlock, HttpOnly/SameSite=Strict admin cookie, cookie alone 403, lock, old admin cookie replay 403 | Manual OWNER walkthrough on staging after deploy |
| OPS-01 | Remove screenshot/raw test bloat from repo and archive | P1 hygiene | DONE | Caches, `.staging`, temp probes/captures removed; `rentasweep-v1.1.2-rc-certified.zip` extracted and inspected; excludes test artifacts and screenshots | Recheck archive listing on any rebuild |
| TEST-08 | Local staging browser probe after fixes | P1 | DONE (Chromium headless, local staging) | Certification pass: 53/53 checks passed; landing 1440/768/390/360, overview/leads/tools 1440/768/390/360 all 0 overflow; axe 0 violations on landing/docs/overview/leads/tools; 0 unexpected console errors; lead drawer focus/Escape/status+note save persistence, Add lead dialog validation/Tab trap/Escape/focus return, HQ unlock/lock/replay passed; 7 expected 401/403 auth responses only | Not re-run in Firefox/WebKit or with screen reader |
| TEST-09 | Export file validation | P1 | DONE | Certification pass on real local staging: Worker CSV/JSON, CLI CSV/JSON/XLSX, legacy `storage.export_csv`; parsed with Python csv/json/openpyxl. CLI export 4 fixture leads including formula/phone rows; `=SUM(1,1)` -> `'=SUM(1,1)` in tabular exports, XLSX cell type `s`; legacy CSV names `'=SUM(1,1)`, `'-2+3`, phone `+880 1712-345678` kept; CLI XLSX neutralized `+1+cmd|' /C calc'!A0`; JSON raw; no generated files in repo. | None |
| REL-01 | Release candidate package and rollback/runbook | P1 | DONE | `docs/quality/release_candidate_v1.1.2.md` lists artifacts, checks, rollback, owner actions; archive `rentasweep-v1.1.2-rc-certified.zip`; SHA-256 in `.sha256` sidecar | Execute after staging credentials exist |
| AUD-01 | Signed CLI query/DNC/score replay and stale timestamp | P1 security | DONE | All signed routes require timestamp and single-use nonce (`worker.js:541-579`, `1160-1215`); e2e 396/396; probe 54/54 | None |
| AUD-02 | Suspended/hold checks on signed and DNC paths | P1 security | DONE | Signed list/DNC reject blocked users; DNC add/delete return 403 on hold (`worker.js:1612`, `3600-3672`); probe + e2e pass | None |
| AUD-03 | PRO could not clear stored webhook | P2 product | DONE | Empty `webhook_url` clears for PRO; non-empty stays `TIER_LOCKED`; remediation 40/40 + probe | None |
| AUD-04 | Non-owner HEAD `/hq` returned 200 | P2 security | DONE | Cloak check covers GET and HEAD (`worker.js:5108`); e2e + probe | None |
| AUD-05 | Signup ignored email provider HTTP failure | P2 product | DONE | Resend/Brevo return `response.ok`; mocked 503 gives 502 `EMAIL_SEND_FAILED`, no cookie, pending row; live delivery NOT-VERIFIED | Configure staging provider and test real delivery/failure |
| AUD-06 | Unhandled errors exposed internal `detail` | P2 security hygiene | DONE | Top-level catch returns only `INTERNAL_ERROR`; logs server-side | None |
| AUD-07 | Leftover `xmlns:c2pa` on four SVGs | P3 brand | DONE | Attribute removed; `html_assets.js` regenerated; grep clean; sizes 212/330/212/419 bytes | None |
| AUD-08 | Rulebook/API contract stale statements | P2 docs | DONE | Architecture flow 1, cookie format, signed request rules, HEAD cloak, 500 shape, brand sizes updated | Keep in sync with Worker |
| AUD-09 | Independent audit report and discrepancy register | P1 release | DONE | `docs/quality/independent_release_audit_v1.1.2.md`; decision B with explicit owner blockers | Complete owner actions before stable release |
| P4-01 | Web discovery workflow and API | P1 product | DONE (mock/local; live provider NOT VERIFIED) | `POST/GET /api/discovery/jobs`, `GET /api/discovery/jobs/:id`; persisted `jobs`; waterfall Serper -> SerpApi -> DuckDuckGo; DNC/dedupe/SSRF audit/canonical score; 37/37 `test_pass4.mjs`; browser real request showed honest DuckDuckGo HTTP 403 failure | Configure live provider key on staging and run a discovery job |
| P4-02 | Workspace Discovery page | P1 frontend | DONE (local staging browser) | `/workspace/discovery`; validation, job state, candidate table, Save via add-manual, recent runs reopen; 23/23 browser probe; axe 0; 0 overflow 360-1440 | Recheck Save in browser with real provider candidates |
| P4-03 | Provider status and Connections page | P1 product | DONE (local staging) | `GET /api/providers` booleans only; `/workspace/connections`; server-key boundary documented; no key inputs | Configure staging secrets and confirm status display |
| P4-04 | `auditExternal` returned empty HTML on live audits | P1 product truth | DONE | Declared `html` before `try` and returned it; discovery/add-manual/sandbox now produce HTML-derived findings; existing Worker suites still pass | Recheck `/api/sandbox` and add-manual on staging |
| P4-05 | Pass 4 report set and docs refresh | P1 release | DONE | 14 `docs/pass4/PASS4_*.md` files; updated API contract, architecture map, matrices, limitations, changelog, release note, README | Keep in sync with future work |
| P4-06 | Pass 4 archive and sidecar | P1 release | DONE | `rentasweep-v1.1.2-pass4.zip` + `.sha256`; extracted and diffed against `repo/`; excludes secrets/caches/probes/screenshots | Owner staging review |
| P4-07 | Master Project Vault reconciliation | P2 records | BLOCKED (no vault file exists in repo/workspace) | Baseline and audit state the gap; project docs updated instead | Owner must decide the vault location and copy records |

## Verification block (independent certification pass)

Environment: Linux container, Node v24.22.1, npm 11.19.1, Python 3.12.3, local staging Worker + SQLite D1 shim (real `worker.js`), Chromium headless shell 161, mocked provider fetch. No Cloudflare edge. Full commands and results: `docs/quality/independent_release_audit_v1.1.2.md`.

| Command | Result |
| --- | --- |
| `node tests/test_worker.mjs` | 10/10 passed |
| `node tests/test_worker_e2e.mjs` | 396/396 passed |
| `node tests/test_staging_security.mjs` | 39/39 passed |
| `node tests/test_remediation.mjs` | 40/40 passed |
| `node tests/test_frontend_integration.mjs` | 35/35 passed |
| `cd frontend && npm test` | 24/24 passed, 0 skipped |
| `cd frontend && npm run build` | passed; assets `app-C0yZ50tj.css`, `site-JNbudcMO.js`, `workspace-EOiLJHrz.js`, `app-qXvLL-o1.js` |
| `python3 -m unittest discover -s tests -p 'test_v7_1.py'` | 58/58 passed |
| `python3 -m unittest discover -s client_v7_1/tests -p 'test_rentasweep_tui.py'` | 77/77 passed |
| `node tools/seed_staging.mjs` then `node tools/verify_staging.mjs` | 19/19 passed; `.staging` removed after check |
| `python3 tools/package_cli.py --out /tmp/rc-cli.tar.gz --verify` | 57 files, verified `RentaSweep CLI 1.0.0 (python)` |
| `sh -n install.sh` | exit 0 |
| Linux source install smoke from extracted bundle | exit 0; `rentasweep --version` and `rentagone --version` both `RentaSweep CLI 1.0.0 (python)` |
| Independent API probe (`audit_probe.mjs`, temporary outside repo) | 54/54 passed (in-memory SQLite D1 shim, mocked provider) |
| Browser/a11y probe (Playwright Chromium headless shell, local staging, temporary outside repo) | 53/53 passed; axe 0 on 5 pages; 0 overflow at 360-1440; 0 unexpected console errors (7 expected 401/403 auth probes); drawer/dialog keyboard/focus and save persistence passed; HQ unlock/lock/replay passed |
| Export validation via real local staging signed API + legacy helper | Worker CSV/JSON, CLI CSV/JSON/XLSX, legacy CSV parsed; formula safety and phone `+` preservation pass; JSON raw; no generated files in repo |
| `python3 tools/build_html_assets.py` | Deterministic after regeneration; embedded SVG assets match cleaned SVGs; legacy page content unchanged |
| Workflow static inspection (`ci.yml`, `deploy-worker.yml`, `build-macos.yml`) | Structure and triggers valid; GitHub Actions run NOT-VERIFIED |
| Version/asset metadata checks | `1.1.2` / `1.1.2-staging` / CLI `1.0.0` / frontend `0.1.0`; manifest icons exist; OG 1200x630 20,316 bytes; no C2PA namespace; canonical `/`; workspace `noindex` |

Not verified: Cloudflare staging/production deploy, real email delivery, Windows PowerShell install, real Termux device, real macOS binary, WebKit/Safari, Firefox after the latest changes, screen reader, paid SERP providers, GitHub Actions run and fresh GitHub release download.

## Verification block (Pass 4)

Environment: Linux container, Node v24.22.1, npm 11.19.1, Python 3.12.3; local staging Worker + SQLite D1 shim; mocked providers/websites for discovery tests; Chromium headless shell for browser check.

| Command | Result |
| --- | --- |
| `node tests/test_worker.mjs` | 10/10 passed |
| `node tests/test_worker_e2e.mjs` | 396/396 passed |
| `node tests/test_staging_security.mjs` | 39/39 passed |
| `node tests/test_remediation.mjs` | 40/40 passed |
| `node tests/test_pass4.mjs` | 37/37 passed (discovery/provider checks) |
| `node tests/test_frontend_integration.mjs` | 37/37 passed |
| `cd frontend && npm test` | 24/24 passed, 0 skipped |
| `cd frontend && npm run build` | passed; assets `app-C0yZ50tj.css`, `app-Dtp61CGr.js`, `site-Cqo4M3yL.js`, `workspace-BKFXDXVA.js` |
| `python3 -m unittest discover -s tests -p test_v7_1.py` | 58/58 passed |
| `python3 -m unittest discover -s client_v7_1/tests -p test_rentasweep_tui.py` | 77/77 passed |
| `node tools/seed_staging.mjs` then `node tools/verify_staging.mjs` | 19/19 passed |
| `python3 tools/package_cli.py --out /tmp/p4-cli.tar.gz --verify` | 57 files; verified `RentaSweep CLI 1.0.0 (python)` |
| `sh -n install.sh` | exit 0 |
| Chromium browser probe, local staging (temporary outside repo) | 23/23 passed; axe 0 on Discovery and Connections; 0 overflow 360-1440; real Discovery submit returned Failed with DuckDuckGo HTTP 403 recorded honestly; recent job persisted and reopened; no unexpected console errors |
| Archive check | `rentasweep-v1.1.2-pass4.zip` extracted and `diff -qr` against `repo/` (excluding dependencies/caches) empty; forbidden path scan clean; `.sha256` sidecar verified |

Not verified: Cloudflare staging/production, live email delivery, live Serper/SerpApi/DuckDuckGo results, Windows/Termux/macOS devices, WebKit/Safari, Firefox on new pages, screen reader, GitHub Actions run and fresh `v1.1.2` release assets, manual OWNER `/hq` on Cloudflare staging.

## Open owner decisions and actions

1. Add Cloudflare staging credentials as project secrets, create the staging D1, and set staging secrets.
2. Configure a staging email provider (`RESEND_API_KEY` or `BREVO_API_KEY` and `EMAIL_FROM`) and test real OTP/magic-link delivery.
3. Publish a fresh CLI release (`v1.1.2`) from this tree; `v1.0.1` has the old bundle. Run `build-macos.yml` and verify assets/checksums.
4. Run the manual-only deploy workflow on staging first; then approve any production deploy. None is made here.
5. After staging deploy, run the manual OWNER `/hq` walkthrough on the Cloudflare staging URL (anonymous/non-owner GET and HEAD 404, unlock, cookie attributes, lock, replay 403).
6. Product decisions from earlier passes are resolved in code: BUG-07 verification-before-session and S-01 PRO branding with agency-only webhook/key rotation.

See `docs/quality/independent_release_audit_v1.1.2.md` section 9 for the exact owner action list. Final decision: **B. RELEASE CANDIDATE READY WITH EXPLICIT OWNER BLOCKERS**.

## Resume instructions

If work resumes, read this file and `docs/quality/release_acceptance_matrix.md` first. Do not repeat completed items. Start from the first OPEN, PARTIAL, or BLOCKED item with an unblocked next action. Keep all commands and evidence current.

## Pass 4 final delivery (2026-12-20, second archive)

- Canonical frontend migration executed locally: React app at `/` and `/workspace/*`; `/next/*` and legacy `*.html` redirect 301; hash URL and magic-link compatibility; `/device` and `/workspace/device`; legacy pages moved to `legacy_frontend/public/`; `NEW_FRONTEND_ENABLED` removed; Vite base `/` writes `cloudflare_app/public/{index.html,workspace/index.html,assets/*}`; `html_assets.js` exports only `hqHtml`, `notFoundHtml`, `staticAssets`.
- Audit fix: `stale_copyright` parses all `20xx` years and flags max year < 2024; `tests/test_html_audit.mjs` 16/16 fixtures.
- Discovery hardening: `null`/array JSON body -> 400; per-candidate audit failure -> `unreachable` fallback; tests expanded to 51 (`test_pass4.mjs`).
- Connections displays server `modes` and `user_keys_supported`; no key values.
- Final verification from extracted `rentasweep-v1.1.2-pass4-final.zip`:

| Command | Result |
| --- | --- |
| `node tests/test_worker.mjs` | 10/10 passed |
| `node tests/test_worker_e2e.mjs` | 394/394 passed |
| `node tests/test_staging_security.mjs` | 39/39 passed |
| `node tests/test_remediation.mjs` | 40/40 passed |
| `node tests/test_pass4.mjs` | 51/51 passed |
| `node tests/test_html_audit.mjs` | 16/16 passed |
| `node tests/test_frontend_integration.mjs` | 57/57 passed |
| `cd frontend && npm test` | 24/24 passed, 0 skipped |
| `cd frontend && npm run build` | passed; assets `app-C0yZ50tj.css`, `app-BoXpzMWf.js`, `site-B4cn8xcb.js`, `workspace-SPYm55sA.js` |
| `python3 -m unittest discover -s tests -p test_v7_1.py` | 58/58 passed |
| `python3 -m unittest discover -s client_v7_1/tests -p test_rentasweep_tui.py` | 77/77 passed |
| `node tools/seed_staging.mjs` then `node tools/verify_staging.mjs` | 21/21 passed |
| `python3 tools/package_cli.py --out /tmp/rentasweep-cli-final.tar.gz --verify` | 57 files; `RentaSweep CLI 1.0.0 (python)` |
| `sh -n install.sh` | exit 0 |
| Chromium browser probe, local staging (mock provider/website preload outside repo) | 48/48 passed; axe WCAG A/AA 0 on `/`, Discovery, Connections; 0 overflow 1440/768/390/360; SQLite job + 2 saved leads |
| Archive check | `rentasweep-v1.1.2-pass4-final.zip` extracted, `diff -qr` against `repo/` clean, sidecar verified, exclusion scan clean, 15 reports |

Remaining blockers/owner actions: `docs/pass4/PASS4_OWNER_ACTIONS.md`. Pass 5 not started. No production deploy, commit or push.


## Pass 4 finalization: legacy frontend removed (2026-12-21, final clean archive)

- Legacy frontend removed completely: `legacy_frontend/`, old HTML pages/assets, `cloudflare_app/public/lists.js`, `tools/frontend_verify/`.
- Worker: removed `LEGACY_HTML_REDIRECTS`, `/next*` 301, `/app`/`/app.html` 301; added `/index.html` to `PUBLIC_APP_ROUTES`; retired paths now return the branded 404.
- Frontend: history-only router; old hash shim removed; rebuilt assets `app-C0yZ50tj.css`, `app-Djm0f0Fv.js`, `site-BUqSlmNG.js`, `workspace-Ohq8KIi8.js`.
- Retained on purpose: `/hq`, `/hq.html`, `/admin`, `/p/:id`, `/api/*`, `/install.sh`, `/install.ps1`, `/robots.txt`, `/sitemap.xml`, `hq.html`, `404.html`, `ui.js`, `styles.css`, `sw.js`, `manifest.json`, icons and OG images.
- Docs: new `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md` and `docs/pass4/PASS4_OWNER_TESTING_GUIDE.md`; README, deployment, staging, API, engineering, quality and pass4 docs updated; historical banners corrected.
- Final verification (this source tree): Worker 10/10; e2e 394/394; staging security 39/39; remediation 40/40; Pass 4 51/51; HTML audit 16/16; frontend integration 57/57; frontend unit 24/24; production build passed; Python 58/58; TUI 77/77; staging 21/21; CLI bundle 57 files verified; `sh -n install.sh` exit 0; Chromium browser probe 48/48 (local staging, mocked provider/website fetch).
- Final clean archive: `rentasweep-v1.1.2-pass4-legacy-removed.zip` + `.sha256`. Earlier archives kept unchanged.
- Remaining blockers: Cloudflare staging/D1 (no credentials), live providers, real email, OWNER `/hq` staging walkthrough, real device/OS/browser checks, GitHub Actions, production deploy approval. Owner test steps: `PASS4_OWNER_TESTING_GUIDE.md`. Pass 5 not started.

## Pass 5: complete product rebuild (2026-12-22, owner-testable build)

- Public site: added `/product`, `/how-it-works`, `/pricing`, refreshed landing copy, metadata, sitemap and brand lockup.
- Workspace: rebuilt shell with command palette; added `/workspace/audits`, `/workspace/proof-cards`, `/workspace/billing`, `/workspace/settings`; saved views; lead deep-link fetch; drawer now shows findings, niche findings, phone state, social evidence, listing URL, tags, rules version and audit history with Re-run audit.
- Backend: audit engine v8.0.0 rule registry (30 rules: 13 generic, 17 niche over six families); social extraction and `not_checked` activity; four conservative phone/WhatsApp states; `GET /api/audit-rules`, `GET /api/leads/:id`, `POST /api/leads/audit`, tags on `/api/leads/status`; additive `tags_json` and `audit_history_json` columns; owner jobs/job detail/rules/diagnostics/reports endpoints and extended overview.
- Owner HQ: Jobs, Rules and Diagnostics tabs with real data, read-only rules (no fake toggles), server-side authorization preserved and cloaked for non-owners.
- Brand: clean SVG mark/lockup/mono/light variants, recolored mature rose/cyan tokens, regenerated PNG logo/icons/OG card, updated manifest and HTML metadata.
- CLI/TUI: WhatsApp links require explicit `whatsapp_verified=True` evidence; mobile-only numbers stay unverified; removed unverified mobile `wa.me` links and estimated revenue text from pitch hooks.
- Verification (this source tree): Worker 10/10; HTML audit 16/16; Worker E2E 394/394; Pass 4 51/51; Pass 5 79/79; remediation 40/40; staging security 39/39; frontend integration 70/70; frontend unit 25/25; production build passed; Python CLI 61/61; TUI 77/77; local staging seed/verify 21/21; CLI bundle 57 files verified. Local browser checks covered new public pages, workspace routes, lead detail deep link and HQ unlock with Jobs, Rules, Diagnostics.
- Deliverables: 21 reports in `docs/pass5/`, owner testing guide `docs/pass5/PASS5_OWNER_TESTING_GUIDE.md`, archive `rentasweep-v1.1.2-pass5.zip` plus SHA-256 sidecar.
- Not verified live: Cloudflare staging/D1, provider keys, email delivery, social activity providers, production routing, other browsers/OS/devices, full accessibility scan. Production deploy, commit and push were not performed. Owner actions: `docs/pass5/PASS5_OWNER_ACTIONS.md`.

## V1.7 Phase 1 completion slice 1 (2026-12-23, uncommitted)

- Reconciliation: `docs/v1.7/V17_CURRENT_STATE_AND_REQUIREMENTS_RECONCILIATION.md` and `V17_REQUIREMENTS_TRACEABILITY.md`.
- Fixed legacy CLI ledger gap: `/api/score-and-filter` and `consume_quota` now write idempotent `usage_ledger` rows; root POST and action dispatch fixed so legacy calls reach handlers; legacy client sends `request_id`.
- Fixed cross-country plan gap: active pack zone index rejects a location listed under another country in plan preview, v1 jobs and legacy jobs with `LOCATION_COUNTRY_MISMATCH` before provider work.
- Fixed returning-user routing: signed-in visitor at `/` redirects to `/workspace/overview`; checked in headless Chromium on local dev server; anonymous visitor stays on landing.
- Added `rentasweep plan --file plan.json [--dry-run]` for multi-location and multi-niche plans with scope allocation, pack resolution and mismatch rejection.
- Tests: v14 66 (9 new), TUI 82 (2 new), worker 10, html 16, e2e 395, pass4 51, pass5 79, remediation 40, staging security 39, frontend integration 70, python 61, frontend unit 26, build exit 0, installer syntax exit 0.
- Verdict: NOT READY for TRWW or production. Remaining blockers: remote staging and D1, live provider test, real email delivery, production pack review, legal reconciliation and review, real scraping benchmark, full staging browser walkthrough, TRWW accounts and invitations, HQ rule editing. See `docs/v1.7/V17_MASTER_HANDOFF.md` and `V17_OWNER_APPROVALS.md`. No deploy, commit, push, secret, billing or commercial quota change.

## V1.7 Phase 1 completion slice 2 (2026-12-23, uncommitted)

- Worker: runtime config schema and range validation; admin audit events with request id and result; pack upload validation, draft status, coverage state, activate, archive reason and guarded delete; discovery job list/detail session or signed query; request-code 502 EMAIL_SEND_FAILED and event; legacy consume_quota HMAC verify, 15 minute window, 30/min IP limit and optional strict mode; public `/refund` and `/cookies` routes and sitemap entries.
- Usage: reconciliation endpoint, baseline-aware audited adjustment with idempotency and adjustment exclusion from consumption sums; no commercial cap changed (all proposed caps remain 0).
- New admin endpoints: usage/usage/reconcile, usage/adjust, devices, providers, taxonomy, billing, security, data-ops/summary, data-ops/purge-expired, data-ops/export-user, data-ops/delete-user. Data ops export strips api_key_hash; delete requires confirm email and reason, refuses OWNER and branch-with-members, scope note states backups not covered.
- HQ: 7 new tabs (Devices, Providers, Taxonomy, Usage, Billing, Security, Data), config metadata, pack draft and activate, usage adjustment, data operations actions. Rules and taxonomy remain read-only. html_assets regenerated.
- CLI: plan, discover, packs, config allowlist, jobs with signed query, audits connect-only with labelled demo sample, diagnostics, version; DemoApi jobs and sandbox return live:false sample:true; legacy consume signs when secret present and sends request_id.
- Frontend: `/refund` and `/cookies` summaries, footer links, sitemap; rebuilt `site-CfGwV_D8.js`, `workspace-CWdzk1lv.js`, `app-BpSu6AD7.js`, `app-0rkP0KUC.css`.
- Legal: 14 ASCII reconciled drafts in `docs/v1.7/legal/` with owner placeholders and official-source research index; not reviewed by counsel, not published as full policies.
- Tools: `benchmark_scraping.mjs` (21 scenarios, mock 21/21, gated live), `verify_email_live.mjs` (gated real inbox flow), `verify_v17_staging.mjs` (45 checks, local dev server 45/45), `verify_v14_staging.mjs` pack payload fix, `dev_server.mjs` routes.
- Tests final rerun: worker 10, html audit 16, e2e 395, pass4 51, pass5 79, remediation 40, staging security 39, frontend integration 72, v14 66, v17 68, Python core 61, TUI 88, frontend unit 26, build exit 0, installer syntax exit 0, benchmark mock 21/21, local staging script 45/45, browser walkthrough 51/51 with 0 page errors (24 screenshots, evidence outside repo in `release/v1.7/evidence/`), ASCII scan clean.
- Verdict: **READY WITH OWNER BLOCKERS**. Engineering scope locally verified; release to TRWW or production remains blocked by remote staging and D1, live provider key, real email delivery, production pack review, legal review and publication, remote load measurement and TRWW accounts. See `docs/v1.7/V17_MASTER_HANDOFF.md`. No deploy, commit, push, secret, billing or commercial quota change; no Phase 1.1 work started.
