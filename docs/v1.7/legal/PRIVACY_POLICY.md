# RentaSweep Privacy Policy

Review draft for legal counsel. NOT reviewed and NOT approved for publication.
Last updated: [OWNER TO SUPPLY: publication date].
Effective date: [OWNER TO SUPPLY: publication date].
Service: RentaSweep, including the public website, web workspace, command line client, Owner HQ, discovery and website-audit features, and Proof Cards.

## 1. Who operates RentaSweep

RentaSweep is operated by [OWNER TO SUPPLY: full legal name of the operator], an individual or entity established in [OWNER TO SUPPLY: country], with a lawful service address for legal notices at [OWNER TO SUPPLY: address, if required]. RentaSweep is a product name. It is not a separate legal person unless a legal entity is formed and identified here.

Privacy contact: [OWNER TO SUPPLY: monitored privacy email address]. The product currently shows `rentasweep.app@gmail.com` as its support address; the owner must confirm this mailbox is monitored before publication.
Legal notices: [OWNER TO SUPPLY: address or email route for legal notices].
Data protection officer: [OWNER TO CONFIRM: no DPO has been appointed; appoint one if required by applicable law, and add contact details here].
Representative: [OWNER TO CONFIRM: whether a local representative is required in any market, and details if so].

If the service moves to a registered company or other legal entity, this policy will identify the new operator and explain the transition where required.

## 2. Scope

This policy explains how personal data is processed when you visit the public website, create or use an account, use the web workspace or CLI, submit a payment or support request, publish or open a Proof Card, or contact us about privacy or do-not-contact requests. It also explains how business contact details can appear in discovery and audit records.

This policy does not replace a customer's own notices to people whose information the customer collects, exports, stores or contacts. Customers remain responsible for their own outreach and downstream use, subject to the actual roles of the parties and applicable law.

## 3. Data we process

The exact data depends on the features used. This list matches the current D1 schema and Worker handlers.

### Account and authentication data
- Email address, name if entered, plan, role, account status, language or country preference if entered, referral code and allowed country list.
- License key and API key hash where issued; referral relationships; agency profile fields (agency name, contact, booking URL) if entered; webhook URL if configured by the customer.
- Hashed sign-in one-time codes and magic-link tokens, expiry and use time. We do not store plaintext codes or passwords.
- Device pairing records: device identifier, device hash, device name, last seen time and revocation time.
- Signed session cookies and session nonces, token version and security events.
- Usage counters, daily and monthly reset markers, GOD-TIER usage count and the usage ledger rows (event type, meter, quantity, lead or job reference, idempotency key, metadata, timestamp).

### Workspace and service-use data
- Discovery job requests and results: selected countries, locations and niches, search mode, target, provider attempts, candidate records, counts, errors and warnings.
- Lead records saved by a customer: business name, category or niche, country, zone, website and domain, public business phone and email where available, social profiles, rating and review count, public audit findings, friction score and evidence references, technical observations from public pages, customer pipeline status, notes, deal value, tags, follow-up fields, outreach links and Proof Card view count and last viewed time.
- Audit target URLs and technical facts fetched from public pages needed to produce an audit.
- Do Not Contact entries: normalized domain, phone number, reason and timestamp.
- Workspace configuration, saved views, saved discovery locations and preferences. Named saved locations store the location name, raw place text, country code, latitude, longitude and radius in D1. Saved views and theme live in browser local storage, not in our database.
- Optional customer-supplied discovery provider keys (BYOK): the provider name, an encrypted key value, a masked display value and timestamps. The full key is never returned to the browser or written to audit events. The key is sent only to the selected provider when the customer runs discovery.

### Payments and billing data
- Payment records: user reference, provider or rail label, transaction reference, amount, requested plan, status, reviewer note and timestamps.
- Upgrade requests: contact handle, transaction reference, method, status, note and timestamps.
- We do not store full card numbers in the application database. Any hosted checkout provider handles card data on its own pages under its own terms. [OWNER TO CONFIRM: live payment providers, merchant of record, and whether any payment data reaches Worker logs or email.]

### Device, security and operational data
- IP address and request metadata processed in memory for rate limiting, abuse prevention and security checks. The Worker's in-memory rate-limit counters are short lived; Cloudflare may process request logs and metadata under its own terms. [OWNER TO CONFIRM: Cloudflare account log retention settings.]
- Security and admin audit events: kind, detail, actor, action, metadata and timestamp. Administrative actions record actor identity or an admin IP label and may include request identifiers.
- Error and diagnostic responses returned to the client. No dedicated error-monitoring or analytics vendor is wired in product code.

