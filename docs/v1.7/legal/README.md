# RentaSweep Phase 1 legal handoff

Status: review drafts prepared for qualified legal counsel. NOT reviewed, NOT approved for publication.
Prepared: 2026-12-23.
Product baseline: repository commit `b9b455a` plus the V1.7 Phase 1 completion worktree on branch `freebuff/5e57152988fded2a0f00c4c5`.
These are not legal advice and do not by themselves make the service compliant.

## Documents in this folder

| File | Purpose | Publication state |
| --- | --- | --- |
| `PRIVACY_POLICY.md` | Operator privacy notice covering the website, workspace, CLI, HQ, Proof Cards and API | Draft for counsel; placeholders open |
| `TERMS_OF_SERVICE.md` | Contract terms for accounts and paid plans | Draft for counsel; liability, indemnity and governing law open |
| `ACCEPTABLE_USE_AND_DNC.md` | Acceptable use, do-not-contact model and customer responsibilities | Draft for counsel |
| `COOKIE_NOTICE.md` | Actual cookies, local storage and third-party requests found in source | Draft for counsel; verify production build and consent position |
| `REFUND_AND_CANCELLATION.md` | Refund and cancellation policy | Draft for counsel; payment mechanics and seller identity open |
| `DATA_PROCESSING_ADDENDUM_TEMPLATE.md` | DPA template for customer workspace data where RentaSweep acts as processor | Template only; not executed |
| `SUBPROCESSOR_REGISTER.md` | Vendors and infrastructure wired or possible in code | Draft; production configuration and contracts to confirm |
| `RETENTION_SCHEDULE.md` | Implemented retention behaviour and proposed owner-set periods | Draft; several periods open |
| `DATA_SUBJECT_RIGHTS_PROCEDURE.md` | Intake, identity checks, routing and response workflow | Draft; owner contact and capacity open |
| `BREACH_RESPONSE_PROCEDURE.md` | Severity, containment, notification assessment and evidence | Draft; legal deadlines per jurisdiction open |
| `PROOF_CARD_PUBLIC_NOTICE.md` | Public-facing statement for `/p/:id` Proof Cards | Draft; put on the card after approval |
| `CONTACT_AND_SUPPORT.md` | Support, privacy and abuse contact routes | Draft; owner must confirm monitored addresses |
| `SOURCES_AND_RESEARCH_NOTES.md` | Official-source research index used for reconciliation | Research index only |

## Placeholders the owner must supply before publication

Search for `[OWNER TO SUPPLY` and `[OWNER TO CONFIRM` in this folder.

1. Operator full legal name, legal form (individual or registered entity), country of establishment and lawful service address for notices, if required. RentaSweep is a brand name; no entity or address is invented here.
2. Monitored privacy, support and abuse email addresses. Product code shows `rentasweep.app@gmail.com` as the default support address; the owner must confirm it is monitored and whether a separate privacy address exists.
3. Whether a data protection officer, local representative or EU/UK representative is required, and their details if so.
4. Which payment rails are live in production, who is the merchant of record, how payment is confirmed, cancellation mechanics, taxes and currency. The application code supports manual rails (bKash, Nagad, USDT, Payoneer labels configured by the owner) and an optional LemonSqueezy webhook. Do not describe a rail as live unless the owner confirms it.
5. Actual production configuration of Cloudflare (including D1 location), discovery providers, email provider, and whether any optional Discord ops webhook is enabled.
6. Actual retention periods where the code has no automatic expiry. Proposed periods are marked in `RETENTION_SCHEDULE.md`.
7. Whether the United Kingdom, European Union or other non-Bangladesh markets are actively targeted. This changes transfer, representative and marketing analysis.

## Facts verified from source for this reconciliation

