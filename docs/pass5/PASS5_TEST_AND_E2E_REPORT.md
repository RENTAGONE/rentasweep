# Pass 5 Test and E2E Report

All checks below were run in this environment against the final source tree. Node/API suites use the real `worker.js` with an in-memory SQLite D1 shim and mocked website/provider fetches where network would otherwise be needed. Python CLI/TUI suites use local fixtures. These are not live provider, email or Cloudflare staging verification.

## Automated suites
| Command | Result |
| --- | --- |
| `node tests/test_worker.mjs` | 10 passed |
| `node tests/test_html_audit.mjs` | 16 passed |
| `node tests/test_worker_e2e.mjs` | 394 passed |
| `node tests/test_pass4.mjs` | 51 passed |
| `node tests/test_remediation.mjs` | 40 passed |
| `node tests/test_staging_security.mjs` | 39 passed |
| `node tests/test_frontend_integration.mjs` | 70 passed |
| `node tests/test_pass5.mjs` | 79 passed |
| `cd frontend && npm test -- --run` | 25 passed, 0 failed |
| `cd frontend && npm run build` | passed (`tsc --noEmit`, clean build, Vite build) |
| `python3 tests/test_v7_1.py` | 61 passed |
| `cd client_v7_1 && python3 -m unittest discover -s tests -q` | 77 passed |
| `node tools/seed_staging.mjs` then `node tools/verify_staging.mjs` | staging verification 21/21 checks passed |
| `python3 tools/package_cli.py --out /tmp/rentasweep-client.tar.gz --verify` | passed; 57 files; verified CLI banner printed |

Final test dependency installed with `npm ci` from existing lockfiles in `cloudflare_app` and `frontend`; no dependency upgrade was made. The full list is re-run once more after documentation is written to confirm the em/en dash style test still passes.

## New Pass 5 test coverage (`tests/test_pass5.mjs`, 79 checks)
- Rule registry version, metadata completeness, unique IDs, six families, industry detection, niche rule applicability.
- Niche finding behavior for sparse and complete clinic pages, generic/niche separation, unknown niche and restaurant rules.
- Phone states for verified WhatsApp, unverified mobile, fixed line, unclassified; audit result phone state.
- Social extraction, share-link skipping, source/time/activity metadata, activity assessment, honest empty list, listing URL builder.
- Audit-rules endpoint content.
- Manual lead save with a real WhatsApp link on the page: verified flag, `WHATSAPP_VERIFIED` tag, social profiles, listing URL, rules version, phone state.
- Manual lead save with a mobile number and no WhatsApp link: no `WHATSAPP_VERIFIED` tag, `DIRECT_MOBILE` tag, unverified state and label.
- Lead detail auth and tenant isolation; tags trim/dedupe/length cap and persistence; re-audit auth, CSRF, history append, missing lead 404 and no quota consumption.
- Discovery candidate listing URL, social evidence, verified WhatsApp and phone state.
- Signup escalation rejection (OWNER/role/overrides in request body ignored).
- Owner API negative access (anonymous, customer, wrong secret), protected provision route, rules read-only, diagnostics secret-presence-only with no secret values, jobs list/detail, reports, overview additions, HQ cloaking.
- HQ inline script compilation and built `html_assets.js` sync with the HQ source.

`tests/test_pass4.mjs` initially failed because passing phone type into the discovery candidate audit added a `DIRECT_MOBILE` defect to candidates and changed the expected generic defect list. The candidate audit input was restored to baseline behavior and phone state is computed separately; Pass 4 tests then passed (51/51) without weakening assertions.

## Browser checks (local dev server, manual via browser automation)
- OWNER login through a dev magic link, session redirect to `/workspace/overview`.
- `/product`, `/how-it-works`, `/pricing` rendered expected headings and titles.
- `/workspace/leads/6` direct URL opened the lead drawer outside the table, showing score, rules v8.0.0, findings, contact state, social presence, tags and Proof Card data.
- `/hq` unlock through the form displayed Overview, Jobs, Rules v8.0.0 and Diagnostics with real local SQLite data.
- Landing narrow-viewport screenshot reviewed; brand mark and landing content rendered.
- A defect found during browser verification (syntax error in embedded HQ inline script) was fixed, an automated compile check was added, and the browser check was repeated successfully.

## Not performed
- No live provider calls, live email delivery, live social checks, real D1 or Cloudflare staging deployment tests.
- No packaged end-to-end browser probe script was added in this pass beyond the manual local checks above; previous Pass 4 probe counts are not claimed for Pass 5.
- No cross-browser (Firefox/WebKit), physical device, Windows/macOS/Termux installer or screen-reader runs.
- No automated district/microgrid or payment-gateway live tests.
