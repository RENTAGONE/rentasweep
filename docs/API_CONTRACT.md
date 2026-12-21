# RentaSweep API Contract (BE-01)

Verified against:
- Current source: `cloudflare_app/src/worker.js`, `cloudflare_app/schema.sql` (Pass 4 audit report `docs/pass4/PASS4_INDEPENDENT_RELEASE_AUDIT.md`; Pass 3 report `docs/quality/independent_release_audit_v1.1.2.md`).
- Local isolated staging: seeded SQLite fixtures via `tools/seed_staging.mjs`, exercised by `tools/verify_staging.mjs`, `tests/test_staging_security.mjs`, `tests/test_remediation.mjs`.
- Read-only checks against production `https://rentasweep.re-edge.workers.dev` (GET/health/config/me/leads/hq/p/workspace/ui/styles/404 and one non-existent-account request-code).

> Production note: live `/api/health` reports `version: "1.1.0"`, while the source archive is `1.1.2`. Public HTML on production currently has no CSP and `/p/seedpf78014` returns a static 404. The source fixes these (see `docs/FRONTEND_REBUILD_HANDOFF.md`); they take effect only after a staging-verified deploy.

## 1. Conventions

### Authentication
- Browser session cookie: new cookies are `rs_session=<userId>.<nonce>.<hmac>` (`HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`), where `<nonce>` is 32 lowercase hex characters and `hmac = HMAC-SHA256(SESSION_HMAC_SECRET, "<userId>:<token_version>:<nonce>")`. Legacy two-part `rs_session=<userId>.<hmac>` cookies over `"<userId>:<token_version>"` are still accepted. Logout stores `revoked_session:<sha256(hmac)>` in `sessions`; later replay returns `401 TOKEN_ROTATED`.
- Pending accounts (`status = 'pending'`, created by new-account signup before email verification) are rejected on session routes (`403 ACCOUNT_PENDING`). `/api/auth/me` maps this to `403 EMAIL_NOT_VERIFIED`. Only `/api/auth/request-code` and `/api/auth/verify` are allowed for pending accounts; existing-account signup still answers `existing: true`.
- Suspended accounts (`status = 'suspended'` or `disabled = 1`) are rejected on session routes (`403 ACCOUNT_SUSPENDED`) and on signed CLI routes (generic `session not found` / `SESSION_MISSING`).
- Accounts on hold (`status = 'hold'`) can sign in and read `/api/auth/me`, leads list, DNC list, and branches summary; write/export routes that call `isAccountOnHold` return `403 ACCOUNT_ON_HOLD` (includes DNC add/delete and DNC bulk suppress).
- CLI routes authenticate with HMAC-signed body or query (`SESSION_HMAC_SECRET`) or a device token for `/api/session`. Every signed request requires `timestamp` and a single-use `nonce` in addition to `signature`: `/api/session`, `/api/leads/sync`, `/api/score-and-filter`, signed `GET /api/leads`, signed `GET /api/dnc`, and signed `POST /api/dnc`. Timestamp windows are ±120 s for `/api/leads/sync` and ±15 minutes for the other signed routes. Missing, stale, or repeated nonces are rejected; nonce rows are stored in `sessions` with a 7-day cleanup.
- Admin routes use `x-admin-secret` or an OWNER admin-vault cookie.
- Session routes ignore `?email=` and body `email` for identity. `?email=` is still required for signed CLI query routes (`GET /api/leads`, `GET /api/dnc`) and body `email` for signed `/api/leads/sync`, `/api/session`, legacy `/api/payments/submit`.

### CSRF
On `POST/PATCH/PUT/DELETE` with an `rs_session` cookie, unless an admin secret header is present or the route accepts a request signature, `Origin` (or `Referer`) must match the request origin or `PUBLIC_ORIGIN`. Failure: `403 {"ok":false,"code":"CSRF_REJECTED","message":"Cross-site request rejected."}`.

### Error shape
Current handlers use:
- Newer routes: `{"ok":false,"code":"<STABLE_CODE>","message":"..."}` (some add `error` instead of `message`).
- Legacy routes (`/api/session`, `/api/payments/submit`, `/api/leads` unsigned/unknown): `{"ok":false,"error":"..."}` with no stable `code`.
- Validation failures are 400; auth 401; forbidden/tier/feature/quota 403; not found 404; conflicts 409; expired device 410; payload too large 413; rate limit 429; server errors 500/502/503.

### Global request handling
- Body size: 256 KB default; 5 MB for `/api/admin/packs`. Over limit: `413 {"ok":false,"code":"PAYLOAD_TOO_LARGE","message":"Request body too large."}`.
- Maintenance mode (`POST/PATCH/PUT/DELETE` only, non-admin routes): `503 {"ok":false,"code":"MAINTENANCE_MODE","message":"Service is under maintenance. Try again shortly."}`. Reads, `/api/config`, and `/api/admin/*` remain available.
- Rate limits are in-memory per isolate (not durable across cold starts or regions), keyed by `cf-connecting-ip` (fallback `unknown`):
  - Outer limiter: 10 requests/min per IP for `/api/auth/*` (per-path bucket), `/api/admin/*`, `/api/sandbox`, `/api/payments/submit` → `429 {"ok":false,"code":"RATE_LIMITED","message":"too many requests","retry_after":60}`.
  - `GET /api/auth/me` uses a separate `auth-me` bucket at 60 requests/min per IP so normal workspace reloads are not blocked.
  - `POST /api/auth/request-code`: 3 requests per email / 15 min → `429 {"ok":false,"code":"RATE_LIMITED","message":"Too many codes requested. Wait 15 minutes, then retry.","retry_after":900}`.
  - `GET/POST /api/sandbox`: 20/min per IP → `429 {"ok":false,"code":"RATE_LIMITED","error":"rate limited, try again in a minute"}`.
  - No rate limit on leads, branches, DNC, agency profile, referrals, upgrades (except `/api/payments/submit`).
