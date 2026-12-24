# RentaSweep Retention Schedule

Review draft for legal counsel. NOT reviewed and NOT approved for publication.
Prepared from source inspection on 2026-12-23. Where the code has no automatic expiry, the owner must set a period. Proposed periods are not approved and are not enforced by the product.

## 1. What the code does today

| Data class | Table or place | Implemented retention behaviour | Automatic deletion |
| --- | --- | --- | --- |
| Account and profile | `users` | Kept until an owner deletes the account or the owner runs a manual database procedure. Suspended accounts remain | No |
| Sign-in tokens | `auth_tokens` | Expire after 15 minutes. Used tokens are rejected. `data-ops/purge-expired` removes expired or used rows | Yes, when purge is run manually from HQ or the API |
| Device pairing codes | `device_codes` | Expire by timestamp. `data-ops/purge-expired` removes expired rows | Yes, when purge is run |
| Signing session nonces | `sessions` | Non-revoked signing nonces are pruned after 7 days on successful signature checks and by purge. Logout revocation markers older than 31 days are pruned on logout and by purge | Yes, on signature use, logout or purge |
| Browser session cookies | `rs_session`, `rs_admin_session` | 30 days and 2 hours respectively; cleared on logout | Browser expiry |
| Devices | `devices` | Kept until kicked, reset or account deletion | No |
| Leads and audit evidence | `leads` | Kept until the customer deletes a lead or the owner deletes the account | No |
| Lead notes, pipeline and deal values | `leads` columns | Same as lead | No |
| DNC entries | `dnc_list` | Kept until the customer removes an entry or the owner deletes the account | No |
| Discovery jobs | `jobs` | Kept until account deletion or manual database procedure | No |
| Usage ledger | `usage_ledger` | Kept for reconciliation and audit until account deletion | No |
| Security and admin events | `events` | Kept for security and audit until account deletion removes events for that user. Admin events with no user id remain | No |
| Payment records | `payments` | Kept until account deletion. Owner may need to retain accounting records longer by law | No |
| Upgrade requests | `upgrade_requests` | Kept until account deletion | No |
| Referrals | `referrals` | Kept until a related account is deleted | No |
| Proof Card view counter | `leads.proof_views`, `last_viewed_at` | Stored on the lead row. No per-view log and no IP address | No |
| Server and request logs | Cloudflare platform | Depends on the owner's Cloudflare plan settings | [OWNER TO CONFIRM] |
| Saved discovery locations | D1 saved_locations | Until the customer deletes the location or the account is deleted through HQ data operations | User-controlled |
| Customer BYOK provider keys | D1 user_provider_keys | Until the customer removes the key or the account is deleted through HQ data operations | User-controlled; key value is encrypted at rest |
| Taxonomy revision snapshots | D1 taxonomy_revisions | Operational audit history of category state; no customer personal data | [OWNER TO CONFIRM retention period] |
| Backups and recovery copies | Cloudflare D1 backups or point-in-time recovery | Outside Worker control. Account deletion does not remove them | [OWNER TO CONFIRM backup retention and deletion procedure] |
| Provider-side copies | Serper, SerpApi, DuckDuckGo, Resend, Brevo, payment providers, customer webhooks | Governed by each provider or customer's own retention | [OWNER TO CONFIRM] |

## 2. What account deletion removes

Owner HQ `data-ops/delete-user` removes active D1 rows for the account from `leads`, `dnc_list`, `jobs`, `usage_ledger`, `devices`, `auth_tokens`, `payments`, `upgrade_requests`, `events`, `sessions`, `referrals`, `device_codes` and `branches` owned solely by that user, then deletes the `users` row. It refuses OWNER accounts and accounts that own a branch with other members. It writes one admin audit event with the deleted email and reason but no user id. The response states that backups and provider copies are not deleted.

## 3. Proposed periods requiring owner and counsel approval

| Data class | Proposed period | Trigger | Status |
| --- | --- | --- | --- |
| Account identity | Active account plus 90 days after closure for disputes and security | Account closure and expiry | PROPOSED, not enforced |
| Customer leads and audit evidence | Customer-controlled; default 12 months after last activity unless renewed | Customer deletion, account deletion or expiry | PROPOSED, not enforced |
| Discovery job results | 90 days after job creation unless saved as leads | Age | PROPOSED, not enforced |
| Usage ledger | 24 months for billing disputes and reconciliation, or longer if counsel requires | Age | PROPOSED, not enforced |
| Security and admin events | 12 months for security events; admin events with no account 24 months | Age | PROPOSED, not enforced |
| Billing and payment records | Statutory accounting and tax period in the operator's country; counsel to confirm | Statutory expiry | OPEN |
| Support messages | 12 months after the request closes | Age | PROPOSED, not enforced |
| DNC suppression entries | While the account is active and a minimum of 12 months after an objection, reviewed for necessity | Review or expiry | OPEN |
| Backups | Shortest retention offered by the Cloudflare plan that meets recovery needs | Backup rotation | OPEN |
| Proof Card view counts | Life of the lead row, or reset on request | Lead deletion | OPEN |

## 4. Backup and deletion design required

1. Export staging or production D1 before any deletion procedure and record the backup expiry date.
2. After a privacy deletion request, add the account to a deletion log and ensure backups containing the data expire within the published period.
3. Do not restore deleted data into active use without reapplying the deletion and DNC suppression.
4. Keep a minimal suppression or deletion record only where lawful and needed to honour the request.
5. Review provider-side retention settings for email, payments and discovery.
6. Add a scheduled cleanup only after the owner approves periods and tests the procedure.

## 5. Legal research note

The Bangladesh Personal Data Protection Act, 2026 is listed on the official Bangladesh Laws portal and includes provisions on retention and record keeping. Counsel must read the authentic Bangla text, rules and any commencement notices before finalising periods. Other markets may set different statutory periods. This schedule is not legal advice.

## 6. Open decisions

- Owner approval of each proposed period.
- Counsel confirmation of statutory accounting, tax and security log periods.
- Cloudflare backup retention and deletion procedure.
- Whether individual customer records should auto-expire and how the customer is warned.
- Whether the product needs a per-request deletion tracker. The current build has an audit event per deletion action only.
