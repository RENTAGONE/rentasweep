# RentaSweep Cloud Frontend Handoff

This document is the complete contract for the Cloudflare Worker in
`cloudflare_app/src/worker.js`, the D1 schema in `cloudflare_app/schema.sql` and
the bindings and flags in `cloudflare_app/wrangler.toml`. It is written for the
frontend team so the portal can be rebuilt or restyled without reading the
Worker source. Every route, key and code below was taken from that source.

|  |  |
| --- | --- |
|  |  |
|  |  |

Brand name is runtime configuration: `APP_BRAND_NAME` in `wrangler.toml`, with
the literal fallback `"RentaSweep"` inside the Worker. The brand appears in the
proof card title, watermark and `x-app-brand` header, in pitch footers, and in
the custom 404, `robots.txt` and `sitemap.xml` responses. Never hardcode the
brand in frontend copy that the Worker also renders.

---

## 1. API Route Matrix

Common behavior:

- API responses carry `cache-control: no-store` and JSON content type unless
  noted. Every `/api/*` response also gets the security headers
  (`content-security-policy`, `x-content-type-options`, `x-frame-options`,
  `referrer-policy`) and the CORS headers locked to `PUBLIC_ORIGIN`.
- `OPTIONS` on any path returns 204 with the CORS headers.
- `/api/admin/`, `/api/auth/`, `/api/sandbox` and `/api/payments/submit` are
  rate limited to 10 requests per 60 seconds per IP and matched route path.
- Auth types:
  - `none`: public.
  - `cookie`: `rs_session` HttpOnly cookie plus the `?email=` query parameter.
  - `manager`: cookie session for a user whose plan is `OWNER` or `AGENCY`, or
    whose role is `owner`.
  - `hmac`: the body or query is signed with `SESSION_HMAC_SECRET` using the
    canonical JSON form (`canonical()` sorts object keys).
  - `admin`: the `x-admin-secret` header must equal `ADMIN_SECRET`.

| Method | Path | Auth | Request JSON keys | Response JSON keys |
| --- | --- | --- | --- | --- |
| GET | `/api/health` | none | none | `ok`, `service`, `version` |
| POST | `/api/session` | hmac | `action`, `email`, `license_key`, `name`, `referral_code`, `referred_by`, `device_id`, `device_name`, `timestamp`, `nonce`, `requested_country`, `signature` | `ok`, `payload`, `signature`, `latest_version` |
| POST | `/` | hmac | same as `/api/session`, or `action` of `billing`, `register`, `status`, `consume_quota`, `submit_payment` | action dependent, see below |
| POST | `/api/score-and-filter` | hmac | `signature`, `payload` (`email`, `timestamp`, `leads`) | `ok`, `plan`, `unlocked`, `locked`, `counts` |
| POST | `/api/leads/sync` | hmac | `email`, `nonce`, `timestamp`, `signature`, `leads` | `ok`, `synced`, `skipped_dnc`, `god_tier` |
| GET | `/api/leads` | cookie or signed query | query: `email`, `track`, `zone`, `status`, `q`, `limit`, `offset`, `signature` | `ok`, `leads`, `count`, `total` |
| POST | `/api/leads/bulk` | cookie | `ids`, `status`, `suppress` | `ok`, `updated`, `suppressed` |
| POST | `/api/leads/pitch` | cookie | `id`, `business_name`, `language` | `ok`, `primary_channel`, `initial_pitch`, `footer`, `day3_followup`, `cold_email` |
| POST | `/api/leads/status` | body email | `email`, `place_hash`, `proof_id`, `id`, `status`, `note`, `deal_value`, `deal_currency` | `ok`, `status`, `note`, `deal_value`, `deal_currency`, `followup_cleared` |
| POST | `/api/branches/mint` | manager | `name`, `region_code`, `default_channels`, `monthly_lead_cap`, `branding_name`, `branding_contact`, `booking_url`, `commission_split_pct` | `ok`, `branch_id`, `branch` |
| POST | `/api/branches/members` | manager | `branch_id`, `email`, `role` | `ok`, `email`, `role`, `branch_id`, `otp_code`, `magic_url`, `expires_at` |
| GET | `/api/branches/summary` | manager | none | `ok`, `branches` |
| POST | `/api/dnc` | cookie | `domain`, `website`, `phone`, `reason`, `branch_id` | `ok`, `domain`, `phone` |
| GET | `/api/dnc` | cookie | none | `ok`, `entries` |
| POST | `/api/agency/profile` | cookie | `agency_name`, `agency_contact`, `booking_url`, `webhook_url`, `rotate_api_key` | `ok`, `agency_name`, `agency_contact`, `booking_url`, `webhook_url`, `api_key` (only when rotated) |
| POST | `/api/upgrades/request` or `/api/upgrade-requests` | body email or cookie | `email`, `plan`, `requested_plan`, `contact_handle`, `note` | `ok`, `status` |
| GET | `/api/sandbox` | none | query: `url`, `niche`, `city`, `name`, `country` | `ok`, `live`, `sample`, `audit` or `teasers` |
| POST | `/api/auth/verify` | none | `email`, `code`, `magic`, `token` | `ok`, `email`, `plan` plus `set-cookie` |
| GET | `/api/auth/me` | cookie | query: `email` | `ok`, `email`, `plan`, `role`, `branch_id`, `branch_info`, `quota_used`, `quota_limit`, `quota_reset_at`, `god_tier_used`, `god_tier_limit`, `daily_stats`, `agency_profile`, `devices`, `feature_flags`, `territory_stats`, `account`, `quota`, `flags` |
| POST | `/api/auth/logout` | none | none | `ok` plus a clearing `set-cookie` |
| POST | `/api/auth/device/start` | none | `device_id`, `device_name` | `ok`, `device_code`, `user_code`, `device_id`, `expires_at` |
| POST | `/api/auth/device/approve` | body email, optional cookie | `user_code`, `email` | `ok`, `approved` |
| POST | `/api/auth/device/poll` | none | `device_code` | `ok`, `status`, `device_token`, `email`, `plan` |
| POST | `/api/payments/submit` | none | `email`, `trx_id`, `plan`, `amount` | `ok`, `status`, `message` |
| POST | `/api/webhooks/lemonsqueezy` | `x-signature` HMAC | raw LemonSqueezy JSON | `ok`, `plan`, `license_key`, `status`, `ignored` |
| GET or POST | `/api/admin` and `/api/admin/<action>` | admin | action dependent | action dependent |