- API responses get CORS headers (`PUBLIC_ORIGIN` or `*`) and CSP `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'`.
- Broken JSON on most routes returns 400 (`{"ok":false,"code":"INVALID_INPUT",...}`) or 400 `{"ok":false,"error":"invalid json"}` on legacy routes.

### Plan / feature gates (backend truth)

| Plan | Quota | GOD-TIER limit | Webhooks | Hunt Owner | Proof branding | Branch management | Export |
| --- | --- | --- | --- | --- | --- | --- | --- |
| FREE | 15/day (`FREE_DAILY_CAP`) | 0 | No | No | No | No | Yes (redacted) |
| PRO | 1500/month (`PRO_MONTHLY_CAP`) | 30 (`PRO_GOD_CAP`) | No | No | Yes | No | Yes |
| AGENCY | unlimited (-1) | 200 (`AGENCY_GOD_CAP`) | Yes | Only if `HUNT_OWNER_AGENCY_ENABLED` | Yes | Yes | Yes |
| OWNER | unlimited (-1) | unlimited (-1) | Yes | Yes | Yes | Yes | Yes |

- `feature_overrides_json` keys: `hunt_owner`, `webhooks`, `export`, `cli_sync`, `proof_branding` (booleans). A `false` override wins over the plan rule.
- `custom_daily_limit`, `custom_monthly_limit`, `custom_god_limit`, `max_devices`, `bonus_unlocks`, `god_bonus` override defaults per user. `max_devices` clamp 1..50, default 2 (`DEFAULT_MAX_DEVICES`).
- OWNER may send `x-preview-tier: FREE|PRO|AGENCY|OWNER` to preview plan rules on `/api/auth/me`, `/api/leads`, `/api/leads/export`, `/api/leads/add-manual`, `/api/leads/hunt-owner`, `/api/leads/push-webhook`, `/api/leads/test-webhook`. Other plans: header ignored.
- Referrals: cap `REFERRAL_CAP` (5), bonus `REFERRAL_BONUS_UNLOCKS` (50 unlocks); OWNER referrer gets 3 god unlocks. Credit is applied during CLI lead sync after the referred account has a device.
- Branch members (`branch_id` set, non-manager) only list leads with their `branch_id`.

### Runtime answers requested in Stage 2 / Stage 5

| Question | Verified answer |
| --- | --- |
| `HUNT_OWNER_AGENCY_ENABLED` in runtime | `false` on live production (`/api/config` `feature_flags.HUNT_OWNER_AGENCY_ENABLED=false`). Default in code is `false`; can be overridden by env or D1 `meta.runtime_config_json`. Staging config sets `false`. |
| Email sign-in enabled / provider | Live `/api/config` reports `email_auth_enabled: true`. Code computes this as `true` when `RESEND_API_KEY` or `BREVO_API_KEY` is set (env), or via runtime override. Production `/api/auth/request-code` for a non-existent `.invalid` email returned the generic 200, confirming a provider is configured. Dispatch order: `RESEND_API_KEY` first (`api.resend.com`), then `BREVO_API_KEY` (`api.brevo.com`), sender `EMAIL_FROM` or `SUPPORT_EMAIL`. Exact provider identity is not exposed. |
| Canonical payment route | `POST /api/upgrades/request` (alias `/api/upgrade-requests`), session-authenticated; used by current `signup.html` and `workspace.html`. Legacy `POST /api/payments/submit` (and legacy action `submit_payment`) stays available for old clients and requires body `email`. |
| What `PAYMENTS_ENABLED` gates | Before this change: only exposed in `/api/config`, `/api/auth/me`, and admin config; it did not gate any server route. Now: both `POST /api/upgrades/request` and `POST /api/payments/submit` return `403 FEATURE_DISABLED` when false. Live production value: `true`. |
| Production payment rails / amounts | Prices: FREE `$0`, PRO `$29/mo`, AGENCY `$79/mo` (USD strings). Rails: bKash (BDT) number NOT configured, Nagad (BDT) number NOT configured, USDT TRC20 (USD) address NOT configured, Payoneer (USD) email configured (public in `/api/config`). `payment_instructions` is the generic text in `wrangler.toml`. No fixed local-currency amount is configured in code; `amount` is free text from the client (staging fixtures use synthetic BDT values). |
| CLI `/api/leads/batch` | Not live: no route in current Worker; live GET returns 404 `{"ok":false,"error":"not found"}`. CLI tries `/api/leads/sync`, then `/api/ingest`, then `/api/leads/batch` as last fallback. Only the first two are backed by the Worker. |
| Currency defaults | `paymentMethods`: bKash/Nagad `BDT`, USDT/Payoneer `USD`. `prices` are formatted USD strings. Country pack currency comes from `country_packs.currency` (seeded staging fixture `BDT`). Lead `deal_currency` defaults to `""`; branch totals sum `deal_value` without currency grouping (BE-25, unchanged). |
| `?email=` removal | Do NOT remove. Browser session routes ignore/reject it, but signed CLI query routes (`GET /api/leads`, `GET /api/dnc`) include `email` in the signed query, and signed `/api/leads/sync`/`/api/session` use body `email`. |

## 2. Authentication and account routes

### `GET /api/config`
- Auth: public. Rate limit: none. Synchronous.
- Success 200: see fixture in section 9. Keys: `ok, brand, latest_version, support_email, payment_instructions, socials{ig,x,tt,yt}, payment_methods{bkash,nagad,usdt,payoneer}, payment_rails[4], checkout_url, payments_enabled, email_auth_enabled, maintenance_mode, update_notice, prices{FREE,PRO,AGENCY,pro,agency}, feature_flags{PAYMENTS_ENABLED,PUBLIC_SIGNUP_ENABLED,EMAIL_AUTH_ENABLED,HUNT_OWNER_AGENCY_ENABLED}, flags{payments_enabled,public_signup_enabled,email_auth_enabled,hunt_owner_agency_enabled}`.
- No secrets exposed.

