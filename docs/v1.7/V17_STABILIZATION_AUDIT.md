# V1.7 stabilization, audit and fresh RC report

Date: 2026-12-24
Scope: stabilization pass over the existing V1.7 Phase 1 implementation. No redesign, no plan or quota change, no deployment, no commit and no push.
Source of truth: `vt.md` V1.7.0, Phase 1 completion report, traceability matrix, current working tree and existing evidence.
Old RC preserved unchanged: `rentasweep-v1.7-phase1-rc.zip`, SHA-256 `0a7169575d615f2f1d799e0093db7bb70d4299890a255a5e8f79e5fd9fa046e8`.
Fresh archive: `rentasweep-v1.7-stabilized-rc.zip` at workspace root. Its size, file count and SHA-256 are recorded outside the archive in `release/v1.7/evidence/stabilization/archive_verification.json` and in the final handoff.

## 1. Verdict

Local implementation: PASS for this stabilization pass. All verified P0 to P2 defects and straightforward P3 defects found in this pass are fixed and covered by rerun suites or browser checks.

Remote staging and production release: NOT RELEASED. The external gates from the Phase 1 completion report are unchanged. This pass did not deploy to Cloudflare, did not use live provider or email keys, did not run remote D1 backup or rollback, and did not obtain legal, country-pack or owner approvals.

Phase 1 status: unchanged. Part 20 remains the only Phase 1.1 expansion list. No Phase 1 requirement was relabelled or downgraded.

## 2. Findings and fixes

| ID | Severity | Finding | Files | Change | Verification |
| --- | --- | --- | --- | --- | --- |
| S-01 | P0 | Worker used `Math.random()` for sign-in OTPs, device approval user codes, fallback job IDs, idempotency fallback and report hash fallback. Predictable codes are a security risk. | `cloudflare_app/src/worker.js` | Added Web Crypto helpers `secureRandomInt`, `secureSixDigitCode` and `secureUserCode`; replaced every `Math.random()` use in the Worker with crypto randomness. | `rg 'Math\.random\(' cloudflare_app/src/worker.js` returns no match; `node --check` passes; v17 and v18 suites pass. |
| S-02 | P1 | `data-ops/export-user` omitted `saved_locations` and `user_provider_keys`; `data-ops/delete-user` left saved locations and encrypted BYOK rows behind. | `cloudflare_app/src/worker.js`, `tests/test_v17.mjs` | Export now includes `saved_locations` and provider key metadata (`key_mask` only, no ciphertext). Delete now removes both tables and reports their counts. Data-ops summary counts both tables. | New v17 export assertion checks saved locations and masked keys without ciphertext; new leftovers and removed-count assertions pass; v17 total is 69 passed, exit 0. |
| S-03 | P1 | `providerCipherKey()` fell back to hardcoded `rentasweep-byok-local` when no secret was configured. | `cloudflare_app/src/worker.js` | Removed the fallback. Encryption now fails closed with an error; the BYOK save route returns 503 `FEATURE_DISABLED` when encryption is not configured. | Code inspection; v18 BYOK encryption, mask and delete checks still pass with configured secret. |
| S-04 | P1 | Settings "Approve a CLI device" used a router link to `/workspace/device` under base `/workspace`, producing `/workspace/workspace/device`. | `frontend/src/features/app/Settings.tsx` | Changed it to a plain `<a href="/workspace/device">`. | Browser stabilization check opens `/workspace/device` once, heading "Approve a device", device code form visible. |
| S-05 | P2 | `ThemeToggle` kept local state and ignored `rs-theme-change`, so Settings or command palette theme changes left a stale icon, label and first click. Settings also stayed stale after a header toggle. | `frontend/src/features/site/SiteShell.tsx`, `frontend/src/features/app/Settings.tsx` | Toggle and Settings both listen for `rs-theme-change` and `storage`; the toggle dispatches the event after saving. | Browser check on Settings: Abyss to Pearl changes badge, icon label flips, and light theme renders. |
| S-06 | P2 | Lead drawer could not clear an existing deal value or currency; an invalid non-empty value was silently ignored. | `frontend/src/features/app/LeadDrawer.tsx` | Save validates non-empty values as a non-negative number, shows a field error for invalid input, sends `0` and empty currency when cleared, and sends the chosen currency when a value exists. | Browser check: invalid `abc` shows field error without saving; `450` and `USD` save; clearing sends `0` and empty currency and both inputs are empty. |
| S-07 | P2 | Discovery and Connections validation errors used plain `Error`, which the error banner showed as the generic unexpected failure. Verify resend failed silently for an invalid email. | `frontend/src/features/app/Discovery.tsx`, `frontend/src/features/app/Connections.tsx`, `frontend/src/features/site/Auth.tsx` | Client validation now uses `ApiError` with `INVALID_INPUT` so the intended message is shown; resend validates the email and shows an error. | Browser check: empty Discovery run shows "Enter at least one valid country name or two-letter code." and not the generic failure. Browser check: resend with no email shows the validation banner. |
| S-08 | P2 | Mobile workspace tables had no minimum width, so Connections squeezed columns to one character per line. | `frontend/src/styles/app.css` | At 899px and below, table wrappers use touch scrolling and `table.tbl` has `min-width: 640px`. | Browser check at 390px: table width 640, wrapper scrolls 640 over 316, page scroll width remains 390; screenshot reviewed. |
| S-09 | P2 | HQ event rows used a fixed two-column `.leak` grid on mobile and split keys such as `admin_unlock` mid-word. | `cloudflare_app/public/styles.css` | Added a narrow-screen rule after the base `.leak` rule to stack rows in one column with small gap. | Browser check at 390px: one grid column, width 328, event text readable; screenshot reviewed. |
| S-10 | P3 | Device signed-out copy said the user lands in the workspace, while login returns to the device page. | `frontend/src/features/site/Auth.tsx` | Copy now says the user returns to this page with the code. | Browser check confirms the copy and the `/device` return link. |
| S-11 | P3 | Lead deep-link not-found dialog had two Close buttons. | `frontend/src/features/app/Leads.tsx` | Kept one Close button plus "Show all leads" in the dialog action row. | Frontend typecheck and build pass. |
| S-12 | P3 | Very long signed-in email in the public header wrapped over several lines. | `frontend/src/features/site/SiteShell.tsx` | Email now truncates on one line with the full address in the title. | Frontend build and browser reruns pass. |
| T-01 | Test | v17 taxonomy assertion still expected `lifecycle: "read-only"` after the V1.7 managed lifecycle shipped. | `tests/test_v17.mjs` | Assertion now expects `managed` with statuses. This is a stale test correction, not a product downgrade. | v17 passes 69 checks, exit 0. |

