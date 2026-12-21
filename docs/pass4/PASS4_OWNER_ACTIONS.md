# Pass 4 Owner Actions

Date: 2026-12-20. These are the exact actions the owner must take before a stable production release. Nothing here was done by the agent. Do not deploy production until staging checks pass and you give explicit approval.

## A. Cloudflare staging setup

1. Add project secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in Freebuff Settings -> Project settings -> Secrets. If the deploy workflow runs on GitHub, add the same two secrets in the GitHub repository.
2. Create an isolated staging D1 database. Do not use production D1.
3. Put the staging `database_id` in `cloudflare_app/wrangler.staging.toml`. Set the staging `PUBLIC_ORIGIN` to the staging URL.
4. Apply `cloudflare_app/schema.sql` to staging D1 only. Pass 4 adds no schema change; the existing `jobs` table is used.
5. Set staging Worker secrets:
   - `SESSION_HMAC_SECRET` (long random value)
   - `ADMIN_SECRET` (long random value)
   - `RESEND_API_KEY` or `BREVO_API_KEY`
   - `EMAIL_FROM`
   - `PUBLIC_ORIGIN`
   - Optional discovery providers: `SERPER_API_KEY` and/or `SERPAPI_API_KEY`
6. Deploy the staging Worker only: `npx wrangler deploy --config wrangler.staging.toml`, or run the manual `Deploy Worker` workflow with staging settings.

## B. Staging verification

7. Run `tools/verify_staging.mjs` style smoke checks on the staging URL and the smoke list in `DEPLOYMENT_CHECKLIST.md`.
8. Test real email: signup with a test inbox, receive OTP and magic link, verify, confirm expired and reused tokens fail, sign out, and confirm replay of the old session cookie fails. Confirm signup without an email provider returns an honest error.
9. Test OWNER `/hq` on staging: anonymous and non-owner GET and HEAD return cloaked 404; owner sees a login gate; wrong secret fails; owner unlock succeeds; `rs_admin_session` is `HttpOnly` and `SameSite=Strict`; lock works; old admin cookie replay fails; direct `/api/admin/*` without both cookies fails.
10. Test Discovery on staging:
    - Open `/workspace/discovery`; confirm `/api/providers` booleans match the secrets you set and no key value appears.
    - Run one job with a paid provider key if available. Confirm real candidates, provider used, audit status, score band, findings, and Save to workspace with one quota decrement; run again and confirm dedupe.
    - If no paid key is set, run hybrid/free mode and record the real DuckDuckGo result (it may be blocked; a failed job with provider attempts is the honest outcome).
    - Confirm `jobs` rows persist after reload and recent runs reopen.
11. Confirm `/api/health` reports `1.1.2` on staging; `/` serves the React build with canonical link `/`; `/docs`, `/privacy`, `/changelog`, `/login`, `/verify`, `/device` load directly and on refresh; `/workspace/leads` signed out redirects to `/login?return=...`; `/next/`, `/next/#/login` and legacy `*.html` URLs redirect to canonical routes; `/workspace/discovery` and `/workspace/connections` load after sign-in; retired `/next/`, `/login.html`, `/workspace.html` and `/app` return the branded 404; `/og-card.png`, service worker, Proof Cards and CSV export work; mobile widths have no overflow. Follow `PASS4_OWNER_TESTING_GUIDE.md` for the Android-first checklist.

## C. Platform and release assets

12. Run `.github/workflows/build-macos.yml` for tag `v1.1.2` (or manual dispatch with the default tag). Confirm asset URLs and `SHA256SUMS.txt`.
13. Test installers on real machines: `install.sh` on Linux and Termux, `install.ps1` on Windows PowerShell, and the macOS binary on a Mac. Record results; do not claim these from static review.
14. Check the CI run on GitHub (it now includes `node tests/test_pass4.mjs` and `node tests/test_html_audit.mjs`).
15. Optional browser/device checks on staging: Firefox, WebKit/Safari, a real phone, and a screen reader (NVDA or VoiceOver).

## D. Production approval and deploy

16. Review the production diff between the live Worker (`/api/health` currently `1.1.0`) and this candidate. Confirm the production `database_id` and `PUBLIC_ORIGIN` in `cloudflare_app/wrangler.toml`.
17. Confirm production secrets, including optional `SERPER_API_KEY` / `SERPAPI_API_KEY` if web discovery should use paid providers.
17a. Confirm production `wrangler.toml` `run_worker_first` includes `/`, canonical public routes, `/workspace/*`, `/assets/*`, `/hq`, `/hq.html`, `/p/*` and `/*.html`, and that the canonical React build in `cloudflare_app/public/` is the one deployed (no `/next/` or legacy HTML assets exist).
18. Give explicit approval for production deploy.
19. Deploy through the manual `Deploy Worker` workflow or `npx wrangler deploy`. Keep the previous deployment id for rollback.
20. After deploy, confirm `/api/health` reports `1.1.2`, real signup/verify works, Discovery loads and runs, Save works, HQ cloaking/unlock/lock works, Proof Cards work, and CSV export is safe.
21. If anything fails, roll back to the previous Worker deployment. No database rollback is needed for Pass 4; unused `jobs` rows are harmless.

## E. Project record decision

22. No canonical Master Project Vault file exists in this repository or workspace. Decide where that vault lives and copy the Pass 4 records (`docs/pass4/`, updated `docs/`, `README.md`) into it. Do not describe the vault as updated until you do this.

## F. Final delivery notes

- Verified locally from extracted final archive: all test suites and the 43-check Chromium probe (canonical routes, auth flows, discovery job/Save/persistence, Connections, responsive overflow, axe, history, sign-out, device deep links, session cookie).
- Not verified and requiring owner action: Cloudflare staging/D1, real Serper/SerpApi and live DuckDuckGo, real email delivery, OWNER `/hq` on Cloudflare staging, Windows/Termux/macOS installs, fresh `v1.1.2` GitHub release assets and Actions runs, Firefox/WebKit/Safari, real devices, screen reader, production deploy/DNS/secrets (explicit approval required).
- Android-first testing handoff: `docs/pass4/PASS4_OWNER_TESTING_GUIDE.md`.
- Rollback: the legacy frontend is removed from the product. Roll back the Worker deployment to the previous version, or restore source from `rentasweep-v1.1.2-pass4-final.zip` (pre-removal) or `rentasweep-v1.1.2-pass4.zip` (pre-migration). Git history also holds the old files. No D1 schema change is involved.
- Owner testing from an Android phone: follow `docs/pass4/PASS4_OWNER_TESTING_GUIDE.md` (staging path when Cloudflare credentials are available, local/Termux path otherwise).
