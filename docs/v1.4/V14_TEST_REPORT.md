# V1.4 final test report

Date: 2026-12-23. Worktree: uncommitted V1.4 slice. No production deploy, production secret change, billing change, commit or push was performed.

## 1. Automated regression (final run after verification fixes)

| Suite | Command | Result |
| --- | --- | --- |
| Worker unit | `node tests/test_worker.mjs` | 10 passed, exit 0 |
| HTML audit fixtures | `node tests/test_html_audit.mjs` | 16 passed, exit 0 |
| Worker end to end | `node tests/test_worker_e2e.mjs` | 395 passed, exit 0 |
| Pass 4 discovery | `node tests/test_pass4.mjs` | 51 passed, exit 0 |
| Pass 5 workspace | `node tests/test_pass5.mjs` | 79 passed, exit 0 |
| Remediation | `node tests/test_remediation.mjs` | 40 passed, exit 0 |
| Staging security | `node tests/test_staging_security.mjs` | 39 passed, exit 0 |
| Frontend integration | `node tests/test_frontend_integration.mjs` | 70 passed, exit 0 |
| V1.4 suite | `node tests/test_v14.mjs` | 57 passed, exit 0 |
| Python core | `python3 -m unittest discover -s tests -p 'test_v7_1.py'` | 61 passed, OK |
| CLI/TUI | `python3 -m unittest discover -s client_v7_1/tests -p 'test_rentasweep_tui.py'` | 80 passed, OK |
| Frontend unit | `cd frontend && npm test` | 26 passed, 0 failed |
| Frontend build | `cd frontend && npm run build` | passed, tsc + vite build |
| HQ assets | `python3 tools/build_html_assets.py` | regenerated `cloudflare_app/src/html_assets.js` |
| Installer syntax | `sh -n install.sh` | exit 0 |
| Repo hygiene | Unicode dash scan and `TestRepoSafety` | 0 em/en dash files; runtime `.sqlite`/`.log` evidence moved outside the repo |

The V1.4 suite grew from 55 to 57 checks. The two new checks cover invalid admin provision email rejection and diagnostics notes not claiming unset integrations are configured.

## 2. Browser visual verification

Conditions: local staging server `node tools/dev_server.mjs --port 3000 --db <seeded sqlite>`, `PUBLIC_ORIGIN=http://127.0.0.1:3000`, seeded staging users (`owner`, `pro`, `agency`, `free`, `hold`, `suspended`, `member`), headless Chromium at 1440x900 and 390x844, Playwright load plus 0.9-1.5 s settle. Screenshots and JSON captures were kept outside the repo and are not shipped.

| Screen / tab | Desktop | Mobile | Result |
| --- | --- | --- | --- |
| `/pricing` | checked | checked | 200; plan cards render; 0 horizontal overflow; only expected 401 `/api/auth/me` when signed out |
| `/workspace/discovery` | checked | checked | 200; composer, plan preview, warnings, partitions, job state render; 0 overflow |
| `/workspace/audits` | checked | checked | 200; audit cards and scope note render; 0 overflow |
| `/workspace/leads` | checked | checked | 200; filters, table/card layout, Add lead dialog; 0 overflow |
| `/workspace/account` | checked | checked | 200; usage shows 2 of 1500 after two accepted leads; 0 overflow |
| `/workspace/device` | checked | checked | 200; approval form renders; 0 overflow |
| `/hq` locked and every tab | checked | checked | 200 for OWNER, 404 cloaked for PRO; Overview, Users, Triage, Config, Ops, Jobs, Rules, Diagnostics all render at both widths; 0 body overflow |

