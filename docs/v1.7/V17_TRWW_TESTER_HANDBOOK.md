# V1.7 TRWW tester handbook

Date: 2026-12-23
Status: DRAFT ONLY. Not ready to send. Do not invite testers until gates G6, G7, G10, G11, G12 and G15 are closed and the owner approves accounts, invitation text and feedback channel.

## Environment rules

- Use isolated staging only. Never test on production or with real customer data.
- Use `.invalid` or owner-provided test emails and test accounts. Keep billing separate from real customers.
- Use approved provider keys with a hard spend cap. Do not enable strict legacy signing mode during a tester round unless the CLI build is confirmed signed.
- Never ask a tester for a real production password or HMAC secret. Admin secret is entered by the owner or tester admin in the HQ gate; never share it in chat or tickets.
- Proposed commercial caps stay off during testing unless the owner approves specific values. Record the actual runtime config in the test evidence.

## Evidence capture per test

Test ID, build version, environment URL, account role and plan, browser or CLI version, country, location, niche, job ID, request ID or nonce, provider, raw result count, accepted leads, duplicates, rejections, quota before and after, latency, error code and message, reproduction steps, screenshots where useful. Redact secrets, cookies, email addresses of real people, phone numbers and personal data.

## Test scenarios

| ID | Objective | Preconditions | Steps | Expected outcome | Evidence | Result |
| --- | --- | --- | --- | --- | --- | --- |
| T-01 | Signup and first entry | Staging signup enabled, email delivery working | Create account, verify code, approve device | New account sees onboarding; returning login goes to workspace | Screenshot of first screen | NOT RUN |
| T-02 | Returning route | Verified account | Open `/` while signed in; repeat mobile 390 wide | Redirect to `/workspace/overview`; no landing flash; anon stays on `/` | URL and screenshots | NOT RUN |
| T-03 | Single market discovery | Staging pack and provider | UK London, dentist, target 10 | Preview shows 1 partition; launch returns real leads or honest empty state | Plan, job ID, counts | NOT RUN |
| T-04 | Multi-market plan | Packs for US and GB | 2 locations x 2 niches, total 20 | Preview shows 4 partitions; run is partial-safe | Plan JSON, job detail | NOT RUN |
| T-05 | Mismatch guard | GB and US packs active | Preview GB + New York, then GB + London | New York rejected 400 `LOCATION_COUNTRY_MISMATCH`; London accepted | HTTP responses | NOT RUN |
| T-06 | Save lead and duplicate | One discovery result | Save lead, save again | First charges 1, second returns duplicate and charges 0 | Usage before and after | NOT RUN |
| T-07 | DNC | Existing lead domain | Add domain to DNC, try add and rediscover | 409 or skipped, no charge | Response and job counts | NOT RUN |
| T-08 | Audit and Proof Card | Lead with website | Open audit, create or view Proof Card on mobile | Findings show evidence and limitations; public card hides private data; note Google Fonts request | Screenshots, rule version | NOT RUN |
| T-09 | Export | Leads exist | Export CSV and JSON | File opens, formula cells neutralized | File and row count | NOT RUN |
| T-10 | CLI pairing, sweep and JSON | TUI installed | login, status, sweep, sync, --json | Approved device reused, valid JSON, clear exit codes | Terminal output | NOT RUN |
| T-11 | CLI plan file | Exported plan | plan --dry-run, then plan --yes | Same partitions as web; clear partial error; rejects mismatch with exit 2 | JSON output | NOT RUN |
| T-12 | CLI new read commands | TUI installed, demo and staging accounts | discover, packs, config --set min_rating 4.2, jobs, audits --url, diagnostics, version | Works; secrets never shown; demo output labelled sample; jobs signed query works | Terminal output | NOT RUN |
| T-13 | HQ access control | Owner and PRO accounts | Open /hq as anon, PRO, OWNER; enter admin secret | Anon and PRO get 404; OWNER gets gate then console; wrong admin secret rejected | Status codes, screenshots | NOT RUN |
| T-14 | HQ config validation | OWNER in HQ | Set FREE_MONTHLY_CAP to 99999999, then valid unchanged value | Out-of-range 400 with range message and not saved; valid save accepted; caps remain off | Response and config row | NOT RUN |
| T-15 | HQ pack lifecycle | OWNER in HQ | Upload invalid pack, then valid test pack; activate; archive with reason; delete with typed slug | Invalid saves nothing; valid is draft; activate works; archive excludes from plans; delete needs confirm | Pack rows and responses | NOT RUN |
| T-16 | HQ usage reconcile and adjust | Owner, one fresh lead charge | Open Usage tab; adjust -1 with reason and request id; repeat same request id | Matched before and after; counters and ledger align; repeat returns duplicate; audit event present | Usage screenshots and JSON | NOT RUN |
| T-17 | HQ new read tabs | OWNER in HQ | Open Devices, Providers, Taxonomy, Billing, Security, Data | Real data renders; providers show configured vs verified; taxonomy and security read-only; billing read-only | Screenshots | NOT RUN |
| T-18 | Data operations export and delete | Disposable test account with one lead | Export account; delete with wrong confirm; delete with exact confirm and reason | Export has no `api_key_hash`; wrong confirm rejected; delete removes active rows; export then 404; OWNER delete refused | Responses and audit event | NOT RUN |
| T-19 | Signed discovery jobs boundary | Test account | Call `/api/discovery/jobs` unsigned, signed, then replay same signed query | Unsigned 401; signed 200; replay 401 | Status codes | NOT RUN |
| T-20 | Legacy consume boundary | Fresh FREE account and HMAC secret | Send bad signature; valid signed request; replay; unsigned request | Bad signature 401; signed charges 1; replay charges 0; unsigned behaves per runtime mode and is recorded | Responses and usage | NOT RUN |
| T-21 | Email failure and rate limit | Staging email provider misconfigured or key absent | Request code 4 times for same test email | Provider failure shows clear error, event written; 4th request returns 429 RATE_LIMITED | Responses, event | NOT RUN |
| T-22 | Legal summary pages | Public site | Open footer Refunds and Cookies on desktop and mobile; check `/privacy`, `/terms` | Pages load, readable, no horizontal overflow on mobile | Screenshots | NOT RUN |
| T-23 | Logout and recovery | Signed in | Logout, reopen workspace, login again | Session invalidated, no forced onboarding for returning user | URLs | NOT RUN |

## Defect reporting and severity

Include Test ID, severity (P0 to P3), reproducibility, expected vs actual, evidence, build and environment.

- P0: data loss, cross-tenant exposure, auth bypass, secret exposure, production outage. Stop testing and notify owner immediately.
- P1: core flow blocked for all testers, wrong lead charge, mismatch guard failure on known packs, deletion guard failure, legal page unreachable. Stop the round until fixed and retested.
- P2: significant bug with a workaround, misleading copy, mobile overflow on a core page, missing audit event.
- P3: cosmetic or minor wording.

Do not treat every suggestion as a release blocker. Do not mark a scenario PASS without evidence from the staging build. A mock or demo output must be labelled as such.

## Open prerequisites

Staging URL, staging D1 with reviewed packs, test accounts with server-side PRO and OWNER entitlement, provider budget, working email sender and test inbox, approved legal pages, feedback channel, owner approval for invitations. Until then every scenario stays NOT RUN.
