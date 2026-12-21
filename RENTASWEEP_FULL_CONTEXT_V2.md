# RENTASWEEP FULL CONTEXT v1.1.0

Complete source of truth for `rentasweep-v2-wired` (`rentasweep-v1.1.0-backend.zip`). It keeps the full v1.0.1 baseline contract and merges the v1.1.0 backend control plane, user tools, D1 columns, runtime config keys, security rules, CLI changes, tests and frontend integration notes into one standalone document. CSS rules, visual layout opinions, and decorative HTML are intentionally omitted.

Source of truth files:

- `cloudflare_app/src/worker.js`
- `cloudflare_app/src/audit_engine.js`
- `cloudflare_app/schema.sql`
- `cloudflare_app/wrangler.toml`
- `cloudflare_app/public/*.html`, `ui.js`, `sw.js`, `manifest.json`
- `client_v7_1/` CLI, TUI, discovery, markets
- `tools/build_html_assets.py`, `tools/final_audit.py`, `tools/dev_server.mjs`
- `tests/test_worker.mjs`, `tests/test_worker_e2e.mjs`

---

## 1. REPOSITORY ARCHITECTURE & ASSET PIPELINE

### 1.1 Directory tree

Generated directories `cloudflare_app/node_modules/` and `**/__pycache__/` exist in the working tree but are omitted from this source tree.

```text
cloudflare_app/
  FRONTEND_HANDOFF.md
  README.md
  manifest.json
  package.json
  package-lock.json
  schema.sql
  wrangler.toml
  public/
    404.html
    500.html
    changelog.html
    device.html
    docs.html
    hq.html
    icon-192.png
    icon-512.png
    icon.svg
    index.html
    login.html
    logo-lockup.svg
    logo.png
    logo.svg
    logout.html
    manifest.json
    offline.html
    og-card.svg
    privacy.html
    signup.html
    status.html
    styles.css
    sw.js
    terms.html
    ui.js
    verify.html
    workspace.html
  src/
    audit_engine.js
    html_assets.js
    installer_assets.js
    worker.js

client_v7_1/
  RENTASWEEP_TUI.md
  SETUP_GUIDE.md
  auditor.py
  auth_gatekeeper.py
  config.py
  ddgs.py
  desktop_app.py
  diagnostics.py
  discovery.py
  enricher.py
  exporter.py
  fact_sheet.py
  friction.py
  integrations.py
  main.py
  migrate_gs_to_d1.py
  models_niches.py
  offer_engine.py
  onboarding.py
  rentasweep_cli.py
  requirements.txt
  scorer.py
  scroller.py
  storage.py
  teaser.py
  track_c.py
  verifier.py
  markets/
    __init__.py
    country_packs.json
    dhaka_bd.py
    geocoder.py
    manila_ph.py
  providers/
    __init__.py
    base.py
    serpapi_provider.py
    serper_provider.py
    zero_cost_provider.py
  rentasweep_tui/
    __init__.py
    __main__.py
    audit.py
    canonical.py
    cli.py
    demo.py
    discovery.py
    engine.py
    geo.py
    ingest.py
    keys.py
    net.py
    paths.py
    profile.py
    session.py
    settings.py
    theme.py
    ui.py
    wizard.py
  tests/
    test_rentasweep_tui.py

tools/
  audit_d1_queries.py
  build_html_assets.py
  dev_server.mjs
  final_audit.py
  pack_for_claude.py
  test_workspace.py

.github/workflows/
  build-macos.yml
  deploy-worker.yml
```

### 1.2 `tools/build_html_assets.py` mechanics

The script is run from the repository root. It reads files from `cloudflare_app/public/` and writes two generated ES modules into `cloudflare_app/src/`.

Exact constants:

```python
PUB = os.path.join("cloudflare_app", "public")
SRC = os.path.join("cloudflare_app", "src")
PAGES = {
    "/login": "login.html", "/signup": "signup.html", "/verify": "verify.html",
    "/logout": "logout.html", "/device": "device.html", "/workspace": "workspace.html",
    "/hq": "hq.html", "/docs": "docs.html", "/changelog": "changelog.html",
    "/status": "status.html", "/privacy": "privacy.html", "/terms": "terms.html",
    "/404": "404.html", "/500": "500.html", "/offline": "offline.html",
}
NAMED = [("index.html", "indexHtml"), ("workspace.html", "workspaceHtml"),
         ("hq.html", "hqHtml"), ("404.html", "notFoundHtml")]
BASE = "https://github.com/RENTAGONE/rentasweep-releases/releases/latest/download"
```

Output `cloudflare_app/src/html_assets.js`:

- Header comment: `// Generated from cloudflare_app/public/*.html. Do not edit by hand; run tools/build_html_assets.py.`
- Exports `indexHtml`, `workspaceHtml`, `hqHtml`, `notFoundHtml` as JSON string literals of the matching files.
- Exports `pageHtml` object mapping each clean path in `PAGES` to the JSON string literal of its HTML file.
- `workspace.html` and `hq.html` are therefore present both as named exports and as `pageHtml["/workspace"]` / `pageHtml["/hq"]`.

Output `cloudflare_app/src/installer_assets.js`:

- Reads `install.sh` and `install.ps1` from the repository root.
- Replaces the exact `BASE` URL with `__DOWNLOAD_BASE__`.
- Exports `installerSh` and `installerPs1` as JSON string literals.

### 1.3 `wrangler.toml` and serving behavior

Exact `wrangler.toml` values:

```toml
name = "rentasweep"
main = "src/worker.js"
compatibility_date = "2026-12-01"
workers_dev = true

[assets]
directory = "./public"
binding = "ASSETS"
not_found_handling = "404-page"

[observability]
enabled = true

[vars]
APP_BRAND_NAME = "RentaSweep"
LATEST_VERSION = "1.0.0"
PUBLIC_ORIGIN = "https://rentasweep.re-edge.workers.dev"
SUPPORT_EMAIL = "support@rentasweep.com"
GATEWAY = "lemonsqueezy"
PRICE_PRO = "$29/mo"
PRICE_AGENCY = "$79/mo"
DOWNLOAD_BASE = "https://github.com/RENTAGONE/rentasweep-releases/releases/latest/download"
PAYMENT_INSTRUCTIONS = "Pick a payment rail, send the amount for your plan, then submit the transaction ID in the upgrade dialog."
PAY_BKASH_NUMBER = ""
PAY_NAGAD_NUMBER = ""
PAY_USDT_ADDRESS = ""
PAY_USDT_NETWORK = "TRC20"
PAY_PAYONEER_EMAIL = "support@rentasweep.com"
UPDATE_NOTICE = ""
PAYMENTS_ENABLED = "true"
PUBLIC_SIGNUP_ENABLED = "true"
EMAIL_AUTH_ENABLED = "false"

[[d1_databases]]
binding = "DB"
database_name = "rentasweep"
database_id = "REPLACE_WITH_YOUR_D1_DATABASE_ID"
```

Secrets documented in `wrangler.toml` comments and set with `wrangler secret put`:

- `SESSION_HMAC_SECRET`
- `ADMIN_SECRET`
- `DISCORD_WEBHOOK`
- `LS_WEBHOOK_SECRET`
- `CHECKOUT_URL`

Every `env.*` key read by `worker.js`:

```text
ADMIN_SECRET
AGENCY_GOD_CAP
APP_BRAND_NAME
ASSETS
CHECKOUT_URL
DB
DEFAULT_MAX_DEVICES
DISCORD_WEBHOOK
DOWNLOAD_BASE
EMAIL_AUTH_ENABLED
FREE_DAILY_CAP
GATEWAY
HMAC_SECRET
HUNT_OWNER_AGENCY_ENABLED
LATEST_VERSION
LS_WEBHOOK_SECRET
MAINTENANCE_MODE
PAYMENTS_ENABLED
PAYMENT_INSTRUCTIONS
PAY_BKASH_NUMBER
PAY_NAGAD_NUMBER
PAY_PAYONEER_EMAIL
PAY_USDT_ADDRESS
PAY_USDT_NETWORK
PRICE_AGENCY
PRICE_PRO
PRO_GOD_CAP
PRO_MONTHLY_CAP
PUBLIC_ORIGIN
PUBLIC_SIGNUP_ENABLED
REFERRAL_BONUS_UNLOCKS
REFERRAL_CAP
SERPER_API_KEY
SESSION_HMAC_SECRET
SUPPORT_EMAIL
UPDATE_NOTICE
```

Notes:

- `HMAC_SECRET` is accepted as a fallback wherever `SESSION_HMAC_SECRET` is read.
- `HUNT_OWNER_AGENCY_ENABLED` is read by `huntOwnerAgencyEnabled(env, cfg)` and defaults to false.
- Runtime config keys `PUBLIC_SIGNUP_ENABLED`, `PAYMENTS_ENABLED`, `MAINTENANCE_MODE`, `HUNT_OWNER_AGENCY_ENABLED`, `PRICE_PRO`, `PRICE_AGENCY`, `UPDATE_NOTICE`, `PAY_BKASH_NUMBER`, `PAY_NAGAD_NUMBER`, `PAY_USDT_ADDRESS`, `PAY_USDT_NETWORK`, `PAY_PAYONEER_EMAIL`, `FREE_DAILY_CAP`, `PRO_MONTHLY_CAP`, `PRO_GOD_CAP`, `AGENCY_GOD_CAP`, `DEFAULT_MAX_DEVICES`, `REFERRAL_BONUS_UNLOCKS` and `REFERRAL_CAP` read `meta.runtime_config_json` first, then the matching `env.*` value, then the built-in default. See section 8 for the full key table.
- `SERPER_API_KEY` is used only by `/api/leads/hunt-owner` for optional profile lookup.
- `ASSETS` is the static asset binding from `[assets]`.
- `DB` is the D1 binding.

Serving order in `worker.js` `handleFetch`:

1. `ensureSchema(env)` runs on every request (memoized per isolate and DB binding).
2. `OPTIONS` returns CORS preflight `204`.
3. Pass 4 finalization: `/app.html` and `/app` redirect removed (branded 404; use `/workspace`). `/admin.html` and `/admin` keep the OWNER check and 301 to `/hq`.
4. `/workspace/device` serves `pageHtml["/device"]` with status `200` and `content-type: text/html; charset=utf-8`.
5. `GET /p/*` goes to `handleProofCard`.
6. `/install.sh` and `/install.ps1` are served from generated installer assets with `__DOWNLOAD_BASE__` replaced by `env.DOWNLOAD_BASE` or the default GitHub Releases base.
7. `/robots.txt` and `/sitemap.xml` are generated by the Worker.
8. `/api/*` goes to `handleApi` with rate limiting, CORS headers, and security headers.
9. Clean HTML routes: `/` -> `indexHtml`; `/workspace` -> `workspaceHtml`; `/hq` -> `hqHtml`; any key in `pageHtml` -> that HTML. All return `200` with `content-type: text/html; charset=utf-8`.
10. Static assets: `env.ASSETS.fetch(new Request(new URL(path, url), request))`. If status is not `404`, the asset response is returned. This serves `/ui.js`, `/styles.css`, `/sw.js`, `/manifest.json`, images, and direct `*.html` files.
11. Unknown paths return the branded `notFoundHtml` with status `404`, `content-type: text/html; charset=utf-8`, and `x-app-brand`.

`cloudflare_app/manifest.json` also declares `entrypoint: "index.js"`, `compatibilityDate: "2026-12-01"`, ESM modules `index.js` -> `./src/worker.js` and `html_assets.js` -> `./src/html_assets.js`, `assetsDirectory: "./public"`, `spa: false`.

`cloudflare_app/public/manifest.json` is the PWA manifest. `cloudflare_app/public/sw.js` is the service worker registered by `ui.js` `registerSW()`.

### 1.4 Local dev server

`tools/dev_server.mjs` runs the real Worker `fetch` handler against `node:sqlite` and serves `cloudflare_app/public` as static files. It accepts:

```text
node tools/dev_server.mjs [--port 8787] [--db dev.db] [--packs owner_data/country_packs.json]
```

It seeds `country_packs` from the packs file when present. It uses development placeholder secrets and refuses them in production. It maps clean pages and redirects in the same way as the Worker.

---

## 2. COMPLETE WORKER API & ROUTE CONTRACT

### 2.1 HTML routes, redirects, and generated files

| Method | Path | Behavior |
|---|---|---|
| GET | `/` | Serves `indexHtml` (`index.html`), 200 HTML |
| GET | `/workspace` | Serves `workspaceHtml` (`workspace.html`), 200 HTML |
| GET | `/hq` | Serves `hqHtml` (`hq.html`), 200 HTML |
| GET | `/login` | Serves `pageHtml["/login"]`, 200 HTML |
| GET | `/signup` | Serves `pageHtml["/signup"]`, 200 HTML |
| GET | `/verify` | Serves `pageHtml["/verify"]`, 200 HTML |
| GET | `/logout` | Serves `pageHtml["/logout"]`, 200 HTML |
| GET | `/device` | Serves `pageHtml["/device"]`, 200 HTML |
| GET | `/workspace/device` | Serves `pageHtml["/device"]`, 200 HTML, keeps `?code=` |
| GET | `/docs` | Serves `pageHtml["/docs"]`, 200 HTML |
| GET | `/changelog` | Serves `pageHtml["/changelog"]`, 200 HTML |
| GET | `/status` | Serves `pageHtml["/status"]`, 200 HTML |
| GET | `/privacy` | Serves `pageHtml["/privacy"]`, 200 HTML |
| GET | `/terms` | Serves `pageHtml["/terms"]`, 200 HTML |
| GET | `/404` | Serves `pageHtml["/404"]`, 200 HTML |
| GET | `/500` | Serves `pageHtml["/500"]`, 200 HTML |
| GET | `/offline` | Serves `pageHtml["/offline"]`, 200 HTML |
| GET | `/app`, `/app.html` | Removed in Pass 4 finalization: branded 404 (use `/workspace`) |
| GET | `/admin`, `/admin.html` | OWNER session required; redirect 301 to `/hq`; non-owners get cloaked 404 |
| GET | `/p/:proof_id` | Server-rendered proof card; 200, 403 if owner suspended, 404 if not found |
| GET | `/install.sh` | Generated shell installer, 200 `text/x-shellscript; charset=utf-8` |
| GET | `/install.ps1` | Generated PowerShell installer, 200 `text/plain; charset=utf-8` |
| GET | `/robots.txt` | Generated robots file, 200 `text/plain; charset=utf-8` |
| GET | `/sitemap.xml` | Generated sitemap, 200 `application/xml; charset=utf-8` |
| GET | `/ui.js`, `/styles.css`, `/sw.js`, `/manifest.json`, images, `*.html` | Served through `env.ASSETS` |
| any | unknown non-API path | Branded `404.html`, status 404, `x-app-brand` |
| any | unknown `/api/*` | JSON `{ "ok": false, "error": "not found" }`, status 404 |

`robots.txt` body:

```text
# <brand> robots
User-agent: *
Allow: /
Disallow: /hq
Disallow: /workspace
Disallow: /api/

Sitemap: <origin>/sitemap.xml
```

`sitemap.xml` contains only `<origin>/`.

### 2.2 Common API behavior

- JSON responses use `content-type: application/json; charset=utf-8` and `cache-control: no-store`.
- CORS headers: `access-control-allow-origin` is `env.PUBLIC_ORIGIN` when set, else `*`; methods `GET, POST, OPTIONS`; allowed headers `content-type, x-admin-secret`; max age `86400`; `vary: origin`.
- API security headers: `content-security-policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'`; `x-content-type-options: nosniff`; `x-frame-options: DENY`; `referrer-policy: no-referrer`.
- Rate limit: paths starting with `/api/admin/`, `/api/auth/`, `/api/sandbox`, or `/api/payments/submit` are limited to 10 requests per 60 seconds per IP per 3-segment bucket. Response: status `429`, `{ "ok": false, "code": "RATE_LIMITED", "message": "too many requests", "retry_after": 60 }`.
- Sandbox has an additional in-memory limit of `SANDBOX_LIMIT_PER_MINUTE = 20` per IP. Response: status `429`, `{ "ok": false, "code": "RATE_LIMITED", "error": "rate limited, try again in a minute" }`.
- Maintenance mode: when runtime config `MAINTENANCE_MODE` is true, non-admin `POST`, `PATCH`, `PUT`, `DELETE` routes return `503 { "ok": false, "code": "MAINTENANCE_MODE", "message": "Service is under maintenance. Try again shortly." }`. `/api/health`, `/api/config` and `/api/admin/*` remain reachable.
- CSRF: cookie-authenticated state-changing requests (`POST`, `PATCH`, `PUT`, `DELETE`) must send a same-origin `Origin` or `Referer` matching the request origin or `PUBLIC_ORIGIN`. Valid HMAC signatures on signed routes and a valid `x-admin-secret` are exempt. Failure returns `403 { "ok": false, "code": "CSRF_REJECTED", "message": "Cross-site request rejected." }`.
- Request body limit: API write bodies are limited to 256 KB, except `/api/admin/packs` which allows 5 MB. Oversize bodies return `413 { "ok": false, "code": "PAYLOAD_TOO_LARGE", "message": "Request body too large." }`.
- Admin lockout: failed secret checks are tracked per IP. Five failures lock the IP for 15 minutes, doubling up to 4 escalations. Locked requests return `429 { "ok": false, "code": "ADMIN_LOCKED", "message": "Too many failed admin attempts. Try again later.", "retry_after": <seconds> }`. Failed attempts and lockouts write `admin_auth_failed` rows to `events`.
- Auth tokens: OTP and magic token consumption uses a conditional update `UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL` and requires `changes === 1`. A token can be consumed once only.
- Secret comparison: `ADMIN_SECRET`, session HMAC values and the LemonSqueezy `x-signature` use `timingSafeEqual(a, b)`.
- Unhandled Worker exception: status `500`, `{ "ok": false, "error": "INTERNAL_ERROR", "detail": "<message up to 240 chars>" }`.
- Common error shapes vary by handler: `{ "ok": false, "error": "..." }`, `{ "ok": false, "code": "...", "message": "..." }`, or `{ "ok": false, "code": "...", "error": "..." }`. Exact shapes are listed per endpoint below.

### 2.3 Endpoint contract

#### `GET /api/health`

- Auth: public.
- Request: none.
- Success `200`: `{ "ok": true, "service": "rentasweep", "version": "<env.LATEST_VERSION or 1.0.0>" }`.
- Errors: none specific.

#### `GET /api/config`

- Auth: public.
- Request: none.
- Success `200`:

```json
{
  "ok": true,
  "brand": "<brandName(env)>",
  "latest_version": "<env.LATEST_VERSION or 1.0.0>",
  "support_email": "<env.SUPPORT_EMAIL or support@rentasweep.com>",
  "payment_instructions": "<env.PAYMENT_INSTRUCTIONS or default>",
  "payment_methods": {
    "bkash": { "currency": "BDT", "label": "bKash Send Money", "number": "<env.PAY_BKASH_NUMBER or empty>" },
    "nagad": { "currency": "BDT", "label": "Nagad Send Money", "number": "<env.PAY_NAGAD_NUMBER or empty>" },
    "usdt": { "currency": "USD", "label": "USDT", "network": "<env.PAY_USDT_NETWORK or TRC20>", "address": "<env.PAY_USDT_ADDRESS or empty>" },
    "payoneer": { "currency": "USD", "label": "Payoneer", "email": "<env.PAY_PAYONEER_EMAIL or empty>" }
  },
  "payment_rails": [
    { "name": "bKash", "account": "", "number": "", "configured": false, "note": "Live number via <support>", "currency": "BDT", "enabled": true },
    { "name": "Nagad", "account": "", "number": "", "configured": false, "note": "Live number via <support>", "currency": "BDT", "enabled": true },
    { "name": "USDT", "account": "", "number": "", "configured": false, "note": "Live number via <support>", "currency": "USD", "enabled": true },
    { "name": "Payoneer", "account": "<env.PAY_PAYONEER_EMAIL or empty>", "number": "<same>", "configured": true/false, "note": "Send the Payoneer payment, then submit the transaction ID in your upgrade request.", "currency": "USD", "enabled": true }
  ],
  "checkout_url": "<env.CHECKOUT_URL or empty>",
  "payments_enabled": true/false,
  "prices": { "FREE": "$0", "PRO": "<env.PRICE_PRO or $29/mo>", "AGENCY": "<env.PRICE_AGENCY or $79/mo>", "pro": "<same>", "agency": "<same>" },
  "feature_flags": {
    "PAYMENTS_ENABLED": true/false,
    "PUBLIC_SIGNUP_ENABLED": true/false,
    "EMAIL_AUTH_ENABLED": true/false,
    "HUNT_OWNER_AGENCY_ENABLED": true/false
  },
  "flags": {
    "payments_enabled": true/false,
    "public_signup_enabled": true/false,
    "email_auth_enabled": true/false,
    "hunt_owner_agency_enabled": true/false
  }
}
```

- Payment rail notes when configured: bKash/Nagad `"Send Money, then submit the transaction ID in your upgrade request."`; USDT `"Send on the <network> network only."`; Payoneer `"Send the Payoneer payment, then submit the transaction ID in your upgrade request."`.
- Empty rails never put the support email in `account` or `number`; `configured` is false and `note` is `"Live number via <support>"`.
- All values in this payload read from `runtimeConfig(env)`: the runtime overrides in `meta.runtime_config_json` override `env.*`, which overrides built-in defaults. The full key table is in section 8.

#### `POST /api/session` and `POST /` action router

`POST /api/session` always routes to `handleSession`. `POST /` reads `body.action` (default `"session"`).

Actions:

- `session` or path `/api/session`: signed session.
- `billing`: public, returns `200 { "ok": true, "billing_config": billingConfig(env, "FREE") }`.
- `register` or `status`: body `email` and/or `license`; finds user; `404 { "ok": false, "error": "user not found" }`; success `200 { "ok": true, "account": { "email", "name", "plan", "license_key", "referral_code" } }`.
- `consume_quota`: body `email`, `license_key`, `leads_used`; `404 { "ok": false, "error": "user not found" }`; success `200 { "ok": true, "leads_used": <daily_used>, "sweeps_today": 0, "bound_devices": 2, "quota": { "limit", "remaining" } }`.
- `submit_payment`: delegates to `handlePaymentSubmit`.
- Unknown action: `404 { "ok": false, "error": "unknown action" }`.

`POST /api/session` request body:

```json
{
  "email": "user@example.com",
  "name": "Operator",
  "license_key": "",
  "device_id": "<device hash>",
  "device_name": "cli",
  "nonce": "<unique nonce>",
  "timestamp": "2026-12-07T10:00:00Z",
  "requested_country": "dhaka_bd",
  "signature": "<hex HMAC-SHA256>"
}
```

Signature rules:

- `signature` is HMAC-SHA256 hex over `canonical(unsignedBody(payload))`, where `unsignedBody` removes `signature`.
- `canonical` sorts object keys recursively, preserves array order, and uses compact JSON.
- `timestamp` must be within `SESSION_WINDOW_SECONDS = 900` seconds of now.
- `nonce` must be unused in `sessions`; replay is rejected.
- `device_id` is required and is used as the device hash.
- `SESSION_HMAC_SECRET` or `HMAC_SECRET` must be configured and not a placeholder.

Success `200`:

