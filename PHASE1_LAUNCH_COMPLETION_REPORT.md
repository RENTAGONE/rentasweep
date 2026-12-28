# RentaSweep Phase 1 Launch Completion Report

Date: 2026-12-27
Branch / worktree: `freebuff/5e57152988fded2a0f00c4c5` (uncommitted, not pushed, not deployed)
Plan prices and quotas were not changed (Free $0, Pro $29/mo, Agency $79/mo).

## Verdict

**Phase 1 launch candidate: PASS for local acceptance.** Every item that can be completed and
verified in this environment is implemented, built and passing. The candidate is **not yet
production-ready to publish** because the external prerequisites in the last section are still
open (remote D1 migration, production secrets, payment confirmation rails, legal review, real
provider keys and real device installs). No fake buttons, fake data or fake payment provider were
added.

## What changed

### Worker / database (`cloudflare_app/src/worker.js`, `schema.sql`, `wrangler.toml`)
- Export entitlement: CSV/JSON export is now a Pro+ feature. Free gets `403 FEATURE_DISABLED`
  with a clear message; Pro, Agency and Owner are allowed; feature overrides are honored.
- Proof Cards: no edge caching, `Cache-Control: no-store`, support email instead of any owner
  email, public removal page `/p/:id/remove`, `POST /api/proof/remove` sets `proof_removed_at`
  and removed cards return `410`. Demo Proof Card is gated behind `DEMO_PROOF_CARD_ENABLED=true`
  (default `false`).
- Owner auth: owner emails (`OWNER_EMAILS`, default `rentasweep.app@gmail.com`,
  `rentagone@gmail.com`, `rentagone.social@gmail.com` and their domains) are promoted to OWNER on
  signup/verify. Owner password (PBKDF2-SHA256) and TOTP authenticator (base32 secret, encrypted
  at rest) can be set in HQ Security. `/api/auth/owner-login` signs in with email + password or
  authenticator code; `/api/admin/unlock` accepts admin secret, owner password or TOTP code.
- Reverse pairing: signed-in `POST /api/auth/device/start` creates an immediately approved
  one-time code that the CLI claims with `POST /api/auth/device/claim`; web polling shows paired.
- CLI handoff: Discovery "Send to CLI" creates one queued job plus a 24-hour handoff; device
  authenticated CLI reads, acknowledges and starts the same job (`/api/cli/handoff*`).
- Server provider discovery: `/api/cli/providers` and `/api/session` return which provider APIs
  the server has configured.
- Scheduled runs: `scheduled_jobs` table, `/api/scheduled/*` (list, create, pause, resume,
  delete, run-now), cron trigger `*/5 * * * *`, Pro/Agency/Owner only with plan caps; due jobs
  reuse the discovery pipeline.
- HQ actions: cancel non-OWNER plan, provision Free/Pro/Agency test accounts with one-time
  codes/magic links, run due scheduled runs, approve payment syncs the matching upgrade request
  and vice versa. Added `lastInsertId` so D1/SQLite inserts return ids reliably.
- `/cli` added to public app routes and Worker-first handling.

### Website and workspace (`frontend/`)
- Full 280-entry country registry picker (search, chips, saved default), including Morocco (MA),
  in Discovery; removed the partial country logic.
- Discovery: multi-country/location/niche plan builder, "Send to CLI" handoff panel, Scheduled
  runs section (interval, schedule, pause, resume, run-now, delete).
- New `/cli` page: install commands and downloads for macOS/Linux, Android/Termux, Windows;
  website→terminal random code with live status; terminal→website link; how to choose API or
  free search.
- Workspace URL guard: unknown `/workspace/*` paths return to the public front page.
- Public site: landing always shows for signed-in visitors; Pricing reads live server plan data,
  shows allowance/feature rows and the 5-step manual payment flow; CLI added to navigation and
  footer.
- Login page: owner sign-in with password or authenticator code, redirects to `/hq`.
- Lead drawer: copy-ready outreach templates (email first touch, WhatsApp/SMS, day-3 follow-up,
  call opener). Tools: support reply templates.
- Legal pages rewritten (Terms, Privacy, Refund, Cookies) and Phase 1 changelog entry added.
- All visible UI text is English-only; Abyss default theme, rose accent and original logo kept.

