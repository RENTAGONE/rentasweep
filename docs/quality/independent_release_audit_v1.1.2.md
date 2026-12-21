> Historical Pass 4 Phase 1 record (2026-12-19/20). References to `/next/`, legacy pages in `legacy_frontend/` and `NEW_FRONTEND_ENABLED` below describe the pre-migration state and no longer match the delivered app. Current canonical behavior: React at `/` and `/workspace/*`; the legacy frontend is removed and retired `/next*`, `/app*` or old `*.html` URLs return the branded 404. Assets are in `cloudflare_app/public/assets/`. See `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md`.

# Independent Release Certification Audit - v1.1.2

Date: 2026-12-20. Auditor role: independent pass after the reported Phase 1.1 fixes.

## Decision

**B. RELEASE CANDIDATE READY WITH EXPLICIT OWNER BLOCKERS.**

The source candidate is ready for owner staging verification. It is not approved for production. Cloudflare staging, real email delivery, real Windows/Termux/macOS devices, paid discovery providers, and GitHub release publishing were not verified here. Do not deploy production until the owner actions at the end of this report are complete.

No production deploy, destructive database change, schema migration, commit, or push was made. `/hq` source was not redesigned.

## 1. Baseline

| Item | Observed |
| --- | --- |
| Workspace | `/workspace/chats/5e57152988fded2a0f00c4c5`, project `repo/` |
| Branch / HEAD | `freebuff/5e57152988fded2a0f00c4c5`; HEAD `b9b455a Import cloud project files` (`d2ca917 Initial cloud project`) |
| Worktree | Entire `repo/` is untracked (`?? ./`). No commit or push. This is the same uncommitted state described in the prior pass. |
| Prior archive | `rentasweep-v1.1.2-master-directive.zip`, 1,052,221 bytes, 256 entries, SHA-256 `38c3003cffffa32cebb5d751bc6ef5868d5dea7355d137a8585c8dfd76e9f382` |
| New archive | `rentasweep-v1.1.2-rc-certified.zip`; SHA-256 is in the sidecar `rentasweep-v1.1.2-rc-certified.zip.sha256` |
| Directive | The earlier `promot.md` master directive was an attached document from the previous session and is not stored in `repo/`. The persistent rulebook in `repo/docs/` and the earlier completion report were compared against the code. |
| Rulebook read | `docs/RentaSweep_Master_Engineering_Constitution.md`, `docs/engineering/{architecture_map,configuration_inventory,deployment_rules,testing_rules,security_rules}.md`, `docs/TASK_TRACKER.md`, `docs/quality/{release_acceptance_matrix,security_acceptance_matrix,known_limitations,change_log,release_candidate_v1.1.2}.md`, `docs/API_CONTRACT.md` |

Versions observed: Worker/app `LATEST_VERSION = "1.1.2"` (`cloudflare_app/wrangler.toml:23`), staging `1.1.2-staging` (`wrangler.staging.toml:25`), CLI `__version__ = "1.0.0"`, frontend private package `0.1.0`, Cloudflare app package `1.0.0`, default release tag `v1.1.2`.

## 2. Defects found and fixed in this pass

Each item was reproduced independently before the fix. Tests now cover each one.

