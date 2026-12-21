# Pass 4 QA Acceptance Matrix (final)

Date: 2026-12-20. Candidate: RentaSweep v1.1.2 Pass 4 final archive `rentasweep-v1.1.2-pass4-final.zip`. Status: **READY WITH OWNER BLOCKERS (release candidate)**. All local tests below were re-run against the extracted final archive.

## A. Pass 4 goals and migration

| ID | Requirement | Result | Evidence |
| --- | --- | --- | --- |
| G01 | Previous Pass 4 delivery audited (archive, SHA-256, 14 reports, source) | PASS | `rentasweep-v1.1.2-pass4.zip` SHA-256 `de35871257ebdeb8413e15353b471e6aaaed647aae40c733f4b7068b0ac9cb42`; `sha256sum -c` OK; 239 files; 14 reports; claimed files present (`PASS4_AUDIT_DELIVERY.md`, `PASS4_INDEPENDENT_RELEASE_AUDIT.md`) |
| G02 | No unresolved critical security defect | PASS | New routes follow session/CSRF/hold/tenant/SSRF rules; 51 Pass 4 checks; no critical defect found. Cloudflare edge not tested |
| G03 | All locally solvable gaps closed | PASS | Canonical migration, `stale_copyright` audit fix, discovery payload validation and per-candidate failure recovery, Connections modes line, expanded tests |
| G04 | Pass 4 archive matches tested source | PASS | Archive `rentasweep-v1.1.2-pass4-final.zip` built after final checks; extracted; `diff -qr` matches `repo/` excluding dependencies/caches; sidecar verified |
| G05 | Archive excludes secrets, databases, caches, probes and old archives | PASS | Archive scan: no `node_modules`, `.git`, `.staging`, `__pycache__`, `.env*`, SQLite/log files, probes, `browser_audit_p4`, or old zips |
| G06 | All 14 original reports updated plus migration report | PASS | 15 files under `docs/pass4/PASS4_*.md`; stale `/next/` and old test counts removed from active docs |
| G07 | Docs, contract and acceptance matrices match implementation | PASS | Reviewed against final source; API contract unchanged in migration; new routes documented |
| G08 | Web discovery works through real API/backend capability | PASS (mocked providers; live keys BLOCKED) | `POST /api/discovery/jobs`, list/get; mocked Serper/SerpApi/DuckDuckGo tests 51/51; browser job + Save persisted in SQLite; real DuckDuckGo attempt returned honest HTTP 403 |
| G09 | Empty results, provider failures, partial failures | PASS | Empty results -> completed with 0 candidates; malformed JSON/HTTP 500/timeout -> next provider; partial provider + failed candidate audit -> `unreachable` candidate without failing the job |
| G10 | Duplicate candidates, DNC filtering, quotas, tenant isolation | PASS | Dedupe by place id/domain/phone/name+address; DNC skipped and counted; quota exhausted -> 403; other user's job -> 404; save quota and duplicate save tested; browser duplicate save verified |
| G11 | Discovery API validation, errors, timeouts, rate limiting | PASS | `null`/array body -> 400; bad mode/limit -> 400; limit clamped 1-10; 10/min creation limit -> 429; 10 s provider timeout fallback tested |
| G12 | HTML audit fix works with representative real HTML fixtures | PASS | `tests/test_html_audit.mjs` 16/16: good, friction, no-website, HTTP error, slow, dead links, 503, SSRF/private host, large body, single-year and multi-year stale copyright |
| G13 | Connections page matches real provider config/capabilities | PASS | Shows server `modes`, `user_keys_supported`, configured booleans; no key values; browser and `test_pass4.mjs` verified |
| G14 | CLI functionality and packaging not regressed | PASS | No CLI production code changed; Python 58/58; TUI 77/77; CLI bundle 57 files verified; `sh -n install.sh` exit 0; CLI sync/device deep links tested |
| G15 | Canonical React app at root and `/workspace/*`; legacy frontend removed | PASS (local) | Worker `PUBLIC_APP_ROUTES`; retired `/next*`, `/app*` and old `*.html` return branded 404; `test_frontend_integration.mjs` 57/57; browser probe 48/48 |
| G16 | Legacy frontend removed from the delivered product | PASS | `legacy_frontend/` deleted; only React shells, `hq.html`, `404.html` and shared Worker assets remain; Git history and earlier archives hold old UI |
| G17 | Auth/session, owner/HQ isolation, quotas, DNC, Proof Cards, CLI preserved | PASS (local) | Worker e2e 394/394, staging security 39/39, remediation 40/40, browser magic link/code/sign-out/session/device checks; `/hq` source unchanged |
| G18 | Public routes, metadata, SEO and shareable URLs preserved | PASS (local) | Canonical paths, root canonical link, Proof Card `/p/:id`, `/og-card.png`, `/docs`/`/privacy`/`/changelog` direct load verified; retired legacy URLs return branded 404 |
| G19 | Discovery limits/failure recovery reviewed; no unverified queue added | PASS | Synchronous job remains; bounded 1-10 candidates, concurrency 3, bounded provider/website timeouts; per-candidate audit failure isolated; documented |
| G20 | No provider secret exposure, no weakened HQ auth, no production changes | PASS | Provider tests scan response text; `/hq` guards unchanged; no deploy, DNS, secret or production D1 operation performed |
| G21 | Full tests reconcile to final source | PASS | Final suite run recorded in section C; all suites run against extracted final archive |
| G22 | Archive SHA-256, source identity and changed-file inventory documented | PASS | Sidecar `rentasweep-v1.1.2-pass4-legacy-removed.zip.sha256`; source identity and changed files in `PASS4_LEGACY_REMOVAL_REPORT.md`; earlier `rentasweep-v1.1.2-pass4-final.zip` kept |
| G23 | Deployment and rollback instructions complete | PASS | `PASS4_RELEASE_CHECKLIST.md`, `PASS4_OWNER_ACTIONS.md`, `DEPLOYMENT_CHECKLIST.md` updated; production deploy prohibited without owner approval |
| G24 | Clear distinction verified / simulated / external-unverified / blocked | PASS | Audit report section 8 and `PASS4_OWNER_ACTIONS.md` |
| G25 | One canonical application at the domain root; no second app or old redirects | PASS (local) | `frontend/vite.config.ts` `base: "/"`; `public/index.html` + `public/workspace/index.html`; `/next*` and old `*.html` return 404; history-only router; browser probe |
| G26 | Migration preserves API contracts, auth/session, owner/HQ, quotas, DNC, Proof Cards, CLI | PASS (local) | No Worker API contract change; suites above; `/workspace/device` and `/device` verified |
| G27 | Migration preserves public routes, metadata, SEO and shareable Proof Cards | PASS (local) | React `/docs`, `/privacy`, `/changelog`; canonical link `/`; Proof Card `/p/:id` and `/og-card.png` unchanged; retired legacy URLs return branded 404 |
| G28 | All navigation and internal links use canonical routes | PASS | Browser: no `/next` links on root; links in AppShell/Overview/Leads/Tools use `/workspace/*`; integration tests scan bundles |
| G29 | Legacy frontend removal is complete and documented | PASS | `PASS4_LEGACY_REMOVAL_REPORT.md`; tests assert `legacy_frontend/` absent, `lists.js` absent, retired URLs 404; earlier archives kept as rollback |
| G30 | Build, routing, asset, deploy configs, docs and tests updated | PASS | Vite, both Wrangler configs, dev server, verify_staging, build_html_assets, CI workflows, docs, tests; legacy routes removed from `run_worker_first` |
| G31 | Direct nav, refresh, auth, logout, responsive layouts, history, API requests verified | PASS (local, Chromium) | Browser probe 48/48: direct routes, reload, magic link/code, logout, 1440/768/390/360 overflow 0, Back/Forward, `/api/auth/me`, no console errors |
| G32 | Discovery Save to workspace verified in browser with persistence | PASS (mocked provider, local SQLite) | Both candidates saved, Leads page shows both after reload and refresh; job persisted as `completed`; SQLite `jobs` and `leads` rows confirmed |
| G33 | Final clean archive and Android-first owner testing handoff | PASS (local); staging deploy BLOCKED | `PASS4_LEGACY_REMOVAL_REPORT.md`, `PASS4_OWNER_TESTING_GUIDE.md`; local launch and staging steps; Cloudflare credentials still required |

