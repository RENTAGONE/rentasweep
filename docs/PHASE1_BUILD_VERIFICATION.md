> Historical Pass 4 Phase 1 record (2026-12-19/20). References to `/next/` and `NEW_FRONTEND_ENABLED` below describe the pre-migration state and no longer match the delivered app. Current canonical behavior: React at `/`, `/workspace/*`, `/next/*` and legacy `*.html` redirect 301, legacy pages in `legacy_frontend/public/`, assets in `cloudflare_app/public/assets/`. See `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`.

# RentaSweep Phase 1 - Build Verification Report

Date: 2026-12-20
Command run: `cd repo/frontend && npm ci && npm run build`

## Result

**PASS after one fix.** The Phase 1 report said Vite/TypeScript could not be run and that its type check used a React type shim. I ran the real pinned install and build.

```
> rentasweep-frontend@0.1.0 build
> tsc --noEmit && vite build

vite v6.4.6 building for production...
✓ 60 modules transformed.
../cloudflare_app/public/next/index.html                      0.96 kB │ gzip:  0.52 kB
../cloudflare_app/public/next/workspace/index.html            0.97 kB │ gzip:  0.52 kB
../cloudflare_app/public/next/assets/app-CfX8TClj.css        24.73 kB │ gzip:  5.86 kB
../cloudflare_app/public/next/assets/site-WHEciFYm.js        25.49 kB │ gzip:  8.32 kB
../cloudflare_app/public/next/assets/workspace-w_5_uilp.js   58.84 kB │ gzip: 16.61 kB
../cloudflare_app/public/next/assets/app-DO55WKc5.js        179.41 kB │ gzip: 59.42 kB
✓ built in 1.42s
exit code 0
```

## Dependency facts (from installed `node_modules`, not assumptions)

| Package | Installed version | Declared range |
| --- | --- | --- |
| react | 18.3.1 | `^18.3.1` |
| react-dom | 18.3.1 | `^18.3.1` |
| typescript | 5.9.3 | `^5.7.2` |
| vite | 6.4.6 | `^6.0.7` |
| @types/react | 18.3.x | `^18.3.12` |
| @types/react-dom | 18.3.x | `^18.3.1` |
| @vitejs/plugin-react | 4.x | `^4.3.4` |

Runtime: Node v24.22.1, npm 11.19.1. `npm ci` completed with 0 vulnerabilities. `npm ci` used the committed `package-lock.json`.

## FIXED-01 - Real React 18 typings broke the TypeScript build (P1, fixed in integration)

- **File:** `frontend/src/features/site/Landing.tsx`
- **Error:** `TS2322: Type 'RefObject<HTMLInputElement | null>' is not assignable to type 'Ref<HTMLInputElement> | undefined'` at `AuditBox`'s `TextField inputRef={inputRef}`.
- **Cause:** the component prop was typed `React.RefObject<HTMLInputElement | null>`; the real `@types/react` 18 `useRef<HTMLInputElement>(null)` returns `RefObject<HTMLInputElement>`. The earlier loose shim did not catch this.
- **Fix:** changed the prop type to `React.RefObject<HTMLInputElement>` (one line). No behaviour change.
- **Verified:** `tsc --noEmit` reports 0 errors; Vite build succeeds; `npm test` 22/22 pass.

## Output structure and paths

- Base URL: `/next/` (matches `vite.config.ts` `base` and the Worker `/next/` routes).
- Output directory: `cloudflare_app/public/next/` with `emptyOutDir: true`; old spike assets were removed.
- Entry HTML files: `/next/index.html` (title `RentaSweep`), `/next/workspace/index.html` (title `Workspace | RentaSweep`).
- All JS/CSS references are absolute `/next/assets/<name>-<hash>.<ext>`; all hashed.
- Shared API chunk `app-DO55WKc5.js` contains the endpoint strings; `site-*.js` and `workspace-*.js` are entry chunks.
- Worker serves `/next/` and `/next/workspace/index.html` via `ASSETS`; `/next/assets/*` is served by the Worker's asset branch with `cache-control: public, max-age=31536000, immutable` (tested in `tests/test_frontend_integration.mjs`, 35 checks pass).

## Service worker / cache

- `cloudflare_app/public/sw.js` was inspected: cache name `rs-1.1.0`; it intercepts navigations only with network-first and `/offline` fallback. It does not cache JS/CSS or the `/next/` entry HTML.
- The new entries do not register a service worker. Built assets are content-hashed, and entry HTML is served with `no-cache`; stale-code risk is low. No cache version change was needed, and none was made.
- Note: legacy `/workspace` still uses the legacy service worker registration; that is unchanged.

## Frontend unit tests

`cd frontend && npm test` → **22/22 pass** (Node built-in test runner on TypeScript; score bands, contact classification, filters, errors, client, quota, capabilities, payments, URL safety).

## Not verified in build step

- No production Cloudflare build/deploy step exists for the frontend (`.github/workflows/deploy-worker.yml` does not run Vite). `public/next/` is committed build output; the rebuilt output is in this package.
- Bundle size budgets / Lighthouse were not run.
