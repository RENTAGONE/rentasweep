> Historical Pass 4 Phase 1 record (2026-12-19/20). References to `/next/`, legacy pages in `legacy_frontend/` and `NEW_FRONTEND_ENABLED` below describe the pre-migration state and no longer match the delivered app. Current canonical behavior: React at `/` and `/workspace/*`; the legacy frontend is removed and retired `/next*`, `/app*` or old `*.html` URLs return the branded 404. Assets are in `cloudflare_app/public/assets/`. See `docs/pass4/PASS4_LEGACY_REMOVAL_REPORT.md`.

# RentaSweep Phase 1 - Prioritized Bug List and Findings

Date: 2026-12-20
Severity: P0 = release blocker / data loss or security; P1 = major broken function or build blocker; P2 = significant defect or accessibility; P3 = minor.
Scope reminder: **Phase 1 frontend integration audit. No production deploy. No schema changes.**

> **Update 2026-12-20 (fix pass):** BUG-01, BUG-02, BUG-04, BUG-05, BUG-06 (dedupe part), BUG-08, BUG-09 and BUG-10 are fixed and re-verified. See `docs/PHASE1_FIX_VERIFICATION.md` for the fix details, new findings and the items that still need an owner decision (BUG-03 logout revocation, BUG-07 signup verification, BUG-12 rate limit, BUG-13 console entry, BUG-14 score 100, S-01). The sections below are the original audit findings; statuses are updated in the fix report.

## Confirmed defects

### BUG-01 - `POST /api/leads/status` erases notes and deal value when omitted
- **Route/component:** Worker `POST /api/leads/status` (backend) - affects any API client; Phase 1 UI works around it by always re-sending values.
- **Severity:** P1 (data loss) - **backend, pre-existing, escalated, NOT changed (per instruction)**.
- **Repro (local staging, real Worker):** create a lead; `POST /api/leads/status {id, status:"Pitched", note:"keep me", deal_value:2500, deal_currency:"USD"}` → read back (values kept); then `POST /api/leads/status {id, status:"Replied"}` (omit note/deal fields) → `GET /api/leads` shows `notes=""`, `deal_value=0`, `deal_currency=""`.
- **Expected:** omitted fields are left unchanged.
- **Actual:** `notes` set from `note` (default "") and `deal_value`/`deal_currency` reset.
- **Evidence:** `/tmp/api_writes.log` run during audit; transcript in `PHASE1_STAGING_INTEGRATION_REPORT.md`; the code path is in `cloudflare_app/src/worker.js` status handler.
- **Recommended correction:** only update fields present in the request body (backend change; needs owner approval/tests).
- **Blocks Phase 1 release:** No for the new UI (it preserves values), **Yes for production** until fixed or explicitly accepted.