### Owner HQ (`cloudflare_app/public/hq.html`, `styles.css`)
- Unlock gate and Security tab accept owner password or authenticator code.
- Security tab: owner password save, generate/disable authenticator, run due scheduled runs,
  readable security event rows, owner auth card first.
- Triage tab: create Free/Pro/Agency test accounts.
- Inspector: cancel plan for non-OWNER accounts.
- Accent aligned to site rose `#D95C8A` in light and dark themes.
- `tools/build_html_assets.py` regenerated `cloudflare_app/src/html_assets.js`.

### CLI (`client_v7_1/rentasweep_tui/`)
- `rentasweep pair [CODE]` pairs with a code created on the website or by `rentasweep login`.
- `handoff [pending|run] [--max-units]` reads and runs the website plan on the same server job.
- After login/pair the tool shows server provider readiness from `/api/cli/providers` and lets
  the user choose API search or free search; the choice is saved.

### Test expectation updates (honest)
- `tests/test_remediation.mjs`: Free export now expected `false`.
- `tests/test_worker_e2e.mjs`: demo Proof Card expected `404` when disabled, `200` when env
  enables it.
- `tests/test_frontend_integration.mjs`: demo Proof Card env set for the demo assertions.

## Verification actually observed

All commands were run in this workspace against the built application:

| Check | Result |
| --- | --- |
| `node --check cloudflare_app/src/worker.js` | pass |
| `tests/test_worker.mjs` | 10 passed |
| `tests/test_remediation.mjs` | 40 passed |
| `tests/test_v14.mjs` | 66 passed |
| `tests/test_v17.mjs` | 69 passed |
| `tests/test_v18.mjs` | 37 passed |
| `tests/test_staging_security.mjs` | 39 passed |
| `tests/test_worker_e2e.mjs` | 396 passed |
| `tests/test_frontend_integration.mjs` | 72 passed |
| `tests/test_pass4.mjs` | 51 passed |
| `tests/test_pass5.mjs` | 79 passed |
| `tests/test_html_audit.mjs` | 16 passed |
| `tests/test_v7_1.py` | OK (61 tests) |
| Phase 1 flow smoke (owner auth/TOTP, export gate, proof removal/410, demo 404, cancel plan, test accounts, schedules, handoff, web pairing) | 35 passed, 0 failed |
| `frontend` `npm run build` (tsc + vite) | pass |

### Real browser run (local staging server) and CLI run
- `/cli`: created pairing code `RS-9029019E`, status went from waiting to `paired`.
- Real Python CLI against the local server: `pair RS-9029019E` paired as the owner and stored a
  device token; `handoff pending` returned the exact job created from Discovery in the browser
  (job 1798332868086982, `dentist`, `MA`).
- Owner browser session: `/` shows the public landing, `/workspace/does-not-exist` redirects to
  `/`, Discovery picks Morocco (MA) by search, "Send to CLI" creates the queued job, Scheduled
  runs section renders, Pricing shows Free/Pro/Agency cards with the manual payment steps.
- HQ: unlocked in the browser, all three test accounts were created through the real Triage
  button (FREE/PRO/AGENCY with OTP and magic link), owner password saved through the Security
  form, `/api/auth/owner-login` returned 200 with password.
- Proof Card `/p/pf_staging_free_open`: 200, real score/finding, removal notice shown, no owner
  email exposed; `/p/pf_staging_free_open/remove`: 200 with removal form (not submitted, to keep
  the staging record intact).
- Lead drawer opens and contains the outreach templates section.

Screenshots are in `docs/phase1-evidence/`:
- `discovery-desktop.png`, `discovery-mobile.png`
- `cli-desktop.png`, `cli-mobile.png`
- `pricing-desktop.png`
- `proof-card-desktop.png`, `proof-remove.png`
- `hq-security.png`, `hq-triage.png`
- `lead-drawer-templates.png`

Console messages seen in the local preview were only the deployment-injected Cloudflare Insights
beacon blocked by CSP and `manifest.json` returning 403 from the local preview host; no
application page errors occurred.

## Not verified / external prerequisites before publishing

- Remote Cloudflare staging/production D1 migration and deploy (requires owner deploy key).
- Production secrets: `GOOGLE_CLIENT_ID/SECRET`, `OWNER_EMAILS` overrides, provider API keys,
  email sending, signing/session secrets, `DEMO_PROOF_CARD_ENABLED`.
- Real payment confirmation rails for the manual flow (owner receives payment manually; no
  provider was invented).