### `/api/session` response payload

`payload` is a signed object with keys: `nonce`, `timestamp`,
`requested_country`, `email`, `device_id`, `unlocked_packs`, `account`
(`email`, `name`, `plan`, `license_key`, `referral_code`, `trial_claimed`),
`quota` (`plan`, `limit`, `remaining`, `daily_used`, `monthly_used`,
`unlocked_per_day`, `monthly_cap`), `billing_config` (`plans`, `gateway`,
`checkout_url`, `payment_instructions`, `plan`), `devices` (`bound`,
`reset_hint`), `latest_version`, `update_notice`, `issued_at`, `signing_key`.

`POST /` with an action returns:

- `billing`: `ok`, `billing_config`.
- `register` or `status`: `ok`, `account` (`email`, `name`, `plan`,
  `license_key`, `referral_code`).
- `consume_quota`: `ok`, `leads_used`, `sweeps_today`, `bound_devices`,
  `quota` (`limit`, `remaining`).
- `submit_payment`: same as `/api/payments/submit`.

### `/api/leads` row keys

Each row in `leads` contains: `id`, `branch_id`, `proof_id`, `track`, `tier`,
`capability_tier`, `business_name`, `niche`, `phone`, `email`, `zone`,
`country`, `primary_channel`, `channels_json`, `website`, `normalized_domain`,
`social_url`, `rating`, `reviews_count`, `is_god_tier`, `friction_score`,
`defect_flags_json`, `pipeline_status`, `deal_value`, `deal_currency`,
`pitched_at`, `notes`, `score_delta`, `leak_summary`, `status`, `proof_views`,
`last_viewed_at`, `payload_json`, `synced_at`, plus any key from `payload_json`.
Rows over quota, locked Track C rows on FREE, and GOD-TIER rows over the plan
cap are returned redacted with `locked: true`, `follower_bucket` and `teaser`.

### Admin action matrix

All admin calls use the `x-admin-secret` header. Actions marked POST read the
listed JSON keys.

