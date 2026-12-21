# Pass 4 CLI Pipeline and Sync Report

Date: 2026-12-20. Source: `client_v7_1/`, `tools/package_cli.py`, installers, and the Python test suites. No CLI production code changed in Pass 4. The CLI remains the foundational multi-lead execution engine.

## 1. Pipeline as verified in source

| Stage | Implementation | Input / output | Failure and retry behavior | Evidence |
| --- | --- | --- | --- | --- |
| Query planning | `rentasweep_tui/discovery.py` (`normalized_terms`, `maps_query`), `discovery.py` (legacy `build_tasks`, `unique_terms`) | Category text split on `, ; \|` into unique terms; place and country context added | Empty terms fall back to the raw category; terms are deterministic | TUI tests for terms, place resolution, market packs; legacy tests |
| Location / market | `markets/` country packs, `rentasweep_tui/geo.py`, wizard place/zone selection; legacy `choose_pockets` selects multiple zones | Pack slug, ISO code, country name or free-text place; coordinates resolved from pack zone, custom place, or city center | Unknown place rejected or falls back to city center; no invented coordinates | TUI tests `test_coordinates_first`, `test_pack_zone_scoring_then_city_center_then_none`, `test_city_center_fallback` |
| Provider orchestration | `providers/__init__.py`: `api` = Serper keys, SerpApi keys, then zero-cost; `hybrid` = API for Maps and zero-cost for organic; `free` = zero-cost only. TUI provider = SerpApi with user key or DuckDuckGo free | Provider results normalized to place records (name, address, phone, website, place id, rating, reviews) | Dead key marked; waterfall moves to the next provider; rate limit error message is explicit | TUI/legacy provider tests; live provider NOT-VERIFIED |
| Deduplication and DNC | `rentasweep_tui/engine.py`, `ingest.Store.is_seen`, local DNC check | Duplicate place ids skipped; local DNC domains/phones skipped before auditing | Seen ids are stored locally so a rerun does not rescan; DNC records are counted | `test_scan_syncs_everything_and_counts_duplicates`, `test_second_run_skips_everything_seen`, `test_local_dnc_is_skipped` |
| Website audit | `rentasweep_tui/audit.py` (`normalize_url`, `public_host`, `audit_site`), legacy `auditor.py` | Public URL -> facts (status, timing, mobile viewport, booking/WhatsApp widgets, pixels, schema) | Local/private host blocked; timeout; missing website runs as no-website; one failed site does not stop the batch | TUI tests; audit is local and resumable |
| Lead normalization | `rentasweep_tui/ingest.build_lead` | Only Worker lead fields are sent | Field values clipped to server limits | `test_lead_has_only_worker_fields` |
| Sync to workspace | `ingest.sync_leads` -> `POST /api/leads/sync`, fallback `/api/ingest`, then `/api/leads/batch` only if 404; signed body `{email, leads[], timestamp, nonce, signature}` | Batches of at most 100; uses server counts `synced`, `skipped_dnc`, `god_tier` | Fresh nonce per attempt; `NONCE_REPLAY` retries once; `INTERNAL` retries after 2, 5, 10 s; other errors raise and keep leads queued; local counts only update after server confirmation | `test_batches_of_100_with_valid_signatures`, `test_nonce_replay_retries_once_with_fresh_nonce`, `test_internal_backs_off_2_5_10_then_gives_up`, `test_tier_locked_does_not_loop`, `test_404_falls_back_to_ingest_alias`, `test_sync_failure_keeps_leads_queued_and_marks_fail` |
| Server rescore and persistence | Worker `handleLeadsSync` | Raw lead -> canonical `scoreLead` / `auditLead`, `place_hash`, proof id, upsert `(user_id, place_hash)` | DNC skipped; pending/suspended rejected; hold blocked; 100-lead limit; signed timestamp ±120 s + single-use nonce | `test_worker_e2e.mjs` |
| Read back and enrichment | `ingest.fetch_leads` signed `GET /api/leads`; engine enriches rows with server score, channel, phone type | Server values drive the summary and export | Signed query has fresh timestamp and nonce | `test_syncs_everything...`, `test_server_values_drive_the_summary` |
| Export | `rentasweep_tui/export_safety.py`, `cmd_export` CSV/XLSX/JSON | Writes file only on request; XLSX via openpyxl | Formula-safe text cells; `+` kept for phone-like values; JSON raw | `test_export_safety...`; Pass 3 staging export parsed with csv/json/openpyxl |
| Auth and recovery | `session.py` pairing poll with timeout; `net.py` error normalization; `cli.py` exit codes and `--json` | Device pair -> `/api/session`; expired session surfaces a stable error | Pair timeout covered; usage error exit code 2; `--doctor` checks chain | `test_pairing_polls_until_approved`, `test_pairing_times_out`, `test_usage_error_exit_code_2`, `test_demo_doctor_all_checks_pass` |

