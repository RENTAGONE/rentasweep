# Security Rules

## 1. Authentication

- Browser sessions use HttpOnly, Secure, SameSite=Lax cookies. New cookies sign `<userId>:<tokenVersion>:<nonce>` over HMAC-SHA256 with a random 32-hex nonce; legacy two-part `<userId>:<tokenVersion>` cookies remain accepted. Never expose the token to JavaScript.
- `SESSION_HMAC_SECRET` (or `HMAC_SECRET`) must be a long random value in every deployed environment. Never use the local dev placeholder outside local tests.
- Logout must revoke the presented browser signature. Revocation rows live in `sessions` under `revoked_session:<sha256(signature)>`. Do not remove the check in `sessionUserDetailed`.
- Session rotation (`token_version` bump) signs out all sessions, including CLI tokens. Use it for account-wide invalidation or admin actions, not as the only logout mechanism.
- CLI requests use HMAC signatures with timestamp window and single-use nonce protection on every signed route: `/api/session`, `/api/leads/sync` (and `/api/ingest`), `/api/score-and-filter`, signed `GET /api/leads`, signed `GET /api/dnc`, and signed `POST /api/dnc`. Timestamps outside the window are rejected (±120 s for sync, ±15 minutes elsewhere). Missing or replayed nonces are rejected. Missing or bad signatures are rejected. Signed routes reject pending and suspended accounts; DNC writes reject on-hold accounts.
- One-time codes and magic tokens are stored hashed, single use, and expire in 15 minutes. Invitations must not return OTPs, magic URLs, or tokens to the inviter. Email delivery belongs only to the invitee address.
- Suspended accounts are blocked on auth, session, and signed CLI routes. Pending accounts are blocked on session and signed CLI routes. Hold accounts can read but cannot write or export (including DNC add/delete).
- Email delivery must fail closed: a non-2xx response from Resend or Brevo makes signup return `502 EMAIL_SEND_FAILED` with no session cookie. Never report email delivery success from the request alone.

## 2. Authorization and isolation

- Enforce ownership in every query: leads, DNC, devices, upgrades, exports, Proof Cards, and branch data. UI visibility is not authorization.
- Branch members read only their branch leads. Agency managers read their own branches; OWNER/admin may read all.
- Admin routes require `x-admin-secret` or an OWNER admin-vault session, validated server-side. `/hq` and `/admin` show a cloaked 404 to everyone else.
- Public Proof Cards must never expose private account data, notes, deal values, emails not intended for the card, or internal IDs beyond the public proof ID.
- Feature flags and plan gates are server-enforced. Frontend capability checks only decide what to offer.

## 3. Request protection

- CSRF: unsafe methods with `rs_session` require Origin or Referer matching the request origin or `PUBLIC_ORIGIN`, unless a valid admin header or signed CLI request is present. Missing or mismatched origin returns 403 `CSRF_REJECTED`.
- Body limits: 256 KB default, 5 MB for pack upload. Reject oversize before parsing.
- SSRF: all server-side fetches of user-supplied URLs (audit sandbox, manual add audit, Hunt Owner, webhook test and delivery) must use the SSRF guard and block loopback, private, link-local, metadata, credentials, and non-http(s) schemes.
- Rate limits: outer auth/admin/sandbox/payment bucket is 10/min per IP; `GET /api/auth/me` uses 60/min; `request-code` is 3 per email per 15 minutes; sandbox also 20/min. Rate limits are in-memory per isolate and are not a durable abuse defense across regions or cold starts.
- Error responses must not expose stack traces, SQL errors, secrets, or provider credentials. Log internal detail server-side only.

## 4. Secrets and privacy

- Never commit `.env`, `.dev.vars`, `*.db`, `*.sqlite`, `*.log`, `serp_config.json`, account files, API keys, admin secrets, HMAC secrets, provider keys, or private owner pack data.
- Do not put secrets in frontend bundles, `VITE_*` variables, CLI source archives, docs, or test fixtures. Staging fixtures use synthetic `.invalid` and `@rentagone.test` addresses only.
- Privacy copy must match real behavior. The service stores account, lead, notes, deal, audit, device, and payment data. Proof Card links are public to anyone with the link. The service does not send outreach messages.
- Secret values are managed in the Cloudflare dashboard / Wrangler secrets or local environment, never in this repository.

## 5. Dependency and release safety

- Do not add runtime dependencies without review. Frontend runtime dependencies are React and React DOM. CLI dependencies are pure Python packages in `requirements.txt`. Worker uses existing dependencies.
- Use lockfiles (`package-lock.json`). Do not silently upgrade packages during unrelated work.
- Release archives must exclude node_modules, databases, logs, secrets, caches, screenshots, and raw test captures.
- Report secret exposure immediately as P0 and rotate the affected secret.

## 6. Security acceptance

Before a release: run `tests/test_staging_security.mjs`, `tests/test_remediation.mjs`, `tests/test_worker_e2e.mjs`, inspect auth/logout, CSRF, SSRF, cross-account, admin, export, and Proof Card checks, and verify no secrets are present in build output or archives. Record evidence in `docs/quality/security_acceptance_matrix.md`.
