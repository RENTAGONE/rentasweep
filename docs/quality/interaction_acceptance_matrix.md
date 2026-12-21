# Interaction Acceptance Matrix

Scope: every interactive control on the canonical frontend and public Worker routes. Status reflects local staging Chromium probes (Pass 3: 53/53; Pass 4 original: 23/23; Pass 4 final canonical probe: 48/48) plus prior audits where noted. Browser checks cover Chromium only; no screen reader or WebKit run. Full evidence: `docs/pass4/PASS4_FRONTEND_ROUTE_AND_INTERACTION_REPORT.md`, `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md` and `docs/quality/independent_release_audit_v1.1.2.md`. Re-run the browser probe after UI changes.

| Page / component | Control | Expected behavior | Backend dependency | Auth | Test status | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Public header | Brand link | Opens canonical `/` | none | no | PASS (final browser probe) | `/next/` is retired (branded 404) |
| Public header | Docs, Changelog, Status links | Route to real pages | `/api/health`, `/api/config` for status | no | PASS | |
| Public header | Theme toggle | Switch dark/light, persist | localStorage | no | PASS | accessible label |
| Public header | Log in / Create account | Route to auth; both hidden when email auth off | `/api/config` | no | PASS (local staging browser, 2026-12-20) | S-02 fixed; landing shows unavailable note |
| Public header | Mobile menu | Open/close nav at <=899 px | none | no | PASS | |
| Landing | Audit a website CTA | Scroll/focus audit input | none | no | PASS | |
| Landing | Run audit | Validate URL, call sandbox, show real score/findings | `/api/sandbox` | no | PASS (e2e + prior browser) | no fake result on failure |
| Landing | Preview | Illustrative layout only | none | no | PASS | labelled illustrative |
| Login | Email me a code | Validate email, request code, go to verify | `/api/auth/request-code` | no | PASS for validation; live email NOT-VERIFIED | blocked by missing provider |
| Verify | Sign in / Send new code | Verify code or request new | `/api/auth/verify`, `request-code` | no | PASS wrong-code/error UI; live email NOT-VERIFIED | generic error copy |
| Signup | Create account | When email auth is on: create pending FREE account, send verification, redirect to `/verify`, no session. When off: form disabled with truthful banner | `/api/auth/signup` | no | PASS (e2e mocked provider; browser disabled state local staging) | BUG-07 fixed; live delivery NOT-VERIFIED |
| Device | Approve device | Validate code, approve pending pairing | `/api/auth/device/approve` | yes | PASS (prior browser + e2e) | |
| Logout | Sign out | Call logout, clear cookies, show success only after response | `/api/auth/logout` | optional | PASS (e2e + prior browser) | now revokes server session |
| Docs | Install/CLI examples | Copyable real commands | none | no | PASS (local staging browser, 2026-12-20) | expanded this pass; 0 overflow, axe 0 |
| Workspace shell | Rail/bottom nav | Route within workspace; active state | session | yes | PASS (prior) | Agency gated by capability |
| Workspace shell | Account menu | Open, account link, sign out | `/api/auth/logout` | yes | PASS (prior) | Escape closes |
| Workspace shell | Theme toggle | Same as public | localStorage | yes | PASS (prior) | |
| Overview | Onboarding / empty state actions | Open leads/add/CLI docs | `/api/auth/me` | yes | PASS (prior) | |
| Leads | Search | Debounced `q`, reset page | `GET /api/leads` | yes | PASS (prior) | |
| Leads | Status/channel/sort selects | Update query and URL | `GET /api/leads` | yes | PASS (prior) | |
| Leads | Sniper/follow-up/proof chips | Toggle filter | `GET /api/leads` | yes | PASS (prior) | |
| Leads | Clear filters | Reset query | `GET /api/leads` | yes | PASS (prior) | |
| Leads | Add lead dialog | Validate URL/name, add + audit, show duplicate/score | `POST /api/leads/add-manual` | yes | PASS (prior + e2e) | keeps form on error |
| Leads | Row/card open | Open drawer with `?lead=` | `GET /api/leads` | yes | PASS (prior) | |
| Leads | Checkboxes/select all | Select visible unlocked rows | none | yes | PASS (prior) | max 100 sent |
| Leads | Apply status | Confirm and bulk update | `POST /api/leads/bulk` | yes | PASS (prior) | real counts |
| Leads | Do Not Contact | Confirm and suppress selected | `POST /api/leads/bulk` | yes | PASS (prior + e2e) | copy updated: removable on Tools |
| Leads | Delete | Confirm and delete | `POST /api/leads/delete` | yes | PASS (prior + e2e) | |
| Leads | Send to webhook | Send selected when capability allows | `POST /api/leads/push-webhook` | yes | PARTIAL (API gate tested, live webhook not) | delivery not visible |
| Leads | Export CSV | Download real filtered CSV with formula-safe cells and exact phone numbers | `GET /api/leads/export` | yes | PASS (local staging browser 200 + parsed formula/phone) | formula neutralized; phones keep `+` |
| Leads | Pagination/page size | Preserve filters, fetch offset | `GET /api/leads` | yes | PASS (API + prior single page) | |
| Lead drawer | Close / Escape | Close and restore focus | none | yes | PASS (prior) | |
| Lead drawer | Contact links | Only safe http(s), tel, mailto; WhatsApp only for DIRECT MOBILE | server tags | yes | PASS (unit + prior) | |
| Lead drawer | Generate pitch | Fixed template from lead | `POST /api/leads/pitch` | yes | PASS (prior + e2e) | |
| Lead drawer | Copy buttons | Copy text, confirm | none | yes | PASS (prior) | |
| Lead drawer | Save status/note/deal | Partial update, schedule follow-up | `POST /api/leads/status` | yes | PASS (prior browser + e2e) | fields preserved |
| Lead drawer | Proof Card open/copy | Open `/p/:id`, copy URL | `/p/:id` | yes | PASS (prior) | public link |
| Lead drawer | Hunt Owner | Only when capability allows; SSRF guarded | `POST /api/leads/hunt-owner` | yes | PARTIAL (API tests; live Serper not verified) | OWNER only |
| Tools | DNC add | Validate, add, duplicate toast | `POST /api/dnc` | yes | PASS (API + prior browser) | |
| Tools | DNC remove | Confirm and delete own entry | `POST /api/dnc/delete` | yes | PASS (e2e + local staging browser, 2026-12-20) | row, dialog and removal checked |
| Tools | Referral copy | Copy signup link | `GET /api/referrals` | yes | PASS (prior) | |
| Tools | Webhook test | Ping saved URL when allowed | `POST /api/leads/test-webhook` | yes | PASS API gate; live ping not | |
| Agency | Save profile | Update own profile fields | `POST /api/agency/profile` | yes | PASS (prior + e2e) | webhook field gated |
| Agency | Create branch / summary | Mint branch, list summary | `/api/branches/mint`, `/summary` | yes | PASS (prior + e2e) | |
| Account | Save name | Persist profile name | `POST /api/auth/profile` | yes | PASS (prior) | |
| Account | Revoke device | Confirm and revoke own device | `POST /api/auth/device/revoke` | yes | PASS (prior + e2e) | |
| Account | Upgrade request | Submit trx with configured rail | `POST /api/upgrades/request` | yes | PASS (prior + e2e) | does not upgrade plan |
| Workspace direct route | Signed-out access | Redirect to login with safe return path | session | no | PASS (prior) | |
| Workspace direct route | Hold/suspended | Banner/read-only or error state | `/api/auth/me` | yes | PASS (prior) | |
| HQ | Owner console | Cloaked 404 for anon/non-owner; OWNER gate unlock, deck, lock, old cookie replay 403 | admin APIs | yes | PASS (Chromium local staging, 2026-12-20; automated protection) | `/hq` code untouched; Cloudflare staging walkthrough pending |
| Proof Card | Public view | Render persisted audit, no private data, track views | `/p/:id` | no | PASS (local staging prior + worker tests) | |

