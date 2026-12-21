# Pass 4 Known Limitations

Date: 2026-12-20. This file lists remaining limits and external blockers. Do not describe these as working features. Existing limits in `docs/quality/known_limitations.md` remain valid unless updated there.

## New or changed in Pass 4

- **Web discovery runs synchronously.** `POST /api/discovery/jobs` creates a persisted job (`queued` -> `running` -> `completed`/`failed`) and waits for discovery and audits before returning the terminal job. There is no background queue, cancellation endpoint, or partial-progress percentage. A request can take several seconds (up to 10 websites, audit concurrency 3, 10 s provider timeout, 6 s per website fetch). Payloads that are not JSON objects (`null`, arrays) are rejected with 400. Provider errors, malformed provider JSON, timeouts and empty first providers fall through to the next provider; a failing candidate audit becomes `unreachable` without failing the job.
- **Live providers are not verified.** Serper and SerpApi requests are tested with mocked responses only; no paid keys exist in this workspace. DuckDuckGo HTML returned HTTP 403 from this sandbox. The failure was recorded honestly in a real browser run, but free-mode results are not proven end to end.
- **Worker free fallback is DuckDuckGo HTML parsing.** It depends on the public response layout. A change or block on that host produces an honest provider error, not results.
- **No user BYOK storage.** Provider keys are server environment secrets only (`SERPER_API_KEY`, `SERPAPI_API_KEY`). `/api/providers` exposes configured booleans, not values. The CLI still keeps its own provider key in local configuration for local sweeps; that is separate from server connections.
- **No provider balance or credit display.** The Worker does not receive reliable balance data from these endpoints, so the Connections page does not show it.
- **Discovery result limit is 10 per web job.** The Worker clamps `limit` to 1-10. CLI sweeps can process larger batches (engine limit and sync batches of 100), but web discovery is bounded to control latency and paid calls. This is a deliberate Pass 4 limit, not a queue.
- **The legacy frontend is removed from the delivered product.** `legacy_frontend/`, old HTML pages, `lists.js`, `/next*` and old `*.html` redirects and hash URL compatibility are gone. Retired paths return the branded 404. Rollback is a Worker deployment rollback or restoring `rentasweep-v1.1.2-pass4-final.zip` (pre-removal) or `rentasweep-v1.1.2-pass4.zip` (pre-migration).
- **Discovery candidates are not leads until saved.** Saving uses `/api/leads/add-manual`, so a website is audited again at save time. This is deliberate to keep one quota/dedupe path, but a slow site can make the save button take several seconds.
- **Blocked or unreachable websites are not scored.** They are shown as `Website blocked` or `Website unreachable` with no score and no findings. They cannot be saved from the Discovery table when blocked; unreachable sites can still be saved by hand if the URL is correct. Missing websites keep the documented canonical score 100.
- **`auditExternal` HTML fix changes live audit results.** `/api/sandbox`, `/api/leads/add-manual` and discovery now include HTML-derived findings (viewport, schema, CTA, broken links, ad spend, heavy page). Scores computed from facts are unchanged; defect lists can now include additional evidence codes. This is a correctness fix, not a new scoring formula. A second latent defect was fixed: `stale_copyright` now parses all `20xx` years in the copyright match and flags when the maximum year is below 2024; fixture tests are in `tests/test_html_audit.mjs`.
- **CLI multi-location scope.** The current TUI runs one selected place or zone per sweep; the legacy TUI supports selecting multiple zones. A single current-TUI command does not expand one category across many cities automatically.
- **Export evidence not re-parsed in Pass 4.** Export code is unchanged since Pass 3, where Worker CSV/JSON, CLI CSV/XLSX/JSON, and legacy CSV were parsed with `csv`, `json`, and `openpyxl`. Pass 4 did not rerun that parse.
- **Master Project Vault absent.** No canonical Master Project Vault file exists in this repository or workspace. Project state lives in `docs/`, `README.md`, and the root context/handoff files. Do not claim the vault was updated.

## Retained external blockers

- No Cloudflare credentials: staging and production Worker/D1 not deployed or verified; local SQLite is not Cloudflare D1.
- No real email provider key: OTP/magic-link delivery mocked only; local staging has email auth off.
- No real Windows PowerShell run, Termux device, macOS binary run, WebKit/Safari, Firefox post-change pass, physical mobile device, or screen reader.
- GitHub Actions workflows and a fresh `v1.1.2` release asset set were not executed or published.
- GitHub release `v1.0.1` still carries the older CLI bundle.
- Production `/api/health` remains `1.1.0` until an approved deploy.
- Manual OWNER `/hq` walkthrough on Cloudflare staging and owner production approval remain required.

## Accepted technical limits retained

- Rate limits are in-memory per isolate. Discovery creation is 10/min/IP; `/api/auth/me` 60/min; auth/admin/sandbox/payment routes share 10/min; request-code 3/email/15 min.
- Browser sessions are HMAC cookies with revocation rows in `sessions`; legacy two-part cookies still accepted. Signed CLI nonces are stored in `sessions` with 7-day cleanup.
- CSV/XLSX formula protection is a mitigation, not a guarantee for every spreadsheet program. JSON keeps raw values; phone-like `+` values are preserved.
- No real outreach sending, no simulated checkout success, no branch member invite UI in the new frontend, no currency-aware branch totals, no CLI self-update command, no Linux/Windows compiled binary workflow.

## Final delivery verification notes

- Final legacy-removal verification (2026-12-21): Chromium headless against the local staging Worker, 48/48 checks. Retired paths return branded 404; magic link sign-in, workspace direct/refresh, Discovery job and two saves with persistence, Leads reload, Connections error alert and no secret, Back/Forward, device deep links, keyboard focus, 0 overflow, axe 0, sign-out and no console errors. Provider and website responses were mocked outside the repository; these are simulated provider results.
- Android-first owner test steps and staging commands: `PASS4_OWNER_TESTING_GUIDE.md`. Provider and website responses were mocked by a temporary preload outside the repository because paid keys are absent and DuckDuckGo returned HTTP 403 in the sandbox.
- Cloudflare asset-edge routing (`run_worker_first` for `/`, canonical routes, `/assets/*`, `/hq`, `/*.html`), real D1, real email, live providers, Windows/Termux/macOS, Firefox/WebKit/Safari, screen readers and GitHub Actions remain unverified; see `PASS4_OWNER_ACTIONS.md`.