### `GET /api/health`
- Public. Returns `{"ok":true,"service":"rentasweep","version":"<LATEST_VERSION>","sandbox":"ok"}`.

### `POST /api/auth/request-code`
- Auth: public. Body `{email}`. Rate limit: outer `/api/auth` 10/min/IP + 3/email/15 min.
- 400 `INVALID_INPUT` (bad email); 503 `EMAIL_NOT_CONFIGURED` (no provider); 429 `RATE_LIMITED`.
- Success 200 (always generic for any syntactically valid email): `{"ok":true,"sent":true,"message":"If an account exists, a sign-in code was sent."}`.
- No user or suspended user: same generic response, no token created. Existing active or pending user: stores OTP+magic token (15 min) and emails the invitee. Synchronous.

### `POST /api/auth/signup`
- Auth: public. Body `{email, name?, referral_code?|referred_by?}`. CSRF not triggered (no cookie).
- Gate: `PUBLIC_SIGNUP_ENABLED=false` → `403 SIGNUP_DISABLED`; `SESSION_HMAC_SECRET` missing → 503 legacy `{"ok":false,"error":"SESSION_HMAC_SECRET is not configured"}`.
- 400 `INVALID_INPUT` (bad email/invalid JSON); existing account (any status) → 200 `{"ok":true,"existing":true,"email":...,"plan":...}` (no session, no email).
- New account: creates `users.status='pending'` (FREE), stores OTP+magic token (15 min), and sends the verification email. Success 200: `{"ok":true,"created":true,"verification_required":true,"email":...,"name":...,"plan":"FREE","redirect":"/verify","message":"..."}`. **No session cookie is set.**
- Email delivery not configured (`RESEND_API_KEY`/`BREVO_API_KEY` missing or `EMAIL_AUTH_ENABLED=false`) → `503 EMAIL_NOT_CONFIGURED`; provider send failure → `502 EMAIL_SEND_FAILED`. No account is activated until verification. Sync.

### `POST /api/auth/verify`
- Auth: public. Body `{email?, code?, magic?|token?}`. `email` optional when `magic` resolves the token row.
- 400 `SESSION_MISSING` (no credential); 403 `SESSION_MISSING` (no user or suspended); 401 `INVALID_CODE` / `SESSION_EXPIRED` (bad, used, expired token).
- Success 200: `{"ok":true,"email":"...","plan":"FREE"}` + session cookie. If the user is `pending`, verification sets `status='active', disabled=0` before the cookie is issued, so first verify or sign-in after verification activates the account. Token single-use. Rate-limited outer `/api/auth`. Sync.

### `POST /api/auth/logout`
- Auth: public (also accepts session cookie). Clears `rs_session` and `rs_admin_session` (Max-Age=0). Returns 200 `{"ok":true}`. CSRF applies when a session cookie is sent. Sync.
- Session cookie format: new sign-in, signup, and verify cookies use `rs_session=<userId>.<32-hex nonce>.<64-hex signature>`, signed over `<userId>:<tokenVersion>:<nonce>`. The legacy two-part format `<userId>.<signature>` (signed over `<userId>:<tokenVersion>`) remains accepted so existing sessions stay valid. Test fixtures and CLI cookie helpers may still construct the legacy form.
- Revocation: when a syntactically valid `rs_session` cookie is presented, the Worker inserts `revoked_session:<sha256(signature)>` into `sessions` (user id, created time). `sessionUserDetailed` rejects that signature, so replaying the logged-out cookie returns 401 `TOKEN_ROTATED`. Because new cookies have a random nonce, the next sign-in gets a different cookie that works normally. Revocation rows are kept for 31 days. No schema change.

### `GET /api/auth/me`
- Auth: session cookie required. CSRF n/a.
- Errors: 401 `SESSION_MISSING` / `TOKEN_ROTATED`; 403 `ACCOUNT_SUSPENDED`; 403 `EMAIL_NOT_VERIFIED` for pending accounts (mapped from `ACCOUNT_PENDING`).
- Response fields: `ok, email, plan, role, status, branch_id, branch_info{id,name,region_code,default_channels,commission_split_pct}|null, quota_used, quota_limit, quota_reset_at, god_tier_used, god_tier_limit, daily_stats{pitched_today,replied_today,demos_today,followups_due,proof_views_today}, agency_profile{agency_name,agency_contact,booking_url,webhook_url}, capabilities{...}, devices[{device_hash,device_id,device_name,last_seen_at}], feature_overrides{}, payout_hold, custom_daily_limit, custom_monthly_limit, custom_god_limit, max_devices, pending_upgrade_count, feature_flags{...}, preview_tier, territory_stats[{country,zone,c}], account{email,name,plan,role,status}, quota{plan,limit,remaining,daily_used,monthly_used}, flags{...lowercase}`.
- `capabilities` (BE-26, new): `{plan, quotas{limit,remaining,daily_used,monthly_used,daily_reset_at,monthly_reset_at}, god_tier{limit,used}, max_devices, branch_management, referral_cap, features{export,webhooks,hunt_owner,cli_sync,proof_branding,referrals,payments}}`.
- Plan gate: all plans; `x-preview-tier` for OWNER changes preview plan and capability `plan` (role/branch checks still use the real user). Quota read only. Sync.

### `POST /api/auth/profile`
- Auth: session. Body `{name}` (required, max 80).
- 401 `SESSION_MISSING`; 400 `INVALID_INPUT`; CSRF protected.
- Success 200 `{"ok":true,"email":"...","name":"..."}`. Sync.

