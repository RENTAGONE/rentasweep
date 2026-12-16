# CLI_HANDOFF.md - Rebuild Brief for the RentaSweep CLI (cli.js)

Status: specification for a Node CLI that does not exist in this tree yet.
Audience: one engineer who must rebuild `cli.js` from scratch with zero backend mismatches.

Ground truth checked against revision of 2026-12-08 in `build_v71/rentasweep-cloud-v7-1`.
Source of truth files: `cloudflare_app/src/worker.js`, `cloudflare_app/schema.sql`,
`client_v7_1/auth_gatekeeper.py`, `client_v7_1/config.py`, `client_v7_1/markets/geocoder.py`,
`client_v7_1/verifier.py`, `owner_data/country_packs.json`.

Read every statement in this file as a contract, not a suggestion. Where this file says
"there is no such endpoint", the Worker really has no route for it. Do not invent one in
the CLI and expect the Worker to answer.

---

## 0. Honest scope statement

1. There is no `cli.js` in this repository. `glob **/cli*.js` returns zero files, and the
   only JavaScript files are `cloudflare_app/src/worker.js`, `cloudflare_app/src/html_assets.js`
   and the test/tool scripts under `tests/` and `tools/`.
2. The shipping thin client is Python: `client_v7_1/`. It is the reference implementation
   for auth, signing, sync and channel routing. Rebuild the Node CLI from the Python
   behavior plus the Worker contract below.
3. The canonical ingest route is `POST /api/leads/sync`. The Worker also maps
   `POST /api/ingest` to the same handler as a compatibility alias. Both accept the same
   signed envelope. The router matches:
   `/api/leads/sync`, `/api/ingest`, `/api/leads/bulk`, `/api/leads/pitch`, `/api/leads`,
   `/api/leads/status`, `/api/leads/hunt-owner`, `/api/leads/push-webhook`, `/api/referrals`,
   `/api/dnc`, `/api/sandbox`, `/api/auth/*`, `/api/payments/submit`, `/api/admin/*`.
   A Node CLI should call `/api/leads/sync` and may fall back to `/api/ingest` on a 404.
4. `client_v7_1/markets/country_packs.json` is a buyer-side stub:
   `{"version":"1.0.0","mode":"remote_only","packs":[]}`. The 20 real packs live in
   `owner_data/country_packs.json` and are pushed to D1 through
   `POST /api/admin/packs`. A buyer build receives packs from the signed session response,
   never from the stub file.
5. There are no niche keyword lists inside the packs. Niche is free text everywhere.
   A rebuild must not assume a fixed list of verticals.

---

## 1. Files, module format, dependencies

### 1.1 Target layout

```
cli.js                     entry point, shebang #!/usr/bin/env node, ESM
lib/args.js                argv parser, no dependency
lib/config.js              config load/save, env merge
lib/canonical.js           canonical JSON and HMAC-SHA256 hex
lib/session.js             device pairing, token cache, session state
lib/http.js                fetch wrapper, timeout, retry, error mapping
lib/geo.js                 country pack lookup and custom geocode bridge
lib/audit.js               website fetch and defect extraction
lib/ingest.js              lead payload builder, batch upsert, DNC
lib/country-packs.json     optional local mirror of owner_data/country_packs.json
```

### 1.2 Module format

`package.json` at repo root for the CLI package:

```json
{
  "name": "rentasweep-cli",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "bin": { "rentasweep": "./cli.js", "rg": "./cli.js" },
  "engines": { "node": ">=20" },
  "dependencies": {},
  "devDependencies": {}
}
```

Rules:
- ESM only. `"type": "module"` is mandatory, because the Worker package is ESM and tests
  import ESM modules directly.
- Node 20 or newer. Use global `fetch`, `AbortController`, `crypto.subtle` and
  `node:crypto` for HMAC. Do not add `node-fetch`, `axios` or `dotenv`.
