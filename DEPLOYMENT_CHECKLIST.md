# Deployment Checklist

Use this checklist with `docs/engineering/deployment_rules.md` and `docs/STAGING.md`. Do not deploy production until staging has passed and the owner approves.

## A. Preconditions

- [ ] Owner approval for the target environment.
- [ ] `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set in the deployment environment or secrets manager. Never commit them.
- [ ] `frontend` dependencies installed from lockfile and `npm run build` passes.
- [ ] All automated checks in `docs/engineering/testing_rules.md` pass on the exact commit, or `.github/workflows/ci.yml` is green.
- [ ] Source version is `1.1.2` (`cloudflare_app/wrangler.toml` `LATEST_VERSION`); release tag is `v1.1.2`.
- [ ] Archive contains no `node_modules`, `.staging`, `*.sqlite`, logs, secrets, screenshots, or test captures.
- [ ] No open P0/P1 defects remain for the scope being deployed.

## B. Build artifacts

```bash
cd frontend && npm ci && npm test && npm run build && cd ..
python3 tools/package_cli.py --out /tmp/rentasweep-client.tar.gz --verify
```

Confirm `cloudflare_app/public/next/index.html`, `cloudflare_app/public/next/workspace/index.html`, and hashed JS/CSS assets exist. Vite removes old hashed assets on build.

## C. Cloudflare staging (required before production)

1. Create the isolated staging D1 database:

```bash
cd cloudflare_app
npx wrangler d1 create rentasweep-staging
```

2. Paste the printed `database_id` into `cloudflare_app/wrangler.staging.toml`. Set `PUBLIC_ORIGIN` to the staging URL. Keep `NEW_FRONTEND_ENABLED = "true"`.
3. Apply the schema to staging only:

```bash
npx wrangler d1 execute rentasweep-staging --remote --config wrangler.staging.toml --file=./schema.sql
```

4. Set staging secrets with `npx wrangler secret put NAME --config wrangler.staging.toml`:
   - `SESSION_HMAC_SECRET` (long random value)
   - `ADMIN_SECRET` (long random value)
   - `RESEND_API_KEY` or `BREVO_API_KEY` and `EMAIL_FROM` (test email provider)
   - Optional: `DISCORD_WEBHOOK`, `LS_WEBHOOK_SECRET`, `CHECKOUT_URL`
5. Deploy staging only:

```bash
npx wrangler deploy --config wrangler.staging.toml
```

6. Smoke test on the staging URL with synthetic `.invalid` accounts:
   - `GET /api/health`, `GET /api/config`
   - `/next/`, `/next/#/login`, `/next/#/signup`, `/next/#/device`, `/next/#/docs`, `/next/#/status`
   - `/workspace/overview`, `/workspace/leads`, `/workspace/tools`, `/workspace/agency`, `/workspace/account`
   - `/workspace/device?code=...` or `/device?code=...`
   - `/login`, `/signup`, `/verify`, `/docs`, `/workspace/device` legacy fallback
   - `/hq` cloaked 404 as anon/non-OWNER; 200 for OWNER
   - `/p/seedpf78014` and a fixture Proof Card
   - `/install.sh`, `/install.ps1`, `/robots.txt`, `/sitemap.xml`
   - Security headers (CSP, frame, nosniff, referrer), cookie attributes, asset cache headers
   - Sign-in code request, delivery, expiry, magic link, logout revocation, device pairing
   - Signup creates a pending account with no cookie; verify activates and issues the session; pending cookie is rejected; signup without provider returns 503 and UI shows unavailable
   - Public `/next/` metadata (`robots=index,follow`, canonical, OG image `/og-card.png`) and workspace `noindex`
   - CSV export of a formula-like name neutralized and phone `+` preserved
   - OWNER `/hq` unlock, lock, and old admin cookie replay 403
7. Record actual staging results in `docs/TASK_TRACKER.md`.

## D. Production (only after staging passes and owner approves)

1. Set the real `database_id` and `PUBLIC_ORIGIN` in `cloudflare_app/wrangler.toml`.
2. Confirm production secrets exist in the Worker environment (do not reuse staging secrets blindly).
3. Review `.github/workflows/deploy-worker.yml`: it is manual only (`workflow_dispatch`), runs tests plus frontend build, then applies `schema.sql` to production D1 and deploys the Worker. Keep environment protection/owner approval in place; do not add a push trigger.
4. Apply schema only after reviewing additive changes. Do not run destructive SQL.
5. Deploy the Worker with `npx wrangler deploy` or the approved manual workflow. Keep the previous deployment id for rollback.
6. Run post-deploy smoke tests listed above against production using a controlled OWNER test and no destructive data. Verify `/api/health` version and asset hashes.
7. Keep the previous Worker deployment id for rollback.

## E. CLI release

1. Tag `v1.1.2` from a commit that passed checks, or run `build-macos.yml` manually (default tag `v1.1.2`).
2. The workflow builds the macOS binary, builds `rentasweep-client.tar.gz` with `tools/package_cli.py --verify`, writes flat `SHA256SUMS.txt`, and uploads assets to `RENTAGONE/rentasweep-releases`.
3. The workflow downloads the uploaded assets back and runs `shasum -a 256 -c SHA256SUMS.txt`. Confirm both asset URLs return 200 and checksums match.
4. Run `curl -fsSL https://YOUR-DOMAIN/install.sh | sh` in a clean test account and confirm `rentasweep --version` and `rentagone --version`. CLI package version stays `1.0.0`; the release tag is `v1.1.2`.
5. On Windows, run `install.ps1` in a clean profile; on Termux, run the Termux guide.

## F. Rollback

- Cloud staging: `npx wrangler deployments list --config wrangler.staging.toml`, then `npx wrangler rollback <version-id> --config wrangler.staging.toml`.
- Production Worker: Cloudflare dashboard -> Worker -> Deployments -> Rollback to the last verified version (currently 1.1.0).
- Frontend opt-out: `NEW_FRONTEND_ENABLED=false` returns exact `/workspace` to legacy; `/workspace/*` sub-routes still serve the new shell. Full rollback needs the previous Worker and `public/next/` assets.
- No schema migration is part of candidate `1.1.2`. If future additive schema changes ship, keep Worker rollback compatible with existing columns.
- Database: this codebase uses additive schema changes. Restore from backup only if data corruption occurred; do not run destructive rollback SQL without approval.
- CLI: rerun the installer with a previous release asset if needed. Account/config files stay in the user's folder.

## Troubleshooting

- `SESSION_HMAC_SECRET is not configured`: set the Worker secret and redeploy.
- `Email sign-in is unavailable` or `EMAIL_NOT_CONFIGURED`: provider key or `EMAIL_FROM` is missing for that environment; `/api/config` reports `email_auth_enabled: false`.
- CSRF rejected in local dev: `PUBLIC_ORIGIN` must match the browser origin or Vite proxy origin.
- Assertion/asset 404 for `/p/:id`: confirm `run_worker_first` includes `/p/*` in the deployed Wrangler config.
- Installer fails: check `DOWNLOAD_BASE` / release asset exists, Python 3.9+ is installed, and network access works.