### Device routes
| Route | Auth | Body / query | Success | Errors / notes |
| --- | --- | --- | --- | --- |
| `POST /api/auth/device/start` | Public | `{device_id?, os_info?}` | 200 `{ok:true,device_code,user_code:"RS-0000",device_id,expires_at}` (15 min) | Sync; no email. |
| `POST /api/auth/device/approve` | Session required | `{user_code?\|code?}` or query `?code=` / `?user_code=` | 200 `{ok:true,approved:true,email,plan,device_code,user_code}` | 401 `SESSION_MISSING`, 403 `ACCOUNT_SUSPENDED`, 404 `INVALID_CODE`, 410 `SESSION_EXPIRED`; CSRF; email alone is rejected. |
| `POST /api/auth/device/poll` | Public | `{device_code}` | Pending: `{ok:true,status:"pending"}`; approved: `{ok:true,status:"approved",device_token,email,plan}` | 404 `SESSION_MISSING` (bad code), 410 `SESSION_EXPIRED`, 403 `ACCOUNT_SUSPENDED` / `TIER_LOCKED` (device stolen/revoked/limit), 404 user missing. Deletes code after issue. |
| `POST /api/auth/device/revoke` | Session | `{device_hash?\|device_id?}` | 200 `{ok:true,revoked:<changes>}` | 400 `INVALID_INPUT`, 401 `SESSION_MISSING`; CSRF. |

Device start/poll/approve/revoke count toward outer `/api/auth` 10/min/IP.

## 3. Leads routes

### `POST /api/leads/sync` (alias `POST /api/ingest`)
- Auth: CLI HMAC signed body `{email, leads[], timestamp, nonce, signature}`. Signature = HMAC over canonical JSON without `signature`. `timestamp` is required and must be within ±120 s; `nonce` is required and single-use.
- Errors: 400 invalid JSON; 401 `SESSION_MISSING` "request signature required" or "request nonce required"; 401 `INVALID_CODE` bad signature; 401 `SESSION_EXPIRED` (missing/stale timestamp outside ±120 s); 401 `NONCE_REPLAY`; 403 `SESSION_MISSING` unknown/suspended/pending user; 403 `ACCOUNT_ON_HOLD`; 403 `FEATURE_DISABLED` (`cli_sync` override); 503 if secret missing.
- Limits: max 100 leads per call (`LEAD_BATCH_LIMIT`). DNC matches skipped (`skipped_dnc`). Dedupe by normalized domain+phone inside batch. Upsert `(user_id, place_hash)`. Does not change quota counters.
- Success 200: `{"ok":true,"synced":<n>,"skipped_dnc":<n>,"god_tier":<n>}`. Synchronous.
- `/api/leads/batch` is NOT a live route (404).

### `GET /api/leads`
- Auth: session cookie OR signed CLI query (`email, timestamp, nonce, signature`; signature covers all query params except `signature`). `timestamp` must be within ±15 minutes and `nonce` is single-use.
- Errors: 401 `{"ok":false,"error":"request signature required"|"request timestamp outside the 15 minute window"|"request nonce required"|"nonce replay rejected"|...}`; 403 `{"ok":false,"error":"session not found"}` for unknown, pending, or suspended accounts.
- Query params: `limit` 1..200 (default 50), `offset` ≥0, `track`, `zone`, `status` (`Demo` includes `Demo Sent`; `Lost` includes `Dropped`), `channel`, `hot_view=1|true`, `sniper=BURNING_AD_SPEND|RICH_NO_WEBSITE|DIRECT_MOBILE|RECEPTION`, `followup_due=1|true` (Pitched and pitched_at ≥3 days old), `q` (business_name/zone/normalized_domain LIKE), `sort=newest|views_desc|followup|friction_desc` (default friction_score DESC).
- Success 200: `{ok:true,leads:[...],count,total,monthly_used}`. Lead row fields from `LEAD_SELECT_COLUMNS` plus merged `payload_json`, `sniper_tags[]`, `followup_due`. Redaction: FREE hides Track C and GOD-TIER rows (`locked:true`, identity fields emptied, follower bucket/teaser); `quota.remaining===0` hides all rows; GOD-TIER over limit hidden. Branch members scoped to `branch_id`.
- Plan gate: FREE/PRO/AGENCY/OWNER (preview header for OWNER). Quota read only. Sync.

### `POST /api/leads/add-manual` (BE-22 fixed)
- Auth: session. CSRF protected. 401 `SESSION_MISSING`; 403 `ACCOUNT_ON_HOLD`.
- Body: `{url?|business_name|name, city?|zone?, country?, niche?, phone?, email?, secondary_phone?, place_id?, rating?, reviews?|reviews_count?, tier?}`. At least `url` or `business_name`/`name`.
- Dedupe: `place_hash = sha256(place_id || targetUrl || (businessName+"|"+city+"|"+phone).toLowerCase())`.
- Quota: new lead consumes 1 unlock (and 1 GOD-TIER slot if god tier) when `quota.remaining !== 0` and god limit allows. Existing lead update consumes **no** quota and returns `created:false, duplicate:true`. New lead when quota is 0: 403 `QUOTA_EXCEEDED`; god limit: 403 `GOD_TIER_LIMIT`.
- Behavior: optionally performs live external audit fetch (SSRF guarded, synchronous network call); 400 `INVALID_INPUT` on bad JSON/missing identity/blocked URL.
- Success 200: `{ok:true, created, duplicate, lead, id, proof_id, friction_score, audit{friction_score,leak_summary,defect_codes,money_leaks}, quota{plan,remaining}}`. `remaining` decremented only for new leads; unlimited plans report `-1`. Sync.

### `POST /api/leads/status`
- Auth: session. CSRF. Body `{place_hash?|proof_id?|id?, status, note?, deal_value?, deal_currency?, advance_followup?}`.
- 401 `SESSION_MISSING`; 400 `INVALID_INPUT` (invalid status or missing identifier). Statuses: `New, Pitched, Replied, Demo, Demo Sent, Closed, Lost, Dropped`.
- Effects: sets `pipeline_status`; `notes`, `deal_value` and `deal_currency` are changed only when present in the body (explicit empty value clears, omitted value is preserved). On `Pitched` sets `pitched_at` (if null), `next_followup_at` = now+2d (or +5d with `advance_followup`) and `followup_step` 1 (or 2); any other status clears `next_followup_at` and sets `followup_step=0` while preserving `pitched_at`.
- Success 200: `{ok:true,status,note,deal_value,deal_currency,followup_cleared,pitched_at,followup_due:false,next_followup_at,followup_step}`. No quota effect. Not rate limited. Sync.