- HMAC-SHA256 must produce lowercase hex. `node:crypto` `createHmac("sha256", secret)`
  returns lowercase hex by default. The Worker compares with `constantEqual`, so length
  and case matter.
- `cloudflare_app/package.json` stays separate: `"type": "module"`, version 1.0.0,
  devDependency `wrangler ^4.0.0`. Do not add runtime dependencies to it for the CLI.

### 1.3 Installed dependencies

None at runtime. The CLI must run on a clean Node 20 install with zero `npm install`.
SERP access is BYOK and optional; implement providers behind a small interface so a key
can be supplied per run. Do not hardcode a provider key.

---

## 2. Device pairing and HMAC-SHA256 signing contract

### 2.1 Base URL and resolution order

1. `--api <url>` flag
2. `RENTASWEEP_API_URL`
3. `RENTASWEEP_API_URL`
4. `config.backend_url` in `serp_config.json`
5. `account.backend_url` in the account file

Strip a trailing slash. Reject a value that is not `http://` or `https://`.
Every request is `<base><path>` with no double slash.

### 2.2 Device pairing

`POST /api/auth/device/start`

Request JSON:

```json
{ "device_id": "32 lowercase hex chars", "os_info": "Linux x86_64" }
```

- `device_id` is generated once and persisted. If omitted, the Worker generates
  `randomHex(8)`. The Python client sends a stable per-install id. Do the same.
- `os_info` is optional and only informational today. Send it for future parity.

Response 200:

```json
{
  "ok": true,
  "device_code": "32 hex chars",
  "user_code": "RS-4821",
  "device_id": "the id you sent or a generated one",
  "expires_at": "2026-12-08T17:30:00Z"
}
```

`user_code` is `RS-` plus 4 digits. `device_code` is 16 random bytes as hex.
The code row lives 15 minutes in D1 table `device_codes`.

Approval is a browser step, not a CLI call:

```
<base>/workspace/device?code=RS-4821
```

The browser posts `POST /api/auth/device/approve` with the signed-in cookie and
`{"user_code":"RS-4821","email":"user@example.com"}`. A CLI must not call approve,
because approve needs a browser session cookie. It may print the approval URL.

`POST /api/auth/device/poll`

Request JSON:

```json
{ "device_code": "32 hex chars" }
```

Poll every 3 seconds, 300 polls maximum (15 minutes). Responses:

Pending, HTTP 200:

```json
{ "ok": true, "status": "pending" }
```

Approved, HTTP 200:

```json
{
  "ok": true,
  "status": "approved",
  "device_token": "64 hex chars",
  "email": "user@example.com",
  "plan": "FREE"
}
```

Errors:
- 404 `{"ok":false,"code":"SESSION_MISSING","message":"invalid device code"}`
- 410 `{"ok":false,"code":"SESSION_EXPIRED","message":"device code expired"}`
- 403 `{"ok":false,"code":"TIER_LOCKED","message":"device limit reached"}`

`device_token` is `HMAC(secret, user_id + ":" + device_hash + ":" + token_version)`.
Store it. It is not sent on sync today, because sync authenticates with the email plus the
shared-secret HMAC. Treat it as a device receipt and never as the sync credential.

### 2.3 Local token storage

Account file path resolution:
1. `--account <path>`
2. `RENTASWEEP_ACCOUNT_FILE`
3. config key `account_file`
4. default `rentagone_account.json` in the current working directory

Write with mode `0600`, atomic replace: temp file, flush, `fsync`, `rename`.

Format, exactly these keys:

```json
{
  "email": "user@example.com",
  "plan": "FREE",
  "device_id": "32 hex chars",
  "device_token": "64 hex chars",
  "backend_url": "https://rentasweep.example.workers.dev",
  "active": true,
  "source": "device_auth",
  "updated_at": "2026-12-08T17:00:00Z"
}
```

`plan` is required for the file to count as a valid account. Reject a file without it.
Never store the HMAC secret in the account file. The secret belongs in config or env only.

Config file `serp_config.json`, same folder by default, schema version 8. Relevant keys:

```json
{
  "backend_url": "",
  "session_hmac_secret": "",
  "device_id": "",
  "account_file": "rentagone_account.json",
  "min_rating": 3.8,
  "min_reviews": 3,
  "page_limit": 20,
  "pages_per_query": 3,
  "target_quota": 25,
  "market": "dhaka_bd",
  "mode": "hybrid",
  "scan_depth": "standard",
  "schema_version": 8
}
```

### 2.4 Canonical JSON and signature

The Worker signs and verifies with `canonical(value)`:

- `undefined` becomes `null`
- `null`, booleans and numbers use `JSON.stringify(value)`
- strings use `JSON.stringify(value)`
- arrays keep order and join with `,` inside `[...]`
- objects sort keys ascending by `Object.keys(value).sort()` and join
  `JSON.stringify(key) + ":" + canonical(value[key])` with `,` inside `{...}`
- no whitespace anywhere

Equivalent Node:

```js
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(
      (k) => JSON.stringify(k) + ":" + canonical(value[k])
    ).join(",") + "}";
  }
  return JSON.stringify(value === undefined ? null : value);
}
```

Signature over a JSON body: remove only the top-level `signature` key, canonicalize the
rest, HMAC-SHA256 with the shared secret, lowercase hex.

```js
function signBody(body, secret) {
  const copy = { ...body };
  delete copy.signature;
  return createHmac("sha256", secret).update(canonical(copy)).digest("hex");
}
```

Signature over a query string: build an object of every query parameter except
`signature`, all values as strings, canonicalize, HMAC the same way.

```js
function signQuery(params, secret) {
  const out = {};
  for (const [k, v] of Object.entries(params)) if (k !== "signature") out[k] = String(v);
  return createHmac("sha256", secret).update(canonical(out)).digest("hex");
}
```

Secret resolution order:
1. `--hmac-secret`
2. `RENTASWEEP_HMAC_SECRET`
3. `RENTAGONE_HMAC_SECRET`
4. `config.session_hmac_secret`

Reject empty values and the placeholders `change-me`, `placeholder`, `secret`,
`your_hmac_secret`. The Worker does the same in `cleanSecret`.

### 2.5 Endpoint matrix

| Method | Path | Auth | Body | Success |
|---|---|---|---|---|
| POST | `/api/auth/device/start` | none | `device_id`, `os_info` | `device_code`, `user_code`, `expires_at` |
| POST | `/api/auth/device/poll` | none | `device_code` | `status`, `device_token`, `email`, `plan` |
| GET | `/api/auth/me` | `rs_session` cookie plus `?email=` | none | account, quota, branches, stats |
| POST | `/api/leads/sync` | body HMAC | signed body | `synced`, `skipped_dnc`, `god_tier` |
| POST | `/api/dnc` | browser session | `domain` or `phone` | `domain`, `phone` |
| GET | `/api/dnc` | browser session | none | `entries` |
| GET | `/api/leads` | signed query or cookie | none | `leads`, `count`, `total` |
| POST | `/api/leads/status` | email lookup, no HMAC | `email`, `place_hash` or `proof_id` or `id`, `status` | `status` |
| POST | `/api/leads/pitch` | browser session | `id`, `language` | pitch text |
| POST | `/api/session` | body HMAC | session envelope | packs, quota, account |
| POST | `/api/score-and-filter` | body HMAC | `leads` | `unlocked`, `locked`, `counts` |
| POST | `/api/leads/hunt-owner` | browser session | `lead_id` or `url` | `candidates` |
| POST | `/api/leads/push-webhook` | browser session | `ids`, optional `url` | `pushed` |
| GET | `/api/referrals` | browser session | none | `code`, `count`, `cap` |

`POST /api/session` request envelope, produced by `client_v7_1/auth_gatekeeper.py`:

```json
{
  "email": "user@example.com",
  "name": "Operator",
  "license_key": "",
  "device_id": "32 hex chars",
  "device_name": "cli",
  "nonce": "24 hex chars",
  "timestamp": "2026-12-08T17:00:00Z",
  "requested_country": "",
  "signature": "64 hex chars"
}
```