## B. External / owner-gated goals

| ID | Requirement | Result | Blocker / owner action |
| --- | --- | --- | --- |
| E01 | Cloudflare staging deployment and real D1 behavior | BLOCKED | No `CLOUDFLARE_API_TOKEN`/account id; owner creates isolated staging D1 and secrets (`PASS4_OWNER_ACTIONS.md` A) |
| E02 | Real Serper/SerpApi discovery and paid quota handling | BLOCKED | No paid provider keys; owner sets staging/production Worker secrets |
| E03 | Real DuckDuckGo free fallback | EXTERNALLY UNVERIFIED | HTTP 403 from sandbox/egress; owner runs on staging |
| E04 | Real email delivery (OTP, magic link, expiry, replay) | BLOCKED | No email provider key; local staging has email auth off |
| E05 | OWNER `/hq` on Cloudflare staging | BLOCKED | No Cloudflare access; local suites and Pass 3 browser evidence only |
| E06 | Windows PowerShell, Termux, macOS binary install | BLOCKED | Requires real Windows, Termux device and macOS hardware |
| E07 | Fresh CLI release assets and checksums (`v1.1.2`) | BLOCKED | Requires GitHub release workflow run/publish |
| E08 | Firefox, WebKit/Safari, real device and screen reader coverage | EXTERNALLY UNVERIFIED | Only Chromium headless in this environment |
| E09 | GitHub Actions workflow execution | BLOCKED | No GitHub run in this workspace; workflows updated statically |
| E10 | Production deploy / DNS / secrets | BLOCKED BY POLICY | Explicit owner approval required; not done |

