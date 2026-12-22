# Pass 5 Owner Testing Guide

This guide is for the owner's full product test after Pass 5. All tests below are local or staging-safe. Do not point local tests at production data or secrets.

## 1. Install and run locally
1. Extract the Pass 5 archive (`rentasweep-v1.1.2-pass5.zip`) to a new folder and confirm the SHA-256 against the `.sha256` sidecar.
2. Install dependencies from lockfiles only:
   - `cd frontend && npm ci`
   - `cd cloudflare_app && npm ci`
3. Build the frontend: `cd frontend && npm run build` (writes `cloudflare_app/public/`).
4. Create a local staging database: `node tools/seed_staging.mjs` (creates `.staging/rentasweep-staging.sqlite` with reserved `.invalid` fixtures).
5. Start the local Worker dev server from the repository root:
   `node tools/dev_server.mjs --port 3000 --db .staging/rentasweep-staging.sqlite`
   Use `http://localhost:3000` for direct local testing. For a preview host, set `PUBLIC_ORIGIN` to the exact https origin so CSRF and cookies match.
6. Local dev placeholders (NOT for production): admin secret `dev-admin-secret`, session secret `dev-session-secret-change-me`. You can override them with environment variables `ADMIN_SECRET` and `SESSION_HMAC_SECRET`.

## 2. Required configuration for realistic testing
| Variable | Purpose | Notes |
| --- | --- | --- |
| `SESSION_HMAC_SECRET` | Signs sessions and CLI signatures | Required in real deployments; long random value. |
| `ADMIN_SECRET` | Owner unlock and protected provisioning | Keep private; never commit. |
| `PUBLIC_ORIGIN` | CSRF and link origin | Must match the browser origin exactly. |
| `RESEND_API_KEY` or `BREVO_API_KEY` plus runtime `EMAIL_AUTH_ENABLED` | Real signup/login email | Without these, public signup is unavailable and the site says so. |
| `SERPER_API_KEY`, `SERPAPI_API_KEY` | Discovery providers | Optional; API mode fails honestly with `PROVIDER_NOT_CONFIGURED` without keys. Browser-provided keys on Connections are separate. |
| `PAYMENTS_ENABLED` | Upgrade/payment rail | Leave off for safe local tests. |
| `LATEST_VERSION` | Reported version label | Optional. |

## 3. Create and sign in a test user
- Preferred: use dev owner provisioning to get a one-time login link:
  `curl -s -X POST http://127.0.0.1:3000/api/admin/users/provision -H 'content-type: application/json' -H 'x-admin-secret: dev-admin-secret' -d '{"email":"owner@staging.rentasweep.invalid","plan":"OWNER"}'`
  Open the returned `magic_url` in the browser. This bypasses email delivery only in local dev.
- Seeded users exist for `free@`, `pro@`, `agency@`, `owner@`, `member@`, `suspended@` and `hold@staging.rentasweep.invalid`. Use provisioning or a configured email provider to obtain a real login link/code for them.
- Public signup requires email delivery to be configured; with email provider configured, test `/signup` -> code/magic link -> `/verify` -> workspace. Confirm signup cannot become OWNER by sending extra body fields (also covered by tests).

## 4. Test the public website
- Visit `/`, `/product`, `/how-it-works`, `/pricing`, `/docs`, `/changelog`, `/status`, `/privacy`, `/terms`.
- Confirm the new logo and rose/cyan palette, clear navigation, honest copy (no invented customer counts, ROI or testimonials), and theme switch (Abyss/Pearl).
- Run the public live website audit form on a reachable public URL if network allows; otherwise expect an honest error if the URL is unreachable or blocked.
- Check `/sitemap.xml` and `/robots.txt` in a browser.

## 5. Test web discovery
1. Sign in and open `/workspace/discovery`.
2. Choose country, location and category; check provider status and mode options.
3. With keys configured, run a small job (limit 5) and watch state and candidate cards. Candidates should show listing URL, score, phone state and any social evidence. Without keys, API mode should explain it is not configured and free/hybrid should fall back per existing provider rules.
4. Use "Save all eligible" or save one candidate; open the saved lead in Leads.
5. Check that failed or empty jobs show a clear state and no fake results.