## Interaction checks completed on 2026-12-20 (Chromium headless, local staging)

1. Public landing loads; metadata robots/description/canonical/OG present; auth links hidden when email auth is off; unavailable note shows - PASS.
2. Signup page disabled with truthful banner when email auth is off - PASS.
3. Docs and changelog content present, including current `v1.1.2` entry - PASS.
4. Landing at 1440/768/390/360 and Overview, Leads, Tools at 1440/768/390/360 - PASS (0 px overflow).
5. Axe on landing, docs, overview, leads, tools - PASS (0 violations).
6. Workspace CSV export 200 with header + rows - PASS.
7. DNC remove button, confirm dialog, and removal from UI and API - PASS (prior local staging probe).
8. HQ anon cloaked 404; OWNER gate; unlock; admin cookie HttpOnly and SameSite=Strict; lock; old admin cookie replay 403 - PASS.
9. Console errors and page errors - PASS (0 unexpected; expected 401/403 auth responses filtered).

## Pass 4 interaction checks completed on 2026-12-20 (Chromium headless, local staging, 23/23)

| Page | Control | Expected behavior | Backend dependency | Auth | Test status | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Workspace nav | Discovery and Connections | Open new workspace routes | none | yes | PASS (browser) | 6 nav items, 0 overflow 360-1440 |
| Discovery | Empty submit | Show field errors, send no request | none | yes | PASS (browser) | Location and category errors shown |
| Discovery | Run discovery | Send `{location, category, mode, limit}`; show loading then terminal job | `POST /api/discovery/jobs` | yes | PASS (browser, real request) | Real run returned Failed with DuckDuckGo HTTP 403; UI showed error and provider attempts |
| Discovery | Recent runs / View results | Persist job across reload; reopen stored result | `GET /api/discovery/jobs`, `GET /api/discovery/jobs/:id` | yes | PASS (browser) | Job `#` and Failed state persisted; reopened |
| Discovery | Save to workspace | Create lead and consume quota; duplicate is free | `POST /api/leads/add-manual` | yes | PASS (API tests); browser save NOT EXERCISED | No candidates were returned in the browser run |
| Connections | Provider table | Show Serper/SerpApi/DuckDuckGo state and no key inputs | `GET /api/providers` | yes | PASS (browser) | Local env: Serper/SerpApi not configured, DuckDuckGo always available; axe 0 |