- Live provider calls (Serp, SerpApi, DataForSEO), real email delivery, real Termux/Windows/macOS
  installs, real Safari/Firefox/screen-reader passes and large-scale load.
- Legal review of the rewritten Terms/Privacy/Refund/Cookies by counsel.
- Exact wording of `vt.md` V1.7.0 was not available in the workspace.

## Archive

Source archive and SHA-256 checksum are written next to this report:
`release/v1.7/rentasweep-phase1-launch-candidate-2026-12-27.zip` and `.zip.sha256`.

## Follow-up pass - HQ control center, live pricing, drawer and Discovery polish (2026-12-27)

### Added / changed
- Worker: `FREE_WINDOW_HOURS` (default 24) turns FREE into a rolling window of
  `FREE_DAILY_CAP` leads per N hours with ledger and burst checks. HQ Features tab
  edits limits, prices and feature states. 12 features have a rollout state per
  tier (live / hold / later / off) stored in meta `feature_rollout_json`.
  Per-user overrides (`feature_overrides_json`) and `tester` unlock paused and
  coming-later features. `GET /api/config` serves plans, allowance, prices, feature
  matrix and labels. Discovery, CLI handoff, CLI sync, export, webhooks, scheduled
  runs, proof branding, social proof, audits and branches are gated server-side.
- HQ: new Features tab (limits, prices, live monthly estimate, rollout matrix) and
  tri-state per-user feature selects plus tester checkbox in the user inspector.
- Pricing: reads server config, shows state labels, a capacity chart with monthly
  estimate and price per 1,000 leads. Changing FREE from 15/day to 15/12h updates
  pricing and allowance wording immediately.
- Lead drawer: website host link with copy, listing falls back to a Google Maps
  place link, round brand social icons that open on click and copy on hold or via
  Copy button, expandable "How we found this" with source and check details.
- Discovery: plain copy, rolling-window usage line, and a "Run in" choice between
  this browser and the CLI terminal (Send to CLI with pairing hint).
- App shell hides feature-gated pages (Discovery, Audits, Proof Cards, Agency) and
  shows a paused banner when opened by URL.
- 404: popular page links, correct support email, branded layout.
- `cloudflare_app/wrangler.toml` restored to the real D1 database id.

### Verified
- Browser on local staging: pricing cards and capacity chart (Free ~450/month,
  Pro 1,500 and $19.33 per 1,000, Agency no cap); HQ window change 24h to 12h
  previewed 900/month and updated `/api/config`; scheduled runs set to `later`
  flowed into plan states; per-user overrides `{export:false, tester:true}` saved
  and reverted with `null`; drawer website link, listing link, Facebook and
  Instagram icons, and evidence details; Discovery run-in toggle; 404 returns
  HTTP 404 with the new links.
- Screenshots: `shots/drawer-social.png`, `shots/pricing-graph.png`,
  `shots/hq-features.png`, `shots/hq-user-access.png`, `shots/discovery-run-in.png`,
  `shots/404-page.png`.
- Full local suite: test_worker 10, test_remediation 40, test_v14 66, test_v17 69,
  test_v18 37, test_staging_security 39, test_worker_e2e 396,
  test_frontend_integration 72, test_pass4 51, test_pass5 79, test_html_audit 16,
  test_v7_1.py OK, smoke_phase1 35/35. Frontend build passes.

### Not done / blocked
- GitHub push and Cloudflare deploy need credentials in project secrets
  (`GITHUB_TOKEN` for push; `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` for
  direct D1 migration and deploy). Local clone is prepared at `/tmp/ghrepo` on
  branch `v1.7-hq-control` with one commit on top of GitHub `main`.
- Real email delivery to rentasweep.app@gmail.com not verified: no provider key
  locally and no RentaSweep mail in the mailbox; live config shows email auth
  enabled, so retest after deploy.
- Bulk filler commits were refused; four real local commits were made.

## V1.7 visual upgrade (workspace, public site, HQ)

- Workspace: new shell with grouped rail nav, plan and allowance card, glass
  topbar with page context and search pill, avatar account menu, and a mobile
  bottom bar with a More drawer. Rebuilt Overview with hero, usage ring, quick
  action tiles, stat cards and Today strip. New CSS layer in `frontend/src/styles/app.css`.
