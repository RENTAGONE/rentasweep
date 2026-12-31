# Data Subject Rights and Privacy Request Procedure

Internal operating procedure. Draft for legal and owner review. Not a public promise until the owner confirms capacity, contacts and deadlines.

## 1. Request channels

- Privacy requests: [OWNER TO SUPPLY: monitored privacy email, or confirm `rentasweep.app@gmail.com`].
- Do-not-contact and marketing objections: same address or the customer's workspace DNC route.
- Security reports: [OWNER TO SUPPLY: security or abuse contact].
- Public Proof Card removal: same privacy address, or the lead owner can delete or unpublish the lead.

## 2. Request types

Access or copy, correction, deletion, restriction, objection to processing or direct marketing, portability or export, consent withdrawal if consent is the basis, challenge to a lead record or its source, Proof Card removal, account deletion and complaints.

## 3. Workflow states

`received` -> `identity_check` -> `scope_assessment` -> `role_routing` -> `search` -> `decision` -> `action` -> `completed`, `partially_completed` or `refused_with_reason` -> `closed`.

Record for each request: request id, date received, channel, requester contact, type, jurisdiction if known, identity check performed, role assessment, systems searched, decision, action taken, legal basis for refusal or partial retention if any, reply date and reviewer.

## 4. Steps

1. Acknowledge promptly. Do not promise a fixed deadline until jurisdiction rules and capacity are mapped. [OWNER TO SUPPLY: response targets for each market after counsel review.]
2. Verify identity proportionately. Ask for information already on the account or a reply from the registered email address. Do not collect excessive ID documents. Do not ask for passwords, one-time codes or full card numbers.
3. Decide the role. RentaSweep may be controller for account, security, billing and its own processing; processor or service provider for customer workspace data; or only a hosting intermediary for a customer's own content. If the customer is the controller, route the request to the customer or assist them under the contract, and tell the requester.
4. Search the relevant systems: `users`, `leads`, `dnc_list`, `jobs`, `events`, `devices`, `auth_tokens`, `device_codes`, `sessions`, `usage_ledger`, `payments`, `upgrade_requests`, `referrals`, and public Proof Card fields. Check whether the request is covered by owner-configured webhooks or backups.
5. Decide and act. Use Owner HQ where possible:
   - `data-ops/export-user` returns active D1 rows in a JSON bundle and strips the API key hash. It writes an admin audit event.
   - `data-ops/delete-user` requires the account email typed twice and a reason. It refuses OWNER accounts and branches with other members. It writes an admin audit event.
   - `data-ops/purge-expired` removes expired auth tokens, expired device codes and old session markers.
   - For DNC-only objections, add the domain or phone to the workspace DNC list or explain the customer route. Do not delete the whole account to honour a marketing objection.
   - For a Proof Card removal request, assess whether the requester is the business or its representative. The lead owner can delete the lead or remove the public card capability. [OWNER TO SUPPLY: the exact Proof Card removal and suppression action.]
6. Record the outcome and reply. Explain any refusal or partial retention and the right to complain or appeal where required. Do not claim deletion from backups unless the backup expiry step is complete.
7. Reapply deletion or DNC suppression after any backup restore.

## 5. Export and deletion limits in this build

- `data-ops/export-user` covers active D1 rows for one account. It does not include Cloudflare backups, provider-side records or data delivered to customer webhooks. It strips `api_key_hash`.
- `data-ops/delete-user` removes active D1 rows listed in `RETENTION_SCHEDULE.md` and deletes the user row. It does not delete Cloudflare backups, provider-side copies or customer webhook deliveries. It refuses OWNER accounts and accounts owning a branch with other members. It leaves one admin audit event with the email and reason so the action can be reviewed.
- There is no automated deadline timer or request inbox. The owner tracks requests manually using the record fields above. A full request tracker is Phase 1.1 backlog.

## 6. Role notes

- Customers are responsible for their own notices and requests for leads they collected and contacts they make. RentaSweep's DNC list is per account and does not register a person with national preference services.
- RentaSweep's own account, security and billing data is handled by the operator as controller.
- Where RentaSweep processes customer workspace data on instruction, use the DPA template and route requests to the customer.

## 7. Open owner decisions

- Monitored request address and owner for handling.
- Request log location and backup.
- Response targets per market after counsel review.
- Appeal route.
- Process for Proof Card removal and global suppression if required.
- Backup deletion proof process.