Response: `{"ok":true,"payload":{...},"signature":"...","latest_version":"1.0.0"}`.
`payload.unlocked_packs` is the pack array, `payload.account` has email, name, plan,
license_key, referral_code, `payload.quota` has plan, limit, remaining, daily_used,
monthly_used, `payload.billing_config` has plan prices and payment instructions.
Verify `signature` with the same canonical function over `payload` before trusting it.

`GET /api/auth/me` requires both the `rs_session` cookie and `?email=`. A pure Node CLI
has no cookie jar, so it must not depend on this route. Use `/api/session` instead.
Response fields that matter to a CLI status screen: `email`, `plan`, `role`, `branch_id`,
`quota_used`, `quota_limit`, `quota_reset_at`, `daily_stats` (`pitched_today`,
`replied_today`, `demos_today`, `followups_due`, `proof_views_today`), `agency_profile`,
`devices`, `flags`.

### 2.6 Replay window and nonce

For `/api/leads/sync`:
- `timestamp` is an ISO 8601 string. The Worker accepts a window of plus or minus 120
  seconds. The Python client sends `datetime.now().isoformat(timespec="seconds")` with a
  local offset. UTC with `Z` is accepted by `Date.parse` and is the safer choice.
- `nonce` is 24 hex chars from `secrets.token_hex(12)`. Reuse returns HTTP 401 with
  `code: "NONCE_REPLAY"`. Generate a fresh nonce for every attempt, including retries.
- The Worker stores `sync:<nonce>` in `sessions` as a uniqueness guard and also tries the
  edge cache. A retry must never reuse a nonce.

For `/api/session`:
- `timestamp` window is plus or minus 900 seconds.
- `nonce` is stored in `sessions` and must be unique. Reuse returns
  `{"ok":false,"error":"nonce replay rejected"}`.

### 2.7 Error codes to handle by name

| Code | HTTP | CLI action |
|---|---|---|
| `SESSION_MISSING` | 401 or 403 | run device pairing again |
| `SESSION_EXPIRED` | 401 or 410 | run device pairing again |
| `TOKEN_ROTATED` | 401 | session was rotated, pair again |
| `INVALID_CODE` | 401 | bad signature or bad code, do not retry blindly |
| `NONCE_REPLAY` | 401 | new nonce, retry once |
| `TIER_LOCKED` | 403 | show plan limit, do not loop |
| `INVALID_INPUT` | 400 | fix the payload |
| `NOT_FOUND` | 404 | lead or route missing |
| `BRANCH_FORBIDDEN` | 403 | member is outside the branch |
| `INTERNAL` | 500 | retry with backoff, max 3 |

`POST /api/leads/sync` returns HTTP 500 with
`{"ok":false,"code":"INTERNAL","message":"lead sync failed, retry shortly"}` when the D1
batch throws. Retry the whole batch with a new nonce after 2s, 5s, 10s.
Success is `{"ok":true,"synced":N,"skipped_dnc":M,"god_tier":K}`.

---

## 3. country_packs.json schema and custom area geocoding

### 3.1 File shape

Top level:

```json
{
  "version": "1.0.0",
  "generated": "2026-11-30T00:00:00Z",
  "note": "Owner packs. Buyer builds receive packs from the signed session.",
  "packs": [ ]
}
```

The buyer stub is `{"version":"1.0.0","mode":"remote_only","packs":[]}`. The `mode` key is
only present in the stub. Accept both.

### 3.2 Pack object

Required: `slug`, `name`, `country_code`, `zones`.
Full field set observed in `owner_data/country_packs.json`:

