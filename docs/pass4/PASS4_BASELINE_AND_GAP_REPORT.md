# Pass 4 Baseline and Gap Report

> Historical baseline record from the first Pass 4 audit. Final state: `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md`.

Date: 2026-12-20. Baseline source: Pass 3 certified archive and the current `repo/` tree.

## 1. Pass 3 archive verification

| Item | Observed | Status |
| --- | --- | --- |
| Archive | `rentasweep-v1.1.2-rc-certified.zip`, 1,048,826 bytes, 222 files | PASS |
| SHA-256 | `4ff5335a0dbb40013605ddbad44e6b2b2e9477d797fb04787884955c62fe0c51`; `sha256sum -c` OK | PASS |
| Archive vs source | Extracted to `/tmp/p4-base`; `diff -qr` against `repo/` (excluding `node_modules`, `.git`, caches, `.staging`) found no differences | PASS |
| Branch / HEAD | `freebuff/5e57152988fded2a0f00c4c5`; HEAD `b9b455a Import cloud project files`; worktree untracked, no commits | OBSERVED |
| Toolchain | Node v24.22.1, npm 11.19.1, Python 3.12.3; dependencies installed from lockfiles | OBSERVED |

## 2. Baseline suite (reproduced before edits)

| Check | Result | Status |
| --- | --- | --- |
| `node tests/test_worker.mjs` | 10/10 | PASS |
| `node tests/test_worker_e2e.mjs` | 396/396 | PASS |
| `node tests/test_staging_security.mjs` | 39/39 | PASS |
| `node tests/test_remediation.mjs` | 40/40 | PASS |
| `node tests/test_frontend_integration.mjs` | 35/35 | PASS |
| `cd frontend && npm test` | 24/24, 0 skipped | PASS |
| `cd frontend && npm run build` | Passed; assets `app-C0yZ50tj.css`, `site-JNbudcMO.js`, `workspace-EOiLJHrz.js`, `app-qXvLL-o1.js` | PASS |
| `python3 -m unittest discover -s tests -p test_v7_1.py` | 58/58 | PASS |
| `python3 -m unittest discover -s client_v7_1/tests -p test_rentasweep_tui.py` | 77/77 | PASS |
| `sh -n install.sh` | exit 0 | PASS |
| `python3 tools/package_cli.py --out /tmp/p4-cli.tar.gz --verify` | 57 files; verified `RentaSweep CLI 1.0.0 (python)` | PASS |

No Pass 3 regression was found.

## 3. Confirmed working behavior (source and test inspection)

- CLI multi-lead pipeline exists: TUI provider interface (`client_v7_1/rentasweep_tui/discovery.py`), engine (`engine.py`), auditor, ingest with signed sync (`/api/leads/sync`), and the legacy CLI (`client_v7_1/main.py`, `providers/`). Provider strategy is Serper, SerpApi, then DuckDuckGo.
- Worker owns the canonical score and findings: `auditLead` in `cloudflare_app/src/audit_engine.js`, `frictionScore`, `defectList`, `scoreLead` in `worker.js`. CLI-synced rows are rescored by the Worker.
- Single-URL audit exists on the Worker: `GET/POST /api/sandbox` (`handleSandbox`) and `POST /api/leads/add-manual` (`handleLeadsAddManual`), both using SSRF-guarded `auditExternal`.
- Auth, email verification boundary, logout revocation, CSRF, tenant isolation, `/hq` cloaking and unlock/lock, plan gates, DNC, and CSV/XLSX/JSON export safety are present with regression tests.
- Workspace frontend routes: `/workspace/overview`, `/leads`, `/tools`, `/agency`, `/account`. Tools shows CLI install commands, DNC, referrals, and webhook test.

## 4. Gaps found against the Pass 4 directive