## C. Test commands and results (final source, extracted archive)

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
| Browser probe, Chromium headless, local staging with mocked provider/website fetches (2026-12-21) | 48/48; retired paths 404; axe WCAG A/AA 0 on `/`, Discovery, Connections; 0 overflow at 1440/768/390/360; no unexpected console/page errors |

## D. Mandatory journeys

| Journey | Result | Note |
| --- | --- | --- |
| A New account | PARTIAL / BLOCKED | Mocked/provisioned signup, OTP, magic link pass; live email blocked |
| B CLI multi-lead execution | PASS (local); live providers BLOCKED | Python/TUI suites + Worker sync |
| C Web discovery | PASS (mocked providers); live providers BLOCKED | Browser job, candidate table, Save, duplicate, persistence verified |
| D Web audit | PASS | `test_html_audit.mjs` 16/16 + Worker suites |
| E Cross-surface consistency | PASS | Shared Worker score, sync, save dedupe, tenant isolation |
| F Lead management | PASS | Worker e2e + browser Leads page + Pass 3 browser evidence |
| G Export | PASS (Pass 3 parsed evidence retained; code unchanged) | Not re-parsed in Pass 4 |
| H Entitlements | PASS | Quota/god-tier/duplicate tests |
| I Provider connections | PASS for status/boundary; live key test BLOCKED | Server keys only, no BYOK |
| J Owner HQ | PASS (local); Cloudflare walkthrough BLOCKED | Existing tests + Pass 3 browser |
| K Mobile | PASS for overflow at 360-390; real device BLOCKED | Viewport checks |
| L CLI installation | PARTIAL | Linux source bundle verified; Windows/Termux/macOS BLOCKED |
| M Canonical migration | PASS (local); staging edge BLOCKED | Browser 48/48 + integration 57/57 + Wrangler config checks |
| N Legacy removal | PASS (local) | `legacy_frontend/` and `lists.js` absent; retired URLs 404; browser 48/48 |
