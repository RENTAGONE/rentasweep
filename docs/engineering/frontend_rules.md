# Frontend Rules

## 1. Structure

- Entry points: `frontend/src/site.tsx` (public/auth, history router at canonical `/`) and `frontend/src/workspace.tsx` (app, history router at `/workspace/*`). The Worker serves `public/index.html` for public/auth routes and `/workspace/device`, and `public/workspace/index.html` for other `/workspace/*` routes. Retired `/next*`, `/app*` and old legacy `*.html` paths return the branded 404; the legacy frontend is removed.
- Shared code lives in `api/`, `lib/`, `state/`, `ui/`, and `styles/`. Feature screens live in `features/site/` and `features/app/`.
- All HTTP goes through `api/client.ts` and `api/endpoints.ts`. All response types live in `api/types.ts` and must match real Worker JSON, including JSON-string fields such as `defect_flags_json` and `payload_json`.
- Icons come from `ui/Icon.tsx`. Shared controls come from `ui/kit.tsx`. Extend an existing component before adding a duplicate.

## 2. State and truth

- `SessionProvider` loads `/api/config` and `/api/auth/me` together. Unknown capability means unavailable, never allowed.
- Capabilities come only from `/api/auth/me` and `/api/config`. Do not infer plan rights from the plan name alone when the server sends a capability flag.
- Never render a metric, price, quota, or score that the server did not send. Missing scores show "Unavailable", not 0.
- Contact classification uses only server `sniper_tags` (DIRECT_MOBILE, RECEPTION). Never infer phone type from number shape in the UI.
- Payment rails show only rails with `configured: true`, an account, and `payments_enabled`. Never show an unconfigured rail.
- Hide Log in links when `/api/config` reports `email_auth_enabled: false`. Signup stays visible unless public signup is disabled.
- Keep existing form values when a request fails. Disable duplicate submits while a request is in flight. Loading buttons show progress and do not accept a second click.

## 3. Error and loading states

- Every data screen needs loading, error, empty, and success states. Errors must use `ErrorBanner`/`describeError`, which hides raw SQL or stack text.
- A 401 triggers one coordinated signed-out transition, not a redirect loop. Auth screens opt out with `coordinate401: false`.
- A read-only account (hold, suspended, maintenance) shows the reason banner and disables write actions with an explanation; the server still enforces the rule.
- Destructive actions use a confirmation dialog with exact scope. Never offer undo unless a real undo exists.
- Do not claim a server action succeeded before the response confirms it.

## 4. Accessibility and keyboard

- Use semantic HTML first. Buttons trigger actions; links navigate.
- Every input has a visible label. Errors are linked and announced. Icon-only buttons require an accessible name.
- Skip link must reach `<main id="main" tabindex="-1">`. Route changes move focus appropriately.
- Dialogs and the mobile drawer are modal with focus trap, Escape close, focus restoration, and backdrop handling. Desktop drawer is a complementary panel with Escape close and focus restore.
- Focus must always be visible. Use the shared focus token. Color must not be the only carrier of meaning.
- Respect `prefers-reduced-motion` for smooth scrolling and transitions.
- Do not use ARIA to repair wrong HTML semantics.

## 5. Responsive and content rules

- Test widths 360, 390, 768, 1024, 1280, 1440. No page-level horizontal overflow. Tables switch to cards below 900 px in leads. Public nav switches to menu at 899 px and below.
- Long domains, emails, and business names must wrap or truncate without breaking layout.
- Use ASCII hyphens in product copy. The repository tests reject em dash and en dash characters.
- Do not use fabricated testimonials, logos, counts, screenshots of invented data, or claim a feature works in the browser when it requires the CLI.
- The Docs page must list real commands, real install URLs, and real limitations. Update it when CLI flags or installers change.

## 6. Build rules

- Run `cd frontend && npm test` and `npm run build` for any frontend change. `npm run build` runs `tsc --noEmit`, `scripts/clean-build.mjs`, and writes `cloudflare_app/public/` (`index.html`, `workspace/index.html`, `assets/*`).
- Commit rebuilt `cloudflare_app/public/` shells and `assets/` only with the source that produced them. Do not hand-edit hashed assets, and keep `hq.html`, `404.html` and shared Worker assets in `public/`. Do not add a second frontend or old HTML pages back.
- Keep `frontend/package-lock.json` in sync with `package.json`. Do not upgrade dependencies as part of an unrelated fix.
- Frontend tests use Node's built-in test runner on TypeScript files. Add focused tests for pure helpers under `frontend/tests/`.
