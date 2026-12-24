# Acceptable Use, Do Not Contact and Customer Responsibilities

Review draft for legal counsel. NOT reviewed and NOT approved for publication.
Applies to the RentaSweep website, workspace, CLI, API, Owner HQ and Proof Cards.

## A. Acceptable use policy

RentaSweep may be used for legitimate business-to-business prospect research, public website quality assessment and customer relationship workflows. You must independently assess whether each use, data source and communication channel is lawful for you and your prospects.

You must not use RentaSweep to:
- Collect data unlawfully, bypass access controls, use stolen credentials, evade CAPTCHAs or avoid provider rate limits.
- Harass, threaten, stalk, dox, intimidate or discriminate against any person, or infer sensitive traits.
- Collect or target children's data or sensitive personal data for prospecting.
- Send spam, deceptive outreach, phishing or malware, impersonate another person or make unlawful calls or messages.
- Make credit, employment, housing, insurance, education, healthcare or similarly consequential eligibility decisions about a person.
- Re-identify anonymised data, sell or redistribute data contrary to provider licences, or use data outside the scope of a source's terms.
- Circumvent do-not-contact or opt-out suppression, account quotas, tenant isolation, admin access or security controls.
- Misrepresent audit findings, scores or Proof Cards as guarantees of lost revenue or as verified facts when the tool only reports heuristic indicators.

We may rate-limit, suspend or terminate access for abuse, preserve relevant security evidence and respond to lawful requests. [OWNER TO SUPPLY: appeal contact and process.]

## B. Do-not-contact model in this build

Do not contact (DNC) is not the same as account deletion. In the current build, DNC is a per-account suppression list:
- A workspace user can add a domain or phone with a reason. The Worker normalises the domain and phone and stores it in the `dnc_list` table for that account.
- The Worker checks DNC on manual lead add, lead sync, discovery candidate saving, export and webhook push. A blocked item is refused or skipped with a count and no quota charge.
- The CLI keeps a local DNC list in the account folder and can sync with the signed `/api/dnc` endpoint. Local entries are merged into the local list, and pushes update the server list when a session and secret are available.
- A user can delete a DNC entry. Deleting a DNC entry is not a privacy deletion of the lead record.
- Proof Cards remain publicly reachable by link unless the owner or customer removes the underlying lead or the card capability changes. DNC does not automatically unpublish an existing Proof Card. [OWNER TO CONFIRM: whether DNC should also block Proof Card access in a later change.]

Current limits:
- DNC is scoped to one account. There is no cross-tenant global suppression ledger, no national telephone or email preference service registration, and no automatic customer notification. A customer's own outreach tooling must still honour its own suppression list and applicable marketing law.
- DNC suppression does not by itself make an outreach campaign lawful. Customers must confirm lawful basis, notices and channel rules.
- Retention of DNC entries and deletion requests needs an owner-approved period. See `RETENTION_SCHEDULE.md`.
- A global suppression record with authority levels, review dates and appeal is Phase 1.1 backlog, not a promise of the current build.

## C. Customer responsibilities

1. Use the service only in markets and for data sources you have assessed as lawful.
2. Provide any notices and obtain any permissions required for your outreach and data collection.
3. Maintain your own suppression records and honour objections, opt-outs and do-not-call or do-not-email rules.
4. Do not rely on a heuristic score as the sole basis for a consequential decision or a factual claim about a business. Verify audit evidence and contact details before outreach.
5. Keep account credentials, API keys, sign-in codes and webhook URLs private.
6. Export and store lead data securely. You control exports and webhook destinations.
7. Report suspected misuse or security incidents to [OWNER TO SUPPLY: abuse contact].

## D. Enforcement notes

- The Worker enforces per-account tenant scoping on leads, DNC, jobs, branches and usage routes.
- Owner HQ can suspend an account, revoke keys, rotate sessions, kick devices, export account data and delete active account rows. These actions write audit events.
- Suspension and deletion do not automatically remove Cloudflare backups or copies already delivered to a customer webhook. See the data operations runbook.

## E. Open legal questions for counsel

- Whether any active market requires additional notice, consent, legitimate-interest assessment or registration before this service can be offered there.
- Whether Proof Cards should be treated as marketing communications or public audit reports in each market.
- Retention and lawful basis for minimal DNC suppression records, including after an account is deleted.
- Whether a global cross-tenant suppression capability is required before any market launch.