| Field | Type | Meaning |
|---|---|---|
| `slug` | string | stable id, for example `uk_gb` |
| `name` | string | country or market name |
| `gl` | string | Google country hint, for example `uk` |
| `city` | string | default city |
| `region` | string | region label |
| `country` | string | country display name |
| `country_code` | string | dial code with plus, for example `+44` |
| `currency` | string | ISO 4217, for example `GBP` |
| `timezone` | string | IANA zone |
| `center` | string | `lat,lng` |
| `maps_zoom` | string | for example `11z` |
| `organic_suffix` | string | query suffix for SERP |
| `language` | string | primary language code |
| `parent_market` | string | market label |
| `district_type` | string | `metropolitan`, `district` and similar |
| `coverage_priority` | number | lower is earlier |
| `search_radius_km` | number | default radius |
| `overlap_group` | string | de-duplication group for zone overlap |
| `market_opportunity` | number | 0 to 1 score |
| `website_opportunity` | number | 0 to 1 score |
| `expansion_ready` | boolean | safe to expand into |
| `zones` | array | Layer-2 districts and zones |

### 3.3 Zone object (Layer 2)

| Field | Type | Meaning |
|---|---|---|
| `number` | number | 1-based order inside the pack |
| `name` | string | district or zone name |
| `city` | string | city |
| `coords` | string | `@lat,lng,zoom` |
| `tier` | string | `Tier-1` or `Tier-2` |
| `parent_market` | string | market label |
| `district_type` | string | `district`, `metropolitan` and similar |
| `coverage_priority` | number | lower is earlier |
| `search_radius_km` | number | radius for this zone |
| `overlap_group` | string | group key for overlap control |
| `market_opportunity` | number | 0 to 1 |
| `website_opportunity` | number | 0 to 1 |
| `expansion_ready` | boolean | safe to expand |

### 3.4 The 20 presets

| slug | dial code | base city |
|---|---|---|
| `uk_gb` | +44 | London |
| `us_general` | +1 | New York |
| `ca_general` | +1 | Toronto |
| `au_general` | +61 | Sydney |
| `ae_dubai` | +971 | Dubai |
| `sa_riyadh` | +966 | Riyadh |
| `sg_singapore` | +65 | Singapore |
| `de_germany` | +49 | Munich |
| `nl_netherlands` | +31 | Amsterdam |
| `ie_ireland` | +353 | Dublin |
| `dhaka_bd` | +880 | Dhaka |
| `ph_manila` | +63 | Metro Manila |
| `nz_newzealand` | +64 | Auckland |
| `ch_switzerland` | +41 | Zurich |
| `fr_france` | +33 | Paris |
| `es_spain` | +34 | Madrid |
| `it_italy` | +39 | Milan |
| `za_southafrica` | +27 | Johannesburg |
| `my_malaysia` | +60 | Kuala Lumpur |
| `qa_qatar` | +974 | Doha |

Each pack carries 20 zones, 400 zones in total. Tiers in current data: `Tier-1` and
`Tier-2` only. Do not assume `Tier-3` exists.

### 3.5 There are no niche keywords in the packs

Searched `owner_data/country_packs.json` for any key containing `niche`: zero matches.
Niche is always a caller supplied string, for example `rentasweep sweep --niche "dental"`.
If you add niche keyword presets later, add a new top-level `niche_presets` object and keep
`packs` unchanged, so existing readers stay compatible.

### 3.6 Custom area geocoding contract

`client_v7_1/markets/geocoder.py` resolves a free text place with no network and no key.
Reproduce this order in `lib/geo.js`:

1. Coordinates. If the whole string matches
   `@?-?digits(.digits)?, ?-?digits(.digits)?(, ?digitsz)?` and `parse_coords` returns a
   latitude and longitude, return a synthetic place:
   `name: "Custom coordinates"`, `coords` prefixed with `@`, market fallback `dhaka_bd`,
   zone `{number:0, name:"Custom coordinates", city:"", coords, tier:"Tier-1"}`,
   `source: "coordinates"`.
2. `custom_places.json`. If a saved place name matches case-insensitively, use its
   `coords`, `market`, `zone`, `city`, `tier`, and `source: "custom_places.json"`.
   File shape: `{"places":[{"name":"...","coords":"@lat,lng,15z","market":"uk_gb","city":"London","tier":"Tier-1"}]}`.
