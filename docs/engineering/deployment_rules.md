# Deployment Rules

## 1. Environments

- Local development: Vite dev server with proxy, no Cloudflare account.
- Local staging: real Worker + `dev_server.mjs` + SQLite `.staging/rentasweep-staging.sqlite` + synthetic fixtures.
- Cloud staging: `cloudflare_app/wrangler.staging.toml`, isolated Worker `rentasweep-staging`, isolated D1 `rentasweep-staging`. Never reuse production data or secrets.
- Production: `cloudflare_app/wrangler.toml`. Only with explicit owner approval after a verified staging pass.

## 2. Build steps

1. `cd frontend && npm ci && npm test && npm run build` writes the canonical React build to `cloudflare_app/public/` (`index.html`, `workspace/index.html`, `assets/*`); `frontend/scripts/clean-build.mjs` keeps `hq.html`, `404.html` and shared Worker assets (ui.js, styles.css, sw.js, manifest, icons).
2. `python3 tools/package_cli.py --out dist/rentasweep-client.tar.gz --verify` builds and checks the CLI source bundle.
3. Run the full test list in `docs/engineering/testing_rules.md`.
4. Confirm generated assets exist and old hashed assets were removed by Vite.
5. Confirm no secrets, DB files, logs, caches, screenshots, or test captures are in the artifact.
6. Run `python3 tools/audit_d1_queries.py` and `python3 tools/final_audit.py` if their targets exist; record any limitation.

## 3. Cloudflare staging procedure (blocked here: no credentials)

1. Save `CLOUDFLARE_API_TOKEN` (Workers + D1 edit) and `CLOUDFLARE_ACCOUNT_ID` as project secrets.
2. `cd cloudflare_app && npx wrangler d1 create rentasweep-staging`.
3. Paste the printed `database_id` into `wrangler.staging.toml`; set `PUBLIC_ORIGIN` to the staging URL.
4. Apply schema to staging D1 only: `npx wrangler d1 execute rentasweep-staging --remote --config wrangler.staging.toml --file=./schema.sql`.
5. Set staging secrets with `npx wrangler secret put NAME --config wrangler.staging.toml`: `SESSION_HMAC_SECRET`, `ADMIN_SECRET`, email provider key, `EMAIL_FROM`, optional webhook/checkout secrets.
6. Deploy staging only: `npx wrangler deploy --config wrangler.staging.toml`.
7. Smoke test `/`, `/docs`, `/login`, `/verify`, `/device`, `/workspace/leads`, `/workspace/discovery`, `/workspace/connections`, `/workspace/device`; confirm retired `/next/`, `/login.html`, `/workspace.html` and `/app` return the branded 404; `/hq` (cloaked for anon, 200 for OWNER), `/p/:id`, `/install.sh`, `/install.ps1`, `/robots.txt`, `/sitemap.xml`, `/og-card.png`, CSP headers, API health/config, and a synthetic fixture sign-in.
8. Verify email OTP and magic-link delivery and expiry with a staging provider address.
9. Do not deploy production until staging passes and the owner approves.

## 4. Production release boundary

- Production `wrangler.toml` still has a placeholder D1 database id. Do not treat it as deployable until the owner supplies the real id and secrets.
- `.github/workflows/deploy-worker.yml` is manual only (`workflow_dispatch`). It runs tests, frontend tests/build, installer syntax, and CLI bundle verification before applying `schema.sql` to production D1 and deploying the Worker. It needs GitHub secrets and owner approval; do not add a push trigger without review.
- `.github/workflows/ci.yml` runs the full test/build/package gate on push, pull request, and manual dispatch. `deploy-worker.yml` repeats the gate before deploy so a stale CI result cannot slip through.
- Source `LATEST_VERSION` is `1.1.2`; live production reports `1.1.0` until an approved deploy.
- Never report local staging success as production success.

## 5. Rollback

- Cloud staging: `npx wrangler deployments list --config wrangler.staging.toml`, then `npx wrangler rollback <version-id> --config wrangler.staging.toml`, or delete staging resources.
- Production Worker: Cloudflare dashboard -> Worker -> Deployments -> Rollback to the previous verified version (currently 1.1.0). Database changes in this codebase are additive; Worker rollback is the primary rollback.
- Frontend rollback: there is no feature flag and no second frontend in the product. Roll back the Worker deployment to the previous version, or restore source from `rentasweep-v1.1.2-pass4-final.zip` (pre-removal) or `rentasweep-v1.1.2-pass4.zip` (pre-migration). Restore the matching `cloudflare_app/public/` build when restoring source.
- CLI: users rerun the installer to update; account and config files stay in the user's working folder. Roll back by reinstalling a previous release asset.

## 6. CLI release

- Source bundle asset name: `rentasweep-client.tar.gz`, built by `tools/package_cli.py`, containing `client_v7_1/` without tests or caches.
- `build-macos.yml` builds the macOS binary, builds and verifies the source bundle, writes flat `SHA256SUMS.txt`, uploads assets to the GitHub release on tag/manual dispatch (default `v1.1.2`), then downloads them back and checks checksums.
- Installers download the source bundle from `RENTAGONE/rentasweep-releases` latest release and always install `rich`, `requests`, and `openpyxl` so an older bundle still works.
- Current public release `v1.0.1` has the old requirements comments. Publish the new `v1.1.2` release from this tree to remove the workaround and verify downloads.
- CLI package version stays `1.0.0`; release tag uses the app version `v1.1.2`.
