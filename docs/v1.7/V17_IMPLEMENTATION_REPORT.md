# V1.7 implementation report

Date: 2026-12-23
Scope: full V1.7 Phase 1 completion worktree on branch label `freebuff/5e57152988fded2a0f00c4c5`. No commit, push, deploy, secret change, billing change or commercial quota change.
Status: engineering scope verified locally. Release verdict: **READY WITH OWNER BLOCKERS** (see `V17_MASTER_HANDOFF.md`).

## Slice 1: reconciliation fixes

1. Legacy CLI usage ledger parity in `cloudflare_app/src/worker.js`.
   - `/api/score-and-filter` records one `usage_ledger` row per unique payable lead before `bumpUsage`, key `score_accept:<user_id>:<sha256(lead identity)[:32]>`. Resubmitting the same lead charges 0; response `counts.charged` shows actual charge.
   - `consume_quota` records key `legacy_consume:<user_id>:<sha256(request_id)[:32]>`; replay charges 0. Legacy Python client sends `request_id`.
   - Root `POST /` reaches `handleApi`; `/api/session` action dispatch no longer forces every POST into `handleSession`.
2. Country and location mismatch guard before provider work.
   - `discoveryPackCountry` derives ISO alpha-2 from pack country, name, explicit ISO or known slug token; dial-code `country_code` is not ISO.
   - `discoveryPackLocationError` indexes zone names and aliases from active packs for the account and returns 400 `LOCATION_COUNTRY_MISMATCH` when a location belongs to a different country pack. Runs in plan preview, v1 job creation and legacy job creation. Archived and draft packs are excluded.
3. Returning-user routing at `/`.
   - `SiteApp.tsx` redirects a signed-in visitor from `/` to `/workspace/overview`; anonymous visitors stay on the landing page.
4. CLI plan-file execution.
   - `rentasweep plan --file plan.json [--dry-run] [--json] [--yes]` accepts raw v1 or normalized plans, validates scopes (`job_total_unique`, `per_location`, `per_niche`, `per_location_niche`), target 1 to 1000 and 12-partition cap, resolves locations through unlocked packs, saved places or coordinates, allocates batch sizes and caps a scan at 100 leads. Partial results are reported on failure.

## Slice 2: Phase 1 completion features

### Worker (`cloudflare_app/src/worker.js`, `audit_engine.js`)

- Runtime config: `RUNTIME_INT_LIMITS`, `RUNTIME_KEY_META`, `coerceRuntimeValue` with reason `"range"`; config GET returns `schema` metadata; config POST error messages include range and key.
- Admin events: `logAdminEvent` auto-adds `request_id` and `result`; sensitive actions write events (devices/kick, users/kick-device, users/rotate-sessions, users/suspend, devices/reset, keys/mint, keys/revoke, pack activate/archive/restore/delete, usage adjust, data ops).
- Packs: `allPacks` excludes draft and archived; `validatePackInput` checks slug, name, country or ISO, zones and coordinates; upload saves `status='draft'` and returns 400 `INVALID_INPUT` with details without saving on failure; `packs/activate` validates then activates; pack list returns status, archived metadata, coverage_state and ISO.
- Usage: helpers `monthStartIso`, `dayStartIso`, `ledgerTotals`, `usageReconcileFor`, `adminProviderSummary`. Reconciliation compares admission counters (`daily_used`, `monthly_used`) with ledger sums excluding `admin_adjustment`. The latest adjustment row stores a baseline snapshot (`counter_daily`, `counter_monthly`, `ledger_daily`, `ledger_monthly`, `at`) in its meta; expected counter equals baseline counter plus post-baseline ledger activity; daily baseline applies only on the same UTC day. `usage/adjust` validates non-zero whole quantity between -1000000 and 1000000 and reason of at least 3 characters, writes one `admin_adjustment` row with idempotency key `admin_adjust:<user_id>:<sha256(request_id or random)[:32]>`, clamps counters at zero, stores the baseline, returns `duplicate:true` on repeat and writes an `admin_usage_adjust` event. Adjustment rows are excluded from all consumption sum queries.
- New admin endpoints: `usage`, `usage/reconcile`, `usage/adjust`, `devices`, `providers`, `taxonomy`, `billing`, `security`, `data-ops/summary`, `data-ops/purge-expired`, `data-ops/export-user`, `data-ops/delete-user`.
- Data operations: summary counts 14 tables, cleanup candidates and retention notes; purge removes expired or used auth tokens, expired device codes, revoked session markers older than 31 days and old nonces; export returns active D1 rows in a bundle with `api_key_hash` removed and device hashes truncated, logs an event; delete requires matching `confirm_email` and a reason, refuses OWNER (403 `OWNER_PROTECTED`) and a branch owner with other members (409 `BRANCH_HAS_MEMBERS`), deletes active D1 rows across related tables and logs an event with scope note.
- Discovery job list and detail use `sessionOrSignedQueryUser`: session cookie or signed query with timestamp freshness and replay protection.
- Request-code email failure: provider failure returns 502 `EMAIL_SEND_FAILED` and writes `email_send_failed`; rate limit 3 requests per email per 15 minutes including failed sends.
- Legacy `consume_quota`: 30 calls per minute per IP, HMAC verification when signature present, 15 minute timestamp window, optional strict mode `ENFORCE_LEGACY_CONSUME_SIGNATURE=true`.
- Public routes: `/refund` and `/cookies` added to `PUBLIC_APP_ROUTES` and sitemap.
- Taxonomy endpoint uses `INDUSTRY_KEYWORDS` exported from `audit_engine.js`; read-only with version and lifecycle.
- Providers summary separates configured, verified false, diagnostic check and stored attempt counts from the events and jobs tables.

