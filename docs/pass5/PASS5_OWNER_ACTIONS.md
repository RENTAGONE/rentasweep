# Pass 5 Owner Actions

Pass 5 is an owner-testable local build. The actions below are required before a staging or production rollout. Production deployment is NOT authorized by Pass 5.

## 1. Review and accept the build
1. Extract `rentasweep-v1.1.2-pass5.zip` and verify the SHA-256 sidecar.
2. Run the owner test flow in `docs/pass5/PASS5_OWNER_TESTING_GUIDE.md` on local staging.
3. Review brand recognition of the supplied logo against the new SVG variants and the new OG/icon raster assets.
4. Review `PASS5_KNOWN_LIMITATIONS.md`, especially rules/country-pack edit limits, the existing signup enumeration behavior and unverified live services.

## 2. Cloudflare staging (not performed)
- Create/confirm a staging D1 database and set `database_id` in `wrangler.staging.toml`.
- Provide `CLOUDFLARE_API_TOKEN` and account id as deployment secrets (do not commit them).
- Apply additive schema migrations for `leads.tags_json` and `leads.audit_history_json` to the staging D1 database. The Worker includes `SCHEMA_ALTERS` startup handling, but a verified migration application should be confirmed.
- Set Worker secrets for staging: `SESSION_HMAC_SECRET`, `ADMIN_SECRET`, provider keys as approved, email provider key, `PUBLIC_ORIGIN`, and `LATEST_VERSION` as needed.
- Deploy the staging Worker only after explicit approval; run the staging seed/verification and owner HQ walkthrough there.
- Verify `/product`, `/how-it-works`, `/pricing`, `/hq`, `/p/`, `/api/audit-rules`, `/api/leads/:id` and `/api/leads/audit` on the staging host.

## 3. Owner identity bootstrap
- In a real deployment, create the first OWNER through the protected admin provisioning route protected by `ADMIN_SECRET`, or an equivalent server-controlled bootstrap mechanism. Never use public signup to create an owner.
- Store `ADMIN_SECRET` only in the deployment secret store and a password manager. Do not place it in source, frontend bundles, chat or documentation.
- Confirm owner access is independent of any paid customer plan; test anonymous, customer and owner access to `/hq` and `/api/admin/*` on staging.
- If the admin secret must be rotated, set a new deployment secret and update the owner's password manager; existing admin vault sessions should be re-issued after unlock.

## 4. Email and provider credentials
- Configure Resend or Brevo (`RESEND_API_KEY`/`BREVO_API_KEY`) and enable `EMAIL_AUTH_ENABLED` to turn on real signup/login email, then verify OTP expiry, replay, invalid attempts and rate limits on staging.
- Configure approved discovery keys (Serper and/or SerpApi) if live discovery is wanted. Do not add unapproved providers or paid dependencies without a decision.
- No live social activity provider exists; keep social activity as `not_checked` unless a permitted provider is approved and implemented.

## 5. Domain, DNS and production approval
- No DNS, custom domain, production secret, production data or production deployment change was made.
- Production release requires a separate explicit owner approval after owner testing and any correction/polish cycle.

## 6. Follow-up product decisions
- Decide whether to harden signup responses so existing accounts are not confirmed (requires an approved auth contract change and updated regression tests).
- Decide whether HQ should support editable rules/country packs; this needs a versioned storage, validation, preview, approval and rollback design.
- Approve a live social-activity provider only after platform terms and privacy review.
- Apply the Pass 5 product and architecture updates to the canonical Master Project Vault when vault access is available; no competing vault was created here.
- Approve the next polish/correction pass after owner review; Pass 5 intentionally stops at the owner-testable build.
