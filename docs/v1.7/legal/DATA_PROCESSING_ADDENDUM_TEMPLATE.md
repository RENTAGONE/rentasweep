# RentaSweep Data Processing Addendum Template

Template only. Use only where RentaSweep acts as a processor or service provider for customer personal data. Obtain jurisdiction-specific legal review before use. NOT executed.

## Parties

- Customer, acting as controller: [TO BE COMPLETED: legal name, registration details and address].
- Processor: [OWNER TO SUPPLY: operator legal name and address].
- Main agreement: [TO BE COMPLETED: Terms of Service version and date or signed order].
- Effective date: [TO BE COMPLETED].

## 1. Scope and roles

This DPA applies only to processing of Customer Personal Data by RentaSweep on documented customer instructions to provide the subscribed workspace service. The parties must separately identify processing for which RentaSweep acts as an independent controller, for example account security, billing, legal compliance, abuse prevention and service integrity.

Public-source discovery data that the customer has not saved into its workspace is not Customer Personal Data submitted by the customer; roles for that processing depend on the actual activity and applicable law. Counsel must confirm the allocation.

## 2. Processing details

- Subject matter: hosting and processing customer workspace data, leads, audit records, notes, job inputs, exports, Proof Cards and account records.
- Duration: subscription or access term plus the deletion and backup period in the retention schedule.
- Nature and purpose: storage, retrieval, organisation, deduplication, display, audit computation, export, support and security.
- Data subjects: the customer's prospects, business contacts, staff and account users.
- Data categories: business and contact identifiers, public website audit observations and customer-entered information. Sensitive or special-category data is excluded unless separately approved and lawful.
- Processing locations: [OWNER TO SUPPLY: Cloudflare D1 location and any subprocessor locations].

## 3. Customer instructions and obligations

The customer warrants that it has a lawful basis, has given required notices, respects objections and suppression, and has authority to instruct the processing. The customer determines purposes and means except for the processor's service delivery, security and legal obligations.

## 4. Processor obligations

RentaSweep will:
- Process Customer Personal Data only on documented instructions, including this DPA and the main agreement, unless law requires otherwise.
- Ensure personnel who access the data are bound by confidentiality.
- Implement appropriate technical and organisational measures described in Annex B.
- Assist with data subject requests and security incidents as described in this DPA and applicable law.
- Provide information reasonably needed to show compliance.
- Delete or return Customer Personal Data at the end of the service, subject to lawful retention and backup expiry.

## 5. Subprocessors

The current subprocessor list is in `SUBPROCESSOR_REGISTER.md`. [OWNER TO CONFIRM: production list, contracts, change-notice process and how the customer is notified of changes.] RentaSweep remains responsible for its subprocessors' performance to the extent required by law.

## 6. Security measures

The actual measures in this build are:
- Tenant scoping by user id on workspace data routes.
- Signed HttpOnly session cookies and HMAC-signed CLI requests.
- Admin authentication for Owner HQ and account state checks on admin routes.
- Request rate limits, SSRF guard on public website fetches and origin checks for cookie-authenticated writes.
- Secrets held in deployment environment variables, not in the repository.
- Audit events for privileged actions.

[OWNER TO CONFIRM: Cloudflare account security, two-factor authentication, backup and restore testing, vulnerability management, incident response capacity and access review. Do not list a control that is not implemented and tested.]

## 7. Breach assistance

RentaSweep will notify the customer without undue delay after becoming aware of a personal data breach affecting Customer Personal Data, with the available facts, likely impact, mitigation and updates. Statutory notification duties and deadlines remain the controller's responsibility where the law places them on the controller. `BREACH_RESPONSE_PROCEDURE.md` holds the internal runbook.

## 8. International transfers

[OWNER TO SUPPLY: transfer locations and the specific mechanism or safeguard required by applicable law, for example an adequacy decision or standard contractual clauses. No blanket authorisation replaces a transfer assessment.]

## 9. Audit and assistance

RentaSweep will provide reasonable evidence such as security summaries or answers to a security questionnaire. [OWNER TO CONFIRM: scope, confidentiality, frequency, cost and regulator access. Do not promise unlimited audits a single operator cannot support.]

## 10. Return and deletion

At customer choice, RentaSweep will return or delete Customer Personal Data at termination, subject to mandatory retention, dispute preservation and backup lifecycle. Deleted data must not be restored into active use after a backup recovery without reapplying the deletion. See `RETENTION_SCHEDULE.md` and the data operations runbook.

## Annexes to complete

- A. Processing details and instructions.
- B. Technical and organisational measures.
- C. Subprocessor list with processing locations.
- D. Transfer mechanism.
- E. Retention schedule.
- F. Security contact and incident contact.

## Execution blockers

- Owner must decide whether a DPA is offered to all customers or only on request.
- Actual subprocessors, locations and contracts must be verified.
- Counsel must review the clauses against EU GDPR Article 28, UK GDPR, Bangladesh law and other target markets as applicable.
- Do not present this template as executed or as making the service compliant.

## Annex: Phase 1 completion data locations

- Saved discovery locations are stored in the `saved_locations` table and are deleted with the account through HQ data operations.
- Optional customer-supplied provider keys are stored encrypted in `user_provider_keys`, are never logged in full, and are deleted on customer request or account deletion.
- Taxonomy lifecycle tables hold operational category data and no customer personal data.
- Discovery job checkpoints hold plan state and candidate results in the existing `jobs` table.

[OWNER TO CONFIRM: this annex must be reviewed by qualified counsel before execution.]
