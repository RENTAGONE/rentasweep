> Historical Pass 4 Phase 1 record (2026-12-19/20). References to `/next/` and `NEW_FRONTEND_ENABLED` below describe the pre-migration state and no longer match the delivered app. Current canonical behavior: React at `/`, `/workspace/*`, `/next/*` and legacy `*.html` redirect 301, legacy pages in `legacy_frontend/public/`, assets in `cloudflare_app/public/assets/`. See `docs/pass4/PASS4_CANONICAL_FRONTEND_MIGRATION_REPORT.md`.

# RentaSweep Phase 1 - Fix Pass and Verification

Date: 2026-12-20 (second pass, after the audit)
Scope: fix the confirmed bugs from `docs/PHASE1_BUG_LIST.md`, verify each fix on local staging (real Worker + SQLite stand-in for D1), and record new findings. No production deploy. No schema change.

## Fixed in this pass

| Bug ID | Severity | What changed | File(s) | Verified how |
| --- | --- | --- | --- | --- |
| BUG-01 | P1 | `POST /api/leads/status` now changes only the fields present in the body. If `note`, `deal_value` or `deal_currency` is omitted, the stored value is kept and returned. Sending an empty value still clears it. | `cloudflare_app/src/worker.js` | New e2e checks (2). API probe: set note/deal → status-only call → note/deal kept → explicit fields still update. |
| BUG-02 | P2 | Public header switches to the menu button at 899 px and below (was 759 px), so the 768 px landing page no longer overflows. | `frontend/src/styles/app.css` | 768 px overflow = 0; 900 px overflow = 0; Chromium. Screenshot `fixed-landing-768.png`. |
| BUG-04 | P2 | New `leadFindings()` helper reads `money_leaks`/`defect_codes` arrays and also parses `defect_flags_json`, `payload_json` and `defect_flags`. The lead drawer now shows the real findings list. No API change. | `frontend/src/lib/findings.ts` (new), `features/app/LeadDrawer.tsx`, `api/types.ts`, `tests/lib.test.ts` | Unit tests (2). Browser: drawer shows "Missing Call To Action" for Staging Pro Lead. Screenshot `fixed-drawer-pro-1440.png`. |
| BUG-05 | P2 (accessibility) | Removed the mismatched `aria-label` from the brand links (public and workspace). The accessible name is now the visible text. | `frontend/src/features/site/SiteShell.tsx`, `features/app/AppShell.tsx` | axe-core: 0 violations on landing at 768 px and workspace overview (before: 1 serious per page). |
| BUG-06 | P2 (partial, BE-25) | DNC add dedupes per user by domain or phone (returns `duplicate: true`). Bulk suppress skips entries already on the list. The Tools page shows "already on the list". Delete is still not implemented. | `cloudflare_app/src/worker.js`, `frontend/src/features/app/Tools.tsx`, `api/endpoints.ts` | New e2e check. API probe: second add returns `duplicate: true`, list has 1 row. |
| BUG-08 | P3 | `formatDate("2026-12")` now renders "December 2026" instead of "Dec 1, 2026". All reset labels use it. | `frontend/src/lib/format.ts`, `tests/lib.test.ts` | Unit test. Browser overview shows "Resets December 2026". |
| BUG-09 | P3 | Device start stores an optional `device_name`; device poll uses the stored name (fallback "cli"). Also fixed `/api/auth/me` device list: `device_id` was always `null` because the SELECT named a column that does not exist; now `device_hash AS device_id`. | `cloudflare_app/src/worker.js` | API probe: start with `device_name: "My Verify CLI"` → approve → poll → `/api/auth/me` shows `device_name` and `device_id`. |
| BUG-10 | P3 | Mobile top bar: smaller gap/padding, account name width limited to 76 px at 899 px and below, brand padding removed on mobile. Measured gap between brand and right controls at 390 px is 7 px (no touch). | `frontend/src/styles/app.css`, `features/app/AppShell.tsx` | Browser geometry check + screenshot `fixed-leads-pro-390.png`. No horizontal overflow. |

Note on BUG-09: the CLI does not send `device_name` today, so paired CLI devices still show "cli". The server now honours the field when a client sends it. No CLI change was made (out of scope).

## New findings from this pass