### Support and communications
- Messages, attachments and information you send to support, privacy, abuse or legal contacts.

### Cookies and similar technologies
See `COOKIE_NOTICE.md`. The product sets only strictly necessary authentication cookies, uses browser local storage for preferences, and has no advertising or third-party analytics cookies in product code. Proof Card pages request fonts from Google, which discloses the visitor IP address to Google.

## 4. Information about businesses and their contacts

RentaSweep helps customers find businesses and assess publicly observable website friction. A business record can include information about an identifiable person, for example a sole trader, named professional, direct phone number or named work email. Information does not stop being personal data only because it relates to a business.

Sources can include public business websites, search and map results returned by discovery providers, business directories, customer submissions and data the customer adds. Public availability does not make every collection or reuse lawful. We do not intend to collect sensitive personal data such as health, biometric, financial account, government identity or children's data for lead discovery. Customers must not use the service to collect or infer sensitive traits.

Where RentaSweep processes lead data on behalf of a customer, the customer decides which businesses to search, save, export and contact. RentaSweep processes that data to provide the workspace, subject to the customer contract and this policy. RentaSweep acts independently for account, security, billing, legal compliance and service integrity.

## 5. Why we use data

- Create, authenticate and secure accounts, including one-time codes, magic links, sessions and device approval.
- Provide discovery, website audit, lead management, Proof Card and export features.
- Maintain workspaces, jobs, saved records and usage accounting.
- Process payments, plan activation, refunds and support requests.
- Prevent fraud, abuse, spam, quota manipulation and unauthorised access.
- Keep audit logs, debug failures and maintain service reliability and security.
- Respond to privacy, do-not-contact and legal requests and meet legal obligations.
- Send essential service notices. Optional marketing email is not currently sent by product code; if added, it needs a lawful basis and a working opt-out.

We do not sell personal data or use customer workspace data for unrelated advertising or model training.

## 6. Legal bases and jurisdiction notes

The lawful basis depends on the person, data, purpose, jurisdiction and role of RentaSweep. Bases that may apply include performance of a contract, compliance with law, consent and legitimate interests where recognised and properly assessed. This policy does not claim one basis applies everywhere.

Bangladesh: the Personal Data Protection Act, 2026 (Act No. 63 of 2026) is published on the official Bangladesh Laws portal. The owner and counsel must read the authentic Bangla text, commencement provisions, implementing rules and regulator guidance before relying on any specific obligation. [OWNER TO CONFIRM: counsel analysis of lawful basis, cross-border transfer under section 29 and any registration or audit duties.]

United Kingdom and European Union: where UK GDPR, the Data Protection Act 2018, EU GDPR or ePrivacy rules apply, additional transparency, lawful-basis, direct-marketing, transfer and rights requirements can apply. Public pages and audit reports are not legal advice about outreach. Customers remain responsible for marketing law compliance in their markets.

Other markets: [OWNER TO CONFIRM: whether the service actively targets residents in the United States, Canada, Australia, Singapore, UAE, Saudi Arabia or elsewhere. Local review is needed before active targeting.]

## 7. How we share data

- Cloudflare: hosting, static assets, Workers runtime, D1 database and Cache API. [OWNER TO CONFIRM: production account, D1 location and contract terms.]
- Discovery providers: Serper and SerpApi when configured, and a DuckDuckGo free fallback in code. Search queries (location, niche, category) are sent to the provider selected for the job. Provider results may include business contact data. [OWNER TO CONFIRM: which providers are enabled in production and their data-rights terms.]
- Email delivery: Resend or Brevo when configured, receiving the recipient email address, sign-in code and magic link. [OWNER TO CONFIRM: production provider and sender domain.]
- Payments: the payment rail used for a transaction receives the payment details you send. LemonSqueezy is supported through a webhook when enabled. [OWNER TO CONFIRM: production payment provider and merchant of record.]
- Customer-configured webhook: if a customer sets a webhook URL, lead and Proof Card view events can be sent to that URL at the customer's direction.
- Proof Card: a Proof Card at `/p/:id` is public to anyone with the link. It shows the business name and persisted audit findings for that lead. It does not show customer notes, deal values or account email unless the owner changes the card. [OWNER TO CONFIRM card fields before publication.]
- Fonts on Proof Cards: Google Fonts receives the visitor IP address when the card loads.
- Professional advisers, regulators, courts or law enforcement where disclosure is required or necessary to protect rights and safety.
- A successor in a genuine business transfer, subject to applicable law and safeguards.

