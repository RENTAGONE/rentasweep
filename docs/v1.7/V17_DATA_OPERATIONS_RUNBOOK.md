# V1.7 data operations runbook

Date: 2026-12-23
Audience: owner and authorized HQ operator.
Scope: access requests, deletion requests, expired-row cleanup, backup awareness and evidence. This runbook does not replace legal review or the privacy drafts in `docs/v1.7/legal/`.

## What the Worker does and does not cover

Covered by Owner HQ endpoints:

- Active D1 rows for the account across users, leads, dnc_list, jobs, usage_ledger, devices, auth_tokens, payments, upgrade_requests, events, sessions, referrals, device_codes and branches.
- Expired or used auth tokens, expired device codes, revoked session markers older than 31 days and old signing nonces.

NOT covered by Worker deletion:

- Cloudflare D1 backups and point-in-time recovery copies. These are outside Worker control. The backup retention window and expiry must be checked in the Cloudflare dashboard and recorded.
- Provider-side copies: Serper or SerpApi requests, email provider message logs, payment provider records, optional Discord ops notices, optional owner proof-view webhooks and any customer-configured webhook deliveries.
- Logs or copies the owner keeps outside D1 (for example browser test evidence or support mailboxes).

The summary endpoint and delete response both state this limitation. Never tell a data subject that everything is erased until the backup and provider steps are completed and recorded.

## HQ access

All endpoints require the admin secret header or signed admin session in addition to the OWNER console gate. The admin secret is entered in the HQ gate and not stored in the browser. Use a named operator account where possible and record who performed each action in the request ticket.

## 1. Access request (export)

1. Verify the requester's identity using the procedure in `docs/v1.7/legal/DATA_SUBJECT_RIGHTS_PROCEDURE.md`. At minimum confirm control of the account email or an equivalent owner-approved method. Record verification evidence without copying secrets.
2. In HQ, open the Data tab, enter the exact account email in the export form and run Export account data. Or call `POST /api/admin/data-ops/export-user` with `{"email":"..."}`.
3. The response bundle contains: exported_at, user (without `api_key_hash`), leads, dnc_list, jobs, devices (hashes truncated), usage_ledger, payments, upgrade_requests, referrals as_referrer and as_referred, and events. The action writes `admin_data_ops_export` with table counts.
4. Review the bundle for third-party personal data (for example a lead contact or note) and redact where rights of others apply, following counsel-approved policy.
5. Deliver through an owner-approved secure channel and delete temporary copies after delivery. Do not paste the bundle into chat or public tickets.
6. Record in the request log: request date, verification method, export timestamp, operator, delivery method, closure date.
7. If the account is not found, export returns 404. Record that result rather than inventing data.

## 2. Deletion request

1. Verify identity as above. Confirm whether the requester is the account owner, a branch member or a branch owner. Deleting a branch owner with other members returns 409 `BRANCH_HAS_MEMBERS`; reassign or remove members first or handle by owner-approved procedure.
2. Export first if the owner wants a copy or if required by policy. Save the export outside the repository with a short retention period. Do not export the data of other users.
3. OWNER accounts cannot be deleted from HQ: 403 `OWNER_PROTECTED`. Deleting an OWNER requires a direct database procedure with a backup and two-person check, never an HQ button.
4. In HQ Data tab, enter the exact account email and the exact email again in confirm, plus a reason of at least 3 characters, and run Delete account data. Or call `POST /api/admin/data-ops/delete-user` with `{"email":"...","confirm_email":"...","reason":"..."}`. Wrong confirm returns 400 `CONFIRM_REQUIRED`; short reason returns 400 `INVALID_INPUT`; missing user returns 404.
5. The action deletes active D1 rows in one batch and writes `admin_data_ops_delete_user` with a removed-row map, reason and scope note. It is irreversible from HQ.
6. Verification:
   - Export the account again; expect 404.
   - Optionally query `/api/admin/usage/reconcile?q=<email>`; expect no rows.
   - Confirm the account can no longer sign in.
   - Check the audit event exists in Security or by `GET /api/admin/security?kind=admin_data_ops_delete_user`.
7. Backup step (owner only): check Cloudflare D1 backup and point-in-time recovery retention. If backups still contain the rows, record the expiry date and ensure they age out under the documented schedule, or follow the owner's approved backup deletion procedure. Also check provider dashboards (email logs, payment records, ops notices, webhooks) and record what remains and its expiry. Only then close as complete with the correct scope wording.

## 3. Expired-row cleanup

1. Open Data tab and review cleanup candidates from `GET /api/admin/data-ops/summary`: expired_auth_tokens, expired_device_codes, expired_revoked_sessions.
2. Run `POST /api/admin/data-ops/purge-expired` or the HQ button. It deletes expired or used auth tokens, expired device codes, revoked session markers older than 31 days and signing nonces older than 7 days, then writes `admin_data_ops_purge` with counts.
3. This is routine hygiene, not a substitute for a deletion request. Usage ledger and events are kept for audit and reconciliation and have no automatic expiry. Define owner retention periods for leads, events and usage ledger before claiming a retention limit.
4. Re-run the summary and record counts removed, operator and timestamp.

## 4. Backup, restore and rollback awareness

- Before any staging or production migration or bulk delete, take a D1 export and store it outside the repository. Test restore on staging, not production.
- The Worker cannot delete Cloudflare backups or point-in-time recovery copies. Account deletion is therefore incomplete until the backup retention window is handled and recorded.
- If a deletion was made in error, the only recovery is restoring from a backup taken before the action, which also reverts unrelated data written since that backup. Treat HQ delete as irreversible without a verified fresh backup.
- For code rollback see `V17_MIGRATION_AND_ROLLBACK.md`.

## 5. Local verification and known gaps

- `tests/test_v17.mjs` verifies export strips `api_key_hash`, delete requires matching confirm email and reason, delete removes rows, export after delete returns 404, OWNER is protected, branch-with-members is refused, purge runs and events are written.
- `tools/verify_v17_staging.mjs` exercises export, wrong confirm, delete and post-delete 404 against a running Worker with a disposable user and cleans up its own test accounts. Run it on remote staging when available.
- `tools/verify_v17_staging.mjs` does not test OWNER delete refusal or branch-member refusal against the remote D1; those are covered locally in `tests/test_v17.mjs` and code review.
- Backup deletion and provider-side copy confirmation remain manual owner procedures. No automation exists and none is claimed.
- Retention periods for events, usage ledger, leads, support mailboxes and backups are owner decisions tracked in `docs/v1.7/legal/RETENTION_SCHEDULE.md`.

## 6. Request log template

| Field | Value |
| --- | --- |
| Request ID and date | |
| Type (access, deletion, correction, objection) | |
| Account email and user id | |
| Identity verification method | |
| Operator | |
| Export timestamp or delete timestamp | |
| Rows removed or tables exported | |
| Backup retention expiry recorded | |
| Provider copies checked | |
| Response sent date and channel | |
| Closed by and date | |
