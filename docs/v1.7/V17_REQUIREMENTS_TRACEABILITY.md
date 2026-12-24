# V1.7 requirements traceability

Status values: VERIFIED (tested successfully in this workspace), IMPLEMENTED (source supports it but not directly rerun), PARTIAL, MISSING, DEFECTIVE, BLOCKED, DEFERRED, OWNER DECISION.
VERIFIED means a test or measured run succeeded locally against the real Worker code. It does not mean remote staging was tested. Live provider, email, staging and legal publications remain BLOCKED as stated.

| ID | Source | Requirement | Implementation | Status | Evidence | Remaining work |
| --- | --- | --- | --- | --- | --- | --- |
| R-01 | Part 1 | Source reconciliation and traceability | docs/v1.7 reconciliation and this matrix | VERIFIED | Written from live source inspection | Keep current |
| R-02 | Part 3.3 | Signed-in user at `/` goes to workspace | SiteApp.tsx redirect | VERIFIED local | Browser walkthrough desktop and mobile `/` to `/workspace/overview`; anon stays | Repeat on staging |
| R-03 | Part 3.3 | Logout returns to public route | Auth.tsx Logout | IMPLEMENTED | V1.4 browser check | Repeat on staging |
| R-04 | Part 3.4 | First-run onboarding, skippable | Overview.tsx dismissible banner and empty state | IMPLEMENTED | V1.4 browser check, frontend unit tests | Staged new-account check |
| R-05 | Part 4 | Workspace modules Discovery, Leads, Audits, Proofs, Tools, Connections, Agency, Billing, Account | frontend/src/features/app | PARTIAL | V1.4 walkthrough and build; V1.7 overview load desktop and mobile | Full staging walkthrough |
| R-06 | Part 4.3 | Multi-country, multi-location, multi-niche preview and launch | worker normalizeDiscoveryPlan and jobs | VERIFIED local (mock provider) | v14 66, v17 68, e2e 395, benchmark mock 21/21 | Live provider run |
| R-07 | Part 5 | CLI login, status, sweep, sync, leads, dnc, export, doctor | client_v7_1/rentasweep_tui | VERIFIED local | TUI 88 tests | Staging device flow |
| R-08 | Part 5.9 | CLI plan-file preview and multi-dimension execution | `plan` command | VERIFIED local | TUI tests, demo run 2 partitions | Test on live unlocked packs |
| R-09 | Part 5.10 | CLI JSON output and exit codes | cli.py emit and fail | VERIFIED local | TUI 88 tests | None known |
| R-10 | Part 6 | HQ tabs with server auth and cloaking | worker handleAdmin and hq.html | VERIFIED local | Staging security 39, v17 68, browser all tabs desktop and mobile, cloaking anon and PRO | Staging walkthrough |
| R-11 | Part 6.9 | HQ rule editing with versioning and rollback | read-only rules with lifecycle metadata | DEFERRED | Rules tab and API show `editable:false` and limitation | Owner decision or Phase 1.1 |
| R-12 | Part 7.4 | Usage ledger covers legacy CLI paths | score-and-filter and consume_quota ledger writes | VERIFIED local | v14 new checks, v17 reconciliation, staging script local | Remote staging run |
| R-13 | Part 7.2 | Proposed caps stay off until owner approval | runtime defaults 0 | VERIFIED local | v17 usage checks; no commercial value changed | Owner approval |
| R-14 | Part 8.1 | Shared discovery pipeline with provenance and dedupe | worker discovery build | PARTIAL | Mocked provider checks; signed jobs query tested | Live provider run |
| R-15 | Part 8.4 | Four target scopes on web and CLI | worker plan and CLI plan | VERIFIED local | Plan math tests and CLI demo | Live run |
| R-16 | Part 8.15 | Real scraping tests in controlled environment | benchmark harness ready | BLOCKED | `tools/benchmark_scraping.mjs --mock` 21/21; live run not started | Provider key, budget approval, staging |
| R-17 | Part 8.8 | Provider coverage, terms and pricing review | providers tab, provider status doc | PARTIAL | v17 providers checks; status doc | Live test and terms review |
| R-18 | Part 9.5 | UK to New York mismatch rejected before provider | pack zone guard in worker and CLI | VERIFIED local | v14 checks, v17 checks, staging script with guard packs | Production pack review |
| R-19 | Part 9.2 to 9.6 | Priority-market pack validation, native hierarchy, coverage states | pack upload validation, draft, coverage_state, activate, archive, delete | PARTIAL | v17 pack checks, staging script local; coverage states documented | Production pack audit |
| R-20 | Part 10 | Taxonomy hierarchy and custom niche preservation | taxonomy read-only admin view; custom phrase preserved | PARTIAL | v17 taxonomy checks; existing V1.4 tests | Phase 1.1 expansion deferred |
| R-21 | Part 11 | Audit v9 states, polarity, evidence, proof cards | audit_engine.js and worker | PARTIAL | HTML audit 16, e2e 395, V1.4 browser checks | Live website sample |
| R-22 | Part 12.1 | DNC on manual add, sync, CLI, export, rediscovery | existing handlers | VERIFIED local | e2e 395 and staging security 39 | None known |
| R-23 | Part 12.3 | Retention and deletion operations workflow | data-ops summary, purge-expired, export-user, delete-user; runbook | PARTIAL | v17 and staging script local; runbook written | Backup deletion manual; owner retention decisions |
| R-24 | Part 13 | Phase 1 legal documents reconciled and reviewed | 14 ASCII drafts in docs/v1.7/legal with placeholders and source index | BLOCKED (drafts done, review not done) | legal README, ASCII scan clean, v7_1 safety tests | Owner details, counsel review, publication approval |
| R-25 | Part 14.2 | Real email delivery tested | gated script ready | BLOCKED | `tools/verify_email_live.mjs`; send failure handling in v17 | Email key, sender domain, test inbox |
| R-26 | Part 15.3 | Remote staging and D1 migration | staging verify script ready | BLOCKED | Local dev server 45/45; no remote run | Cloudflare credentials, staging D1 id |
| R-27 | Part 15.4 | Concurrency, rate limit, recovery measured | tools/verify_v14_load.mjs; legacy rate limit 30/min | PARTIAL | V1.4 local load 13 checks; v17 rate limit check | Repeat on staging and under load |
| R-28 | Part 16 | Full regression rerun | all suites | VERIFIED local | V17 test report: 836 Node checks, 149 Python/TUI tests, 26 frontend unit tests, build exit 0 | Rerun after next source change |
| R-29 | Part 16.3 | Browser checks desktop and mobile | V1.7 browser walkthrough | VERIFIED local for tested pages | 51/51 checks, 0 page errors, Chromium 131 | Safari, Firefox, real devices and screen readers not tested |
| R-30 | Part 16.4 | Scraping benchmark dataset | 21 scenarios S01 to S21 | PARTIAL | Mock self-test 21/21; live mode gated | Live accuracy data BLOCKED by R-16 |
| R-31 | Part 17 | TRWW tester programme package | expanded handbook | PARTIAL | `V17_TRWW_TESTER_HANDBOOK.md` | Staging, test accounts, invitations, feedback channel |
| R-32 | Part 18 | Release gates G1 to G16 | see master handoff | PARTIAL | Gate table in handoff | External blockers listed |
| R-33 | Part 21 | V1.7 documentation set and archive | docs/v1.7 plus release ZIP and SHA sidecar | VERIFIED local | 19 V1.7 docs plus 14 legal drafts; archive outside repo | None |
| R-34 | Part 20 | Phase 1.1 expansion excluded | backlog doc only | VERIFIED local | No Phase 1.1 features built | None |
| R-35 | Part 6 | HQ expansion: Devices, Providers, Taxonomy, Usage, Billing, Security, Data tabs; config schema; pack draft and activate; audit events | hq.html, worker handleAdmin, html_assets.js | VERIFIED local | v17 admin checks, staging script, browser 15 tabs desktop and mobile | Staging walkthrough |
| R-36 | Part 7 | Usage reconciliation and audited adjustment with baseline and idempotency | usageReconcileFor, usage/adjust, baseline snapshot | VERIFIED local | v17 reconciliation checks, staging script | Decide single authority in Phase 1.1 |
| R-37 | Part 7 and 15 | Legacy consume signature verification, replay window, rate limit and strict switch | consume_quota handler; `ENFORCE_LEGACY_CONSUME_SIGNATURE` | VERIFIED local | v17 checks; staging script local observed relaxed and verified strict code path | Decide when to enable strict mode after CLI fleet upgrade |
| R-38 | Part 12 | Data operations safeguards: export strips hash, delete needs confirm and reason, OWNER and branch guards, purge expired, audit events | worker data-ops endpoints and Data tab | VERIFIED local | v17 checks, staging script local | Backup deletion procedure and staging run |
| R-39 | Part 15 and 16 | Gated release tools for benchmark, email and staging | tools/benchmark_scraping.mjs, verify_email_live.mjs, verify_v17_staging.mjs | PARTIAL | Mock and local runs; verify_v14_staging pack payload fixed | Live provider, email and remote staging runs BLOCKED |

## Conflict and limitation records

1. Bundled client pack stub vs runtime packs: tests require the stub to stay empty. Pack data comes from the signed session and D1. Custom coordinates and pack zones stay available.
2. Pack `country_code` holds a dial code in existing seeds and fixtures, for example `+880`, not ISO alpha-2. The mismatch guard ignores non-ISO values and derives ISO from country text or known slug tokens. Production packs should store ISO in a dedicated field if the owner approves a schema change.
3. V1.4 report said legacy paths were unreachable only because caps were off. Reconciliation found `consume_quota` was not routable on `POST /` or `/api/session`. Both routing and ledger wiring were fixed.
4. Rules and taxonomy remain read-only. No fake toggle or edit control was added. Safe versioned editing is Phase 1.1 backlog.
5. Usage has two records by design in this release: admission counters and audit ledger. Reconciliation and audited adjustment now expose and correct drift. Collapsing to one authority is Phase 1.1.
6. Two console noise classes remain in local browser runs: favicon 404 on dev server and a pre-gate `/api/admin/config` 403 probe in HQ. Neither blocks UI function; both are recorded in `browser_walkthrough.json`.