3. Pack zones. Score each zone name by word overlap:
   split the query on non-alphanumerics, keep words of 3 or more characters,
   add 3 when the word is in the zone name, add 1 when it is only in the city or country,
   add 5 when the whole zone name occurs in the query. Highest score wins, ties keep the
   first. Return `source: "country_packs"`.
4. City centers. If a market city name occurs in the query, return the market center as a
   `Tier-2` zone with `source: "city center"`.
5. Otherwise return null and require explicit coordinates from the user.

The custom coordinates path always falls back to the `dhaka_bd` market object for
`gl` and zoom, because a bare coordinate has no country. A rebuild must keep that
fallback but must not treat an explicit country code or dial code as Bangladesh.

Country resolution for channel ranking is separate: use the pack `country_code` dial code
when the coordinates match a preset, else use a provided ISO country, else fall back to
the global channel order in section 4.3.

---

## 4. Ingest payload schema for `POST /api/leads/sync`

### 4.1 Envelope

```json
{
  "email": "user@example.com",
  "leads": [ ],
  "timestamp": "2026-12-08T17:00:00Z",
  "nonce": "24 hex chars",
  "signature": "64 hex chars"
}
```

- `leads` is capped at 100 by the Worker. Send at most 100 per call.
- `email` must be an existing user. Unknown email returns 403 `SESSION_MISSING`.
- The Worker canonicalizes the body minus `signature`. Any extra key you add is signed,
  so client and server must agree on the exact set. Today the Python client sends exactly
  the four keys above plus `signature`.

### 4.2 Lead object fields the Worker reads

Required for a valid row: at least one of `place_hash`, `place_id`, `key`, `name`,
`business_name`. Without a key the row is dropped silently. `place_hash` is
`sha256(place_id or key or name)`, so the same place id always maps to one row per user.

| Field | Type | Used for |
|---|---|---|
| `place_hash` | string | primary dedup key. Prefer a stable Maps place id |
| `place_id` | string | fallback dedup key, hashed by the Worker |
| `key` | string | fallback dedup key |
| `business_name` | string | display name, max 160 chars |
| `name` | string | fallback display name |
| `niche` | string | free text vertical, max 80 chars |
| `country` | string | country name or ISO code, max 80 chars |
| `country_code` | string | ISO alpha-2 or dial code, used for channel routing |
| `zone` | string | area label, max 80 chars |
| `track` | string | `Track A`, `Track B`, `Track C` |
| `tier` | string | zone tier, for example `Tier-1` |
| `website` or `site_url` | string | site URL, max 300 chars, normalized to a domain |
| `phone` | string | primary contact number, max 40 chars |
| `email_found` or `email` | string | contact email, max 160 chars |
| `social_url` | string | primary social profile, max 300 chars |
| `rating` | number | 0 to 5 |
| `reviews` or `reviews_count` | number | review count |
| `followers` | number | Track C follower count |
| `views` | number | Track C view count |
| `branch_count` | number | multi-branch signal |
| `high_ticket_category` | string | capability tier hint |
| `model` | string | capability tier hint |
| `track_note` | string | capability tier hint |
| `homepage_html` or `html` | string | first party HTML used to extract channel links |
| `ttfb_ms` | number | time to first byte in milliseconds |
| `status` | string | `LOCKED` by default |
| `conversion_path` | string | `form`, `tel`, `booking`, `whatsapp`, comma joined, or `none` |
| `ssl_ok` | boolean | false when the page is HTTP |
| `mobile_ready` | boolean | viewport meta present |
| `site_load_seconds` or `load_seconds` | number | measured load time |
| `ad_pixels` | array | detected pixel names |
| `missing_ai_schema` | boolean | no LocalBusiness JSON-LD |
| `local_alpha` | object | `{reviews: number}` of the local leader |
| `site_bytes` | number | measured page bytes, used for the 3 MB bloat check |
| `dead_links` | array | optional `{url, reason}` list verified by the CLI |