| Action | Method | Request keys | Response keys |
| --- | --- | --- | --- |
| `overview` (or `/api/admin`) | GET or POST | none | `ok`, `users`, `plans`, `leads`, `pending_payments`, `devices`, `packs`, `queue` |
| `users/provision` | POST | `email`, `plan`, `max_devices` | `ok`, `email`, `plan`, `otp_code`, `magic_url`, `expires_at` |
| `upgrade-requests` | GET | none | `ok`, `requests` |
| `upgrade-requests/approve` | POST | `id` | `ok`, `email`, `plan` |
| `upgrade-requests/reject` | POST | `id` | `ok` |
| `users/rotate-sessions` | POST | `email` | `ok`, `email` |
| `users/suspend` | POST | `email` | `ok`, `email`, `status` |
| `users/kick-device` | POST | `device_hash` | `ok` |
| `payments/approve` | POST | `id` | `ok`, `plan`, `license_key`, `email` |
| `payments/reject` | POST | `id` | `ok` |
| `keys/mint` | POST | `email`, `plan` | `ok`, `email`, `plan`, `license_key` |
| `keys/revoke` | POST | `email` | `ok`, `email`, `plan` |
| `devices/reset` | POST | `email` | `ok`, `removed` |
| `packs` | POST | `packs` | `ok`, `packs`, `zones` |
| `broadcast` | POST | `message` | `ok`, `notified` |
| `devices/kick` | POST | `device_hash`, `device_id` | `ok`, `revoked` |
| `users/rotate` | POST | `email` | `ok`, `email`, `token_version` |
| `upgrades/resolve` | POST | `id`, `decision`, `status` | `ok`, `id`, `status`, `plan` |
| `qa/cleanup` | POST | none | `ok`, `removed` |

---

## 2. Auth Flows

### Zero-key email auth

1. Owner or manager provisions the account (`/api/admin/users/provision` or
   `/api/branches/members`). The Worker returns a 6 digit OTP (`otp_code`), a
   `magic_url` that contains a 24 byte magic token, and `expires_at` 15 minutes
   ahead. Both hashes are stored in `auth_tokens`.
2. `POST /api/auth/verify` with `email` plus either `code` (OTP) or `magic`
   (the token from the URL, also accepted as `token`). Magic-only works with no
   email: the Worker resolves the account from `magic_hash`.
3. A valid unused, unexpired credential is burned (`used_at` set) and the
   Worker returns `{ ok: true, email, plan }` and sets the session cookie
   `rs_session` with `HttpOnly; Secure; SameSite=Strict; Path=/;
   Max-Age=2592000`. The cookie value is `HMAC-SHA256(secret,
   user_id + ":" + token_version)`.
4. Suspended accounts and unknown credentials fail with `SESSION_MISSING` 403.
5. `token_version` rotation invalidates every issued cookie; `/api/auth/me`
   then answers `TOKEN_ROTATED` 401.

### `/api/auth/me` full shape

Requires the cookie and `?email=`. Keys:

- `ok`, `email`, `plan`, `role`, `branch_id` (null when unscoped).
- `branch_info`: null, or `id`, `name`, `region_code`, `default_channels`
  (parsed array), `commission_split_pct`.
- `quota_used`, `quota_limit`, `quota_reset_at` (month string for PRO, day for
  FREE), `god_tier_used`, `god_tier_limit` (-1 for OWNER, 200 AGENCY, 30 PRO, 0
  FREE).
- `daily_stats`: `pitched_today`, `replied_today`, `demos_today`,
  `followups_due`, `proof_views_today`.
- `agency_profile`: `agency_name`, `agency_contact`, `booking_url`,
  `webhook_url` (empty unless AGENCY or OWNER).
- `devices`: array of `device_hash`, `device_id`, `device_name`,
  `last_seen_at` for non revoked devices.
- `feature_flags`: `PAYMENTS_ENABLED`, `PUBLIC_SIGNUP_ENABLED`,
  `EMAIL_AUTH_ENABLED` as booleans.
- `territory_stats`: array of `country`, `zone`, `c`.
- `account`: `email`, `name`, `plan`, `role`, `status`.
- `quota`: `plan`, `limit`, `remaining`, `daily_used`, `monthly_used`.
- `flags`: lowercase duplicates `payments_enabled`, `public_signup_enabled`,
  `email_auth_enabled`.

### CLI device approval

1. `POST /api/auth/device/start` with `device_id` and `device_name` returns a
   `device_code`, a human `user_code` like `RS-1234`, and a 15 minute
   `expires_at`.
2. The signed in browser calls `POST /api/auth/device/approve` with `user_code`
   and `email`. A cookie, when present, is verified. The row records
   `approved_user_id` and `approved_at`.
3. The CLI calls `POST /api/auth/device/poll` with `device_code`. While pending
   it gets `{ ok: true, status: "pending" }`. Once approved it gets
   `{ ok: true, status: "approved", device_token, email, plan }` and the code
   row is deleted. The device is registered in `devices`, and the plan device
   cap is enforced with `TIER_LOCKED` 403 when full.

