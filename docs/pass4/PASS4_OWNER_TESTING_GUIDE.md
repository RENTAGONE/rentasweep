# Pass 4 Owner Testing Guide (Android First)

Date: 2026-12-21. This guide is for the owner to test the real RentaSweep Starter. No production change is part of this guide.

## 1. Choose one test path

| Path | Needs | Result |
| --- | --- | --- |
| A. Cloudflare staging URL (best for an Android phone) | Cloudflare API token + account id, staging D1, email provider key (optional for passwordless test accounts) | A public `https://...workers.dev` URL you can open on your phone |
| B. Local run on a computer or Termux | Node 22.5 or newer, npm, Python 3.9+ (for CLI), a browser | `http://localhost:8787` on that machine, or on the phone if the server runs on the phone (Termux) |

**Blocked here:** no `CLOUDFLARE_API_TOKEN` or `CLOUDFLARE_ACCOUNT_ID` exists in this workspace. Cloudflare staging was not deployed. A working staging URL does not exist yet.

## 2. Path A: staging from your phone

### 2.1 Add secrets (one time)

- In Freebuff: Settings -> Project settings -> Secrets. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- If you use GitHub Actions, add the same two names in the GitHub repository secrets.

### 2.2 Create the isolated staging database

```bash
cd cloudflare_app
npx wrangler d1 create rentasweep-staging
# Copy the printed database_id into wrangler.staging.toml
```

### 2.3 Apply the schema to staging only

```bash
cd cloudflare_app
npx wrangler d1 execute rentasweep-staging --remote --config wrangler.staging.toml --file=./schema.sql
```

Never point staging commands at the production database `rentasweep`.

### 2.4 Set staging secrets

```bash
cd cloudflare_app
npx wrangler secret put SESSION_HMAC_SECRET --config wrangler.staging.toml
npx wrangler secret put ADMIN_SECRET --config wrangler.staging.toml
npx wrangler secret put RESEND_API_KEY --config wrangler.staging.toml    # or BREVO_API_KEY
npx wrangler secret put EMAIL_FROM --config wrangler.staging.toml
npx wrangler secret put SERPER_API_KEY --config wrangler.staging.toml    # optional, paid discovery
npx wrangler secret put SERPAPI_API_KEY --config wrangler.staging.toml   # optional, paid fallback
```

`SESSION_HMAC_SECRET` and `ADMIN_SECRET` must be long random values. Never reuse production secrets for staging tests.

### 2.5 Set the staging origin and deploy

1. Edit `cloudflare_app/wrangler.staging.toml`: set `PUBLIC_ORIGIN` to the staging URL (for example `https://rentasweep-staging.your-subdomain.workers.dev`).
2. Build and deploy:

```bash
cd frontend && npm ci --no-audit --no-fund && npm run build && cd ../cloudflare_app
npx wrangler deploy --config wrangler.staging.toml
```

3. Open the printed URL on your Android phone.

If you cannot run these commands from the phone, run them in the Freebuff terminal or on any computer. The secret values never go into a file, a command line or a chat message.

## 3. Path B: local run (no Cloudflare)

On a computer or in Android Termux:

```bash
pkg install nodejs-lts python git        # Termux only; skip on a computer
git clone <your repository> && cd rentasweep
cd cloudflare_app && npm ci --no-audit --no-fund && cd ..
cd frontend && npm ci --no-audit --no-fund && npm run build && cd ..
node tools/seed_staging.mjs
node tools/verify_staging.mjs
node tools/dev_server.mjs --port 8787 --db .staging/rentasweep-staging.sqlite
```

Open `http://localhost:8787/` in the Android browser (Termux) or on the computer.

- Node must be 22.5 or newer (`node -v`). If Termux reports an older Node, install Node 22 from a trusted source or use Path A.
- The dev server prints the local placeholder secrets. Never use them outside local tests.
- `PUBLIC_ORIGIN` defaults to `http://localhost:<port>` so local magic links point to the local server, not production. Set `PUBLIC_ORIGIN` explicitly only for a LAN IP or a different port.
- `/api/health` on the local dev server reports `1.1.2`.
- To use a real phone against a computer on the same Wi-Fi: the server listens on `0.0.0.0`; open `http://<computer-lan-ip>:8787/`. Set `PUBLIC_ORIGIN=http://<computer-lan-ip>:8787` so cookies and CSRF work.