### `POST /api/leads/bulk` (BE-23 fixed)
- Auth: session. CSRF. Body `{ids[] (max 100), status?, advance_followup?, suppress?[{domain?|website?, phone?}] (max 100)}`.
- 401 `SESSION_MISSING`; 400 `INVALID_INPUT` for invalid non-empty status.
- Effects: updates only rows owned by session user with the same follow-up scheduling as `/api/leads/status`; inserts DNC rows `reason:"bulk"` with user's branch; skips suppress entries without domain/phone.
- Success 200: `{ok:true, updated:<real rows changed>, requested:<ids sent>, suppressed:<real DNC rows inserted>, status, pitched_at, next_followup_at, followup_step, followup_due:false}`. No quota effect. Sync.

### `POST /api/leads/delete`
- Auth: session. CSRF. Body `{ids[]}` max 100.
- 401 `SESSION_MISSING`; 400 `INVALID_INPUT` (missing/too many/not array).
- Success 200 `{ok:true,deleted:<changes>}`; only own rows (`user_id = session user`). Sync.

### `GET /api/leads/export`
- Auth: session only. 401 `SESSION_MISSING`; 403 `ACCOUNT_ON_HOLD`; 403 `FEATURE_DISABLED` (`export` override false); 400 `INVALID_INPUT` bad format.
- Query: `format=json|csv` (default json), plus same filters/sort as `GET /api/leads`; max 2000 rows; redaction/plan gates apply (quota 0 hides all → empty export).
- JSON 200: `{ok:true,format:"json",count,leads}`. CSV 200: `text/csv`, `content-disposition: attachment; filename="rentasweep-leads.csv"`. CSV text cells that start with `=`, `-`, `@`, tab, or CR get a leading `'`; `+` cells get the same prefix unless they are phone-like (`^\+[0-9][0-9() .-]*$`, 6-20 digits, max 32 chars), so phone numbers stay exact. Sync. No `?email=` accepted.

### `POST /api/leads/pitch`
- Auth: session. CSRF. Body `{id?, business_name?, language?}` (`english|banglish|taglish`, default english).
- 401 `SESSION_MISSING`; 404 `NOT_FOUND` if id missing/not owned and no business_name.
- Success 200: `{ok:true,primary_channel,initial_pitch,footer,day3_followup,cold_email}`. No quota. Sync.

### `POST /api/leads/hunt-owner`
- Auth: session. CSRF. Body `{lead_id?|id?, url?}` (url or lead owned by user with website).
- Gates: 401 `SESSION_MISSING`; 403 `FEATURE_DISABLED` (`hunt_owner` override false); 403 `TIER_LOCKED` unless plan OWNER (or AGENCY when `HUNT_OWNER_AGENCY_ENABLED=true`); 400 `INVALID_INPUT` missing url.
- Behavior: synchronous SSRF-guarded fetch of `/`, `/about`, `/team`, `/leadership`; optional 3 Serper lookups if `SERPER_API_KEY`; writes owner fields to the lead when `lead_id` provided.
- Success 200: `{ok:true,candidates:[{name,title,url,confidence}],serp:bool}` (or empty candidates with `message`). No quota.

### `POST /api/leads/push-webhook`
- Auth: session. CSRF. Body `{ids[] (max 50), url?}` (defaults to user `webhook_url`).
- Gates: 401; 403 `FEATURE_DISABLED` (`webhooks`); 403 `TIER_LOCKED` unless AGENCY/OWNER (preview aware); 400 `INVALID_INPUT` bad/unsafe URL; 404 `NOT_FOUND` no owned leads.
- Behavior: sends via `ctx.waitUntil` (`fireWebhook`), SSRF guarded. Queued/async.
- Success 200: `{ok:<scheduled bool>, pushed:<count>}`.

### `POST /api/leads/test-webhook`
- Auth: session. CSRF. Body `{url?}`.
- Same gates as push-webhook; synchronous ping `POST {event:"webhook.test",timestamp}` via SSRF guard.
- 400 `INVALID_INPUT` blocked host; 502 `WEBHOOK_FAILED`; success 200 `{ok:true,sent:true,status,ping}`.

## 3A. Web discovery and provider status (Pass 4)

### `GET /api/providers`
- Auth: session cookie. CSRF n/a. Any signed-in account.
- Success 200: `{ok:true, key_storage:"server", user_keys_supported:false, priority:["serper","serpapi","duckduckgo"], modes:["api","hybrid","free"], providers:[{id,label,priority,configured,free,key_storage}]}`.
- The response never contains a provider key value. `configured` is a boolean from server environment secrets (`SERPER_API_KEY`, `SERPAPI_API_KEY`); DuckDuckGo is always `configured:true`, `free:true`. No user BYOK storage exists.

