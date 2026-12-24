# V1.7 current state and requirements reconciliation

Date: 2026-12-23
Directive: V1.7.0 master Phase 1 completion directive (vt.md)
Repository folder: `/workspace/chats/5e57152988fded2a0f00c4c5/repo`
Branch label: `freebuff/5e57152988fded2a0f00c4c5`
Source state: base import `b9b455a` plus uncommitted worktree changes
Owner rule applied: no production deploy, no secret changes, no billing changes, no commercial quota changes, no commit or push.

## 1. Source hierarchy used

1. Owner directive V1.7.0 (vt.md, captured in the V1.7 working brief and handoff).
2. Actual repository and reproducible local behaviour.
3. V1.4 final verification report and handoff in `docs/v1.4/`.
4. V1.4 master specification ZIP, V1.5 legal and market ZIP, RS-R01 to RS-R16 research files under workspace `_v14/`.
5. Prior Pass 5 report in `docs/pass5/`.

## 2. Architecture

- Cloudflare Worker: `cloudflare_app/src/worker.js` (single file, D1 binding `DB`, static assets binding `ASSETS`).
- Database: Cloudflare D1 schema in `cloudflare_app/schema.sql`. Tables include the earlier schema plus `saved_locations`, `user_provider_keys`, `taxonomy_items` and `taxonomy_revisions` added for Phase 1 audit items. `usage_ledger` remains the idempotent audit trail; the guarded `users` daily and monthly counters are the single shared quota authority.
- Web frontend: React 18 and Vite in `frontend/`, built into `cloudflare_app/public/` (site bundle at `/` and workspace bundle at `/workspace`).
- Owner HQ: `cloudflare_app/public/hq.html`, also embedded in `cloudflare_app/src/html_assets.js` via `tools/build_html_assets.py`.
- Audit engine: `cloudflare_app/src/audit_engine.js`, rules version 9.0.0, exports `INDUSTRY_KEYWORDS`.
- CLI: `client_v7_1/rentasweep_tui/` (new TUI CLI, entry `rentasweep_cli.py`) and legacy `client_v7_1/main.py` plus `auth_gatekeeper.py`.
- Local harnesses and release tools: `tests/lib/d1_sqlite.mjs`, `tools/dev_server.mjs`, `tools/seed_staging.mjs`, `tools/verify_v14_staging.mjs`, `tools/verify_v14_load.mjs`, `tools/verify_v17_staging.mjs`, `tools/verify_email_live.mjs`, `tools/benchmark_scraping.mjs`.

## 3. Public and authenticated routes

Public React routes: `/`, `/product`, `/how-it-works`, `/pricing`, `/docs`, `/changelog`, `/status`, `/privacy`, `/terms`, `/refund` (new), `/cookies` (new), `/offline`, `/500`, `/login`, `/signup`, `/verify`, `/device`, `/workspace/device`, `/logout`.
Workspace: `/workspace` and `/workspace/*` with modules overview, discovery, leads, leads/:id, audits, proof-cards, tools, connections, agency, billing, account, settings.
Other: `/hq`, `/hq.html`, `/admin` (redirect to `/hq`), `/p/:id` proof cards, `/install.sh`, `/install.ps1`, `/robots.txt`, `/sitemap.xml`, `/api/*`. Sitemap includes `/refund` and `/cookies`.

## 4. API inventory (Worker)

