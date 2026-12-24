# RentaSweep Subprocessor and Vendor Register

Review draft. Prepared from source inspection on 2026-12-23. Production configuration, contracts and processing locations are NOT confirmed.
Status values: WIRED IN CODE means the integration exists; it does not mean the service is enabled or verified in production.

| Vendor or service | Role | Integration point | Data categories | Status | Contract and location |
| --- | --- | --- | --- | --- | --- |
| Cloudflare, Inc. | Hosting, Workers runtime, D1 database, static assets, Cache API | `wrangler.toml`, `wrangler.staging.toml`, Worker bindings `DB` and `ASSETS` | Account data, workspace data, leads, jobs, usage ledger, events, sessions, cookies (in browser) | Wired in code. Remote staging not deployed in this work; production account not inspected | [OWNER TO CONFIRM: account, D1 location, subprocessor terms, data processing addendum] |
| Serper (serper.dev) | Search and maps discovery results | Worker `runDiscoveryWaterfall` and discovery jobs via `SERPER_API_KEY` | Query text (country, location, niche), and business listing data returned | Wired in code. Live call NOT TESTED. Configured flag only | [OWNER TO CONFIRM: production key, contract, spend cap and data terms] |
| SerpApi | Search discovery fallback and CLI user key | Worker and CLI via `SERPAPI_API_KEY` or user key | Query text and business listing data returned | Wired in code. Live call NOT TESTED | [OWNER TO CONFIRM: production key and terms. CLI user keys are not stored] |
| DuckDuckGo | Free discovery fallback | Worker and CLI HTML search | Query text and search result data | Wired in code. Earlier local check returned HTTP 403. NOT TESTED as operational | [OWNER TO CONFIRM: terms, licence and whether to keep enabled] |
| Resend | Transactional email for sign-in codes and magic links | Worker `dispatchSignInEmail` via `RESEND_API_KEY` | Recipient email, one-time code, magic link, sender address | Wired in code. Real delivery NOT TESTED | [OWNER TO CONFIRM: production key, sender domain, contract and location] |
| Brevo | Alternate transactional email provider | Worker `dispatchSignInEmail` via `BREVO_API_KEY` | Recipient email, one-time code, magic link, sender address | Wired in code. Real delivery NOT TESTED | [OWNER TO CONFIRM: production key, sender domain, contract and location] |
| LemonSqueezy | Optional payment webhook | Worker `/api/webhooks/lemonsqueezy` with `LS_WEBHOOK_SECRET` | Payment reference, amount, plan, status, buyer email if sent by provider | Wired in code. Signature tests only. Live billing NOT TESTED | [OWNER TO CONFIRM: production use, merchant of record, terms] |
| Manual payment rails (bKash, Nagad, USDT, Payoneer labels) | Manual payment instructions and proof submission | Runtime config labels and `/api/payments/submit` | Transaction reference, amount, sender handle, plan | Display and submission path tested. No live payment taken | [OWNER TO CONFIRM: live rails, account holders, tax and legal seller] |
| Discord webhook | Optional ops notification | Worker `DISCORD_WEBHOOK` if configured | Operational notice text | Optional. Not configured in workspace | [OWNER TO CONFIRM whether enabled and what it contains] |
| Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) | Font files on Proof Card pages | Proof Card HTML | Visitor IP address and request headers | Wired on `/p/:id` pages only. Public React pages do not load it | [OWNER TO DECISION: self-host fonts or disclose Google as a recipient] |
| Customer-configured webhook | Customer-directed delivery of lead and Proof Card events | Customer's `webhook_url` in workspace | Leads and Proof Card view events chosen by the customer | Implemented | Customer is responsible for its own recipient and lawful basis |

## Not wired in product code

- No analytics provider (for example Google Analytics, Plausible, Mixpanel or PostHog) is loaded.
- No error monitoring or crash reporting vendor (for example Sentry) is wired.
- No advertising pixel or tag manager is wired.
- No geocoding, enrichment or data-broker vendor is wired. Offline location resolution uses stored packs, saved places and coordinates.
- Optional customer BYOK keys are sent only to the selected discovery provider (Serper or SerpApi) when that customer runs discovery. Provider-side retention and terms are governed by the customer's own provider account and the provider terms. [OWNER TO CONFIRM provider terms before enabling BYOK in production.]
- DataForSEO is evaluated in Phase 1 but not connected. No DataForSEO account, credentials or data transfer exists in this build.
- No machine-learning or AI provider is wired.

## Change process

[OWNER TO SUPPLY: process for updating this register, customer notice for new subprocessors where a DPA applies, and a review date.]

## Verification needed before publication

1. Confirm which of the above are enabled in production and staging.
2. Confirm the legal name, address, processing countries and contract status for each active vendor.
3. Execute processor terms where required.
4. Confirm no Cloudflare feature adds extra cookies, logs or third parties.
5. Decide on Google Fonts and update the Cookie Notice.
6. Record the review date and reviewer.