| ID | Severity | Finding and reproduction | Fix | Regression evidence |
| --- | --- | --- | --- | --- |
| A-01 | P1 security | Signed CLI query routes (`GET /api/leads`, `GET /api/dnc`) accepted a static signature forever: no timestamp window and no nonce replay check. An independent probe sent timestamp `2020-01-01` and a replayed nonce; both returned 200. `POST /api/dnc` and `/api/leads/sync` accepted replay; `/api/score-and-filter` did not check nonce. | `cloudflare_app/src/worker.js:541-579` adds timestamp/nonce checks and stores single-use nonces in `sessions`; applied to signed query (`handleLeadsList`, `dncUser`), signed DNC body, `/api/leads/sync` (±120 s), and `/api/score-and-filter` (±15 min). | `tests/test_worker_e2e.mjs:2317-2350` stale query, query replay, missing nonce, DNC body replay, sync missing nonce/stale timestamp, score replay; all pass. |
| A-02 | P1 security | Signed CLI paths bypassed account block checks. A suspended user could read leads via a signed query and add/read DNC via signed requests (probe returned 200). Hold accounts could write DNC, against the rule that hold accounts cannot write. | `isAccountBlocked` checks added on signed list and DNC paths (`worker.js:1612`, `dncUser`); `isAccountOnHold` returns `403 ACCOUNT_ON_HOLD` on DNC add/delete (`worker.js:3633`, `3663`). | `tests/test_worker_e2e.mjs:2334-2354` suspended query/DNC and hold DNC add/list checks pass. |
| A-03 | P2 product truth | The prior report claimed PRO can clear `webhook_url`, but a stored webhook stayed in place: the PRO branch re-read the old value. Probe confirmed the value was not cleared. | `handleAgencyProfile` now sets `webhookUrl = ""` when PRO sends an empty `webhook_url`; non-empty still returns `403 TIER_LOCKED` (`worker.js:3787-3855`). | `tests/test_remediation.mjs:245-255` PRO clear and PRO set-denied checks pass. |
| A-04 | P2 security | `/hq` cloaking covered GET only. A non-owner `HEAD /hq` returned 200 (probe), which leaks the protected page's existence/status. | Cloaking check now covers GET and HEAD (`worker.js:5108`). | `tests/test_worker_e2e.mjs:2362-2373` anon/non-owner HEAD 404, owner 200. |
| A-05 | P2 product truth | `dispatchSignInEmail` returned success without checking the provider HTTP response. A 503 from the provider still made signup report success and left the user waiting. | Resend and Brevo calls now return `response.ok` (`worker.js:2248`, `2261`). Success path with a rejected provider returns 502 `EMAIL_SEND_FAILED` and no session. | `tests/test_worker_e2e.mjs:2378-2395` mocked 503 provider check passes. Live delivery still NOT-VERIFIED. |
| A-06 | P2 security hygiene | Unhandled Worker errors returned the internal error message in `detail`, against the rule that clients must not receive internal error text. | Top-level catch now returns `{ok:false,error:"INTERNAL_ERROR"}` and logs the stack server-side (`worker.js:5085`). | Code review; error-path probe showed no stack/SQL text. |
| A-07 | P3 brand hygiene | Four SVGs had no C2PA `<metadata>` block, but kept the unused `xmlns:c2pa` namespace attribute. The prior "C2PA stripped" claim was incomplete. | Removed the attribute from `logo.svg`, `logo-lockup.svg`, `icon.svg`, `og-card.svg`; regenerated `cloudflare_app/src/html_assets.js` so embedded static assets match. | `grep -rilE 'c2pa|xmpmeta|photoshop:' cloudflare_app/public/*.svg` returns no matches. |
| A-08 | P2 documentation | `docs/engineering/architecture_map.md` flow 1 still said signup sets a cookie and email verification is an open decision, contradicting flow 10 and the code. `security_rules.md` and `docs/API_CONTRACT.md` described the old two-part cookie only. | Updated both docs and the API contract for nonce cookies, revocation rows, signed request timestamp/nonce, block/hold checks, and the 500 error shape. | Document review against `worker.js:2172-2395`, `3411-3460`. |

## 3. Independent security verification

Procedure: a temporary probe (`audit_probe.mjs`, outside the archive) imported the real `cloudflare_app/src/worker.js` with the SQLite D1 shim and a fresh in-memory schema. It did not reuse repository test assertions.

Command: `node audit_probe.mjs` (workspace root, Node v24.22.1, in-memory SQLite D1 shim, mocked provider fetch).

