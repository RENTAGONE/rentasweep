# Architecture Rules

## 1. System ownership

- The Cloudflare Worker owns authentication, authorization, account ownership, plan entitlements, quotas, lead persistence, audit persistence, upgrade state, session revocation, rate limits, CSRF checks, and privileged operations.
- D1 is the only durable store in production. The local SQLite shim in `tests/lib/d1_sqlite.mjs` exists only for local tests and staging.
- The React frontend displays and organizes server data. It must not invent plan limits, quota remaining values, scores, pricing, payment rails, or permissions.
- The Python CLI uses documented Worker routes. It must not assume routes that do not exist. `/api/leads/batch` is a fallback only; `/api/leads/sync` and `/api/ingest` are the real routes.
- The audit engine is pure and shared by Worker paths and tests. Scoring changes require tests and an explicit product reason.
- `/hq` is a separate owner console. Do not expose admin secrets, tokens, or owner APIs to non-OWNER users or public bundles.

## 2. Integration contracts

Every integration must define input shape, output shape, auth, authorization, validation, failure modes, retry behavior, rate limits, persistence, and tests. The contract lives in `docs/API_CONTRACT.md` for Worker routes and in this rulebook for cross-system expectations.

- Frontend calls go through `frontend/src/api/client.ts` and `endpoints.ts`. Do not add ad hoc fetches or append `?email=` for browser session routes.
- The frontend never handles raw session tokens; cookies are HttpOnly.
- CLI requests are signed with HMAC-SHA256 over canonical JSON or sorted query parameters. Timestamp and nonce rules are enforced by Worker.
- Exports use the same server-side filter and redaction logic as the leads list. Never export from local UI state only.
- Proof Cards read persisted leads and show only public-safe fields.
- Do not hardcode a successful response to hide a broken integration. A failure must surface as an error or a clear unavailable state.

## 3. Preserve working architecture

- Do not migrate frameworks or rewrite the Worker without a written technical justification and an owner decision.
- Prefer repairing the existing path over adding a parallel one.
- Keep the single canonical React frontend; the legacy frontend is removed. Rollback uses Git history, Worker deployment rollback or the earlier archives.
- New dependencies need a real need. Frontend runtime dependencies are React and React DOM only. CLI dependencies are pure Python packages listed in `client_v7_1/requirements.txt`. Worker runtime uses Cloudflare bindings plus existing `libphonenumber-js`.

## 4. Routing rules

- The canonical React app at `/` and `/workspace/*` uses history routing; the Worker serves the matching shell (`public/index.html` for public/auth routes and `/workspace/device`; `public/workspace/index.html` for other `/workspace/*`). Retired `/next*` and old legacy `*.html` paths return the branded 404. Do not reintroduce a second frontend; keep API contracts, auth/session, `/hq`, DNC, quotas and tenant isolation unchanged when touching routing.
- Do not add a public URL that the Worker does not route in `wrangler.toml` `run_worker_first` and `handleFetch`.
- Every new API route needs explicit method checks, CORS/CSP handling through the common `/api/*` branch, validation, auth, tests, and a contract entry.
- Unknown workspace paths must show a clear not-found state, not a blank screen.

## 5. Failure and recovery rules

- Network or server failures must never show a success state.
- Writes that fail after dispatch may have unknown outcome; preserve user input and offer retry.
- Background work uses `ctx.waitUntil` and must not block the response incorrectly.
- Partial success must report real counts from the database (`changes`), not the requested count.
- External provider failure must be shown as a failure or unavailable state, never replaced with fabricated results.
