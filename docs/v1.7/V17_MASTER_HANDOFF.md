# V1.7 master handoff and Phase 1 release certification

Date: 2026-12-23
Directive: V1.7.0 master Phase 1 completion directive (vt.md)
Repository folder: `/workspace/chats/5e57152988fded2a0f00c4c5/repo`
Branch label: `freebuff/5e57152988fded2a0f00c4c5`
Source state: base import `b9b455a` plus uncommitted worktree changes. Nothing was committed or pushed.
Final verdict: **READY WITH OWNER BLOCKERS**

Meaning of the verdict:

- The Phase 1 release candidate engineering scope is implemented, locally verified and documented. The code, tests, tools, HQ expansion, CLI, legal handoff drafts and runbooks are ready for owner verification.
- The release itself is NOT approved for controlled TRWW testing or production. External owner gates remain blocked: remote Cloudflare staging and D1, live discovery provider, real email delivery, production country-pack review, and qualified legal review and publication. No production deploy, secret change, billing change, commercial quota change, commit, push or tester invitation was performed.
- No PASS below means "tested on remote staging" unless it explicitly says staging. Local PASS means the check ran and succeeded in this workspace against the real Worker code and local D1 shim.

## 1. What was delivered in V1.7

1. Legacy CLI parity and reachability: `/api/score-and-filter` and `consume_quota` write idempotent `usage_ledger` rows; root `POST /` and `/api/session` action dispatch reach the real handlers; legacy client sends `request_id`.
2. Signed and rate-limited legacy `consume_quota`: HMAC verification when a signature is present, 15 minute timestamp window, 30 calls per minute per IP, and optional strict mode `ENFORCE_LEGACY_CONSUME_SIGNATURE=true` that rejects unsigned calls with 401 `SIGNATURE_REQUIRED`. Default stays backward compatible.
3. Country and location mismatch guard against active packs before provider work (plan preview, v1 jobs, legacy jobs), plus CLI plan-file resolution.
4. Returning signed-in visitors at `/` redirect to `/workspace/overview`.
5. CLI: `plan`, `discover` (alias of sweep), `packs`, `config`, `jobs`, `audits`, `diagnostics` (alias of doctor), `version`; signed query helpers; demo API routes for jobs and sandbox with explicit sample labelling.
6. Owner HQ expansion: tabs Devices, Providers, Taxonomy, Usage, Billing, Security, Data; config schema metadata; provider configured-vs-verified summary; read-only taxonomy; usage reconciliation and audited adjustment; data operations summary, purge, export and delete; pack upload validation, draft status, coverage state, activate, archive with reason, typed-confirm delete. Rules remain read-only with explicit lifecycle metadata.
7. Worker admin endpoints behind existing admin auth: `usage`/`usage/reconcile`, `usage/adjust`, `devices`, `providers`, `taxonomy`, `billing`, `security`, `data-ops/summary`, `data-ops/purge-expired`, `data-ops/export-user`, `data-ops/delete-user`; admin audit events for sensitive actions.
8. Usage reconciliation model: latest `admin_adjustment` ledger row stores a baseline snapshot; reconciliation computes expected counters from baseline plus post-baseline ledger activity; adjustment rows are excluded from consumption sums; repeat request id returns `duplicate:true`.
9. Public legal summary routes `/refund` and `/cookies` added to the React site, footer and sitemap.
10. Legal handoff package: 14 reconciled ASCII drafts under `docs/v1.7/legal/` with owner placeholders and an official-source research index. Not reviewed by counsel and not published as the full policies.
11. Release tools: `tools/benchmark_scraping.mjs` (21-scenario harness, mock self-test and gated live mode), `tools/verify_email_live.mjs` (gated real inbox flow), `tools/verify_v17_staging.mjs` (45-check staging integration script), updated `tools/verify_v14_staging.mjs` pack payload, updated `tools/dev_server.mjs` routes.
12. Documentation and evidence: refreshed `docs/v1.7/*`, new data operations runbook and browser verification report, evidence JSON and screenshots outside the repository at `release/v1.7/evidence/`, release archive and SHA-256 sidecar at workspace root.

## 2. Requirement-by-requirement certification

Status values for this table: PASS LOCAL, PARTIAL LOCAL, NOT TESTED, BLOCKED, DEFERRED, FAIL. No FAIL result remains in the local suites.