### Logout

`POST /api/auth/logout` returns `{ ok: true }` and sets
`rs_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`.

---

## 3. Standardized Error Codes

Newer routes answer the shape `{ ok: false, code, message, retry_after }`.
`retry_after` is present on rate limits (seconds). Legacy routes from the first
release still answer `{ ok: false, error }` with the same HTTP status; handle
both in the UI.

| Code | HTTP | Meaning |
| --- | --- | --- |
| `INVALID_INPUT` | 400 | Missing or invalid field, bad status value, bad role |
| `SESSION_MISSING` | 400, 401, 403, 404 | No credential, no cookie, unknown account or code |
| `SESSION_EXPIRED` | 401, 410 | OTP, magic token or device code past `expires_at` |
| `INVALID_CODE` | 401 | OTP or magic token already used or never valid |
| `TOKEN_ROTATED` | 401 | Session cookie predates a `token_version` bump |
| `NONCE_REPLAY` | 401 | Reused sync nonce inside the replay window |
| `RATE_LIMITED` | 429 | Too many requests, see `retry_after` |
| `TIER_LOCKED` | 400, 403 | Plan gate, device cap, or payments already enabled |
| `BRANCH_FORBIDDEN` | 403, 404 | Branch missing or not owned by the caller |
| `NOT_FOUND` | 404 | Lead, user, upgrade or proof record missing |
| `INTERNAL` | 500 | Lead sync failed unexpectedly |

Routes that still return `{ ok: false, error }` include `/api/session`, the
`POST /` actions, `/api/leads/status` and most admin actions. UI code should
read `code || error`.

---

## 4. Features That Need UI Controls

### Multi-branch minting and split ledger

- `POST /api/branches/mint` (manager): fields `name` (required), `region_code`,
  `default_channels` (array, defaults to the country router for
  `region_code`), `monthly_lead_cap`, `branding_name`, `branding_contact`,
  `booking_url`, `commission_split_pct` (0 to 100). Response `branch_id` and
  `branch` (`id`, `name`, `region_code`, `default_channels`,
  `commission_split_pct`, `status`).
- `POST /api/branches/members` (manager): `branch_id`, `email`, `role`
  (`branch_lead` or `rep`). Returns a fresh `otp_code` and `magic_url` for the
  member. Branch scoped members only see leads where `branch_id` matches.
- `GET /api/branches/summary` (manager): per branch `leads`, `pitched`,
  `closed_value`, `split_payout` (closed value times split percent), and
  `commission_split_pct`. OWNER sees every active branch, AGENCY only its own.
- UI needs: branch list, mint form, member invite form with OTP display, and a
  split ledger table.

### Multi-channel country router

- Every synced lead stores `primary_channel` and `channels_json` (JSON array).
  Channels are the verified links found in the audited HTML merged with the
  country preset, with `instagram` filtered out.
- Country presets: PH `messenger, viber, whatsapp, call, email`; BD, IN, AE, GB,
  SG, BR `whatsapp, messenger, call, email`; US, CA, AU `sms, email, call,
  messenger`; JP, TH, TW `line, email, call`; VN `zalo, messenger, call`;
  default `whatsapp, email, call`.
- Country names map to ISO codes for Philippines, Bangladesh, India, United
  Arab Emirates, United Kingdom, Singapore, Brazil, United States, Canada,
  Australia, Japan, Thailand, Taiwan and Vietnam.
- `GET /api/sandbox` returns `audit.primary_channel` and `audit.channels` for a
  live scan.
- UI needs: a channel chip row per lead, a primary channel badge, and a
  channel filter or sort.

### Deep audit sandbox

- `GET /api/sandbox?url=` runs a real fetch with an SSRF shield: only http and
  https, no embedded credentials, no loopback, RFC1918, link local or metadata
  hosts. The response `audit` keys are `friction_score`, `friction_max`,
  `leak_summary`, `leak_count`, `defect_codes`, `capability_tier`,
  `primary_channel`, `channels`, `facts`.
- `facts` keys: `site_url`, `fetched`, `http_status`, `ssl_ok`,
  `mobile_ready`, `load_seconds`, `ttfb_ms`, `conversion_path`, `ad_pixels`,
  `schema_types`, `missing_ai_schema`, `channel_links`, `mixed_content`,
  `dead_cta`, `has_localbusiness_jsonld`, `stale_copyright`,
  `has_booking_widget`, `has_whatsapp_widget`, `error`.