### `POST /api/discovery/jobs`
- Auth: session cookie + CSRF. Hold accounts get `403 ACCOUNT_ON_HOLD`. Creation is limited to 10 runs/minute/IP (`429 RATE_LIMITED`, `retry_after:60`).
- Body: `{location, category, country?, limit? (1..10, default 5), mode? ("api"|"hybrid"|"free", default "hybrid")}`. `location` and `category` are required and cleaned; invalid values give `400 INVALID_INPUT`.
- `mode=api` uses Serper then SerpApi only; with no server key it returns `503 PROVIDER_NOT_CONFIGURED` before creating a job. `hybrid` adds DuckDuckGo as free fallback. `free` uses DuckDuckGo only.
- Server behavior: inserts a `jobs` row (`job_type='discovery'`, status `queued` -> `running` -> `completed` or `failed`), runs the provider waterfall with a 10 s timeout per provider, normalizes and deduplicates results (place id, domain, phone digits, or name + address), skips Do Not Contact matches, and audits each website through the SSRF-guarded `auditExternal` / `scoreLead` / `auditLead` path (audit concurrency 3). Lead quota is not consumed until a candidate is saved.
- Success 200: `{ok:true, job:{id, job_type, status, location, category, country, mode, limit, query, provider_used, provider_attempts:[{provider,status,results?,reason?,error?}], counts:{found,unique,dnc_skipped,already_saved,audited}, error_summary, created_at, updated_at, candidates:[...]}}`.
- Candidate fields: `place_id, place_hash, proof_id, business_name, category, address, location, country, phone, website, normalized_domain, rating, reviews, source_provider, audit_status, friction_score, friction_band, leak_summary, defect_codes, money_leaks, primary_channel, already_saved`.
- `audit_status`: `audited` (score and findings from fetched HTML), `no_website` (canonical score 100, `no_site`), `blocked` (URL rejected by SSRF guard; `friction_score:null`, no findings), `unreachable` (fetch failed or empty body; `friction_score:null`, no findings). Score bands: 70-100 critical, 40-69 amber, below 40 green; higher is more friction.
- Provider failures do not claim success: failed attempts are recorded with controlled codes (`http_<status>`, `timeout`, `network_error`, `provider_error`). If every attempted provider fails, the response is still HTTP 200 with `ok:true`, `job.status:"failed"`, an `error_summary`, and no candidates. No key, provider body, stack trace, or SQL is returned.
- Saving a candidate uses the existing `POST /api/leads/add-manual` route, which applies quota, dedupe, hold checks, and audit policy.

### `GET /api/discovery/jobs`
- Auth: session cookie. Query `limit` 1..20 (default 5).
- Success 200: `{ok:true, jobs:[job summary without candidates]}` for the session user only, newest first.

### `GET /api/discovery/jobs/:id`
- Auth: session cookie. Success 200: `{ok:true, job:{..., candidates[]}}` only when `id` belongs to the session user; otherwise `404 NOT_FOUND`.

## 4. Other workspace features