| ID | Area | Severity | Finding | Status |
| --- | --- | --- | --- | --- |
| N-01 | `GET /api/auth/me` devices | P3 backend contract | Each device had `device_id: null` while `docs/API_CONTRACT.md` lists `device_id`. Caused by `SELECT ... device_id ...` on a table with no such column. | **Fixed** with `device_hash AS device_id` |
| N-02 | Auth rate limit (confirms BUG-12) | P3 backend policy | Repeated verification runs hit the 10/min/IP limit on `/api/auth/me`; the workspace then shows its error state ("Too many requests"). Server restart resets it. | Open (policy decision) |
| N-03 | DNC | P3 product | Entries still cannot be removed (no delete endpoint, UI says so). Dedupe is now in place. | Open (BE-25 scope) |
| N-04 | Landing at 390 px | P3 design | The illustrative preview table is still cramped (3-line headers, no overflow). | Open (design preference) |
| N-05 | Device names | P3 | CLI never sends `device_name` (only `device_id` and `os_info`), so "cli" stays the default for CLI pairs. | Documented; server side ready if CLI later sends it |

## Bugs left open (need your decision or a schema/API change)

| Bug ID | Why it is open | Safe options |
| --- | --- | --- |
| BUG-03 | Logout is stateless. Clearing the cookie works in the browser, but a copied cookie still authenticates. | (a) Bump `token_version` on logout - signs out all devices, including CLI tokens. (b) Add a revoked-session table - needs a D1 schema migration. (c) Accept and document the current behaviour. |
| BUG-07 | Signup opens a session before the email address is verified. | Needs product/security decision: verify before session, or document passwordless signup as intended (it needs the email provider configured). |
| BUG-12 | `/api/auth/me` rate limit (10/min/IP). | Raise the limit for this read route, or keep it and accept the retry message. Risk review needed. |
| BUG-13 | Signed-out landing logs a 401 network entry for the session probe. It is a browser console entry, not a JS error; no clean way to hide a failed HTTP request. | Leave, or skip the probe when no session cookie exists (cookie is HttpOnly, so client JS cannot check it). |
| BUG-14 | Manual lead with no website gets score 100. | Confirm whether 100 is intended for "no website". |
| S-01 | PRO can call `/api/agency/profile` although the Agency page is hidden. `proof_branding` is true for PRO, so this is probably intended. | Confirm. |
| Sign-in / verification | Not testable here: local staging has no email provider (`/api/auth/request-code` → 503). | Configure staging email provider and test on Cloudflare staging. |
| Cloudflare staging | Not deployed: no Cloudflare credentials in this environment. | Save `CLOUDFLARE_API_TOKEN` and deploy staging (steps in `PHASE1_INTEGRATION_REPORT.md`). |

## Checks after the fixes

- `cd frontend && npm test`: **24/24 pass** (2 new tests).
- `cd frontend && npm run build`: passes, output in `cloudflare_app/public/next/` (new hashed names: `app-C0yZ50tj.css`, `app-DQ_NpQv_.js`, `site-DKME8R5I.js`, `workspace-CycDVohY.js`).
- `tests/test_worker.mjs`: 9/9. `tests/test_worker_e2e.mjs`: **370/370** (3 new checks). `tests/test_staging_security.mjs`: 39/39. `tests/test_remediation.mjs`: 35/35. `tests/test_frontend_integration.mjs`: 35/35.
- `tools/verify_staging.mjs` (fresh seed): 19/19.
- Local staging fix probe (`docs/phase1-staging-verification/fix-verification.json`): **14/14 pass, 0 unexpected console errors** - status preservation, explicit clear, DNC dedupe, device name + `device_id`, 768/900 landing overflow, 768 menu button, axe 0 on landing and workspace, "Resets December 2026", drawer findings list, 390 overflow and top-bar gap.
- Server was reseeded and restarted after the probe, so the preview shows fresh fixtures.

## Files changed in this pass

- `cloudflare_app/src/worker.js`: status route partial update; DNC dedupe (single + bulk); device name on start/poll; `/api/auth/me` device list `device_id`.
- `frontend/src/lib/format.ts`, `frontend/src/lib/findings.ts` (new)
- `frontend/src/features/app/LeadDrawer.tsx`, `AppShell.tsx`, `Tools.tsx`, `frontend/src/features/site/SiteShell.tsx`
- `frontend/src/api/types.ts`, `frontend/src/api/endpoints.ts`
- `frontend/src/styles/app.css`
- `frontend/tests/lib.test.ts`, `tests/test_worker_e2e.mjs`
- `cloudflare_app/public/next/**` (rebuilt)
- `docs/PHASE1_FIX_VERIFICATION.md` (new), `docs/PHASE1_BUG_LIST.md` (status added), `docs/phase1-staging-verification/fix-verification.json`, `fixed-*.png`

## Still not verified

- Cloudflare staging and production are untouched.
- Email/OTP/magic-link flows still need a configured email provider.
- Browser checks in this pass were Chromium only; the earlier Firefox pass was before these fixes, so Firefox was not re-run after the changes.
- WebKit/Safari, real devices and screen readers were not tested.