- Without a `url`, the response is `live: false`, `sample: true`, `message` and
  `teasers` (`teaser`, `zone`, `locked`). The UI must label sample cards.
- Stored leads carry `defect_flags_json` (array of `code`, `label`) and
  `score_breakdown_json` (the defect weight map). UI needs a defect list and a
  score breakdown.
- Rate limit: 20 sandbox scans per minute per IP inside the Worker, plus the
  shared API limiter.

### Proof card view telemetry

- Columns: `leads.proof_views` (integer, default 0) and `leads.last_viewed_at`
  (ISO string, null before the first view).
- `GET /p/:proof_id` increments both inside `ctx.waitUntil()` after the response
  starts, and skips bot and HEAD traffic. Human views are counted even when the
  60 second edge cache serves the HTML.
- `GET /api/leads` returns both fields per row.
- `GET /api/auth/me` returns `daily_stats.proof_views_today`.
- UI needs: a views column or badge on each lead, a "last viewed" timestamp,
  and a today counter on the dashboard.

### Bulk actions

- `POST /api/leads/bulk` with `ids` (up to 100) and a valid `status` sets
  `pipeline_status`, stamps `pitched_at` for `Pitched`, and can append DNC rows
  from `suppress` (array of `domain` or `website` plus `phone`).
- Response `updated` and `suppressed`. UI needs multi-select, a status picker,
  and a suppression confirmation.

### Pitch compiler

- `POST /api/leads/pitch` with `id` (or a raw `business_name`) and `language`
  (`english`, `banglish`, `taglish`). Response has `primary_channel`,
  `initial_pitch`, `footer` (branded), `day3_followup` and `cold_email` with a
  subject line. UI needs a language switch and copy buttons.

### DNC guard

- `POST /api/dnc` with `domain` or `phone` (plus optional `reason` and
  `branch_id`) adds a suppression row. `GET /api/dnc` lists the latest 200
  entries. Syncs skip suppressed domains and phones and report `skipped_dnc`.
- UI needs a suppression form and table, plus a hint on the sync result.

### Agency profile and webhook

- `POST /api/agency/profile` saves `agency_name`, `agency_contact` and
  `booking_url` for every plan. `webhook_url` and `rotate_api_key` are only
  honored for AGENCY and OWNER. Rotating returns a one time `api_key` starting
  with `rk_`; only its SHA-256 hash is stored.
- AGENCY syncs POST `{ event: "leads.synced", count, god_tier, domains }` to the
  webhook inside `ctx.waitUntil()`.
- UI needs a profile form, a webhook field for agency plans, and a rotate key
  action that shows the key once.

### Upgrade requests

- `POST /api/upgrades/request` (or `/api/upgrade-requests`) with `plan` (or
  `requested_plan`), optional `contact_handle` and `note`, stores a PENDING row
  and answers `{ ok: true, status: "PENDING" }`. It is rejected with
  `TIER_LOCKED` when `PAYMENTS_ENABLED` is true.
- Admins list with `upgrade-requests`, then `upgrade-requests/approve`,
  `upgrade-requests/reject` or `upgrades/resolve` with `decision`.
- UI needs a request form and an admin review queue.

### APP_BRAND_NAME

- `wrangler.toml` sets `APP_BRAND_NAME = "RentaSweep"`. The Worker reads
  `env.APP_BRAND_NAME` and falls back to `RentaSweep` when unset.
- Shown in proof card title and watermark, pitch footer, `x-app-brand` response
  header, custom 404, `robots.txt` and `sitemap.xml`.
- The CLI reads `APP_BRAND_NAME` from the environment through
  `client_v7_1/config.py` (`BRAND_NAME`) and writes it to fact sheet exports.
- UI needs: read the brand from one config constant, not from hardcoded copy.

---

## 5. Public, Admin and Routing Surface

### Public HTML and routing

- `GET /` serves the landing HTML (`indexHtml`).
- `GET /workspace` serves the workspace HTML (`workspaceHtml`).
- `GET /hq` serves the owner console HTML (`hqHtml`).
- `GET /app.html` and `GET /app` are removed and return the branded 404 (use `/workspace`).
- `GET /admin.html` and `GET /admin` require an OWNER session and redirect to `/hq`; non-owners get the cloaked 404.
- `GET /p/:proof_id` serves the public proof card HTML. It returns 403 with a
  suspension notice when the owning account is not active, and 404 for an
  unknown proof id.