```json
{
  "ok": true,
  "payload": {
    "nonce": "...",
    "timestamp": "...",
    "requested_country": "...",
    "email": "...",
    "device_id": "...",
    "unlocked_packs": [
      {
        "slug": "...",
        "name": "...",
        "country": "...",
        "country_code": "...",
        "currency": "...",
        "zones": [
          { "name": "...", "coords": "<canary-shifted>", "canary": true }
        ]
      }
    ],
    "account": {
      "email": "...",
      "name": "...",
      "plan": "FREE|PRO|AGENCY|OWNER",
      "license_key": "...",
      "referral_code": "...",
      "trial_claimed": 0
    },
    "quota": {
      "plan": "FREE|PRO|AGENCY|OWNER",
      "limit": 15,
      "remaining": 15,
      "daily_used": 0,
      "monthly_used": 0,
      "unlocked_per_day": 15,
      "monthly_cap": null
    },
    "billing_config": {
      "plans": { "free": "$0 lifetime", "pro": "$29/mo", "agency": "$79/mo" },
      "gateway": "lemonsqueezy",
      "checkout_url": "",
      "payment_instructions": "...",
      "payment_methods": { "...": "..." },
      "plan": "FREE|PRO|AGENCY|OWNER"
    },
    "devices": { "bound": 2, "reset_hint": "Ask support to reset a device slot." },
    "latest_version": "1.0.0",
    "update_notice": "",
    "issued_at": "...",
    "signing_key": "<first 16 hex chars of sha256(nonce:timestamp)>"
  },
  "signature": "<HMAC-SHA256 hex over canonical(payload)>",
  "latest_version": "1.0.0"
}
```

- `quota.unlocked_per_day` is runtime `FREE_DAILY_CAP` (default `15`) only for `FREE`, else `null`.
- `quota.monthly_cap` is runtime `PRO_MONTHLY_CAP` (default `1500`) only for `PRO`, else `null`. Per-user custom limits override these values.
- `unlocked_packs` are stamped with `canaryCoords` and `canary: true`; `allowed_countries` filters packs when set.
- `ensureUser` creates a FREE user on first signed session if the email is new; `referred_by` is taken from `payload.referred_by` or `payload.referral_code`.
- Device registration enforces `deviceLimitFor(user, cfg)` using `user.max_devices`, then runtime `DEFAULT_MAX_DEVICES` (default `2`) fallback, clamped 1..50. A device hash bound to another account is rejected.

Errors:

- `503 { "ok": false, "error": "SESSION_HMAC_SECRET is not configured" }`
- `400 { "ok": false, "error": "invalid json" }`
- `401 { "ok": false, "error": "request signature required" }`
- `401 { "ok": false, "error": "request signature rejected" }`
- `400 { "ok": false, "error": "nonce, timestamp and device_id are required" }`
- `401 { "ok": false, "error": "timestamp outside the 15 minute window" }`
- `401 { "ok": false, "error": "nonce replay rejected" }`
- `400 { "ok": false, "error": "email is required" }`
- `403 { "ok": false, "error": "account suspended" }`
- `403 { "ok": false, "error": "This device is already bound to another account" }`
- `403 { "ok": false, "error": "Device limit reached. Ask support to reset a device." }`

#### `POST /api/score-and-filter`

- Auth: HMAC signature over `payload`; no cookie required.
- Request:

```json
{
  "payload": {
    "email": "user@example.com",
    "plan": "FREE",
    "device_id": "...",
    "timestamp": "2026-12-07T10:00:00Z",
    "nonce": "...",
    "leads": [ { "...": "raw lead" } ]
  },
  "signature": "<HMAC-SHA256 hex over canonical(payload)>"
}
```

- `leads` is capped at `LEAD_BATCH_LIMIT = 100`.
- Success `200`:

```json
{
  "ok": true,
  "plan": "FREE|PRO|AGENCY|OWNER",
  "unlocked": [ { "...": "scored lead" } ],
  "locked": [ { "...": "redacted lead", "locked": true, "follower_bucket": "...", "teaser": "..." } ],
  "counts": { "unlocked": 0, "locked": 0, "daily_remaining": 15 }
}
```

- FREE locks Track C and GOD-TIER rows; FREE also locks Track B GOD-TIER rows outside top 5 Tier-1 zones. Quota overflow is redacted into `locked`.
- `bumpUsage` records unlocked count.
- Errors: `400 { "ok": false, "error": "invalid json" }`; `401 { "ok": false, "error": "signature required" }`; `401 { "ok": false, "error": "signature rejected" }`; `401 { "ok": false, "error": "request timestamp outside the 15 minute window" }`; `403 { "ok": false, "error": "session not found" }`.

#### `POST /api/leads/sync` and `POST /api/ingest`

- Auth: HMAC signature over body without `signature`.
- Request:

```json
{
  "email": "user@example.com",
  "leads": [ { "...": "raw lead" } ],
  "timestamp": "2026-12-07T10:00:00Z",
  "nonce": "...",
  "signature": "<HMAC-SHA256 hex>"
}
```

- `timestamp` is optional; when present it must be within 120 seconds.
- `nonce` is optional; when present it is replay-checked through cache and a `sessions` row with key `"sync:" + nonce`.
- `leads` is capped at 100.
- Deduplication: normalized domain + phone per user; DNC domains/phones are skipped.
- Success `200`: `{ "ok": true, "synced": <count>, "skipped_dnc": <count>, "god_tier": <count> }`.
- Empty leads: `200 { "ok": true, "synced": 0 }`.
- Errors: `400 { "ok": false, "error": "invalid json" }`; `401 { "ok": false, "code": "SESSION_MISSING", "error": "request signature required" }`; `503 { "ok": false, "error": "SESSION_HMAC_SECRET is not configured" }`; `401 { "ok": false, "code": "INVALID_CODE", "error": "request signature rejected" }`; `401 { "ok": false, "code": "SESSION_EXPIRED", "error": "timestamp outside the 120 second window" }`; `401 { "ok": false, "code": "NONCE_REPLAY", "error": "nonce replay rejected" }`; `403 { "ok": false, "code": "SESSION_MISSING", "error": "session not found" }`; `403 { "ok": false, "code": "ACCOUNT_ON_HOLD", "message": "Account is temporarily on hold." }`; `403 { "ok": false, "code": "FEATURE_DISABLED", "message": "CLI sync is disabled for this account." }`; `500 { "ok": false, "code": "INTERNAL", "message": "lead sync failed, retry shortly" }`.

#### `POST /api/leads/hunt-owner`

- Auth: session cookie + `?email=` query (or `sessionUser` resolution).
- Plan: `OWNER`, or `AGENCY` when runtime `HUNT_OWNER_AGENCY_ENABLED` is true. `feature_overrides.hunt_owner === false` blocks the route with `403 FEATURE_DISABLED`.
- Request body: `{ "lead_id": 123 }` or `{ "id": 123 }` or `{ "url": "https://..." }`.
- Fetches `""`, `/about`, `/team`, `/leadership` from the site, extracts owner candidates, optionally enriches with `SERPER_API_KEY` against `https://google.serper.dev/search`.
- Success `200`:

```json
{
  "ok": true,
  "candidates": [
    { "name": "...", "title": "...", "url": "...", "confidence": "HIGH|MEDIUM" }
  ],
  "serp": true/false
}
```

- No candidates: `200 { "ok": true, "candidates": [], "serp": true/false, "message": "No leadership name found in about, team, leadership or footer text." }`.
- If `lead_id`/`id` is provided, the top candidate is stored on the lead: `owner_name`, `owner_title`, `owner_confidence`, `owner_profiles_json`.
- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }`; `403 { "ok": false, "code": "FEATURE_DISABLED", "message": "Owner hunter is disabled for this account." }`; `403 { "ok": false, "code": "TIER_LOCKED", "message": "owner hunter is OWNER only" }`; `400 { "ok": false, "code": "INVALID_INPUT", "message": "url or lead_id with a website is required" }`.

#### `POST /api/leads/push-webhook`

- Auth: session cookie + `?email=`.
- Plan: `AGENCY` or `OWNER`. `feature_overrides.webhooks === false` blocks the route with `403 FEATURE_DISABLED`.
- Request body: `{ "ids": [1, 2], "url": "https://..." }`; `url` falls back to `user.webhook_url`.
- `ids` capped at 50. Target must be safe http/https and must pass the v1.1.0 SSRF guard: private IPv4, loopback, link-local, cloud metadata, CGNAT, multicast, reserved, IPv6 loopback, IPv6 unique local and IPv4 mapped blocked hosts are rejected, and redirects are revalidated manually.
- Success `200`: `{ "ok": true, "pushed": <count> }`.
- Webhook payload: `{ "event": "leads.pushed", "count": <count>, "leads": [ { "business_name", "phone", "email", "website", "zone", "country", "friction_score", "primary_channel", "outreach_url", "money_leak_summary" } ] }`.
- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }`; `403 { "ok": false, "code": "FEATURE_DISABLED", "message": "Webhooks are disabled for this account." }`; `403 { "ok": false, "code": "TIER_LOCKED", "message": "webhook push requires AGENCY or OWNER" }`; `400 { "ok": false, "code": "INVALID_INPUT", "message": "ids array is required" }`; `400 { "ok": false, "code": "INVALID_INPUT", "message": "a safe http or https webhook_url is required" }`; `404 { "ok": false, "code": "NOT_FOUND", "message": "no matching leads" }`.

#### `GET /api/referrals`

- Auth: session cookie + `?email=`.
- Success `200`:

```json
{
  "ok": true,
  "code": "RS-REF-XXXX",
  "count": 0,
  "cap": 5,
  "credited": false,
  "credits": [
    { "referred_user_id": 2, "credit_kind": "unlocks|god_unlocks", "credit_amount": 50, "created_at": "..." }
  ]
}
```

- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }`.

#### `POST /api/leads/bulk`

- Auth: session cookie, or body `email` fallback.
- Request body:

```json
{
  "email": "user@example.com",
  "ids": [1, 2],
  "status": "New|Pitched|Replied|Demo|Demo Sent|Closed|Lost|Dropped",
  "suppress": [ { "domain": "example.com", "website": "https://example.com", "phone": "+880..." } ]
}
```

- `ids` capped at 100; `suppress` capped at 100.
- Success `200`:

```json
{
  "ok": true,
  "updated": 2,
  "suppressed": 1,
  "status": "Pitched",
  "pitched_at": "2026-...",
  "followup_due": false
}
```

- `pitched_at` is set only when status is `Pitched`, else `null`.
- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }`.

#### `POST /api/leads/pitch`

- Auth: session cookie + `?email=`.
- Request body: `{ "id": 123, "business_name": "...", "language": "english|banglish|taglish" }`.
- If `id` is provided, lead must belong to the user; otherwise `business_name` can be used as an ad hoc lead.
- Success `200`:

```json
{
  "ok": true,
  "primary_channel": "email|whatsapp|call|...",
  "initial_pitch": "...",
  "footer": "Audited with <brand>. Reply STOP to opt out.",
  "day3_followup": "...",
  "cold_email": "Subject: A quick audit of <business>\n\n<initial_pitch>\n\n<footer>"
}
```

- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }`; `404 { "ok": false, "code": "NOT_FOUND", "message": "lead not found" }`.

#### `GET /api/leads`

- Auth: session cookie + `?email=`, or signed query (`signature` over all query params except `signature`).
- Query params: `email`, `track`, `zone`, `status`, `q`, `channel`, `hot_view=1`, `sort` (`newest`, `friction_desc`, `views_desc`, `followup`), `limit` (default 50, max 200), `offset` (default 0), plus signed query fields `timestamp`, `nonce`, `signature`.
- `status=Demo` matches `Demo` and `Demo Sent`; `status=Lost` matches `Lost` and `Dropped`.
- `channel` filters by `primary_channel`; `hot_view=1` filters `hot_view = 1`; `q` matches business name, zone or normalized domain; `sort` selects the SQL order.
- Branch members with `branch_id` and not manager see only their branch.
- Success `200`:

```json
{
  "ok": true,
  "leads": [
    {
      "id": 1,
      "branch_id": null,
      "proof_id": "pf_...",
      "track": "Track B",
      "tier": "Tier-1",
      "capability_tier": "Standard Practice",
      "business_name": "...",
      "niche": "...",
      "phone": "...",
      "email": "...",
      "zone": "...",
      "country": "...",
      "primary_channel": "whatsapp",
      "channels_json": "[]",
      "website": "...",
      "normalized_domain": "...",
      "social_url": "...",
      "rating": 4.2,
      "reviews_count": 24,
      "is_god_tier": 0,
      "friction_score": 42,
      "defect_flags_json": "[]",
      "pipeline_status": "New",
      "deal_value": 0,
      "deal_currency": "",
      "pitched_at": null,
      "notes": "",
      "score_delta": 0,
      "leak_summary": "...",
      "status": "LOCKED",
      "proof_views": 0,
      "last_viewed_at": null,
      "phone_type": "MOBILE",
      "reception_number": null,
      "secondary_phone": null,
      "tech_stack": "WordPress",
      "outreach_url": "...",
      "money_leak_summary": "...",
      "hot_view": 0,
      "next_followup_at": null,
      "followup_step": 0,
      "owner_name": null,
      "owner_title": null,
      "owner_confidence": null,
      "owner_profiles_json": "[]",
      "place_id": "...",
      "payload_json": "...",
      "synced_at": "...",
      "sniper_tags": ["BURNING_AD_SPEND", "RICH_NO_WEBSITE", "DIRECT_MOBILE", "RECEPTION"],
      "followup_due": false
    }
  ],
  "count": 1,
  "total": 1,
  "monthly_used": 1
}
```

- `total` is the true filtered row count from `COUNT(*)` over the same `WHERE` clause.
- `monthly_used` is the separate billing meter from `quota.monthlyUsed`.
- Server-side redaction applies for FREE Track C/GOD-TIER, zero remaining quota, and GOD-TIER over plan cap. Redacted rows have `locked: true`, empty locked fields, `follower_bucket`, `teaser`, and `sniper_tags: []`, `followup_due: false`.
- GOD-TIER caps: runtime `PRO_GOD_CAP` (default `30`) for PRO, runtime `AGENCY_GOD_CAP` (default `200`) for AGENCY, FREE `0`, OWNER `-1` (unlimited). Per-user `custom_god_limit` overrides the plan value, and `god_bonus` adds to the effective cap.
- Errors: `401 { "ok": false, "error": "<verifyQuerySignature message>" }`; `403 { "ok": false, "error": "session not found" }`.

#### `POST /api/leads/add-manual`

- Auth: session cookie; `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }` if missing.
- Request body: `{ "url", "business_name", "city", "zone", "country", "niche", "phone", "email" }` plus optional `secondary_phone`, `place_id`, `tier`, `rating`, `reviews`. `url` or `business_name` is required.
- Runs live audit and `auditLead`, saves one row to the user's `leads` table, respects quota, `status === 'hold'` and GOD-TIER limits.
- Success `200`: `{ "ok": true, "lead": {...}, "id": 1, "proof_id": "pf_...", "friction_score": 42, "audit": { "friction_score": 42, "leak_summary": "...", "defect_codes": [], "money_leaks": [] }, "quota": { "plan": "FREE", "remaining": 14 } }`.
- Errors: `403 ACCOUNT_ON_HOLD`; `403 QUOTA_EXCEEDED`; `403 GOD_TIER_LIMIT`; `400 INVALID_INPUT` for invalid JSON, missing identity or blocked URL.

#### `POST /api/leads/delete`

- Auth: session cookie.
- Request body: `{ "ids": [1, 2, 3] }`, maximum 100 ids. Deletes only rows owned by the caller.
- Success `200`: `{ "ok": true, "deleted": 3 }`.
- Errors: `401 SESSION_MISSING`; `400 INVALID_INPUT` when `ids` is not an array or has more than 100 items.

#### `GET /api/leads/export`

- Auth: session cookie.
- Query params: current lead filters `track`, `zone`, `status`, `channel`, `hot_view`, `q`, `sort`, plus `format=csv|json` (default `json`). Maximum 2,000 unlocked rows.
- JSON success `200`: `{ "ok": true, "format": "json", "count": 12, "leads": [...] }`.
- CSV success `200`: `content-type: text/csv; charset=utf-8`, `content-disposition: attachment; filename="rentasweep-leads.csv"`.
- Errors: `403 ACCOUNT_ON_HOLD`; `403 FEATURE_DISABLED` when `feature_overrides.export === false`; `400 INVALID_INPUT` for bad format.

#### `POST /api/leads/test-webhook`

- Auth: session cookie; effective plan `AGENCY` or `OWNER`.
- Request body: `{ "url": "https://example.com/hook" }`; `url` is optional when the user saved `webhook_url`.
- Sends `{ "event": "webhook.test", "timestamp": "<ISO time>" }` through the SSRF guard.
- Success `200`: `{ "ok": true, "sent": true, "status": 200, "ping": { "event": "webhook.test", "timestamp": "..." } }`.
- Errors: `401 SESSION_MISSING`; `403 FEATURE_DISABLED` when `feature_overrides.webhooks === false`; `403 TIER_LOCKED` for wrong plan; `400 INVALID_INPUT` for missing or blocked URL; `502 WEBHOOK_FAILED` when delivery fails.

#### `POST /api/branches/mint`

- Auth: session cookie + `?email=`; manager (`OWNER`, `AGENCY`, or role `owner`).
- Request body: `name` (required), `region_code`, `default_channels`, `monthly_lead_cap`, `branding_name`, `branding_contact`, `booking_url`, `commission_split_pct`.
- Success `200`:

```json
{
  "ok": true,
  "branch_id": 1,
  "branch": {
    "id": 1,
    "name": "...",
    "region_code": "...",
    "default_channels": ["messenger", "viber", "whatsapp", "call", "email"],
    "commission_split_pct": 20,
    "status": "active"
  }
}
```

- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }`; `403 { "ok": false, "code": "TIER_LOCKED", "message": "branch minting requires OWNER or AGENCY" }`; `400 { "ok": false, "code": "INVALID_INPUT", "message": "name is required" }`.

#### `POST /api/branches/members`

- Auth: session cookie + `?email=`; manager.
- Request body: `branch_id`, `email`, `role` (`branch_lead` or `rep`).
- Success `200`:

```json
{
  "ok": true,
  "email": "...",
  "role": "rep",
  "branch_id": 1,
  "otp_code": "123456",
  "magic_url": "<origin>/workspace?magic=<token>",
  "expires_at": "..."
}
```

- Creates a FREE user if missing, or updates role/branch/status.
- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }`; `403 { "ok": false, "code": "TIER_LOCKED", "message": "member minting requires OWNER or AGENCY" }`; `404 { "ok": false, "code": "BRANCH_FORBIDDEN", "message": "branch not found" }`; `403 { "ok": false, "code": "BRANCH_FORBIDDEN", "message": "branch is not yours" }`; `400 { "ok": false, "code": "INVALID_INPUT", "message": "email is required" }`; `400 { "ok": false, "code": "INVALID_INPUT", "message": "role must be branch_lead or rep" }`.

#### `GET /api/branches/summary`

- Auth: session cookie + `?email=` (manager), or `x-admin-secret`.
- Success `200`:

```json
{
  "ok": true,
  "branches": [
    {
      "branch_id": 1,
      "name": "...",
      "region_code": "PH",
      "leads": 10,
      "pitched": 3,
      "closed_value": 1000,
      "split_payout": 200,
      "commission_split_pct": 20
    }
  ]
}
```

- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }`; `403 { "ok": false, "code": "TIER_LOCKED", "message": "summary requires OWNER or AGENCY" }`.

#### `POST /api/dnc`

- Auth: session cookie + `?email=`, or signed body (`signature` over body without signature; timestamp within 900s).
- Request body: `domain` or `website`, `phone`, `reason`, `branch_id`.
- Success `200`: `{ "ok": true, "domain": "<normalized>", "phone": "<digits>" }`.
- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }`; `400 { "ok": false, "code": "INVALID_INPUT", "message": "domain or phone is required" }`.

#### `GET /api/dnc`

- Auth: session cookie + `?email=`, or signed query.
- Success `200`: `{ "ok": true, "entries": [ { "id", "normalized_domain", "phone", "reason", "created_at" } ] }` (latest 200).
- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }`.

#### `POST /api/agency/profile`

