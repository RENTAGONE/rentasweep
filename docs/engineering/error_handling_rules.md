# Error Handling Rules

## 1. Required states

Every major operation must define and render: initial, loading, success, empty, validation failure, authentication failure, authorization failure, rate limit, network failure, server failure, partial success, and retry behavior where safe.

## 2. Server errors

- Use the stable error shape and HTTP status table in `docs/engineering/api_contract_rules.md`.
- Validation errors explain what to fix and use 400 with a stable code. Do not leak SQL, stack traces, or internal identifiers.
- Auth failure is 401. Permission, tier, feature, quota, hold, and CSRF failures are 403 with a specific code. Missing resources are 404. Conflicts are 409. Expired codes are 410. Oversize is 413. Rate limit is 429 with `retry_after` where known. Upstream failure is 502. Missing configuration or maintenance is 503.
- Unexpected exceptions return 500 `INTERNAL_ERROR` with no stack trace or SQL text to the caller. Log full detail server-side only.
- Partial success must return real counts and state. Never return `ok: true` for a write that did not happen.
- Preserve existing data on failed update. Validate before writing and use transactions when multiple writes must stay consistent.

## 3. Frontend errors

- All API calls use `api/client.ts`, which normalizes errors and hides raw server text for unexpected failures.
- Show `ErrorBanner` with a retry action when retry is safe. A failed write keeps form values and shows a failure message; a write with unknown outcome must say the result is unknown, not pretend success.
- 401 triggers one coordinated sign-out. Do not redirect in a loop. Auth pages opt out of global redirect.
- Rate-limit errors show the retry time when provided. A 429 on `/api/auth/me` currently renders workspace error state; the limiter now allows normal reload volume.
- Loading buttons block duplicate submits. Show progress text and never show success before the server confirms.
- Empty states explain the next action (add a lead, run a CLI sweep, clear filters) and use real links/buttons.

## 4. CLI errors

- Exit codes: 0 success, 1 handled operation error, 2 usage error. A rejected sync must never exit 0.
- Every command prints a clear error and, where known, a next step from the hint map (for example `SESSION_MISSING` -> run `rentasweep login`).
- Network failures identify the API URL and connection. Signature failures tell the user to check the HMAC secret and clock. Missing keys explain how to use Free Mode or pass a key.
- XLSX export without openpyxl explains `pip install openpyxl`. The installer now installs it, so this should only occur in a manual source setup.
- `--json` mode prints exactly one JSON object to stdout and writes UI noise to stderr. Failure JSON includes `ok: false`, `error`, and `code`.

## 5. Recovery and honesty

- Offer retry only for operations that are safe or idempotent. Do not offer undo unless an actual undo exists.
- Do not clear inputs after a recoverable failure.
- Do not hide errors behind a success toast or generic "something went wrong" when a specific safe cause is known.
- Document known external failures (no email provider, no Cloudflare credentials, no live discovery key) as limitations, not as product success.
