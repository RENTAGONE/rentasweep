# V1.7 owner approvals and actions

Date: 2026-12-23
Status: ready for owner review. Nothing listed as approval was performed. Release verdict: READY WITH OWNER BLOCKERS (engineering scope locally verified; external gates open).

## Blocking approvals before controlled TRWW testing

1. Staging deployment and remote D1.
   - Owner action: provide a staging Cloudflare account or deploy key, confirm Worker name and D1 id in `cloudflare_app/wrangler.staging.toml` (placeholders currently), approve a staging backup then deploy. Do not touch production D1.
   - Verification: run `tools/verify_v17_staging.mjs`, `tools/verify_v14_staging.mjs` and `tools/verify_v14_load.mjs` with secrets in the shell. Record JSON evidence. Expected local baseline: 45/45 on the dev server.
2. Live discovery provider.
   - Owner action: provide or approve Serper or SerpApi key use with a hard spend cap, or approve a free-mode test. Decide whether DuckDuckGo 403 is acceptable to investigate.
   - Verification: run `tools/benchmark_scraping.mjs --live` with a PRO or higher staging session cookie and parse results; record raw, unique, accepted, duplicates, rejections, DNC skips, failures, latency and cost if measurable. Cost stays `not_measured` until evidence exists.
3. Email delivery.
   - Owner action: provide staging Resend or Brevo key and verified sender domain, plus a test inbox. Do not enable public email signup before a real message is received and validated.
   - Verification: request a code, then run `tools/verify_email_live.mjs` with `EMAIL_TEST_ALLOW_LIVE=1`, `EMAIL_TEST_ADDRESS` and `EMAIL_TEST_OTP` or `EMAIL_TEST_MAGIC`. It checks send, verify, invalid, replay, rate limit (3 emails total) and logout.
4. Production country packs.
   - Owner action: export active `country_packs` rows into staging after approval, review country and zone data, coverage states and licences, approve corrections. The UK-to-New-York class of mismatch is rejected at runtime when packs are accurate, but production accuracy is unproven.
5. Legal.
   - Owner action: complete every `[OWNER TO SUPPLY` and `[OWNER TO CONFIRM` placeholder in `docs/v1.7/legal/` (entity, address, contact, representative, live payment rails, retention periods, target markets), commission qualified legal review of all 14 documents, approve final public pages and Proof Card notice, and confirm mailboxes are monitored. The short `/privacy`, `/terms`, `/refund`, `/cookies` pages are summaries, not the reviewed full policies.
   - Verification: counsel sign-off record, owner publication approval, production cookie and network scan, live route and link tests.
6. TRWW.
   - Owner action: approve tester list, test accounts, invitation text and feedback channel only after the gates above close.
7. Remote load and recovery.
   - Owner action: approve staging load run and rollback rehearsal; review V1.4 local load numbers as the only measured baseline until then.

## Commercial and release decisions

- Commercial quotas: proposed FREE 300 per month, FREE burst 15 per 12 rolling hours, PRO 3000, AGENCY 200 fair use are NOT approved and remain off (`FREE_MONTHLY_CAP=0`, `FREE_BURST_LIMIT=0`, `PRO_BURST_LIMIT=0`, `AGENCY_FAIR_USE_CAP=0`). `PRO_MONTHLY_CAP` is unchanged. Approve each value or leave live defaults. Before enabling any cap, run `GET /api/admin/usage/reconcile?mismatch=1` and correct mismatches.
- Strict legacy signing: `ENFORCE_LEGACY_CONSUME_SIGNATURE` remains off by default. Owner decides when the CLI fleet is upgraded enough to set it `true`.
- Production deployment: not approved in this work.
- Production secrets changes or provider key rotation: owner only.
- Billing or payment settings: unchanged. No live payment test was approved.
- Public taxonomy publication or editing: not approved; tab is read-only.
- HQ rule editing: not implemented; keep read-only until safe lifecycle exists.
- Commit and push: not approved. Worktree remains uncommitted, no git commit exists for V1.7 changes.
- External tester invitations and public release: not approved.
- Irreversible deletion of packs or user data: owner only, with exact confirmation, reason, export first, and the backup retention procedure in `V17_DATA_OPERATIONS_RUNBOOK.md`.

## Engineering decisions already made

- Preserve V1.4 functionality and security architecture.
- Keep rules and taxonomy read-only until a safe versioning, validation, approval and rollback flow exists.
- Keep custom locations as written and reject known pack mismatches. Do not silently substitute geography.
- Add CLI plan-file support and new read commands without replacing working commands; demo output is labelled sample.
- Keep discovery synchronous for now and document the request-time limit; queue is Phase 1.1.
- Keep two usage records with reconciliation and audited adjustment; one authority is Phase 1.1.
- Keep legacy consume backward compatible by default with optional strict mode, rate limit, replay window and signed requests when secret exists.
- Legal drafts stay ASCII, use owner placeholders, invent no entity or vendor, and are not published as full pages before review.

## Recommended next action

Approve and run one staging sequence in this order: staging backup, staging deploy, schema check, staging integration and load scripts, one live provider benchmark, one real email test, production pack review, full browser walkthrough, then counsel review and publication. Rerun all suites and this handoff after any change. Only then decide the TRWW round.
