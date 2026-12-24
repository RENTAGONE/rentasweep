# V1.7 provider status and vendor inventory

Date: 2026-12-23
Rule: configured is not verified. Verified requires a real successful request from the deployed environment, recorded with date and evidence. No provider was marked verified in this work.

## Service and subprocessor inventory

| Provider | Role | Integration point | Configuration name | Status in this work | Notes |
| --- | --- | --- | --- | --- | --- |
| Cloudflare Workers | Application hosting and edge | `cloudflare_app/wrangler*.toml` | account credentials | Local dev server and node:sqlite only | Remote staging blocked; no deploy |
| Cloudflare D1 | Primary database | binding `DB` | D1 database id | Local SQLite shim only | Remote staging blocked; backups outside Worker control |
| Cloudflare static assets | Site and workspace assets | binding `ASSETS` | deployment config | Local dev server serves `cloudflare_app/public` | Asset hashes changed in V1.7 |
| Serper | Discovery search results | worker `runDiscoveryWaterfall` | `SERPER_API_KEY` server secret | NOT CONFIGURED, NOT TESTED | Providers tab shows configured and verified separately |
| SerpApi | Discovery fallback or user key | worker and CLI | `SERPAPI_API_KEY` server secret; per-run CLI key | NOT CONFIGURED, NOT TESTED | CLI key never stored or printed |
| DuckDuckGo | Free discovery fallback | worker and CLI | none | NOT TESTED; earlier attempt returned HTTP 403 | Do not claim operational; Providers tab shows last stored error |
| Resend | Sign-in OTP and magic link email | worker auth handlers | `RESEND_API_KEY` | NOT CONFIGURED, NOT TESTED | Failure path returns 502 `EMAIL_SEND_FAILED` and event |
| Brevo | Alternate email provider | worker auth handlers | `BREVO_API_KEY` | NOT CONFIGURED, NOT TESTED | No real message received |
| LemonSqueezy | Optional payment webhook | `/api/webhooks/lemonsqueezy` | `LS_WEBHOOK_SECRET` | Signature tests only | No live billing test |
| Manual payment rails | bKash, Nagad, USDT, Payoneer labels | runtime config values | owner-managed values | Config display tested | No live payment approval test; not a subprocessor until configured |
| Discord webhook | Optional ops notice | worker `DISCORD_WEBHOOK` | optional env | Not configured | Optional |
| Google Fonts | Font loading on Proof Card pages only | `/p/:id` HTML | none | Observed in source | Sends visitor IP to Google; legal notice and owner decision needed |

Not in the product: no analytics provider, error monitoring vendor, geocoding API, enrichment vendor or advertising cookie is wired.

## Provider summary endpoint and tab

`GET /api/admin/providers` returns `providers` and `checks`.

- Each provider row includes id, label, configured state, `verified` boolean (false unless evidence is recorded), diagnostic check status and recent attempt counts from stored discovery job attempts (`ok`, `empty`, `errors`, `skipped`, last error and time).
- `adminProviderSummary` uses environment presence and stored job attempts, never a live call. Diagnostics never spends provider credits.
- HQ Providers tab shows Serper, SerpApi and DuckDuckGo rows plus diagnostic checks. On the local fixture it showed Serper and SerpApi as not configured, DuckDuckGo as free fallback not verified, and a stored 403 error for DuckDuckGo.
- `GET /api/admin/diagnostics` keeps configured and verified separate and masks secrets.

## Failure behaviour

- Provider timeout uses a 10 second abort in the worker.
- All providers failing yields a failed job; some partitions failing yields partial.
- No fallback switches provider mode when cost or data rights would change without being requested by the plan mode.
- Zero results ends as completed with explanatory summary, not fabricated leads.
- Email provider failure produces 502 `EMAIL_SEND_FAILED` with an `email_send_failed` event; failed sends count against the 3-per-15-minute request-code limit.

## What verification still requires

| Provider | Required action | Tool or check |
| --- | --- | --- |
| Serper or SerpApi | Owner supplies key and spend cap for staging; confirm terms allow the use and storage model | `tools/benchmark_scraping.mjs --live` and plan jobs on staging |
| DuckDuckGo | Confirm operational status from staging; do not rely on it while 403 persists | Discovery plan job with fallback; record status code |
| Resend or Brevo | Owner supplies key and verified sender; real inbox test | `tools/verify_email_live.mjs` |
| LemonSqueezy | Only if owner enables it; signed webhook test | Existing webhook tests plus staging event check |
| Cloudflare staging | Account or deploy key, Worker name and D1 id | `tools/verify_v17_staging.mjs`, `tools/verify_v14_staging.mjs`, `tools/verify_v14_load.mjs` |

No pricing, quota or SLA claim should be published from this document.

## Completion update (2026-12-23)

BYOK keys for Serper and SerpApi are encrypted with AES-GCM using the server secret, listed masked and removable. User keys are tried before environment keys. DataForSEO remains evaluated and intentionally not connected in Phase 1. Live provider and DataForSEO verification is blocked by missing keys and owner approval.