- Public site: upgraded header, footer with link columns, Landing hero with
  fact row and gradient headline, restyled steps and audit box. Legal pages,
  Docs and Changelog now use a reading layout with an On this page list.
- Owner HQ: scoped `body.hq` restyle of the header, unlock gate, tab bar,
  KPI cards, tables, drawer and footer. Light and dark themes checked.
- No new colours outside the token set. No new fonts or external assets.
- Screenshots: `shots/ws-overview.png`, `shots/ws-overview-mobile3.png`,
  `shots/ws-overview-light.png`, `shots/ws-mobile-more.png`, `shots/ws-leads.png`,
  `shots/site-landing.png`, `shots/site-landing-mobile.png`, `shots/site-terms.png`,
  `shots/site-docs.png`, `shots/hq-overview.png`, `shots/hq-overview-dark.png`,
  `shots/hq-features.png`, `shots/hq-mobile.png`, `shots/hq-users.png`.
- Checks after the upgrade: frontend build, test_worker 10, test_v14 66,
  test_v17 69, test_v18 37, test_remediation 40, test_staging_security 39,
  test_pass4 51, test_pass5 79, test_html_audit 16, test_worker_e2e 396,
  test_frontend_integration 72, test_v7_1.py 61 OK, frontend unit tests OK.
  The styles.css radius check now applies to the legacy section only; HQ rules
  are scoped under `body.hq`.
- Deploy: GitHub push to RENTAGONE/rentasweep `main`, D1 schema applied to remote
  `rentasweep`, Worker `rentasweep` deployed to https://rentasweep.re-edge.workers.dev.

## V1.8 page-by-page polish

- Styles are scoped per shell. Workspace rules live under `.app`, public site rules
  under `.site` (new `frontend/src/styles/pages.css`); no rule restyles another page.
- Landing: plan cards are full clickable cards that open `/pricing#plan-<ID>`, the
  pricing page highlights and scrolls to that plan, FAQ items expand on click, a new
  "Send the proof, not a pitch" section shows an illustrative Proof Card, and the
  mobile menu is a full-screen sheet with icons, auth actions and Escape/route close.
- Every public route has its own title, description, canonical, Open Graph and Twitter
  tags. The Worker writes them into the head for the requested path (`PUBLIC_PAGE_META`);
  the client router keeps them in sync on navigation. Auth routes and 404 are noindex.
- 404 page rebuilt with icons, popular pages, theme support and share tags.
- Light theme (Pearl) gets layered surfaces, softer shadows and tinted gradients in
  both shells. Theme switches fade through a short `theme-swap` transition.
- Overview and Discovery "Recent runs" are now run cards with status icons and a
  "View results" action. Overview links to `/discovery?job=<id>`, which opens that run.
- Leads page and lead drawer restyled: score chip in the drawer header, card sections
  for every drawer block, list page depth in both themes.
- Workspace Overview quick tile "Command line" opens the public `/cli` page.
- CLI checked from source against the local API: `--version`, `--help` and `--doctor`
  reach `/api/health` (rentasweep v1.1.2, 48 ms). Signed flows need a paired account
  and are covered by test_v7_1.py and the backend suites, not a live pairing run.
- Screenshots: `docs/phase1-evidence/v18-visual/` (landing dark/light/plans/FAQ/proof/
  menu, pricing highlight, 404, HQ gate dark, HQ overview light, workspace overview
  dark/light, leads light, lead drawer light/dark, discovery runs).
- Checks: frontend build, test_worker 10, test_v14 66, test_v17 69, test_v18 37,
  test_remediation 40, test_staging_security 39, test_pass4 51, test_pass5 79,
  test_html_audit 16, test_worker_e2e 397, test_frontend_integration 74,
  test_v7_1.py 61 OK, frontend unit tests 26 pass. The e2e and integration suites now
  compare the shell body and route-specific head instead of raw HTML equality, because
  the Worker intentionally writes per-page head tags.
- HQ unlock gate viewed again after the restyle in dark theme (desktop) and HQ
  overview viewed in light theme.
- Live deploy fix: `wrangler.toml` `run_worker_first` was missing `/refund` and
  `/cookies`, so Cloudflare asset routing returned the 404 page for both. Both are
  now in the list and live checks return 200 with their own titles. `/offline` and
  `/500` also get their own noindex head.

### Still open
- Email delivery test (signup verification) still to be run against the live site.
- Legal review and real provider keys remain unverified.
- A full CLI pairing round trip in a terminal (device code, signed sweep, sync) was not
  run by hand; only the reachability checks and the automated CLI tests were run.