### Owner HQ (`cloudflare_app/public/hq.html`, `src/html_assets.js`)

- New tabs and views: Devices (e), Providers (f), Taxonomy (y), Usage (q), Billing (b), Security (s), Data (x).
- Config rows show defaults, allowed ranges and owner approval metadata.
- Ops shows pack draft status and coverage state, adds an Activate button and upload validation toast.
- Usage tab shows totals, matched and mismatch counts, per-user rows and an adjust form.
- Data tab offers summary, purge, export and delete with confirmation dialogs and clear backup limitations.
- `python3 tools/build_html_assets.py` regenerated embedded HQ assets; existing HQ checks remain green.

### CLI (`client_v7_1/rentasweep_tui/`, `auth_gatekeeper.py`)

- Commands added: `discover` (alias of sweep), `packs`, `config` (`--set KEY VALUE`, allowlist `min_rating`, `min_reviews`, `page_limit`, `pages_per_query`, `target_quota`, `backend_url`; secrets never printed or set), `jobs` (`--id`, `--limit`), `audits` (`--url`, connect-only, demo output labelled sample), `diagnostics` (alias of doctor), `version`.
- Signed query helpers in `ingest.py` for `/api/discovery/jobs` list and detail; DemoApi serves `/api/discovery/jobs` with detail and `/api/sandbox` returning `live:false, sample:true`.
- `auth_gatekeeper.consume_quota` signs the body when a session HMAC secret is configured (`session_hmac_secret`, `RENTAGONE_HMAC_SECRET` or `RENTASWEEP_HMAC_SECRET`).

### Frontend (`frontend/src/features/site/`)

- `content.ts` adds `REFUND` and `COOKIES` summaries; `SiteApp.tsx` routes `/refund` and `/cookies` with titles; `SiteShell.tsx` adds footer links.
- Rebuilt bundles: `site-CfGwV_D8.js`, `workspace-CWdzk1lv.js`, `app-BpSu6AD7.js`, `app-0rkP0KUC.css`.

### Legal handoff (`docs/v1.7/legal/`)

- 14 ASCII drafts: README, Privacy Policy, Terms of Service, Acceptable Use and DNC, Cookie Notice, Refund and Cancellation, DPA template, Subprocessor Register, Retention Schedule, Data Subject Rights Procedure, Breach Response Procedure, Proof Card Public Notice, Contact and Support, Sources and Research Notes.
- Facts reconciled from source: cookies `rs_session` and `rs_admin_session`; local storage keys `rs_theme`, `rs_saved_views`, `rs_default_country`, `rs_onboarding_dismissed` and legacy `rs_email` in `ui.js`; Proof Card Google Fonts requests; view counter; service worker cache list; export and delete scope; DNC per-account scope.
- Owner placeholders use `[OWNER TO SUPPLY: ...]` and `[OWNER TO CONFIRM: ...]`. No entity, address, DPO or vendor is invented. Not reviewed by counsel; not published as full policies. Existing short `/privacy`, `/terms`, `/refund`, `/cookies` pages are customer summaries.

### Tools

- `tools/benchmark_scraping.mjs`: 21 scenarios S01 to S21 covering 11 markets (GB, US, CA, AU, BD, AE, SA, SG, DE, NL, IE), multi-location and multi-niche S20 and custom coordinates S21. `--mock` validates request bodies through `__test.normalizeDiscoveryPlan`; `--live` is gated by `BENCHMARK_ALLOW_LIVE=1`, staging or localhost `STAGING_URL`, `BENCHMARK_COOKIE` with a PRO or higher test session, configured provider and 6.5 second pacing; report keeps `cost: not_measured`.
- `tools/verify_email_live.mjs`: gated by `EMAIL_TEST_ALLOW_LIVE=1`, staging or localhost, `EMAIL_TEST_ADDRESS` and one of `EMAIL_TEST_OTP` or `EMAIL_TEST_MAGIC`; sends three sign-in emails in total to cover rate limit, checks verify, invalid rejection, replay rejection and logout; never prints secrets or codes.
- `tools/verify_v17_staging.mjs`: 45 checks against a running Worker with real D1 or local dev server; creates unique test accounts and temporary guard packs and cleans them up; refuses hosts that do not contain staging unless local or explicit override.
- `tools/verify_v14_staging.mjs`: pack payload now includes country, and cleanup deletes the test pack with typed confirmation.
- `tools/dev_server.mjs`: public app paths include `/refund` and `/cookies` so local walkthroughs serve them through the Worker.

### Tests and evidence

- `tests/test_v17.mjs` added with 68 checks.
- `tests/test_frontend_integration.mjs` updated to 72 checks.
- TUI tests updated to 88 tests.
- Evidence outside repository in `release/v1.7/evidence/` including local staging script JSON, browser walkthrough JSON and 24 screenshots.

## Preserved behaviour

Authentication, signed cookies, device approval, OWNER HQ authorization and cloaking, tenant isolation, CSRF, DNC checks, SSRF guards, audit engine v9, V1.4 discovery plan and jobs, quota guards, proposed caps off by default, existing CLI commands and flags, pack archive and restore, installer scripts.

## Not done and deliberately excluded

Remote staging and D1 deployment, live provider run, real email delivery, production pack review, legal review and publication, remote load measurement, real devices and other browsers, screen reader audit, HQ rule editing, taxonomy editing, queued discovery, single quota authority, geocoder, tester invitations, commercial cap approval. These are external blockers or Phase 1.1 backlog and are recorded in `V17_OWNER_APPROVALS.md`, `V17_PHASE_1_1_BACKLOG.md` and `V17_MASTER_HANDOFF.md`.