Result: **54/54 checks passed** after the fixes. Environment: local in-memory Worker, not Cloudflare.

| Control | Procedure | Actual result | Status | Reference |
| --- | --- | --- | --- | --- |
| Pending signup | POST signup with mocked provider; inspect `Set-Cookie` and row | 200, `verification_required:true`, no `rs_session`; row `pending` FREE | PASS (mock provider) | `worker.js:2297-2379` |
| OTP expiry / replay / duplicate | Expire token, verify; restore, verify; verify again; reuse magic | Expired 401; first 200 + cookie; active; duplicate 401; burned magic 403 | PASS | `worker.js:2172-2209`, `burnToken` |
| Logout revocation | Logout new cookie and legacy two-part cookie; replay both; fresh cookie | Replay 401 `TOKEN_ROTATED` for both; fresh cookie 200 | PASS | `worker.js:2211-2233`, `3411-3450` |
| Token rotation | Bump `token_version`; reuse cookie | 401 | PASS | `worker.js:3411-3435` |
| CSRF | Missing Origin, wrong Origin, wrong Referer, same Origin on `POST /api/leads/bulk` | 403, 403, 403, 200 | PASS | `worker.js:4490-4535` |
| FREE/PRO/AGENCY/OWNER | `/api/auth/me` capabilities and quotas | FREE: 15/0, no webhooks/branding; PRO: 1500/30, branding only; AGENCY/OWNER full | PASS | `worker.js:2467-2535` |
| Agency profile | FREE save; PRO branding; PRO non-empty webhook; PRO clear; PRO key rotate; AGENCY rotate; OWNER webhook | FREE 403; PRO branding 200; PRO hook 403 not stored; PRO clear 200; PRO rotate 403 no hash; AGENCY returns `rk_` once and stores hash; OWNER 200 | PASS (PRO clear fixed here) | `worker.js:3787-3855` |
| `/hq` | Anon/non-owner GET & HEAD; owner GET; unlock wrong/right; vault cookie attrs; admin API with/without both cookies; lock; replay | Anon/FREE 404 both methods; owner 200; wrong secret 403; FREE unlock 403; cookie `HttpOnly; SameSite=Strict`; vault cookie alone 403; both 200; after lock 403; CSP + `X-Frame-Options: DENY` | PASS (HEAD fixed here) | `worker.js:2688-2760`, `5108-5118` |
| DNC ownership | A deletes B row; B list | deleted 0; row remains; owner list only own entry | PASS | `worker.js:3656-3680` |
| DNC blocked/hold | Suspended signed add/list; hold session add/list | Suspended rejected; hold add 403 `ACCOUNT_ON_HOLD`; hold list 200 | PASS (fixed here) | `worker.js:3600-3672` |
| Signed replay/staleness | Stale/replayed signed query; replayed signed DNC; missing nonce; sync; score | All rejected after fix | PASS (fixed here) | `worker.js:541-579`, `1160-1215` |
| CSV/XLSX formula safety | Worker CSV/JSON; real local staging CLI CSV/XLSX/JSON; legacy `storage.export_csv`; parsed with Python `csv`, `json`, openpyxl | `'=SUM(1,1)` and `'-2+3` in tabular exports; XLSX cell type `s`; JSON raw `=SUM(1,1)`; phone `+8801712345678` and `+880 1712-345678` unchanged | PASS (local staging + unit) | `worker.js:1573-1594`, `export_safety.py`, `storage.py:989` |

Limits: rate limits are in-memory per isolate; no durable rate limit test. Device approval stealing/hijack by code guessing was not re-tested beyond existing session-required checks. No Cloudflare edge behavior.

## 4. Functional and integration audit

