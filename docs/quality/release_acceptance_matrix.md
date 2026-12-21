# Release Acceptance Matrix

Legend: YES = observed with evidence; PARTIAL = some paths verified; NO = not verified; BLOCKED = external dependency; FIXTURES = synthetic local data; LOCAL-STAGING = real Worker + SQLite D1 shim, not Cloudflare.

Last updated: 2026-12-20, Pass 4. Full evidence is in `docs/pass4/PASS4_QA_ACCEPTANCE_MATRIX.md` and `docs/pass4/PASS4_INDEPENDENT_RELEASE_AUDIT.md`; Pass 3 evidence remains in `docs/quality/independent_release_audit_v1.1.2.md`.

## Pass 4 additions

| Criterion | Implemented | Tested locally | Tested staging | Production | Evidence |
| --- | --- | --- | --- | --- | --- |
| Web discovery by location and category | YES | YES (mocked providers 37/37; real browser request recorded honest DuckDuckGo 403 failure; Save/quota/dedupe tested) | NO (blocked) | NO | `tests/test_pass4.mjs`, browser probe 23/23 |
| Discovery job persistence and owner scoping | YES | YES (jobs table queued/running/completed/failed; other user 404; recent runs persist) | NO | NO | `tests/test_pass4.mjs`, browser probe |
| Provider waterfall and status | YES | YES (Serper -> SerpApi -> DuckDuckGo mocked; `/api/providers` booleans only; Connections page) | NO | NO | `tests/test_pass4.mjs`, browser probe |
| Live audit HTML findings | YES | YES (`auditExternal` scope fix; discovery and add-manual produce evidence findings) | NO | NO | `tests/test_pass4.mjs`, existing suites |
| CSV/XLSX/JSON exports (Pass 4 rerun) | YES | NOT RE-RUN in Pass 4; unchanged since Pass 3 parsed evidence | NO | NO | Pass 3 parsed check retained |


## Public experience

| Criterion | Implemented | Tested locally | Tested staging | Production | Evidence |
| --- | --- | --- | --- | --- | --- |
| Landing page loads and navigation works | YES | YES (Chromium headless shell, 2026-12-20) | NO (blocked) | NO | Browser probe 53/53: landing loaded, 0 overflow at 1440/768/390/360, axe 0 |
| Public metadata and SEO | YES | YES (local staging, Chromium) | NO | NO | Canonical `/` has `robots=index,follow`, description, canonical `/`, OG/Twitter image `/og-card.png`; workspace stays `noindex`; workspace stays `noindex` |
| Pricing matches `/api/config` | YES | PARTIAL (API/config tested, browser pre-fix) | NO | NO | `useSession`/`prices`, e2e config checks |
| Docs page lists real install/CLI commands | YES | YES (local staging, Chromium) | NO | NO | Docs text checks for `install.ps1`, `export --format xlsx`, `rentasweep --doctor`; axe 0 |
| Changelog shows current entries | YES | YES (local staging, Chromium) | NO | NO | Current `v1.1.2` entry renders on `/changelog` |
| Auth links and signup truth when email off | YES | YES (local staging, Chromium) | NO | NO | Header hides Log in/Create account; landing shows unavailable note; signup disabled with truthful banner |
| Signup with email provider and verification | YES | FIXTURES + mocked provider only | BLOCKED | BLOCKED | E2E pending signup, no cookie, verify activation, provider 503 gives 502 `EMAIL_SEND_FAILED`; live delivery NOT-VERIFIED |
| CLI discovery, install commands, and downloads | YES | PARTIAL (source bundle + Linux install test) | NO | NO | `tools/package_cli.py`, install smoke test; public release `v1.0.1` needs refresh |
| Public Proof Card route and privacy | YES | LOCAL-STAGING | NO | NO | Worker tests + prior staging check |
| Brand assets and OG image | YES | YES (OG PNG viewed; SVG metadata removed) | NO | NO | `docs/design-system/brand_assets.md`; `og-card.png` 1200x630, 20 KB |

## Authentication

