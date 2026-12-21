> Historical Pass 4 Phase 1 record (2026-12-19/20). References to `/next/` and `NEW_FRONTEND_ENABLED` below describe the pre-migration state and no longer match the delivered app. Current canonical behavior: React at `/`, `/workspace/*`, `/next/*` and legacy `*.html` redirect 301, legacy pages in `legacy_frontend/public/`, assets in `cloudflare_app/public/assets/`. See `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`.

# RentaSweep Phase 1 - Cross-browser and Accessibility Report

Date: 2026-12-20

## Browsers tested

| Engine | Version (Playwright build) | Result | Evidence |
| --- | --- | --- | --- |
| Chromium (headless shell) | 1148 (Playwright 1.49.1) | Full audit run: public pages, workspace routes, functional flows, axe, screenshots | `public-audit.json`, `workspace-audit-1.json`, `workspace-audit-2.json`, `functional-audit.json`, `a11y-audit.json` |
| Firefox | 1466 (Playwright 1.49.1) | 9/9 checks pass, 0 page errors | `firefox-audit.json`, `firefox-landing-1440.png`, `firefox-overview-1440.png`, `firefox-leads-1440.png` |
| WebKit / Safari | - | **NOT TESTED** | Playwright WebKit could not be installed/run: the sandbox has no root to install required system libraries and no Safari engine is available |

Firefox checks: landing renders + no horizontal overflow; signup creates a real account and lands in workspace; workspace overview; leads table; drawer opens; Escape closes desktop drawer; 390 px leads cards; 390 px no overflow; 0 page errors.

Limits: these are desktop headless engines only. No real iOS/Android devices, no Safari, no screen-reader session (NVDA/JAWS/VoiceOver), no Lighthouse run.

## Automated accessibility (axe-core 4.x on rendered pages)

Injected `axe-core` into the live staging pages and ran default rules on 14 page/state combinations: landing, login, signup, docs, status, workspace overview (dark + light), leads, lead drawer, add-lead dialog, tools, account, agency, mobile leads.

**Result:** one violation type on all 14 pages; no contrast, label, heading-order, ARIA or landmark violations.

| Issue | Rule | Impact | Nodes | Where |
| --- | --- | --- | --- | --- |
| BUG-06 | `label-content-name-mismatch` | serious | 1 per page | Brand link: `aria-label="RentaSweep workspace"` (workspace) and public brand link, while visible text is "R RentaSweep" / "RentaSweep". The accessible name must contain the visible text. |

Recommended fix: change the brand `aria-label` to text that includes "RentaSweep" (for example `aria-label="RentaSweep workspace home"` on the workspace link and remove or align the public label).

## Manual keyboard / focus checks (Chromium)

All 11 checks passed:

- First Tab on public landing reaches the "Skip to content" link.
- First Tab in workspace reaches "Skip to content"; Enter moves focus to `<main id="main">` (tabindex -1).
- Lead row button is reachable by keyboard; Enter opens the drawer; focus moves to the drawer heading (`H2`, inside `aside.side-panel`).
- Drawer close button has accessible name "Close lead detail"; Escape closes the desktop drawer; mobile drawer is `role=dialog`, `aria-modal=true`, traps focus, Escape closes.
- Add-lead dialog moves focus inside; after 15 Tab presses focus is still inside the dialog; Escape closes it.
- Focused control has a visible focus ring (`outline: solid 2px`).
- Theme toggle has an accessible name ("Switch to light theme (Pearl)" / "Switch to dark theme (Abyss)").
- Signup empty submit shows a field error in the labelled field (`role=alert` error block rendered).
- Form controls use labels (`TextField`/`TextArea` render `<label for>`); custom selects are `combobox` + `listbox` with `aria-activedescendant`, `aria-selected`, `aria-expanded`; axe found no label violations.
- Loading region announced via `role=status` / `aria-label="Loading leads"`; banners use `role=status` or `role=alert` (critical).

Not tested: screen reader speech output, Windows High Contrast/forced colors, 200% browser zoom, touch gesture behaviour on real devices, WCAG 2.2 AA formal audit beyond axe defaults.
