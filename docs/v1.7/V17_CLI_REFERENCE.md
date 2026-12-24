# V1.7 CLI reference

Date: 2026-12-23
Entry point: `rentasweep` from `install.sh` or `install.ps1`, wrapper `client_v7_1/rentasweep_cli.py`, package `rentasweep_tui`.
Exit codes: 0 success, 1 handled error or partial failure, 2 usage or invalid input, 3 plan paywall in the legacy CLI.
Global flags: `--api URL`, `--account FILE`, `--hmac-secret SECRET`, `--serp-key KEY`, `--json`, `--compact`, `--wide`, `--demo`, `--yes`, `--plain` where supported, `--version`, `--doctor`.
`--json` reserves stdout for one JSON object. Human messages go to stderr in that mode. Secrets are never printed or stored in account files.

## Commands

- `rentasweep login`: pair this device through the device code flow. Reuses an approved device. Never prints secrets.
- `rentasweep status [--json]`: account, plan, quota, pack count, pending leads.
- `rentasweep logout`: forget this device and revoke the local receipt.
- `rentasweep sweep --country CODE --zone NAME --niche TEXT [--limit N] [--free|--mode serp] [--deep] [--json]`: one place and one niche through the local engine.
- `rentasweep sweep --place "lat,lng" --niche TEXT [--limit N]`: custom coordinates or a saved place.
- `rentasweep discover ...`: alias of `sweep`; shares all sweep flags including `_add_sweep_args`.
- `rentasweep plan --file PLAN.json [--dry-run] [--json] [--yes]`: preview or run a multi-location or multi-niche plan exported from the workspace.
- `rentasweep packs [--json]`: list unlocked country packs from the signed account session; shows pack names, countries, zones and coverage. Works offline in demo with clearly labelled sample packs.
- `rentasweep config [--json]` and `rentasweep config --set KEY VALUE`: read or update local CLI settings. Allowed keys: `min_rating`, `min_reviews`, `page_limit`, `pages_per_query`, `target_quota`, `backend_url`. Secret-like keys are refused; secrets are never printed or set through this command.
- `rentasweep jobs [--id ID] [--limit N] [--json]`: list discovery jobs or show one job with partitions. Uses a signed query against `/api/discovery/jobs` or `/api/discovery/jobs/:id`.
- `rentasweep audits --url URL [--json]`: run a connect-only website audit for a public URL. Demo mode returns clearly labelled sample output, never live claims.
- `rentasweep sync [--limit N]`: send queued leads in batches up to 100.
- `rentasweep leads [--limit N] [--q TEXT] [--zone Z] [--track T]`: list synced leads.
- `rentasweep dnc list`, `rentasweep dnc add --domain NAME` or `--phone NUMBER`: local do not contact list.
- `rentasweep export --format csv|xlsx|json [--out PATH]`: write leads to a file with formula neutralization.
- `rentasweep doctor [--json]`: local setup checks.
- `rentasweep diagnostics [--json]`: alias of `doctor`.
- `rentasweep version`: print installed version.

## Plan file

Accepted shapes: a raw v1 request with `countries`, `locations`, `niches`, `search`, `target`, or a saved preview with `plan` or `normalized_plan` wrapping those fields.

Supported fields:
- `locations`: strings, or objects with `raw_input` or `name` and optional `country_code` or `country`, and optional `type`.
- `niches`: strings, or objects with `phrase`, `custom_phrase`, `name` or `taxonomy_id`.
- `target.scope`: `job_total_unique` (default), `per_location`, `per_niche`, `per_location_niche`.
- `target.value`: integer from 1 to 1000.
- Maximum 12 location x niche partitions. A scan batch is capped at 100.
- `--dry-run` validates the file, resolves every location against unlocked packs, saved places or coordinates and prints each unit. It makes no scan and no provider request.
- A location outside the selected country pack fails before scanning. Unknown places need explicit `lat,lng` coordinates.
- Without `--yes` and without a terminal, a real plan run fails with exit code 2. Interactive users get one confirmation prompt.
- On provider failure the CLI stops, keeps completed partition results and exits 1. JSON output includes per-partition stats and totals.

## Signed requests

- `ingest.fetch_jobs` and `ingest.fetch_job` build signed query parameters (`email`, `timestamp`, `nonce`, `signature`) with `SESSION_HMAC_SECRET` or the configured `--hmac-secret`. The worker rejects stale, replayed or unsigned queries with 401.
- `auth_gatekeeper.consume_quota` signs the payload when `session_hmac_secret`, `RENTAGONE_HMAC_SECRET` or `RENTASWEEP_HMAC_SECRET` is available; it always sends `request_id` for idempotent ledger charging. The worker verifies the signature when present, enforces 30 calls per minute per IP and a 15 minute timestamp window. Unsigned calls remain accepted unless the owner sets `ENFORCE_LEGACY_CONSUME_SIGNATURE=true`.

## Demo mode

`--demo` runs fully offline with a simulated API that verifies HMAC signatures and a simulated provider. Demo mode never pairs a device, reads a real account file or writes production data. Demo API routes include `/api/discovery/jobs` with detail and `/api/sandbox`, and both return `live:false, sample:true`. Audits in demo are labelled sample.

## Known limits and missing parity

The CLI sweep engine does not call the server discovery job creation API. Web discovery and CLI discovery share plan semantics, target rules and save and ledger paths, but execution uses different providers and request shapes. Pause, resume, cancel and selective partition retry are not exposed as CLI commands because the backend has no queue. A single CLI scan is capped at 100 per partition. `jobs` is read-only. `packs` and `config` are read-only except the small config allowlist.

## Legacy CLI

`client_v7_1/main.py` remains for backward compatibility. Its `consume_quota` calls now send `request_id`, can be signed, and reach the API root route. New work should use `rentasweep`.

## Tests

`python3 -m unittest discover -s client_v7_1/tests`: 88 tests passed on 2026-12-23, including `TestV17CliCommands` (6 tests) for new commands, routes and demo honesty.

## Completion update (2026-12-23)

Output controls `--quiet`, `--verbose` and `--no-input` are implemented. Failures return a stable error envelope. Export supports CSV, XLSX, JSON and JSONL. Server discovery flags and `jobs --action run|pause|resume|cancel|retry|inspect` use the shared Worker job pipeline and signed CLI bodies. TUI suite passed 88 tests; live provider and remote device flows remain external gates.