Interactions exercised:
- Discovery multi-country/location/niche preview: 2 countries, 2 locations, 2 niches, target scope `per_location_niche`, value 5 returned 4 partitions, ceiling 20, `CUSTOM_NICHE_PHRASE` warning, and the honest "single CLI sweep command cannot express it" message. Empty niche returned 400 `NICHE_EMPTY` in the error banner.
- Discovery run: one partition (`dentist in Dhaka, BD`, target 2, free mode) failed honestly with "All discovery providers failed", partition state failed, provider attempt `duckduckgo error (http_403)`, and the job appeared in Recent runs.
- Leads: Add lead dialog with optional City/Country/Phone/Email; first unique lead charged and created; identical detail set returned "Lead already exists", `duplicate:true`, `charged:false`, usage stayed at 2 of 1500; DNC domain returned 409 and the dialog now shows the specific Do Not Contact message.
- Account: usage stayed 2 of 1500 after the duplicate and DNC attempts.
- HQ: admin unlock; Rules filter (`NO_` returned 5 rules); Diagnostics configured vs verified notes; Config search (`burst` returned 4 inputs), unsaved state, save `PRO_MONTHLY_CAP` 1500 -> 1501 -> 1500 with 200 responses; Triage provision of `not-an-email` rejected inline with `aria-invalid=true`; Ops archive blank reason blocked, archive with reason = 0 active / 1 archived, restore = 1 active / 0 archived, permanent delete mismatch sent no request; Jobs Inspect job showed target, ceiling, partition and error; Users inspector sheet opened.

Defects found during browser verification and fixed:
1. DNC 409 error text was replaced by generic "That already exists" copy. Fixed in `frontend/src/lib/errors.ts`; re-verified in browser.
2. HQ Rules cards showed `vundefined` because rule rows have no per-rule version. Fixed in `cloudflare_app/public/hq.html` to fall back to the registry version; re-verified: `v9.0.0`, no `vundefined`.
3. Diagnostics notes said "An email key is configured" and "Provider key is configured" even when `configured: no`. Fixed in `diagnosticChecks`; re-verified.
4. Admin provision accepted `not-an-email` and created a user. Fixed in `users/provision` with an email format check; re-verified: 400 `INVALID_INPUT` and inline field error, no user created.

Browser checks not done: real Safari/Firefox, real phones/tablets, screen readers, automated accessibility scanner rerun, and the build's own CSS on Cloudflare edge.

## 3. Isolated staging integration (real Worker + D1)

Conditions: `npx wrangler@4.177.0 dev --config wrangler.staging.toml --local --persist-to <outside repo>` on `127.0.0.1:8790`, real workerd runtime and local D1, fresh `schema.sql` applied with `wrangler d1 execute ... --local --file=./schema.sql`. Local-only test secrets were passed on the command line and not saved to the repo. Remote Cloudflare staging was not used because no Cloudflare credentials exist in the workspace.

`schema.sql` applied cleanly on fresh local D1: `usage_ledger`, `devices`, `dnc_list`, `jobs`, `users`, `country_packs` present; `country_packs` includes the new status and archive columns.

`STAGING_URL=http://127.0.0.1:8790 ADMIN_SECRET=<local> SESSION_HMAC_SECRET=<local> node tools/verify_v14_staging.mjs` -> 39 passed, 0 failed.

Covered:
- Auth: admin provision returns user id and sign-in code; signed session cookie verifies; `/api/auth/me` returns OWNER; unauthenticated `/api/usage` is 401.
- HQ: `/api/admin/config` 403 without secret, 200 with secret; `/hq` 404 for signed-in PRO, 200 for OWNER; diagnostics has configured/verified checks and never returns secret values.
- Usage and DNC: PRO starts at 0 of 1500; DNC add works; DNC domain add-manual is 409 `DNC_SUPPRESSED` with no charge; first unique lead charged; duplicate lead `duplicate:true, charged:false`; usage advances exactly once; second tenant is not blocked by the first tenant's DNC entry.
- Tenant isolation: second tenant cannot list, read by id, export, or see jobs of the first tenant.
- Device pairing: start returns user/device code; poll pending; approve by signed-in user; poll approved returns device token; 11th start from one IP is 429; poll still works after start bucket is full.
- Discovery: multi-dimension plan returns 4 partitions and ceiling 8; unknown country rejected; location/country mismatch rejected or warned; free-mode job returns a terminal state; job persisted and listed for owner; another tenant cannot list or read the job by id.
- Packs: upload works; impact works; archive rejects empty reason; archive succeeds and is reversible; restore succeeds; permanent delete without `confirm_slug` returns 400 `CONFIRM_REQUIRED`.