| Criterion | Implemented | Tested locally | Staging | Production | Evidence |
| --- | --- | --- | --- | --- | --- |
| Signup creates pending FREE account and sends verification | YES | YES (e2e with mocked provider) | BLOCKED | BLOCKED | E2E checks; no cookie on response; `verification_required:true` |
| Pending account cannot authenticate | YES | YES (e2e) | NO | NO | Pending cookie gets 403 `ACCOUNT_PENDING`; `/api/auth/me` gets 403 `EMAIL_NOT_VERIFIED` |
| Verify activates pending user before cookie | YES | YES (e2e) | NO | NO | `/api/auth/verify` updates status active then sets session cookie |
| Existing signup returns generic existing state | YES | YES (e2e) | NO | NO | e2e check; no email sent |
| Signup without provider fails honestly | YES | YES (e2e + browser disabled UI) | NO | NO | 503 `EMAIL_NOT_CONFIGURED`; signup page disabled; landing note |
| Email OTP/magic link request and verify | YES | FIXTURES only (provider missing) | BLOCKED | BLOCKED | e2e token tests; live delivery NOT-VERIFIED |
| Session cookie auth and rotation | YES | YES (e2e) | NO | NO | e2e checks |
| Logout revokes copied session cookie | YES | YES (e2e) | NO | NO | `test_worker_e2e.mjs` |
| Suspended and hold states enforced | YES | YES (e2e + security + independent probe) | NO | NO | Cookie routes plus signed query/DNC paths reject suspended; hold cannot write DNC/export; probe 54/54 |
| `/api/auth/me` reload burst | YES | YES (12 requests with fresh IP pass) | NO | NO | e2e check |

## Workspace

| Criterion | Implemented | Local | Staging | Production | Evidence |
| --- | --- | --- | --- | --- | --- |
| Real data loads and empty state works | YES | YES (Chromium local staging, 2026-12-20) | NO | NO | Overview, Leads, Tools rendered with fixture session |
| Overview metrics and reset label | YES | YES | NO | NO | Unit test + browser load check |
| Navigation and capability-gated Agency | YES | YES (prior + current probe) | NO | NO | Browser probe + API tests |
| Responsive 360-1440, no overflow | YES | YES (overview/leads/tools at 1440/768/390/360, 0 px) | NO | NO | Browser probe |
| Keyboard and axe accessibility | YES | PARTIAL (axe 0 on 5 pages; drawer/dialog keyboard/focus in browser probe 53/53; no screen reader) | NO | NO | Browser probe + prior audit |
| Public/workspace theme and components | YES | YES (prior + current probe) | NO | NO | Axe 0; theme unit tests |

## Leads, audit, tools

| Criterion | Implemented | Local | Staging | Production | Evidence |
| --- | --- | --- | --- | --- | --- |
| Search, filters, sorting, pagination | YES | YES (prior + API tests) | NO | NO | API/e2e + prior browser |
| Status, notes, deal value persist | YES | YES (e2e + prior browser) | NO | NO | e2e partial update checks |
| Follow-up scheduling | YES | YES (e2e) | NO | NO | e2e checks |
| Add lead with live audit + quota | YES | YES (e2e + local staging add-manual 200) | NO | NO | e2e checks + staging smoke |
| Bulk status, DNC, delete, webhook gates | YES | YES (e2e) | NO | NO | e2e checks |
| Audit findings display in drawer | YES | YES (unit + prior browser) | NO | NO | lib tests + prior probe |
| DNC dedupe and remove | YES | YES (e2e isolate/delete + browser prior) | NO | NO | e2e checks + API |
| Proof Card generation, retrieval, views | YES | LOCAL-STAGING | NO | NO | Worker tests + local staging check |
| CSV/JSON workspace export | YES | YES (local staging 200; CSV formula/phone parsed) | NO | NO | Worker CSV/JSON export parsed: `'=SUM(1,1)`, phone `+` kept, JSON raw |
| CLI CSV/XLSX/JSON export | YES | YES (real local staging, parsed with csv/json/openpyxl) | NO | NO | 4 fixture leads including formula/phone rows; CLI CSV/XLSX neutralized, XLSX cell type `s`, JSON raw; legacy CSV also neutralized |
| Agency profile tier rules | YES | YES (remediation tests + independent probe) | NO | NO | FREE 403; PRO branding and clear webhook only; non-empty webhook/rotate denied; AGENCY/OWNER full |
| Upgrade request and plan change | YES | YES (e2e + prior browser) | NO | NO | e2e checks |
| Payment rails hidden when unconfigured | YES | YES (unit + prior browser) | NO | NO | lib tests |

## CLI and platform

