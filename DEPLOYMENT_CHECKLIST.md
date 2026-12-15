# CLOUDFLARE + GITHUB DEPLOYMENT CHECKLIST

Work top to bottom. Each step states the exact command and what you should see.
Nothing here needs a local web server: Cloudflare builds the Worker, and the
GitHub workflow builds the client binaries.

---

## A. Repository

**1. Create the GitHub repository**

Push this folder as the repository root. The file `cloudflare_app/src/worker.js`
and the folder `cloudflare_app/public/` must both be present at the paths shown.

```bash
git init
git add .
git commit -m "RentaSweep by RENTAGONE v7.1"
git branch -M main
git remote add origin git@github.com:YOUR-USER/rentasweep.git
git push -u origin main
```

Expected: the repository shows `cloudflare_app`, `client_v7_1`, `owner_data`,
`install.sh`, `install.ps1` and `.github/workflows`.

**2. Confirm no secret is committed**

```bash
git ls-files | grep -E "\.env|serp_config|account|\.db$"
```

Expected: no output.

---

## B. Cloudflare Worker and D1

**3. Create the D1 database**

```bash
cd cloudflare_app
npx wrangler login
npx wrangler d1 create rentasweep
```

Expected: Wrangler prints a `database_id`. Copy it.

**4. Paste the database id**

Open `cloudflare_app/wrangler.toml` and replace
`REPLACE_WITH_YOUR_D1_DATABASE_ID` with the id from step 3.

**5. Apply the schema**

```bash
npx wrangler d1 execute rentasweep --remote --file=./schema.sql
```

Expected: statements execute for `users`, `devices`, `leads`, `country_packs`,
`payments`, `sessions`, `events` and `meta`, plus their indexes.

**6. Set the Worker secrets**

```bash
npx wrangler secret put SESSION_HMAC_SECRET
npx wrangler secret put ADMIN_SECRET
npx wrangler secret put DISCORD_WEBHOOK        # optional
npx wrangler secret put LS_WEBHOOK_SECRET      # optional
npx wrangler secret put CHECKOUT_URL           # optional
```

Use long random values. `SESSION_HMAC_SECRET` is the same value you paste into
the thin client, so store it in your password manager now.

**7. Deploy once**

```bash
npx wrangler deploy
```

Expected: a `workers.dev` URL. Open `/api/health` and confirm
`{"ok":true,"service":"rentasweep","version":"7.1.0"}`.

**8. Connect the Git integration**

Cloudflare dashboard: Workers and Pages, Create, Connect to Git, choose the
repository, then set:

- Build command: leave empty
- Deploy command: `npx wrangler deploy`
- Root directory: `cloudflare_app`

Then, in the Worker settings, attach the D1 binding `DB` to `rentasweep` if the
dashboard asks. Add each secret from step 6 again in Settings, Variables and
Secrets if the Git build uses a separate environment.

Expected: every push to `main` redeploys the Worker and the static portal.

**9. Set the public origin**

In `wrangler.toml`, set `PUBLIC_ORIGIN` to your final origin (custom domain or
the workers.dev URL), then redeploy. This value controls CORS for the portal.

---

## C. Owner data

**10. Upload the country packs**

Open `https://YOUR-DOMAIN/admin.html`, paste `ADMIN_SECRET`, click Connect, then
drag `owner_data/country_packs.json` onto the uploader.

Expected: `20 packs` and `400 zones` reported, and the edge cache is purged.

**11. Verify the packs are served**

A session request must carry an HMAC signature, so an unsigned curl call is
rejected by design with `request signature required`. Verify through the portal
instead: open `/app.html`, sign in with the backend URL, your email and the
`SESSION_HMAC_SECRET`, and confirm the workspace loads with a plan badge.

Expected: the portal verifies the response signature in the browser, the
workspace opens, and the quota meters show the plan limit. In D1,
`SELECT COUNT(*) FROM country_packs` must return 20.

