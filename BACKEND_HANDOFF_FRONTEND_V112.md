# RentaSweep handoff: backend issues and upgrades
Source: RENTASWEEP_FULL_CONTEXT_V2.md. worker.js not reviewed: verify each item first.
## Security
1. CRITICAL (open): /api/auth/device/approve is documented as public with a body email. Require a session for that account. Add an e2e test.
2. CRITICAL (open): audit every "body email fallback" and ?email= route. The session is the only identity.
3. HIGH (open): signup issues a session without verifying the email.
## Backend upgrades
4. Rate-limited "send me a sign-in code" endpoint.
5. Account deletion and email change endpoints.
6. Status checks call /api/sandbox and share its rate limit with real audits. Report sandbox health in /api/health.
7. Cache sandbox results per URL for a few minutes.
8. PNG version of og-card.svg for social previews.
9. Run tools/build_html_assets.py and confirm all new public/ files are served.
## Frontend open items
- Signup: paid upgrade request step. Build workspace.html and hq.html.
- Icon blur crossfade, ice accents and keyboard tab arrows.
- Landing samples are illustrative: replace with real audited examples.
- Not tested: dark mode by eye, e2e suite, real API.
## Decisions and owner checks
- "MOST POPULAR" on PRO replaced with "Best for solo closers" (no sales data behind the claim).
- Confirm the 14 day, 7 day, 10 business day terms and account deletion by email.
- Context doc says 46 market rows but lists 45: confirm the missing one.
## Log: landing and workspace session
- Landing sample audits (Apex, Manchester, Toronto) are invented and labeled. Need real audited data.
- "MOST POPULAR" removed from PRO (see above).
- Native browser validation bubbles replaced by server and inline messages (novalidate).
- CRITICAL: /api/upgrades/request and /api/leads/bulk also trust a body email. Upgrade requests can create accounts.
- UPGRADE: GET /api/leads needs a sniper/followup_due filter. These chips filter only the loaded page today.
- UPGRADE: export puts email in the URL. Use the session only.
- Workspace open: mint branch and invite member forms, mobile sheet drag, custom market/niche pickers in CLI tab, more sorts of bulk feedback.
## Lead dev checklist (final session)
- [ ] Fix items 1 to 3 and the body email routes logged above.
- [ ] Serve /hq, /lists.js and /ui.js through tools/build_html_assets.py.
- [ ] HQ branch list uses the signed-in manager session. Add an admin-secret branch list route.
- [ ] Confirm the user detail field names for feature_overrides and device_hash.
- [ ] e2e: the legacy test file was never provided, so assertions are NOT reconciled. Known changes: RS.note (not RS.alert), RS.labelFor, "MOST POPULAR" removed, new /lists.js. Run the suite and report failures.
- [ ] Verify landing samples and refund day windows.
## Frontend still open
- Self-host Inter and JetBrains Mono; pages use system fonts today.
- Not tested: real API, e2e suite, touch gestures on a real phone, HQ and branch form submissions.
## Frontend changes the e2e suite must reconcile (backend dev owns this)
- Helpers: RS.alert is now RS.note; new RS.labelFor, RS.picker, RS.otp, RS.dialog, RS.confirmDialog, RS.toast (with Undo), RS.scramble, RS.palette, RS.shortcuts, RS.countUp.
- New public files: lists.js (46 hubs listed as 45, 65 niches), sw.js, manifest.json, hq.html. Pages now link /manifest.json.
- Landing: "MOST POPULAR" removed; sample audits invented; new How it works and FAQ sections; h1 split into two spans.
- Login and verify: 6 cell OTP built over a hidden #code input. Native validation removed (novalidate) on all forms.
- Device page: requires a session (calls /api/auth/me) and no longer approves by email alone.
- Signup: paid activation form (#up, #receipt) added. Workspace: bento KPI tiles, undo toast, empty state, mint branch and invite forms.
- Status page: rows are div.leak with badges and latency; 404 has a Retry button.
