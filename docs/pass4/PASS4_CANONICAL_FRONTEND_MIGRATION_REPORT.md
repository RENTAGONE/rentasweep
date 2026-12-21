# Pass 4 Canonical Frontend Migration Report

> Superseded in part on 2026-12-21: the legacy frontend was removed completely. `/next*`, `/app*` and old `*.html` paths now return the branded 404 (no redirects), and hash URL compatibility was removed. The rollback artifact `legacy_frontend/` no longer exists in the delivered product. See `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md` for the final state, route inventory and 48/48 browser probe.

Date: 2026-12-20. Status: **COMPLETED LOCALLY; staging/production deploy NOT VERIFIED**.

## 1. Decision

RentaSweep now has one canonical React application at the site root (`/`) and `/workspace/*`. The old `/next/` application is retired from the user experience. Legacy HTML pages are preserved as a rollback artifact under `legacy_frontend/public/` and in the previous archive `rentasweep-v1.1.2-pass4.zip`.

This is a release architecture decision. It is included in the final acceptance matrix (`G25`-`G32`) and in `PASS4_INDEPENDENT_RELEASE_AUDIT.md`.

## 2. What was inspected before the change

- `cloudflare_app/src/worker.js` served legacy HTML pages from `cloudflare_app/public/*.html` at canonical paths, served the React build under `/next/`, and served legacy `/workspace` unless `NEW_FRONTEND_ENABLED` was true.
- `frontend/vite.config.ts` built with `base: "/next/"` into `cloudflare_app/public/next/`.
- The React site shell had its own routing and hash compatibility; workspace pages were already React but opt-in.
- Legacy login, verify, logout, device approval, docs, legal pages and dashboard were separate static HTML files using `ui.js`.

## 3. What changed

### Build and assets

- `frontend/vite.config.ts`: `base: "/"`; multi-page inputs `index.html` and `workspace/index.html`; output into `cloudflare_app/public/`; `clean-build.mjs` removes only generated build entries before each build and keeps `hq.html`, `404.html`, and shared legacy assets needed by the Worker and service worker.
- Built assets now live at `cloudflare_app/public/assets/`: `app-C0yZ50tj.css`, `app-BoXpzMWf.js`, `site-B4cn8xcb.js`, `workspace-SPYm55sA.js`. `index.html` and `workspace/index.html` are the two shells.
- Generated files `docs` and `privacy` are React routes, not legacy HTML pages.

### Worker routing

- `PUBLIC_APP_ROUTES`: canonical public paths (`/`, `/docs`, `/changelog`, `/status`, `/privacy`, `/terms`, `/login`, `/signup`, `/verify`, `/device`, `/logout`) serve the React public shell with CSP and no-cache headers.
- `/workspace` and `/workspace/*` always serve the React workspace shell (except `/workspace/device`, which uses the public shell so signed-out CLI users can approve a device). `NEW_FRONTEND_ENABLED` is removed from code, Wrangler configs, dev server, verify script and active docs.
- `/next`, `/next/`, and `/next/*` return `301` to `/` (or to the canonical path for mapped legacy hash routes handled by the React site).
- Legacy `*.html` URLs redirect `301` to the canonical paths (for example `/login.html` -> `/login`, `/workspace.html` -> `/workspace/overview`).
- Old hash links (`/#/login`, `/next/#/login`, `/#/workspace/leads`) are mapped by `frontend/src/site.tsx` to real paths.
- Legacy magic links (`/verify?magic=...&email=...`) are processed automatically by the React `Verify` page and the token is removed from the address bar. The `return` parameter is honored, and legacy `next` is accepted.
- `/workspace/device` and `/device` both render the device approval page, including `?code=` prefill.
- `/hq` remains Worker-inlined from `hq.html` with the existing cloaking and admin controls. `html_assets.js` is regenerated to export only `hqHtml`, `notFoundHtml`, and `staticAssets`.
- `/p/:proofId`, `/api/*`, public assets, `/og-card.png`, `sw.js`, and `manifest.json` keep their paths and contracts.

### Application compatibility