## 2. Multi-query and multi-location status

- Multi-category queries: supported through term splitting in `normalized_terms`; the TUI provider loops terms and pages up to the batch limit.
- Multi-location: the legacy TUI supports selecting multiple market zones (`choose_pockets` / `build_tasks`); the current TUI sweep runs one selected place or zone per run. A single current-TUI command does not expand one category across many cities automatically. This is a documented CLI capability difference, not a regression.
- Resume/retry: pending leads and seen ids live in the local store; failed sync keeps leads queued. There is no server-side job queue for CLI runs.

## 3. Consistency with web discovery

- Both surfaces use the Worker as the authority for score, findings, DNC, quota and ownership.
- CLI sync sends raw data; Worker computes the score. Web discovery computes candidates with the same Worker functions. Saving a web candidate goes through `/api/leads/add-manual`, which uses the same dedupe key (`place_id`, URL, or name/city/phone) and quota rules.
- A CLI retry after a successful sync updates the same `(user_id, place_hash)` row and does not create a duplicate. Covered by Worker upsert tests and TUI retry tests.

## 4. Packaging and installers

| Check | Result | Status |
| --- | --- | --- |
| `python3 tools/package_cli.py --out /tmp/p4-cli.tar.gz --verify` | 57 files; `verified=RentaSweep CLI 1.0.0 (python)` | PASS |
| `sh -n install.sh` | exit 0 | PASS |
| `python3 -m unittest discover -s client_v7_1/tests -p test_rentasweep_tui.py` | 77/77 | PASS |
| `python3 -m unittest discover -s tests -p test_v7_1.py` | 58/58 | PASS |
| Windows `install.ps1` execution | Static review only | NOT-VERIFIED |
| Termux device install | Compact profile unit tests only | NOT-VERIFIED |
| macOS compiled binary | Workflow static; no macOS runner | NOT-VERIFIED |
| Fresh `v1.1.2` GitHub release assets | Not published here | BLOCKED |

## 5. CLI gaps that remain

- No self-update command; rerun the installer to update.
- No Linux or Windows standalone binary workflow; Python source install is the supported path there.
- No server-side discovery job state for CLI sweeps; progress is local.
- Live paid provider and live DuckDuckGo runs are not verified here.

## Final delivery addendum

- No CLI production code changed in Pass 4 original or final delivery. Re-run from extracted final archive: Python legacy 58/58; TUI 77/77; `python3 tools/package_cli.py --out /tmp/rentasweep-cli-final.tar.gz --verify` -> 57 files, `RentaSweep CLI 1.0.0 (python)`; `sh -n install.sh` exit 0.
- Canonical migration does not change CLI API contracts, signing, sync, device pairing or release packaging. CLI device approval links work on both `/device?code=...` and `/workspace/device?code=...` (browser probe verified prefill; TUI pairing tests pass).
- Legacy frontend removal does not remove any CLI endpoint or installer path (`/install.sh`, `/install.ps1`, `/api/*` and device links unchanged).
- Remaining externally blocked checks: Windows PowerShell install, Termux device, macOS compiled binary, fresh `v1.1.2` GitHub release assets and GitHub Actions runs.