### FIXED-01 - TypeScript build failed with real React 18 typings
- **File:** `frontend/src/features/site/Landing.tsx` (`AuditBox` `inputRef`).
- **Severity:** P1 build blocker - **FIXED in integration**.
- **Repro:** `cd frontend && npm ci && npm run build` → `TS2322 RefObject<HTMLInputElement | null>` not assignable to `Ref<HTMLInputElement>`.
- **Expected:** build passes after `npm ci` with pinned deps.
- **Actual before fix:** `tsc --noEmit` failed (Phase 1's earlier "0 TS errors" used a React type shim). After fix: build passes, Vite emits hashed assets.

### FIXED-02 - Local staging harness kept `rs_session` after sign-out
- **File:** `tools/dev_server.mjs`.
- **Severity:** P2 infrastructure - **FIXED in integration** (Worker unchanged).
- **Repro:** sign out in local staging; response sends two `Set-Cookie` headers; harness forwarded only the last (`rs_admin_session`), so `rs_session` stayed and `/api/auth/me` stayed 200.
- **Actual after fix:** both headers forwarded; `document.cookie=""`, `/api/auth/me` 401, reload redirects to login.
- **Blocks release:** No; local harness only. Real Cloudflare behaviour still to verify on staging deploy.

### BUG-02 - Public landing has 9 px horizontal overflow at 768 px
- **Route/component:** `/next/` public header `.pub-head-in > .row` (theme toggle/header controls) - frontend.
- **Severity:** P2.
- **Repro:** open `/next/` at viewport 768×900; `scrollWidth=777`, `clientWidth=768`; `.row` right edge 777.
- **Expected:** no page-level horizontal scrolling at 768 px.
- **Actual:** 9 px horizontal overflow.
- **Evidence:** `docs/phase1-staging-verification/public-audit.json` (768 `/next/ overflow=9`).
- **Recommended correction:** allow the header row to shrink/wrap or reduce gaps at 768-820 px.
- **Blocks Phase 1 release:** No.

### BUG-03 - Logout does not invalidate a replayed stateless session cookie
- **Route/component:** Worker `POST /api/auth/logout` / `sessionUserDetailed` (backend security).
- **Severity:** P2 (security; escalate, not changed).
- **Repro:** with valid cookie, `POST /api/auth/logout` → `{ok:true}`; reuse the same cookie value against `GET /api/auth/me` → 200 with account data. Browser cookie is cleared (so UI sign-out works), but a copied cookie remains valid.
- **Expected:** a logged-out token should stop authenticating (or logout should be documented as client-cookie clearing only).
- **Actual:** stateless HMAC cookie stays valid until token version changes.
- **Recommended correction:** server-side revocation strategy (session nonce/denylist or token_version bump) - owner/backend decision; note bumping token version would sign out all devices.
- **Blocks Phase 1 release:** No for UI; owner decision for security posture.

### BUG-04 - Structured audit findings not shown in lead drawer (API/UI contract mismatch)
- **Route/component:** `GET /api/leads` + `LeadDrawer.tsx` "Audit findings".
- **Severity:** P2 (frontend/backend contract).
- **Repro:** open a PRO lead in staging; API returns `defect_flags_json` as a JSON string and no `money_leaks` / `defect_codes` arrays; drawer shows only `leak_summary` ("No click-to-call path found.") and no finding list/codes.
- **Expected:** findings list and finding codes rendered when available (Phase 1 mock assumed array fields).
- **Actual:** only summary line; `channels_json` and `payload_json` are not parsed.
- **Evidence:** `workspace-drawer-pro-1440.png`; `PRO LEAD SAMPLE` in API probe; `frontend/src/api/types.ts`.
- **Recommended correction:** agree the contract: either backend flattens JSON fields, or frontend parses `defect_flags_json`/`payload_json`/`channels_json` safely (needs contract decision).
- **Blocks Phase 1 release:** No (summary is shown; pitch uses server data correctly); relevant to design parity.

### BUG-05 - Brand link accessible-name mismatch (axe serious, all pages)
- **Route/component:** brand link in public header and workspace sidebar/topbar (`aria-label="RentaSweep workspace"` / public `.brand`).
- **Severity:** P2 accessibility (axe `label-content-name-mismatch`, serious, 14/14 pages).
- **Repro:** run axe-core on `/next/`, `/next/#/login`, `/next/#/signup`, `/next/#/docs`, `/next/#/status`, `/workspace/overview`, `/workspace/leads`, drawer, add-lead dialog, `/workspace/tools`, `/workspace/account`, `/workspace/agency`, mobile leads. Violation on `.brand` every time.
- **Expected:** accessible name contains the visible text ("RentaSweep").
- **Actual:** label lacks the visible text / differs.
- **Evidence:** `docs/phase1-staging-verification/a11y-audit.json`.
- **Recommended correction:** use `aria-label="RentaSweep workspace home"` / `"RentaSweep home"` or drop the aria-label.
- **Blocks Phase 1 release:** No; fix before public release.

### BUG-06 - DNC duplicates allowed; no remove action (BE-25, out of scope)
- **Route/component:** `POST /api/dnc`, Tools/Leads bulk DNC.
- **Severity:** P2 product/backend (known BE-25, intentionally not implemented).
- **Repro:** add the same domain/phone twice → 200 both times; `GET /api/dnc` shows duplicate rows. UI states entries cannot be removed (no endpoint).
- **Expected (per BE-25):** dedupe on add, delete support, currency-aware branch totals.
- **Actual:** duplicates allowed; no deletion.
- **Evidence:** API write probe (`DNC add #1/#2`, list with ids 3 and 4); `workspace-tools-pro-1440.png`.
- **Blocks Phase 1 release:** No; explicitly out of scope.

### BUG-07 - Signup creates a signed-in session before email verification
- **Route/component:** Worker `POST /api/auth/signup` + `/next/#/signup`.
- **Severity:** P2 security/product (pre-existing open V112 item; observed real behaviour).
- **Repro:** submit signup with any syntactically valid, unverified email → 200 with `Set-Cookie rs_session`, UI lands in `/workspace/overview`.
- **Expected (needs owner decision):** either verify email ownership before session, or document that signup is passwordless and email is not verified at signup.
- **Actual:** immediate session without email verification.
- **Evidence:** API probe `SIGNUP new` + `SIGNUP set-cookie present: true`; browser signup flow landed in workspace.
- **Blocks Phase 1 release:** No for frontend; owner/security decision.

## Confirmed minor defects (P3)

| ID | Area | Finding | Repro / evidence | Type | Recommendation |
| --- | --- | --- | --- | --- | --- |
| BUG-08 | `Overview.tsx` display | PRO monthly reset shows "Resets Dec 1, 2026" because `quota_reset_at` is `"2026-12"` and the UI formats it as a full date | `workspace-overview-pro-1440.png`; `/api/auth/me` | frontend | Render month strings as "December 2026" |
| BUG-09 | Device list display | Paired device is named "cli" even though the device code had device name "Staging CLI Device"; `/api/auth/device/poll` inserts hard-coded `"cli"` | `workspace-account-device-1440.png`; worker device poll handler | backend | Use the stored `device_name` when present |
| BUG-10 | Mobile workspace header | At 390 px, brand text sits directly against the theme toggle (no gap) | `workspace-overview-pro-390.png` | frontend visual | Add spacing/allow shrink |
| BUG-11 | Landing 390 px | Illustrative preview table is cramped (3-line headers) though no overflow | `public-landing-390.png` | design polish (subjective) | Stack rows on small screens |
| BUG-12 | Auth rate limit | `/api/auth/me` capped at 10 requests/min per IP per path; rapid full reloads return 429 and the workspace shows an error state | Observed during testing; Worker rateLimit 10/60s | backend (policy) | Review limit for `/api/auth/me` |
| BUG-13 | Public landing console | Signed-out `/next/` logs a 401 resource error (the session probe on `/api/auth/me`; expected response, noisy in DevTools) | `public-audit.json` consoleErrors: 4 entries, one per viewport, all 401 | frontend (minor) | Optional: skip the session probe when no session cookie exists |
| BUG-14 | Lead without website | Manual lead with only a business name gets `friction_score=100` (Critical) | Add lead probe: id 7 score=100 | backend (suspected intent) | Confirm whether "no website" should be 100 or "score unavailable" |

## Suspected issues (need owner confirmation; not confirmed bugs)

- **S-01:** PRO account can `POST /api/agency/profile` (200) even though the Agency UI is hidden for PRO. `proof_branding` capability is true for PRO, so this may be intended for Proof Card branding. Confirm.
- **S-02:** Public header shows "Log in" / "Create account" even when `/api/config` reports `email_auth_enabled=false`; login page then disables the form. Confirm desired copy/state.
- **S-03:** Follow-up semantics differ: list flag `followup_due` = "pitched at least 3 days ago"; status route schedules `next_followup_at` at +2 days (+5 with advance). UI labels both honestly; confirm this is the intended product rule.
- **S-04:** Support email mismatch: legal pages use `rentasweep.app@gmail.com`, runtime config uses `rentasweep.app@gmail.com` (also in payment instructions). Owner decision pending (carried from Phase 1 notes).
- **S-05:** `POST /api/leads/status` is still offered on the legacy workspace UI; legacy UI may omit note/deal value when changing status (not tested here). Check legacy clients against BUG-01.

## Verification gaps / release blockers (not code defects)

1. **Cloudflare staging deploy not done** - no `CLOUDFLARE_API_TOKEN`/account in this environment. Everything ran on the real Worker with a local SQLite D1 stand-in.
2. **Email sign-in not verified** - no email provider in local staging (`EMAIL_AUTH_ENABLED=false`, `request-code` → 503). OTP login, resend, expiry and magic-link `/verify?magic=...` need a configured staging provider.
3. **Proof Card routing, CSP headers, asset caching on real Cloudflare** - only verified against the local Worker + ASSETS shim; production is still old v1.1.0.
4. **WebKit/Safari, real devices, screen readers, Lighthouse** - not run.
5. **`/hq`** - intentionally untouched; only existing automated protection tests ran (cloaked for anon, 200 for OWNER, CSP).

## Prioritized fix order (recommendation)

1. BUG-01 status-route data loss (backend; owner approval).
2. Real Cloudflare staging deploy + email provider configuration, then verify auth/OTP/magic-link and `/p/:id` live (gaps 1-2).
3. BUG-03 logout token revocation decision; BUG-07 signup session-before-verification decision.
4. BUG-05 accessibility label, BUG-02 768 overflow, BUG-04 contract decision for findings.
5. P3 polish (BUG-08-BUG-14) and BE-25 scope decision.

## Release recommendation

Do **not** promote to production yet. The Phase 1 frontend builds and works against the real Worker on local staging, and the legacy rollback stays intact. First resolve BUG-01, deploy to real Cloudflare staging with the email provider, and close the verification gaps above.