If you prefer curl, sign the body without the `signature` field:

```bash
python3 - <<'EOF'
import hashlib, hmac, json, secrets, datetime
secret = "YOUR_SESSION_HMAC_SECRET"
body = {
    "action": "session",
    "email": "owner@example.com",
    "license_key": "",
    "device_id": "verify-device-1",
    "device_name": "curl",
    "timestamp": datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
    "nonce": secrets.token_hex(16),
    "requested_country": "",
}
canonical = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
body["signature"] = hmac.new(secret.encode(), canonical.encode(), hashlib.sha256).hexdigest()
print(json.dumps(body))
EOF
```

Post that JSON to `/api/session`. Expected: `payload.unlocked_packs` with 20
packs and `payload.account.plan`.

**12. Promote your own account**

In the owner console, use Key management with your email and plan `OWNER`.
Sign in again on the client. Expected: unlimited quota and all packs.

---

## D. Payments

**13. Manual bKash and Nagad**

No setup needed. The landing page checkout modal posts a TRX id to
`/api/payments/submit`, and the owner console lists it as pending. Approving a
row mints a license key and shows it once.

**14. LemonSqueezy (optional)**

In LemonSqueezy, create a webhook pointing at
`https://YOUR-DOMAIN/api/webhooks/lemonsqueezy`, subscribe to `order_created`
and `subscription_updated`, then set the signing secret with
`npx wrangler secret put LS_WEBHOOK_SECRET`.

Expected on a test purchase: the Worker mints a key, records the payment, and
sends one Discord alert.

---

## E. Client binaries

**15. Point the installer at your release assets**

In `cloudflare_app/wrangler.toml`, set `DOWNLOAD_BASE` to

```
https://github.com/YOUR-USER/rentasweep/releases/latest/download
```

Redeploy.

**16. Build the binaries**

Create a tag:

```bash
git tag v7.1.0
git push origin v7.1.0
```

Expected: GitHub Actions runs `build-client-binaries`, compiles four Nuitka
binaries (Windows x64, macOS arm64, Linux x64, Linux arm64) and publishes a
release with all four attached.

**17. Verify the install line**

```bash
curl -fsSL https://YOUR-DOMAIN/install.sh | sh
rentagone --version
rg --version
```

Expected: `RentaSweep by RENTAGONE v7.1.0` twice, and the binaries are compiled
executables with no readable `.py` files.

---

## F. End to end acceptance

**18. Free plan redaction**

Run a sweep in the client, open Cloud sync, confirm the panel reports unlocked
and locked counts. In the portal, Track C and GOD-TIER rows must show
`[LOCKED ...]` teasers with a bucketed follower count and no name, phone or
email.

**19. Quota reset**

Run 15 unlocked leads, then one more. The 16th must come back locked until
00:00 UTC. Confirm `daily_reset_at` in D1 moved to today.

**20. Device lock**

Sign in from a third browser or machine with the same license. Expected: HTTP
403 with "Device limit reached". Reset the slot in the owner console.

**21. Fact sheet**

Open one CRM row and click JSON. Expected: `fact_sheet_<name>.json` with
`conversion_friction`, `defect_evidence` and no revenue estimate, no pitch copy.

**22. Installer on Windows**

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Expected: install into `%LOCALAPPDATA%\RentaSweep`, and `rentagone` plus `rg`
resolve in a new terminal.

---

## Troubleshooting

- `SESSION_HMAC_SECRET is not configured`: set the secret in step 6, then
  redeploy.
- `signature rejected`: the client secret and the Worker secret differ, or the
  client clock is more than 15 minutes out.
- Empty `unlocked_packs`: the pack upload in step 10 did not run, or
  `allowed_countries` on the user excludes every pack.
- `assets binding missing`: `wrangler.toml` must keep `binding = "ASSETS"` under
  `[assets]`.
- A 403 from the Git build but success from local deploy: the secrets were set
  on a different Worker environment. Set them again in the dashboard.