Health and config: `/api/health`, `/api/config`.
Auth: `/api/auth/request-code`, signup, verify, logout, me, profile, device start/approve/poll/revoke. Request-code failure from email provider returns 502 `EMAIL_SEND_FAILED` with an `email_send_failed` event; rate limit 3 requests per email per 15 minutes.
Legacy signed session: `POST /` and `POST /api/session` with actions session, billing, register, status, consume_quota, submit_payment. Root POST now reaches the API dispatcher. `consume_quota` verifies HMAC when `signature` is present, enforces a 15 minute timestamp window, limits to 30 calls per minute per IP, and optionally rejects unsigned calls when `ENFORCE_LEGACY_CONSUME_SIGNATURE=true`.
Discovery: `/api/discovery/plan`, `/api/discovery/jobs`, `/api/discovery/jobs/:id`, `/api/discovery/jobs/:id/{run,pause,resume,cancel,retry}`, `/api/usage`, `/api/providers`. Job list and detail accept a valid session cookie or a signed query (`email`, `timestamp`, `nonce`, `signature`); replay and unsigned requests are rejected. Job actions accept a browser session or a signed CLI body with `dncUser`.
Geo and saved locations: `POST /api/geo/resolve`, `GET/POST /api/saved-locations`, `POST /api/saved-locations/delete`.
Provider keys: `GET/POST /api/providers/keys`, `POST /api/providers/keys/delete`.
Leads: `/api/leads`, `/api/leads/:id`, add-manual, sync, ingest, bulk, status, delete, export, audit, pitch, hunt-owner, push-webhook, test-webhook.
Audit: `/api/audit-rules`, `/api/leads/audit`, `/api/sandbox`.
DNC: GET/POST `/api/dnc`, `/api/dnc/delete`.
Score gate: `/api/score-and-filter`.
Billing: `/api/payments/submit`, `/api/webhooks/lemonsqueezy`, `/api/upgrades/request`, `/api/upgrades/mine`.
Agency and branches: `/api/agency/profile`, `/api/branches/mint`, members, summary, `/api/referrals`.
Proof cards: `/p/:id`.
Admin (HQ, admin secret header or signed admin session plus OWNER console gate):
- Existing: users, provision, suspend, packs, packs/archive, packs/restore, packs/delete, impact, jobs, job detail, rules, diagnostics, reports, config, overview, unlock, lock, triage, payments, upgrade-requests, branches, broadcast, qa/cleanup, devices/kick, users/rotate, users/rotate-sessions, users/kick-device, devices/reset, keys/mint, keys/revoke.
- New V1.7: `usage` and `usage/reconcile` GET, `usage/adjust` POST, `devices` GET, `providers` GET, `taxonomy` GET, `taxonomy/history`, `taxonomy/transition`, `taxonomy/impact`, `taxonomy/rollback`, `billing` GET, `security` GET, `data-ops/summary` GET, `data-ops/purge-expired` POST, `data-ops/export-user` POST, `data-ops/delete-user` POST, `packs/activate` POST. Rules GET also returns `edit_mode: read_only_fallback` and the Part 6.9 assessment.
- Config GET returns `schema` rows with key, type, default, allowed, category, label, requires_redeploy, safe_in_staging and owner_approval. Config POST accepts a map or `{ config: map }`, validates ranges and returns 400 `INVALID_INPUT` on failure.
- Pack upload validates the payload first (400 `INVALID_INPUT` with details, nothing saved) and saves valid packs as `status='draft'`. `packs/activate` validates and activates. Pack list shows status, coverage_state and ISO.

## 5. CLI inventory

New TUI CLI (`rentasweep`): login, status, logout, sweep, discover (alias of sweep), plan, packs, config (`--set KEY VALUE` with allowlist and no secret read or write), jobs (`--id`, `--limit`), audits (`--url`, connect-only; demo output clearly labelled sample), sync, leads, dnc list/add, export csv/xlsx/json, doctor, diagnostics (alias of doctor), version, interactive home. Global flags: `--api`, `--account`, `--hmac-secret`, `--serp-key`, `--json`, `--compact`, `--wide`, `--demo`, `--yes`, `--plain`, `--quiet`, `--verbose`, `--no-input`. Server discovery uses `--server` with structured country, location, niche, target, scope and search-mode flags plus `--queue`. Jobs supports `--action run|pause|resume|cancel|retry|inspect`, `--partition` and `--max-units`. Export supports csv, xlsx, json and jsonl. Errors use a stable envelope with message, exit_code, retry_after and details.
DemoApi adds `/api/discovery/jobs` with detail and `/api/sandbox`, returning `live:false, sample:true`.
Legacy CLI (`main.py`): positional login/sweep/doctor/version plus many flags; still present for backward compatibility. `auth_gatekeeper.consume_quota` signs the payload when a session HMAC secret is configured.

## 6. HQ tabs

All 15 tabs: Overview, Users, Triage, Config, Ops, Jobs, Rules, Diagnostics, Devices, Providers, Taxonomy, Usage, Billing, Security, Data.

- Devices: active, revoked, pending codes, revoked session markers; kick device with audit event.
- Providers: Serper, SerpApi, DuckDuckGo configured-vs-verified status and stored attempt counts; diagnostics checks.
- Taxonomy: read-only audit-industry taxonomy with rules and keywords, version and lifecycle metadata.
- Usage: reconciliation totals, per-user rows, matched and mismatch counts, manual adjustment form (quantity, reason, optional request id) with audit event.
- Billing: price labels, manual rails, payments and upgrade requests from D1. No live billing action.
- Security: failed admin auth count, admin events, suspended users, device counts, audit event feed; read-only.
- Data: table row counts, cleanup candidates, retention notes, purge expired rows, export account bundle and delete account data with safeguards.
- Config rows show defaults, allowed range and owner approval metadata.
- Ops pack upload shows draft status, coverage state and an Activate button; archive still needs a reason.
- Rules remain read-only with version, applies_to, status, evidence_required, editable:false and lifecycle.

## 7. Provider inventory

- Discovery: Serper (paid, server key), SerpApi (paid, server key), DuckDuckGo (free fallback). Configured is reported separately from verified. No live request was made in this work; DuckDuckGo previously returned HTTP 403.
- Email: Resend or Brevo via server key. Not configured and not tested live. Failure now produces a clear 502 and event.
- Payments: manual rails plus optional LemonSqueezy webhook. No live billing test.
- Client discovery: user-supplied SerpApi key or free DuckDuckGo through the CLI. Keys are never stored or printed.