| Area | Status | Evidence |
| --- | --- | --- |
| Public site and legal pages | Implemented; local staging verified | Browser probe 53/53: landing, docs, changelog, privacy, terms, status, legacy `/privacy` `/terms` `/docs` `/changelog` `/login` `/signup` `/status` all 200 with runtime support email. |
| Authentication and onboarding | Implemented; local/mocked verified; live email NOT-VERIFIED | Signup pending boundary, OTP expiry/replay, verify activation, legacy and nonce cookie logout, disabled signup UI when email off (browser); real provider delivery blocked. |
| Workspace and lead management | Implemented; local staging verified | Browser loaded overview/leads/tools with fixture data; lead drawer opened with focus moved in; Escape closed; note/status save persisted in SQLite; Add lead dialog validation, Tab trap, Escape close and focus return passed. |
| Discovery and URL auditing | Implemented; free/live network NOT-VERIFIED | `audit_engine.js` and sandbox tested offline/fixture; no live paid provider keys. Free DuckDuckGo depends on external network. |
| Score and Money Leaks | Implemented; unit/e2e verified | `tests/test_worker_e2e.mjs` scoring, redaction, findings; browser drawer renders findings. |
| Proof Card create/share/track | Implemented; local staging verified | Worker e2e Proof Card checks + local staging `/p/seedpf78014` 200; view counter incremented by staging verify script. |
| CLI packaging and installation | Implemented; Linux source install verified; Windows/Termux/macOS NOT-VERIFIED | `package_cli.py --verify`: 57 files, `RentaSweep CLI 1.0.0 (python)`; extracted bundle installed with `install.sh` into `/tmp`; both launchers returned version. Windows/macOS/Termux require real devices. |
| Export functionality | Implemented; local staging verified | Worker CSV/JSON, CLI CSV/XLSX/JSON, legacy CSV parsed; formula safety and phone preservation pass. |
| Upgrade and payment workflows | Implemented; mocked/local verified | `test_remediation.mjs` BE-10, `test_worker_e2e.mjs` payments/upgrade requests; live payment rails NOT-VERIFIED. |
| HQ administrative workflows | Implemented; local staging Chromium verified | Probe unlock/lock/replay and browser unlock/lock; manual Cloudflare staging walkthrough pending. |
| Configuration and feature flags | Implemented; unit/local verified | `/api/config` flags, email provider detection, runtime overrides tested; Cloudflare environment NOT-VERIFIED. |

## 5. Build and release verification

Environment: Linux container, Node v24.22.1, npm 11.19.1, Python 3.12.3; frontend and Cloudflare dependencies installed from lockfiles; Chromium headless shell from the environment; local staging server using real `worker.js` + SQLite D1 shim, seeded with `.invalid` fixtures.

