# Pass 5 Security, Privacy and Tenant Isolation

## Preserved foundations
- Passwordless email code/magic-link authentication, device approval and revocation, HMAC session cookies with token versioning, logout invalidation, rate limiting and CSRF origin checks remain in place. No parallel auth system was created.
- Signup cannot self-assign OWNER or overrides: Pass 5 added tests sending `plan: "OWNER"`, `role: "owner"`, `is_admin: true` and `feature_overrides`; the created user stays `FREE`, `member`, `pending`.
- Owner endpoints require server-side authorization (admin secret for trusted provisioning, or OWNER session plus unlocked admin vault). Anonymous, customer and wrong-secret requests receive 403.
- `/hq` is cloaked with the branded 404 for non-owner GET requests. `/admin` infrastructure is preserved and protected by the same guards.
- Tenant isolation: `GET /api/leads/:id` and `POST /api/leads/audit` return 404 for a lead owned by another user, matching missing-lead responses. List, status, bulk, DNC and export paths keep existing user scoping.
- DNC enforcement, plan quotas and signed CLI sync protections are unchanged. Re-audit and discovery do not consume lead allowance; saving a lead still follows the allowance and DNC policy path.
- Provider secret values are never returned by admin diagnostics; only presence booleans are exposed. `tests/test_pass5.mjs` asserts the configured Serper key, session secret and admin secret strings do not appear in diagnostics content.
- Locked/redacted leads clear tags, audit extras, social profiles, listing URLs and contact state in `shapeLeadRows`.

## Enrichment privacy
- Website audits fetch only public pages through the existing SSRF-guarded fetcher with URL validation, private-network blocking, redirects handling, response limits and no script execution. No changes weakened those controls.
- Social evidence is limited to public profile links found on the audited page HTML. No login bypass, paywall bypass, anti-bot bypass or private-data collection was added.
- Phone/WhatsApp classification is conservative: a mobile number alone never yields a `wa.me` link.
- Enrichment records source, observation time and verification state. Missing data is not converted into a negative factual claim.

## No secret leakage checks
- Owner HQ HTML contains no admin secret value or client-side secret constant; `tests/test_frontend_integration.mjs` checks the HQ page has no `x-admin-secret` string and keeps admin controls.
- Public JS bundles are checked for real API endpoints and absence of retired paths; Pass 5 bundle additions do not embed credentials.
- CLI/TUI do not print stored secrets; existing doctor/redaction behavior is preserved.

## Known limitations
- Signup for an existing email still responds with the existing "Account already exists" message and the account plan for backwards compatibility with the existing auth contract and regression tests. This can confirm account existence to someone who already knows the email. No password or secret is disclosed. Hardening this further would require a coordinated response-shape change and updated contract tests (owner decision).
- Local tests and mocked provider fetches are not proof of live Cloudflare WAF, D1, email or provider security behavior.
- No third-party penetration test or full dependency audit was run in this pass.
