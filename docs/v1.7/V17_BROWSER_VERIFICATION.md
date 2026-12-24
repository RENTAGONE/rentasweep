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
