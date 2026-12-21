> Historical Pass 4 Phase 1 record (2026-12-19/20). References to `/next/` and `NEW_FRONTEND_ENABLED` below describe the pre-migration state and no longer match the delivered app. Current canonical behavior: React at `/`, `/workspace/*`, `/next/*` and legacy `*.html` redirect 301, legacy pages in `legacy_frontend/public/`, assets in `cloudflare_app/public/assets/`. See `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`.

# RentaSweep Phase 1 - Visual Inspection Report

Date: 2026-12-20
Method: built Phase 1 frontend served by the local staging Worker; Playwright Chromium headless shell, system DejaVu fonts installed locally (the container had no fonts, which made text invisible in the first attempt; this is a capture-environment issue, not an app issue). Screenshots are in `docs/phase1-staging-verification/`. Each is from real staging data; loading/error states used controlled request delay/abort (stated below).

## Viewports

1440, 1024, 768, 390 px. Horizontal overflow measured as `document.documentElement.scrollWidth - clientWidth`.

| Area | 1440 | 1024 | 768 | 390 | Evidence |
| --- | --- | --- | --- | --- | --- |
| Public landing `/next/` | 0 overflow | 0 | **+9 px (BUG-05)** | 0 | `public-landing-1440.png`, `public-landing-390.png` |
| Login | 0 | 0 | 0 | 0 | `public-login-1440.png`, `public-login-390.png` |
| Signup | 0 | 0 | 0 | 0 | `public-signup-1440.png`, `public-signup-390.png` |
| Verify | 0 | - | - | 0 | `public-verify-1440.png`, `public-verify-390.png` |
| Docs / 404 | 0 | - | - | 0 | `public-docs-*.png`, `public-nope-*.png` |
| Workspace overview | 0 | 0 | 0 | 0 | `workspace-overview-pro-1440.png`, `workspace-overview-pro-390.png`, `workspace-overview-pro-1440-light.png` |
| Leads (table ≥900, cards <900) | 0 | 0 | 0 | 0 | `workspace-leads-pro-1440.png`, `workspace-leads-pro-1024.png`, `workspace-leads-pro-768.png`, `workspace-leads-pro-390.png` |
| Lead drawer | 0 | - | - | 0 (modal) | `workspace-drawer-pro-1440.png`, `workspace-drawer-pro-390.png` |
| Tools | 0 | 0 | - | 0 | `workspace-tools-pro-1440.png`, `workspace-tools-pro-390.png` |
| Agency (AGENCY) | 0 | - | - | - | `workspace-agency-agency-1440.png` |
| Agency (PRO, gated) | 0 | - | - | - | `workspace-agency-pro-1440.png` |
| Account | 0 | 0 | - | 0 | `workspace-account-pro-1440.png`, `workspace-account-free-1440.png`, `workspace-account-device-1440.png`, `workspace-account-pro-390.png` |

## States inspected

| State | Result | Evidence |
| --- | --- | --- |
| Public landing (real audit box present, illustrative table labelled) | Good hierarchy; clear "Illustrative layout. No real businesses" label | `public-landing-1440.png`, `public-landing-390.png` |
| Login, email disabled by config | "Email sign-in is unavailable" banner; form disabled with stated reason | `public-login-1440.png` |
| Signup | Clean single-column form; links to terms/privacy | `public-signup-1440.png` |
| Verify error | Generic "That code did not work" banner; field cleared | `public-verify-error-1440.png` |
| Device approved | Success banner after real endpoint; code field replaced | `public-device-approved-1440.png` |
| Workspace loading | Skeleton rows with status region (request delayed 2.5 s) | `workspace-leads-loading-1440.png` |
| Workspace error | "Network unavailable" error banner with retry (request aborted) | `workspace-leads-error-1440.png` |
| Empty (new account) | Onboarding banner + "No leads yet" empty state with Add lead / CLI actions | `workspace-overview-newuser-1440.png`, `workspace-leads-empty-newuser-1440.png` |
| Empty filter result | "No leads match these filters" + Clear filters | verified in functional run |
| Hold state | "Changes are paused" banner; Add lead disabled with reason; still readable | `workspace-hold-overview-1440.png`, `workspace-hold-leads-1440.png` |
| Suspended | Workspace error state with account-suspended message | `workspace-suspended-1440.png` |
| Permission (PRO on Agency) | "Not available on your plan" banner | `workspace-agency-pro-1440.png` |
| FREE locked rows | Locked row shows teaser, no score/contact | `workspace-leads-free-1440.png` |
| Signed out redirect | Lands on login with return path | `workspace-signedout-1440.png` |
| Light theme (Pearl) | Toggle switches `data-theme=light`; layout intact | `workspace-overview-pro-1440-light.png` |
| Proof Card (legacy Worker-rendered) | Renders full real card, unchanged | `public-proof-card-1440.png` |

## Visual defects (confirmed, objective)

1. **BUG-05 (P2, frontend):** Public landing at 768 px has 9 px horizontal overflow. Measured elements: `.pub-head-in > .row` right edge 777 px (header actions row with theme toggle button), viewport 768. See `public-insights` in `public-audit.json` (`768 /next/ overflow=9`).
2. **BUG-09 (P3, frontend display):** PRO overview "Resets Dec 1, 2026" - the server sends the month string `2026-12`, and the UI renders it as a full date (Dec 1). Expected "December 2026" or "Resets this month". Evidence: `workspace-overview-pro-1440.png`; API `quota_reset_at: "2026-12"` in `/api/auth/me`.
3. **BUG-11 (P3, visual polish):** At 390 px the brand text "RentaSweep" touches the theme-toggle icon in the workspace top bar (no gap). Evidence: `workspace-overview-pro-390.png`, `workspace-leads-pro-390.png`.
4. **BUG-04 visual effect (P2, contract):** Lead drawer "Audit findings" shows only the one-line `leak_summary`; the API's structured findings (`defect_flags_json`) are not shown as a list and no finding codes appear. Evidence: `workspace-drawer-pro-1440.png`.

## Subjective design observations (not defects; owner design decisions)

- Accent bubblegum + Abyss palette is consistent and readable; axe found no contrast failures. Pearl light theme was only structurally checked (screenshot), not visually polished to parity - matches the Phase 1 "Pearl parity is Phase 1.1" note.
- At 390 px the illustrative table on the landing page is cramped (3-line column headers; no overflow). A stacked card layout could read better.
- Public header shows both "Log in" and "Create account" even when `email_auth_enabled=false` (login form then says unavailable). Accurate but slightly inconsistent.
- Full-page screenshots show the fixed mobile bottom nav in the middle of the page; in the viewport it is fixed to the bottom correctly (capture artifact only).
- The lead drawer is a non-modal side panel on desktop and full-screen modal on mobile; both behave as documented. On desktop, long drawer content scrolls inside the panel.

## Capture environment note

The VM initially had no fonts; Chromium hid all text (`h1` had zero size). I installed DejaVu fonts locally and re-captured all screenshots. No app change was needed for this.