We do not authorise vendors to use customer workspace data for their own unrelated purposes. Actual vendor terms and settings control; processor terms must be executed where required.

## 8. International transfers

RentaSweep uses Cloudflare infrastructure and may use providers that process data outside the data subject's country. [OWNER TO CONFIRM: actual processing and storage countries, Cloudflare D1 location, subprocessor locations and the transfer mechanism required in each market.] We will use an applicable lawful transfer route and safeguards where required. Nothing here should be read as a claim of adequacy or a specific transfer mechanism without that confirmation.

## 9. Retention

We keep data only as long as needed for the purposes above, legal obligations, dispute resolution, security and record keeping. `RETENTION_SCHEDULE.md` records what the code does now and which periods the owner must set.

Implemented behaviour in the current Worker:
- Sign-in tokens expire after 15 minutes; used tokens are rejected. `data-ops/purge-expired` removes expired or used tokens, expired device codes, revoked session markers older than 31 days and old signing nonces older than 7 days.
- Proof Card views update a counter and last viewed time on the lead row.
- No automatic expiry is implemented for accounts, leads, DNC entries, jobs, events, usage ledger rows or payment records. Owner and counsel must set those schedules.

Deletion from active D1 rows does not immediately remove Cloudflare backups or point-in-time recovery copies, provider-side records or customer webhook deliveries. [OWNER TO CONFIRM: backup retention and deletion procedure.]

## 10. Security

The service uses signed HttpOnly session cookies, HMAC-signed CLI requests, admin authentication for HQ, tenant scoping on records, rate limits, an SSRF guard on website fetches and least-privilege configuration in code. Secrets are held in deployment environment variables, not in the repository. No internet service can guarantee absolute security. [OWNER TO CONFIRM: production access controls, email account security, backup restore tests and incident response capacity.] No security certification is claimed.

## 11. Your rights and choices

Depending on applicable law, you may have the right to access, correct, delete, restrict, port, withdraw consent, object to processing or marketing, and complain to a supervisory authority. Rights can have exceptions and need identity verification.

Contact [OWNER TO SUPPLY: monitored privacy email] with the subject "RentaSweep Privacy Request". Tell us whether you are an account user, a business contact in a record, or a person included by a customer. Do not send passwords, codes, full card numbers or government ID unless we ask through a justified secure process.

If RentaSweep processes data on behalf of a customer, we may refer the request to that customer or assist them under the contract. We will not promise direct deletion where the law requires us to route the request.

For a direct marketing objection or a request not to be re-contacted, use the same contact or the customer's do-not-contact route. A customer can add a domain or phone to its workspace DNC list; a minimal suppression record can remain to honour the request. `DATA_SUBJECT_RIGHTS_PROCEDURE.md` holds the operating procedure.

## 12. Children

RentaSweep is a business service and is not intended for children. Do not create an account for a child or submit children's personal data. If we learn such data was collected contrary to applicable law, we will assess and take appropriate steps.

## 13. Automated processing and audit scores

RentaSweep generates rule-based website-friction scores, findings and summaries from public page evidence using audit rules version 9.0.0. These are heuristic operational assessments, not determinations about a person's credit, employment, housing, insurance, health or legal status. Scores can be incomplete or wrong and should be checked by a human. No machine-learning profiling or automated consequential decision-making is implemented. [OWNER TO CONFIRM: update this section before adding any AI feature.]

## 14. Changes

We may update this policy when the service, vendors, law or processing changes. We will update the date and give extra notice where required. Material changes will not be applied retroactively where the law prohibits it.

## 15. Contact and complaints

Privacy contact: [OWNER TO SUPPLY: operator legal name and monitored email].
Legal address: [OWNER TO SUPPLY: address for notices, if required].
Supervisory authority: depends on the person's location and applicable law. We do not claim registration with any regulator. [OWNER TO SUPPLY: regulator details for the operator's country after counsel review.]

## Publication blockers

- Complete every placeholder above.
- Confirm production providers, payment rails, Cloudflare configuration, storage locations and transfer mechanisms.
- Confirm the cookie and font disclosure matches production and decide on self-hosting fonts.
- Set retention periods and backup deletion steps.
- Obtain qualified legal review, including Bangladesh Act 2026 analysis and market-specific review for active target markets.
- Publish only after owner approval and add live page and link checks.