Fields the Worker now writes back and returns on `GET /api/leads`:

| Field | Meaning |
|---|---|
| `phone_type` | `MOBILE`, `FIXED_LINE`, `TOLL_FREE`, `VOIP` or `UNKNOWN` |
| `reception_number` | the Maps number when it is not a mobile |
| `secondary_phone` | a mobile found in the site HTML |
| `tech_stack` | `WordPress`, `Wix`, `Squarespace`, `Shopify`, `Custom` or `None` |
| `outreach_url` | ready `wa.me`, `sms:` or `mailto:` link |
| `money_leak_summary` | plain English impact sentences |
| `benchmark_line` | area average line, paid plans only |
| `place_id` | the raw Maps place id |
| `hot_view` | 1 after a human opens the proof card |
| `next_followup_at` | Day 2 or Day 5 follow up stamp |
| `followup_step` | 1 for Day 2, 2 for Day 5 |
| `owner_name`, `owner_title`, `owner_confidence`, `owner_profiles_json` | owner hunter result |

### 4.3 Scoring and channels computed by the Worker

Do not duplicate these in the CLI as the source of truth. Show the server values.

Friction weights, from `DEFECT_WEIGHTS`:

| Code | Weight | Trigger |
|---|---|---|
| `insecure_http` | 20 | `ssl_ok` false |
| `no_mobile_viewport` | 17 | `mobile_ready` false |
| `slow_mobile` | 14 | load time above 3.5 seconds |
| `no_conversion_path` | 22 | `conversion_path` empty or `none` |
| `no_local_schema` | 9 | `missing_ai_schema` true |
| `wasted_ad_pixel` | 10 | pixels present with no conversion path |
| `local_alpha_gap` | 8 | local leader has more reviews |

No website means friction 100 and a single defect, `no_site`.

Channel defaults by country code, in priority order:

```
PH messenger, viber, whatsapp, call, email
BD IN AE GB SG BR whatsapp, messenger, call, email
US CA AU sms, email, call, messenger
JP TH TW line, email, call
VN zalo, messenger, call
all others whatsapp, email, call
```

Verified links in HTML override presets. `extractChannelLinks` matches the first
`https://wa.me/...` or `https://api.whatsapp.com/...` as `whatsapp`, `https://m.me/...` as
`messenger`, `viber://...` as `viber`, `https://line.me/...` as `line`,
`https://zalo.me/...` as `zalo`, `mailto:...` as `email`, `tel:...` as `call`,
`https://instagram.com/...` as `instagram`. The Worker merges verified links plus presets
and picks the first verified link that is also in the preset order, else the first merged
channel, else `email`.

### 4.4 What the Proof Card reads from a synced row

`GET /p/:proof_id` selects `leads` by `proof_id`. It reads `business_name`,
`friction_score`, `defect_flags_json` (labels shown as tags), `user_id` and, through the
owner row, `plan`, `agency_name`, `status`. A lead with no `proof_id` has no card, so the
CLI must always let the Worker mint `proof_id` (`pf_` plus the first 16 hex of the place
hash). Do not send your own `proof_id`.

`GET /api/leads` returns `proof_views` and `last_viewed_at` beside the payload, plus
`pipeline_status`, `deal_value`, `deal_currency`, `pitched_at`, `notes`, `score_delta`
and `leak_summary`. The workspace table renders from those fields.

---

## 5. Environment variables and backward compatible flags

### 5.1 Environment