## 4. Create a test account

There are no passwords. RentaSweep uses email one-time codes and magic links.

### On staging with an email provider key

1. Open `/signup` on the phone.
2. Enter a real test inbox you control.
3. Open the email, use the magic link or type the code on `/verify`.
4. You land in `/workspace/overview`.

Test that an expired or reused code and an old magic link fail.

### Local run without email (email auth is off by default)

Ask the local server for a test account and magic link:

```bash
curl -s -X POST http://localhost:8787/api/admin/users/provision \
  -H 'content-type: application/json' \
  -H 'x-admin-secret: dev-admin-secret' \
  -d '{"email":"owner-test@staging.rentasweep.invalid","plan":"PRO"}'
```

The response includes `code` and `magic_url`. Open `magic_url` in the phone browser, or open `/verify`, enter the email and the code.

- `plan` can be `FREE`, `PRO`, `AGENCY` or `OWNER`. Use `OWNER` to test `/hq`.
- These accounts are synthetic (`.invalid`). Real staging uses real email delivery.

Seeded fixture accounts in `docs/STAGING.md` also exist. Their passwordless sign-in requires computing a session cookie, which is a developer tool, not a phone workflow. Prefer `provision` for phone tests.

## 5. Page and feature checklist

Mark each line PASS, FAIL or NOT TESTED. Note the URL and what you saw.

### Public pages

- [ ] `/` loads on the phone. The audit form works with a real public website URL.
- [ ] `/docs`, `/changelog`, `/status`, `/privacy`, `/terms` load directly and after refresh.
- [ ] `/status` shows a live health check result.
- [ ] A retired URL such as `/next/`, `/login.html` or `/workspace.html` shows the branded 404, not an old page.
- [ ] `/p/<proofId>` opens a public Proof Card from a saved lead (copy the link from the lead drawer).

### Authentication

- [ ] `/signup` creates an account and sends a code or magic link (staging with email key).
- [ ] `/login` sends a code for an existing account.
- [ ] `/verify` accepts the code once; a reused or expired code fails.
- [ ] The magic link signs in and removes the token from the address bar.
- [ ] Refreshing a workspace page keeps you signed in.
- [ ] `/logout` signs out; opening `/workspace/overview` then goes to `/login`.
- [ ] `/device` and `/workspace/device?code=RS-ABCD` show the device page and prefill the code.
- [ ] With the CLI: run `rentasweep login`, open the printed link, approve the code, and confirm the CLI finishes sign-in.

### Workspace

- [ ] `/workspace/overview` shows plan, quota and summary data.
- [ ] `/workspace/leads` lists saved leads. Reload the page; the leads remain.
- [ ] Open a lead row: the drawer shows audit facts, findings, status, notes, pitch and Proof Card link.
- [ ] Add a lead by hand. Add the same lead again; the duplicate message appears and quota does not drop twice.
- [ ] Change status, add a Do Not Contact entry, export CSV, and delete a test lead.
- [ ] `/workspace/tools` shows the available tools for the account.
- [ ] `/workspace/account` shows the account, plan, devices and sign-out control.
- [ ] `/workspace/agency` shows branch tools for an AGENCY/OWNER account; a PRO account does not get branch controls.

### Discovery and saving

- [ ] `/workspace/connections` shows the provider waterfall. Configured providers show `Configured on server`; no key value appears in the page or browser network response.
- [ ] `/workspace/discovery` shows the correct provider readiness.
- [ ] Run a job with `hybrid` mode using 5 businesses.
- [ ] Confirm the job result shows the provider used, counts, candidate rows, audit status and score band.
- [ ] Tap `Save to workspace` on a candidate. Confirm the success message and one quota use.
- [ ] Run the same job again. Already saved candidates show `Saved` or an already-saved count.
- [ ] Reload the page. The recent run can be reopened and still shows its candidates.
- [ ] Open `/workspace/leads`. The saved candidates are present.