| Area | Requirement | Result | Evidence |
| --- | --- | --- | --- |
| R-01 | Source reconciliation and traceability | PASS LOCAL | Reconciliation, traceability matrix and this handoff written from live source |
| R-02 | Signed-in `/` goes to workspace | PASS LOCAL | Browser walkthrough desktop and mobile redirects to `/workspace/overview`; anon stays on `/` |
| R-03 | Logout returns to public route | PARTIAL LOCAL | V1.4 browser check only; not rerun on staging |
| R-04 | First-run onboarding, skippable | PARTIAL LOCAL | V1.4 browser check and frontend tests; new-account staged check not run |
| R-05 | Workspace modules | PARTIAL LOCAL | V1.4 walkthrough plus overview load in V1.7 desktop and mobile; all modules not re-walked on staging |
| R-06 | Multi-country, multi-location, multi-niche preview and launch | PASS LOCAL | v14 and v17 plan checks, worker e2e, mocked provider; live provider NOT TESTED |
| R-07 | CLI login, status, sweep, sync, leads, dnc, export, doctor | PASS LOCAL | TUI 88 tests; staging device flow NOT TESTED |
| R-08 | CLI plan-file preview and multi-dimension execution | PASS LOCAL | TUI tests plus CLI reference; live unlocked packs NOT TESTED |
| R-09 | CLI JSON output and exit codes | PASS LOCAL | TUI tests |
| R-10 | HQ tabs with server auth and cloaking | PASS LOCAL | Staging security 39, v17, browser HQ tabs owner/anon/PRO desktop and mobile |
| R-11 | HQ rule editing with versioning and rollback | DEFERRED | Read-only rules with lifecycle metadata; safe edit lifecycle is Phase 1.1 backlog |
| R-12 | Usage ledger covers legacy CLI paths | PASS LOCAL | v14 checks plus v17 reconciliation and local staging script |
| R-13 | Proposed caps stay off until owner approval | PASS LOCAL | Runtime defaults 0 confirmed by v17; no commercial value changed |
| R-14 | Shared discovery pipeline with provenance and dedupe | PARTIAL LOCAL | Mocked provider checks only; live provider BLOCKED |
| R-15 | Four target scopes on web and CLI | PASS LOCAL | Plan math tests and CLI demo |
| R-16 | Real scraping tests in controlled environment | BLOCKED | No Serper or SerpApi key; harness ready |
| R-17 | Provider coverage, terms and pricing review | PARTIAL LOCAL | Providers tab and provider status doc; live test and legal terms review outstanding |
| R-18 | UK to New York mismatch rejected before provider | PASS LOCAL | v14 checks, v17 checks, staging tool guard packs; production pack accuracy NOT TESTED |
| R-19 | Priority-market pack validation, hierarchy, coverage states | PARTIAL LOCAL | Upload validation, draft, activate, archive, coverage state implemented and tested; production pack content not audited |
| R-20 | Taxonomy hierarchy and custom niche preservation | PARTIAL LOCAL | Read-only taxonomy admin view and preserved custom phrase; Phase 1.1 expansion deferred |
| R-21 | Audit v9 states, polarity, evidence, proof cards | PARTIAL LOCAL | HTML audit 16, e2e 395, V1.4 checks; live website sample NOT TESTED |
| R-22 | DNC on manual add, sync, CLI, export, rediscovery | PASS LOCAL | e2e 395, staging security 39 |
| R-23 | Retention and deletion operations workflow | PARTIAL LOCAL | Data ops summary, purge, export and delete implemented and tested; backup deletion is manual; several retention periods need owner decision |
| R-24 | Phase 1 legal documents reconciled and reviewed | BLOCKED | 14 ASCII drafts with placeholders and source index in `legal/`; qualified legal review and publication not done |
| R-25 | Real email delivery tested | BLOCKED | `tools/verify_email_live.mjs` ready; no provider key or test inbox run |
| R-26 | Remote staging and D1 migration | BLOCKED | `tools/verify_v17_staging.mjs` passed 45/45 against local dev server only; no Cloudflare staging credentials or D1 id |
| R-27 | Concurrency, rate limit, recovery measured | PARTIAL LOCAL | V1.4 load script 13 checks; not rerun on remote staging or against new endpoints |
| R-28 | Full regression rerun | PASS LOCAL | All Node, Python, TUI, frontend and installer checks exited 0 (836 Node test checks plus other suites) |
| R-29 | Browser checks desktop and mobile | PASS LOCAL for tested pages | 51 browser checks, 0 page errors, Chromium 131 headless; Safari, Firefox, real devices and screen readers NOT TESTED |
| R-30 | Scraping benchmark dataset | PARTIAL LOCAL | 21 scenarios defined; mock self-test 21/21; live accuracy BLOCKED |
| R-31 | TRWW tester programme package | PARTIAL LOCAL | Handbook expanded; no tester accounts or invitations created |
| R-32 | Release gates G1 to G16 | PARTIAL | See gate table; external gates remain blocked |
| R-33 | V1.7 documentation set and archive | PASS LOCAL | Docs refreshed; release ZIP and SHA-256 sidecar at workspace root |
| R-34 | Phase 1.1 expansion excluded | PASS LOCAL | Backlog only; no Phase 1.1 features built |
| R-35 | HQ expansion, config schema, pack draft/activate, audit events | PASS LOCAL | v17 68, local staging script, browser all 15 tabs desktop and mobile |
| R-36 | Usage reconciliation and audited adjustment | PASS LOCAL | v17 checks and local staging script; baseline model documented |
| R-37 | Legacy consume signature, replay, rate limit, strict switch | PASS LOCAL | v17 checks; local dev-server script verified relaxed and strict code paths |
| R-38 | Data operations export, delete, purge safeguards | PASS LOCAL | v17 and local staging script export/delete; OWNER protection and branch-member guard in code and tests |
| R-39 | Release tooling for benchmark, email and staging | PARTIAL LOCAL | Mock and local runs passed; live staging, provider and email runs BLOCKED |