- Lead page and drawer were checked with the single staging lead only.

## V1.9 smart lead filters, Owner HQ 3.0, error pages and Pearl light theme (2026-12-28)

### Added / changed
- Lead smart filters (Pro and Agency, HQ gated): Website (has / no website), WhatsApp
  verified, Reception line, and minimum review count. New worker params
  `website=yes|no`, `whatsapp=yes|no`, `reception=yes|no`, `min_reviews=N` are
  applied in SQL on list and export. `sniper=WHATSAPP_VERIFIED` added.
- Lead sorts (Pro and Agency, HQ gated): Most reviews (`reviews_desc`), Highest
  rating (`rating_desc`), Lowest friction (`friction_asc`).
- HQ feature catalog: `lead_filters` and `lead_sort`, default rollout Free off,
  Pro live, Agency live. `/api/auth/me` exposes both; the worker returns
  `403 FEATURE_DISABLED` for the gated params on plans without the feature; the
  Leads page hides those controls behind a plan note and strips gated params
  from its query for locked plans.
- Owner HQ 3.0: sidebar console with grouped navigation and icons, page heads,
  flat cards and stat tiles, one-line audit kinds, primary buttons restored to
  the rose accent, readable singular/plural counts. Lag removed by scoping
  heavy effects off under `body.hq` (no overlays, noise, backdrop filters,
  animations, scramble or pointer spotlight). HQ now opens in Abyss dark by
  default like the rest of the product, with stored Light kept.
- `/offline`, `/500` and the client 404 use the new `ErrorScreen` (icon, eyebrow
  code, clear next steps, helpful links); service worker cache bumped to
  `rs-1.9.0`.
- PEARL light theme: warm canvas `#F8F5F7`, white panels, ink `#221B24`,
  secondary `#756B75`, muted rose `#DA779F` / `#B4527C`, soft blue `#8BA4B8`,
  borders `#E7DFE5`, recessed `#F1ECF0`, own elevation and hovers, scoped per
  shell (`.app`, `.site`, `body.hq`, legal/404). Abyss dark tokens unchanged.
- Theme toggle on the public site and workspace runs a circular View Transition
  clip reveal from the button position (dark <-> light), with the old fade as
  fallback.
- New test `tests/test_v19.mjs` (32 checks): catalog defaults, capabilities per
  plan, 403 gate per plan on filters and sorts, every smart filter, combined
  filters, the three sorts, HQ rollout switch (lead filters released to Free,
  lead sort still locked, bad state rejected, restored), per-user override,
  export filter and export gate.

### Verified
- `frontend` `npm run build` (tsc --noEmit + vite) passes.
- Test suites: test_worker 10, test_worker_e2e 397, test_frontend_integration 74,
  test_html_audit 16, test_v14 66, test_v17 69, test_v18 37,
  test_remediation 40, test_staging_security 39, test_pass4 51, test_pass5 79,
  test_v7_1.py OK (61), test_v19 32, frontend unit tests OK.
- Headless Chromium run against the local staging server: Leads with smart
  filters in dark and Pearl (filter applied: Website = No website, min reviews
  50); sort list shows the new options; `/offline` in Pearl and dark shows the
  new error screen; 404 in dark and Pearl; Landing and Pricing in Pearl; theme
  reveal mid-transition (circle from the toggle); HQ unlocked: Overview,
  Features (Advanced lead filters and Advanced lead sorting listed, rollout
  note shown), Users in dark and Pearl; HQ theme toggle and dark default.
  Screenshots: `shots/leads-dark.png`, `shots/leads-light.png`,
  `shots/leads-dark-filtered.png`, `shots/reveal-mid-leads.png`,
  `shots/offline-light.png`, `shots/offline-dark.png`, `shots/404-light.png`,
  `shots/landing-light-full.png`, `shots/pricing-light-full.png`,
  `shots/reveal-mid-landing.png`, `shots/hq-overview-dark.png`,
  `shots/hq-overview-light.png`, `shots/hq-features-dark.png`,
  `shots/hq-features-light.png`, `shots/hq-users-dark.png`,
  `shots/hq-users-light.png`.

### Not done / notes
- Email delivery, live provider calls, legal review and owner payment
  confirmation rails remain open from earlier passes.