- Auth: session cookie + `?email=`.
- Request body: `agency_name`, `agency_contact`, `booking_url`, `webhook_url`, `rotate_api_key`.
- `webhook_url` and `rotate_api_key` are honored only for `AGENCY` or `OWNER`.
- Success `200`: `{ "ok": true, "agency_name": "...", "agency_contact": "...", "booking_url": "...", "webhook_url": "...", "api_key": "<rk_...>" }`; `api_key` is omitted unless rotated.
- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "authentication required" }`.

#### `POST /api/upgrades/request` and `POST /api/upgrade-requests`

- Auth: public; resolves user by body `email` or session. If email is valid and user missing, creates a FREE user with `max_devices = 1`.
- Request body: `email`, `plan` or `requested_plan`, `method`, `transaction_id` or `trx_id`, `contact_handle`, `note`, `amount`.
- Success `200`:

```json
{
  "ok": true,
  "status": "PENDING",
  "transaction_id": "...",
  "method": "bkash",
  "methods": { "bkash": {...}, "nagad": {...}, "usdt": {...}, "payoneer": {...} },
  "user_id": 1
}
```

- Duplicate transaction ID for the same provider returns `409 { "ok": false, "code": "DUPLICATE_TRX", "message": "this TRX ID is already submitted" }`.
- Missing user: `404 { "ok": false, "code": "SESSION_MISSING", "message": "account not found" }`.
- If `transaction_id` is present, also inserts a `payments` row with status `PENDING` (best effort).

#### `GET /api/upgrades/mine`

- Auth: session cookie.
- Returns the caller's own upgrade request and payment history ordered newest first, up to 100 rows each.
- Success `200`: `{ "ok": true, "upgrade_requests": [...], "payments": [...] }`.
- Errors: `401 SESSION_MISSING`.

#### `POST /api/leads/status`

- Auth: body `email` or session cookie.
- Request body: `email`, `place_hash` or `proof_id` or `id`, `status`, `note`, `deal_value`, `deal_currency`, `advance_followup`.
- `status` must be in `PIPELINE_STATUSES`: `New`, `Pitched`, `Replied`, `Demo`, `Demo Sent`, `Closed`, `Lost`, `Dropped`.
- Success `200`:

```json
{
  "ok": true,
  "status": "Pitched",
  "note": "...",
  "deal_value": 0,
  "deal_currency": "",
  "followup_cleared": false,
  "pitched_at": "2026-...",
  "followup_due": false,
  "next_followup_at": "2026-...",
  "followup_step": 1
}
```

- `Pitched` schedules Day 2 follow-up (`followup_step = 1`); `advance_followup: true` schedules Day 5 (`followup_step = 2`). Non-Pitched clears follow-up and sets `followup_step = 0`.
- Errors: `403 { "ok": false, "error": "session not found" }`; `400 { "ok": false, "code": "INVALID_INPUT", "error": "invalid status" }`; `400 { "ok": false, "code": "INVALID_INPUT", "error": "place_hash, proof_id or id required" }`.

#### `GET|POST /api/sandbox`

- Auth: public.
- Inputs from query or JSON body: `url`, `niche` (default `"local services"`), `city` (default `"Dhaka"`), `country` (default `""`), `phone`, `name` (default `"Scanned website"`).
- With `url`: fetches external page with the hardened SSRF guard (private IPv4, loopback, link-local, cloud metadata, CGNAT, multicast, reserved, IPv6 loopback, IPv6 unique local and IPv4 mapped blocked hosts rejected; redirects revalidated per hop), 6s timeout, 150 KB head + 15 KB tail cap, audits it.
- Success `200` live:

```json
{
  "ok": true,
  "live": true,
  "sample": false,
  "niche": "...",
  "city": "...",
  "country": "...",
  "audit": {
    "friction_score": 42,
    "friction_max": 100,
    "leak_summary": "...",
    "leak_count": 3,
    "defect_codes": ["NO_CTA", "NO_LOCAL_SCHEMA"],
    "money_leaks": [ { "code": "NO_CTA", "impact": "..." } ],
    "capability_tier": "Standard Practice",
    "primary_channel": "call",
    "channels": ["whatsapp", "email", "call"],
    "phone_type": "UNKNOWN",
    "tech_stack": "WordPress",
    "dead_links": [ { "url": "...", "reason": "http_404" } ],
    "outreach_url": "...",
    "facts": {
      "site_url": "...",
      "fetched": true,
      "http_status": 200,
      "ssl_ok": true,
      "mobile_ready": true,
      "load_seconds": 0.42,
      "conversion_path": "form,tel",
      "ad_pixels": [],
      "schema_types": [],
      "missing_ai_schema": true,
      "channel_links": {},
      "mixed_content": false,
      "dead_cta": false,
      "has_localbusiness_jsonld": false,
      "stale_copyright": false,
      "has_booking_widget": false,
      "has_whatsapp_widget": false,
      "tech_stack": "WordPress",
      "dead_links": [],
      "site_bytes": 1234,
      "ttfb_ms": 420
    }
  }
}
```

- Without `url`: success `200`:

```json
{
  "ok": true,
  "live": false,
  "sample": true,
  "message": "Paste a real website URL to run a live factual audit.",
  "teasers": [
    { "teaser": "[LOCKED GOD-TIER] ...", "zone": "Dhaka", "locked": true },
    { "teaser": "[LOCKED TRACK C] ...", "zone": "Dhaka", "locked": true }
  ]
}
```

- Errors: `429 { "ok": false, "code": "RATE_LIMITED", "error": "rate limited, try again in a minute" }`.

#### `POST /api/auth/signup`

- Auth: public.
- Request body: `{ "email": "...", "name": "...", "referral_code": "..." }`; `referral_code` is optional. A valid matching `users.referral_code` is stored as `referred_by` on the new account.
- Success new account `200`: `{ "ok": true, "created": true, "email": "...", "name": "...", "plan": "FREE", "redirect": "/workspace" }` plus `set-cookie: rs_session=...; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`.
- Existing account `200`: `{ "ok": true, "existing": true, "email": "...", "plan": "FREE|PRO|AGENCY|OWNER", "message": "Account already exists. Sign in with your 6 digit code or magic link." }`.
- Errors: `400 { "ok": false, "code": "INVALID_INPUT", "message": "invalid json" }`; `403 { "ok": false, "code": "SIGNUP_DISABLED", "message": "Public signup is disabled on this deployment." }`; `400 { "ok": false, "code": "INVALID_INPUT", "message": "Enter a valid email address." }`; `503 { "ok": false, "error": "SESSION_HMAC_SECRET is not configured" }`; `500 { "ok": false, "error": "INTERNAL_ERROR", "detail": "could not create account" }`.

#### `POST /api/auth/verify`

- Auth: public.
- Request body: `{ "email": "...", "code": "123456" }` or `{ "magic": "<token>" }` or `{ "token": "<token>" }`; magic may include `email`.
- Success `200`: `{ "ok": true, "email": "...", "plan": "FREE|PRO|AGENCY|OWNER" }` plus `set-cookie: rs_session=...`.
- OTP and magic token consumption is atomic and single-use: `changes === 1` is required.
- Errors: `400 { "ok": false, "code": "SESSION_MISSING", "message": "code or magic token required" }`; `403 { "ok": false, "code": "SESSION_MISSING", "message": "account not found or suspended" }`; `401 { "ok": false, "code": "INVALID_CODE", "message": "invalid or expired code" }`; `401 { "ok": false, "code": "SESSION_EXPIRED", "message": "code expired" }`.

#### `POST /api/auth/logout`

- Auth: public.
- Request: none.
- Success `200`: `{ "ok": true }` plus `set-cookie: rs_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`.

#### `GET /api/auth/me`

- Auth: session cookie + `?email=` query.
- Success `200`:

```json
{
  "ok": true,
  "email": "...",
  "plan": "FREE|PRO|AGENCY|OWNER",
  "role": "member|owner|branch_lead|rep",
  "status": "active|hold|suspended",
  "feature_overrides": {},
  "payout_hold": 0,
  "custom_daily_limit": null,
  "custom_monthly_limit": null,
  "custom_god_limit": null,
  "max_devices": 2,
  "branch_id": null,
  "branch_info": null,
  "quota_used": 0,
  "quota_limit": 15,
  "quota_reset_at": "2026-12-16",
  "god_tier_used": 0,
  "god_tier_limit": 0,
  "daily_stats": {
    "pitched_today": 0,
    "replied_today": 0,
    "demos_today": 0,
    "followups_due": 0,
    "proof_views_today": 0
  },
  "agency_profile": {
    "agency_name": "",
    "agency_contact": "",
    "booking_url": "",
    "webhook_url": ""
  },
  "devices": [
    { "device_hash": "...", "device_id": "...", "device_name": "...", "last_seen_at": "..." }
  ],
  "pending_upgrade_count": 0,
  "feature_flags": {
    "PAYMENTS_ENABLED": true,
    "PUBLIC_SIGNUP_ENABLED": true,
    "EMAIL_AUTH_ENABLED": false,
    "HUNT_OWNER_AGENCY_ENABLED": false
  },
  "preview_tier": "FREE|PRO|AGENCY|OWNER",
  "territory_stats": [ { "country": "...", "zone": "...", "c": 3 } ],
  "account": { "email": "...", "name": "...", "plan": "...", "role": "...", "status": "active" },
  "quota": { "plan": "...", "limit": 15, "remaining": 15, "daily_used": 0, "monthly_used": 0 },
  "flags": {
    "payments_enabled": true,
    "public_signup_enabled": true,
    "email_auth_enabled": false,
    "hunt_owner_agency_enabled": false
  }
}
```

- `branch_info` when present: `{ "id", "name", "region_code", "default_channels", "commission_split_pct" }`.
- `daily_stats.demos_today` counts `pipeline_status` values `Demo` and `Demo Sent`. `replied_today` counts all `Replied` rows, not only today.
- `status`, `feature_overrides`, `payout_hold`, custom limits, `max_devices` and `pending_upgrade_count` are the v1.1.0 fields used by the workspace for gating and status display.
- Errors: `401 { "ok": false, "code": "SESSION_MISSING", "message": "not authenticated" }`; `403 { "ok": false, "code": "SESSION_MISSING", "message": "account not found" }`; `401 { "ok": false, "code": "TOKEN_ROTATED", "message": "session rotated, please re-authenticate" }`.

#### `POST /api/auth/device/start`

- Auth: public.
- Request body: `{ "device_id": "...", "os_info": "..." }`; `device_id` is generated if absent.
- Success `200`: `{ "ok": true, "device_code": "<32 hex>", "user_code": "RS-1234", "device_id": "...", "expires_at": "..." }`.
- Expiry: 15 minutes.

#### `POST /api/auth/device/approve`

- Auth: public; uses body `email` or session cookie.
- Request body: `{ "user_code": "RS-1234", "email": "..." }`; query `code` or `user_code` also accepted.
- If no user and `PUBLIC_SIGNUP_ENABLED === "true"`, creates a FREE user and issues a session cookie.
- Success `200`: `{ "ok": true, "approved": true, "email": "...", "plan": "...", "device_code": "...", "user_code": "RS-1234" }` plus optional `set-cookie`.
- Errors: `404 { "ok": false, "code": "INVALID_CODE", "message": "invalid device code" }`; `410 { "ok": false, "code": "SESSION_EXPIRED", "message": "device code expired" }`; `403 { "ok": false, "code": "SESSION_MISSING", "message": "account not found" }`; `403 { "ok": false, "code": "SESSION_MISSING", "message": "account suspended" }`; `401 { "ok": false, "code": "TOKEN_ROTATED", "message": "session rotated" }`.

#### `POST /api/auth/device/poll`

- Auth: public.
- Request body: `{ "device_code": "..." }`.
- Pending `200`: `{ "ok": true, "status": "pending" }`.
- Approved `200`: `{ "ok": true, "status": "approved", "device_token": "<HMAC hex>", "email": "...", "plan": "..." }`.
- Device limit: `403 { "ok": false, "code": "TIER_LOCKED", "message": "device limit reached" }`. The effective limit is `user.max_devices`, falling back to runtime `DEFAULT_MAX_DEVICES` (default `2`), and matches the `/api/session` rule.
- Errors: `404 { "ok": false, "code": "SESSION_MISSING", "message": "invalid device code" }`; `410 { "ok": false, "code": "SESSION_EXPIRED", "message": "device code expired" }`; `404 { "ok": false, "code": "SESSION_MISSING", "message": "user not found" }`.

#### `POST /api/auth/device/revoke`

- Auth: session cookie.
- Request body: `{ "device_hash": "..." }`; `device_id` is accepted as a fallback key.
- Marks a matching active device owned by the caller as revoked.
- Success `200`: `{ "ok": true, "revoked": 1 }`.
- Errors: `401 SESSION_MISSING`; `400 INVALID_INPUT` when the hash is missing.

#### `POST /api/auth/profile`

- Auth: session cookie.
- Request body: `{ "name": "Display Name" }`, max 80 characters.
- Success `200`: `{ "ok": true, "email": "user@example.com", "name": "Display Name" }`.
- Errors: `401 SESSION_MISSING`; `400 INVALID_INPUT` when name is empty.

#### `POST /api/payments/submit`

- Auth: public.
- Request body: `{ "email": "...", "trx_id": "...", "plan": "PRO|AGENCY|...", "amount": "..." }`.
- Success `200`: `{ "ok": true, "status": "PENDING", "message": "Owner approval is manual and usually within 24 hours." }`.
- Inserts `payments` row with `provider = 'bkash_nagad'`, `status = 'PENDING'`; notifies Discord if configured.
- Errors: `400 { "ok": false, "error": "invalid json" }`; `400 { "ok": false, "error": "email and trx_id are required" }`; `404 { "ok": false, "error": "create an account first" }`; `409 { "ok": false, "error": "this TRX ID is already submitted" }`.

#### `POST /api/webhooks/lemonsqueezy`

- Auth: `x-signature` HMAC-SHA256 hex over raw request body using `LS_WEBHOOK_SECRET`.
- Request body: LemonSqueezy JSON with `meta` and `data.attributes`.
- Reads `attributes.user_email` or `meta.email`, `attributes.status`, `attributes.variant_name` (or `first_order_item.variant_name`), `attributes.order_number` or `attributes.identifier` or `data.id`, `attributes.total`.
- Plan: `AGENCY` if variant contains `agency`, else `PRO`.
- Paid/active success `200`: `{ "ok": true, "plan": "PRO|AGENCY", "license_key": "RG7-..." }`; mints license and inserts approved payment.
- Unknown customer `200`: `{ "ok": true, "ignored": "unknown customer" }`.
- Refunded/cancelled: downgrades user to `FREE`, returns `200 { "ok": true, "status": "<status>" }`.
- Errors: `503 { "ok": false, "error": "webhook secret not configured" }`; `401 { "ok": false, "error": "signature rejected" }`; `400 { "ok": false, "error": "invalid json" }`; `400 { "ok": false, "error": "no customer email" }`.

#### Admin routes: `/api/admin` and `/api/admin/<action>`

- Auth: `x-admin-secret` header must equal `env.ADMIN_SECRET` using constant-time comparison; missing or wrong returns `403 { "ok": false, "error": "admin secret rejected" }` or `403 { "ok": false, "error": "ADMIN_SECRET is not configured" }`.
- Failed secret checks are tracked per IP: five failures lock the IP for 15 minutes, doubling up to 4 escalations, returning `429 { "ok": false, "code": "ADMIN_LOCKED", "message": "Too many failed admin attempts. Try again later.", "retry_after": <seconds>, "blocked_until": "...", "lockouts": 1 }`. Failures log `admin_auth_failed` rows in `events`.
- Every admin write logs an audit row in `events` with actor, action and metadata.
- `/api/admin` maps to action `overview`.
- Unknown action: `404 { "ok": false, "error": "unknown admin action" }`.

Actions and success shapes:

| Action | Method | Body | Success 200 |
|---|---|---|---|
| `overview` | GET/POST | none | `{ ok, users, plans: [{plan,total}], leads, pending_payments, devices, packs, queue: [{id,trx_id,amount,plan_requested,created_at,email}] }` |
| `config` | GET | none | `{ ok, overrides, config }` where `overrides` is stored `meta.runtime_config_json` and `config` is the merged effective runtime config |
| `config` | POST | flat config keys or `{ config: {...} }` | `{ ok, overrides, config, changed: [keys] }`; validates keys and types, writes `meta.runtime_config_json`, invalidates cache, logs `admin_config` |
| `users` | GET | query `cursor`, `limit` 1..100 default 30, `q`, `plan`, `status` | `{ ok, users: [{...user, leads_count, devices_count}], next_cursor, has_more }` from `WHERE id < ? ORDER BY id DESC LIMIT ?` |
| `users/detail` | GET | query `id` or `email` | `{ ok, user, devices, upgrade_requests, payments, referrals_count }`; missing user `404 NOT_FOUND` |
| `users/update` | POST | `id` or `email`, plus any of `plan`, `role`, `status`, `max_devices`, `custom_daily_limit`, `custom_monthly_limit`, `custom_god_limit`, `bonus_unlocks`, `god_bonus`, `payout_hold`, `commission_pct`, `feature_overrides`, `admin_notes` | `{ ok, user, changed, email, status }`; suspended sets `disabled = 1` and increments `token_version`; active or hold sets `disabled = 0`; feature overrides merge and accept only `hunt_owner`, `webhooks`, `export`, `cli_sync`, `proof_branding` |
| `users/unsuspend` | POST | `id` or `email` | `{ ok, email, status: "active" }`; sets `status = 'active'`, `disabled = 0`; missing user `404 NOT_FOUND` |
| `branches/update` | POST | `branch_id`, plus any of `status` (`active|paused|suspended`), `commission_split_pct` 0..100, `monthly_lead_cap`, `branding_name`, `booking_url` | `{ ok, branch, changed }`; missing branch `404 NOT_FOUND` |
| `events` | GET | query `cursor`, `limit` 1..200 default 50, `kind` | `{ ok, events: [{id,user_id,kind,detail,actor,action,meta_json,created_at}], next_cursor, has_more }` |
| `users/provision` | POST | `email`, `plan` (`FREE|PRO|AGENCY|OWNER`), optional `max_devices` | `{ ok, user_id, email, plan, max_devices, code, otp_code, magic_url, expires_at }`; omitted `max_devices` uses runtime `DEFAULT_MAX_DEVICES` |
| `upgrade-requests` | GET/POST | none | `{ ok, requests: [{id,plan,requested_plan,contact_handle,note,transaction_id,method,status,admin_note,created_at,email}] }` |
| `upgrade-requests/approve` | POST | `id`, optional `admin_note` | `{ ok, email, plan }` |
| `upgrade-requests/reject` | POST | `id`, optional `admin_note` | `{ ok }` |
| `users/rotate-sessions` | POST | `email` | `{ ok, email }` |
| `users/suspend` | POST | `email` | `{ ok, email, status: "suspended" }` |
| `users/kick-device` | POST | `device_hash` | `{ ok }` |
| `payments/approve` | POST | `id`, optional `admin_note` | `{ ok, plan, license_key, email }` |
| `payments/reject` | POST | `id`, optional `admin_note` | `{ ok }` |
| `keys/mint` | POST | `email`, `plan` | `{ ok, email, plan, license_key }` |
| `keys/revoke` | POST | `email` | `{ ok, email, plan: "FREE" }` |
| `devices/reset` | POST | `email` | `{ ok, removed }` |
| `packs` | GET | none | `{ ok, packs: [{slug, name, currency, dial_code, zone_count, zones_count, updated_at}] }` |
| `packs` | POST | `packs` array | `{ ok, packs, zones }` |
| `packs/delete` | POST | `slug` | `{ ok, slug, deleted }`; clears packs cache; logs `admin_packs_delete` |
| `broadcast` | POST | `message` | `{ ok, notified }` |
| `devices/kick` | POST | `device_hash` or `device_id` | `{ ok, revoked }` |
| `users/rotate` | POST | `email` | `{ ok, email, token_version }` |
| `upgrades/resolve` | POST | `id`, `decision` or `status`, optional `admin_note` | `{ ok, id, status, plan? }` |
| `qa/cleanup` | POST | none | `{ ok, removed }` |

Admin error details:

- `users/provision`: `400 { "ok": false, "error": "email is required" }`; `400 { "ok": false, "error": "<provision error>" }`.
- `upgrade-requests/approve`: `404 { "ok": false, "error": "request not found" }`; `404 { "ok": false, "error": "user not found" }`.
- `users/rotate-sessions`, `users/suspend`, `payments/approve`, `keys/mint`, `keys/revoke`, `devices/reset`: `404 { "ok": false, "error": "user not found" }`; payments approve also `404 { "ok": false, "error": "payment not found" }`.
- `users/kick-device`: `400 { "ok": false, "error": "device_hash required" }`.
- `packs`: `400 { "ok": false, "error": "packs array is required" }`; `400 { "ok": false, "error": "no pack had a slug" }`.
- `devices/kick`: `400 { "ok": false, "code": "INVALID_INPUT", "message": "device_hash or device_id required" }`.
- `users/rotate`: `404 { "ok": false, "code": "NOT_FOUND", "message": "user not found" }`.
- `upgrades/resolve`: `404 { "ok": false, "code": "NOT_FOUND", "message": "request not found" }`.
- `users`, `users/detail`, `users/update`, `users/unsuspend`, `branches/update`, `events`, `packs`, `packs/delete`: `400 { "ok": false, "code": "INVALID_INPUT", "error": "..." }` for invalid filters or fields; missing user, branch or slug cases return `404 NOT_FOUND` or `400 INVALID_INPUT` as listed in section 10.

### 2.4 `audit_engine.js` output contract

`audit_engine.js` is pure functions only. Exports:

```text
PHONE_TYPES
GLOBAL_CHANNEL_ORDER
DIAL_TO_ISO
isoFromDialOrSlug
classifyPhone
isMobileType
extractChannelLinks
extractPhoneCandidates
hasPackPreset
rankChannels
pickPrimaryChannel
MONEY_LEAK_TEXT
OWNER_TITLES
extractOwnerCandidates
detectTechStack
isFreeSubdomain
detectAdSpend
brokenLinks
auditLead
buildOutreachUrl
benchmarkLine
_internal
```

`PHONE_TYPES = ["MOBILE", "FIXED_LINE", "TOLL_FREE", "VOIP", "UNKNOWN"]`.

`GLOBAL_CHANNEL_ORDER = ["whatsapp", "sms", "messenger", "instagram", "email", "call"]`.

`DIAL_TO_ISO` maps 19 dial codes: `+44 GB`, `+1 US`, `+61 AU`, `+971 AE`, `+966 SA`, `+65 SG`, `+49 DE`, `+31 NL`, `+353 IE`, `+880 BD`, `+63 PH`, `+64 NZ`, `+41 CH`, `+33 FR`, `+34 ES`, `+39 IT`, `+27 ZA`, `+60 MY`, `+974 QA`.

`classifyPhone(raw, countryHint)` returns:

```json
{ "e164": "+8801712345678", "type": "MOBILE|FIXED_LINE|TOLL_FREE|VOIP|UNKNOWN", "country": "BD" }
```

`extractChannelLinks(html)` returns an object keyed by detected channel: `whatsapp`, `messenger`, `viber`, `line`, `zalo`, `instagram`, `facebook`, `email`, `sms`, `call`.

`extractPhoneCandidates(html, limit = 12)` returns up to 12 raw phone strings.

`rankChannels(verified, preset, phoneType)` returns ordered channel names. A matched pack preset wins; otherwise global order; a MOBILE number promotes `whatsapp` then `sms` when no preset.

`pickPrimaryChannel(verified, preset, phoneType)` returns the first verified channel in ranked order, else first ranked channel, else `"email"`.

`MONEY_LEAK_TEXT` keys and exact text:

```text
NO_WEBSITE: "People who search this business cannot open a website, so they call a competitor instead."
NO_HTTPS: "Browsers mark the site as not secure, and many visitors leave before the page loads."
BROKEN_SSL: "The certificate is broken or expired, so visitors see a security warning."
BROKEN_LINK: "Buttons and links on the page lead nowhere, so interested visitors cannot take the next step."
NO_CTA: "The page has no clear call, form or booking button above the fold, so visitors leave without contacting the business."
NO_LOCAL_SCHEMA: "Search engines cannot confirm the address, hours and services, so the business shows up less often in local results."
HEAVY_PAGE: "The page is over 3 MB, so it loads slowly on mobile data and visitors drop off."
NOT_MOBILE: "The page is not built for mobile screens, where most local searches happen."
BURNING_AD_SPEND: "The business pays for ads but the landing page has no working conversion path, so paid clicks are wasted."
RICH_NO_WEBSITE: "The business has strong reviews but no real website, so its reputation does not turn into direct enquiries."
DIRECT_MOBILE: "A direct mobile number is available, so the owner can be reached without the front desk."
RECEPTION: "The listed number is a reception or toll free line, so the decision maker is one step away."
SLOW_PAGE: "The measured response is slow, so visitors wait and leave before the page appears."
WASTED_AD_PIXEL: "Tracking pixels are active, but there is no conversion path for the traffic they measure."
```

`OWNER_TITLES = ["Owner", "Founder", "Co-Founder", "CEO", "Managing Partner", "Director", "Principal", "President"]`.

`extractOwnerCandidates(html)` returns up to 12 `{ "name", "title" }` objects.

`detectTechStack(html)` returns one of `"Shopify"`, `"Wix"`, `"Squarespace"`, `"WordPress"`, `"Custom"`.

`isFreeSubdomain(url)` checks markers `wixsite`, `blogspot`, `linktr.ee`, `facebook.com`, `business.site`, `wordpress.com`.

`detectAdSpend(html)` returns an array containing any of `"Google Ads"`, `"Meta Pixel"`, `"TikTok Pixel"`.

`brokenLinks(html, baseUrl)` returns up to 3 `{ "url", "reason" }` with reasons `dead_href` or `suspect_path`.

`auditLead(lead, facts = {})` returns:

```json
{
  "defects": [
    { "code": "NO_CTA", "label": "no cta", "impact": "<MONEY_LEAK_TEXT[code] or fallback>" }
  ],
  "defect_codes": ["NO_CTA"],
  "money_leak_summary": "<first 4 impacts joined by space, or fallback sentence>",
  "tech_stack": "Shopify|Wix|Squarespace|WordPress|Custom|None",
  "dead_links": [ { "url": "...", "reason": "..." } ],
  "detect": ["Google Ads", "Meta Pixel", "TikTok Pixel"],
  "outreach_url": "https://wa.me/...|sms:+...|mailto:...|tel:+...|"
}
```

`auditLead` defect codes it can emit: `NO_WEBSITE`, `NO_HTTPS`, `BROKEN_SSL`, `BROKEN_LINK`, `NO_CTA`, `NO_LOCAL_SCHEMA`, `HEAVY_PAGE`, `NOT_MOBILE`, `SLOW_PAGE`, `BURNING_AD_SPEND`, `DIRECT_MOBILE`, `RECEPTION`, `RICH_NO_WEBSITE`.

`buildOutreachUrl({ channel, phone, email, defect, business })` returns:

- `whatsapp` with >= 8 digits: `https://wa.me/<digits>?text=<encoded note>`
- `sms` with >= 8 digits: `sms:+<digits>?&body=<encoded note>`
- `email` with email: `mailto:<email>?subject=Quick%20website%20audit&body=<encoded note>`
- otherwise phone with >= 8 digits: `tel:+<digits>`
- otherwise email: `mailto:<email>`
- otherwise `""`

`benchmarkLine(batch)` returns `""` when fewer than 2 rows or no ratings; otherwise `"Local benchmark: <avg rating 1 decimal> average rating, <rounded avg reviews> average reviews, <mobile pct> percent mobile ready."`.

Worker `scoreLead` adds:

```json
{
  "friction_score": 0,
  "leak_summary": "...",
  "leak_count": 0,
  "capability_tier": "High-Ticket Specialist|Multi-Branch Chain|Standard Practice",
  "score": 0,
  "god": false,
  "tier_label": "GOD-TIER|STANDARD"
}
```

Worker `DEFECT_WEIGHTS`:

```text
insecure_http: 20
no_mobile_viewport: 17
slow_mobile: 14
no_conversion_path: 22
no_local_schema: 9
wasted_ad_pixel: 10
local_alpha_gap: 8
```

`frictionScore` returns `100` when no website; otherwise sum of weights for present defects, capped 0..100.