## 3. Release gates

| Gate | Requirement | State | Evidence or blocker |
| --- | --- | --- | --- |
| G1 | Source reconciliation | PASS LOCAL | Reconciliation and traceability |
| G2 | Core web workflows | PARTIAL LOCAL | V1.4 checks plus V1.7 browser walkthrough of landing, legal summaries, workspace overview, HQ; full module walkthrough on staging outstanding |
| G3 | Returning-user routing | PASS LOCAL | Desktop and mobile signed-in `/` redirect; anon stays |
| G4 | CLI workflows and parity | PASS LOCAL | TUI 88 tests; staging device flow NOT TESTED |
| G5 | HQ operations and permissions | PASS LOCAL, with documented read-only rules limitation | v17, staging security, browser all tabs owner/PRO/anon |
| G6 | Real discovery provider | BLOCKED | No Serper or SerpApi key; DuckDuckGo previously returned HTTP 403 |
| G7 | Geographic and niche accuracy sample | BLOCKED | Depends on G6; harness ready |
| G8 | DNC and usage accounting | PASS LOCAL | v14 66, e2e 395, staging security 39, v17 68 |
| G9 | Audit and Proof Card accuracy | PARTIAL LOCAL | Audit fixtures 16 and e2e; live site sample NOT TESTED |
| G10 | Phase 1 legal documents | BLOCKED for publication; drafts prepared | 14 drafts plus source notes; counsel review and owner placeholders outstanding |
| G11 | Real email delivery | BLOCKED | No Resend or Brevo key; gated script ready |
| G12 | Remote staging and D1 migration | BLOCKED | No Cloudflare credentials or D1 id; staging script passed locally 45/45 |
| G13 | Security and tenant isolation | PASS LOCAL | Staging security 39, e2e 395, v14 66, v17 68, security report |
| G14 | Performance and recovery | PARTIAL LOCAL | V1.4 local load 13 checks; no remote staging measurement and no rerun of load this slice |
| G15 | TRWW tester package | PARTIAL LOCAL | Expanded handbook; no accounts, invitations or feedback channel |
| G16 | Full regression | PASS LOCAL | See test evidence below |

## 4. Test evidence (final rerun after the last source edit)

