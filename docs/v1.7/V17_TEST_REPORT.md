# V1.7 test report

Date: 2026-12-23
Source state: base import `b9b455a` plus uncommitted V1.7 worktree, branch label `freebuff/5e57152988fded2a0f00c4c5`
Environment: local cloud VM, Node v24.22.1 with node:sqlite D1 shim, Python 3.12.3, Playwright 1.49.1 with headless Chromium 131. Frontend unit tests run with Node test runner; build with Vite.

All results below were rerun after the final source edit. Exit status was checked for every command.

## Suite results

| Suite | Command | Count | Result | Duration |
| --- | --- | --- | --- | --- |
| Worker unit | `node tests/test_worker.mjs` | 10 | 10 passed, 0 failed, exit 0 | 0.2 s |
| HTML audit | `node tests/test_html_audit.mjs` | 16 | 16 passed, exit 0 | 0.3 s |
| Worker e2e | `node tests/test_worker_e2e.mjs` | 395 | 395 passed, exit 0 | 6.5 s |
| Pass 4 | `node tests/test_pass4.mjs` | 51 | 51 passed, exit 0 | 6.4 s |
| Pass 5 | `node tests/test_pass5.mjs` | 79 | 79 passed, exit 0 | 0.4 s |
| Remediation | `node tests/test_remediation.mjs` | 40 | 40 passed, exit 0 | 0.4 s |
| Staging security | `node tests/test_staging_security.mjs` | 39 | 39 passed, exit 0 | 0.4 s |
| Frontend integration | `node tests/test_frontend_integration.mjs` | 72 | 72 passed, exit 0 | 0.4 s |
| V1.4 worker checks | `node tests/test_v14.mjs` | 66 | 66 passed, exit 0 | 0.5 s |
| V1.7 worker checks | `node tests/test_v17.mjs` | 68 | 68 passed, exit 0 | 0.4 s |
| Python core and repo safety | `python3 -m unittest discover -s tests -p "test_v7_1.py"` | 61 | 61 passed, exit 0 | 7.9 s |
| TUI | `python3 -m unittest discover -s client_v7_1/tests` | 88 | 88 passed, exit 0 | 3.4 s |
| Frontend unit | `cd frontend && npm test` | 26 | 26 passed, 0 failed, exit 0 | 0.9 s |
| Frontend build | `cd frontend && npm run build` | n/a | exit 0, 71 modules, built in 1.66 s | 7.5 s |
| Installer syntax | `sh -n install.sh` | n/a | exit 0 | instant |

Node test checks total: 836 across the ten suites above. Python core and TUI total: 149 tests. Frontend unit: 26 tests.

## Additional verification runs

| Check | Result | Evidence |
| --- | --- | --- |
| Benchmark harness offline self-test `node tools/benchmark_scraping.mjs --mock` | 21 of 21 scenarios passed, 0 failed, exit 0; S20 multi-location multi-niche partitions 4 | `release/v1.7/evidence/benchmark_mock.log` |
| V1.7 staging integration script against local dev server on port 3011 with a copy of the seeded SQLite database | 45 of 45 checks passed, cleanup ok, exit 0 | `release/v1.7/evidence/verify_v17_staging_local_devserver.json` |
| Browser walkthrough desktop 1440x900 and mobile 390x844 | 51 of 51 checks passed, 0 page errors, 0 failed requests, exit 0 | `release/v1.7/evidence/browser_walkthrough.json`, screenshots in `release/v1.7/evidence/browser/`, summary in `V17_BROWSER_VERIFICATION.md` |
| ASCII scan of `docs/v1.7/**/*.md` | 0 non-ASCII or em/en dash files | local scan, plus `tests/test_v7_1.py` safety checks |
| Tool syntax checks | `node --check` passed for worker and the three V1.7 tools | local command |

## What the new checks cover

`tests/test_v17.mjs` (68 checks) covers:

- Runtime config schema metadata, integer range validation and valid save, secret masking.
- Admin endpoints and audit events for devices, providers, taxonomy, billing, security and data operations.
- Provider summary keeps configured separate from verified; read-only taxonomy metadata.
- Usage reconciliation baseline: normal lead charge matched, adjustment removes charge and stays matched, repeat request id duplicate, later consumption still matched, adjustment excluded from ledger consumption sums, audit event written.
- Pack upload validation failure saves nothing; valid upload stored as draft; draft visible with coverage state; activate; archive with reason; delete needs typed confirmation; archived pack hidden from active list.
- Plan preview mismatch guard rejects New York under United Kingdom and accepts London under United Kingdom.
- Signed query jobs list, replay rejection and unsigned rejection.
- Legacy `consume_quota` invalid signature, valid signed charge, replay charge 0, strict-mode unsigned rejection.
- Data operations export strips `api_key_hash`; delete needs matching confirm email and reason, protects OWNER and branch-with-members, removes rows; export after delete 404.
- `/refund` and `/cookies` in public routes, sitemap and built frontend bundle.
- Request-code email provider failure returns 502 `EMAIL_SEND_FAILED` with an event; rate limit remains 3 per email per 15 minutes.

