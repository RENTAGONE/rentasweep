# Security Acceptance Matrix

Last updated: 2026-12-20 after Pass 4. Evidence comes from automated tests (including 37 new checks in `tests/test_pass4.mjs`), a local staging browser probe, and Pass 3 independent probes. Cloudflare edge behavior is not verified here. See `docs/pass4/PASS4_INDEPENDENT_RELEASE_AUDIT.md` and `docs/quality/independent_release_audit_v1.1.2.md`.

## Pass 4 discovery and provider controls

| Control | Requirement | Test / evidence | Status |
| --- | --- | --- | --- |
| Discovery session auth | Anonymous create and provider status rejected | `test_pass4.mjs`: 401 `SESSION_MISSING` | PASS |
| Discovery CSRF | Cookie POST without Origin rejected | `test_pass4.mjs`: 403 `CSRF_REJECTED` | PASS |
| Discovery hold block | Hold account cannot start a job | `test_pass4.mjs`: 403 `ACCOUNT_ON_HOLD` | PASS |
| Discovery tenant isolation | Another user cannot read job; list is owner-scoped | `test_pass4.mjs`: 404 `NOT_FOUND`; empty list | PASS |
| Discovery rate limit | 10 runs/minute/IP | `test_pass4.mjs`: 11th request 429 `RATE_LIMITED` | PASS (in-memory per isolate) |
| Provider secret redaction | No key value in `/api/providers`, job results, or errors | `test_pass4.mjs`: response text contains neither test key | PASS |
| Provider key storage | Server environment secrets only; no user BYOK table or browser key input | `test_pass4.mjs`, Connections browser probe (no key inputs), source review | PASS; BYOK explicitly absent |
| Discovery SSRF | Metadata/loopback URLs marked blocked, no fetch, no score | `test_pass4.mjs`: `169.254.169.254` blocked, fetch list clean | PASS (mocked) |
| Provider failure truth | Paid failure falls back and records attempts; all-failed job has no candidates | `test_pass4.mjs`: Serper 500 -> SerpApi; both fail -> DuckDuckGo; api all fail -> failed job | PASS (mocked); live providers NOT VERIFIED |
| Discovery input bounds | Cleaned text fields; limit clamped 1-10; results capped | source review, `test_pass4.mjs` | PASS |
| Live audit HTML return | `auditExternal` returns fetched HTML; findings are evidence-backed | `test_pass4.mjs` candidate findings/summary; existing Worker suites | PASS |

| Control | Requirement | Test / evidence | Status |
| --- | --- | --- | --- |
| Session cookie | HttpOnly, Secure, SameSite=Lax; new cookies sign userId:tokenVersion:nonce with random nonce; legacy two-part cookies accepted | e2e signup/auth checks; Worker code | PASS (local) |
| Session rotation | Old cookies rejected after token_version bump | e2e / security tests | PASS |
| Logout revocation | Presented cookie stops authenticating after logout; a fresh sign-in cookie works and differs from the revoked cookie | E2e checks: replay returns 401 `TOKEN_ROTATED`; fresh `id.nonce.sig` cookie returns 200 | PASS (local) |
| CLI signature | Bad signature, missing signature, stale timestamp, missing nonce, and nonce replay rejected on every signed route (`/api/session`, `/api/leads/sync`, `/api/score-and-filter`, signed `GET /api/leads`, `GET /api/dnc`, `POST /api/dnc`) | Worker e2e regressions + independent probe 54/54 | PASS (local) |
| One-time tokens | Hashed, single use, 15 minute expiry, generic responses | e2e OTP/magic checks | PASS (unit/API); live email NOT-VERIFIED |
| Invitations | No OTP/magic/token returned to inviter; existing accounts not modified | remediation/security tests | PASS |
| CSRF | Unsafe session writes with wrong/missing origin rejected | security/e2e tests | PASS |
| SSRF | Loopback, private, metadata, credentials, non-http schemes blocked on server fetches | e2e remediation checks | PASS |
| Tenant isolation | Leads, DNC, devices, exports, Proof Cards scoped to owner | security/e2e tests; new DNC delete isolation check | PASS (local) |
| Plan and feature gates | Server enforces FREE/PRO/AGENCY/OWNER caps, overrides, hold, suspend; blocked accounts rejected on signed queries and DNC; hold accounts cannot add/delete DNC or export | e2e/security/remediation + independent probe | PASS (local) |
| Agency profile tiers | FREE denied whole route; PRO may set Proof Card branding fields and clear a stored webhook only; non-empty webhook or key rotation denied for PRO; AGENCY/OWNER full | remediation tests (`BE-24`) + independent probe | PASS (local) |
| Admin protection | Admin routes require header or OWNER vault; `/hq`/admin routes cloaked for others on GET and HEAD | worker/security/e2e tests + independent probe + Chromium | PASS (automated/local); manual Cloudflare HQ pending |
| Export authorization | Session only, hold blocked, filters/redaction applied | e2e/security tests | PASS (local) |
| CSV/XLSX formula safety | Text cells starting with `=`, `-`, `@`, tab, CR are prefixed; leading `+` is prefixed unless phone-like; phones keep `+`; XLSX numeric types stay numeric | Worker unit/e2e + CLI unit + real local staging export parsed with csv/openpyxl | PASS (local) |
| Proof Card privacy | Public-safe fields only; inactive owner blocked | worker tests + local staging | PASS (local) |
| Rate limits | Auth/admin/sandbox/payment limits enforced; `/me` burst allowed | e2e checks including new 12-request burst | PASS (in-memory single isolate) |
| Body limit | 256 KB default, 5 MB pack; 413 on oversize | e2e checks | PASS |
| Secret exposure | No secrets in repo, build, archive, HTML | hygiene tests + manual grep; config inventory | PASS (repo); deployment secrets pending |
| Error safety | No SQL/stack text shown to clients; top-level unhandled errors return only `INTERNAL_ERROR` and log server-side | e2e/unit error checks + code review | PASS |
| Password storage | No passwords; email codes only | code review | PASS |
| Signup verification | Email ownership verified before session; pending accounts cannot authenticate; verify activates before cookie; email provider HTTP failure fails closed | Worker e2e: pending signup has no cookie, pending cookie gets 403 `ACCOUNT_PENDING`, verify activates, first verify issues cookie, provider 503 returns 502 `EMAIL_SEND_FAILED` with no cookie; mocked provider capture | PASS (local + mocked email); live delivery NOT-VERIFIED |
| Durable rate limiting | Limits survive isolate cold start/regions | In-memory Map only | LIMITATION |
| Public signup when email off | New-account signup returns 503 `EMAIL_NOT_CONFIGURED`; existing-account signup returns `existing:true`; UI disables signup and hides auth links truthfully | Worker e2e + browser probe (local staging, email auth off) | PASS (local) |
| DNC authorization | Signed DNC list/add and session add/delete are scoped to the owner; signed DNC requires timestamp and single-use nonce; cross-user delete removes 0 rows | e2e + independent probe | PASS (local) |
| Cloudflare staging security | Headers, cookies, routing on real edge | Not deployed | BLOCKED |

## Required release checks

Run `node tests/test_worker_e2e.mjs`, `node tests/test_staging_security.mjs`, `node tests/test_remediation.mjs`, and `cd frontend && npm test`. Inspect any diff touching auth, CSRF, SSRF, admin, export, or Proof Card code. Do not weaken tests to pass. Report P0/P1 findings immediately.