No unresolved P0 or P1 defect is known in the local implementation.

## 3. Additional review notes

- `tools/verify_staging.mjs` and local staging integration run against the real Worker file on SQLite stand-in D1. They are local simulations, not Cloudflare staging.
- Provider, email and browser tests use local mocks or local dev server responses. No live Serper, SerpApi, DataForSEO, Resend or Brevo call was made.
- Fresh screenshots were reviewed manually for Settings theme, Settings device link, Verify resend, device signed-out copy, Discovery validation, Lead deal invalid and cleared states, mobile Connections table scroll and mobile HQ Security event stacking. Automated DOM checks are not claimed as visual proof by themselves.
- Expected browser console noise remains: cloaked `/hq` 404 favicon responses and the pre-unlock `/api/admin/config` 403 probe. No page errors were recorded.
- Remote staging, D1 backup, PITR, rollback and load remain untested because credentials and database id are unavailable.
- Real devices, Safari, Firefox and screen readers remain unavailable. Legal review, production country-pack review, live provider approval, real email delivery and TRWW accounts remain external owner gates.

## 4. Regression results after final edits

| Check | Result | Evidence |
| --- | --- | --- |
| Node suites: worker, html audit, worker e2e, pass4, pass5, remediation, staging security, frontend integration, v14, v17, v18 | 874 passed, all exit 0 (v17 69, v18 37) | `release/v1.7/evidence/stabilization/node_suites.log` |
| Python core and repo safety | 61 passed, exit 0 | `release/v1.7/evidence/stabilization/python_core.log` |
| TUI | 88 passed, exit 0 | `release/v1.7/evidence/stabilization/tui.log` |
| Frontend unit tests and build | 26 passed, build exit 0 | `release/v1.7/evidence/stabilization/frontend_build.log` |
| Local staging fixture verification | 21/21 passed, exit 0 | `release/v1.7/evidence/stabilization/local_staging.log` |
| Local v17 staging API script against dev server | 45/45 passed, cleanup ok, exit 0 | `release/v1.7/evidence/stabilization/verify_v17_staging.log` and `.json` |
| Browser v17 desktop and mobile walkthrough | 51/51 passed, 0 page errors, 0 failed requests | `release/v1.7/evidence/stabilization/browser_v17.log` and `browser_v17/browser_walkthrough.json` |
| Browser v18 queue, BYOK, GOD-TIER, HQ taxonomy and rules, mobile metrics | 15/15 passed | `release/v1.7/evidence/stabilization/browser_v18.log` and `browser_v18.json` |
| Stabilization browser checks | 16/16 passed, 0 page errors, 0 console errors | `release/v1.7/evidence/stabilization/browser_stabilization.log`, `browser_stabilization.json`, screenshots in `browser_stab/` |
| Local SQLite backup and restore | pass, `ok: true` | `release/v1.7/evidence/stabilization/local_backup_restore.json` |
| Tool syntax | `node --check` on worker and v17 test passed; shell and install checks unchanged | local command |

## 5. Fresh release candidate

The fresh archive is built from `repo/` after the final source, test and documentation edits. It excludes `node_modules`, `.staging`, `.git`, local databases, logs, caches and temporary files. The old RC was not modified. Clean extraction, verification from the extracted copy, archive manifest, file count and SHA-256 are recorded in `release/v1.7/evidence/stabilization/archive_verification.json` and the final handoff.

The previous RC remains at SHA-256 `0a7169575d615f2f1d799e0093db7bb70d4299890a255a5e8f79e5fd9fa046e8`. The fresh archive has a different name and checksum because it contains these stabilization changes and rebuilt frontend assets.
