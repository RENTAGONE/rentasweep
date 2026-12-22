# Pass 5 API and Data Contracts

All endpoints are served by `cloudflare_app/src/worker.js`. JSON errors use `{ ok: false, code, message }`. State-changing requests require an allowed Origin (`CSRF_REJECTED` otherwise). Admin routes are separately guarded.

## New public and customer endpoints
| Method and path | Auth | Request | Response | Notes |
| --- | --- | --- | --- | --- |
| `GET /api/audit-rules` | Public | none | `{ ok, version, editable: false, note, rules: AuditRule[], industries: [{ id, label }] }` | Read-only registry; no secrets. |
| `GET /api/leads/:id` | Session | path id | `{ ok, lead: Lead }` | 401 without session; 404 `NOT_FOUND` for a missing or foreign lead. Returns shaped lead with audit extras, tags, audit_history and business_profile_url. |
| `POST /api/leads/audit` | Session + same-origin | `{ id }` | `{ ok, audit: {...}, friction_score, friction_band, audit_history, ... }` | Re-fetches the lead website through the SSRF-guarded fetcher, recomputes score and findings, appends to `audit_history_json` (last 10), updates `last_audited_at` and payload. Does not consume allowance. 404 for foreign/missing lead; 400 if no website is available. |
| `POST /api/leads/status` (extended) | Session + same-origin | existing fields plus optional `tags: string[]` | existing response plus `tags` | Tags trimmed, deduplicated, max 12, each max 24 chars; invalid types are ignored safely. |

## Extended owner endpoints (`/api/admin/*`)
Access: a valid admin secret header in trusted bootstrap/provisioning flows, or an OWNER session with an unlocked admin vault established through `POST /api/admin/unlock`. Other callers receive 403 without owner content. Responses never contain secret values.

| Action | Response shape | Notes |
| --- | --- | --- |
| `GET /api/admin/overview` | Existing counts plus `jobs`, `failed_jobs`, `providers`, `rules_version` | Used by Overview. |
| `GET /api/admin/jobs?status=&limit=` | `{ ok, jobs: [{ id, user_id, job_type, status, query, provider_used, counts, error_summary, provider_attempts, created_at, finished_at }] }` | Read-only list, newest first, limit clamped. |
| `GET /api/admin/jobs/detail?id=` | `{ ok, job: { ...job, candidates: [...] } }` | 404 for missing job; candidate fields are operational metadata, not other users' full private records. |
| `GET /api/admin/rules` | `{ ok, version, editable: false, note, rules, industries }` | Same registry as the public endpoint with owner context. |
| `GET /api/admin/diagnostics` | `{ ok, version, rules_version, users, leads, runtime, jobs, latest_failure, providers, secrets_present, note }` | `secrets_present` is booleans only; no secret values. |
| `GET /api/admin/reports` | `{ ok, plans, accounts, leads_by_band, jobs, payments, upgrade_requests, provider_usage, note }` | Database counts only; no fabricated revenue or growth estimates. |

## Data model changes (D1)
- `leads.tags_json TEXT DEFAULT '[]'` stores user-visible lead tags.
- `leads.audit_history_json TEXT DEFAULT '[]'` stores up to 10 audit snapshots `{ audited_at, rules_version, friction_score, friction_band, defect_codes, niche_detected, niche_finding_ids, source }`.
- `leads.payload_json` continues to store extended evidence: `whatsapp_verified`, `phone_state`, `phone_state_label`, `business_profile_url`, `social_profiles`, `social_activity`, `niche_findings`, `niche_detected`, `rules_version`, `audited_at`, and the `audit` block with `findings`, `niche_findings`, `social_profiles`, `phone_state`.
- Additive migrations only: `SCHEMA_STATEMENTS` for new databases and `SCHEMA_ALTERS` for existing ones. Worker tolerates rows without the new columns by fallback parsing.
- Lead shape exposes `tags`, `whatsapp_verified`, `phone_state`, `phone_state_label`, `social_profiles`, `social_activity`, `niche_findings`, `audit_findings`, `niche_detected`, `rules_version`, `audited_at`, `audit_history`, `business_profile_url`, `last_audited_at`. Locked/redacted leads clear these extras.

## Enrichment contracts
- `social_profiles`: `{ platform, url, handle, source, verification, observed_at, activity: { state, note, last_activity_at?, lookback_days?, observed_at? } }`.
- Phone states: `VERIFIED_WHATSAPP`, `DIRECT_MOBILE_UNVERIFIED`, `RECEPTION_LANDLINE`, `UNCLASSIFIED`. A `wa.me` link is derived only when `VERIFIED_WHATSAPP` is established.
- Business profile URL: `https://www.google.com/maps/place/?q=place_id:<place_id>` when a source provider supplied a real place id; otherwise empty, never invented.

## Error, rate and retry behavior
- Auth and rate limit buckets are unchanged; `/api/admin/*` and `/api/auth/*` are rate limited per IP.
- Re-audit is idempotent in effect on the lead record but appends a history entry per successful run; safe to retry after a failed fetch since failed audits do not append.
- Lead detail/re-audit return the same 404 for foreign leads as for missing leads.
- CSRF rejection is covered by Pass 5 tests for `/api/leads/audit`; existing suites cover other mutations.

## Verification
`tests/test_pass5.mjs` covers audit-rules, lead detail isolation, tags validation, re-audit history and allowance, discovery candidate fields, signup escalation rejection, owner positive and negative access, owner jobs/rules/diagnostics/reports and no secret leakage.
