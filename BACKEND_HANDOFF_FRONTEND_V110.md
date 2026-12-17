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
- signup.html paid upgrade flow; header and footer parity on all pages; blur crossfade, rubber band and drawer backdrop polish.