- Router uses the History API under the canonical root. Direct navigation and refresh work on nested routes.
- Workspace auth redirects to `/login?return=<path>`; sign-in returns to the requested workspace route. After sign-out, workspace routes redirect to login.
- `AppShell`, `Overview`, `Leads`, `Tools`, `Connections`, and `Discovery` use canonical `/workspace/...` links without `/next/`.
- `Connections` now shows the server-provided `modes` and `user_keys_supported` values so the page matches the API contract exactly.
- The service worker keeps only shared public assets; old `/next/` precache entries were removed with the old build.

### Rollback artifact

- `legacy_frontend/public/` contains all previous legacy HTML pages and assets, with `legacy_frontend/README.md` explaining scope and the rollback path. It is not served by the Worker.
- Shared assets still used by `/hq`, the branded 404 and the service worker stay in `cloudflare_app/public/`.
- The previous full archive `rentasweep-v1.1.2-pass4.zip` is kept unchanged as the second rollback point.

### Tooling, CI and tests

- `tools/build_html_assets.py` regenerated `cloudflare_app/src/html_assets.js` for the three remaining inlined assets.
- `tools/dev_server.mjs` maps canonical Worker paths for local staging.
- Both Wrangler files list canonical routes and `/assets/*` in `run_worker_first` so the Worker handles SPA routes and redirects before static assets.
- `verify_staging.mjs` checks the canonical root, workspace shell and redirects (21/21).
- `tests/test_frontend_integration.mjs` (57 checks): canonical routes, direct/refresh fallback, `/next/` retirement, redirects, workspace shell, legacy artifact presence, HQ and asset serving, Wrangler checks, bundle copy checks.
- `tests/test_worker_e2e.mjs` (394 checks): added ASSETS shim and canonical route/redirect checks; legacy page checks read the rollback artifact.
- Browser probe (Chromium headless, local staging): 48/48 checks.

## 4. Browser verification (local staging, Chromium headless)

Verified 48/48:

- Canonical `/` renders the React landing page; `<link rel="canonical">` points to the root; no link contains `/next`.
- Direct `/docs`, reload on `/docs`, `/privacy`, `/changelog`.
- Anonymous `/workspace/leads` -> `/login?return=%2Fworkspace%2Fleads`.
- Old `/next/#/login` -> `/login`.
- Magic link sign-in -> `/workspace/overview`; token removed from URL.
- One-time code sign-in from `/verify?email=...&return=/workspace/tools` -> `/workspace/tools`.
- Discovery page: provider readiness from `/api/providers`; real job submission with mocked provider returned "Found 3, unique 2, audited 1"; candidate scores 48 and 100; Save to workspace for both candidates; duplicate save message; recent runs persisted after reload; reopen restores two candidates; Leads page shows both saved candidates.
- Local SQLite evidence: discovery `jobs` rows completed with 2 candidates; three leads rows for `Browser Dental` (48, `pBrowser1`) and `No Site Browser Clinic` (100, `pBrowser2`).
- Connections: shows configured/not-configured/always-available states, modes line (`Supported modes: api, hybrid, free. Browser-provided provider keys: not supported.`), and never shows the server key value.
- Back and Forward between overview and discovery.
- No horizontal overflow at 1440, 768, 390 and 360 px on `/`, Discovery and Connections.
- axe WCAG 2 A/AA: 0 violations on `/`, Discovery and Connections.
- Sign out -> `/login?return=/workspace/overview`; workspace route after sign-out redirects to login.
- `/workspace/device?code=RS-ABCD` and `/device?code=RS-WXYZ` render the device page with prefilled code.
- `/api/auth/me` returns the same-origin session user; no unexpected console or page errors after sign-in.

## 5. Not verified

- Cloudflare staging/production routing, `_redirects`/assets behavior and custom domain behavior (no Cloudflare credentials).
- Real email delivery of magic links or codes (no provider key; local staging turns email auth off).
- Live Serper/SerpApi/DuckDuckGo responses (mocked locally; DuckDuckGo returned HTTP 403 in the sandbox).
- Firefox, WebKit/Safari, real devices and screen readers.
- Manual OWNER `/hq` walkthrough on Cloudflare staging.

## 6. Rollback plan

1. Cloudflare: roll back the Worker to the previous deployment.
2. Source: restore from `rentasweep-v1.1.2-pass4-final.zip` (pre-removal) or `rentasweep-v1.1.2-pass4.zip` (pre-migration), kept unchanged. The legacy frontend is not in the delivered product; Git history holds it.
3. No D1 schema change or data migration is needed. API routes are unchanged.