## 8. Country packs and taxonomy

Active packs come from D1 (`country_packs`). Draft and archived packs are excluded from active pack lists. Bundled client pack stub stays remote-only and empty (enforced by tests). Pack `country_code` values in current seeds are dial codes (for example `+44`, `+880`), not ISO codes; ISO comes from pack name, country field, explicit ISO field or known slug token. Production pack content and priority-market presence are not reachable from this workspace and remain unverified.

## 9. Test inventory at completion

Worker 10, HTML audit 16, Worker E2E 395, Pass 4 51, Pass 5 79, Remediation 40, Staging security 39, Frontend integration 72, V1.4 66, V1.7 68, Python core 61, TUI 88, frontend unit 26, frontend build exit 0, installer syntax exit 0, benchmark mock 21/21, local dev-server staging script 45/45, browser walkthrough 51/51 with 0 page errors. Details in `V17_TEST_REPORT.md`.

## 10. V1.4 features preserved

V1.4 discovery plan preview and v1 partition jobs, audit engine v9, DNC enforcement, usage ledger for manual lead acceptance, atomic guarded quota, HQ pack archive and restore, owner lockdown, device pairing, HMAC legacy paths, error copy fixes, HQ rule version fix, diagnostics wording, provision email validation, sanitized exports and existing CLI commands.

## 11. Issues found in reconciliation and their final state

- Legacy CLI `/api/score-and-filter` and `consume_quota` moved counters without writing `usage_ledger`: fixed and tested.
- UK selection with a New York location passed server plan validation: fixed with active-pack zone guard and tested.
- Legacy `consume_quota` unreachable on `POST /` and `/api/session`: fixed and tested.
- Returning signed-in users saw the marketing page at `/`: fixed and tested desktop and mobile.
- CLI could not read or run a multi-location or multi-niche plan file: added `plan` and tested.
- Legacy `consume_quota` accepted unsigned calls silently: signature verification, replay window, rate limit and optional strict mode added; default backward compatible by decision.
- Usage counters and ledger could drift with no owner tool: reconciliation endpoint, baseline-aware adjustment, idempotency and audit event added.
- HQ lacked device, provider, taxonomy, usage, billing, security and data operations views: all added and browser-checked.
- Pack upload accepted any slug and activated immediately: validation, draft, coverage state and explicit activation added.
- Data subject export and deletion had no owner workflow: export and guarded delete plus runbook added.
- Public footer lacked refund and cookie summaries: `/refund` and `/cookies` added and tested.

## 12. Remaining Phase 1 blockers (external)

1. Remote Cloudflare staging deploy and D1 migration not run (no credentials or D1 id).
2. Live discovery provider test not run (no Serper or SerpApi key; DuckDuckGo 403).
3. Real email delivery and OTP or magic link flow on staging not tested (no email key or inbox).
4. Production country-pack data not reviewed; automated mismatch guard exists but production accuracy is unproven.
5. Phase 1 legal drafts not reviewed by counsel and full policies not published; owner placeholders open.
6. Live scraping benchmark and geographic and niche accuracy sample not run.
7. TRWW test accounts, invitations and feedback channel not created.
8. Remote staging load and recovery numbers not measured; only V1.4 local load figures exist.

## 13. Documented limitations and owner decisions

- HQ rule editing, taxonomy editing, queued discovery pause/resume/cancel/selective retry, one quota authority, geocoder and full taxonomy expansion are Phase 1.1 backlog. Not started.
- Proposed commercial quotas (FREE 300 per month, burst 15 per 12 hours, PRO 3000, AGENCY 200 fair use) remain off. `FREE_MONTHLY_CAP=0`, `FREE_BURST_LIMIT=0`, `PRO_BURST_LIMIT=0`, `AGENCY_FAIR_USE_CAP=0`.
- Owner must approve staging access, provider spend, email sender, legal details and review, pack corrections, tester invitations, any production deploy, and any commit or push.


## Completion update (2026-12-23)

Scope classification correction: all 15 audit items are Phase 1 requirements. They are not moved to Phase 1.1 because a part was unfinished. Only the Part 20 expansion list stays in `V17_PHASE_1_1_BACKLOG.md`. Microgrid tiling is a documented Phase 1.1 strategy item inside the Phase 1 geocoder requirement; the Phase 1 geocoder itself is implemented locally.

Final-source results and evidence are in `V17_PHASE_1_COMPLETION_REPORT.md` and `release/v1.7/evidence/`. Node suites total 872 passed, TUI 88 passed, frontend unit 26 passed, safety and ASCII 61 passed, local staging verify 45 passed, browser checks 51 plus 15 passed, and local SQLite backup and restore passed.

Honest verdict: Phase 1 local implementation is complete; release status is PARTIAL / NOT RELEASED because remote staging and D1, live providers, live email, production pack review, legal counsel, TRWW accounts and real device accessibility checks remain external gates.