| ID | Gap | Evidence | Effect |
| --- | --- | --- | --- |
| P4-G1 | No web discovery workflow and no discovery API | No `/api/discovery*` route in `handleApi`; Tools text says sweeps run on the user's own machine; `handleSandbox` audits one URL only and never discovers businesses | The web app cannot perform location + category discovery without the local CLI (Stage 3, Journey C) |
| P4-G2 | `jobs` table exists but no code uses it | `schema.sql` creates `jobs`; `grep jobs worker.js` shows only the schema statement | No persisted job state, no progress/result inspection |
| P4-G3 | No server-side search provider orchestration in the Worker | Worker uses `SERPER_API_KEY` only for organic owner lookups in `handleHuntOwner`; no `SERPAPI_API_KEY` use; no DuckDuckGo fallback | Web discovery cannot preserve the Serper → SerpApi → DuckDuckGo waterfall |
| P4-G4 | No provider connection/status surface | No `/api/providers` route and no Connections UI; no documented boundary for BYOK | Users cannot see which providers are enabled or how to configure them (Stage 4, G13) |
| P4-G5 | Frontend has no Discovery or Connections route | `WorkspaceApp.tsx` route list and `AppShell.tsx` nav list contain only overview/leads/tools/agency/account | New backend capability would have no usable entry point |
| P4-G6 | Documentation does not describe web discovery or provider status | `README.md`, `docs/API_CONTRACT.md`, architecture map, matrices, tracker | Needed after implementation |

## 5. Documentation drift and discrepancies

- Pass 3 documents describe discovery as CLI-only. After Pass 4, they must also describe the server-side discovery job route, provider status, and workspace pages.
- The Master Project Vault is not present in this repository or workspace. Project records here are `docs/` plus root context files (`RENTASWEEP_FULL_CONTEXT*.md`, `BUILD_STATE.md`, handoffs). Those files are updated or explicitly noted.
- `/api/config` stays public. Provider key presence is exposed only to signed-in users through `/api/providers` as booleans, never key values.

## 6. Owner-controlled blockers (unchanged)

- No Cloudflare credentials (`CLOUDFLARE_API_TOKEN`, account id): staging and production Worker/D1 are not verified.
- No real email provider: OTP/magic-link delivery is mocked only.
- No paid SERP provider keys: live Serper/SerpApi responses and free DuckDuckGo reachability are mocked only.
- No real Windows, Termux, macOS binary run, WebKit/Safari, Firefox post-change pass, or screen reader.
- GitHub workflows and the fresh `v1.1.2` release are not executed here.

## 7. Potentially breaking changes

None planned. New routes are additive. New workspace routes are additive. Existing tables and columns are reused; the existing `jobs` table is populated for the first time. Existing CLI and API contracts stay valid.

## 8. Pass 4 implementation plan

1. Worker: add `POST /api/discovery/jobs`, `GET /api/discovery/jobs`, `GET /api/discovery/jobs/:id`, and `GET /api/providers`; run the Serper → SerpApi → DuckDuckGo waterfall, normalize and deduplicate, apply DNC, audit websites through the existing SSRF-guarded canonical path, and persist job state in `jobs`.
2. Frontend: add `/workspace/discovery` and `/workspace/connections` pages, typed API calls, nav entries, loading/error/empty states, and save-to-workspace via the existing `/api/leads/add-manual` policy path.
3. Tests: add `tests/test_pass4.mjs` with mocked providers and websites; add frontend unit coverage; run all suites; rerun browser and export checks.
4. Docs: add the Pass 4 report set, update existing contract/matrices/tracker/limitations/changelog.
5. Package: build `rentasweep-v1.1.2-pass4.zip` and sidecar, extract, diff against the tree, scan for secrets and runtime artifacts.

## 9. Audit of the previous Pass 4 delivery and closure in the final archive

| Check | Result |
| --- | --- |
| `rentasweep-v1.1.2-pass4.zip` SHA-256 check | OK; `de35871257ebdeb8413e15353b471e6aaaed647aae40c733f4b7068b0ac9cb42` |
| File and report count | 239 files; 14 `PASS4_*.md` reports |
| Claimed feature files present | `Discovery.tsx`, `Connections.tsx`, `test_pass4.mjs`, `worker.js`, `public/next/index.html` |
| Exclusion scan | No dependencies, databases, caches, `.env` or probes |
| Gaps found and closed in final archive | `/next/` second app migrated to canonical root; `stale_copyright` regex defect fixed; discovery `null`/array body and candidate audit fallback hardened; Connections modes/BYOK line added; Save workflow verified in browser with mocked provider and SQLite persistence; reports/docs updated to final counts |
| Final archive | `rentasweep-v1.1.2-pass4-final.zip` + `.sha256`; 15 reports; extracted tree matches `repo/` excluding dependencies/caches |
