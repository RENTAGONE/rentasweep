# Pass 4 API Endpoint Matrix

Verified against `cloudflare_app/src/worker.js`, `cloudflare_app/schema.sql`, `tests/test_pass4.mjs`, `tests/test_worker_e2e.mjs`, `tests/test_remediation.mjs`, `tests/test_staging_security.mjs`, and local staging. Error codes are stable strings unless marked legacy.

| User action | HTTP method / route | Auth | Request schema | Response schema | Entitlement | Persistence | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Read runtime config | `GET /api/config` | Public | none | `ok, flags, email_auth_enabled, prices, payment_rails, ...` (no secrets) | Public | None | `test_worker_e2e`, `test_frontend_integration` |
| Health probe | `GET /api/health` | Public | none | `ok, service, version, sandbox` | Public | None | `test_frontend_integration`, staging verify |
| Request sign-in code | `POST /api/auth/request-code` | Public | `{email}` | Generic `{ok, sent, message}` | Public; rate limited per IP and email | `auth_tokens`; email send mocked | `test_worker_e2e` |
| Sign up | `POST /api/auth/signup` | Public | `{email, name?, referral_code?}` | `created/verification_required` or `existing`; no cookie for new account | Public; `PUBLIC_SIGNUP_ENABLED` | `users` pending, `auth_tokens` | `test_worker_e2e`, `test_staging_security` |
| Verify code or magic link | `POST /api/auth/verify` | Public | `{email?, code?, magic?}` | `ok, email, plan` + session cookie | Pending or active; single-use token | Updates `users.status='active'`, burns token | `test_worker_e2e`, `test_staging_security` |
| Sign out | `POST /api/auth/logout` | Cookie optional | `{}` | `{ok:true}`, clears cookies | Any | Inserts `revoked_session:*` in `sessions` | `test_worker_e2e` |
| Read session and capabilities | `GET /api/auth/me` | Session cookie | none | `me` fields, `capabilities`, `quotas`, `devices` | All plans; 60/min bucket | Read only | `test_worker_e2e`, `test_remediation` |
| Update profile name | `POST /api/auth/profile` | Session cookie + CSRF | `{name}` | `{ok, email, name}` | All plans | `users.name` | `test_worker_e2e` |
| Pair device start / approve / poll / revoke | `POST /api/auth/device/{start,approve,poll,revoke}` | Start/poll public; approve/revoke session + CSRF | Device code or user code per contract | Device code, approval state, device token, revoke count | Session for approve/revoke; plan device limits | `device_codes`, `devices` | `test_worker_e2e`, TUI tests |
| Public single-URL audit | `GET/POST /api/sandbox` | Public | `url` query or body; optional `niche, city, country, phone, name` | Live audit fields, or `sample:true` teaser when no URL | Public; 20/min per IP | In-memory cache only | `test_worker_e2e` |
| **Read provider connections** | `GET /api/providers` | Session cookie | none | `ok, key_storage:"server", user_keys_supported:false, priority, modes, providers[{id,label,priority,configured,free,key_storage}]` | Any signed-in account; booleans only, no key values | Read env secrets only | `test_pass4.mjs` |
| **Run web discovery** | `POST /api/discovery/jobs` | Session cookie + CSRF | `{location, category, country?, limit? 1..10, mode? api\|\|hybrid\|\|free}` | `{ok:true, job:{id,status,query,provider_used,provider_attempts,counts,candidates,error_summary,...}}` | Any signed-in account; hold -> 403; 10/min per IP; paid/api mode needs server key else 503 `PROVIDER_NOT_CONFIGURED` | Inserts `jobs` row (queued -> running -> completed/failed) and an event; does not consume lead quota | `test_pass4.mjs`, browser probe |
| **List discovery jobs** | `GET /api/discovery/jobs?limit=1..20` | Session cookie | none | `{ok:true, jobs:[job summary without candidates]}` | Owner only | Reads `jobs` where `user_id = session user` | `test_pass4.mjs` |
| **Read discovery job** | `GET /api/discovery/jobs/:id` | Session cookie | numeric id | `{ok:true, job:{..., candidates[]}}` | Owner only; other users get 404 `NOT_FOUND` | Reads `jobs` by id + user | `test_pass4.mjs`, browser probe |
| Sync CLI leads | `POST /api/leads/sync` (alias `/api/ingest`) | CLI HMAC body, ±120 s, single-use nonce | `{email, leads[], timestamp, nonce, signature}` | `{ok, synced, skipped_dnc, god_tier}` | Signed account; blocked/hold rejected; `cli_sync`; max 100 | Upserts `leads` by `(user_id, place_hash)`, DNC filter | `test_worker_e2e` |
| List leads | `GET /api/leads` | Session cookie or signed CLI query (±15 min, nonce) | Filters `q,status,channel,sniper,followup_due,hot_view,track,zone,sort,limit,offset` | `{ok, leads[], count, total, monthly_used}`; FREE redaction | All plans; free quota redaction; branch scoping | Read only | `test_worker_e2e`, `test_staging_security` |
| Add lead by hand | `POST /api/leads/add-manual` | Session cookie + CSRF | `{url?\|business_name, city?, country?, niche?, phone?, email?, secondary_phone?, place_id?, rating?, reviews?}` | `{ok, created, duplicate, lead, id, proof_id, friction_score, audit, quota}` | Any plan; hold -> 403; new row consumes quota; duplicate is free; 403 `QUOTA_EXCEEDED` / `GOD_TIER_LIMIT` | Upserts `leads`; live SSRF-guarded audit; also saves discovery candidates | `test_worker_e2e`, `test_pass4.mjs` |
| Update lead status/note/value | `POST /api/leads/status` | Session cookie + CSRF | `{place_hash?\|proof_id?\|id?, status, note?, deal_value?, deal_currency?, advance_followup?}` | Updated fields and follow-up schedule | Owner row only | Partial `UPDATE leads` | `test_worker_e2e`, `test_remediation` |
| Bulk update / suppress | `POST /api/leads/bulk` | Session + CSRF | `{ids[<=100], status?, advance_followup?, suppress?[<=100]}` | `{ok, updated, requested, suppressed, ...}` | Owner rows only | `leads`, `dnc_list` | `test_remediation` |
| Delete leads | `POST /api/leads/delete` | Session + CSRF | `{ids[<=100]}` | `{ok, deleted}` | Owner rows only | Deletes `leads` | `test_worker_e2e` |
| Export leads | `GET /api/leads/export` | Session cookie | `format=json\|csv` + same filters; max 2000 | JSON or CSV attachment; formula-safe cells; phones keep `+` | Hold -> 403; `export` feature; plan redaction | Read only | `test_worker_e2e`, Pass 3 staging export check |
| Pitch template | `POST /api/leads/pitch` | Session + CSRF | `{id?, business_name?, language?}` | Pitch fields | Owner lead or name | Read only | `test_worker_e2e` |
| Hunt owner | `POST /api/leads/hunt-owner` | Session + CSRF | `{lead_id?, url?}` | `{ok, candidates[], serp}` | OWNER, or AGENCY when flag enabled; `hunt_owner` | Updates owner fields on owned lead | `test_worker_e2e` |
| Push / test webhook | `POST /api/leads/{push-webhook,test-webhook}` | Session + CSRF | `{ids?, url?}` / `{url?}` | `{ok, pushed}` / `{ok, sent, status, ping}` | AGENCY/OWNER; webhook SSRF guard; `webhooks` | Wait-until delivery / synchronous test | `test_worker_e2e` |
| DNC list/add/delete | `GET/POST /api/dnc`, `POST /api/dnc/delete` | Session or signed CLI for GET/POST; CSRF for session | `{domain?, phone?, reason?}` / `{ids[]}` | Entries or `{ok, deleted}`; duplicate flag | Hold cannot write; owner rows only | `dnc_list` | `test_worker_e2e`, `test_remediation` |
| Agency profile / key rotation | `POST /api/agency/profile` | Session + CSRF | `{agency_name?, agency_contact?, booking_url?, webhook_url?, rotate_api_key?}` | Saved fields; `api_key` once on rotation | FREE 403; PRO branding + clear webhook only; AGENCY/OWNER full | Updates `users`; stores API key hash | `test_remediation`, `test_worker_e2e` |
| Upgrade request | `POST /api/upgrades/request` | Session + CSRF | `{plan, method, transaction_id, contact_handle?, note?, amount?}` | `{ok, status, ...}` | `PAYMENTS_ENABLED`; hold blocked | `upgrade_requests`, `payments` pending | `test_worker_e2e`, `test_remediation` |
| Admin unlock / lock / operations | `POST /api/admin/unlock`, `POST /api/admin/lock`, `/api/admin/*` | OWNER session + admin secret or admin vault cookie | Secret, action payload | Admin state; no secret echoed | OWNER only; lockouts/rate limits | `events`, admin ops | `test_worker_e2e`, browser probe, staging security |
| Proof Card page and view track | `GET /p/:proofId` | Public | none | HTML card or 404; view counter | Public; no private fields | Increments `leads.proof_views` for non-bot GET | `test_worker_e2e`, local staging |
| Owner console pages | `GET/HEAD /hq`, `/admin` | OWNER cookie for 200; cloak 404 otherwise | none | Console HTML or cloaked 404 | OWNER | None | `test_worker_e2e`, browser probe |