`redactLead` clears `LOCKED_FIELDS`:

```text
business_name, name, phone, email, address, website, site_url,
fb_url, instagram_url, wa_number, wa_link, maps_url, place_id,
social_url, channels_json, normalized_domain, canary_coords
```

and adds `locked: true`, `follower_bucket`, `teaser`; deletes `followers`, `views`, `email_found`.

`teaserFor` format:

```text
[LOCKED GOD-TIER|TRACK C] <category> in <zone> | <follower bucket> | <n> Verified Conversion Leak(s)
```

`followerBucket`:

```text
>= 1000000 -> "<n>M+ Followers"
>= 1000 -> "<n>K+ Followers"
> 0 -> "Under 1K Followers"
0 -> "Follower count hidden"
```

---

## 3. D1 SCHEMA, PLAN LIMITS & BUSINESS LOGIC

### 3.1 All 15 D1 tables

Exact columns and types from `cloudflare_app/schema.sql`.

#### `users`

```text
id INTEGER PRIMARY KEY AUTOINCREMENT
email TEXT NOT NULL UNIQUE
name TEXT
plan TEXT NOT NULL DEFAULT 'FREE'
role TEXT NOT NULL DEFAULT 'member'
branch_id INTEGER
max_devices INTEGER NOT NULL DEFAULT 2
token_version INTEGER NOT NULL DEFAULT 1
status TEXT NOT NULL DEFAULT 'active'
agency_name TEXT DEFAULT ''
agency_contact TEXT DEFAULT ''
booking_url TEXT DEFAULT ''
api_key_hash TEXT
webhook_url TEXT DEFAULT ''
license_key TEXT UNIQUE
allowed_countries TEXT DEFAULT ''
daily_used INTEGER NOT NULL DEFAULT 0
daily_reset_at TEXT
monthly_used INTEGER NOT NULL DEFAULT 0
monthly_reset_at TEXT
god_tier_used INTEGER NOT NULL DEFAULT 0
referral_code TEXT UNIQUE
referred_by TEXT
referral_credited INTEGER NOT NULL DEFAULT 0
referrals_count INTEGER NOT NULL DEFAULT 0
bonus_unlocks INTEGER NOT NULL DEFAULT 0
god_bonus INTEGER NOT NULL DEFAULT 0
disabled INTEGER NOT NULL DEFAULT 0
custom_daily_limit INTEGER
custom_monthly_limit INTEGER
custom_god_limit INTEGER
feature_overrides_json TEXT DEFAULT '{}'
payout_hold INTEGER NOT NULL DEFAULT 0
commission_pct REAL
admin_notes TEXT DEFAULT ''
created_at TEXT NOT NULL
```

Indexes: `idx_users_email` unique, `idx_users_license` unique, `idx_users_plan`, `idx_users_branch`, `idx_users_referral`.

v1.1.0 migration columns are added by idempotent `ALTER TABLE` in `ensureSchema` and mirrored in `schema.sql`. `feature_overrides_json` holds a JSON object with boolean keys `hunt_owner`, `webhooks`, `export`, `cli_sync` and `proof_branding`.

#### `branches`

```text
id INTEGER PRIMARY KEY AUTOINCREMENT
owner_user_id INTEGER NOT NULL
name TEXT NOT NULL
region_code TEXT DEFAULT ''
default_channels_json TEXT DEFAULT '[]'
monthly_lead_cap INTEGER NOT NULL DEFAULT 0
branding_name TEXT DEFAULT ''
branding_contact TEXT DEFAULT ''
booking_url TEXT DEFAULT ''
commission_split_pct REAL NOT NULL DEFAULT 0
status TEXT NOT NULL DEFAULT 'active'
created_at TEXT NOT NULL
```

Indexes: `idx_branches_owner`, `idx_branches_status`.

#### `devices`

```text
id INTEGER PRIMARY KEY AUTOINCREMENT
device_hash TEXT UNIQUE
device_id TEXT
user_id INTEGER NOT NULL
device_name TEXT
trial_claimed INTEGER NOT NULL DEFAULT 0
last_seen_at TEXT NOT NULL
revoked_at TEXT
```

Indexes: `idx_devices_user`, `idx_devices_seen`.

#### `leads`

```text
id INTEGER PRIMARY KEY AUTOINCREMENT
user_id INTEGER NOT NULL
branch_id INTEGER
place_hash TEXT NOT NULL
proof_id TEXT
business_name TEXT
niche TEXT
country TEXT
zone TEXT
track TEXT
is_god_tier INTEGER NOT NULL DEFAULT 0
website TEXT
normalized_domain TEXT
phone TEXT
primary_channel TEXT DEFAULT 'none'
channels_json TEXT DEFAULT '[]'
email TEXT
social_url TEXT
rating REAL DEFAULT 0
reviews_count INTEGER DEFAULT 0
friction_score INTEGER DEFAULT 0
defect_flags_json TEXT DEFAULT '[]'
score_breakdown_json TEXT DEFAULT '{}'
ttfb_ms INTEGER DEFAULT 0
pipeline_status TEXT DEFAULT 'New'
deal_value REAL DEFAULT 0
deal_currency TEXT DEFAULT ''
pitched_at TEXT
notes TEXT
first_seen_at TEXT
last_audited_at TEXT
score_delta INTEGER DEFAULT 0
tier TEXT
capability_tier TEXT
leak_summary TEXT
status TEXT DEFAULT 'LOCKED'
payload_json TEXT
proof_views INTEGER NOT NULL DEFAULT 0
last_viewed_at TEXT
phone_type TEXT DEFAULT 'UNKNOWN'
reception_number TEXT
secondary_phone TEXT
tech_stack TEXT DEFAULT ''
outreach_url TEXT DEFAULT ''
money_leak_summary TEXT DEFAULT ''
benchmark_line TEXT DEFAULT ''
place_id TEXT
hot_view INTEGER NOT NULL DEFAULT 0
next_followup_at TEXT
followup_step INTEGER NOT NULL DEFAULT 0
owner_name TEXT
owner_title TEXT
owner_confidence TEXT
owner_profiles_json TEXT DEFAULT '[]'
synced_at TEXT NOT NULL
UNIQUE (user_id, place_hash)
```

Indexes: `idx_leads_user_place` unique, `idx_leads_scope_domain`, `idx_leads_pipeline`, `idx_leads_territory`, `idx_leads_proof`, `idx_leads_branch`, `idx_leads_user_track`, `idx_leads_user_synced`, `idx_leads_user_status_friction`, `idx_leads_branch_place`, `idx_leads_followup`, `idx_leads_hot`.

#### `dnc_list`

```text
id INTEGER PRIMARY KEY AUTOINCREMENT
user_id INTEGER NOT NULL
branch_id INTEGER
normalized_domain TEXT
phone TEXT
reason TEXT
created_at TEXT NOT NULL
```

Index: `idx_dnc_scope`.

#### `jobs`

```text
id INTEGER PRIMARY KEY AUTOINCREMENT
user_id INTEGER NOT NULL
branch_id INTEGER
job_type TEXT NOT NULL
payload_json TEXT
status TEXT NOT NULL DEFAULT 'queued'
result_json TEXT
created_at TEXT NOT NULL
updated_at TEXT NOT NULL
```

Index: `idx_jobs_status`.

#### `country_packs`

```text
slug TEXT PRIMARY KEY
name TEXT
currency TEXT
dial_code TEXT
pack_json TEXT NOT NULL
updated_at TEXT NOT NULL
```

Indexes: `idx_packs_name`, `idx_packs_updated`.

#### `payments`

```text
id INTEGER PRIMARY KEY AUTOINCREMENT
user_id INTEGER
provider TEXT NOT NULL
trx_id TEXT NOT NULL
amount TEXT
plan_requested TEXT
status TEXT NOT NULL DEFAULT 'PENDING'
created_at TEXT NOT NULL
reviewed_at TEXT
note TEXT
```

Indexes: `idx_payments_trx` unique on `(provider, trx_id)`, `idx_payments_status`, `idx_payments_user`.

#### `sessions`

```text
nonce TEXT PRIMARY KEY
user_id INTEGER
created_at TEXT NOT NULL
```

Index: `idx_sessions_created`.

#### `events`

```text
id INTEGER PRIMARY KEY AUTOINCREMENT
user_id INTEGER
kind TEXT
detail TEXT
actor TEXT
action TEXT
meta_json TEXT
created_at TEXT NOT NULL
```

Indexes: `idx_events_kind`, `idx_events_user`.

#### `meta`

```text
key TEXT PRIMARY KEY
value TEXT
updated_at TEXT
```

v1.1.0 stores the runtime control plane in `meta` key `runtime_config_json` as a JSON object of overridden values. The Worker caches the merged config briefly per isolate DB and env fingerprint, and invalidates it on admin config writes.

#### `auth_tokens`

```text
id INTEGER PRIMARY KEY AUTOINCREMENT
user_id INTEGER
email TEXT
code_hash TEXT NOT NULL
magic_hash TEXT NOT NULL
expires_at TEXT NOT NULL
used_at TEXT
created_at TEXT NOT NULL
```

Indexes: `idx_auth_tokens_user`, `idx_auth_tokens_email`, `idx_auth_tokens_expires`.

#### `device_codes`

```text
device_code TEXT PRIMARY KEY
code TEXT
user_code TEXT NOT NULL
device_id TEXT NOT NULL
device_name TEXT
user_id INTEGER
approved_user_id INTEGER
approved_at TEXT
status TEXT NOT NULL DEFAULT 'pending'
expires_at TEXT NOT NULL
created_at TEXT NOT NULL
```

Indexes: `idx_device_codes_user_code`, `idx_device_codes_expires`.

#### `upgrade_requests`

```text
id INTEGER PRIMARY KEY AUTOINCREMENT
user_id INTEGER NOT NULL
email TEXT
plan TEXT NOT NULL
requested_plan TEXT
contact_handle TEXT
note TEXT
transaction_id TEXT
method TEXT
status TEXT NOT NULL DEFAULT 'PENDING'
admin_note TEXT DEFAULT ''
created_at TEXT NOT NULL
reviewed_at TEXT
```

Index: `idx_upgrade_requests_status`. `admin_note` is a v1.1.0 migration column filled by admin approve, reject and resolve actions.

#### `referrals`

```text
id INTEGER PRIMARY KEY AUTOINCREMENT
referrer_user_id INTEGER NOT NULL
referred_user_id INTEGER NOT NULL UNIQUE
credit_kind TEXT NOT NULL DEFAULT 'unlocks'
credit_amount INTEGER NOT NULL DEFAULT 50
created_at TEXT NOT NULL
```

Index: `idx_referrals_referrer`.

### 3.2 Plan matrix

`PLANS = ["FREE", "PRO", "AGENCY", "OWNER"]`. `normalPlan` uppercases and falls back to `FREE`.

| Plan | Lead quota | GOD-TIER cap | Device cap | Notes |
|---|---|---|---|---|
| `FREE` | runtime `FREE_DAILY_CAP` (default `15`) per UTC day + `bonus_unlocks` | `0` | runtime `DEFAULT_MAX_DEVICES` (default `2`) | Track C and GOD-TIER locked; Track B GOD-TIER outside top 5 Tier-1 zones locked |
| `PRO` | runtime `PRO_MONTHLY_CAP` (default `1500`) per UTC month + `bonus_unlocks` | runtime `PRO_GOD_CAP` (default `30`) + `god_bonus` | runtime `DEFAULT_MAX_DEVICES` (default `2`) | Unlimited daily within monthly cap |
| `AGENCY` | unlimited (`limit = -1`, `remaining = -1`) | runtime `AGENCY_GOD_CAP` (default `200`) + `god_bonus` | runtime `DEFAULT_MAX_DEVICES` (default `2`) | Branches, webhooks, export, API key rotation |
| `OWNER` | unlimited (`limit = -1`, `remaining = -1`) | `-1` (unlimited) | runtime `DEFAULT_MAX_DEVICES` (default `2`) | All plans, preview header, owner hunt, branches |

- `quotaFor(plan, user, cfg)` resets daily usage when `daily_reset_at` date differs from today UTC; resets monthly usage when `monthly_reset_at` month differs from current UTC month.
- Per-user `custom_daily_limit`, `custom_monthly_limit` and `custom_god_limit` override the plan or runtime value when non-null.
- `bonus_unlocks` adds to FREE daily and PRO monthly limits.
- `god_bonus` adds to the effective GOD-TIER cap for plans with a finite cap.
- `max_devices` is enforced in both `/api/session` device registration and `/api/auth/device/poll`; effective limit is `deviceLimitFor(user, cfg)` using `user.max_devices` then runtime `DEFAULT_MAX_DEVICES` fallback, clamped 1..50.
- `god_tier_used` is incremented when a GOD-TIER lead is unlocked.
- Account `status === 'hold'` blocks unlocks, syncs, manual lead adds, exports and webhook tests with `403 ACCOUNT_ON_HOLD`.
- Feature overrides: `hunt_owner`, `webhooks`, `export`, `cli_sync`, `proof_branding`; a false value disables the matching feature or forces unpaid proof branding.

Locked vs unlocked lead masking:

- `redactLead` clears `LOCKED_FIELDS`, sets `locked: true`, `follower_bucket`, `teaser`, deletes `followers`, `views`, `email_found`.
- `GET /api/leads` hides rows when:
  - plan is `FREE` and row track is `Track C` or row is GOD-TIER;
  - `quota.remaining === 0`;
  - row is GOD-TIER and `godCount > godLimit` for the plan.
- `POST /api/score-and-filter` locks:
  - FREE Track C or GOD-TIER (`lead.god` or `tier_label === "GOD-TIER"`);
  - FREE Track B GOD-TIER outside top 5 Tier-1 zones;
  - quota overflow beyond `quota.remaining`.
- `GET /api/leads` redacted rows get `sniper_tags: []` and `followup_due: false`.

`X-Preview-Tier` header:

- Read by `previewPlanFor(request, user)`.
- Applies only when the authenticated user's real plan is `OWNER`.
- Value must be one of `FREE`, `PRO`, `AGENCY`, `OWNER`; otherwise ignored.
- Used by `/api/auth/me`, `/api/leads`, `/api/leads/hunt-owner`, `/api/leads/push-webhook`, and `/p/:proof_id`.
- For `/p/:proof_id`, the header is applied only when a valid `OWNER` session cookie is present; the response includes `x-preview-tier: <plan>`.

Owner-hunt mode:

- `/api/leads/hunt-owner` requires `OWNER`, or `AGENCY` when runtime `HUNT_OWNER_AGENCY_ENABLED` is true. A false `feature_overrides.hunt_owner` blocks it with `403 FEATURE_DISABLED`.
- Fetches `""`, `/about`, `/team`, `/leadership`; extracts owner candidates; optional Serper lookup with `SERPER_API_KEY`; stores top candidate on the lead when `lead_id`/`id` is given.

Referral credit rules:

- New user stores `referred_by` from `payload.referred_by` or `payload.referral_code` during first signed session.
- `creditReferral(env, user)` runs after a successful non-empty `/api/leads/sync`.
- Requires `user.referral_credited !== 1`, a matching referrer `referral_code`, referrer not same user, referrer `referrals_count < 5`, and referred user has at least 1 device.
- Non-OWNER referrer gets `bonus_unlocks += 50`, `referrals_count += 1`, ledger `credit_kind = "unlocks"`, `credit_amount = 50`.
- OWNER referrer gets `god_bonus += 3`, `referrals_count += 1`, ledger `credit_kind = "god_unlocks"`, `credit_amount = 3`.
- Cap is 5 credited referrals per account.
- `/api/referrals` returns `cap: 5`, `credited: referrals_count > 0`, and latest 20 ledger rows.

Payment rails:

- `paymentMethods(env)` returns `bkash`, `nagad`, `usdt`, `payoneer` with env values.
- `paymentRails(env)` returns four portal rails named `bKash`, `Nagad`, `USDT`, `Payoneer`.
- Empty rails have `account: ""`, `number: ""`, `configured: false`, note `"Live number via <support>"`.
- Payoneer defaults to `support@rentasweep.com` from `wrangler.toml`, so it is configured by default.

Manual TrxID upgrade lifecycle:

1. User submits `/api/upgrades/request` or `/api/payments/submit` with `email`, `plan`, `method`, `transaction_id`/`trx_id`, optional `amount`.
2. `upgrade_requests` row is inserted with `status = 'PENDING'`; if transaction ID present, a `payments` row is also inserted with `status = 'PENDING'`.
3. Duplicate transaction ID for the same provider returns `409` (`DUPLICATE_TRX` or `this TRX ID is already submitted`).
4. Admin sees pending rows in `/api/admin/upgrade-requests` and `/api/admin/overview` `queue`.
5. Admin approves via `/api/admin/upgrade-requests/approve` (sets user plan, request `APPROVED`) or `/api/admin/payments/approve` (mints `RG7-...` license, sets payment `APPROVED`, notifies Discord).
6. Admin rejects via `/api/admin/upgrade-requests/reject` or `/api/admin/payments/reject` (sets `REJECTED`).
7. `/api/admin/upgrades/resolve` can approve or reject an upgrade request by `id` and `decision`/`status`.
8. LemonSqueezy webhook can approve paid orders automatically and downgrade on refunded/cancelled.

### 3.3 Proof card `/p/:proof_id` contract

- Server-rendered HTML from `handleProofCard`. No client hydration except an inline theme script that reads `localStorage` keys `rs_theme` or `rs_theme_base` and sets `data-theme` to `dark` or `light`.
- Looks up `leads WHERE proof_id = ?`.
- Fallback sample when no lead and `proofId === "seedpf78014"`:

```text
user_id: 0
proof_id: "seedpf78014"
business_name: "Apex Commercial HVAC"
niche: "Multi-Location HVAC & Cooling"
zone: "Austin, TX"
country: "United States"
friction_score: 84
primary_channel: "call"
tech_stack: "WordPress, jQuery"
defect_flags_json: [{"code":"NO_CTA"},{"code":"HEAVY_PAGE"},{"code":"NO_LOCAL_SCHEMA"}]
money_leak_summary: ""
benchmark_line: "Sample audit brief. Fix the three defects above to lower the score."
owner: { plan: "AGENCY", agency_name: "Apex Growth Studio", booking_url: "https://cal.com/apex-hvac/audit", status: "active", email: "support@rentasweep.com" }
```

- Missing proof: `404` HTML with `This audit report is not available on <brand>.`
- Owner lookup: `SELECT plan, agency_name, booking_url, status, email FROM users WHERE id = lead.user_id`.
- Plan: `planOverride` from `X-Preview-Tier` (OWNER session only) or owner plan.
- `paid = plan === "PRO" || plan === "AGENCY" || plan === "OWNER"`.
- `suspended = owner.status !== "active"`; suspended response status is `403` and includes notice `This report is unavailable while the account is suspended.`
- Server-rendered content:
  - brand bar with `/logo.png` and brand name
  - business name, meta line `niche | zone | country`
  - friction score `0..100` and bar width
  - chips: `Primary channel: <channel>`, up to 4 tech stack items, up to 6 defect labels
  - `What this costs` section: up to 4 `MONEY_LEAK_TEXT` impacts from defect codes, plus `money_leak_summary` fallback
  - benchmark line only when `paid`
  - `Prepared by <agency_name>` only when `paid` and `agency_name`
  - CTA:
    - paid: `<a class='cta' href='<booking_url or mailto:owner.email?subject=Website audit follow-up>'>Book a call</a>`
    - free: `<a class='cta cta-dark' href='/'>Audit your own website</a>`
  - free viral badge: `<div class='footer'><a class='viral' href='/'><img src='/logo.png' ...>Audited with <brand></a><span class='footnote'>Public proof card</span></div>`
  - paid: no viral badge
- Response headers: `content-type: text/html; charset=utf-8`, `cache-control: public, max-age=60`, `x-app-brand: <brand>`, `x-preview-tier: <plan>`.
- View telemetry: for GET with non-bot user agent and `ctx.waitUntil`, increments `proof_views`, sets `last_viewed_at`, `hot_view = 1`; for AGENCY/OWNER with `webhook_url`, fires `proof.viewed` webhook.
- Cache key: `https://rentasweep.internal/proof/<brand>/<planOverride or auto>/<proofId>`; cached only when not suspended.

---

## 4. CLI, TUI & DISCOVERY ENGINE CONTRACT

### 4.1 CLI entry and exit codes

Entry: `client_v7_1/rentasweep_cli.py` -> `rentasweep_tui.cli.main`.

Exit codes: `0` success, `1` handled error, `2` usage error. A rejected sync never exits 0.

Global flags (also accepted on every subcommand via `_common`):

```text
--version
--doctor
--api <url>
--account <path>
--hmac-secret <secret>
--serp-key <key>
--json
--compact
--wide
--demo
--yes
```

Subcommands:

```text
login
status
logout
sweep
sync
leads
dnc
export
```

No command: interactive `home(app)` menu with options `Guided scan`, `Sync queued leads`, `Account status`, `Pair again`, `Quit`. With `--json` and no command: `status` in demo mode, otherwise usage error 2.

### 4.2 Subcommand flags and defaults

#### `login`

- Pairs this device if not paired.
- If already paired and not demo: prints `Already paired as <email> (<plan>). Run logout first to pair again.`
- `--json` output: `{ "ok": true, "email", "plan", "device_id" }`.

#### `status`

- Requires session.
- `--json` output:

```json
{
  "ok": true,
  "email": "...",
  "plan": "...",
  "device_id": "...",
  "api": "...",
  "quota": { "limit": 15, "remaining": 15, "daily_used": 0, "monthly_used": 0 },
  "packs": 1,
  "pending_leads": 0
}
```

#### `logout`

- Deletes local account file.
- `--json` output: `{ "ok": true, "removed": true/false }`.

#### `sweep`

Flags:

```text
--country <pack slug, ISO alpha-2 code or country name>
--zone <pack zone name or free text area>
--place <custom area, no country needed>
--city <alias of --place>
--niche <free text niche>
--limit <int, default config target_quota 25, clamped 1..100>
--deep
--mode auto|free|serp (default auto)
--free
```

- `--niche` is required for discovery.
- `--place` accepts custom area or coordinates, e.g. `"51.52,-0.15"`. `--city` is an exact alias and maps to the same `place` destination.
- `--country` uses `geo.find_pack`; `--zone` uses `geo.find_zone` or `geo.geocode_custom`.
- `--deep` sets SerpApi pages to 5; otherwise `config.pages_per_query` (default 3).
- `--free` forces Free Mode.
- `--mode auto` chooses `serp` if a key is present, else `free`.
- `--json` emits `{ "ok": <engine.error is None>, ...stats }`; stats include `rows` removed before emit.
- On `KeyboardInterrupt`: `Stopped. Queued leads stay in the local outbox.` exit 1.

#### `sync`

- `--limit <int>` default `100`, clamped 1..100.
- Sends pending leads from local `rentasweep_state.json` outbox.
- `--json` output: `{ "ok": true, "synced": 0, "skipped_dnc": 0, "god_tier": 0 }`.

#### `leads`

Flags:

```text
--track <value>
--status <value>
--zone <value>
--q <text>
--limit <int, default 50, max 200>
```

- Calls `ingest.fetch_leads`.
- `--json` emits the server response (`{ ok, leads, count, total }`).
- Text output shows index, clipped name, friction score, channel short label, pipeline status, and `"<shown> shown of <total>"`.

#### `dnc`

```text
dnc list
dnc add --domain <domain> --phone <phone>
```

- Local store: `rentasweep_state.json` with `dnc_domains`, `dnc_phones`.
- `list` merges server DNC via signed GET `/api/dnc` when account + secret + API are available; warns `Server DNC unavailable (<code>). Showing the local list.` on failure.
- `add` requires `--domain` or `--phone`; saves locally and pushes signed POST `/api/dnc` when remote is available.
- `--json` output: `{ "ok": true, "domains": [...], "phones": [...], "server": true/false }`.

#### `export`

Flags:

```text
--format csv|xlsx|json (default csv)
--out <path>
```