| Check | Result | Duration |
| --- | --- | --- |
| `node tests/test_worker.mjs` | 10 passed | 0.2 s |
| `node tests/test_html_audit.mjs` | 16 passed | 0.3 s |
| `node tests/test_worker_e2e.mjs` | 395 passed | 6.5 s |
| `node tests/test_pass4.mjs` | 51 passed | 6.4 s |
| `node tests/test_pass5.mjs` | 79 passed | 0.4 s |
| `node tests/test_remediation.mjs` | 40 passed | 0.4 s |
| `node tests/test_staging_security.mjs` | 39 passed | 0.4 s |
| `node tests/test_frontend_integration.mjs` | 72 passed | 0.4 s |
| `node tests/test_v14.mjs` | 66 passed | 0.5 s |
| `node tests/test_v17.mjs` | 68 passed | 0.4 s |
| `python3 -m unittest discover -s tests -p "test_v7_1.py"` | 61 passed | 7.9 s |
| `python3 -m unittest discover -s client_v7_1/tests` | 88 passed | 3.4 s |
| `cd frontend && npm test` | 26 passed | 0.9 s |
| `cd frontend && npm run build` | exit 0, 71 modules, built in 1.66 s | 7.5 s |
| `sh -n install.sh` | exit 0 | instant |
| `node tools/benchmark_scraping.mjs --mock` | 21/21 scenarios, 0 failed | under 5 s |
| `node tools/verify_v17_staging.mjs` against local dev server | 45/45 checks, cleanup ok | under 15 s |
| Browser walkthrough (Playwright 1.49.1, Chromium 131) | 51/51 checks, 0 page errors, 0 failed requests | about 40 s |
| ASCII scan of `docs/v1.7/**` | 0 non-ASCII files | instant |

Evidence files outside the repository: `release/v1.7/evidence/node_suites.log`, `other_suites.log`, `benchmark_mock.log`, `verify_v17_staging_local_devserver.json`, `browser_walkthrough.json`, `browser_walkthrough_stdout.log` and `browser/*.png`. The repository stays free of database, log and screenshot artifacts.

## 5. Not tested and blocked items

- Remote Cloudflare staging Worker and remote D1 backup, deploy, migration, rollback, staging verify and load runs. Required: Cloudflare account or deploy key, staging Worker name and D1 id, owner approval.
- Live Serper or SerpApi discovery and any live scraping accuracy, cost or coverage number. Required: provider key, spend cap, approved staging account.
- DuckDuckGo free fallback: NOT TESTED; previous attempt returned HTTP 403.
- Real email OTP or magic-link delivery and sender domain validation. Required: Resend or Brevo key, verified sender, test inbox and `EMAIL_TEST_OTP` or `EMAIL_TEST_MAGIC`.
- Production country-pack content, priority-market coverage and UK-to-New-York root cause in production data. Required: export of active production packs into staging and owner review.
- Qualified legal review, owner entity and contact details, publication of full policy pages, and the production cookie and network scan.
- Real devices, Safari, Firefox, screen readers and automated accessibility audit. Chromium headless desktop 1440x900 and mobile 390x844 only.
- HQ rule editing, queued discovery pause/resume/cancel/retry, taxonomy editing and real tester invitation flow. These are documented Phase 1.1 backlog or owner decisions, not silently skipped.
- Public `/privacy`, `/terms`, `/refund`, `/cookies` are short summaries; the full reconciled drafts are not yet published.

## 6. Owner actions required before TRWW or production

See `V17_OWNER_APPROVALS.md` for exact commands and approval wording.

1. Provide staging Cloudflare access and approve staging backup, deploy and test sequence.
2. Provide or approve Serper or SerpApi key with a hard spend cap, then run the live benchmark sample and record results.
3. Provide email provider key and test inbox, then run `tools/verify_email_live.mjs`.
4. Export production packs to staging, review every priority-market pack and approve corrections.
5. Supply legal entity, address, contact and representative details, commission counsel review, then approve publication.
6. Approve or reject proposed commercial caps. They remain off.
7. Approve tester list, test accounts, invitation text and feedback channel only after the gates above close.
8. Approve any commit, push, production deploy or production secret change.

## 7. Rollback summary

No production change occurred. For a future approved staging or production rollout, follow `V17_MIGRATION_AND_ROLLBACK.md`: no new tables or columns beyond schema already present in `schema.sql`; existing `usage_ledger` and pack status columns are reused; back up D1 first; rollback the Worker with `wrangler rollback` or the previous bundle; restore the previous frontend assets and client files; adjustment rows and ledger rows are valid existing-schema rows and can be reconciled with `usage/reconcile`.

## 8. Changed-file manifest (relative to repo/)

