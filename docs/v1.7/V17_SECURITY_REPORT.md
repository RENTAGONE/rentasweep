# V1.7 security report

Date: 2026-12-23
Scope: security review of the V1.7 worktree plus existing local suites. No penetration test and no remote staging test.

## Security-relevant changes

1. `POST /` enters the API dispatcher for legacy CLI session actions. Before, it fell through to static assets. `/api/session` action dispatch only routes `session` or omitted action to `handleSession`; other actions use their handlers.
2. Legacy `consume_quota`: HMAC-SHA256 verification over the canonical body without `signature` when a signature is present; timestamp must be inside a 15 minute window; 30 calls per minute per IP; invalid signature returns 401 `signature rejected`; optional strict mode `ENFORCE_LEGACY_CONSUME_SIGNATURE=true` rejects unsigned calls with 401 `SIGNATURE_REQUIRED`. Default stays backward compatible so old CLI builds do not break, and this is documented as a residual risk.
3. `consume_quota` and `/api/score-and-filter` write idempotent `usage_ledger` rows, so replay of the same request id or lead identity charges 0.
4. Discovery job list and detail require a valid session or a signed query (`email`, `timestamp`, `nonce`, `signature`) with replay protection. Unsigned and replayed queries return 401.
5. Pack mismatch guard reads active packs for the account, respects `allowed_countries`, excludes draft and archived packs and rejects cross-country locations before provider work.
6. Pack upload now validates slug, name, country or ISO, zones and coordinates before any write, stores valid uploads as draft and requires explicit activation. Invalid payload returns 400 `INVALID_INPUT` with details and saves nothing.
7. New admin endpoints and HQ tabs inherit admin secret or signed admin session checks and OWNER console gating. Config POST validates ranges and never returns secrets. New sensitive actions write admin events with actor, action, target, detail, result and request id.
8. Data operations:
   - export-user removes `api_key_hash` from the user object and truncates device hashes before returning the bundle; logs `admin_data_ops_export`.
   - delete-user requires `confirm_email` equal to the account email and a reason of at least 3 characters; refuses OWNER with 403 `OWNER_PROTECTED` and branch owners with other members with 409 `BRANCH_HAS_MEMBERS`; deletes active D1 rows only; logs `admin_data_ops_delete_user` with scope note.
   - purge-expired deletes expired or used auth tokens, expired device codes, old revoked session markers and old nonces; logs `admin_data_ops_purge`.
   - summary states that Cloudflare backups and point-in-time recovery copies are outside Worker control.
9. Usage adjustment requires non-zero whole quantity in range, reason of at least 3 characters, writes idempotent ledger row with baseline and an audit event; adjustment rows are excluded from consumption sums.
10. Request-code email provider failure returns 502 `EMAIL_SEND_FAILED` with `email_send_failed` event; failed sends count against the 3-per-15-minute rate limit.
11. Returning-user redirect is client-side only and does not change session authority; the workspace shell still enforces the session through `/api/auth/me`.
12. Public `/refund` and `/cookies` are static React summary pages with no new data collection.

## Boundaries preserved

Session-only web auth with HMAC-signed cookie. Device approval and revocation. OWNER checks for HQ and admin routes. Admin secret for API calls. CSRF origin checks for cookie-authenticated writes. Tenant scoping on leads, DNC, jobs, branches and usage. DNC checks on manual add, sync and discovery. SSRF guard on website audits. No secret values in API responses, HQ tables or logs. Secret masking in config. Rate limits on auth, admin, discovery, device and legacy consume endpoints. Proposed commercial caps remain off.

## Checks run

- `tests/test_staging_security.mjs`: 39 passed.
- `tests/test_worker_e2e.mjs`: 395 passed, including unauthenticated access, role access, cross-tenant reads and writes, CSRF, replay, DNC, HQ cloaking, email failure handling.
- `tests/test_v14.mjs`: 66 passed, including legacy ledger replay, cross-country rejection and provision input validation.
- `tests/test_v17.mjs`: 68 passed, including config range rejection, admin auth, pack validation, signed query replay, legacy signature and strict mode, data operations guards, export hash removal, audit events.
- `tools/verify_v17_staging.mjs` against local dev server: 45 passed, including owner login, HQ cloaking, signed and unsigned query rejection, legacy bad signature rejection, invalid legacy signature, export and delete safeguards.
- Browser walkthrough: 51 checks; anon and PRO get cloaked 404 on `/hq`; owner unlocks with admin secret; all tabs render; 0 page errors.
- Repo safety checks in `tests/test_v7_1.py`: 61 passed, including no `.db`/`.sqlite`/`.log` files, no dashes and legal copy markers; ASCII scan of `docs/v1.7/**` clean.

## Residual risks and notes

- Legacy `consume_quota` is still reachable without a signature when the caller knows the account email or license key and strict mode is off. It only increments usage and cannot read data; rate limited. Enable `ENFORCE_LEGACY_CONSUME_SIGNATURE=true` after the CLI fleet is upgraded.
- `POST /` is handled before the `/api/` CORS and security header wrapper. The response has no CORS headers, which is fine for the CLI, and the handler still validates account state. A legacy web origin does not receive permissive CORS.
- The mismatch guard depends on active pack data. Unknown place names are not geocoded, so a wrong-country custom place can still be searched. Provider results carry the selected country; do not claim verified geography.
- Data deletion covers active D1 rows only. Cloudflare backups, point-in-time recovery, provider-side copies and customer webhook deliveries need the manual procedure in the data operations runbook.
- Two usage records remain by design; reconciliation and audited adjustment exist, but collapsing to one authority is Phase 1.1.
- HQ console records two benign console messages before unlock: `/api/admin/config` 403 probe and dev-server favicon 404. No data exposure; recorded in browser evidence.
- Local dev server prints admin and session secrets to its own console for development only; never use those placeholder values in staging or production.

## Not tested in this slice

Remote staging, production secrets, WAF and Cloudflare rate limiting, email token delivery, real device flow on staging, dependency CVE scan, browser CSP report review, SQL injection fuzzing beyond existing tests, pen test, backup deletion proof.

## Stabilization security update (2026-12-24)

- Replaced every `Math.random()` use in `cloudflare_app/src/worker.js` with Web Crypto helpers. Affected values include sign-in OTPs, device approval user codes, fallback job IDs, idempotency fallback and report hash fallback. No `Math.random(` remains in the Worker.
- Removed the hardcoded `rentasweep-byok-local` encryption fallback. `providerCipherKey()` now fails closed when no secret exists, and BYOK save returns 503 `FEATURE_DISABLED` if encryption is not configured.
- Account export now includes `saved_locations` and provider key metadata without `key_cipher`. Account deletion now removes `saved_locations` and `user_provider_keys` with the other active D1 rows and reports both removed counts.
- Data-ops summary counts now include both V1.7 tables.
- Verified by rerun: v17 69 passed (including new export and deletion assertions for the two tables), v18 37 passed, staging security 39 passed, worker e2e 395 passed, local staging script 45 passed. Residual external risks and the legacy `consume_quota` note above are unchanged. Remote Cloudflare staging, D1 backup deletion proof and live provider or email checks remain external gates.