### DNC
| Route | Auth | Body / query | Success | Errors / notes |
| --- | --- | --- | --- | --- |
| `POST /api/dnc` | Session OR signed CLI body (`email,timestamp,nonce,signature`; ±15 min, single-use nonce) | `{domain?\|website?, phone?, reason?, branch_id?}` | 200 `{ok:true,domain,phone}`; duplicate returns `{ok:true,duplicate:true,id}` | 401 `SESSION_MISSING` (bad/missing signature, stale timestamp, missing/replayed nonce, unknown or pending/suspended user); 403 `ACCOUNT_ON_HOLD`; 400 `INVALID_INPUT` ("domain or phone is required"); dedupes per user by normalized domain or phone; inserts `dnc_list` with user id and branch id (explicit or user's). No tier gate/quota. CSRF for session. |
| `GET /api/dnc` | Session OR signed CLI query (±15 min, single-use nonce) | none | 200 `{ok:true,entries:[{id,normalized_domain,phone,reason,created_at}]}` (max 200) | 401 `SESSION_MISSING` (bad/missing signature, stale timestamp, missing/replayed nonce, unknown or pending/suspended user); scoped to `user_id`; hold accounts can read. |
| `POST /api/dnc/delete` | Session only; CSRF | `{ids:number[]}` (max 100) | 200 `{ok:true,deleted:<changes>}` | 401 `SESSION_MISSING`; 403 `ACCOUNT_ON_HOLD`; 400 `INVALID_INPUT`; deletes only rows with matching `user_id` and id. |

### Agency profile
`POST /api/agency/profile` - session, CSRF.
- Body: `{agency_name? (80), agency_contact? (120), booking_url? (300), webhook_url? (300), rotate_api_key?}`.
- BE-24: explicit empty string clears a field. Non-empty `webhook_url` must be a safe `http(s)` URL (no loopback/private/metadata/credentials) or `400 INVALID_INPUT`; AGENCY/OWNER only (`403 TIER_LOCKED` for other plans when a non-empty webhook is sent); `webhooks` override false + `webhook_url` present → `403 FEATURE_DISABLED`.
- Tier rules: FREE → `403 TIER_LOCKED` for the whole route. PRO may save Proof Card branding fields (`agency_name`, `agency_contact`, `booking_url`) and clear `webhook_url`, but a non-empty `webhook_url` or `rotate_api_key` → `403 TIER_LOCKED`. AGENCY/OWNER have full access, including safe webhook URL and API key rotation.
- Success 200 `{ok:true,agency_name,agency_contact,booking_url,webhook_url,api_key?}` (`api_key` only when `rotate_api_key`). `api_key_hash` stored, raw key returned once. No quota.

### Branches
| Route | Auth | Body / query | Success | Errors / notes |
| --- | --- | --- | --- | --- |
| `POST /api/branches/mint` | Session manager (plan OWNER/AGENCY or role owner) | `{name (required), region_code?, default_channels?[], monthly_lead_cap?, branding_name?, branding_contact?, booking_url?, commission_split_pct? (clamped 0..100)}` | 200 `{ok:true,branch_id,branch{id,name,region_code,default_channels,commission_split_pct,status}}` | 401 `SESSION_MISSING`; 403 `TIER_LOCKED`; 400 `INVALID_INPUT`; CSRF. |
| `POST /api/branches/members` (BE-20/21 fixed) | Session manager; branch must be owned unless OWNER | `{branch_id, email, role:"branch_lead"\|"rep"}` | New account only: 200 `{ok:true,invited:true,email,role,branch_id,email_sent:true,expires_at}` | 401; 403 `TIER_LOCKED` non-manager; 404/403 `BRANCH_FORBIDDEN`; 400 `INVALID_INPUT`; 409 `ACCOUNT_EXISTS` for ANY existing account (role/branch/status untouched, suspended stays suspended); 503 `EMAIL_NOT_CONFIGURED`; 502 `EMAIL_SEND_FAILED` (rolls back new user/token). Never returns OTP, magic URL or token. Sends OTP + `PUBLIC_ORIGIN/verify?magic=...&email=...` to invitee email only. CSRF. |
| `GET /api/branches/summary` | Session manager OR admin secret | - | 200 `{ok:true,branches:[{branch_id,name,region_code,leads,pitched,closed_value,split_payout,commission_split_pct}]}` | 401 `SESSION_MISSING`; 403 `TIER_LOCKED`; OWNER/admin see all branches, AGENCY sees own only. `closed_value` sums `deal_value` for Closed with no currency split (BE-25 note). |

### Referrals
`GET /api/referrals` - session.
- 401 `SESSION_MISSING`. Success 200 `{ok:true, code:"RS-REF-XXXX", count, cap, credited, credits:[{referred_user_id,credit_kind,credit_amount,created_at}]}` (last 20). No tier gate. Sync.

### Upgrade request and payment history
| Route | Auth | Body / query | Success | Errors / notes |
| --- | --- | --- | --- | --- |
| `POST /api/upgrades/request` (canonical; alias `POST /api/upgrade-requests`) | Session; CSRF | `{plan? (normalPlan, default PRO), method?, transaction_id?\|trx_id?, contact_handle?, note?, amount?}` | 200 `{ok:true,status:"PENDING",transaction_id,method,methods{4},user_id}` | 401 `SESSION_MISSING`; 403 `FEATURE_DISABLED` if `PAYMENTS_ENABLED=false`; 409 `DUPLICATE_TRX` (provider=method or "manual" + trx_id); email always from session; inserts `upgrade_requests` PENDING and, with a transaction id, `payments` PENDING. Sync. |
| `GET /api/upgrades/mine` | Session | - | 200 `{ok:true,upgrade_requests:[...],payments:[...]}` (last 100 each, full rows) | 401 `SESSION_MISSING`. Sync. |
| `POST /api/payments/submit` (legacy; also legacy action `submit_payment`) | Public body `email` | `{email, trx_id, plan?, amount?}` | 200 `{ok:true,status:"PENDING",message}` | 403 `FEATURE_DISABLED` if `PAYMENTS_ENABLED=false`; 400 `{ok:false,error:"invalid json"\|"email and trx_id are required"}`; 404 `{ok:false,error:"create an account first"}`; 409 `{ok:false,error:"this TRX ID is already submitted"}`; writes `payments` provider `bkash_nagad`; optional Discord notify. Legacy shape has no `code`. |

### Proof cards and pages (not JSON API, preserved)
- `GET /p/:proof_id`: public Worker-rendered HTML; `seedpf78014` built-in demo; increments `proof_views` via `waitUntil` for non-bot GET; 403 if owner not active; 404 missing; plan-based branding/CTA. Source `run_worker_first` now includes `/p/*` so Cloudflare does not shadow it with the assets 404 page.
- `GET`/`HEAD` `/hq`, `/hq.html`, `/admin`, `/admin.html`: OWNER session required, otherwise branded cloaked 404; `/admin` redirects to `/hq` for OWNER.
- `GET /api/sandbox`: public, `niche/city/url`; outer 10/min + inner 20/min per IP; returns teasers or live audit; not a priority frontend route.

## 5. Error catalogue

| Condition | Status | Shape / stable code |
| --- | --- | --- |
| No/invalid session | 401 | `{"ok":false,"code":"SESSION_MISSING","message":"..."}` (legacy leads list uses `error`) |
| Rotated session | 401 | `TOKEN_ROTATED` |
| Suspended session | 403 | `ACCOUNT_SUSPENDED` |
| Pending (unverified) session route | 403 | `ACCOUNT_PENDING`; `/api/auth/me` returns `EMAIL_NOT_VERIFIED` |
| Account on hold | 403 | `ACCOUNT_ON_HOLD` |
| Maintenance (unsafe method, non-admin) | 503 | `MAINTENANCE_MODE` |
| Payload too large | 413 | `PAYLOAD_TOO_LARGE` |
| CSRF origin mismatch/missing | 403 | `CSRF_REJECTED` |
| Plan locked | 403 | `TIER_LOCKED` |
| Feature override off / payments or signup disabled | 403 | `FEATURE_DISABLED` / `SIGNUP_DISABLED` |
| Quota used | 403 | `QUOTA_EXCEEDED`; god limit `GOD_TIER_LIMIT` |
| Rate limit | 429 | `RATE_LIMITED` (+ `retry_after` on outer/request-code) |
| Invalid input/status/email/URL | 400 | `INVALID_INPUT` |
| Not found (lead/branch/device code) | 404 | `NOT_FOUND`, `BRANCH_FORBIDDEN`, `INVALID_CODE` |
| Duplicate transaction | 409 | `DUPLICATE_TRX` (upgrades) or legacy `error` string |
| Existing account invitation | 409 | `ACCOUNT_EXISTS` |
| Email provider missing/send failed | 503/502 | `EMAIL_NOT_CONFIGURED` / `EMAIL_SEND_FAILED` |
| Superseded token/expired device code | 401/410 | `INVALID_CODE` / `SESSION_EXPIRED` |
| Internal error | 500 | `{"ok":false,"error":"INTERNAL_ERROR"}` for unhandled (logged server-side, no `detail` exposed); handler-specific `INTERNAL` on sync |

## 6. Sanitized staging fixtures

All fixtures are synthetic `.invalid` records created by `tools/seed_staging.mjs`. No real customer data or credentials are shown.

### `GET /api/auth/me` - FREE fixture (abridged)
```json
{
  "ok": true,
  "email": "free@staging.rentasweep.invalid",
  "plan": "FREE",
  "role": "member",
  "status": "active",
  "branch_id": null,
  "branch_info": null,
  "quota_used": 0,
  "quota_limit": 15,
  "god_tier_used": 0,
  "god_tier_limit": 0,
  "agency_profile": { "agency_name": "", "agency_contact": "", "booking_url": "", "webhook_url": "" },
  "capabilities": {
    "plan": "FREE",
    "quotas": { "limit": 15, "remaining": 15, "daily_used": 0, "monthly_used": 0, "daily_reset_at": "2026-12-19", "monthly_reset_at": "2026-12" },
    "god_tier": { "limit": 0, "used": 0 },
    "max_devices": 2,
    "branch_management": false,
    "referral_cap": 5,
    "features": { "export": true, "webhooks": false, "hunt_owner": false, "cli_sync": true, "proof_branding": false, "referrals": true, "payments": true }
  },
  "feature_overrides": {},
  "payout_hold": 0,
  "pending_upgrade_count": 1,
  "max_devices": 2,
  "feature_flags": { "PAYMENTS_ENABLED": true, "PUBLIC_SIGNUP_ENABLED": true, "EMAIL_AUTH_ENABLED": true, "HUNT_OWNER_AGENCY_ENABLED": false },
  "quota": { "plan": "FREE", "limit": 15, "remaining": 15, "daily_used": 0, "monthly_used": 0 }
}
```

### `GET /api/leads?limit=2` - FREE fixture (redaction + locked row)
```json
{
  "ok": true,
  "leads": [
    { "id": 1, "track": "Track C", "business_name": "", "locked": true, "follower_bucket": "Follower count hidden", "teaser": "[LOCKED GOD-TIER] ..." },
    { "id": 2, "track": "Track A", "business_name": "Staging Open Lead", "zone": "Makati", "country": "Philippines", "status": "UNLOCKED", "friction_score": 48 }
  ],
  "count": 2,
  "total": 2,
  "monthly_used": 0
}
```

### `GET /api/branches/summary` - AGENCY fixture
```json
{
  "ok": true,
  "branches": [
    { "branch_id": 1, "name": "Staging Manila Branch", "region_code": "PH", "leads": 2, "pitched": 0, "closed_value": 2500, "split_payout": 500, "commission_split_pct": 20 }
  ]
}
```

### `GET /api/dnc` - AGENCY fixture
```json
{ "ok": true, "entries": [ { "id": 1, "normalized_domain": "donotcontact.example.invalid", "phone": "+639170000111", "reason": "asked on call", "created_at": "2026-12-19T..." } ] }
```

### `GET /api/referrals` - AGENCY fixture
```json
{ "ok": true, "code": "RS-REF-AG01", "count": 0, "cap": 5, "credited": false, "credits": [ { "referred_user_id": 5, "credit_kind": "unlocks", "credit_amount": 50, "created_at": "..." } ] }
```

### `GET /api/upgrades/mine` - PRO fixture (keys)
```json
{
  "ok": true,
  "upgrade_requests": [ { "id": 2, "user_id": 2, "email": "pro@staging.rentasweep.invalid", "plan": "PRO", "requested_plan": "PRO", "transaction_id": "STG-TRX-APPROVED-001", "method": "bkash", "status": "APPROVED", "admin_note": "" } ],
  "payments": [ { "id": 3, "user_id": 2, "provider": "bkash_nagad", "trx_id": "STG-TRX-APPROVED-001", "amount": "BDT 3000", "plan_requested": "PRO", "status": "APPROVED" } ]
}
```

## 7. Known contract gaps / risks (not changed without approval)

- `POST /api/payments/submit` accepts body `email` and is not session-authenticated (legacy). Use `/api/upgrades/request` for the new frontend.
- `POST /api/auth/signup` now requires email verification before a session; new accounts stay `pending` until `/api/auth/verify` succeeds. Signup returns 503 if no email provider is configured. Real provider delivery is NOT-VERIFIED locally.
- `GET /api/referrals` fixture earlier in handoff showed `count: 0` although a referral row exists because `count` reads `users.referrals_count` (fixture seed inserted referral row directly without incrementing the counter). Frontend should treat `count` as credited referral count.
- BE-25 DNC dedupe and delete are now implemented (`POST /api/dnc` duplicate rule, `POST /api/dnc/delete`). Currency-aware branch totals remain not implemented; branch closed value adds deal values as entered and the UI says so.

## Pass 4 final notes (canonical frontend migration)

- No API contract changed in the canonical frontend migration: all `/api/*`, `/p/:id`, `/hq`, `/install.sh`, `/install.ps1`, `/robots.txt`, `/sitemap.xml` paths and payloads are unchanged.
- `POST /api/discovery/jobs` additional behavior: a JSON body that is `null` or an array returns `400 INVALID_INPUT`; `limit` is an integer clamped to 1-10; a failing candidate audit becomes `audit_status: "unreachable"` (null score, no findings) without failing the job; provider HTTP/network/timeout/malformed-JSON failures and empty results are recorded as provider attempts before fallback; an all-failed provider run returns HTTP 200 with `job.status: "failed"` and `error_summary`.
- `GET /api/providers` returns `modes` (for example `["api","hybrid","free"]`) and `user_keys_supported: false` alongside configured booleans and priority; no key values.
- Front-end canonical routes (not API): `/`, `/docs`, `/privacy`, `/changelog`, `/status`, `/terms`, `/login`, `/signup`, `/verify`, `/device`, `/logout` serve the React public shell; `/workspace/*` serves the React workspace shell (except `/workspace/device` -> public shell); `/index.html` serves the public shell. The legacy frontend is removed; retired `/next*`, `/app*` and old `*.html` paths return the branded 404. Magic links (`/verify?magic=...&email=...`) are processed by the React Verify page; `return` and legacy `next` parameters are honored. `/hq`, `/hq.html`, `/admin`, `/admin.html`, `/p/:id` and shared Worker assets keep their routes.
- Final test counts: `tests/test_pass4.mjs` 51/51; `tests/test_html_audit.mjs` 16/16; `tests/test_worker_e2e.mjs` 394/394; `tests/test_frontend_integration.mjs` 57/57; `tools/verify_staging.mjs` 21/21.
