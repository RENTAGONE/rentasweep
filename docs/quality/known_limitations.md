# Known Limitations

This file lists accepted limits and external blockers. Do not describe these as working features.

Last updated: 2026-12-20 after Pass 4 final delivery (`docs/pass4/PASS4_INDEPENDENT_RELEASE_AUDIT.md` and `docs/pass4/PASS4_KNOWN_LIMITATIONS.md`).

## Pass 4 limits (see `docs/pass4/PASS4_KNOWN_LIMITATIONS.md` for full detail)

- Web discovery (`POST /api/discovery/jobs`) runs synchronously and returns a terminal job; there is no background queue, cancellation, or progress percentage. Limit is 1-10 businesses per job (UI offers 5 or 10). Provider timeout is 10 s per provider; website fetch timeout is 6 s; candidate audit concurrency is 3.
- A provider failure, malformed provider JSON, timeout or empty first provider falls through to the next provider. `null`/array JSON bodies are rejected with 400. A failing candidate audit becomes `unreachable` and does not fail the whole job.
- Live Serper and SerpApi responses are not verified (no paid keys). DuckDuckGo HTML returned HTTP 403 from this sandbox; the failure was shown honestly, but live free-mode results are not proven end to end.
- No user BYOK storage: provider keys are server environment secrets only (`SERPER_API_KEY`, `SERPAPI_API_KEY`). `/api/providers` returns booleans, `modes`, `key_storage: "server"` and `user_keys_supported: false`, not values. The CLI still keeps its own local provider key configuration for local sweeps.
- No provider balance or credit display.
- Candidates are not leads until saved through `/api/leads/add-manual`; the website is audited again at save time. Blocked or unreachable websites show no score and no findings; missing websites keep the documented canonical score 100.
- The `auditExternal` HTML fix changes live audit defect lists for `/api/sandbox`, `/api/leads/add-manual`, and discovery: HTML-derived evidence findings now appear. Fact-based scores are unchanged. `stale_copyright` now parses all `20xx` years and flags when the maximum year is below 2024.
- The legacy frontend is removed from the delivered product. Retired `/next*`, `/app*` and old legacy `*.html` paths return the branded 404. There is no feature flag to restore an old frontend; rollback is a Worker deployment rollback or restore from `rentasweep-v1.1.2-pass4-final.zip` (pre-removal) or `rentasweep-v1.1.2-pass4.zip` (pre-migration).
- Export files were not re-parsed in Pass 4; unused export code is unchanged since Pass 3 parsed evidence.
- No canonical Master Project Vault file exists in the repository/workspace; project state is recorded in `docs/` and root handoff files.

## Verification limits in this workspace

- No Cloudflare credentials (`CLOUDFLARE_API_TOKEN`, account id). Cloudflare staging and production were not deployed or tested. All Worker results came from local staging using real `worker.js` plus a SQLite D1 shim. `run_worker_first` and redirect behavior on Cloudflare assets edge are not verified.
- No email provider key locally. `/api/auth/signup` returns 503 `EMAIL_NOT_CONFIGURED` for new accounts and `/api/auth/request-code` returns 503 `EMAIL_NOT_CONFIGURED`; OTP delivery, resend, expiry, and magic-link email landing are not verified with a real provider. Mocked provider tests cover signup, OTP, magic link, activation, and a 503 provider failure (`502 EMAIL_SEND_FAILED`). Local browser auth used admin-provisioned codes/magic URLs.
- No WebKit/Safari engine available; no screen reader, Firefox post-change pass, or real iOS/Android device session. Chromium headless was tested after the latest changes (Pass 4 final browser probe 48/48; axe 0 on `/`, Discovery, Connections; 0 overflow 1440/768/390/360).
- No real Windows machine to run `install.ps1`; PowerShell changes are statically reviewed only.
- No real Android Termux device. The TUI has unit tests for compact/Termux profile detection and Linux source install works, but Termux is not verified on hardware.
- No macOS runner to execute the compiled binary workflow. The workflow default tag is `v1.1.2`, but the workflow itself has not run here.
- No live discovery provider keys (Serper/SerpApi). Live provider response parsing is covered with controlled fixtures and tests, not a paid live run. Free DuckDuckGo mode depends on external site availability.
- GitHub Actions workflows are static files here. CI and the manual deploy workflow were not executed on GitHub.
- `/hq` was tested in Chromium on local staging (cloaked anonymous GET and HEAD 404, owner unlock, lock, old admin cookie replay 403) and in Node tests. A manual OWNER walkthrough on Cloudflare staging is still required after deploy.