| Check | Command / procedure | Actual result | Status |
| --- | --- | --- | --- |
| Worker unit | `node tests/test_worker.mjs` | 10/10 passed | PASS |
| Worker e2e | `node tests/test_worker_e2e.mjs` | 396/396 passed | PASS |
| Staging security | `node tests/test_staging_security.mjs` | 39/39 passed | PASS |
| Remediation | `node tests/test_remediation.mjs` | 40/40 passed | PASS |
| Frontend integration | `node tests/test_frontend_integration.mjs` | 35/35 passed | PASS |
| Frontend unit | `npm test` (in `frontend/`) | 24/24 passed, 0 skipped | PASS |
| Production build | `npm run build` (in `frontend/`) | Passed; assets `app-C0yZ50tj.css`, `site-JNbudcMO.js`, `workspace-EOiLJHrz.js`, `app-qXvLL-o1.js` | PASS |
| Python legacy | `python3 -m unittest discover -s tests -p 'test_v7_1.py'` | 58/58 passed | PASS |
| Python TUI | `python3 -m unittest discover -s client_v7_1/tests -p 'test_rentasweep_tui.py'` | 77/77 passed | PASS |
| Staging verification | `node tools/seed_staging.mjs` then `node tools/verify_staging.mjs` | 19/19 passed | PASS (local staging) |
| CLI bundle | `python3 tools/package_cli.py --out /tmp/rc-cli.tar.gz --verify` | 57 files, verified `RentaSweep CLI 1.0.0 (python)` | PASS |
| Installer syntax | `sh -n install.sh` | exit 0 | PASS |
| Linux source install smoke | Extract bundle to `/tmp/rc-install/src`; `RENTASWEEP_SOURCE_DIR=... sh install.sh`; run both launchers | exit 0; `RentaSweep CLI 1.0.0 (python)` twice | PASS (local bundle, not GitHub download) |
| Legacy HTML asset sync | `python3 tools/build_html_assets.py`; compare hashes | Deterministic output; regenerated once to include SVG cleanup; no legacy page content diff except embedded SVG asset bytes | PASS |
| Workflows | Read `.github/workflows/{ci,deploy-worker,build-macos}.yml`; YAML structure check | `ci.yml` push/PR/dispatch; `deploy-worker.yml` `workflow_dispatch` only; `build-macos.yml` tag/dispatch with flat checksums + download verify | STATIC ONLY (not run on GitHub) |
| Version metadata and assets | Inspect wrangler, `__init__.py`, `package.json`, manifest, `/next/` HTML, OG PNG, SVG grep | 1.1.2 / 1.1.2-staging / CLI 1.0.0 / frontend 0.1.0; OG 1200x630; manifest icons exist; no C2PA metadata; canonical `/next/`; workspace `noindex` | PASS |
| Blueprint/Windows support claims | Static review of `install.ps1` | Downloads `rentasweep-client.tar.gz`, venv, `rentasweep.cmd`/`rentagone.cmd`; no missing exe reference | NOT-VERIFIED on Windows |
| Termux support | TUI profile unit tests; no device | Compact profile tests pass; real Termux NOT-VERIFIED | PARTIAL |
| macOS binary workflow | Static workflow review | Builds PyInstaller binary, smoke tests, uploads and verifies checksums; no macOS runner here | NOT-VERIFIED |

## 6. Browser and accessibility audit

Procedure: temporary Playwright script (`browser_audit/probe.mjs`, outside the archive) used Chromium headless shell 161 against `http://localhost:3000` local staging with seeded fixtures; axe-core run on landing, docs, overview, leads, tools.

Result: **53/53 checks passed**; **axe violations: 0 on 5 pages**; **0 horizontal overflow** at 1440/768/390/360 on landing and overview/leads/tools; **0 unexpected console errors** (7 expected 401 auth probes on signed-out pages).

Verified interactions: public navigation and legal pages; docs commands; signup/login disabled with truthful banners when email auth is off; Proof Card; workspace data load; lead drawer open/focus/Escape; status/note save persisted through the real API; Add lead dialog empty-submit validation, focus trap, Escape close, focus return; first Tab focus visible; anonymous `/hq` cloaked 404; OWNER `/hq` unlock, admin cookie `HttpOnly`/`SameSite=Strict`, lock; JavaScript cannot read `rs_session`.

Not verified: WebKit/Safari, Firefox after the latest change, real screen reader (NVDA/VoiceOver), iOS/Android hardware, live email delivery, Cloudflare staging.

## 7. Discrepancy register against the previous completion report