| Criterion | Implemented | Local | Staging | Production | Evidence |
| --- | --- | --- | --- | --- | --- |
| Source bundle builds and verifies | YES | YES | N/A | N/A | `package_cli.py --verify`: 57 files, CLI 1.0.0 |
| Linux/macOS source install via install.sh | YES | YES (Linux temp home) | N/A | N/A | install smoke test |
| Windows source install via install.ps1 | YES | NO | N/A | N/A | Static review only; NOT-VERIFIED |
| Termux install and TUI compact profile | YES | PARTIAL (unit profile tests, no real Termux) | N/A | N/A | TUI tests; real Termux NOT-VERIFIED |
| Compiled macOS binary | YES (workflow) | NO | N/A | N/A | Workflow static; default tag `v1.1.2`; no macOS runner |
| Desktop/Linux binary | NO (source install supported) | N/A | N/A | N/A | Documented limitation |
| CLI signing, pairing, sync, leads, DNC | YES | YES (unit + e2e + local staging export/leads) | NO | NO | TUI tests + Worker tests |
| CLI update keeps account/config | YES | PARTIAL (reinstall path does not delete user files) | N/A | N/A | Installer review; verify manually if needed |
| HQ admin protected and functional | YES | YES (automated + Chromium local staging) | NO | NO | Anon/non-owner GET and HEAD 404 cloaked; owner unlock, lock, admin vault cookie alone 403, replay 403, cookie HttpOnly/SameSite=Strict |
| HQ manual workflow on Cloudflare | YES | NO | NO | NO | Documented limitation |

## Release automation and packaging

| Criterion | Implemented | Verified here | Evidence |
| --- | --- | --- | --- |
| CI workflow runs tests and build | YES (workflow file) | NO (GitHub run not executed) | `.github/workflows/ci.yml` |
| Deploy workflow is manual only with prechecks | YES (workflow file) | NO (GitHub run not executed) | `.github/workflows/deploy-worker.yml` has `workflow_dispatch` only; tests and build before remote schema/deploy |
| Release workflow builds, checksums, verifies upload | YES (workflow file) | NO (workflow run not executed) | `.github/workflows/build-macos.yml` flat `SHA256SUMS.txt`, upload, download, `shasum -c` |
| Source archive excludes bloat | YES | YES | `rentasweep-v1.1.2-rc-certified.zip` extracted and inspected; excludes screenshots, raw captures, SQLite, logs, caches, node_modules; only brand assets remain; SHA-256 in sidecar |

## Release decision

Status: **B. RELEASE CANDIDATE READY WITH EXPLICIT OWNER BLOCKERS** (independent certification audit, 2026-12-20). The source candidate and local staging behavior pass the full suite, an independent 54-check security probe, a 53-check Chromium browser/accessibility probe, and parsed export checks across every export path. Eight defects from the prior report were fixed and covered by regression tests. Production is NOT launch-ready until the owner closes Cloudflare staging, real email delivery, real Windows/Termux/macOS checks, GitHub release publishing, and production approval. Do not promote to production before those are closed.

## Pass 4 final status (2026-12-20)

| Area | Implemented | Verified locally | Externally verified | Production approved | Evidence / notes |
| --- | --- | --- | --- | --- | --- |
| Canonical React app at root (`/`, `/workspace/*`), legacy frontend removed | YES | YES (local Chromium, 48/48; integration 57/57) | NO | NO | Root landing/docs/auth/workspace; retired paths return branded 404; one broadcast UI |
| Discovery hardened (empty/failure/timeout/partial/duplicate/DNC/quota/tenant/validation) | YES | YES (`test_pass4.mjs` 51/51, HTML audit 16/16) | NO (live providers blocked) | NO | DuckDuckGo HTTP 403 in sandbox; Serper/SerpApi keys absent |
| Connections truthfulness | YES | YES (browser + 51 tests) | NO | NO | Shows configured booleans, modes, server key boundary; no secret |
| CLI parity and packaging | YES | YES (58/58, 77/77, 57-file bundle, `sh -n`) | NO (Windows/Termux/macOS blocked) | NO | No CLI code changed |
| Legacy frontend removal | YES | YES (`legacy_frontend/` absent; retired URLs 404; earlier archives kept) | n/a | NO | No schema change |
| Final archive | YES | YES (`rentasweep-v1.1.2-pass4-final.zip` extracted, diffed, SHA-256 sidecar) | n/a | NO | 15 reports; owner blockers documented |
