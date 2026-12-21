# Export Validation Plan

## Scope

1. Workspace `GET /api/leads/export?format=csv` and `format=json` with filters, pagination-independent export, and plan gates.
2. CLI `rentasweep export --format csv|xlsx|json --out <dir>`.
3. Spreadsheet safety and data fidelity.

## Required checks

| Check | Expected | Evidence required |
| --- | --- | --- |
| Authorization | Session only; hold returns 403 `ACCOUNT_ON_HOLD`; export override false returns 403 `FEATURE_DISABLED` | Worker e2e/security checks |
| Filter parity | Export uses same `q`, status, channel, zone, track, sniper, followup, hot_view, sort as list | API probe with filter and row count comparison |
| Limit | Max 2000 rows; no crash when more exist | Code review + boundary test |
| Tenant isolation | Only caller's leads appear; locked rows redacted for FREE | Security tests and probe |
| CSV format | UTF-8, correct header row, quoting, embedded commas/quotes/newlines, empty cells, non-English text | Open with Python `csv`; compare headers and row count |
| Formula injection | Cells starting with `=`, `+`, `-`, `@` must not execute in spreadsheet apps (prefix protection or safe quoting rules) | Inspect raw CSV for dangerous leading characters |
| Phone preservation | Phone numbers keep leading plus and digits; no scientific notation | Inspect CSV and XLSX cell values |
| XLSX format | Valid workbook, one worksheet, header row, correct row count, readable column widths/wrap, phone/ID stored as text or string | Open with openpyxl; inspect values and dimensions |
| JSON format | `{ ok, format, count, leads }` from Worker; array from CLI; valid UTF-8 | Parse with `json.loads` |
| File naming | Workspace CSV `rentasweep-leads.csv`; CLI `rentasweep_leads_<timestamp>.<ext>` | HTTP header / filesystem |
| Failure behavior | CLI exits nonzero and does not claim success on API failure; XLSX missing package explains install | CLI tests / code review |
| No bloat | Generated export test files are written to `/tmp`, not committed | Archive listing |

## Formula safety rules (implemented)

- Text cells that start with `=`, `-`, `@`, tab, or CR get a leading apostrophe `'`. This stops spreadsheet formula execution.
- Text cells that start with `+` also get the apostrophe unless they are phone-like. Phone-like means the value matches `^\+[0-9][0-9() .-]*$`, has 6 to 20 digits, and is at most 32 characters. Phone numbers such as `+880 1712-345678` and `+1 (555) 123-4567` stay exact; non-phone values such as `+1+1` or `+=cmd` are neutralized.
- Worker applies the rule to CSV text cells. CLI applies the same shared rule to CSV and to XLSX text cells through `client_v7_1/rentasweep_tui/export_safety.py`; XLSX numeric, boolean, and null cell types stay unchanged. JSON exports keep the raw values.
- Shared code: `cloudflare_app/src/worker.js` (`csvSafeText`, `isPhoneLikeCsv`, `csvCell`) and `client_v7_1/rentasweep_tui/export_safety.py` (`safe_export_text`, `safe_export_value`). Legacy `client_v7_1/storage.py` `export_csv` uses the same safety check.

## Other notes

- CSV writers use standard quoting for commas, quotes, and newlines. CLI CSV serializes dict/list fields to JSON strings; XLSX writes them as JSON text.
- CLI XLSX needs `openpyxl`. Installers always install it. Missing package prints a clear error and exits 1.
- Branch closed value and deal currency remain separate from export validation.

## Evidence (2026-12-20, local staging)

- Workspace `GET /api/leads/export?format=csv` for FREE fixture returned 200 `text/csv`. After adding a manual lead with `business_name = "=SUM(1,1)"` and phone `+880 1712-345678`, Worker CSV returned 2 leads x 67 columns. Parsed with Python `csv`: formula name was `'=SUM(1,1)`, phone was `+8801712345678` (leading `+` preserved).
- CLI export against the signed local staging API (FREE fixture account file, dev HMAC secret):
  - CSV: exit 0, 2 leads x 67 columns, parsed with `csv.reader`; formula name was `'=SUM(1,1)`, phone `+8801712345678`.
  - XLSX: exit 0, 2 leads x 67 columns, opened with openpyxl; text cell was `'=SUM(1,1)`, phone text stayed `+8801712345678`.
  - JSON: exit 0, 2 leads, parsed with `json.load`; raw values stayed `=SUM(1,1)` and `+8801712345678`.
- Hold account export blocked: `verify_staging.mjs` check `ACCOUNT_ON_HOLD`.
- Unit tests cover CSV and CLI formula safety (`tests/test_worker.mjs`, `tests/test_worker_e2e.mjs`, `client_v7_1/tests/test_rentasweep_tui.py`).
- No generated export files are stored in the repository; all test files were written to `/tmp`.
