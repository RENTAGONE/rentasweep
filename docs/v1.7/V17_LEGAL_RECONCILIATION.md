# V1.7 legal reconciliation

Date: 2026-12-23
Status: reconciled drafts prepared for qualified legal review. NOT reviewed by counsel, NOT published, NOT legal advice. Gate G10 remains BLOCKED for publication.

## What exists now in the repository

Fourteen ASCII handoff documents are in `docs/v1.7/legal/`:

1. `README.md` - index, publication state, owner placeholders, source-verified facts, gates before publication.
2. `PRIVACY_POLICY.md` - operator privacy notice covering site, workspace, CLI, HQ, Proof Cards and API.
3. `TERMS_OF_SERVICE.md` - account and paid plan terms with liability, indemnity and governing law left for counsel.
4. `ACCEPTABLE_USE_AND_DNC.md` - acceptable use, do-not-contact model and customer responsibilities.
5. `COOKIE_NOTICE.md` - actual cookies, local storage and third-party requests found in source.
6. `REFUND_AND_CANCELLATION.md` - refund and cancellation policy.
7. `DATA_PROCESSING_ADDENDUM_TEMPLATE.md` - DPA template where RentaSweep acts as processor; not executed.
8. `SUBPROCESSOR_REGISTER.md` - vendors and infrastructure wired or possible in code.
9. `RETENTION_SCHEDULE.md` - implemented retention behaviour and proposed owner-set periods.
10. `DATA_SUBJECT_RIGHTS_PROCEDURE.md` - intake, identity checks, routing and response workflow.
11. `BREACH_RESPONSE_PROCEDURE.md` - severity, containment, notification assessment and evidence.
12. `PROOF_CARD_PUBLIC_NOTICE.md` - public statement for `/p/:id` Proof Cards.
13. `CONTACT_AND_SUPPORT.md` - support, privacy and abuse contact routes.
14. `SOURCES_AND_RESEARCH_NOTES.md` - official-source research index used for reconciliation.

The source drafts in the V1.5 ZIP were extracted to workspace `scratch_v15/` for reading. That scratch folder is deleted before handoff; the reconciled repository documents above are the working handoff. Long dashes were removed; an ASCII scan of `docs/v1.7/**/*.md` reports 0 non-ASCII files.

## Live site state

`/privacy`, `/terms`, `/refund` and `/cookies` are short customer-facing summaries rendered from `frontend/src/features/site/content.ts`. `/refund` and `/cookies` are new in V1.7 and linked from the footer and sitemap. Existing repository tests still require rentasweep.app@gmail.com, account deletion language, refund policy, 14 days, 7 days and 10 business days text. The full drafts are NOT yet published as separate pages. Acceptable use, DPA, subprocessor register, retention schedule, rights procedure, breach procedure and Proof Card notice are not published pages.

## Facts reconciled against source

- Cookies: `rs_session` (30 days, Lax) and `rs_admin_session` (2 hours, Strict). Browser local storage: `rs_theme`, `rs_saved_views`, `rs_default_country`, `rs_onboarding_dismissed`, plus legacy `rs_email` read by shared `ui.js`; built React pages do not set it. No advertising or analytics cookie is set by product code.
- Third-party requests: Proof Card pages load Google Fonts from `fonts.googleapis.com` and `fonts.gstatic.com`, sending visitor IP to Google; built public React pages do not. Owner must decide self-hosting or disclosure.
- Service worker `/sw.js` caches only `/offline`, `/styles.css`, `/ui.js` and `/icon.svg`.
- Accounts use email one-time codes and magic links, hashed tokens, signed HttpOnly session cookies and device approval; no passwords stored.
- Data in D1: users, branches, devices, leads, DNC entries, jobs, country packs, payments, sessions, events, auth tokens, device codes, upgrade requests, referrals and usage ledger.
- Proof Card view counter updates `leads.proof_views`, `last_viewed_at` and `hot_view` on non-bot GET; optional owner webhook `proof.viewed`. No IP or cookie is stored by the view counter. Owner webhook delivery is outside Worker deletion control.
- Audit fetches public pages with SSRF guard, no form submit, booking, account creation or payment.
- Email uses Resend or Brevo through server secrets; failure returns 502 and an event. Not tested live.
- Discovery uses Serper, SerpApi and DuckDuckGo fallback; provider terms and storage rights are not reviewed.
- Payments: manual rails plus optional LemonSqueezy webhook; seller identity, live rails, merchant of record and tax position need owner confirmation.
- Account export and deletion in Owner HQ act on active D1 rows only. Cloudflare backups, point-in-time recovery copies, provider-side copies and customer-configured webhook deliveries are not deleted by the Worker. Backup deletion is a manual owner procedure documented in the data operations runbook.
- DNC is per-account; there is no cross-tenant global suppression ledger in this build.
- No analytics, error monitoring, geocoding or enrichment vendor is wired.
- Identity: no company registration, address, DPO or representative is invented in product copy. Owner must supply real details.

## Owner placeholders before publication

Search for `[OWNER TO SUPPLY` and `[OWNER TO CONFIRM` under `docs/v1.7/legal/`. The open items are:

1. Operator full legal name, legal form, country of establishment and lawful service address.
2. Monitored privacy, support and abuse email addresses; confirm rentasweep.app@gmail.com is monitored and whether a separate privacy address exists.
3. Whether a DPO, local representative or EU or UK representative is required and their details.
4. Live payment rails in production, merchant of record, payment confirmation, cancellation mechanics, taxes and currency.
5. Actual production configuration of Cloudflare, discovery providers, email provider and optional Discord ops webhook.
6. Actual retention periods where code has no automatic expiry; proposed periods are marked in the retention schedule.
7. Which markets are actively targeted (Bangladesh, UK, EU, US, others); this changes transfer, representative and marketing analysis.

## Research index

`SOURCES_AND_RESEARCH_NOTES.md` records official sources checked on 2026-12-23 for Bangladesh, EU/EEA, UK, US, Singapore, Australia, Canada, UAE and geospatial candidates, with handling rules: re-check current text and effective dates, do not claim compliance in product copy, do not treat research as launch approval. Key items include Bangladesh Personal Data Protection Act 2026 (Act No. 63 of 2026) with commencement and rules to confirm, GDPR and ePrivacy, UK GDPR and PECR with Data (Use and Access) Act 2025 changes to confirm, and state privacy laws in the US.

## Gates before publication

1. Owner completes every placeholder.
2. Qualified counsel reviews each document, especially Bangladesh PDPA 2026 analysis, UK and EU transfer and representative questions, liability and governing law, and payment disclosures.
3. Public pages, Proof Card notice and footer links are updated from approved versions.
4. Refund and cancellation mechanics match checkout text.
5. A production cookie and network scan confirms the inventory in the cookie notice.
6. Support and privacy mailboxes are monitored and a request log exists.
7. Owner approves publication. Publishing requires owner and counsel approval and live route and link tests.

## Launch gate statement

Do not launch publicly with broken legal links, placeholder identity presented as fact, invented vendors, unverified data-processing claims or promised rights workflows that do not exist. G10 stays BLOCKED until counsel review and owner approval are recorded.
