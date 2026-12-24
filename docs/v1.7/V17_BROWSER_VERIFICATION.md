# V1.7 browser verification report

Date: 2026-12-23
Tool: Playwright 1.49.1, Chromium 131 headless, script `release/v1.7/evidence/browser_v17.cjs` (outside repository).
Environment: local `tools/dev_server.mjs` on port 3011 with a copy of the seeded SQLite fixture at `/tmp/v17_stagecheck.sqlite`, `NODE_ENV` not production. Not remote staging.
Viewports: desktop 1440x900, mobile 390x844.
Result: 51 of 51 checks passed, 0 page errors, 0 failed requests. 24 screenshots saved.

## Coverage

### Desktop anonymous

- `/` returns 200 landing, visible headline, footer links include `/refund` and `/cookies`.
- `/refund`, `/cookies`, `/privacy`, `/terms` return 200 with readable copy (more than 1000 characters each in the rendered body).
- `/hq` returns cloaked 404 with no owner console markup.

### Desktop signed-in PRO

- Test PRO account provisioned through admin API, verified with one-time code, session cookie shared with browser context.
- `/` redirects to `/workspace/overview`; workspace overview renders navigation and account UI.
- `/hq` returns cloaked 404.

### Desktop OWNER HQ

- Test OWNER account provisioned and verified. `/hq` returns 200, admin gate unlocks with admin secret (not stored), owner console loads.
- All 15 tabs clicked and checked for live content: Overview, Users, Triage, Config, Ops, Jobs, Rules, Diagnostics, Devices, Providers, Taxonomy, Usage, Billing, Security, Data.
- Screenshots taken for overview and for the seven new tabs (Devices, Providers, Taxonomy, Usage, Billing, Security, Data).

### Mobile anonymous

- `/` renders at 390 wide with no horizontal overflow (scrollWidth 390, innerWidth 390).
- `/refund` and `/cookies` render with readable copy and no horizontal overflow (390 equals 390).

### Mobile signed-in PRO and OWNER

- PRO `/` redirects to `/workspace/overview`; workspace screenshot captured.
- OWNER `/hq` unlocks and all 15 tabs render live content; screenshots for the new tabs captured.

## Observed console noise (recorded, not hidden)

`browser_walkthrough.json` contains:

- 8 expected 401 responses from anonymous pages calling `/api/auth/me` to detect a session. Classified separately as `console_401_expected`.
- 2 `/favicon.ico` 404 responses on cloaked `/hq` pages (dev server has no favicon route).
- 2 `/api/admin/config` 403 responses when the HQ page probes config before the admin gate is unlocked. The console functions after unlock and no secret is exposed.

`console_errors` in the JSON lists the four non-401 messages; no page errors and no failed network requests were recorded. These are known cosmetic noise items, not hidden failures.

## Visual review notes

- Landing, refund, cookies, workspace overview, HQ overview and new HQ tabs were captured at desktop and mobile. Reviewed samples: desktop HQ Providers tab shows Serper and SerpApi as not configured, DuckDuckGo as free fallback not verified with stored HTTP 403 attempt; mobile Refund policy page is readable with no overflow; mobile HQ Usage tab shows month totals, per-user reconciliation and Adjust form in a scrollable tab strip.
- HQ tab strip scrolls horizontally on mobile; content cards remain readable. This is usable but not a full mobile redesign.
- Light theme exists; walkthrough used default dark theme only.

## Evidence files (outside repository)

- `release/v1.7/evidence/browser_walkthrough.json`
- `release/v1.7/evidence/browser_walkthrough_stdout.log`
- `release/v1.7/evidence/browser/*.png` (24 files)
- `release/v1.7/evidence/browser_v17.cjs` (reproducible local script; references Playwright from `/tmp/pw`)

## Not tested

Remote staging; Safari, Firefox or Edge; real iOS or Android devices; screen readers and keyboard-only full pass; automated axe or Lighthouse accessibility scan; light theme on every page; slow network and offline behavior beyond existing service worker tests; all workspace module pages re-walk (only overview loaded in V1.7); billing checkout since payments are unchanged and no live billing test is approved.

## Completion update (2026-12-23)

Final build was checked on port 3012 with headless Chromium. `browser_v17.cjs` passed 51 of 51 checks. `browser_v18.cjs` passed 15 of 15 checks for discovery queue and cancel, Connections BYOK mask, DataForSEO card, lead drawer GOD-TIER explanation, HQ taxonomy lifecycle, HQ rule fallback assessment and mobile accessibility metrics. Evidence is under `release/v1.7/evidence/completion_browser/`. Real devices, Safari, Firefox and screen readers remain unavailable.

## Stabilization browser rerun (2026-12-24)

The final stabilized build was checked on port 3012 with headless Chromium 131 and extracted system libraries. Results are stored in `release/v1.7/evidence/stabilization/`.

- `browser_v17.cjs`: 51 of 51 passed, 0 page errors, 0 failed requests. Four expected console messages were recorded: two cloaked `/hq` 404 responses and two pre-unlock admin config 403 probes.
- `browser_v18.cjs`: 15 of 15 passed, 0 page errors, 0 console errors.
- `browser_stabilization.cjs`: 16 of 16 passed, 0 page errors, 0 console errors. It covers Verify resend validation, device signed-out copy, Discovery validation message, Settings theme synchronization, Settings device link, deal value validation and clearing, mobile Connections table scrolling and mobile HQ event row stacking.
- Fresh screenshots in `release/v1.7/evidence/stabilization/browser_stab/` were reviewed manually. Reviewed states: Verify validation banner, device signed-out page, light-theme Settings after header toggle, device approval page through the Settings link, deal invalid error, deal cleared success, mobile Connections scrolled table and mobile HQ Security stacked events.
- The long synthetic email in the public header was corrected to one-line truncation with full address title; the build was rerun.

Remote staging, Safari, Firefox, real iOS or Android devices and screen readers remain untested external areas.