## Product decisions resolved and remaining notes

- Signup now requires email verification before a session. New accounts are `pending` and cannot authenticate until `/api/auth/verify` succeeds. Real email delivery still needs a configured provider.
- Agency profile access is explicit: FREE gets `403 TIER_LOCKED`; PRO may save Proof Card branding fields and clear a stored `webhook_url`, but cannot set a non-empty webhook or rotate the API key; AGENCY/OWNER have full access.
- Follow-up due flag semantics (pitched at least 3 days ago) differ from the auto-scheduled follow-up date (+2 days, +5 on advance). The UI labels each honestly; the product rule is still a design note.
- Currency-aware branch closed value is not implemented. Closed value adds deal values as entered, without grouping by currency, and the UI says so.

## Accepted technical limits

- CSV and XLSX exports neutralize spreadsheet formulas in text cells: leading `=`, `-`, `@`, tab, and CR are prefixed with `'`, and leading `+` is prefixed unless the value is phone-like (6-20 digits, max 32 chars). Phone numbers keep `+`; JSON keeps raw values. This is a mitigation, not a guarantee for every spreadsheet program or future cell pattern.
- Rate limits are in-memory per Worker isolate; they are not durable across cold starts or regions. `/api/auth/me` has a 60/min per-IP bucket; other auth/admin/sandbox/payment routes share a 10/min bucket; discovery creation is 10/min per IP; request-code is limited per email.
- Browser sessions are HMAC cookies with a token version for global rotation and per-signature revocation rows in `sessions`. There is no per-device session list. Revocation rows expire after 31 days. Legacy two-part cookies remain accepted and can be revoked the same way.
- Signed CLI requests store single-use nonces in `sessions` under `sync:`, `query:`, `dnc:`, and `score:` prefixes with a 7-day cleanup. This bounds replay, but adds one D1 write per signed request. All signed routes require a timestamp and nonce; `/api/leads/sync` keeps its +/-120 s window and the other signed routes allow +/-15 minutes for clock skew.
- Email provider HTTP failures fail closed for signup (`502 EMAIL_SEND_FAILED`), but provider-specific behavior (rate limits, bounce handling, webhook delivery) is not verified with a live account.
- CLI logout removes the local account file only. The paired device remains listed until revoked on the Account page.
- The CLI release on GitHub `v1.0.1` predates the requirements fix. Installers always install required packages, so install still works, but a fresh release from this tree (`v1.1.2`) is needed to remove the workaround and verify new assets.
- `deploy-worker.yml` is manual only (`workflow_dispatch`) and runs tests plus the frontend build before applying schema and deploying. It still needs GitHub secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) and owner approval. Do not add a push trigger without review.
- Production `wrangler.toml` still has a placeholder D1 database id. Source `wrangler.toml` reports `LATEST_VERSION = "1.1.2"`, but live production `/api/health` remains `1.1.0` until an approved deploy.
- Version policy: Worker/app version is `1.1.2`; CLI package version stays `1.0.0`; frontend `package.json` stays private `0.1.0`. Release tags use the app version (`v1.1.2`).
- The canonical public page declares its canonical URL as the site root; individual client-side sections do not have separate canonical URLs.
- Source archive intentionally excludes screenshots, raw verification JSON, local databases, logs, node_modules, and caches. Evidence summaries live in report documents only. Brand assets are limited to the files listed in `docs/design-system/brand_assets.md`. The final archive is `rentasweep-v1.1.2-pass4-final.zip`; its SHA-256 is stored in the matching `.sha256` sidecar, not inside the archive.

## Unimplemented or intentionally absent

- No real outreach sending. Pitch templates are copied by the user.
- No hosted checkout confirmation is simulated. Manual upgrade requests require owner review.
- No branch member invite UI in the new frontend (endpoint exists and is tested).
- No DNC currency-based branch totals.
- No self-update command in the CLI. Update by rerunning the installer.
- No Linux or Windows compiled standalone binary workflow. Source install through Python is the supported path there; macOS binary workflow exists.
