# Testing Rules

## 1. Test levels

- Unit: pure functions in frontend `lib/` and Worker helpers; CLI unit tests under `client_v7_1/tests/test_rentasweep_tui.py`; legacy client tests under `tests/test_v7_1.py`.
- Integration: Worker end-to-end with real `worker.js` and SQLite D1 shim (`tests/test_worker_e2e.mjs`), security isolation (`tests/test_staging_security.mjs`), remediation regressions (`tests/test_remediation.mjs`), built frontend wiring (`tests/test_frontend_integration.mjs`).
- Browser end-to-end: real browser against local staging Worker with seeded fixtures. Check public pages, auth, workspace, lead drawer, DNC, export, Proof Card, device pairing, HQ unlock/lock/replay, responsive widths, keyboard, axe. Do not commit screenshots or raw captures to the repository; record results in short reports. Brand assets are the only images allowed in `cloudflare_app/public/` (see `docs/design-system/brand_assets.md`).
- CLI end-to-end: package bundle, install with `install.sh` into a temp home, run version/help/doctor/demo, run signed API calls against local staging with a fixture account.
- Export validation: open actual CSV with Python `csv` and XLSX with openpyxl; check headers, row counts, encoding, phone preservation, formula safety, and that no cross-account rows appear.

## 2. Required commands

```bash
node tests/test_worker.mjs
node tests/test_worker_e2e.mjs
node tests/test_staging_security.mjs
node tests/test_remediation.mjs
node tests/test_frontend_integration.mjs
cd frontend && npm test && npm run build
python3 -m unittest discover -s tests -p 'test_v7_1.py'
python3 -m unittest discover -s client_v7_1/tests -p 'test_rentasweep_tui.py'
node tools/verify_staging.mjs
sh -n install.sh
python3 tools/package_cli.py --out /tmp/rentasweep-client.tar.gz --verify
```

`.github/workflows/ci.yml` runs the same Node, frontend, Python, and packaging checks on push, pull request, and manual dispatch. The manual deploy workflow repeats them before deploying.

## 3. Rules

- Never count skipped tests as passing. Report counts exactly from command output.
- A test that mocks a browser interaction does not prove the UI works. State the environment and method.
- Tests must use synthetic `.invalid` or test-domain accounts; never production data or secrets.
- Tests must not depend on a running external provider. Network-dependent tests are manual or contract-level with controlled fixtures.
- A bug fix needs a regression test when practical. If no automated test is practical, record the manual reproduction and observed result.
- Do not weaken assertions to make a test pass. Fix the cause or document a real external limit.
- Clean generated caches (`__pycache__`) and local DB files before packaging and before hygiene tests.
- Every reported result includes command, environment, test count, passed, failed, skipped, and reason for any skipped test.

## 4. Release gate evidence

Record the latest pass in `docs/TASK_TRACKER.md`. The release acceptance matrix must point to the actual command or observed browser/CLI result. A local SQLite stand-in is not evidence for Cloudflare D1 production behavior. A local staging pass is not production verification.