`tests/test_frontend_integration.mjs` (72 checks) adds `/refund` and `/cookies` to the public path, sitemap and built bundle checks. `client_v7_1/tests/test_rentasweep_tui.py` (88 tests) adds 6 V1.7 CLI command tests and the two new routes to the expected route list.

`tools/verify_v17_staging.mjs` (45 checks) exercises the running Worker over HTTP against a real D1 deployment or local dev server: owner creation and login, HQ cloaking, config schema and range, new admin views, providers and taxonomy, manual lead charge, reconcile, adjust and idempotent repeat, audit event, pack validation/draft/activate/archive/delete, temporary GB and US guard packs with London accepted and New York rejected, signed job list and replay, signed legacy consume and replay, unsigned legacy behaviour, export/delete user, public legal routes, sitemap and diagnostics. It deletes its test accounts and packs at the end. It was run against the local dev server only; remote staging is blocked.

## Browser walkthrough summary

Tool: Playwright 1.49.1 and Chromium 131, headless. Base URL `http://127.0.0.1:3011` with `tools/dev_server.mjs` and a copy of the seeded SQLite fixture.

- Desktop and mobile anonymous: `/` landing renders, footer links include `/refund` and `/cookies`, `/refund`, `/cookies`, `/privacy`, `/terms` return 200 with readable copy, `/hq` cloaked 404.
- Desktop and mobile PRO: provisioned test account verified, `/` redirects to `/workspace/overview`, workspace overview renders, `/hq` cloaked 404.
- Desktop and mobile OWNER: `/hq` returns 200, admin gate unlocks, all 15 tabs render live data (Overview, Users, Triage, Config, Ops, Jobs, Rules, Diagnostics, Devices, Providers, Taxonomy, Usage, Billing, Security, Data).
- Mobile 390x844: `/`, `/refund` and `/cookies` have no horizontal overflow; workspace overview renders.
- Console noise recorded and explained: 8 expected 401 responses from anonymous `/api/auth/me` probes, 2 `/favicon.ico` 404 responses on cloaked `/hq` pages (dev server has no favicon route), and 2 `/api/admin/config` 403 responses when HQ probes config before the admin gate is unlocked. No page errors and no failed network requests. These are recorded in `browser_walkthrough.json` and are not hidden.

## Not tested

- Remote Cloudflare staging Worker, remote D1, staging backup and rollback, staging load run (`tools/verify_v14_load.mjs` not rerun this slice; V1.4 local numbers remain the latest measured).
- Live Serper, SerpApi or DuckDuckGo requests, live scraping accuracy, cost per accepted lead, geographic or niche precision.
- Real Resend or Brevo email delivery; gated script not run because no key or test inbox exists.
- Production country-pack content and UK-to-New-York behaviour in production data.
- Safari, Firefox, real iOS or Android devices, screen readers, automated accessibility scanner.
- Legal review and publication; full policy pages are not published.
- HQ rule editing, queued discovery pause/resume/cancel/retry, taxonomy editing, TRWW invitations.

Evidence location: workspace `release/v1.7/evidence/` (outside `repo/`, so repository safety scans for `.log`, `.sqlite` and screenshots stay clean).

## Completion update (2026-12-23)

Final suite reruns total 872 Node checks, 88 TUI checks, 26 frontend unit checks and 61 safety and ASCII checks, all passed. Local staging verification passed 45 of 45 checks. Local SQLite backup and restore passed. See `V17_PHASE_1_COMPLETION_REPORT.md` and `release/v1.7/evidence/` for commands and logs.

## Stabilization rerun (2026-12-24)

After the stabilization fixes, all checks were rerun on the final source.

| Suite or check | Count | Result |
| --- | --- | --- |
| Node suites (11 files, including v17 69 and v18 37) | 874 | passed, all exit 0 |
| Python core and repo safety | 61 | passed |
| TUI | 88 | passed |
| Frontend unit | 26 | passed |
| Frontend production build | build | exit 0 |
| Local staging fixture verification | 21 | passed |
| Local v17 staging API script | 45 | passed, cleanup ok |
| Browser v17 desktop and mobile | 51 | passed |
| Browser v18 queue, BYOK, GOD-TIER, HQ | 15 | passed |
| Stabilization browser checks | 16 | passed |
| Local SQLite backup and restore | 1 | passed |

v17 adds an export assertion for saved locations and masked provider keys without ciphertext and deletion assertions for saved locations and provider keys. The stale v17 taxonomy lifecycle assertion was corrected from `read-only` to `managed`. Evidence is under `release/v1.7/evidence/stabilization/`. See `V17_STABILIZATION_AUDIT.md`.
