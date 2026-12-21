# API Contract Rules

## 1. Contract source

- `docs/API_CONTRACT.md` documents the current Worker contract. `cloudflare_app/src/worker.js` is the implementation source of truth. If they differ, fix the code or the contract in the same change.
- Frontend types in `frontend/src/api/types.ts` and wrappers in `endpoints.ts` must match the contract. Fields are optional when the server may omit them.
- Tests in `tests/test_worker_e2e.mjs`, `tests/test_staging_security.mjs`, `tests/test_remediation.mjs`, and `tests/test_frontend_integration.mjs` protect the contract.

## 2. Shape rules

- Auth and account routes use `{ ok: true, ... }` and errors `{ ok: false, code, message }` where implemented. Legacy routes may use `error`; do not add new legacy-shape routes.
- HTTP status meanings: 200 success, 400 validation/input, 401 missing/invalid auth, 403 forbidden/tier/feature/quota/CSRF/hold, 404 not found, 409 conflict/duplicate, 410 expired, 413 too large, 429 rate limited, 500 server error, 502 upstream failure, 503 unavailable/maintenance/not configured.
- Stable codes include `SESSION_MISSING`, `TOKEN_ROTATED`, `ACCOUNT_SUSPENDED`, `ACCOUNT_ON_HOLD`, `CSRF_REJECTED`, `INVALID_INPUT`, `TIER_LOCKED`, `FEATURE_DISABLED`, `SIGNUP_DISABLED`, `QUOTA_EXCEEDED`, `GOD_TIER_LIMIT`, `RATE_LIMITED`, `PAYLOAD_TOO_LARGE`, `MAINTENANCE_MODE`, `NOT_FOUND`, `INVALID_CODE`, `SESSION_EXPIRED`, `DUPLICATE_TRX`, `ACCOUNT_EXISTS`, `EMAIL_NOT_CONFIGURED`, `EMAIL_SEND_FAILED`, `INTERNAL`.
- Never return raw internal errors, SQL text, stack traces, secrets, tokens, OTPs, or magic links for an invitee to an unauthorized caller.

## 3. Route rules

- Session routes ignore `?email=` and body `email` for identity. Signed CLI query routes require `email`, `timestamp`, `nonce`, and `signature`; signed body routes require the same envelope.
- Session writes require CSRF origin check unless an admin header is present or the route is a valid signed CLI request.
- Partial update: `POST /api/leads/status` changes only supplied fields. `note`, `deal_value`, `deal_currency` omitted means preserve; explicit value updates or clears. `advance_followup` controls step 2 scheduling only for `Pitched`.
- `POST /api/leads/bulk`: max 100 ids; status optional; suppress list optional; returns real `updated`, `requested`, `suppressed` counts.
- `POST /api/dnc`: dedupes per user by domain or phone; returns `duplicate: true` with existing id. `POST /api/dnc/delete` accepts `{ ids: number[] }` max 100, session auth, deletes only caller's rows, returns `{ ok, deleted }`.
- `POST /api/auth/logout`: clears `rs_session` and `rs_admin_session` and records revocation of the presented `rs_session` signature in `sessions`; a replay returns 401 `TOKEN_ROTATED`.
- `GET /api/auth/me`: 60/min per IP bucket; returns current account, capabilities, quotas, devices, flags, branch info. Device rows include `device_hash`, `device_id` (alias of `device_hash`), `device_name`, `last_seen_at`.
- `POST /api/auth/signup`: currently issues a session immediately for a new account. Existing email returns generic `existing: true` with no session. The verification-before-session question is an open product decision.
- `GET /api/leads`, `GET /api/leads/export`: same filter/sort/redaction rules; exports are max 2000 rows; CSV is UTF-8 with attachment filename.
- Proof Card `/p/:id`, HQ `/hq`, installers, robots, and sitemap are Worker routes, not JSON API routes; behavior is documented separately in `API_CONTRACT.md`.

## 4. Change procedure

1. Define the changed input, output, auth, errors, and limits.
2. Implement and update `docs/API_CONTRACT.md` plus `frontend/src/api/types.ts` and `endpoints.ts`.
3. Add a Worker e2e check for success and at least one failure or isolation case.
4. Add a frontend unit test when parsing or formatting changes.
5. Update the changelog and task tracker.

## 5. Compatibility

- Keep backwards-compatible aliases (`/api/ingest`, `/api/upgrade-requests`) unless an owner approves removal.
- Do not remove `?email=` from signed CLI routes. Do not accept it as browser identity.
- Keep one canonical React frontend. The legacy HTML pages are removed; retired URLs return the branded 404. Do not add a second user-facing frontend.