## Discovery job notes

- `mode=api` uses Serper then SerpApi only and returns `503 PROVIDER_NOT_CONFIGURED` before creating a job when neither server key is set.
- `mode=hybrid` (default) uses Serper, then SerpApi, then DuckDuckGo. Unconfigured paid providers are recorded as `skipped (not_configured)`.
- `mode=free` uses DuckDuckGo only.
- A provider HTTP/network error is recorded as `{provider, status:"error", error:"http_<status>|timeout|network_error|provider_error"}` and the next provider runs. Failed attempts never expose keys or provider response bodies.
- The job response is HTTP 200 with `job.status: "failed"` and an `error_summary` when every attempted provider fails. Validation errors use 4xx before a job exists.
- Candidate `audit_status` values: `audited` (score and findings from the fetched page), `no_website` (canonical score 100, `no_site`), `blocked` (URL rejected by SSRF guard, score `null`, no findings), `unreachable` (fetch failed or empty body, score `null`, no findings).
- Error responses never include internal stack text, SQL, provider keys, or raw session values.

## Final delivery notes

- API contract did not change in the canonical frontend migration. Front-end route paths changed; all `/api/*`, `/p/:id`, `/hq`, `/install.sh`, `/install.ps1` paths are unchanged.
- `POST /api/discovery/jobs`: `null` and array JSON bodies return 400 `INVALID_INPUT`; `limit` is clamped to 1-10; a thrown candidate audit becomes `audit_status: "unreachable"` (score null, no findings) while the job completes. Empty provider results and malformed provider JSON/timeouts produce recorded attempts and fallback; an all-failed job returns HTTP 200 with `job.status: "failed"` and `error_summary`.
- `GET /api/providers` response includes `modes` and `user_keys_supported`; Connections now displays both.
- Browser probe verified `POST /api/leads/add-manual` Save for two discovery candidates, duplicate save response, and persisted `jobs`/`leads` rows in local SQLite.
- Final test counts: `test_pass4.mjs` 51/51, `test_html_audit.mjs` 16/16, `test_worker_e2e.mjs` 394/394, `test_frontend_integration.mjs` 57/57, `verify_staging.mjs` 21/21.