- `cloudflare_app/src/worker.js`
- `cloudflare_app/src/audit_engine.js`
- `cloudflare_app/src/html_assets.js`
- `cloudflare_app/public/hq.html`
- `cloudflare_app/public/index.html`
- `cloudflare_app/public/assets/site-CfGwV_D8.js`
- `cloudflare_app/public/assets/workspace-CWdzk1lv.js`
- `cloudflare_app/public/assets/app-BpSu6AD7.js`
- `cloudflare_app/public/assets/app-0rkP0KUC.css`
- `frontend/src/features/site/content.ts`
- `frontend/src/features/site/SiteApp.tsx`
- `frontend/src/features/site/SiteShell.tsx`
- `client_v7_1/auth_gatekeeper.py`
- `client_v7_1/rentasweep_tui/cli.py`
- `client_v7_1/rentasweep_tui/ingest.py`
- `client_v7_1/rentasweep_tui/demo.py`
- `client_v7_1/tests/test_rentasweep_tui.py`
- `tests/test_v14.mjs`
- `tests/test_v17.mjs`
- `tests/test_frontend_integration.mjs`
- `tools/benchmark_scraping.mjs`
- `tools/verify_email_live.mjs`
- `tools/verify_v17_staging.mjs`
- `tools/verify_v14_staging.mjs`
- `tools/dev_server.mjs`
- `docs/TASK_TRACKER.md`
- `docs/v1.7/*.md` (refreshed set, including new `V17_DATA_OPERATIONS_RUNBOOK.md` and `V17_BROWSER_VERIFICATION.md`)
- `docs/v1.7/legal/*.md` (14 new drafts)

The release archive is built outside the repository at workspace root as `rentasweep-v1.7-phase1-rc.zip` with `rentasweep-v1.7-phase1-rc.zip.sha256` beside it. A per-file SHA-256 manifest is at `release/v1.7/MANIFEST.sha256`. Evidence, screenshots, databases and logs are outside the archive.

## 9. Exact commands

```sh
cd repo
node tests/test_worker.mjs
node tests/test_html_audit.mjs
node tests/test_worker_e2e.mjs
node tests/test_pass4.mjs
node tests/test_pass5.mjs
node tests/test_remediation.mjs
node tests/test_staging_security.mjs
node tests/test_frontend_integration.mjs
node tests/test_v14.mjs
node tests/test_v17.mjs
python3 -m unittest discover -s tests -p "test_v7_1.py"
python3 -m unittest discover -s client_v7_1/tests
(cd frontend && npm test && npm run build)
sh -n install.sh
node tools/benchmark_scraping.mjs --mock
```

Local staging-style check against the dev server (already run, 45/45):

```sh
node tools/dev_server.mjs --port 3011 --db /tmp/v17_stagecheck.sqlite
STAGING_URL=http://127.0.0.1:3011 ADMIN_SECRET=... SESSION_HMAC_SECRET=... node tools/verify_v17_staging.mjs
```

Remote staging commands after approval and environment setup:

```sh
STAGING_URL=https://STAGING_HOST ADMIN_SECRET=... SESSION_HMAC_SECRET=... node tools/verify_v17_staging.mjs --out /tmp/v17_staging.json
STAGING_URL=https://STAGING_HOST ADMIN_SECRET=... SESSION_HMAC_SECRET=... node tools/verify_v14_staging.mjs
STAGING_URL=https://STAGING_HOST ADMIN_SECRET=... SESSION_HMAC_SECRET=... node tools/verify_v14_load.mjs
BENCHMARK_ALLOW_LIVE=1 STAGING_URL=https://STAGING_HOST BENCHMARK_COOKIE='rs_session=...' BENCHMARK_EMAIL=... node tools/benchmark_scraping.mjs --live --out /tmp/v17_benchmark.json
EMAIL_TEST_ALLOW_LIVE=1 STAGING_URL=https://STAGING_HOST EMAIL_TEST_ADDRESS=... EMAIL_TEST_OTP=... node tools/verify_email_live.mjs --out /tmp/v17_email.json
```

Set secrets only in the shell or CI secret store. Never write them into repository files.

## 10. Safety statement

No production deploy, no production D1 migration, no secret change, no billing change, no commercial quota change, no commit, no push, no tester invitation and no Phase 1.1 implementation. Work remains uncommitted in the workspace.

## Completion update (2026-12-23)

All 15 audit items are resolved locally or marked PARTIAL or BLOCKED with the exact external gate in `V17_PHASE_1_COMPLETION_REPORT.md`. The old RC zip and SHA-256 are unchanged. The new verdict is PARTIAL / NOT RELEASED pending external gates.
