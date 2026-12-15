# Cloudflare app - Worker, D1 and portal

One Worker serves the API, the static portal and the installers. D1 holds users,
devices, leads, packs, payments and sessions.

## Files

| Path | Purpose |
| --- | --- |
| `wrangler.toml` | Worker entry, D1 binding `DB`, `[assets]` binding `ASSETS` |
| `schema.sql` | Indexed tables for D1 free plan limits |
| `src/worker.js` | The whole edge API |
| `public/index.html` | Landing page with the live audit sandbox and pricing |
| `public/app.html` | Customer CRM workspace |
| `public/admin.html` | Owner command center |
| `public/assets/` | Shared styles, portal core, landing and admin scripts |

## Local preview without Wrangler

`node tools/dev_server.mjs --port 8787` runs `src/worker.js` against
`node:sqlite` and serves `public/`, so the whole portal and API can be exercised
on one origin. It applies `schema.sql`, seeds the owner country packs, and
prints its development secrets at startup. Use it for UI work; still use
`wrangler dev` when you need to validate Workers specific behaviour.

## API

All JSON. Errors return `{"ok":false,"error":"..."}` with a 4xx or 5xx status.

### Session

`POST /api/session`

```json
{
  "action": "session",
  "email": "buyer@example.com",
  "license_key": "RG7-...",
  "device_id": "sha256-device-hash",
  "device_name": "pixel-7",
  "timestamp": "2026-12-07T10:00:00Z",
  "nonce": "32-hex-chars",
  "requested_country": "dhaka_bd"
}
```

Returns `{ok, payload, signature}`. The client verifies `signature` with
HMAC-SHA256 over the canonical JSON of `payload`. A rejected timestamp window
is 15 minutes, and a reused nonce is rejected.

`payload` contains `unlocked_packs` (canary-shifted coordinates), `account`,
`quota`, `billing_config`, `latest_version` and `update_notice`.

The request must carry its own `signature`, an HMAC-SHA256 over the canonical
JSON of the body without the `signature` field. Unsigned requests get
`401 request signature required`, so a guessed email cannot fetch packs.

### Score and redact

`POST /api/score-and-filter`

Body is `{payload, signature}`. Leads are read from the signed `payload`, never
from the unsigned envelope. The Worker rescores every lead, then returns
`unlocked` and `locked` buckets. On FREE, Track C and GOD-TIER rows are blinded:
name, phone, email, address, website and social URLs are emptied, followers are
bucketed, and a teaser string is attached.

### Leads

Both endpoints require a request signature, so an email alone never reads or
writes another account's CRM.

- `POST /api/leads/sync` with `{email, leads, timestamp, nonce, signature}`.
  The signature is HMAC-SHA256 over the canonical JSON of the body without the
  `signature` field. One `env.DB.batch()` call, upsert on
  `(user_id, place_hash)`.
- `GET /api/leads?email=&limit=&timestamp=&nonce=&signature=` plus optional
  `track`, `zone`, `status`, `q`, `offset`. The signature covers every query
  parameter except `signature`, so a tampered filter is rejected with 401.

### Sandbox

`GET /api/sandbox?niche=local-services&city=Dhaka&url=https://example.com`

With `url`, the Worker fetches the page and returns a real factual audit: TLS,
status, viewport, measured response time, conversion elements, pixels and
JSON-LD. Without `url`, it returns blind teaser samples marked `sample:true`.
Rate limited to 20 requests per minute per IP.

### Payments

- `POST /api/payments/submit` with `{email, trx_id, plan, amount}` stores a
  PENDING manual payment.
- `POST /api/webhooks/lemonsqueezy` verifies `x-signature` with
  `LS_WEBHOOK_SECRET`, mints a key, records the payment and notifies Discord.

### Admin

Every call needs the header `x-admin-secret: <ADMIN_SECRET>`.

| Path | Method | Action |
| --- | --- | --- |
| `/api/admin/overview` | GET | Counts, plans and the pending queue |
| `/api/admin/payments/approve` | POST | Approve a payment and mint a key |
| `/api/admin/payments/reject` | POST | Reject a payment |
| `/api/admin/keys/mint` | POST | Mint or rotate a key for a plan |
| `/api/admin/keys/revoke` | POST | Downgrade to FREE and clear the key |
| `/api/admin/devices/reset` | POST | Clear a user's device slots |
| `/api/admin/packs` | POST | Upload `{packs:[...]}` and purge the edge cache |
| `/api/admin/broadcast` | POST | Send one Discord operational note |

### Installers

`GET /install.sh` and `GET /install.ps1` render from `DOWNLOAD_BASE`.

## Submit a manual action form

The Worker also accepts the thin client's legacy action POST at `/`:
`session`, `billing`, `register`, `status`, `consume_quota` and
`submit_payment`.

## D1 free plan discipline

- Sessions: one read plus one batched write, with the nonce cleanup in the same
  batch.
- Packs: read through `caches.default` for 5 minutes per tier bucket.
- Lead sync: one `env.DB.batch()` per request, capped at 100 rows.
- Every hot filter has a covering index in `schema.sql`.
