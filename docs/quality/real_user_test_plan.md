# Real User Test Plan

This plan lists complete journeys and the exact pass condition. Run against local staging or Cloudflare staging with synthetic fixtures. Never use production data.

## Persona 1 - New visitor

1. Open `/` (canonical root) on desktop and mobile.
2. Confirm positioning, value, how it works, score explanation, plans, FAQ, docs, and footer links.
3. Run the website audit box with a valid public URL; confirm a real score/findings or an honest failure.
4. Open Docs and read install, pairing, sweep, sync, status, export, update, troubleshooting.
5. Open Pricing/Account path via Create account when email auth is on. When `/api/config` reports `email_auth_enabled=false`, confirm auth links are hidden, the landing page explains account creation is unavailable, and the signup form is disabled.
Pass: no dead links, no overflow, no invented claims, audit result is real or failure is clear.

## Persona 2 - New free user

1. With email auth enabled on staging, open `/signup`, create an account with a test address.
2. Confirm redirect to `/verify`, no session cookie before verification, and the verification email arrives. Enter the code or open the magic link.
3. Confirm verification activates the account, sets the session, and opens the workspace with empty-state onboarding. Pending accounts must be rejected before this step.
4. Add a lead manually with a real URL; confirm score and findings.
5. Open the lead, read findings, add note/deal/status, save, refresh, confirm persistence.
6. Sign out; confirm session cannot be replayed with copied cookie (automated check) and reload redirects to login.
Pass: account stays pending until verification, lead persisted, drawer data parsed, logout revocation works. Without a configured provider, signup must show unavailable and return 503 `EMAIL_NOT_CONFIGURED`.

## Persona 3 - Active lead manager

1. On Leads, search, filter by status/channel/tag, sort, paginate.
2. Select rows, apply status, add DNC, export CSV, delete a selected test lead.
3. Open Proof Card link; confirm public render and view count update.
4. Verify no cross-account data appears.
Pass: controls call real APIs, counts match, export content matches filters, Proof Card opens.

## Persona 4 - CLI user

1. Get install script from `/install.sh`; run into temp home (macOS/Linux/Termux) or `/install.ps1` on Windows.
2. Confirm `rentasweep --version`, `--help`, alias `rentagone --version`.
3. Pair with `rentasweep login` (demo or local staging), approve device in browser.
4. Set HMAC secret, run `rentasweep --doctor`, `status`, a sweep (demo or approved live provider), `sync`, `leads`, `dnc`, `export`.
5. Re-run installer; confirm account/config files remain.
Pass: install completes, commands exit correctly, export files open, failed sync exits nonzero.

## Persona 5 - Paid-plan test user

1. Check prices in config and landing/account.
2. Submit upgrade request with synthetic transaction id and configured rail only.
3. Confirm pending state; confirm plan did not change automatically.
4. As OWNER in `/hq`, approve controlled request; confirm plan changes.
Pass: no simulated payment success, only configured rails visible, entitlement changes only after owner approval.

## Persona 6 - Administrator

1. Open `/hq` signed out and as non-OWNER: confirm cloaked 404.
2. Sign in as OWNER; unlock the HQ gate with the admin secret, review users, devices, upgrade requests, payments, packs, session rotation.
3. Process one controlled synthetic request and verify state.
4. Click Lock; confirm the gate returns. Replay the old admin cookie and confirm 403. Reload and confirm unlock is required again.
5. Confirm unauthorized API calls with missing/wrong admin secret fail.
Pass: protection enforced server-side; unlock, lock, and replay rejection work; admin actions work; no secrets shown in public HTML.

## Persona 7 - Unauthorized visitor

1. Open protected workspace routes signed out.
2. Replay old/rotated/logged-out cookies.
3. Call other account's lead, DNC, device, export, Proof Card private data endpoints.
4. Call admin routes without OWNER.
Pass: all rejected with correct status; no data leak; no redirect loop.

## Accessibility and responsive pass

For landing, login, signup, docs, workspace overview, leads, drawer, add dialog, tools, account, agency, Proof Card at 360, 390, 768, 1024, 1280, 1440: zero page-level horizontal overflow, keyboard reachable controls, focus visible, Escape closes overlays, axe-core has no serious/critical violations, contrast passes, reduced motion respected.