- Fetches leads in pages of 100 up to offset 1000, keeps only rows where `locked` is falsy.
- Output directory: `--out` or `RENTASWEEP_OUT` or `out`.
- Filename: `rentasweep_leads_<YYYYMMDD_HHMMSS>.<format>`.
- `xlsx` requires `openpyxl`; error `xlsx export needs openpyxl. Run: pip install openpyxl`.
- `--json` output: `{ "ok": true, "path": "...", "rows": <count> }`.

### 4.3 Environment variables and config

Resolution order: flag, environment, config file, default.

API URL env order:

```text
RENTASWEEP_API_URL
RENTAGONE_API_URL
```

HMAC secret env order:

```text
RENTASWEEP_HMAC_SECRET
RENTAGONE_HMAC_SECRET
```

Other env vars:

```text
RENTASWEEP_CONFIG
RENTASWEEP_ACCOUNT_FILE
RENTASWEEP_SERP_KEY
SERPAPI_KEY
RENTASWEEP_OUT
RENTASWEEP_CUSTOM_PLACES
RENTASWEEP_HOME
```

Installer env vars:

```text
RENTASWEEP_BASE
RENTASWEEP_VERSION
RENTASWEEP_HOME
RENTASWEEP_BIN_DIR
RENTASWEEP_SOURCE_DIR
RENTASWEEP_OPEN_URL
```

Config file default name: `serp_config.json`. Defaults:

```json
{
  "min_rating": 3.8,
  "min_reviews": 3,
  "page_limit": 20,
  "pages_per_query": 3,
  "target_quota": 25
}
```

Config path resolution:

1. `RENTASWEEP_CONFIG`
2. `serp_config.json` in current working directory
3. `serp_config.json` in script directory
4. fallback current working directory / `serp_config.json`

Account file default name: `rentagone_account.json`. Path resolution:

1. `--account`
2. `RENTASWEEP_ACCOUNT_FILE`
3. config `account_file`
4. current working directory / `rentagone_account.json`

Account file fields:

```json
{
  "email": "...",
  "plan": "FREE|PRO|AGENCY|OWNER",
  "device_id": "<32 hex>",
  "device_token": "<HMAC hex>",
  "backend_url": "...",
  "active": true,
  "source": "device_auth",
  "updated_at": "2026-...Z"
}
```

- Written atomically with mode `0600`.
- HMAC secret is never written to the account file.
- `device_id` is a stable 32-hex install ID stored in the config file so logout does not change it.
- Placeholder secrets rejected: `change-me`, `placeholder`, `secret`, `your_hmac_secret`.

### 4.4 Device pairing flow

1. CLI calls `POST /api/auth/device/start` with `{ "device_id": "<32 hex>", "os_info": "<system> <machine>" }`.
2. Server returns `{ "ok": true, "device_code": "<32 hex>", "user_code": "RS-XXXX", "device_id": "...", "expires_at": "..." }`.
3. CLI displays `user_code` and approval URL: `<base>/device?code=RS-XXXX`.
4. User opens `/device?code=RS-XXXX` or `/workspace?code=RS-XXXX` and approves.
5. Approval calls `POST /api/auth/device/approve` with `{ "user_code": "RS-XXXX", "email": "..." }` or session cookie.
6. CLI polls `POST /api/auth/device/poll` every `POLL_INTERVAL = 3.0` seconds, max `MAX_POLLS = 300` (15 minutes).
7. Pending response: `{ "ok": true, "status": "pending" }`.
8. Approved response: `{ "ok": true, "status": "approved", "device_token": "<HMAC hex>", "email": "...", "plan": "..." }`.
9. CLI saves account file with `email`, `plan`, `device_id`, `device_token`, `backend_url`.
10. `device_token` is `HMAC-SHA256(secret, user.id + ":" + deviceHash + ":" + tokenVersion)`.
11. Re-pair codes: `SESSION_MISSING`, `SESSION_EXPIRED`, `TOKEN_ROTATED`.
12. `session.fetch_session` verifies the response signature over `payload` before trusting it.

### 4.5 Discovery providers

#### `client_v7_1/ddgs.py`

- Pure-Python DuckDuckGo HTML and Lite parser using `requests`, optional `beautifulsoup4`, and standard library.
- Endpoints:
  - `HTML_URL = "https://html.duckduckgo.com/html/"`
  - `LITE_URL = "https://lite.duckduckgo.com/lite/"`
  - `BING_URL = "https://www.bing.com/search"`
- User agent: Android/Termux Chrome mobile string; Lite and Bing requests add realistic browser `Referer` and `Origin` headers.
- `MAX_RESULTS = 50`.
- `DDGS._get` retries 3 times on the primary endpoint. It handles `429` with `Retry-After` (clamped 1..10s), retries `5xx`, and raises `DDGSError` on final failure. HTTP `202` challenge pages with no result nodes are NOT clean success.
- Free fallback flow: when the primary DuckDuckGo HTML request returns `202` or zero parsed results, `text()` falls back to DuckDuckGo Lite using POST form `q=...`, then to Bing HTML search. If all free providers return zero results or a challenge page, it raises `DDGSRateLimitError` with `RATE_LIMIT_MESSAGE = "Free search rate-limited (HTTP 202). Pass --serp-key or copy a configured command from /workspace."`.
- `DDGS.local(query, max_results=10, market=None, zone="")`:
  - calls `text(query, max_results)`
  - parses organic results through `local_results(items)`
  - `extract_listing` requires a phone (>= 7 digits) or a street address; otherwise returns `None`
  - if no listings and `market` is not None, retries `local_pack_fallback(market, term=query, zone=zone)` queries built from zone, city, country with suffix `" phone number address reviews"`
  - returns `[]` if still none.
- Directory hosts recognized by `is_directory`: `yellowpages.com`, `bdtradeinfo.com`, `bikroy.com`, `cylex`, `hotfrog`, `yelp.`, `tripadvisor.`, `maps.google.`, `google.com/maps`, `foursquare.com`, `yellowpages.com.bd`, `pgpb.com.bd`, `olx.com.bd`, `clickbd.com`, `opendi`, `findopen`.
- `extract_listing` returns `{ name, phone, address, rating, reviews, website, listing_url, snippet, source: "local_listing" }`; `website` is empty when the URL is a directory host.

#### `client_v7_1/rentasweep_tui/discovery.py`

Provider interface: `search(niche, coords, limit, place=None)` yields dicts with `place_id`, `business_name`, `phone`, `website`, `rating`, `reviews`, `address`.

`FreeProvider`:

- `name = "ddgs"`
- Constructor: `FreeProvider(timeout=15, max_results=10)`; CLI passes `max_results = config.page_limit` (default 20).
- Uses `ddgs.DDGS(timeout=self.timeout).local(query, max_results=self.max_results, market=market, zone=zone)`.
- Normalizes listing to `place_id = "ddg_" + sha1(name + "|" + link)[:16]`.
- Yields up to `limit * 3` per term.
- Maps `DDGSRateLimitError` to `ApiError("RATE_LIMITED", FREE_RATE_LIMIT_MESSAGE)` where `FREE_RATE_LIMIT_MESSAGE` is `"Free search rate-limited (HTTP 202). Pass --serp-key or copy a configured command from /workspace."`. The CLI prints this message for `RATE_LIMITED` errors.

`SerpApiProvider`:

- `name = "serpapi"`
- Constructor: `SerpApiProvider(api_key, min_rating=3.8, min_reviews=3, pages=3, api=None)`.
- Default API base: `https://serpapi.com`, timeout 25.
- Query: `GET /search.json` with `engine=google_maps`, `type=search`, `q=<maps_query>`, `ll=<coords>`, `hl=en`, `api_key=<key>`, and `start=page*20` for pages after the first.
- `normalized_terms(niche)` splits on `[,;|]+`, deduplicates through legacy `discovery.unique_terms`.
- `maps_query(term, place)` uses legacy `discovery.maps_query(term, zone, country)` or fallback `"<zone>" <term> <country>`.
- `accepts(business)` requires `reviews >= min_reviews` and `rating >= min_rating`.
- Yields up to `limit * 3` per term.
- Key source: `--serp-key`, `RENTASWEEP_SERP_KEY`, or `SERPAPI_KEY`; key is not stored.
- `--mode auto` selects `serp` when a key exists, else `free`.
- `--deep` sets pages to 5; otherwise `config.pages_per_query` (default 3).

### 4.6 Bundled `country_packs` and preset slugs

Bundled `client_v7_1/markets/country_packs.json` exact content:

```json
{
  "version": "1.0.0",
  "mode": "remote_only",
  "packs": []
}
```

There are zero bundled packs and zero bundled zones. The private `owner_data/country_packs.json` is not present in this repository. Deployment docs expect 20 packs and 400 zones after upload, but those zones are not in the repo.

The 20 preset slugs in `client_v7_1/markets/__init__.py` `PHONE_SLUG_ALIASES`:

```text
dhaka_bd -> bd
ph_manila -> ph
uk_gb -> uk
us_general -> us
ca_general -> ca
au_general -> au
ae_dubai -> ae
sa_riyadh -> sa
sg_singapore -> sg
de_germany -> de
nl_netherlands -> nl
ie_ireland -> ie
nz_newzealand -> nz
ch_switzerland -> ch
fr_france -> fr
es_spain -> es
it_italy -> it
za_southafrica -> za
my_malaysia -> my
qa_qatar -> qa
```

`DIAL_TO_ISO` in `audit_engine.js` has 19 dial codes: `+44 GB`, `+1 US`, `+61 AU`, `+971 AE`, `+966 SA`, `+65 SG`, `+49 DE`, `+31 NL`, `+353 IE`, `+880 BD`, `+63 PH`, `+64 NZ`, `+41 CH`, `+33 FR`, `+34 ES`, `+39 IT`, `+27 ZA`, `+60 MY`, `+974 QA`.

Actual zones come from D1 `country_packs`, uploaded through `POST /api/admin/packs` with `{ "packs": [...] }`, and returned in `/api/session` as `unlocked_packs` after `stampPacks` canary shifting. `install_runtime_packs(packs)` installs server session packs in RAM only and never writes them to disk. Lookup order in `markets/__init__.py`: runtime packs, bundled `markets/country_packs.json`, optional `markets/country_packs.local.json`, optional `country_packs.json` in working directory.

### 4.7 Installers and release URLs

`install.sh`:

- Header usage: `curl -fsSL https://YOUR-DOMAIN/install.sh | sh`
- Supports macOS, Linux, Android Termux.
- Requires `python3` >= 3.9.
- Defaults:
  - `VERSION="${RENTASWEEP_VERSION:-1.0.0}"`
  - `BASE="${RENTASWEEP_BASE:-https://github.com/RENTAGONE/rentasweep-releases/releases/latest/download}"`
  - `APP_DIR="${RENTASWEEP_HOME:-$HOME/.rentasweep}"`
  - `VENV="$APP_DIR/venv"`
  - `SRC_DIR="$APP_DIR/src"`
  - `BIN_DIR="${RENTASWEEP_BIN_DIR:-$HOME/.local/bin}"`
  - `ASSET="rentasweep-client.tar.gz"`
- If `RENTASWEEP_SOURCE_DIR` contains `client_v7_1/rentasweep_cli.py`, uses local source.
- Otherwise downloads `$BASE/rentasweep-client.tar.gz`, extracts to `$SRC_DIR`.
- Requires `$SRC_DIR/client_v7_1/rentasweep_cli.py`.
- Creates venv at `$VENV`, upgrades pip, installs `$SRC_DIR/client_v7_1/requirements.txt` or `rich>=13.4,<15`.
- Writes launcher `$BIN_DIR/rentasweep` executing `$VENV/bin/python $CLI "$@"`.
- Prints PATH hint if `$BIN_DIR` not in PATH.
- On macOS copies `rentasweep --doctor` to clipboard via `pbcopy`.
- If `RENTASWEEP_OPEN_URL` is set, opens it with `open` on macOS or `xdg-open` elsewhere.
- Final messages: `Installed to <launcher>`, `Next: rentasweep --doctor`, `Pair a device: rentasweep login`.

`install.ps1`:

- Usage: `powershell -ExecutionPolicy Bypass -File .\install.ps1` or `irm https://YOUR-DOMAIN/install.ps1 | iex`.
- `$Base` from `$env:RENTASWEEP_BASE` or default GitHub Releases base.
- `$BinDir = Join-Path $env:LOCALAPPDATA "RentaSweep"`.
- `$Asset = "rentasweep-windows-x64.exe"`.
- Downloads `$Base/rentasweep-windows-x64.exe` to `$BinDir\rentasweep.exe`.
- Copies to `$BinDir\rsw.exe`.
- Adds `$BinDir` to user PATH if missing.
- Final messages: `Installed to $BinDir`, `Open a new terminal, then run: rentasweep --doctor`, `Short command: rsw --version`.

Release asset URLs:

```text
$BASE/rentasweep-client.tar.gz
$BASE/rentasweep-windows-x64.exe
```

`.github/workflows/build-macos.yml` builds and uploads `rentasweep-macos-arm64.tar.gz`, which does not match `install.sh`'s `rentasweep-client.tar.gz` asset name. This is a release pipeline mismatch.

---

## 5. STRIPPED PAGE-BY-PAGE FUNCTIONAL INVENTORY (ALL PUBLIC PAGES)

All pages load `/ui.js` and use `RS.ready(...)`. `ui.js` exposes `window.RS` version `2.1.0` with `apiFetch`, `api.get/post`, `auth`, `session`, `config`, `paymentRails`, `priceOf`, `flag`, `picker`, `pills`, `tabs`, `dialog`, `toast`, `otp`, `copyText`, `download`, `toCSV`, `sniper`, `heartbeat`, `theme`, `audio`, `palette`, `pullToRefresh`, `autoSync`, `confirmDialog`, `showError`, `errorCard`, `safeUrl`, `h`, `qs`, `qsa`, `store`, `fmt`, `ago`, `liveAgo`, `registerSW`.

`ui.js` API behavior:

- `apiFetch(path, { method, query, body, signal })` returns `{ data, ms, status }`; throws `ApiError` with `code = data.code || data.error`, `status`, `retryAfter`, `data`.
- It sends `credentials: 'same-origin'`, `cache: 'no-store'`, `accept: application/json`.
- It automatically adds `email` query param from `localStorage` key `rs_email` to every `/api/*` request when missing.
- It adds `email` to POST bodies for `/api/leads/status`, `/api/leads/bulk`, `/api/auth/device/approve`.
- It updates `x-app-brand` brand name from response header.
- It reports latency to `heartbeat` and pings `/api/health` every 30 seconds when visible.
- `RS.sniper.labels` exact labels: `BURNING_AD_SPEND: 'AD BURN'`, `RICH_NO_WEBSITE: 'RICH NO SITE'`, `DIRECT_MOBILE: 'DIRECT MOBILE'`, `RECEPTION: 'RECEPTION'`.
- `RS.sniper.tags(L)` reads stored tags from `sniper_tags`, `sniper_tag`, `sniper_codes`, `sniper_tags_json`, `tags`; falls back to deriving the four codes from `defect_flags_json`, `phone_type`, `primary_channel`, `reception_number`, `website`, `rating`, `reviews_count`.
- `RS.paymentRails(container, cfg, activeName)` renders `cfg.payment_instructions` and the selected rail; copy button copies `rail.account`; unconfigured rail shows `Live number via support@rentasweep.com` and disabled `Unavailable` button.
- `RS.priceOf(cfg, plan, fallback)` reads `cfg.prices[plan]` and strips non-numeric characters.
- `RS.flag(cfg, name)` reads `cfg.feature_flags[name]` and treats `false`, `"false"`, `0` as false.

### 5.1 `index.html` (`/`)

Purpose: public landing page with live audit sandbox, sample dossiers, CLI install rail, and pricing. No auth required.

Features and state:

- Header/nav links to `/#audit`, `/#cli`, `/#pricing`, `/docs`, `/workspace`, `/login`, `/signup`.
- Audit form `#audit-form`:
  - `#a-url` URL input.
  - `#a-market` custom picker with filter and `allowCustom: true`; value format `country|city`; label `City (Country)`; hint region. Default value `US|Austin, TX`; placeholder `Choose or type any city`.
  - Hidden `#a-city` mirrors selected city.
  - `#a-niche-pick` custom picker with filter and `allowCustom: true`; options are 65 niches with hints `01 GOD`, `02 B2B`, `03 LOCAL`; placeholder `Pick or type any niche`.
  - Hidden `#a-niche`.
  - Six quick niche chips `#niche-chips`: `Medical Offices`, `Roofing & HVAC`, `Law Firms`, `Med Spas`, `Auto Detailing`, `B2B Logistics`.
  - `#run-audit` button label `Run Live Audit`; loading label `Scanning...`; done label `Audit Complete` for 1.6s.
  - `#audit-status` live status text; `#url-error`; `#audit-error`.
- On submit: `normalizeUrl` adds `https://` if no scheme, rejects non-http/https, credentials, or host without dot; then `RS.apiFetch('/api/sandbox', { method: 'POST', body: { url, niche, country, city } })`.
- Live result renders `#dossier` with `#dossier-pill` (`LIVE SCAN`), `#dossier-note`, friction score, tags (`PRIMARY: <channel>`, capability tier, up to 4 tech stack items), `#leak-summary`, `#defect-list`, and `#audit-extra`.
- Sample switcher `#sample-tabs` with three tabs: `Apex Commercial HVAC` (`apex`), `Manchester HVAC` (`manchester`), `Toronto Law Chambers` (`toronto`). Keyboard ArrowLeft/ArrowRight cycles tabs. Sample pill `SAMPLE PREVIEW`; note `Enter any URL to run a live scan.`
- CLI install rail `#os-tabs` with `macOS / Linux / Termux` (`unix`) and `Windows (PowerShell)` (`win`):
  - Unix command: `curl -fsSL https://rentasweep.re-edge.workers.dev/install.sh | sh`
  - Windows command: `irm https://rentasweep.re-edge.workers.dev/install.ps1 | iex`
  - Copy buttons `#copy-unix`, `#copy-win`.
- Pricing section `#pricing` with `FREE` `$0`, `PRO` `$29/mo`, `AGENCY` `$79/mo`; `RS.config()` updates `[data-price]` nodes via `RS.priceOf`.
- On load: `RS.config()` for prices; `showSample('apex')`; no auth check.

Market data structure `MARKET_ROWS` (46 rows, format `region|countryCode|city|country`):

```text
NA|US|Austin, TX|United States
NA|US|Miami, FL|United States
NA|US|New York, NY|United States
NA|US|Los Angeles, CA|United States
NA|US|Dallas, TX|United States
NA|US|Chicago, IL|United States
NA|US|Houston, TX|United States
NA|US|Phoenix, AZ|United States
NA|US|Seattle, WA|United States
NA|US|Denver, CO|United States
NA|US|Atlanta, GA|United States
NA|CA|Toronto|Canada
NA|CA|Vancouver|Canada
EMEA|GB|London|United Kingdom
EMEA|GB|Manchester|United Kingdom
EMEA|GB|Birmingham|United Kingdom
EMEA|AE|Dubai|United Arab Emirates
EMEA|AE|Abu Dhabi|United Arab Emirates
EMEA|SA|Riyadh|Saudi Arabia
EMEA|SA|Jeddah|Saudi Arabia
EMEA|QA|Doha|Qatar
EMEA|DE|Berlin|Germany
EMEA|DE|Munich|Germany
EMEA|CH|Zurich|Switzerland
EMEA|NL|Amsterdam|Netherlands
EMEA|IE|Dublin|Ireland
EMEA|ZA|Johannesburg|South Africa
APAC|AU|Sydney|Australia
APAC|AU|Melbourne|Australia
APAC|NZ|Auckland|New Zealand
APAC|SG|Singapore|Central
APAC|PH|Clark / Pampanga|Philippines
APAC|PH|Makati / Manila|Philippines
APAC|PH|Cebu City|Philippines
APAC|BD|Dhaka - Gulshan / Banani|Bangladesh
APAC|BD|Dhaka - Uttara / Dhanmondi|Bangladesh
APAC|BD|Chattogram|Bangladesh
APAC|IN|Bengaluru|India
APAC|IN|Mumbai|India
APAC|IN|Delhi NCR|India
APAC|MY|Kuala Lumpur|Malaysia
APAC|JP|Tokyo|Japan
APAC|KR|Seoul|South Korea
LATAM|BR|Sao Paulo|Brazil
LATAM|MX|Mexico City|Mexico
```

Niche data structure `NICHE_GROUPS` (3 groups, 16 + 20 + 29 = 65 niches):

```text
01 GOD (16):
Implant & Cosmetic Dentistry
Hair Transplant & Trichology
Aesthetic Dermatology & Laser
Plastic & Reconstructive Surgery
IVF & Fertility Centers
Corporate Law & M&A Chambers
Personal Injury & Litigation Law
Luxury Interior Design-Build
Custom Home Builders & Architects
Commercial Roofing & Restoration
Solar & Commercial Energy EPC
Automotive PPF & Ceramic Studios
Exotic & Luxury Auto Dealerships
B2B SaaS & Enterprise Software
Industrial Equipment & Manufacturing
Commercial Real Estate Brokerage

02 B2B (20):
Multi-Location HVAC & Cooling
Commercial & Emergency Plumbing
Electrical & Solar Contractors
Orthopedic & Sports Rehab
Private Diagnostic & Imaging Centers
Psychiatry & Mental Health Clinics
Veterinary Specialty Hospitals
Residential Real Estate Developers
Property Management & HOA Firms
RMG & Export Buying Houses
B2B Freight & Supply Chain Logistics
Accounting, Audit & CPA Firms
Wealth Management & Financial Advisory
Cybersecurity & Managed IT (MSP)
Commercial Cleaning & Facility Ops
Private Aviation & Yacht Charter
Commercial Security & Fire Systems
Heavy Machinery & Crane Rental
Architecture & Structural Engineering
Medical Device Distributors

03 LOCAL (29):
General Family Dental
Orthodontics & Clear Aligners
Med Spa & Laser Hair Removal
Chiropractic & Physical Therapy
Optometry & LASIK Centers
Auto Repair & Collision Centers
Mobile Auto Detailing
Boutique Fitness, Pilates & CrossFit
Martial Arts & Combat Gyms
Private Schools & IELTS Academies
Study Abroad & Visa Consultancies
Wedding & Luxury Event Venues
Fine Dining & Hospitality Groups
Boutique Hotels & Resorts
Landscaping & Pool Construction
Pest Control & Home Inspection
Moving & Storage Companies
E-Commerce & D2C Brands
Commercial Printing & Signage
B2B Staffing & Recruitment
Insurance Agencies & Brokers
Mortgage & Lending Brokers
Home Remodeling & Kitchen/Bath
Window & Door Replacement
Garage Door Repair & Install
Water Damage & Mold Remediation
Tree Service & Arborists
Catering & Corporate Events
Coworking & Serviced Offices
```

UX friction / missing features:

- No CLI command builder; only static install one-liners.
- No discovery key helper or explanation of Free Mode vs SerpApi on the landing page.
- Audit result is not persisted to `rs_pending_lead` in the current script, although `signup.html` reads `rs_pending_lead`.
- No direct link from audit result to signup with the audited domain.
- Market picker is a flat 46-city list; no country-first grouping or search by country code.
- Niche picker is 65 options with only group hints; no category filter.
- Pricing cards show static feature copy; no comparison table or plan quota detail from `/api/config`.
- Landing page AGENCY copy says `280 GOD-TIER` while backend `godLimit` for AGENCY is `200`.

### 5.2 `workspace.html` (`/workspace`)

Purpose: authenticated lead workspace, CRM, DNC, CLI device approval, agency/branches, billing. Auth: session cookie + `?email=`; `ui.js` adds email automatically. If session missing/expired/rotated, `openVault(err)` opens `#vault` dialog for inline email + 6-digit OTP sign-in; `#vault-login` links to `/login`.

On load / boot:

- `RS.config()` loads config into `state.cfg`.
- `RS.auth.me()` loads `state.me`; on success `showApp()`, `renderMe()`, `loadLeads({ reset: false })`.
- If `?magic=` present, `RS.auth.verify({ magic })` then hydrate.
- `RS.pullToRefresh` and `RS.autoSync` every 45 seconds call `refreshAll(true)` when unlocked.
- `refreshAll` calls `RS.auth.me()` and `loadLeads`.
- `loadLeads` calls `GET /api/leads` with `limit=25`, `offset`, `zone`, `status`, `q`; `PAGE = 25`, `MAX_BULK = 100`.
- Filters persisted in `localStorage`/`sessionStorage` key `rs_ws_filters`: `tab`, `status`, `q`, `channel`, `sort`, `zone`.
- Current `state.f.channel` and `state.f.sort` are client-side only and not sent to `GET /api/leads`; the v1.1.0 backend accepts server-side `channel`, `hot_view` and `sort` params, ready for the new frontend.
- `scheduleMe` calls `RS.auth.me()` 800ms after status changes to refresh stats/quota/pending.

Top KPIs and controls:

- Plan tag `#plan-tag`, `#who`, `#signout`, `#refresh-all`, `#pending` upgrade button, `#upgrade-top`.
- Quota meter `#q-text`, `#q-fill`, `#q-reset`; GOD-TIER meter `#st-god`, `#g-text`, `#g-fill`; follow-ups `#st-follow`, proof views today `#st-views`.
- `renderStats`, `renderQuota`, `renderTerritory`, `renderPending`, `fillBilling`.

Tabs `#tool-tabs` (`data-tabs`):

- `Leads` (`leads`)
- `DNC` (`dnc`)
- `CLI & Devices` (`cli`)
- `Agency & Branches` (`agency`)
- `Billing` (`billing`)

Leads view `#leads`:

- Sniper filter tabs `#sniper-tabs`: `All`, `AD BURN` (`BURNING_AD_SPEND`), `RICH NO SITE` (`RICH_NO_WEBSITE`), `DIRECT MOBILE` (`DIRECT_MOBILE`), `RECEPTION` (`RECEPTION`), `Follow-Up Due` (`followup`). Counts in `[data-count]`.
- Search `#f-q` debounced 350ms; territory picker `#p-territory`; status picker `#p-status`; channel picker `#p-channel`; sort picker `#p-sort`.
- Buttons: `Focus Mode` `#open-focus`, `CSV` `#export-csv`, `JSON` `#export-json`, `Shortcuts ?` opens `#help-dialog`.
- Lead ledger `#lead-list` with columns Business, Channels, Friction, Proof views, Status, Actions. Rows support checkbox selection, status picker, proof link, outreach CTA, expand/fact sheet.
- Pagination `#pager-text`, `#pg-prev`, `#pg-next`; uses `state.total` from `GET /api/leads` `total` (which is `monthly_used`).
- Bulk dock `#dock`: `#sel-count`, `#p-bulk` status picker, `#bulk-apply` (`POST /api/leads/bulk` with `ids`, `status`), `#bulk-suppress` (`POST /api/leads/bulk` with `ids`, `status = SUPPRESS_STATUS`, `suppress: [{domain, website, phone}]`), `#bulk-clear`.
- Row status save: `POST /api/leads/status` with `{ id, proof_id, place_hash, status?, note?, deal_value?, deal_currency? }`; optimistic update and rollback on error.
- Fact sheet dialog `#sheet`: summary, score breakdown, defects, outreach channels, pipeline status/note/deal value/currency, reception gatekeeper script, proof card link, pitch compiler.
- Pitch compiler: `POST /api/leads/pitch` with `{ id, business_name, language }`; languages `english`, `banglish`, `taglish`; shows initial pitch, Day 3 follow-up, cold email, copy buttons.
- Focus Mode dialog `#focus`: queue of unlocked leads in current view; `#focus-count`, `#focus-body`, `#focus-skip`, `#focus-next`, `#focus-sheet`; shows badges, leak summary, defects, primary CTA, alternate channel CTAs, gatekeeper script for `call`, pitch language pills and copy pitch; `Next` auto-sets `Pitched` if engaged and status is `New`.
- Export: `exportRows` maps current page unlocked leads to CSV/JSON columns `id`, `business_name`, `niche`, `zone`, `country`, `primary_channel`, `channels`, `sniper_tags`, `phone`, `email`, `website`, `friction_score`, `defects`, `status`, `proof_views`, `last_viewed_at`, `deal_value`, `deal_currency`, `notes`; downloads `rentasweep-leads.csv` or `rentasweep-leads.json`. Only current page, not all pages.
- Keyboard shortcuts: `/` focus search, `?` help, `j`/`k` move cursor or focus step, `w` open primary channel, `c` copy pitch, `f` open fact sheet. Ignored while typing or when another dialog is open.
- Palette commands registered: `ws.focus`, `ws.refresh`, `ws.csv`, `ws.json`, `ws.dnc`, `ws.agency`, `ws.cli`, `ws.branches`, `ws.upgrade`, `ws.help`, `ws.logout`.
- Thumb bar `#thumb`: `Leads`, `Focus`, `CLI`, `DNC`, `Export`.

DNC view `#tool-dnc`:

- Form `#dnc-form`: `#d-domain`, `#d-phone`, reason pills `#p-reason` with `DNC_REASONS = ['Asked not to be contacted', 'Wrong number', 'Competitor', 'Other']`; `#d-other-wrap` / `#d-other` shown for `Other`; `#dnc-submit`; `#dnc-field-error`; `#dnc-error`.
- Submit: `POST /api/dnc` with `{ reason, domain?, phone?, branch_id? }`; `branch_id` from `state.me.branch_id` when present.
- List `#dnc-body` latest 200 entries; `#refresh-dnc` calls `GET /api/dnc`; columns Domain, Phone, Reason, Added.

CLI & Devices view `#tool-cli`:

- Quick install command `#cli-cmd` and copy `#cli-cmd-copy`; text is generated from `PROD_ORIGIN` or current origin.
- Form `#cli-form`: `#cli-code` input normalized uppercase, max 12, placeholder `RS-1234`; validation `/^RS-[A-Z0-9]{3,8}$/`; `#cli-submit` calls `POST /api/auth/device/approve` with `{ user_code }`; on success refreshes `RS.auth.me()` and device list.
- Pair banner `#pair-banner` with `#pair-code`, `#pair-approve`, `#pair-dismiss`; `openCliPairing()` reads `state.pendingCode`, selects `cli` tab, fills code, focuses `#pair-approve` or `#cli-submit`, removes `?code=` from URL.
- Active devices `#device-list` from `state.me.devices`; `#signout` link to `/logout`.

Agency & Branches view `#tool-agency`:

- Branch split ledger `#branch-body`; `#refresh-branches` calls `GET /api/branches/summary`.
- Mint branch form `#mint-form`: `#b-name`, `#b-region`, `#b-split`, `#b-chan` checkboxes for channels, `#b-cap`, `#b-brand`, `#b-contact`, `#b-book`; `#mint-submit` calls `POST /api/branches/mint`; success reloads branches.
- Invite member form `#member-form`: branch picker `#p-branch`, `#m-email`, role pills `#p-role` (`rep`, `branch_lead`), `#member-submit` calls `POST /api/branches/members`; shows `#member-cred` with `#cred-otp`, `#cred-magic`, copy buttons, expiry countdown.
- Agency profile form `#agency-form`: `#a-agency`, `#a-contact`, `#a-book`, `#a-hook` (disabled unless AGENCY/OWNER), `#agency-submit` calls `POST /api/agency/profile`; `#rotate-key` calls `POST /api/agency/profile` with `rotate_api_key: true` and opens `#key-dialog` with `#key-value`, `#key-copy`.
- Referral panel: `#ref-code`, `#ref-copy`, `#ref-count`, `#ref-credits`; `GET /api/referrals`.
- Branch section hidden for non-managers (`OWNER`, `AGENCY`, or role `owner`).

Billing view `#view-billing`:

- `#bill-plan`, `#bill-quota`, `#open-upgrade`, `#bill-pending`.
- Upgrade dialog `#upgrade-dialog`: plan pills `#p-plan`, method pills `#p-method`, note `#up-plan-note`, payment rails `#up-pay`, transaction input `#u-txn`, `#upgrade-submit`, `#upgrade-error`, `#u-field-error`.
- Plans offered: FREE -> `PRO`, `AGENCY`; PRO -> `AGENCY`; AGENCY/OWNER -> none (`You are on the top plan already.`).
- Submit: `POST /api/upgrades/request` with `{ email, plan, method, transaction_id }`; stores pending in `localStorage` key `rs_pending_upgrade`; no server payment-status fetch.
- `PLAN_NOTE`: PRO `1,500 leads and 30 GOD-TIER unlocks per month.`; AGENCY `Unlimited leads, 200 GOD-TIER unlocks per month, branches and webhooks.`

UX friction / missing features:

- No CLI command builder for `sweep`, `sync`, `leads`, `dnc`, `export`; only install command.
- No discovery key helper or Free Mode vs SerpApi explanation.
- No UI for owner hunt, webhook push, score-and-filter, or payment submit.
- No server-side payment status or upgrade request history; pending upgrade is local-only.
- Export is current page only; no full-export or column picker.
- `total` from API is monthly usage, so pager and "shown of total" can be wrong.
- Current frontend keeps channel and sort filters client-side; v1.1.0 API accepts `channel`, `hot_view` and `sort`.
- Current frontend has no lead delete, self-service profile edit, device revoke, export or upgrade history calls; v1.1.0 backend provides `POST /api/leads/delete`, `POST /api/auth/profile`, `POST /api/auth/device/revoke`, `GET /api/leads/export` and `GET /api/upgrades/mine`. Email change and subscription cancel remain unavailable.
- No proof-card list view; proof link is per lead.
- No bulk note/deal-value edit; bulk only status/suppress.
- No saved views or segment builder beyond local filters.
- No mobile-specific command rail for CLI pairing beyond copy install command.

### 5.3 `login.html` (`/login`)

Purpose: sign in with email + 6-digit OTP. Auth: public; if already signed in, shows signed-in notice.

Features:

- Form `#login-form`: `#email`, OTP widget `#otp` (6 digits, auto-submit on complete), `#go` button `Sign In`, `#field-error`, `#err`.
- `safeNext` only allows same-origin paths starting with `/` and not `//` or backslash; default `/workspace`.
- Email prefill from `?email=` or `RS.session.getEmail()`.
- Submit calls `RS.auth.verify({ email, code })` -> `POST /api/auth/verify`; on success stores email and redirects to `next` after 650ms (or immediately with reduced motion).
- On `INVALID_CODE`, `SESSION_EXPIRED`, `SESSION_MISSING`: clears OTP and marks invalid.
- On load, if `RS.session.getEmail()`, calls `RS.auth.me()`; if valid shows `#signed` with `#signed-text` and `#signed-go` link to `next`.
- Enter in email moves focus to OTP.
- No resend-code button, no magic-link request form, no password.

### 5.4 `signup.html` (`/signup`)

Purpose: public free signup and paid access request. Auth: public.

Features:

- Reads `?ref=` (3-32 chars `[A-Za-z0-9_-]`) and stores in `localStorage` key `rs_ref`; shows `#ref-badge` text `Referral <ref> // +50 bonus leads`. Referral is not sent to `/api/auth/signup`.
- Reads `localStorage` key `rs_pending_lead`; if present shows `#lead-note` with saved audit domain/score.
- Free signup box `#free-signup`: `#free-email`, `#free-create` button `Create Free Workspace`, `#free-note`, `#free-create` calls `POST /api/auth/signup` with `{ email, name: '' }`; existing account shows message; new account stores email and redirects to `d.redirect || '/workspace'`.
- Paid request form `#signup-form`: plan pills `#plan-pills` (`FREE`, `PRO`, `AGENCY`; default `PRO` or `?plan=`), method pills `#method-pills` (rails from `/api/config`, default `bKash`, `Nagad`, `USDT`, `Payoneer`), `#pay` payment rails block, `#plan-detail`, `#paid`, `#pay-steps` (`#ps1`, `#ps2`, `#ps3`), `#email`, `#txn`, `#go` button `Send Access Request`, `#field-error`, `#err`.
- `RS.config()` loads config; `PUBLIC_SIGNUP_ENABLED` false hides free box and shows `#closed` / `#closed-paths`.
- Paid submit validates email and transaction ID length >= 4; calls `POST /api/upgrades/request` with `{ email, plan, method, transaction_id }`; stores `rs_pending_upgrade`; shows `#receipt` with `#rc-email`, `#rc-plan`, `#rc-plan-text`, `#rc-method`, `#rc-trx`; hides `#submit-row`; starts resend cooldown; `#receipt-reset` resets form.
- FREE plan submit redirects to `/#cli`.
- No magic-link request button; no resend code; no referral field sent to backend.

### 5.5 `verify.html` (`/verify`)

Purpose: magic-link verification and OTP fallback. Auth: public.

Features:

- Reads `magic` or `token` from query; removes it from URL with `history.replaceState`.
- Step nodes `#steps` show states: token found, verifying, opening.
- If token present: `RS.auth.verify({ magic })` -> `POST /api/auth/verify`; on success `RS.auth.me()` then shows `#done-actions`, `#continue` link to `next`, redirects after 1800ms.
- If no token: shows `#verify-h` `No magic link found`, opens `#fallback`.
- Fallback form: `#email`, OTP widget `#otp`, `#go` button `Verify Code`, `#field-error`, `#err`; calls `RS.auth.verify({ email, code })`.
- `safeNext` same-origin path guard; default `/workspace`.
- Errors show `RS.showError` with retry for network magic verification.
- No resend code or request-new-link action.

### 5.6 `logout.html` (`/logout`)

Purpose: sign out and clear local session. Auth: public.

Features:

- On load calls `POST /api/auth/logout` with `{}`; clears local email via `RS.session.clear()`; clears local storage keys (`clearLocal`).
- Shows `#status`, `#result`, `#r-local`, `#r-server`, `#devices`, `#actions`.
- If server logout fails, still clears local session and shows result.
- Links to `/login` and `/workspace`.

### 5.7 `device.html` (`/device` and `/workspace/device`)

Purpose: approve a CLI device code. Auth: public; uses session cookie if present, otherwise email field.

Features:

- Reads `?code=` and normalizes to `RS-XXXX`; `#code` input, `#code-readout`, `#device-form`, `#approve` button `Approve Device`, `#deny` button `Deny`.
- Step indicator `#steps` with `#step1-state`, `#step2-state`, `#step3-state`.
- If `RS.session.getEmail()` exists: calls `RS.auth.me()`; on success `showSession` shows `#session-box` with `#s-email`, `#s-plan`, `#devices-box` / `#devices`; hides `#email-field`.
- If no session: `needLogin` shows `#need-login`, `#email-field` / `#email`, `#login-link` to `/login?next=/device?code=...`.
- Submit validates code `/^RS-[A-Z0-9]{3,8}$/` and email if not signed in; calls `POST /api/auth/device/approve` with `{ user_code }` plus `email` if not signed in.
- On success: stores email, marks paired, shows `#result` `"<code> approved. Return to your terminal, it picks this up on its own."`, shows `#paired-actions`; refreshes device list if signed in.
- On error: marks step fail; `INVALID_CODE`, `CODE_EXPIRED`, `NOT_FOUND` show `Expired or invalid`; session errors call `needLogin`.
- `Deny` opens `RS.confirmDialog` with title `Discard this code`, body about terminal waiting up to 15 minutes, confirm labels `Discard code` / `Press again to discard`; clears code and URL query.
- No direct link to workspace CLI tab; no auto-refresh of device list.

### 5.8 `hq.html` (`/hq`)

Purpose: owner/admin triage console. Auth: `x-admin-secret` header; secret entered in `#connect-form` and kept in memory only; `#lock-btn` clears it.

Features:

- Connect form `#connect-form`: `#secret` password input, `#secret-toggle` show/hide, `#connect-btn` `Connect`, `#conn-state` `CONNECTED`/`DISCONNECTED`, `#connect-error`.
- On connect: `loadOverview(true)` calls `GET /api/admin/overview`; on success selects `upgrades` tab, loads upgrades, renders payments.
- `#refresh-overview` refreshes overview, upgrades, branches.
- KPI cards `#kpis`: users, leads, devices, pending_payments, pending_upgrades; `#updated` live ago.
- Tabs `#hq-tabs`: `Upgrade Requests` (`hq-tab-upgrades`), `Manual Payments` (`hq-tab-payments`), `Provision & Keys` (`hq-tab-provision`).
- Upgrade requests `#up-list`: `GET /api/admin/upgrade-requests`; cards show email, plan, method, transaction ID with copy, submitted time; Approve/Reject inline confirm; calls `/api/admin/upgrade-requests/approve` or `/reject` with `{ id }`; `#refresh-upgrades`.
- Manual payments `#pay-list`: uses `overviewData.queue`; cards show email, plan, amount, transaction ID, submitted time; Approve/Reject calls `/api/admin/payments/approve` or `/reject` with `{ id }`; `#refresh-payments`.
- Provision `#provision`: `#p-email`, `#p-plan` pills (`FREE`, `PRO`, `AGENCY`), `#p-dev` max devices 1..50, `#p-submit` calls `POST /api/admin/users/provision`; shows `#p-cred` with `#p-otp`, `#p-magic`, copy buttons, expiry countdown.
- Keys & accounts: `#k-email`, `#k-plan` pills, `#k-mint` calls `/api/admin/keys/mint`; `#k-revoke` calls `/api/admin/keys/revoke`; shows `#k-cred` / `#k-value` / `#k-copy` / `#k-result`.
- Account controls: `#i-rotate` -> `/api/admin/users/rotate-sessions`; `#i-suspend` -> `/api/admin/users/suspend`; `#i-reset` -> `/api/admin/devices/reset`; `#i-kick` -> `/api/admin/devices/kick` with `#i-hash` and optional `#i-devid`; result in `#i-result`.
- Discord broadcast `#bc-form`: `#bc-text` max 2000 chars, `#bc-count`, `#bc-submit` calls `POST /api/admin/broadcast` with `{ message }`.
- Country pack uploader `#packs-form`: `#pk-file` (max 5 MB) or `#pk-text` JSON; accepts array or `{ packs: [...] }`; `#pk-info`; `#pk-submit` calls `POST /api/admin/packs` with `{ packs }`; result `#pk-result`.
- Global branch summary `#branches`: `#br-body`, `#refresh-branches`; uses `adminFetch('/api/branches/summary')` when secret set, else `RS.api.get('/api/branches/summary')`.
- No UI for `/api/admin/users/kick-device`, `/api/admin/users/rotate`, `/api/admin/upgrades/resolve`, `/api/admin/qa/cleanup`, or `/api/admin` alias.
- No UI for `users/provision` plan `OWNER`; pills only `FREE`, `PRO`, `AGENCY`.
- No UI for `packs` delete or list; upload only.
- No UI for `payments` note or `upgrade_requests` note/contact handle beyond display.

### 5.9 `docs.html` (`/docs`)

Purpose: static CLI and outreach manual. Auth: public.

Sections: `Quick start`, `Install` (`macOS, Termux and Linux`, `Windows PowerShell`), `Pair a device`, `Run a sweep`, `Discovery sources`, `Sync and quota`, `Do Not Contact`, `Proof Cards`, `Outreach workflow`, `Command reference`, `Troubleshooting`.

Features: copy buttons for install commands; anchor navigation `#start`, `#install`, `#pair`, `#sweep`, `#discovery`, `#sync`, `#dnc`, `#proof`, `#outreach`, `#reference`, `#trouble`; no API calls.

UX friction: static command reference, no interactive command builder; no copy buttons for every command; no live config values.

### 5.10 `changelog.html` (`/changelog`)

Purpose: static release notes. Auth: public.

Entries: `Dual-Polarity Design System December 2026`, `Proof Cards December 2026`, `Worldwide Phone Waterfall December 2026`, `v1.0.0 | Initial Public Release December 2026`. No API calls.

### 5.11 `status.html` (`/status`)

Purpose: public edge status checks. Auth: public.

Features:

- Rows for `link`, `health`, `config`, `sandbox`; `#checked` live ago; `#summary`; `#refresh` `Run checks`; `#err`.
- On load and on `online` event runs `probe` for `/api/health`, `/api/config`, `/api/sandbox`.
- States: `up`, `slow` (>= 800ms), `down`, `limited` for `RATE_LIMITED` / `HTTP_429` / `e.status === 429`.
- Offline: marks all down with `no network`.
- `RS.pullToRefresh` triggers run.
- No auto-refresh timer; no incident history.

### 5.12 `privacy.html` (`/privacy`)

Purpose: static privacy policy. Auth: public.

Sections: `What this service does`, `What we store` (`Account data`, `Lead data`, `On your device`), `How we use it`, `Who sees it`, `Do Not Contact and business opt out`, `Keeping and deleting data`, `Security`, `Changes`. Contains `support@rentasweep.com`. No API calls.

### 5.13 `terms.html` (`/terms`)

Purpose: static terms of service. Auth: public.

Sections: `The service`, `Accounts and access`, `Plans and manual subscriptions`, `Refund policy`, `Acceptable use`, `Your data`, `Suspension and ending`, `Warranty and liability`, `Changes to these terms`. Contains `support@rentasweep.com`, `Refund policy`, `14 days`, `7 days`, `10 business days`. No API calls.

### 5.14 `404.html` (`/404` and unknown routes)

Purpose: branded not found page. Auth: public.

Features: `#edge-state`, `#err`, `#retry` `Retry`; on load probes `/api/health`; Retry probes `/api/health`, shows toast, reloads after 700ms; links to product/resources/legal. No auth.

### 5.15 `500.html` (`/500`)

Purpose: branded server error page. Auth: public.

Features: same probe/retry behavior as `404.html`; `#edge-state`, `#err`, `#retry`; probes `/api/health`; Retry reloads after success.

### 5.16 `offline.html` (`/offline`)

Purpose: offline fallback page. Auth: public.

Features: `#edge-state` shows `no network` or `network up, edge unchecked`; `#retry` calls `/api/health`; on success reloads; listens to `online` and `offline` events; `#err`.

### 5.17 Cross-page UX friction summary

- No CLI command builder in `/workspace`; users must memorize `sweep`, `sync`, `leads`, `dnc`, `export` flags.
- No discovery key helper; Free Mode vs SerpApi choice is only in docs/CLI.
- No UI for owner hunt, webhook push, score-and-filter, payment submit, or several admin actions.
- Referral code captured on signup is not sent to `/api/auth/signup`.
- Pending upgrade is stored only in `localStorage`; no server status endpoint.
- Export is current page only; no full export.
- `GET /api/leads` `total` is monthly usage, not filtered count.
- `daily_stats.demos_today` counts `Demo Sent` only; `replied_today` counts all `Replied`.
- Landing page AGENCY GOD-TIER copy says `280`, backend cap is `200`.
- No self-service device revoke, profile edit, email change, lead delete, or subscription cancel.
- No resend OTP or request magic link UI on login/verify/signup.
- No proof-card list or share analytics UI beyond per-lead view count.
- No admin UI for `OWNER` provisioning, pack deletion, or QA cleanup.

---

## 6. FRONTEND TEST & AUDIT CONSTRAINTS

### 6.1 `tests/test_worker.mjs`

This file imports `__test` from `worker.js` and tests pure logic. It does not inspect HTML, element IDs, routes, headers, or `ui.js`.

Checks:

- `redaction strips identity and buckets followers`: `redactLead` clears `name`, `phone`, `email`, `fb_url`, `instagram_url`, `address`, `website`, `site_url`, `place_id`; sets `locked: true`; deletes `followers`; sets `follower_bucket: "12K+ Followers"`; teaser matches `^\[LOCKED GOD-TIER\] High-Ticket Specialist in Banani \| 12K\+ Followers \| 3 Verified Conversion Leaks$`; singular/plural leak text.
- `follower buckets never expose the raw count`: `999 -> Under 1K Followers`, `1500 -> 1K+ Followers`, `12400 -> 12K+ Followers`, `2400000 -> 2M+ Followers`, `0 -> Follower count hidden`.
- `friction score is factual and caps at 100`: no site -> 100; clean site -> 0; worst case -> 100 and 7 defects.
- `scored lead never contains an invented revenue figure`: `est_monthly_leak` and `est_monthly_leak_text` undefined; `friction_score` number; `leak_summary` matches `/No website/`; `score` 0..100.
- `capability tier uses evidence`: `Dhaka Dental Implant Studio -> High-Ticket Specialist`; `Smile Group` with `branch_count: 4 -> Multi-Branch Chain`.
- `canary coordinates move only the 5th decimal`: regex `@23\.79\d{3},90\.40\d{3},15z`; deterministic; differs from input.
- `quota rules match the pricing page`: FREE 15, PRO 1500, AGENCY -1, OWNER -1; `normalPlan("pro") -> PRO`; `normalPlan("nonsense") -> FREE`.
- `HMAC canonical JSON matches Python hmac-sha256`: exact canonical string and HMAC hex.
- `request signature excludes the signature field`: `unsignedBody` removes `signature`, keeps other fields, does not mutate original.

### 6.2 `tests/test_worker_e2e.mjs`

This file drives the Worker `fetch` handler with SQLite D1 and inspects HTML, routes, headers, and frontend source. Locked assertions:

#### Session and devices

- Unsigned `POST /api/session` -> 401; body `error === "request signature required"`.
- Signed session -> 200; `ok === true`; new email plan `FREE`; `latest_version === "1.0.0"`; `quota.limit === 15`; `unlocked_packs.length === 1`; canary shifts 5th decimal and matches `/^@23\.79\d{3},90\.40\d{3},15z$/`; response signature verifies with `hmacHex(SECRET, canonical(payload))`.
- Nonce replay: first use 200; second 401 with `/replay/` in `error`.
- Stale timestamp -> 401.
- Second device allowed 200; third device blocked 403 with `/Device limit/` in `error`; device hash cannot join second account -> 403.

#### Score, redact, quota

- `POST /api/score-and-filter` accepted 200; Track B lead unlocked 1; Track C GOD lead locked 1; locked row has empty `name` or `business_name`, empty `phone`, no `fb_url`/`instagram_url`; teaser starts `[LOCKED GOD-TIER]`; teaser contains `12K+ Followers`; `followers === undefined`; `friction_score === 100`.
- FREE unlocks exactly 15 of 16; 16th redacted; `daily_used === 15`.
- PRO unlocks all 16; `plan === "PRO"`.

#### Leads

- Unsigned `/api/leads/sync` -> 401.
- Signed sync -> 200; `synced === 2`.
- Unsigned `GET /api/leads?email=...` -> 401.
- Signed `GET /api/leads` -> 200; `ok === true`; `leads.length === 2`; listed row has numeric `friction_score`; no `est_monthly_leak`.
- Tampered signed query (`limit=10` -> `limit=200`) -> 401.
- Signed list for unknown email -> 403.

#### Payments and admin

- `POST /api/payments/submit` -> 200, `status === "PENDING"`; duplicate TRX -> 409.
- `/api/admin/overview` without secret -> 403; wrong secret -> 403; correct secret -> 200, `ok === true`, `pending_payments === 1`, `queue[0].trx_id === "TRX123456"`.
- `/api/admin/payments/approve` -> 200, `license_key` matches `/^RG7-/`, `plan === "AGENCY"`; D1 stores plan and key.
- `/api/admin/devices/reset` -> 200, `removed === 2`.
- `/api/admin/keys/revoke` -> 200; D1 plan `FREE`, `license_key === null`.

#### Webhook and packs

- LemonSqueezy webhook with valid `x-signature` -> 200, `plan === "PRO"`, `license_key` matches `/^RG7-/`; bad signature -> 401.
- `/api/admin/packs` with 2-zone pack -> 200, `zones === 2`; D1 `country_packs` count 2.

#### Sandbox, installers, health, preflight

- `GET /api/sandbox?niche=dental&city=Dhaka` -> 200, `ok === true`, `sample === true`, `teasers.length === 2`, teaser starts `[LOCKED `.
- `/install.sh` -> 200, body includes `RentaSweep`; includes `RENTAGONE/rentasweep-releases`; does not include banned old brand; includes `Darwin`, `python3`, `.rentasweep/venv`, `.local/bin/rentasweep`; does not include `apt-get` or ` pkg `; includes `pbcopy` and `open `; includes `1.0.0`.
- `/install.ps1` -> 200, body includes `rentasweep.exe`; includes `RENTAGONE/rentasweep-releases`; no banned old brand.
- `/api/health` -> 200, `version === "1.0.0"`.
- `OPTIONS /api/session` with `origin` -> 204.

#### Country router

- `channelsForCountry("PH")[0] === "messenger"`, `BD -> whatsapp`, `US -> sms`, `JP -> line`, `VN -> zalo`, `ZZ -> whatsapp`.
- `extractChannelLinks` extracts `m.me` messenger and `viber://` links.
- `normalizedDomain("https://www.Smile.example/path") === "smile.example"`.

#### Branches, isolation, DNC, proof

- Owner provision 200; branch mint 200 with `branch_id > 0`; PH branch default channel first `messenger`.
- Branch member mint 200 with 6-digit `otp_code`; D1 `branch_id` and `role` set.
- DNC add 200; sync skips DNC domain (`skipped_dnc === 1`); DNC lead not stored.
- GOD-TIER flag stored; member lead routed to PH channel first `messenger`.
- Member `GET /api/leads` scoped to branch.
- Pitch 200; `initial_pitch` string length > 10; `day3_followup` and `cold_email` strings; `footer` includes `RentaSweep`.
- Bulk status update 200; D1 `pipeline_status === "Pitched"` and `pitched_at` set.
- Proof card `/p/<proof_id>` -> 200, HTML includes `<html`; includes `RentaSweep`; header `x-app-brand === "RentaSweep"`.
- Proof view increments `proof_views` to 1 and stamps `last_viewed_at`; lead list exposes `proof_views` and `last_viewed_at`; `/api/auth/me` `daily_stats.proof_views_today >= 1`.
- Branch summary 200; includes branch; `leads >= 1`; `split_payout === Math.round(closed_value * 0.2 * 100) / 100`.
- Upgrade request 200; D1 row present.
- QA cleanup 200; QA user removed.

#### v7.2 audit upgrades

- `classifyPhone("+8801712345678", "BD")` -> `MOBILE`, e164 `+8801712345678`.
- `classifyPhone("+442079460958", "GB")` -> `FIXED_LINE`.
- `classifyPhone("+18005551234", "US")` -> `TOLL_FREE`.
- `hasPackPreset("PH") === true`, `hasPackPreset("ZZ") === false`.
- `rankChannels({}, [], "MOBILE")` starts `whatsapp`, `sms`.
- `auditLead` no site includes `NO_WEBSITE`; rich no site includes `RICH_NO_WEBSITE`; WordPress detection returns `"WordPress"`; missing CTA includes `NO_CTA`.
- Referral code matches `/^RS-REF-[0-9A-F]{4}$/`; `cap === 5`, `count === 0`.
- OWNER with `x-preview-tier: FREE` on `/api/auth/me` -> `plan === "FREE"`, `preview_tier === "FREE"`; `flags.hunt_owner_agency_enabled === false`.
- `Pitched` status schedules `followup_step === 1` and `next_followup_at`; `advance_followup: true` -> `followup_step === 2`.
- Hunt owner without URL -> 400.
- Push webhook to `http://127.0.0.1/hook` -> 400.
- Upgrade request with `transaction_id` -> 200 and `transaction_id === "TXN-V72"`; `methods` includes `bkash`, `nagad`, `usdt`, `payoneer`; admin queue exposes `transaction_id`.
- `extractOwnerCandidates` extracts `Jane Doe` / `Founder`.
- Waterfall sync: landline `FIXED_LINE`; `reception_number === "+442079460958"`; `secondary_phone === "+447911123456"`; `primary_channel === "whatsapp"`; `outreach_url` starts `https://wa.me/447911123456`; `money_leak_summary` length > 20.
- First proof view sets `hot_view === 1` and `proof_views >= 1`.
- FREE proof card includes `Audited with RentaSweep`; PRO proof card does not include `Audited with RentaSweep`; paid card includes `What this costs`.
- Referral credit: referrer gets `bonus_unlocks === 50`, `referrals_count === 1`; referral ledger row count 1.

#### Integration pass A

- `/api/config` -> 200, `ok === true`, `payment_instructions` length > 10, `payment_methods` includes `bkash`, `nagad`, `usdt`, `payoneer`.
- `/workspace/device?code=RS-1234` -> 200, body includes `Approve a device`.
- DNC signed query -> 200; signed body -> 200 and D1 row stored; bad signature -> 401.
- Tag parity sync: D1 `defect_flags_json` includes `RECEPTION` and `DIRECT_MOBILE`.
- Frontend source checks:
  - `ui.js` includes `'AD BURN'`, `'RICH NO SITE'`, `'DIRECT MOBILE'`, `'RECEPTION'`.
  - `workspace.html` includes `state.pendingCode`, `openCliPairing`, `RS-[A-Z0-9]{3,8}`.
  - `workspace.html` includes `qs('#cli-submit').focus()` and `RS.tabs.select(el.toolTabs, 'cli')`.
  - `workspace.html` includes `/api/auth/device/approve`.
  - `workspace.html` includes `up-pay`, `RS.config()`, `RS.paymentRails`.

#### Integration pass v2 wiring

- Sniper tags: stored defects render all four codes once each in `sniper_tags`; fresh lead `followup_due === false`.
- Single status accepts `New`, `Replied`, `Demo`, `Closed`, `Lost`; `Pitched` returns `pitched_at` and `followup_due === false`; 4-day-old Pitched lead has `followup_due === true` and `pitched_at === oldStamp`; `status=Demo` filter 200.
- Bulk suppress accepts `Lost`; `updated === 1`, `suppressed === 1`; D1 status `Lost`; DNC row written. Bulk accepts `Demo`. Unknown status -> 400.
- Config: `payment_rails` array length 4; names include `bKash`, `Nagad`, `USDT`, `Payoneer`; every rail has string `account`; empty rails have no `@` in `account`, `number === ""`, `configured === false`, `note` includes `Live number via support@rentasweep.com`; Payoneer configured and copyable with `support@rentasweep.com`; bKash empty; `prices.PRO` and `prices.AGENCY` strings, `prices.FREE === "$0"`; `feature_flags.PUBLIC_SIGNUP_ENABLED` boolean.
- Upgrade submit accepts `email`, `plan`, `method`, `transaction_id`; 200, `status === "PENDING"`, `transaction_id === trx`; D1 row `status === "PENDING"`, `plan === "PRO"`.
- `/workspace?code=RS-1234` -> 200, body includes `state.pendingCode` and `openCliPairing`.
- `/workspace/device?code=RS-1234` -> 200, body includes `Approve a device` and `code-readout`.
- Device approve works with cookie and with email only; both 200 and `approved === true`.
- Clean HTML routes: `/login`, `/signup`, `/verify`, `/logout`, `/device`, `/workspace`, `/hq`, `/docs`, `/changelog`, `/status`, `/privacy`, `/terms` each return 200, `content-type` includes `text/html`, and body equals the matching `pageHtml` / named export.
- Unknown route -> 404, body includes `404` and `rentasweep`.
- Unknown `/api/definitely-missing` -> 404 JSON with `ok === false`.
- `/p/<proof_id>` -> 200 and body includes `Friction score`.
- `wrangler.toml` includes `not_found_handling = "404-page"`.
- `status.html` includes `RATE_LIMITED`, `e.status === 429`, `'limited'`.
- Sandbox rate limit returns 429 with `code === "RATE_LIMITED"`.
- `privacy.html` includes `support@rentasweep.com`; `terms.html` includes `support@rentasweep.com`, `Refund policy`, `14 days`, `7 days`, `10 business days`.
- Frontend hygiene: all `public/*.html|css|js|json|svg` must not contain U+2014, U+2013, the double-exclamation token, CSS gradient functions, the old emerald hex color, the native select tag, native browser dialog calls (after removing confirmDialog), the legacy brand token, or the banned typo pattern from the brief.
- `ui.js` includes `BURNING_AD_SPEND`, `RICH_NO_WEBSITE`, `DIRECT_MOBILE`, `RECEPTION`, `sniper_tags`.
- `device.html` includes `/api/auth/device/approve`.
- `ui.js` includes `url.pathname.indexOf('/api/') === 0`.

#### Pass 1 core stability

- Fresh D1 with no schema loaded: `/api/admin/users/provision` -> 200; `ok`, `email`, `plan === "PRO"`, `user_id > 0`, `max_devices === 3`, 6-digit `code`, `magic_url` includes `/verify?magic=`; D1 row has license and referral codes.
- Provision code verifies through `/api/auth/verify` -> 200, `ok`, email, `set-cookie` includes `rs_session=`.
- Provision `magic_url` path `/verify`, 64-char magic token, email query; magic verifies through `/api/auth/verify` -> 200.
- `POST /api/sandbox` live audit for custom city/niche -> 200, `ok`, `live === true`, numeric `friction_score`, `niche === "Custom Niche XYZ"`, `city === "Lisbon, Portugal"`.
- `POST /api/sandbox` blocked target -> 200, `ok`, `audit.facts.fetched === false`, `audit.facts.error` truthy.
- `POST /api/auth/signup` -> 200, `ok`, `created === true`, `plan === "FREE"`, `redirect === "/workspace"`, `set-cookie` includes `rs_session=` and `SameSite=Lax`; D1 row active FREE; signup cookie authenticates `/api/auth/me`.
- Existing signup -> 200, `ok`, `existing === true`, exact message `Account already exists. Sign in with your 6 digit code or magic link.`
- One-tap device approve with new email when `PUBLIC_SIGNUP_ENABLED=true` -> 200, `ok`, `approved === true`, email, `plan === "FREE"`, `set-cookie` includes `rs_session=`; poll -> 200, `status === "approved"`, email, `plan === "FREE"`.
- `/p/seedpf78014` -> 200, body includes `Friction score` and `Apex Commercial HVAC`.
- `/api/branches/summary` with `x-admin-secret` -> 200, `ok`, `branches` array; without auth -> 401.
- No stored lead carries `est_monthly_leak` in `payload_json`.

#### v1.1.0 control plane, user tools and security

- Runtime config: `POST /api/admin/config` rejects unknown keys and wrong value types, accepts typed overrides, `GET /api/admin/config` returns overrides plus effective config, and `/api/config` reads live price and payment rail overrides.
- Live runtime overrides: `DEFAULT_MAX_DEVICES` changes new provision cap; `FREE_DAILY_CAP` changes FREE quota limit; `MAINTENANCE_MODE` blocks non-admin writes with `503 MAINTENANCE_MODE` while admin config stays readable; config restores cleanly.
- Cursor admin users: first page returns two rows with lead and device counts; second cursor page moves below the cursor; final page has one row and `next_cursor === null`; `plan` and `status` filters work.
- Per-user admin updates: hold status, custom daily/monthly/god limits, `bonus_unlocks`, `god_bonus`, `payout_hold`, `commission_pct`, `feature_overrides_json` and `admin_notes` persist and appear in `/api/auth/me`.
- Hold blocks manual add, export, sync and unlocks with `403 ACCOUNT_ON_HOLD`; `users/unsuspend` reactivates the account.
- Feature overrides: `cli_sync: false` blocks sync, `export: false` blocks export, `webhooks: false` blocks test webhook, and merged overrides can be re-enabled.
- Suspension update sets `disabled = 1` and rotates `token_version`; old session cookie is rejected; unsuspend clears the state.
- `POST /api/auth/device/revoke` revokes an owned device; `POST /api/auth/profile` updates display name.
- `POST /api/upgrades/request` fixture appears in `GET /api/upgrades/mine` with payments history.
- `POST /api/leads/add-manual` audits and saves leads; stored rows are in `leads`; `GET /api/leads` returns filtered `total` and separate `monthly_used`; `hot_view=1`, `channel`, `sort=newest`, `friction_desc`, `views_desc`, `followup` work.
- `GET /api/leads/export` returns JSON rows and CSV attachment; `POST /api/leads/delete` removes owned leads and rejects more than 100 ids.
- `POST /api/leads/test-webhook` sends `webhook.test` ping and blocks metadata IPv4 and IPv6 unique local hosts.
- CSRF rejects cross-origin cookie writes and missing `Origin` or `Referer`, and accepts same-origin `Referer`.
- Admin detail returns user, devices, upgrades, payments and referrals count; admin events cursor feed, branch update, packs list with zone counts and pack delete work.
- `timingSafeEqual` accepts equal strings and rejects differences; wrong admin secret returns 403; five failed attempts trigger 429 lockout; failed attempts are logged to `events`; OTP verifies once and rejects reuse.

### 6.3 Repo audit rules

`tools/final_audit.py` checks:

- `BUILD_STATE.md` cycles 1..12 contain `VERIFIED_PASS` in the first 200 chars after each `## Cycle N`.
- No U+2014 or U+2013 in `.html`, `.css`, `.js`, `.py`, `.kt`, `.xml`, `.yml`, `.yaml`, `.md`, `.toml`, `.kts`, `.pro` files, excluding `final_audit.py`, `node_modules`, `.git`.
- No `TODO` in `.kt` or `.py`; no bare `pass` line unless previous line starts with `except` or ends with `:`.

Stricter frontend ban regexes in `tests/test_worker_e2e.mjs`:

```text
U+2014 (em dash)
U+2013 (en dash)
<the double-exclamation token>
CSS gradient functions (three prefixes with the -gradient suffix)
the old emerald hex color written in any case
native select element tag
native dialog calls alert, confirm, prompt followed by an opening paren
legacy brand token regex
the banned typo pattern from the brief
```

These apply to every `cloudflare_app/public/*.html`, `*.css`, `*.js`, `*.json`, `*.svg`.

---

## 7. KNOWN GAPS & OPEN BACKEND QUESTIONS

### 7.1 Backend routes with no UI in `/workspace` or `/hq`

The frontend has not been redesigned for v1.1.0. These backend routes exist and are ready for the new frontend build.

- `POST /api/score-and-filter`: CLI/API only; no workspace UI.
- `POST /api/leads/sync` and `POST /api/ingest`: CLI only; no workspace UI.
- `POST /api/leads/hunt-owner`: no UI; OWNER/AGENCY feature only.
- `POST /api/leads/push-webhook` and `POST /api/leads/test-webhook`: no UI; AGENCY/OWNER feature only.
- `POST /api/payments/submit`: no UI; workspace uses `/api/upgrades/request`.
- `POST /api/auth/device/start` and `POST /api/auth/device/poll`: CLI only; no browser UI.
- `POST /api/webhooks/lemonsqueezy`: external webhook only.
- `POST /api/session` and `POST /` actions `billing`, `register`, `status`, `consume_quota`, `submit_payment`: no workspace UI; legacy/CLI API.
- `/api/admin` alias: no UI; UI calls `/api/admin/overview`.
- `/api/admin/users/kick-device`: no UI; UI uses `/api/admin/devices/kick`.
- `/api/admin/users/rotate`: no UI; UI uses `/api/admin/users/rotate-sessions`.
- `/api/admin/upgrades/resolve`: no UI; UI uses `/api/admin/upgrade-requests/approve` and `/reject`.
- `/api/admin/qa/cleanup`: no UI.
- `GET /api/admin/config` and `POST /api/admin/config`: no UI yet; ready for the new console.
- `GET /api/admin/users`, `GET /api/admin/users/detail`, `POST /api/admin/users/update`, `POST /api/admin/users/unsuspend`: no UI yet.
- `POST /api/admin/branches/update`, `GET /api/admin/events`, `GET /api/admin/packs`, `POST /api/admin/packs/delete`: no UI yet.
- `POST /api/leads/add-manual`, `POST /api/leads/delete`, `GET /api/leads/export`, `GET /api/upgrades/mine`, `POST /api/auth/device/revoke`, `POST /api/auth/profile`: no UI yet.
- `POST /api/admin/users/provision` backend accepts `OWNER`; existing UI offers only the older plan list.
- `POST /api/admin/payments/approve` and `/reject`, `POST /api/admin/upgrade-requests/approve` and `/reject`, `POST /api/admin/upgrades/resolve`: backend accepts optional `admin_note`; existing UI does not edit notes or amounts.
- `/api/admin/upgrade-requests` UI shows transaction ID and method, but not `contact_handle`, `note` or `admin_note`.

### 7.2 Frontend actions without a backend endpoint

These items are resolved in v1.1.0 on the backend: referral capture (`referral_code` on `/api/auth/signup`), pending upgrade history (`GET /api/upgrades/mine`), full filtered export (`GET /api/leads/export`), lead delete (`POST /api/leads/delete`), self-service profile name edit (`POST /api/auth/profile`), and self-service device revoke (`POST /api/auth/device/revoke`). The existing frontend does not call them yet.

Remaining gaps with no backend endpoint:

- Subscription cancel is admin revoke or LemonSqueezy refund webhook only.
- No resend OTP or request magic link endpoint/UI.
- No proof-card list endpoint; proof links are derived from lead `proof_id`.
- No saved views/segments endpoint; filters are local storage only.
- No CLI command builder or discovery key helper endpoint/UI.

### 7.3 Data and contract mismatches

Resolved on the backend in v1.1.0: `GET /api/leads` returns true filtered `total` plus separate `monthly_used`; `daily_stats.demos_today` counts `Demo` and `Demo Sent`; `god_tier_used` increments on GOD-TIER unlocks; `god_bonus` adds to the GOD-TIER cap; `max_devices` is enforced in both session registration and device poll; `channel`, `hot_view` and `sort` are server query params; `/api/leads/export` exports all filtered unlocked rows up to 2,000; `/api/upgrades/mine` returns server-side upgrade and payment history; `/api/auth/signup` accepts `referral_code`.

Remaining mismatches in the current frontend files:

- `daily_stats.replied_today` counts all `Replied` rows, not only today.
- Landing page AGENCY copy says `280 GOD-TIER`; backend runtime default `AGENCY_GOD_CAP` is `200`.
- `signup.html` reads `rs_pending_lead` but `index.html` does not write it in the current script.
- `install.sh` downloads `rentasweep-client.tar.gz`; `.github/workflows/build-macos.yml` uploads `rentasweep-macos-arm64.tar.gz`.
- Bundled `client_v7_1/markets/country_packs.json` has zero packs and zero zones; deployment expects 20 packs / 400 zones from private `owner_data/country_packs.json`, which is not in the repo.
- `client_v7_1/markets/__init__.py` docstring says bundled file holds 20 markets and 400 zones, but the actual bundled file is `remote_only` with `packs: []`.
- `audit_engine.js` `DIAL_TO_ISO` has 19 dial codes while `PHONE_SLUG_ALIASES` has 20 slugs; `ca_general` maps to `ca` but `+1` maps to `US` in `DIAL_TO_ISO`.
- `client_v7_1/rentasweep_tui/cli.py` `HINTS` does not include `CODE_EXPIRED`; `device.html` checks `CODE_EXPIRED` but backend returns `SESSION_EXPIRED` for expired device codes.
- `workspace.html` `openUpgrade` uses `RS.config()` and `RS.paymentRails`; it can now call `/api/upgrades/mine` for server-side history.
- `hq.html` `loadBranches` falls back to `RS.api.get('/api/branches/summary')` when no admin secret, which requires a manager session; otherwise 401.

### 7.4 Open backend questions

Resolved in v1.1.0: filtered `total` plus `monthly_used`; `demos_today` includes `Demo` and `Demo Sent`; `god_tier_used` increments and `god_bonus` affects the GOD-TIER cap; `max_devices` is enforced in both device paths; signup accepts `referral_code`; `GET /api/upgrades/mine` covers upgrade and payment history; self-service device revoke and profile edit exist; `channel`, `hot_view` and `sort` are server params.

Remaining open questions:

- Should `daily_stats.replied_today` filter by today instead of counting all `Replied` rows?
- Should there be a self-service subscription cancel endpoint, or stay admin revoke plus LemonSqueezy refund webhook?
- Should `install.sh` download `rentasweep-client.tar.gz` or `rentasweep-macos-arm64.tar.gz`? Which asset is the canonical release artifact?
- Should `country_packs` be bundled or always remote-only? If remote-only, how does a fresh CLI get packs before first session?
- Should `CODE_EXPIRED` be returned by device approve/poll, or should UI map `SESSION_EXPIRED`?
- Should `AGENCY` GOD-TIER cap default be `200` or `280`? The backend runtime default is `200`; landing page says `280`.

---

# RENTASWEEP v1.1.0 BACKEND CONTROL PLANE, USER TOOLS & SECURITY UPGRADE

This section expands the v1.1.0 additions that are already merged into the route contract, schema, plan matrix, CLI contract, tests and gap notes in sections 1 through 7. The whole document is the standalone source of truth for the v1.1.0 backend and frontend integration.

## 8. Runtime Control Plane (`meta.runtime_config_json`)

`GET /api/config` and all quota, cap, pricing, payment rail, maintenance and signup checks read the merged runtime configuration. The Worker loads overrides from the `meta` table key `runtime_config_json`, caches the merged value briefly per isolate DB and env fingerprint, and invalidates the cache on every admin write. Every key falls back to `env.<KEY>` and then to the built-in default when neither an override nor an env value is present.

| Key | Type | Default | Consumer |
| --- | --- | --- | --- |
| `PUBLIC_SIGNUP_ENABLED` | boolean | `true` | `/api/auth/signup`, one tap device approval auto account creation, `/api/config` flags |
| `PAYMENTS_ENABLED` | boolean | `false` | `/api/config`, `/api/payments/submit`, `/api/auth/me` flags |
| `MAINTENANCE_MODE` | boolean | `false` | Blocks non-admin write requests with `503 MAINTENANCE_MODE`; `/api/health`, `/api/config` and `/api/admin/*` remain reachable |
| `HUNT_OWNER_AGENCY_ENABLED` | boolean | `false` | Owner hunter access for AGENCY tier |
| `PRICE_PRO` | string | `$29/mo` | Public config pricing |
| `PRICE_AGENCY` | string | `$79/mo` | Public config pricing |
| `UPDATE_NOTICE` | string | empty string | Public config update banner |
| `PAY_BKASH_NUMBER` | string | empty string | Payment rail account |
| `PAY_NAGAD_NUMBER` | string | empty string | Payment rail account |
| `PAY_USDT_ADDRESS` | string | empty string | Payment rail account |
| `PAY_USDT_NETWORK` | string | `TRC20` | Payment rail network |
| `PAY_PAYONEER_EMAIL` | string | `support@rentasweep.com` | Payment rail account |
| `FREE_DAILY_CAP` | integer | `15` | FREE daily quota |
| `PRO_MONTHLY_CAP` | integer | `1500` | PRO monthly quota |
| `PRO_GOD_CAP` | integer | `30` | PRO GOD-TIER cap |
| `AGENCY_GOD_CAP` | integer | `200` | AGENCY GOD-TIER cap |
| `DEFAULT_MAX_DEVICES` | integer | `2` | New user, provision and one tap signup device cap |
| `REFERRAL_BONUS_UNLOCKS` | integer | `50` | Bonus unlocks awarded per validated referral |
| `REFERRAL_CAP` | integer | `5` | Maximum credited referrals per referrer |

### `GET /api/admin/config`

Requires a valid `x-admin-secret`. Returns the stored override object plus the merged effective config.

Response `200`:

```json
{
  "ok": true,
  "overrides": { "PRICE_PRO": "$39/mo" },
  "config": { "PRICE_PRO": "$39/mo", "FREE_DAILY_CAP": 15, "DEFAULT_MAX_DEVICES": 2 }
}
```

### `POST /api/admin/config`

Requires a valid `x-admin-secret`. Accepts either a flat object of keys or `{ "config": { ... } }`. Every key must be in the runtime key table. Types are validated: booleans must be booleans, integers must be integers, strings must be strings. The stored `meta` value is merged with existing overrides, the cache is invalidated, and an audit event `admin_config` is written to `events`.

Request:

```json
{ "PUBLIC_SIGNUP_ENABLED": true, "DEFAULT_MAX_DEVICES": 3, "PRICE_PRO": "$39/mo" }
```

Response `200`:

```json
{
  "ok": true,
  "overrides": { "DEFAULT_MAX_DEVICES": 3, "PRICE_PRO": "$39/mo" },
  "config": { "DEFAULT_MAX_DEVICES": 3, "PRICE_PRO": "$39/mo" },
  "changed": ["DEFAULT_MAX_DEVICES", "PRICE_PRO"]
}
```

Errors: `400 INVALID_INPUT` for an unknown key, invalid value type or empty config.

## 9. D1 Schema Additions

Safe idempotent `ALTER TABLE` migrations run in `ensureSchema(env.DB)` and are mirrored in `cloudflare_app/schema.sql`. Duplicate column errors are ignored so existing databases upgrade in place.

| Table | Column | Type | Default | Purpose |
| --- | --- | --- | --- | --- |
| `users` | `custom_daily_limit` | `INTEGER` | `NULL` | Per-user override for the daily unlock quota; null means plan or runtime value |
| `users` | `custom_monthly_limit` | `INTEGER` | `NULL` | Per-user override for the monthly unlock quota; null means plan or runtime value |
| `users` | `custom_god_limit` | `INTEGER` | `NULL` | Per-user override for the GOD-TIER cap; null means plan or runtime value |
| `users` | `feature_overrides_json` | `TEXT` | `'{}'` | JSON object of boolean per-user feature overrides |
| `users` | `payout_hold` | `INTEGER NOT NULL` | `0` | Payout hold flag exposed to the console |
| `users` | `commission_pct` | `REAL` | `NULL` | Per-user commission percentage |
| `users` | `admin_notes` | `TEXT` | `''` | Internal admin notes, up to 2000 characters on update |
| `upgrade_requests` | `admin_note` | `TEXT` | `''` | Note attached when an admin approves, rejects or resolves an upgrade |

Feature override keys are limited to `hunt_owner`, `webhooks`, `export`, `cli_sync` and `proof_branding`. Values must be booleans. Missing keys inherit normal plan behavior. A false `proof_branding` value forces unpaid proof cards to keep the badge.

## 10. Complete Admin Control Plane

All `/api/admin/*` routes require `x-admin-secret` and use constant-time comparison. Every write route logs an audit row to `events` with actor, action and metadata.

### `GET /api/admin/users`

Cursor paginated user list. Uses `WHERE u.id < ? ORDER BY u.id DESC LIMIT ?`, not deep offsets.

Query parameters:

- `cursor` optional integer user id from the previous `next_cursor`
- `limit` optional 1 to 100, default 30
- `q` optional email or license substring search
- `plan` optional one of `FREE`, `PRO`, `AGENCY`, `OWNER`
- `status` optional one of `active`, `hold`, `suspended`

Response `200`:

```json
{
  "ok": true,
  "users": [
    {
      "id": 42,
      "email": "owner@example.com",
      "plan": "PRO",
      "status": "active",
      "leads_count": 12,
      "devices_count": 1
    }
  ],
  "next_cursor": 42,
  "has_more": true
}
```

`next_cursor` is `null` and `has_more` is false on the last page. Invalid plan or status filters return `400 INVALID_INPUT`.

### `GET /api/admin/users/detail`

Accepts `?id=<user_id>` or `?email=<email>`. Returns the full user row, active devices, the 20 most recent `upgrade_requests`, the 20 most recent `payments`, and the referral count.

Response `200`:

```json
{
  "ok": true,
  "user": { "id": 42, "email": "owner@example.com" },
  "devices": [],
  "upgrade_requests": [],
  "payments": [],
  "referrals_count": 0
}
```

Missing user returns `404 NOT_FOUND`.

### `POST /api/admin/users/update`

Targets a user by `id` or `email`. Accepts any combination of these fields:

- `plan`: `FREE`, `PRO`, `AGENCY` or `OWNER`
- `role`: non-empty string, max 40 characters
- `status`: `active`, `hold` or `suspended`
- `max_devices`: integer from 1 to 50
- `custom_daily_limit`, `custom_monthly_limit`, `custom_god_limit`: integer or null
- `bonus_unlocks`, `god_bonus`: non-negative integer
- `payout_hold`: `0` or `1`
- `commission_pct`: finite number or null
- `feature_overrides`: object of booleans using the five allowed keys; merged into existing overrides
- `admin_notes`: string, max 2000 characters

Setting `status` to `suspended` also sets `disabled = 1` and increments `token_version`, which revokes existing sessions. Setting `status` to `active` or `hold` sets `disabled = 0`. No fields returns `400 INVALID_INPUT`. Invalid field values return `400 INVALID_INPUT` with a field specific error.

Response `200`:

```json
{
  "ok": true,
  "user": { "id": 42, "email": "owner@example.com", "status": "hold" },
  "changed": ["status", "disabled", "custom_daily_limit", "feature_overrides_json"],
  "email": "owner@example.com",
  "status": "hold"
}
```

### `POST /api/admin/users/unsuspend`

Accepts `{ "email": "user@example.com" }` or `{ "id": 42 }`. Sets `status = 'active'` and `disabled = 0`. Response `200`: `{ "ok": true, "email": "user@example.com", "status": "active" }`. Missing user returns `404 NOT_FOUND`.

### `POST /api/admin/branches/update`

Request:

```json
{
  "branch_id": 7,
  "status": "active",
  "commission_split_pct": 20,
  "monthly_lead_cap": 500,
  "branding_name": "Branch Brand",
  "booking_url": "https://example.com/book"
}
```

`branch_id` is required. `status` accepts `active`, `paused` or `suspended`. `commission_split_pct` is clamped to 0 through 100. `monthly_lead_cap` must be a non-negative integer. `branding_name` max 80 characters and `booking_url` max 300 characters. At least one update field is required. Response `200`: `{ "ok": true, "branch": { ... }, "changed": [...] }`. Missing branch returns `404 NOT_FOUND`.

### `GET /api/admin/events`

Cursor paginated audit feed from `events`. Query parameters: `cursor` optional event id, `limit` 1 to 200 default 50, `kind` optional exact kind filter. Response `200`:

```json
{
  "ok": true,
  "events": [
    { "id": 99, "user_id": 42, "kind": "admin_users_update", "detail": "updated user@example.com", "actor": "admin:1.2.3.4", "action": "users/update", "meta_json": "{}", "created_at": "2026-01-01T00:00:00Z" }
  ],
  "next_cursor": 99,
  "has_more": true
}
```

### `GET /api/admin/packs`

Returns uploaded country packs ordered by slug. Each row includes `slug`, `name`, `currency`, `dial_code`, `zone_count`, `zones_count` and `updated_at`. Response `200`: `{ "ok": true, "packs": [...] }`.

### `POST /api/admin/packs/delete`

Request `{ "slug": "ph" }`. Deletes the pack and clears the packs cache key. Response `200`: `{ "ok": true, "slug": "ph", "deleted": 1 }`. Missing slug returns `400 INVALID_INPUT`.

### Admin contract additions

- `POST /api/admin/users/provision` accepts `plan` values `FREE`, `PRO`, `AGENCY` and `OWNER`. `max_devices` is optional; when omitted or empty the runtime `DEFAULT_MAX_DEVICES` rule applies.
- `POST /api/admin/upgrade-requests/approve`, `POST /api/admin/upgrade-requests/reject`, `POST /api/admin/payments/approve`, `POST /api/admin/payments/reject` and `POST /api/admin/upgrades/resolve` accept optional `admin_note` and store it on the related upgrade request where applicable.

## 11. New User Tool Routes

### `POST /api/leads/add-manual`

Cookie authenticated. Runs the audit engine and a live fetch on one manual lead, recalculates scoring and channels, stores it in the caller's `leads` table, bumps usage and respects quota, `status === 'hold'` and GOD-TIER limits.

Request:

```json
{
  "url": "https://example.com",
  "business_name": "Example Dental",
  "city": "Banani",
  "country": "BD",
  "niche": "dental",
  "phone": "+8801712345678",
  "email": "hello@example.com"
}
```

`url` or `business_name` is required. Optional fields include `secondary_phone`, `place_id`, `tier`, `rating`, `reviews` and `zone` as a city alias. Response `200` includes `ok`, `lead`, `id`, `proof_id`, `friction_score`, `audit` with `friction_score`, `leak_summary`, `defect_codes` and `money_leaks`, and `quota` with `plan` and `remaining`.

Errors: `401 SESSION_MISSING`, `403 ACCOUNT_ON_HOLD`, `403 QUOTA_EXCEEDED`, `403 GOD_TIER_LIMIT`, `400 INVALID_INPUT` for invalid JSON, missing identity or blocked URL.

### `POST /api/leads/delete`

Cookie authenticated. Request `{ "ids": [1, 2, 3] }`, maximum 100 ids. Only rows owned by the caller are deleted. Duplicate and invalid ids are ignored. Response `200`: `{ "ok": true, "deleted": 3 }`. More than 100 ids returns `400 INVALID_INPUT`.

### `GET /api/leads/export`

Cookie authenticated. Returns all unlocked leads matching the current filter parameters `track`, `zone`, `status`, `channel`, `hot_view`, `q` and `sort`, limited to 2,000 rows. `format=csv` returns `text/csv` as an attachment named `rentasweep-leads.csv`; `format=json` or omitted returns `{ "ok": true, "format": "json", "count": N, "leads": [...] }`.

Blocked by `status === 'hold'` with `403 ACCOUNT_ON_HOLD`. Blocked when `feature_overrides.export === false` with `403 FEATURE_DISABLED`. Invalid `format` returns `400 INVALID_INPUT`.

### `GET /api/upgrades/mine`

Cookie authenticated. Returns the caller's own upgrade request and payment history ordered newest first, up to 100 rows each.

Response `200`: `{ "ok": true, "upgrade_requests": [...], "payments": [...] }`.

### `POST /api/auth/device/revoke`

Cookie authenticated. Request `{ "device_hash": "..." }`; `device_id` is accepted as a fallback key. Marks a matching active device owned by the caller as revoked. Response `200`: `{ "ok": true, "revoked": 1 }`. Missing hash returns `400 INVALID_INPUT`.

### `POST /api/auth/profile`

Cookie authenticated. Request `{ "name": "Display Name" }`, max 80 characters. Response `200`: `{ "ok": true, "email": "user@example.com", "name": "Display Name" }`. Empty name returns `400 INVALID_INPUT`.

### `POST /api/leads/test-webhook`

Cookie authenticated and requires effective plan `AGENCY` or `OWNER`. Sends `{ "event": "webhook.test", "timestamp": "<ISO time>" }` to `url` in the payload or the saved `user.webhook_url`. Uses the same SSRF guard as webhook push. Blocked by `feature_overrides.webhooks === false` with `403 FEATURE_DISABLED`, wrong plan with `403 TIER_LOCKED`, unsafe or missing URL with `400 INVALID_INPUT`, and failed delivery with `502 WEBHOOK_FAILED`. Response `200`: `{ "ok": true, "sent": true, "status": 200, "ping": { "event": "webhook.test", "timestamp": "..." } }`.

## 12. Contract Bug Fixes

### `GET /api/leads`

Server-side filters now include `track`, `zone`, `status`, `channel`, `hot_view` (`1` filters hot viewed rows), `q` (matches business name, zone or normalized domain), `sort` (`newest`, `friction_desc`, `views_desc`, `followup`), `limit` 1 to 200 default 50 and `offset`. Response keeps `ok`, `leads`, `count` and now returns true filtered `total` from `COUNT(*)` plus separate `monthly_used`.

### `GET /api/auth/me`

New response fields: `status` (`active`, `hold` or `suspended`), `feature_overrides`, `payout_hold`, `custom_daily_limit`, `custom_monthly_limit`, `custom_god_limit`, `max_devices` and `pending_upgrade_count`. `daily_stats.demos_today` counts leads with pipeline status `Demo` and `Demo Sent`.

### `POST /api/auth/signup`

Accepts optional `referral_code`. A valid matching `users.referral_code` is stored as `referred_by` on the new account.

### Hold and suspension enforcement

Accounts with `status === 'hold'` receive `403 { "ok": false, "code": "ACCOUNT_ON_HOLD", "message": "Account is temporarily on hold." }` on unlocks, lead syncs, manual adds, exports and webhook tests where applicable. Suspension sets `disabled = 1` and increments `token_version`, so old session cookies fail authentication until the account is unsuspended.

### Device caps, GOD-TIER usage and overrides

`max_devices` is enforced consistently in both `POST /api/session` and `POST /api/auth/device/poll`. GOD-TIER unlocks increment `users.god_tier_used`. The effective GOD-TIER cap is `custom_god_limit` when set, otherwise the plan cap from runtime config, plus `god_bonus`. Per-user `custom_daily_limit` and `custom_monthly_limit` override plan and runtime caps when set. `bonus_unlocks` is added to unlock quota.

Feature override enforcement:

| Override | False behavior |
| --- | --- |
| `hunt_owner` | `POST /api/leads/hunt-owner` returns `403 FEATURE_DISABLED` |
| `webhooks` | `POST /api/leads/push-webhook` and `POST /api/leads/test-webhook` return `403 FEATURE_DISABLED`; `/api/auth/me` hides webhook URL |
| `export` | `GET /api/leads/export` returns `403 FEATURE_DISABLED` |
| `cli_sync` | `POST /api/leads/sync` returns `403 FEATURE_DISABLED` |
| `proof_branding` | Unpaid proof cards keep the badge regardless of plan |

## 13. Security Hardening

- Constant-time comparison helper `timingSafeEqual(a, b)` is used for `ADMIN_SECRET`, session HMAC comparison and the LemonSqueezy `x-signature` check. Tests import it through `__test.timingSafeEqual`.
- Cookie authenticated state changing requests (`POST`, `PATCH`, `PUT`, `DELETE`) must carry a same-origin `Origin` or `Referer` matching the request origin or `PUBLIC_ORIGIN`. Requests with a valid HMAC signature on signed routes or a valid `x-admin-secret` are exempt. Failure returns `403 CSRF_REJECTED`.
- Failed admin secret authentication is tracked per client IP. Five failures trigger an escalating lockout starting at 15 minutes and doubling up to 4 escalations. Locked requests return `429 ADMIN_LOCKED` with retry information. Failed attempts and lockouts are written to `events` with kind `admin_auth_failed`.
- OTP and magic link consumption uses an atomic conditional update: `UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL` and requires `changes === 1`. Replay attempts fail.
- API request bodies on `/api/*` writes are limited to 256 KB. `/api/admin/packs` allows 5 MB. Oversize bodies return `413 PAYLOAD_TOO_LARGE`, using the declared content length or measured buffer length.
- SSRF guard applies to `/api/sandbox`, `/api/leads/hunt-owner`, `/api/leads/push-webhook` and `/api/leads/test-webhook`. It rejects private, loopback, link-local, cloud metadata, carrier-grade NAT, multicast, reserved, IPv6 loopback, IPv6 unique local and IPv4 mapped blocked addresses. Redirects are followed manually with revalidation at each hop and a hop cap; blind redirects are disabled. Blocked targets surface as `SSRF_BLOCKED` internals and public `400 INVALID_INPUT` on webhook test and manual add routes.
- `MAINTENANCE_MODE` returns `503 { "ok": false, "code": "MAINTENANCE_MODE", "message": "Service is under maintenance. Try again shortly." }` for non-admin write routes. Admin routes, health and public config remain available.

## 14. Error Code Additions

| Code | HTTP | Meaning |
| --- | --- | --- |
| `MAINTENANCE_MODE` | 503 | Non-admin write attempted during maintenance |
| `ACCOUNT_ON_HOLD` | 403 | Account status is hold |
| `CSRF_REJECTED` | 403 | Missing or cross-origin Origin or Referer on cookie write |
| `ADMIN_LOCKED` | 429 | Client IP is temporarily locked out after failed admin secrets |
| `PAYLOAD_TOO_LARGE` | 413 | API write body above 256 KB, or above 5 MB for pack upload |
| `FEATURE_DISABLED` | 403 | Per-user feature override blocks the route or plan feature is disabled |
| `TIER_LOCKED` | 403 | Plan or ownership check failed |
| `GOD_TIER_LIMIT` | 403 | Effective GOD-TIER cap reached |
| `WEBHOOK_FAILED` | 502 | Outbound webhook test delivery failed |
| `NOT_FOUND` | 404 | Admin detail, update or unsuspend target not found |
| `INVALID_INPUT` | 400 | Invalid JSON, field type, field range or blocked URL |

## 15. CLI Discovery and Usability Changes

- `client_v7_1/ddgs.py`: HTTP `202` challenge pages with no results are no longer treated as clean success. The free path falls back to DuckDuckGo Lite with a POST `q=...` form and then Bing HTML with realistic browser headers. If all free providers return zero results or a challenge, it raises `DDGSRateLimitError`.
- `client_v7_1/rentasweep_tui/discovery.py`: maps the free rate limit failure to `ApiError("RATE_LIMITED", ...)` and exposes the exact message below.
- `client_v7_1/rentasweep_tui/cli.py`: `rentasweep sweep` accepts `--city` as an alias for `--place`, and prints the rate limit guidance when discovery is limited.

User-facing free search message:

```text
Free search rate-limited (HTTP 202). Pass --serp-key or copy a configured command from /workspace.
```

## 16. Test Coverage and Packaging

Added e2e coverage in `tests/test_worker_e2e.mjs` for runtime config type validation and live overrides, `DEFAULT_MAX_DEVICES`, `FREE_DAILY_CAP`, `MAINTENANCE_MODE` blocking and admin bypass, cursor paginated admin users, admin user detail, user update hold, limits, feature overrides, notes, suspension and session rotation, unsuspend, manual lead add, lead delete limits, JSON and CSV export, `upgrades/mine`, device revoke, profile update, test webhook and SSRF blocks, CSRF origin and referer rejection, admin lockout and audit logging, and atomic OTP single use.

Verification commands for this release:

```bash
node tests/test_worker.mjs
node tests/test_worker_e2e.mjs
python3 -m unittest tests/test_v7_1.py
cd client_v7_1 && python3 -m unittest discover -s tests -p 'test_*.py'
```

Packaging artifact `rentasweep-v1.1.0-backend.zip` excludes `node_modules`, `.wrangler`, `shots`, Python and tool caches, and prior release zip files.

## 17. Frontend Integration Notes for the New Console

- Use `GET /api/admin/config` to populate editable controls for every runtime key and `POST /api/admin/config` with a flat object to save. Expected key names are the exact uppercase names in the runtime table above.
- Use `GET /api/admin/users?cursor=&limit=30&q=&plan=&status=` for infinite or cursor pagination. Render `next_cursor` only when `has_more` is true. The returned `leads_count` and `devices_count` are ready for table columns.
- Load user drawers with `GET /api/admin/users/detail?id=` and save with `POST /api/admin/users/update` using partial payloads. Send `feature_overrides` as an object of booleans; do not send keys outside the five allowed keys.
- Render `ACCOUNT_ON_HOLD`, `MAINTENANCE_MODE`, `CSRF_REJECTED`, `ADMIN_LOCKED`, `PAYLOAD_TOO_LARGE` and `FEATURE_DISABLED` as dedicated toast or card states instead of generic failures.
- Workspace can replace localStorage history reads with `GET /api/upgrades/mine`, and can expose profile rename, device revoke, manual lead add, bulk delete and export buttons using the route contracts in section 11.
- For `/api/leads` tables use server filters `channel`, `hot_view=1` and `sort` values, display `total` as the filtered result count and `monthly_used` as the billing meter.
- For `/api/auth/me` gating use `status`, `feature_overrides`, `payout_hold`, `max_devices`, custom limits and `pending_upgrade_count` from the response rather than localStorage flags.
- Test a webhook from the agency settings card with `POST /api/leads/test-webhook` and show the returned ping timestamp and HTTP status.
