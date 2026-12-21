# Pass 4 Frontend Route and Interaction Report

> Finalization note (2026-12-21): the legacy frontend was removed. `/next*`, `/app*` and old `*.html` paths return the branded 404; hash URL compatibility was removed. Discovery counts in the earlier probe used 3 candidates; the final probe used a 2-candidate mocked response. Final route inventory and checks: `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md`.

Date: 2026-12-20. Environment: local staging (`tools/dev_server.mjs` with real `worker.js` + seeded SQLite + mocked provider/website fetches), Chromium headless shell, built React assets from `frontend/`.

## 1. Canonical routes (final)

RentaSweep has one canonical React application at the site root. `/next/` is retired and redirects to the canonical routes. See `PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`.

| Route | Owner | Result | Evidence |
| --- | --- | --- | --- |
| `/`, `/docs`, `/privacy`, `/changelog`, `/status`, `/terms` | React public site shell | Direct navigation and refresh return the React page with canonical metadata | Browser probe; `test_frontend_integration.mjs` 57/57 |
| `/login`, `/signup`, `/verify`, `/device`, `/logout` | React public site shell | Render and complete auth flows; `return` honored; magic link auto-verifies; device code prefilled | Browser probe; integration tests |
| `/workspace`, `/workspace/overview`, `/workspace/leads`, `/workspace/tools`, `/workspace/agency`, `/workspace/account` | React workspace shell | Direct navigation, refresh, history, auth redirect and sign-out verified | Browser probe; integration tests |
| `/workspace/discovery` | React workspace route | Form, validation, real job submit, candidate table, Save to workspace, duplicate save, recent runs reload/reopen | Browser probe; `test_pass4.mjs` 51/51 |
| `/workspace/connections` | React workspace route | Loads provider waterfall, configured states, server key boundary, supported modes and no BYOK line | Browser probe; integration tests |
| `/workspace/device`, `/device` | React public site shell -> Device page | CLI device approval works signed in; `?code=` prefilled | Browser probe; TUI tests |
| `/next`, `/next/`, `/next/*`, `/app*`, old `*.html`, `/lists.js` | Worker | Removed; branded 404 with no redirect | Browser probe; `test_frontend_integration.mjs` |
| `/p/:proofId` | Worker-rendered Proof Card | Unchanged | Existing tests, local staging verify |
| `/hq`, `/admin` | Worker-rendered owner console | Unchanged source; cloak and unlock behavior preserved | `test_worker_e2e.mjs` 394/394; Pass 3 browser evidence |
| `/api/*` | Worker | No API contract change in the migration; `/api/providers` now includes `modes` and `user_keys_supported` (already returned by the Worker, now displayed) | All Worker/API suites |

## 2. Interactions verified in the browser

| Control | Action | API | Real outcome | Tested |
| --- | --- | --- | --- | --- |
| Workspace guard | Open `/workspace/leads` signed out | none | Redirect to `/login?return=%2Fworkspace%2Fleads` | Browser probe |
| Retired path | Open `/next/` or `/login.html` | none | Branded 404, no redirect | Browser probe (final) |
| Magic link | Open provisioned magic URL | `POST /api/auth/verify` | Signs in, lands `/workspace/overview`, token removed from URL | Browser probe |
| One-time code | Open `/verify?email=...&return=/workspace/tools` | `POST /api/auth/verify` | Email prefilled; code signs in and lands `/workspace/tools` | Browser probe |
| Discovery form | Location, category, mode `Paid API only`, limit 5, Run | `POST /api/discovery/jobs` | Job completed: "Provider: Serper. Found 3, unique 2, audited 1, Do Not Contact skipped 0, already saved 0." | Browser probe (mock provider) |
| Candidate table | View result | `GET /api/discovery/jobs/:id` | Two rows: Browser Dental (score 48, amber) and No Site Browser Clinic (score 100, critical) | Browser probe |
| Save to workspace | Click Save on each candidate | `POST /api/leads/add-manual` | Both rows show Saved; toast confirms; leads persist | Browser probe + SQLite check |
| Duplicate save | Reopen job, Save first candidate again | `POST /api/leads/add-manual` | Message "That lead was already in your workspace."; no duplicate | Browser probe |
| Recent runs | Reload Discovery | `GET /api/discovery/jobs?limit=5` | Persisted job "dentist in Banani" appears; View results restores two candidates | Browser probe |
| Leads page | Open `/workspace/leads` | `GET /api/leads` | Both saved candidates appear | Browser probe |
| Connections | Open `/workspace/connections` | `GET /api/providers` | Shows "Configured on server", "Not configured", "Always available", modes line; no key value | Browser probe |
| History | Navigate overview -> discovery, Back, Forward | none | Routes restore correctly | Browser probe |
| Sign out | Account menu -> Sign out | `POST /api/auth/logout` | Returns to `/login?return=/workspace/overview`; next workspace visit redirects to login | Browser probe |
| CLI device deep link | `/workspace/device?code=RS-ABCD`, `/device?code=RS-WXYZ` | none | Device page renders with prefilled code | Browser probe |
| API cookie | Fetch `/api/auth/me` in page | `GET /api/auth/me` | 200 with the same-origin session user | Browser probe |

## 3. Truthfulness checks

- The browser run used a local mock preload for provider and website fetches, because no paid provider keys exist in this workspace and DuckDuckGo returned HTTP 403 in the sandbox. The UI showed the real job lifecycle, persisted jobs and saved leads in SQLite; it did not fake a provider response in application code.
- The earlier unmocked browser run (no paid keys) recorded DuckDuckGo HTTP 403 and showed "Failed" with provider attempts; that honest-failure evidence is retained in `PASS4_PROVIDER_AND_CONNECTIONS_REPORT.md`.
- No provider key input or browser storage exists.
- Saving uses the existing `/api/leads/add-manual` route; quota, dedupe and validation stay on the server.
- Browser probe found 0 unexpected console errors or page errors during signed-in flows.

## 4. Build output

`cd frontend && npm run build` passed after the final source edit (re-run 2026-12-21). Assets served from `cloudflare_app/public/assets/`: `app-C0yZ50tj.css`, `app-Djm0f0Fv.js`, `site-BUqSlmNG.js`, `workspace-Ohq8KIi8.js`. React shells: `cloudflare_app/public/index.html`, `cloudflare_app/public/workspace/index.html`.

## 5. Not verified

- Live paid provider candidate rendering and Save in a real browser on Cloudflare (requires provider keys and staging).
- Real email magic-link delivery (local staging pre-provisions users).
- Firefox and WebKit/Safari, real devices, screen reader output.
- Manual `/hq` walkthrough on Cloudflare staging.