D1 counts after integration plus load runs: `usage_ledger` 19 rows, `leads` 19 rows, `jobs` 6 rows, `devices` 1 row. Ledger accepted rows matched created leads for the exercised paths.

## 4. Performance and reliability (actual measurements)

Conditions: same local `wrangler dev` workerd + local D1 on loopback in a shared cloud VM. This measures the Worker code and local SQLite, not Cloudflare edge or remote D1 latency. Command: `STAGING_URL=http://127.0.0.1:8790 ADMIN_SECRET=<local> SESSION_HMAC_SECRET=<local> node tools/verify_v14_load.mjs`. Result: 13 passed, 0 failed.

| Test | Actual measurement |
| --- | --- |
| 20 concurrent unique add-manual for a FREE user (daily cap 15) | 15 accepted, 5 `QUOTA_EXCEEDED`, 0 other; usage `daily_used=15`; total 916 ms; p50 855 ms, p95 902 ms, max 902 ms |
| Existing lead add after cap reached | 200 `duplicate:true, charged:false` (still dedupes, no charge) |
| New lead add after cap reached | 403 `QUOTA_EXCEEDED` |
| 20 concurrent identical add-manual for a PRO user | 1 created, 19 duplicates, 0 other; usage `monthly_used=1`; total 582 ms; p50 544 ms, p95 578 ms, max 580 ms |
| Unreachable website add-manual (`*.invalid`) | 61 ms, 200; no server error |
| SSRF URL (`http://127.0.0.1:8790/api/admin/config`) | 30 ms, 400 `INVALID_INPUT` "URL is not allowed" |
| Device start bucket from one IP | 10 allowed, 5 returned 429 |
| 130 concurrent device polls from one IP | 120 allowed, 10 returned 429; total 1412 ms; p50 1308 ms, p95 1351 ms |
| Rate-limit window recovery | after 61,048 ms wait, device start returned 200 |
| 160 concurrent mixed read requests (leads, usage, me, jobs) | 160/160 returned 200; total 1920 ms; 83.3 req/s; p50 1500 ms, p95 1899 ms, p99 1901 ms, max 1902 ms |
| 4 concurrent identical discovery jobs (free mode, Dhaka dentist) | all 4 terminal `completed` with 0 candidates and "No businesses were returned" summary; 4 distinct job ids; no lead charge; total request elapsed is in the load log |
| Re-run same discovery plan | fresh job id, terminal `completed`, still no lead charge |

Limits of these measurements: single local process on shared CPU, loopback network, no remote D1 replication or network latency, no CDN, no paid provider keys. Discovery provider timeout/retry code is covered by deterministic mocked tests; live provider timeout and retry were not measured because no Serper/SerpApi keys exist. Free DuckDuckGo returned HTTP 403 from the dev server and zero candidates from workerd in this environment. Real provider latency, quota, and quality remain untested.

## 5. Security and rollback checks

- Tenant isolation verified live on real Worker/D1 for leads list, lead read, export, discovery job list/detail, and per-tenant DNC.
- Auth: signed cookie required for workspace routes; `/api/admin/*` requires admin secret; `/hq` cloaked for PRO.
- Secrets: diagnostics does not return admin or session secret values; test secrets were local-only and not written to repo.
- Export restriction: cross-tenant export did not contain the other tenant's lead.
- SSRF: loopback admin URL rejected in 30 ms.
- Rollback safety: schema changes are additive; fresh local D1 applied cleanly; no data rewrite needed; HQ config save was restored to 1500 and defaults for proposal caps stayed 0/off; pack archive restored to active; delete guard prevented accidental removal.

## 6. Remaining issues: blockers vs limitations

Release blockers before a production release:
1. Remote Cloudflare staging deploy and remote D1 migration have not been run (no credentials). Only local workerd + local D1 was exercised.
2. Real paid discovery providers (Serper/SerpApi) and live DuckDuckGo quality were not verified in this environment.
3. Production country-pack rows were not available, so the UK-to-New-York mismatch root cause is still unproven and pack data needs owner review.
4. Real email delivery and OTP/magic-link flow with a configured provider were not tested; email auth is off in local verification.

