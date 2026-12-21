> Historical Pass 4 Phase 1 record (2026-12-19/20). References to `/next/` and `NEW_FRONTEND_ENABLED` below describe the pre-migration state and no longer match the delivered app. Current canonical behavior: React at `/`, `/workspace/*`, `/next/*` and legacy `*.html` redirect 301, legacy pages in `legacy_frontend/public/`, assets in `cloudflare_app/public/assets/`. See `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`.

# Frontend Phase 1: build notes

Scope: the new React + Vite + TypeScript frontend in `frontend/` (owner decision D1). The Worker, backend logic, schema, CLI, `/hq` and the legacy frontend under `cloudflare_app/public/` are unchanged.

## Build and deploy implications

1. `npm run build` (in `frontend/`) runs `tsc --noEmit` then `vite build`, and writes **content-hashed** files to `cloudflare_app/public/next/` (base `/next/`, `emptyOutDir: true`).
2. `.github/workflows/deploy-worker.yml` does **not** build the frontend. `public/next/` is committed build output, so someone must run the build and commit that folder **before** a deploy for new code to ship.
   - **Update 2026-12-20 (integration pass):** this archive now contains the real build output from `cd frontend && npm ci && npm run build` (React 18.3.1, TypeScript 5.9.3, Vite 6.4.6). One typing fix was needed in `src/features/site/Landing.tsx` (`AuditBox` `inputRef` type). See `docs/PHASE1_BUILD_VERIFICATION.md`. The earlier note saying the sandbox could not run Vite is no longer true.
3. `npm test` runs Node's built-in test runner on TypeScript directly. It needs Node 22.18 or newer (type stripping), which matches the deploy workflow's Node 22. No test dependency was added.
4. No runtime dependency was added. `package.json` keeps `react`/`react-dom` 18.3.x; `package-lock.json` is untouched.
5. Do not run `tools/build_html_assets.py` for this work: legacy HTML is unchanged, so `html_assets.js` stays valid.

## How it is served (existing architecture, nothing changed)

| URL | Served by | Notes |
| --- | --- | --- |
| `/workspace/overview`, `/leads`, `/tools`, `/agency`, `/account` | Worker returns `/next/workspace/index.html` for every `/workspace/*` except `/workspace/device` | History-mode router with base `/workspace` |
| `/workspace` (exact) | Legacy page unless `NEW_FRONTEND_ENABLED=true` (set only in `wrangler.staging.toml`) | The new app redirects `/` to `/overview` itself |
| `/next/` | Worker (`run_worker_first` lists `/next` and `/next/`) | Public site and auth pages, **hash router** (`/next/#/login`) |

Public and auth pages use hash routes because the Worker only serves `/next` and `/next/` as an entry. Real paths such as `/next/login` would need a Worker routing change, which needs separate approval (D4). The legacy `/login`, `/signup`, `/verify`, `/device`, `/logout`, `/docs`, `/changelog`, `/status`, `/privacy`, `/terms` stay as they are and remain the fallback. Magic links in emails still land on the legacy `/verify` page.

## Service worker and stale assets

`public/sw.js` (cache `rs-1.1.0`) only intercepts navigations (network first, `/offline` fallback). It never serves JS or CSS from cache, and the new entries do not register or change it. Built assets are content-hashed and the entry HTML comes from the Worker, so a rebuild cannot serve stale code. If the legacy shell is ever replaced, bump the cache name then.

## Source layout

```
frontend/src/
  lib/        pure logic, unit tested (score bands, contact class, filters, errors, quota, payments, URL safety)
  api/        single client (credentials, timeouts, 401 policy, error taxonomy), typed endpoints
  state/      session (+ capabilities), toasts
  ui/         icons (in-house set), primitives (button, fields, custom select, dialog, banners)
  features/   site/ (landing, auth, static pages) and app/ (shell, overview, leads, drawer, tools, agency, account)
  styles/     tokens.css (Abyss + Pearl + accent candidates), app.css
frontend/tests/   node:test suites (22 tests)
(tools/frontend_verify/ mock harness was removed in Pass 4 finalization; real browser probe evidence is in PASS4_LEGACY_REMOVAL_REPORT.md)
```

## Decision records (candidates, pending owner approval)

- **Accent hue.** Three candidates exist as `data-accent` token sets. Default is `bubblegum` `#E879A9`: button text contrast 6.3:1 and accent on elevated surface 5.7:1. `dusty` also passes. `deep` fails AA for button text (4.3:1) unless white text is used (4.0:1, still below 4.5). The page sets `data-accent="bubblegum"`; there is no user-facing switcher.
- **Typeface.** System UI stack (no licence cost, no network, CSP-safe).
- **Icons.** In-house outline set in the Lucide style (`ui/Icon.tsx`). Swapping to `lucide-react` later only touches that file.
- **Theme.** Abyss default; Pearl supported structurally (`rs_theme` = `dark|light`, the same key as the legacy site). Pearl visual parity review is Phase 1.1.
- **Contrast fixes made during build:** Abyss muted text `#A094A3` (was 4.45:1 on elevated), Pearl muted `#6A5E6B`, Pearl accent text `#A8325F`.

## Behaviour rules enforced in code (and tested)

- Score bands: Critical 70+, Amber 40 to 69, Green below 40; missing, non-numeric or out-of-range scores show "Score unavailable", never 0 or a clamped value. Higher is worse, stated in the UI.
- Contact route comes only from backend `sniper_tags` (`DIRECT_MOBILE`, `RECEPTION`); WhatsApp links appear only for a classified direct mobile.
- Single status update always re-sends the lead's existing note and deal value, because the Worker route overwrites `notes` and `deal_value` with whatever is sent (omitting them erases them).
- Payment rails: only rails with `configured: true` and a non-blank account are shown (D6).
- Capabilities from `/api/auth/me`; unknown means unavailable. Account hold, suspension and maintenance disable change actions with a stated reason; the server stays authoritative.
- Mutations are never auto-retried; a network failure on a write says the outcome is unconfirmed.
- Success toasts and banners only follow a confirmed server response; bulk results report the server's `updated` vs `requested`.
- Post-login return paths are allowlisted to `/workspace`.
