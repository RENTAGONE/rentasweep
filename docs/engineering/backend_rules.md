# Backend Rules

## 1. Worker structure

- `cloudflare_app/src/worker.js` is the single API entry. `handleFetch` handles routing, static shells, installers, Proof Cards, robots, sitemap, rate limits, body limits, security headers, and `/api/*` dispatch.
- `handleApi` applies maintenance checks and CSRF before route handlers. New unsafe routes must remain behind CSRF unless they are signed CLI routes or admin-header routes.
- Keep response shape consistent: newer routes use `{ ok: false, code, message }`; legacy routes may use `{ ok: false, error }`. Do not add new legacy-shape routes.
- Always use parameter binding. Never concatenate user input into SQL except trusted fixed clause fragments and generated `?` placeholders.

## 2. Authentication and authorization

- Browser session cookie: `rs_session=<userId>.<HMAC(userId:tokenVersion)>`, `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`.
- `sessionUserDetailed` must verify signature, token version, revoked-session row, user existence, and suspension. Logout writes a reserved row `revoked_session:<sha256(signature)>` to `sessions`; do not remove that check.
- CLI signed requests must verify HMAC, timestamp window, nonce replay, user existence, account status, and hold/feature flags. Signed CLI body/query auth is not browser cookie auth.
- Admin routes require `x-admin-secret` or an OWNER admin-vault session, checked server-side. Never rely on hidden UI.
- Every record lookup or mutation for a logged-in user must include `user_id = ?` ownership, except documented OWNER/admin operations. Branch members are scoped to their branch on lead reads.
- Suspended accounts are rejected. Hold accounts may read but write/export routes that call `isAccountOnHold` return `403 ACCOUNT_ON_HOLD`.

## 3. Validation and data integrity

- Validate JSON parse, required identifiers, enum values, lengths, array limits, URLs, and numeric bounds before writing.
- Partial updates change only fields present in the body. Use `hasOwnProperty` for optional fields so omitted values are preserved. Explicit empty strings clear when the contract says so.
- Quota and counters change only after a successful create or unlock. Returning `created: false` or `duplicate: true` must not consume quota.
- Deduplicate by stable keys (for example `(user_id, place_hash)`, DNC domain/phone per user). Do not merge distinct businesses by similar name only.
- Use transaction batches where multiple writes must stay consistent. Report real `meta.changes` counts.
- Do not fabricate missing fields. Keep missing data missing; UI shows "Not available".

## 4. Audit and scoring

- Score polarity is fixed: higher means worse friction. Bands: 70-100 Critical, 40-69 Amber, below 40 Green. Missing or invalid score is unavailable.
- A missing website is defined as score 100 (maximum friction). This is intended and documented.
- Findings must come from evidence in the fetched page or lead facts. Do not add generic filler findings or revenue estimates.
- Defect codes and money leak text come from `audit_engine.js` / `MONEY_LEAK_TEXT`. UI parses `defect_flags_json`, `payload_json`, and array fields safely.
- SSRF guard must protect all server-side fetches of user-supplied URLs (audit sandbox, add-manual audit, Hunt Owner, webhooks). Block loopback, private, link-local, metadata, credentials, and non-http(s) schemes.

## 5. Rate limits and headers

- Outer `/api/*` limiter: 10/min per IP for `/api/auth/*`, `/api/admin/*`, `/api/sandbox`, `/api/payments/submit`; `GET /api/auth/me` uses a separate 60/min bucket so normal workspace reloads work. Keep stronger per-email limits on `request-code` (3 per 15 minutes).
- Rate limits are in-memory per isolate; document this limitation. Do not claim durable abuse protection.
- API responses carry CORS headers from `PUBLIC_ORIGIN` or `*`, CSP, `x-content-type-options`, `x-frame-options`, and `referrer-policy`. HTML pages use `htmlSecurityHeaders`.
- Body limit is 256 KB, except `/api/admin/packs` at 5 MB. Oversize returns 413 `PAYLOAD_TOO_LARGE`.

## 6. Proof Cards and public routes

- `/p/:proof_id` is public and must expose only public-safe lead fields. It must not expose account email, notes, deal value, or private tokens.
- Proof Card view counting runs asynchronously and only for non-bot GET. Branding follows plan capability and owner account status.
- `/hq` and `/admin` return a cloaked 404 for anyone who is not an active OWNER session. `/admin` redirects to `/hq` only for OWNER.
- Installer routes serve exact installer text from `installer_assets.js` or `text(installerScript(env))`; keep release base and version substitution accurate.