Blockers only if the owner enables the proposed caps at release:
5. Legacy CLI quota paths (`/api/score-and-filter` and `consume_quota`) still use atomic counters but do not write `usage_ledger`; monthly and rolling-window caps are not enforced on those paths. With proposal caps off by default, this is a documented limitation. Before turning on FREE burst/monthly or PRO burst or AGENCY fair-use caps, wire those paths to the ledger.

Acceptable documented limitations for this slice:
- Multi-dimension plans run only in the web app; CLI cannot execute plan JSON.
- HQ rules are read-only and versioned in code.
- Discovery runs synchronously inside the request, so large plans are slow.
- Pack upload validates only that a slug exists; no geocoding or semantic country/coordinate validation.
- Audit archetype detection and niche findings are heuristics.
- Real device/OS, Safari/Firefox, and screen-reader testing were not done.

## 7. PASS / FAIL / NOT TESTED

| Area | Status | Evidence |
| --- | --- | --- |
| Automated regression suites | PASS | All Node, Python, frontend unit/build and installer checks exit 0 |
| Browser visual and interaction checks (local staging, desktop + mobile) | PASS | All listed screens/tabs render, 0 body overflow, interactions and fixes verified |
| Isolated staging integration (local workerd + D1) | PASS | 39/39 checks; fresh schema applied; counts match |
| Load, concurrency, rate-limit, window recovery | PASS | 13/13 checks with measured numbers above |
| Tenant isolation and admin/HQ protections | PASS | Live Worker/D1 tenant, secret, cloak and SSRF checks |
| Rollback safety (additive schema, config restore, pack archive/restore) | PASS | Local schema, config, pack checks |
| Remote Cloudflare staging/production deploy and D1 migration | NOT TESTED | No Cloudflare credentials or remote database |
| Live paid providers and provider timeout/retry | NOT TESTED | No Serper/SerpApi keys; DuckDuckGo returned 403 or empty |
| Real email delivery (OTP/magic link) | NOT TESTED | No email provider configured locally |
| Production country-pack semantic validation | NOT TESTED / FAIL (unproven) | Production pack rows unavailable; UK/New York root cause unknown |
| Real phones, Safari/Firefox, screen readers | NOT TESTED | No real-device or screen-reader environment |
| Legacy CLI ledger/caps enforcement | FAIL as designed gap | Documented; blocks enabling proposal caps, acceptable while caps are 0/off |
| Multi-dimension CLI plan execution, HQ rule editing | NOT IMPLEMENTED (documented) | Accepted limitation for this slice |

## 8. Exact verification commands

```sh
# offline regression
node tests/test_worker.mjs
node tests/test_html_audit.mjs
node tests/test_worker_e2e.mjs
node tests/test_pass4.mjs
node tests/test_pass5.mjs
node tests/test_remediation.mjs
node tests/test_staging_security.mjs
node tests/test_frontend_integration.mjs
node tests/test_v14.mjs
python3 -m unittest discover -s tests -p 'test_v7_1.py'
python3 -m unittest discover -s client_v7_1/tests -p 'test_rentasweep_tui.py'
cd frontend && npm test && npm run build && cd ..
python3 tools/build_html_assets.py
sh -n install.sh

# local Worker + D1 staging check (run from cloudflare_app, local-only secrets)
npx --yes wrangler@4.177.0 d1 execute rentasweep-staging --local --persist-to ../<state-dir> --config wrangler.staging.toml --file=./schema.sql
npx --yes wrangler@4.177.0 dev --config wrangler.staging.toml --port 8790 --ip 127.0.0.1 --local --persist-to ../<state-dir> --var SESSION_HMAC_SECRET:<local> --var ADMIN_SECRET:<local> --var PUBLIC_ORIGIN:http://127.0.0.1:8790 --var EMAIL_AUTH_ENABLED:false --var PAYMENTS_ENABLED:true --var PUBLIC_SIGNUP_ENABLED:true
# from repo root in a second shell
STAGING_URL=http://127.0.0.1:8790 ADMIN_SECRET=<local> SESSION_HMAC_SECRET=<local> node tools/verify_v14_staging.mjs
STAGING_URL=http://127.0.0.1:8790 ADMIN_SECRET=<local> SESSION_HMAC_SECRET=<local> node tools/verify_v14_load.mjs
```
