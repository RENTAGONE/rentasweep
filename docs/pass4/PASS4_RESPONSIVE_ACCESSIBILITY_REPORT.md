# Pass 4 Responsive and Accessibility Report

Date: 2026-12-20. Method: temporary Playwright probe (outside `repo/`, deleted before packaging) using Chromium headless shell against local staging at `http://localhost:3000`; axe-core injected in page.

## 1. Final results (legacy-removal probe, 2026-12-21, 48/48)

| Check | `/` | Discovery | Connections | Evidence |
| --- | --- | --- | --- | --- |
| Page loads with H1 | PASS | PASS | PASS | Browser probe |
| Horizontal overflow at 1440 px | 0 px | 0 px | 0 px | `scrollWidth - innerWidth` |
| Horizontal overflow at 768 px | 0 px | 0 px | 0 px | same |
| Horizontal overflow at 390 px | 0 px | 0 px | 0 px | same |
| Horizontal overflow at 360 px | 0 px | 0 px | 0 px | same |
| axe violations (WCAG 2 A/AA tags) | 0 | 0 | 0 | `axe.run` in page |
| Unexpected console/page errors | 0 | 0 | 0 | listeners; expected anon 401 filtered |
| Accessible labels | Public nav/CTAs pass axe | Location, Business category, Country, Mode, Result limit have visible labels | Provider/setup tables have captions; no key input | DOM + axe |
| Keyboard controls | native links/buttons | native inputs, buttons; custom `Select` supports arrow/Home/End/Enter/Escape | native links/buttons | Code review; axe |
| Table semantics | n/a | `scope="col"` headers in `.table-wrap` | same | Code review |
| Mobile navigation | 6 workspace nav items; grid `repeat(6, 1fr)`; 0 overflow at 360 px | same | same | Browser probe |

## 2. Checks in the final 43-check probe

- Canonical routes and refresh; root canonical link `/`; no `/next/` links.
- `/next/`, `/login.html`, `/workspace.html`, `/app` -> branded 404; `/workspace/leads` signed out -> `/login?return=...`.
- Magic link sign-in and one-time code with `return` path.
- Discovery form with custom select controls; real job with mocked provider; candidate table scores 48 and 100; Save both candidates; duplicate message; reload/reopen; Leads persistence.
- Connections states, modes line and no server key value.
- Back/Forward history.
- 0 horizontal overflow at 1440, 768, 390, 360 px on `/`, Discovery, Connections.
- axe WCAG 2 A/AA: 0 violations on `/`, Discovery, Connections.
- Sign out and post-sign-out workspace redirect.
- `/workspace/device?code=...` and `/device?code=...` prefill.
- `/api/auth/me` same-origin cookie; no unexpected console/page errors.

The earlier Pass 4 probe (23/23) verified Discovery and Connections before the migration, including an unmocked honest DuckDuckGo HTTP 403 failure, a11y axe 0 on both pages, and no overflow 360-1440. Pass 3 evidence (53/53, axe 0 on five pages, keyboard/dialog/focus and HQ unlock/lock) is retained.

## 3. Limits

- Automated axe scans are not proof of WCAG 2.2 AA conformance.
- No real screen reader (NVDA, VoiceOver), zoom/reflow beyond viewport checks, high-contrast mode, Firefox, WebKit/Safari, iOS, or Android hardware test was run.
- Touch target size and real soft-keyboard behavior were not measured on a device.
- Save-to-workspace was exercised in the browser only with a mocked provider/website preload; live provider Save on Cloudflare staging is unverified.