| Variable | Meaning |
|---|---|
| `RENTASWEEP_API_URL` | base URL, preferred |
| `RENTASWEEP_API_URL` | accepted fallback |
| `RENTAGONE_API_URL` | legacy fallback, keep reading |
| `RENTASWEEP_HMAC_SECRET` | shared session secret, preferred |
| `RENTAGONE_HMAC_SECRET` | legacy name, keep reading |
| `RENTASWEEP_ACCOUNT_FILE` | account file path |
| `RENTASWEEP_CONFIG` | config file path |
| `RENTASWEEP_OUT` | export folder |
| `APP_BRAND_NAME` | brand label, default `RentaSweep` |
| `RENTASWEEP_OWNER_PACKS` | path to an owner pack file for local testing |
| `HUNT_OWNER_AGENCY_ENABLED` | Worker flag, `true` lets AGENCY use the owner hunter |
| `PAY_BKASH_NUMBER`, `PAY_NAGAD_NUMBER` | manual BDT send money numbers |
| `PAY_USDT_ADDRESS`, `PAY_USDT_NETWORK`, `PAY_PAYONEER_EMAIL` | manual USD rails |

Precedence is flag, then environment, then config, then default. Legacy names must keep
working without a warning. The Python client reads `backend_url` from config and
`RENTAGONE_HMAC_SECRET` from env, so these three sources must agree.

### 5.2 Flags that must stay backward compatible

```
rentasweep --version
rentasweep --doctor
rentasweep login
rentasweep status
rentasweep sweep --country uk --zone "harley street" --niche "dental" [--limit 25] [--deep]
rentasweep sweep --place "Harley Street London" --niche "law firm"
rentasweep sync [--limit 100]
rentasweep leads [--track "Track B"] [--status Pitched] [--limit 50] [--json]
rentasweep dnc list
rentasweep dnc add --domain example.com
rentasweep dnc add --phone +447700900123
rentasweep export --format csv|xlsx|json --out ./out
rentasweep logout
```

Rules:
- `--country` accepts a pack slug, an ISO alpha-2 code or a country name.
- `--zone` accepts a pack zone name or any free text area. Free text runs the custom
  geocode order in section 3.6.
- `--place` is an alias for a custom area and must not require `--country`.
- `--niche` stays free text and stays required for discovery. There is no fixed list.
- `sweep` prints the CLI command string that the workspace "CLI Sweep Builder" shows:
  `rentagone sweep --country bd --zone banani --niche "dental"`. That builder is a UI
  string only. Keep the `rg` and `rentasweep` aliases working.
- `sync` must print `synced`, `skipped_dnc` and `god_tier` from the server response, not
  local counts.
- `--json` on every read command prints one JSON object and no decoration.
- Exit code 0 on success, 1 on a handled error, 2 on usage error. Never exit 0 after a
  rejected sync.

### 5.3 Doctor checks

`--doctor` must check and report, each on its own line:
1. Node version 20 or newer.
2. API base URL present and reachable via `GET /api/health`
   (`{"ok":true,"service":"rentasweep","version":"1.0.0"}`).
3. HMAC secret present, not a placeholder, and at least 16 characters.
4. Account file exists, parses, has `plan`, and mode is `0600`.
5. A signed `POST /api/session` round trip with a fresh nonce.
6. A signed `GET /api/leads?limit=1` round trip.
7. Write access to the export folder.

Never print the secret, the raw signature input or the device token.

---

## 6. Rebuild checklist

1. `cli.js` is ESM, Node 20, zero runtime dependencies.
2. `canonical` matches the Worker byte for byte, including sorted keys and `null` for
   `undefined`.
3. Every sync and session request carries a fresh nonce and an ISO timestamp inside the
   window.
4. Account file is atomic, `0600`, and holds no secret.
5. Ingest goes to `/api/leads/sync` with at most 100 leads and the exact envelope keys.
6. Lead rows carry a stable place id, the audit facts and `homepage_html` so the Worker can
   extract channels and defects.
7. Proof cards work because the Worker mints `proof_id`; the CLI never sends one.
8. Custom area strings resolve through coordinates, saved places, pack zones, city center,
   in that order, worldwide.
9. Packs come from the signed session, with the 20 preset slugs as the expected maximum
   set, and no niche keyword assumption.
10. `--doctor` proves the whole chain before a user runs a paid sweep.

End of specification.