**External keys:** `api` and `hybrid` paid steps need `SERPER_API_KEY` and/or `SERPAPI_API_KEY` on the Worker. Without keys, `hybrid` and `free` use DuckDuckGo; that host can block requests. A failed job with recorded provider attempts is an honest result, not a product crash.

### Audits and Proof Cards

- [ ] Landing page: run an audit on a real business website. Confirm a score from 0 to 100 and findings appear.
- [ ] A site with no website or a blocked/private URL is not scored; the message is honest.
- [ ] Open a saved lead drawer and copy its Proof Card link. Open it in a private tab; it loads without a session and shows the findings.
- [ ] Refresh the Proof Card; the view counter path does not break the page.

### Connections

- [ ] `/workspace/connections` shows modes `api, hybrid, free`, key storage rule and setup secret names.
- [ ] With Serper configured, Serper shows configured and ready. With no keys, paid providers show not configured and DuckDuckGo shows always available.
- [ ] No secret value appears anywhere in the page source or `/api/providers` response.

### OWNER `/hq`

- [ ] Signed out or as a non-OWNER account: `/hq` returns a plain 404 page.
- [ ] As an OWNER account: `/hq` shows the owner unlock gate.
- [ ] Wrong admin secret fails. Correct `ADMIN_SECRET` unlocks the console.
- [ ] The owner console lock works, and an old admin session no longer works after lock.
- [ ] Do this test on staging only, with synthetic users.

### Android layout and accessibility

- [ ] No horizontal scrolling on the phone in portrait at about 360-390 px wide on `/`, Discovery, Connections and Leads.
- [ ] Buttons are large enough to tap; dialogs close with the close button and Escape or the Android back action where supported.
- [ ] Turn on the phone screen reader (TalkBack) and check the main flows: sign-in, Discovery, Save, Leads, sign-out.
- [ ] Test in Chrome on Android. If you can, also test Firefox or Samsung Internet.

## 6. Features that need external services

| Feature | Needs | If missing |
| --- | --- | --- |
| Signup / login email code and magic link | `RESEND_API_KEY` or `BREVO_API_KEY`, `EMAIL_FROM` | Email auth is reported off. Signup is disabled in the UI. Use local `provision` only for local tests. |
| Paid web discovery | `SERPER_API_KEY`, optional `SERPAPI_API_KEY` | Paid providers show not configured. Hybrid/free fall back to DuckDuckGo, which may be blocked. |
| Free discovery | Public DuckDuckGo HTML response | Provider error is recorded in the job. |
| Website audits | Public reachable website (server fetches it) | Blocked, private or unreachable websites are not scored. |
| Staging URL | Cloudflare API token, account id, staging D1 | No staging URL exists; use Path B. |
| Payments/upgrades | Owner-reviewed payment setup (`PAYMENTS_ENABLED`, payment handles) | Upgrade request stays pending; no payment success is simulated. |
| Public Proof Card | A saved lead with a `proof_id` | No card link until a lead exists. |

## 7. Known limits for this test round

- Web discovery runs synchronously. A request can take several seconds; the limit is 10 businesses per web job.
- Live Serper, SerpApi and DuckDuckGo results, real email delivery and Cloudflare staging behavior are not verified yet.
- The Starter has no background job queue, no provider balance display, and no browser-stored provider keys.
- Branch invite UI, real outreach sending, and checkout success are not part of this frontend.
- The CLI remains a first-class product. Use `rentasweep --doctor`, `rentasweep login`, `rentasweep sweep --place "Banani" --niche "dentist" --limit 10 --free --yes`, `rentasweep sync`, and `rentasweep status` to check it. Windows PowerShell, Termux and macOS binary runs still need real-device checks.
- A Master Project Vault file does not exist in this repository or workspace.

## 8. What to send back

For each failed item, send:

1. The URL (remove personal data).
2. What you tapped.
3. What you expected.
4. What you saw (screenshot or exact message).
5. Whether it was staging or local, and on which phone/browser.

Then stop. Production deploy needs a separate explicit approval after staging results are recorded.