| Prior claim | Actual before this pass | Resolution |
| --- | --- | --- |
| CLI signature: stale timestamp and nonce replay rejected | True for `/api/session`, `/api/leads/sync`, `/api/score-and-filter`; false for signed queries, signed DNC body, and score replay | Fixed and tested (A-01) |
| Suspended/hold states enforced | Cookie routes enforced; suspended users still used signed query/DNC; hold users could write DNC | Fixed and tested (A-02) |
| PRO may clear `webhook_url` | Code left the old stored value when PRO sent an empty value | Fixed and tested (A-03) |
| `/hq` cloaked for non-owners | GET cloaked; HEAD returned 200 | Fixed and tested (A-04) |
| Signup sends verification; provider failure handled | Provider HTTP status was ignored; 4xx/5xx counted as sent | Fixed; provider 503 mocked test (A-05) |
| No internal error detail to clients | Unhandled errors returned `detail` with the message | Fixed (A-06) |
| C2PA metadata stripped from SVGs | `<metadata>` removed, unused `xmlns:c2pa` attribute remained | Fixed (A-07) |
| Rulebook reflects current signup/session behavior | `architecture_map.md` flow 1 and old cookie format text were stale | Fixed (A-08) |
| Test counts 380/38 | Correct for the prior baseline; new regressions increase counts | Now 396 e2e, 40 remediation |
| All other prior claims (pending signup no cookie, OTP activation/expiry, logout revocation, legacy replay, CSRF, tenant isolation, exports, no bloat) | Reproduced or confirmed | No discrepancy found |

The earlier archive was also missing the regenerated `html_assets.js` after the SVG cleanup. The new archive includes it.

## 8. Remaining limitations and owner blockers

- Cloudflare staging and production are not deployed or tested. No `CLOUDFLARE_API_TOKEN` / account id exists in this workspace.
- Real email OTP/magic-link delivery is not tested. Local staging has email auth off; signup/OTP/magic-link and provider 503 failure use mocked provider fetches only.
- Real provider HTTP responses beyond mocked 200/201/503 are not verified.
- Real Windows PowerShell install, real Android Termux device, real macOS binary, WebKit/Safari, screen reader, Firefox post-change pass, and paid discovery providers are NOT-VERIFIED.
- GitHub Actions workflows and the `v1.1.2` GitHub release were not executed or published.
- GitHub release `v1.0.1` still carries the older CLI bundle; `v1.1.2` assets are not published yet.
- Production `/api/health` remains `1.1.0` until an approved deploy.
- Manual OWNER `/hq` walkthrough on Cloudflare staging and owner production approval remain required.

## 9. Exact owner actions before stable release

1. Add project secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; create an isolated staging D1; set `database_id` and the staging URL in `cloudflare_app/wrangler.staging.toml`.
2. Apply `cloudflare_app/schema.sql` to staging only; set staging secrets: `SESSION_HMAC_SECRET`, `ADMIN_SECRET`, one email provider key (`RESEND_API_KEY` or `BREVO_API_KEY`), `EMAIL_FROM`, `PUBLIC_ORIGIN`.
3. Deploy the staging Worker only; run the smoke list in `DEPLOYMENT_CHECKLIST.md` and test a real signup OTP/magic link with a test inbox, expiry, replay, and logout on the staging URL.
4. Run the manual `Deploy Worker` workflow (or `npx wrangler deploy --config wrangler.staging.toml`) for staging first. Do not run it against production until staging passes.
5. Publish the CLI release by pushing a `v1.1.2` tag or running `build-macos.yml`; verify asset URLs, checksums, and install on real Linux, Windows, and Termux devices.
6. Run the manual OWNER `/hq` workflow on Cloudflare staging: cloak for anon/non-owner, unlock, lock, replay old admin cookie, verify session cookie attributes.
7. Review the production diff, confirm the production `database_id` and real origin, then approve the production deploy. Keep the previous Worker deployment for rollback.
8. After production deploy, confirm `/api/health` reports `1.1.2`, `/next/` metadata and `/og-card.png` load, real signup verification works, CSV/XLSX safety holds, `/hq` unlock/lock works, and the previous deployment can be restored.

## 10. Archive

`rentasweep-v1.1.2-rc-certified.zip` contains the clean source tree only. It excludes screenshots, raw audit JSON, test artifacts, `node_modules`, `.staging`, SQLite databases, logs, caches, and `.env` files. The only images are the brand assets listed in `docs/design-system/brand_assets.md`. The SHA-256 checksum is in `rentasweep-v1.1.2-rc-certified.zip.sha256`.