## 6. Test lead management
- `/workspace/leads`: search, filters (including Burning ad spend, Rich no website, Direct mobile, Reception, Follow-up due, Proof Card viewed), sort, paging, rows per page.
- Save a view, apply it, delete it on Settings or the Leads filter bar; refresh to confirm browser persistence.
- Select rows and test bulk status, DNC, delete confirmation and export.
- Open a lead row; then copy the `/workspace/leads/<id>` URL and open it in a new tab to confirm the drawer opens from a direct link.
- In the drawer: edit status, note, tags and follow-up, save, refresh and confirm persistence. Click Re-run audit and confirm the audit timestamp/rules version and history entry update without using allowance.
- Check phone state labels: a website with a real WhatsApp link may show Verified WhatsApp; a mobile-only lead must show Direct mobile: WhatsApp unverified and must not show a `wa.me` action.

## 7. Test audits and Proof Cards
- `/workspace/audits`: filter by band, re-run an audit, open a lead.
- Lead drawer: read findings with evidence, confidence, rule id and remediation; check niche findings for a clinic/restaurant/real estate/e-commerce/hotel/professional service lead.
- `/workspace/proof-cards` and open a `/p/<proofId>` link in a new window. Check privacy (no notes or secrets), mobile layout, print preview and view count behavior.

## 8. Test CLI and TUI
- Install via `curl -fsSL <origin>/install.sh | sh` if using a local/staging origin; or run from `client_v7_1` with Python 3.9+.
- Run `rentasweep --help`, `rentasweep status`, `--doctor`, a small `sweep --place ... --niche ... --limit 2 --free --yes`, `sync`, `leads --limit 5`, `dnc list`, `export --format csv`.
- Verify a mobile-only lead in CLI output has a call link and no generated `wa.me` link; only `/docs`-level provider evidence can produce a verified WhatsApp action.
- Run the TUI (`python3 client_v7_1/rentasweep_cli.py tui` or the documented TUI entry point) and walk dashboard, ingest, lead table and filters.
- Packaging test: `python3 tools/package_cli.py --out /tmp/rentasweep-client.tar.gz --verify`.

## 9. Test provider connections
- `/workspace/connections`: check server provider status, save browser-provided keys if supported, test validation and error messages. Confirm keys are masked and never shown back in full.
- Trigger a provider failure deliberately (bad key or no key) and check the UI error and fallback behavior are honest.

## 10. Owner HQ safely
1. Sign in as an OWNER account.
2. Visit `/hq` in your browser. Non-owner sessions should get a 404.
3. Enter the admin secret in the HQ gate and click Connect. Confirm Overview shows real counts and audit feed.
4. Open Jobs (empty is fine if no jobs ran; run a discovery job first to populate), Rules (v8.0.0, read-only note, providers and secret presence), Diagnostics (version, counts, reports).
5. Click Lock to verify the vault re-locks. Do not test mutating operations against production. In local staging, run a discovery job first, then inspect its job detail.
6. Use test data only (`.invalid` emails/URLs). Never paste production secrets into a test session or share the admin secret in screenshots.

## 11. What needs real credentials
- Email verification and magic links: Resend or Brevo key and `EMAIL_AUTH_ENABLED`.
- Discovery: Serper and/or SerpApi keys.
- Cloudflare staging: API token, account id, D1 database id, Worker secrets, D1 schema migration.
- Live social activity: no provider is enabled; this remains a documented future extension.
- Payments: only existing configured rails; no new gateway.

## 12. Expected behavior and limits
- Scores: higher is worse; Critical 70+, Amber 40 to 69, Green below 40. Audit findings may be wrong and are not revenue estimates.
- WhatsApp is shown only with explicit website evidence. Mobile alone is unverified and offers a call action.
- No fake progress, provider results, revenue, ROI or customer metrics.
- See `PASS5_KNOWN_LIMITATIONS.md` for unverified browsers, accessibility coverage, Cloudflare staging and owner-edit limits.

## 13. How to report bugs
Include: archive SHA-256, route or CLI command, account plan/role, browser or OS and terminal, exact steps, expected versus actual result, screenshot or copied error text, and whether the issue used local dev, mocks or live staging. Redact secrets, session cookies, admin secret, provider keys and personal data. Attach relevant non-secret log lines with timestamps.