Still to check on a later browser/device pass: Discovery Save with real provider candidates, drawer status/note save then reload, signup with live email provider, Firefox/WebKit, screen readers, real touch devices, and `/hq` on Cloudflare staging.

## Final legacy-removal browser checks (2026-12-21, Chromium headless, local staging, 48/48)

- `/`, `/docs`, `/changelog`, `/status`, `/privacy`, `/terms`, `/login`, `/signup`, `/device` load directly and on refresh.
- `/next/`, `/login.html`, `/workspace.html`, `/app` return branded 404 with no redirect.
- Magic link sign-in, workspace routes direct/refresh, Discovery job and two saves with persistence, Leads reload, Connections modes/error alert/no secret, Back/Forward, device deep links, keyboard skip link, axe 0, 0 overflow at 1440/768/390/360, sign-out, no console errors.

## Earlier canonical migration browser checks (2026-12-20, Chromium headless, local staging, 48/48)

- Canonical `/` renders React landing with canonical link `/`; no `/next/` links; `/docs` direct load and refresh; `/privacy`; `/changelog`.
- Signed-out `/workspace/leads` -> `/login?return=%2Fworkspace%2Fleads`; `/next/` and old `*.html` paths -> branded 404.
- Magic link -> `/workspace/overview` with token removed from URL; one-time code with `return=/workspace/tools` -> `/workspace/tools`.
- Discovery page: provider readiness, Run discovery with mocked provider ("Found 3, unique 2, audited 1"), two candidate rows (scores 48 and 100), Save both, duplicate save message, reload/reopen persists, Leads page shows both.
- Connections: configured/not-configured/always-available states, modes line, no server key value.
- Back/Forward history; 0 overflow at 1440/768/390/360 on `/`, Discovery, Connections; axe WCAG A/AA 0 on all three.
- Sign out -> `/login?return=/workspace/overview`; workspace visit after sign-out redirects to login.
- `/workspace/device?code=RS-ABCD` and `/device?code=RS-WXYZ` prefilled; `/api/auth/me` 200 same-origin cookie; no unexpected console/page errors.
- SQLite evidence: one completed discovery job with 2 candidates; saved leads `Browser Dental` (48) and `No Site Browser Clinic` (100).
