# Personal Data Breach Response Procedure

Internal operating procedure. Draft for legal and owner review. Do not publish fixed statutory deadlines as facts until counsel maps each jurisdiction.

## 1. Severity

- SEV-1: confirmed unauthorised disclosure, tenant boundary failure, credential or secret compromise with data access, destructive loss or broad service compromise.
- SEV-2: likely personal data exposure affecting a limited scope, provider compromise or unauthorised privileged access.
- SEV-3: isolated security weakness with no evidence of personal data access.
- SEV-4: routine bug or report with no material security impact.

## 2. Runbook

1. Detect and open an incident log: incident id, detection time, reporter, systems and initial facts.
2. Contain safely: rotate secrets and keys where needed, revoke sessions or devices, disable the affected integration, block abusive IPs, preserve evidence and avoid destroying logs.
3. Scope: identify affected data subjects, data categories, accounts or tenants, storage locations, likely harm and affected subprocessors.
4. Assess duties: engage the owner and counsel. Determine regulator and individual notification duties and deadlines for each affected jurisdiction, and any customer/controller notification duty under a DPA. Do not wait for complete forensic certainty if a contract or law requires earlier notice.
5. Notify: where a customer is controller, notify the customer promptly with available facts, impact and mitigation. Where RentaSweep is controller, notify regulators and individuals as required.
6. Mitigate: patch, reset credentials, restore from a clean backup, reapply deletions and suppression, and correct data where possible.
7. Document: decisions, evidence, notices, timestamps, rationale and follow-up.
8. Close: root-cause analysis, regression tests, risk register update and privacy notice update if practices changed.

## 3. Useful product controls in this build

- Signed HttpOnly session cookies with nonce revocation; logout clears cookies and records a revocation marker.
- Device approval, device kick and reset, session rotation and account suspension in Owner HQ.
- Admin audit events in the `events` table, including failed admin authentication counts in the security endpoint.
- `data-ops` summary, expired token purge, account export and account deletion.
- Secrets are held in deployment environment variables. No secret values are returned by admin endpoints or logged in audit details intentionally.
- Provider keys and payment webhook secrets can be rotated by the owner in Cloudflare without a code change.

## 4. Notification notes

- EU GDPR may require supervisory authority notification within 72 hours in qualifying cases. UK GDPR has its own rules. Other regimes have different triggers and deadlines. Do not publish a single universal deadline.
- Bangladesh Personal Data Protection Act, 2026 contains breach-related provisions according to the official portal listing. Counsel must read the authentic Bangla text and rules to determine the duty, recipient and deadline.
- A controller customer may have its own notification duty. The processor notice should give facts the customer needs, not delay for full certainty.
- Record what was not affected as well as what was, where evidence exists.

## 5. Evidence and communications

- Keep incident records in a restricted location outside the public repository.
- Do not put personal data, secrets or affected user emails in public issues or chat channels.
- Use factual language about what is known, unknown and being done. Do not promise that no harm occurred until the investigation supports it.

## 6. Open decisions

- Owner incident lead, backup incident lead and contact list.
- Legal counsel contact for each market.
- Regulator notification templates after counsel review.
- Cloudflare account access, two-factor authentication and audit log review process.
- Customer notification template for DPA customers.
- Backup restore test schedule and evidence retention.