- Accounts use email one-time codes and magic links, hashed tokens, signed HttpOnly session cookies and device approval. No passwords are stored.
- Workspace data in D1 includes leads, DNC entries, jobs, usage ledger, devices, events, payments, upgrade requests, referrals and branch records. Tables are listed in `cloudflare_app/schema.sql`.
- Lead records can include public business contact data. Website audits fetch public pages with an SSRF guard and do not submit forms, create accounts or make payments.
- Public Proof Cards at `/p/:id` render persisted audit findings for a lead. On non-bot GET requests the server increments a view counter and sets `last_viewed_at` on the lead row. No IP address, cookie or per-view log is stored by this view counter.
- Cookies in use: `rs_session` and `rs_admin_session`. Browser local storage keys: `rs_theme`, `rs_saved_views`, `rs_default_country`, `rs_onboarding_dismissed`, and legacy `rs_email` in the shared `ui.js` helper. The built React pages do not set `rs_email`; the owner console helper reads it if present. No advertising or third-party analytics cookie is set by product code.
- Proof Card pages load fonts from `fonts.googleapis.com` and `fonts.gstatic.com`; this sends the visitor IP address to Google. The built public React pages do not load Google Fonts. The owner must decide whether to self-host fonts or disclose Google as a recipient.
- Service worker `/sw.js` caches only `/offline`, `/styles.css`, `/ui.js` and `/icon.svg`.
- Email delivery uses Resend or Brevo through server secrets. Discovery uses Serper, SerpApi and a DuckDuckGo free fallback through server secrets or CLI keys. No analytics, error-monitoring or enrichment vendor is wired.
- Account export and deletion helpers exist in Owner HQ (`data-ops/export-user`, `data-ops/delete-user`). They act on active D1 rows only and explicitly do not remove Cloudflare backups or provider-side copies. The backup deletion step is a manual owner procedure.
- DNC is a per-account list. There is no cross-tenant global suppression ledger in this build.

## Gates before publication

1. Owner completes every placeholder above.
2. Qualified counsel reviews each document, especially Bangladesh Personal Data Protection Act 2026 analysis, UK/EU transfer and representative questions, liability and governing law, and payment disclosures.
3. Public pages, Proof Card notice and footer links are updated from the approved versions; current `/privacy` and `/terms` pages are short summaries, and `/refund` and `/cookies` are also summaries.
4. Refund and cancellation mechanics match checkout text.
5. A production cookie and network scan confirms the inventory in `COOKIE_NOTICE.md`.
6. The support and privacy mailbox is monitored and a request log exists.

## Current public pages

`/privacy`, `/terms`, `/refund` and `/cookies` are served by the React site from `frontend/src/features/site/content.ts`. They are short customer-facing summaries, not the full reviewed policies. Acceptable use, DPA, subprocessor register, retention schedule, rights procedure, breach procedure and Proof Card notice are not yet published as separate public pages. Publishing them requires owner and counsel approval.

## Phase 1 completion reconciliation (2026-12-23)

The source was rechecked after the Phase 1 completion work. These facts are now reflected in the drafts:

- New D1 tables: `saved_locations` (location name, raw input, country code, coordinates, radius), `user_provider_keys` (provider, encrypted key, masked value, timestamps) and taxonomy lifecycle tables (`taxonomy_items`, `taxonomy_revisions`).
- Optional BYOK provider keys are encrypted at rest, never returned in full, and are used only when the customer runs discovery. Serper and SerpApi are the supported BYOK providers.
- DataForSEO is evaluated but not connected in Phase 1. No credentials, account or data transfer exists.
- The geocoder resolves places from stored country packs and explicit coordinates. It does not call an external geocoding vendor.
- Discovery job state, checkpoints, failures and retries are stored in the existing `jobs` table and audit `events`.
- Export and deletion cover active D1 rows. Cloudflare backups and provider-side copies remain a manual owner step.

External owner gates remain: placeholders, qualified counsel review, publication approval, production configuration confirmation, and production cookie or network scan. No publication occurred in this work.
