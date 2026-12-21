# Pass 4 Provider and Connections Report

Date: 2026-12-20.

## 1. Provider strategy (preserved, not replaced)

| Priority | Provider | Role | Server key | CLI key |
| --- | --- | --- | --- | --- |
| 1 | Serper | Primary paid discovery (`https://google.serper.dev/maps`) | `SERPER_API_KEY` Worker secret | `--serp-key` / local config |
| 2 | SerpApi | Secondary / fallback paid discovery (`https://serpapi.com/search.json`, `engine=google_maps`) | `SERPAPI_API_KEY` Worker secret | `--serp-key` / local config |
| 3 | DuckDuckGo | Free fallback (`https://html.duckduckgo.com/html/` in the Worker; `client_v7_1/ddgs.py` / zero-cost provider in the CLI) | No key | No key |

No provider was added. Modes are `api`, `hybrid`, `free` in both CLI and Worker discovery. The Worker `hybrid` mode tries Serper, then SerpApi, then DuckDuckGo; the CLI `hybrid` mode uses paid providers for Maps and the zero-cost provider for organic verification, as implemented in `client_v7_1/providers/__init__.py`.

## 2. Worker orchestration behavior

- `runDiscoveryWaterfall` records every attempt: `{provider, status: "ok"|"empty"|"error"|"skipped", results?, reason?, error?}`.
- A provider with a missing key is `skipped (not_configured)`. A non-2xx response is `error (http_<status>)`. A timeout is `timeout`; other fetch failures are `network_error`.
- The first provider that returns places is `provider_used`. The job stores the attempt list so a paid failure cannot be reported as success.
- `mode=api` with no server key returns `503 PROVIDER_NOT_CONFIGURED` before a job is created. `mode=hybrid` and `mode=free` work without paid keys and use DuckDuckGo only.
- Provider requests use a 10 s timeout. Provider response bodies and keys are never returned to the client.
- Discovery creation is limited to 10 runs/minute/IP to reduce accidental repeated paid searches from retries. The UI disables the submit button while a run is in flight.

## 3. Results normalization and truth

- Serper Maps fields: `title`/`name`, `address`, `rating`, `ratingCount`/`reviews`, `phoneNumber`/`phone`, `website`/`link`, `placeId`/`place_id`, `category`/`type`.
- SerpApi fields: `local_results[]` with `title`/`name`, `address`, `rating`, `reviews`/`rating_count`, `phone`, `website`, `place_id`/`data_id`, `type`/`category`.
- DuckDuckGo: parses `result__a` links from the HTML response and decodes `uddg` redirect links. Only `http`/`https` links are kept.
- Candidate `source_provider` records the provider that returned each place.
- Audit status is honest: `audited`, `no_website`, `blocked`, `unreachable`. Blocked and unreachable websites have `friction_score: null` and no findings.

## 4. Connections / credential security

- `GET /api/providers` is session-authenticated. It returns only `configured` booleans, priority, mode list, and `key_storage: "server"`, `user_keys_supported: false`.
- Test `provider status reports configured booleans without key values` checks that the full response text contains neither test key value.
- The workspace `/connections` page shows the waterfall, configured state, server setup secret names, and cost notes. It has no key input fields. Test and browser probe verify this.
- Provider keys are never placed in `localStorage`, `sessionStorage`, public runtime config, frontend bundles, or API responses.
- BYOK per-user storage is not implemented. The safe boundary is explicit: server environment secrets for web discovery; the CLI keeps its own local key configuration for local sweeps. No plaintext credential table was created.
- Provider balances/credits are not shown because the integration does not receive reliable account balance data.

## 5. Verification evidence

| Check | Result | Status |
| --- | --- | --- |
| `tests/test_pass4.mjs` Serper query + normalization | Query `dentist in Banani, Bangladesh`; candidate fields normalized | PASS (mocked provider) |
| Serper HTTP 500 -> SerpApi fallback | `provider_used: serpapi`; Serper attempt error recorded | PASS (mocked) |
| Serper 503 + SerpApi 502 -> DuckDuckGo (hybrid) | `provider_used: duckduckgo`; paid errors recorded; DDG link decoded | PASS (mocked) |
| `api` mode all providers fail | `job.status: failed`, `error_summary`, no candidates | PASS (mocked) |
| Hybrid with no keys | paid attempts `skipped (not_configured)`, DuckDuckGo used | PASS (mocked) |
| `GET /api/providers` secret redaction | No key values in response; configured booleans correct | PASS |
| Browser `/workspace/connections` | Waterfall table, boundary banner, no key inputs, axe 0, no overflow 360-1440 | PASS (local staging) |
| Real local DuckDuckGo attempt from browser | `duckduckgo error (http_403)` recorded; job Failed with honest message | PASS for honest error handling; live free results NOT-VERIFIED |
| Live Serper/SerpApi run | No paid keys in workspace; no live call | NOT-VERIFIED |

## 6. Limits

- Paid provider live calls, quota errors, key rotation and provider response changes are not verified against the real services.
- DuckDuckGo HTML returned HTTP 403 to this sandbox during the browser run. The free fallback may be blocked or rate-limited in other hosting environments. It fails honestly and is recorded, but free-mode result delivery is not proven end to end here.
- Provider usage accounting per user is not implemented beyond the per-IP creation rate limit. Paid credits are controlled by the server key owner.
- No per-user BYOK experience exists in this pass.

## Final delivery addendum

- `Connections.tsx` now displays server-provided `modes` and `user_keys_supported` from `GET /api/providers`: "Supported modes: api, hybrid, free. Browser-provided provider keys: not supported." The page never renders key values.
- `tests/test_pass4.mjs` expanded from 37 to 51 checks: provider modes metadata, malformed provider JSON, timeout fallback, empty-first/partial provider fallback, limit clamping, `null`/array body validation (400), DNC phone skip, quota exhaustion, tenant-isolated save, unreachable candidate fallback.
- Browser probe (Chromium, local staging): with a temporary mock provider/website preload outside the repo, Serper returned 3 places (2 unique after dedupe); one candidate audited with score 48 and evidence, one no-website candidate scored 100; both saved to workspace; duplicate save reported; job persisted and reopened; SQLite confirmed completed job and lead rows. Connections showed "Configured on server" for Serper, "Not configured" for SerpApi, "Always available" for DuckDuckGo and the modes line, with no key value.
- Unmocked browser run without paid keys: DuckDuckGo answered HTTP 403 from this sandbox; the job was recorded as failed with provider attempts and shown honestly. Live Serper/SerpApi and live DuckDuckGo success remain externally unverified/blocked.