- `GET /install.sh` and `GET /install.ps1` serve the installers built from
  `DOWNLOAD_BASE`.
- `GET /robots.txt` allows `/`, disallows `/hq`, `/workspace` and `/api/`, and
  points at `PUBLIC_ORIGIN/sitemap.xml`.
- `GET /sitemap.xml` lists the `PUBLIC_ORIGIN` root only.
- Any other path falls through to the `ASSETS` binding, then to the custom 404
  page, then to a plain text 404 when the binding is missing.
- `/api/*` never falls through to assets.

### Bindings and secrets (`wrangler.toml`)

- `name = "rentasweep"`, `main = "src/worker.js"`,
  `compatibility_date = "2026-12-01"`, `workers_dev = true`.
- `[assets]` directory `./public`, binding `ASSETS`, SPA not found handling.
- `[observability] enabled = true`.
- D1 binding `DB`, database name `rentasweep`.
- Vars: `APP_BRAND_NAME`, `LATEST_VERSION`, `PUBLIC_ORIGIN`, `GATEWAY`,
  `PRICE_PRO`, `PRICE_AGENCY`, `DOWNLOAD_BASE`, `PAYMENT_INSTRUCTIONS`,
  `UPDATE_NOTICE`, `PAYMENTS_ENABLED`, `PUBLIC_SIGNUP_ENABLED`,
  `EMAIL_AUTH_ENABLED`.
- Secrets (never in the repo): `SESSION_HMAC_SECRET`, `ADMIN_SECRET`,
  `DISCORD_WEBHOOK`, `LS_WEBHOOK_SECRET`, `CHECKOUT_URL`.

### Feature flags

| Flag | Value | Effect |
| --- | --- | --- |
| `PAYMENTS_ENABLED` | `"false"` | When false, upgrade requests are accepted. When true, they answer `TIER_LOCKED` and the UI should use checkout |
| `PUBLIC_SIGNUP_ENABLED` | `"false"` | Exposed through `feature_flags` and `flags`; gate any signup UI on it |
| `EMAIL_AUTH_ENABLED` | `"false"` | Exposed through `feature_flags` and `flags`; gate email auth UI on it |

`GET /api/auth/me` repeats the flags twice: uppercase under `feature_flags`
and lowercase under `flags`.

---

## 6. Database Contract

Core tables used by the API:

- `users`: `id`, `email`, `name`, `plan`, `role`, `branch_id`, `max_devices`,
  `token_version`, `status`, `agency_name`, `agency_contact`, `booking_url`,
  `api_key_hash`, `webhook_url`, `license_key`, `allowed_countries`,
  `daily_used`, `daily_reset_at`, `monthly_used`, `monthly_reset_at`,
  `god_tier_used`, `referral_code`, `referred_by`, `disabled`, `created_at`.
- `branches`: `id`, `owner_user_id`, `name`, `region_code`,
  `default_channels_json`, `monthly_lead_cap`, `branding_name`,
  `branding_contact`, `booking_url`, `commission_split_pct`, `status`,
  `created_at`.
- `leads`: every column in the `/api/leads` row list plus `proof_views`,
  `last_viewed_at`, with a unique `(user_id, place_hash)` key.
- `dnc_list`: `id`, `user_id`, `branch_id`, `normalized_domain`, `phone`,
  `reason`, `created_at`.
- `auth_tokens`: `id`, `user_id`, `email`, `code_hash`, `magic_hash`,
  `expires_at`, `used_at`, `created_at`.
- `device_codes`: `device_code`, `code`, `user_code`, `device_id`,
  `device_name`, `user_id`, `approved_user_id`, `approved_at`, `status`,
  `expires_at`, `created_at`.
- `upgrade_requests`: `id`, `user_id`, `email`, `plan`, `requested_plan`,
  `contact_handle`, `note`, `status`, `created_at`, `reviewed_at`.

Safe cold start migrations run once per isolate: `CREATE TABLE IF NOT EXISTS`
and `CREATE INDEX IF NOT EXISTS` statements, then best effort `ALTER TABLE ADD
COLUMN` statements where duplicate column errors are expected and ignored. New
columns added by this release: `leads.proof_views` and `leads.last_viewed_at`.
New indexes: `idx_leads_branch` on `leads(branch_id)` and `idx_branches_status`
on `branches(status)`.

`tools/audit_d1_queries.py` loads `schema.sql` and runs `EXPLAIN QUERY PLAN` on
every hot lead, DNC, branch and user lookup. It exits 1 on any unindexed scan.
