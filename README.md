# RentaSweep by RENTAGONE v7.1

A full stack B2B lead platform in one repository:

1. `cloudflare_app/` - Cloudflare Worker API, D1 database, and the dark web portal
   (landing page with a live audit sandbox, customer CRM workspace, owner console).
2. `client_v7_1/` - the hardened Python thin client, plus the Nuitka release workflow
   and the one line installers.
3. `owner_data/` - the private 20 country pack file used by the owner.

One `git push` deploys the Worker and the static portal together through the
Cloudflare Git integration.

## What changed from v7.0

| Area | v7.0 problem | v7.1 fix |
| --- | --- | --- |
| Track C queries | Chained negative URL operators and a mandatory dial code quote returned zero results on DuckDuckGo | Positive queries built from local mobile prefixes, with post, reel, group and event URLs filtered in Python |
| Query credits | A niche term such as `dental implant center` became `<term> Center` and spent two credits on one intent | `discovery.py` normalizes terms, collapses duplicated `center`, and emits one query per term and zone |
| Free mode | `ddgs.py` returned nothing without a paid key | Local directory and listing parsing extracts phone, address, rating and reviews, plus a local pack retry |
| Quality floor | 4.5 stars and 20 reviews filtered out real Dhaka and Manila clinics | 3.8 stars and 3 reviews, still configurable |
| Revenue claims | Fake monthly revenue estimates from review counts | Removed. A factual 0 to 100 conversion friction score with the exact evidence per defect |
| Contact routing | `wa.me` links were generated for landlines | WhatsApp only on a confirmed mobile number, otherwise `tel:` plus Messenger and Instagram DM |
| Pitch copy | Generated pitch templates and AI site prompts | Removed. One clean `fact_sheet_<slug>.json` per lead instead |
| Python floor | 3.10 | 3.8 |
| Packaging | Readable source shipped to buyers | Nuitka standalone binaries per OS and CPU, attached to GitHub Releases |

## Repository layout

```
rentasweep-cloud-v7-1/
  cloudflare_app/
    wrangler.toml          Worker + D1 binding + static assets
    schema.sql             Indexed D1 schema
    src/worker.js          Full edge API
    public/                index.html, app.html, admin.html, assets/
  client_v7_1/             Thin client source
  owner_data/              Private country_packs.json (owner only)
  install.sh, install.ps1  One line installers
  .github/workflows/       Nuitka binary build and release
  tests/                   Offline Python and Node suites
```

## Run the portal locally (no Cloudflare account)

Node 22.5 or newer is the only requirement, because the dev server uses the
built in `node:sqlite` module as a stand in for D1.

```bash
node tools/dev_server.mjs --port 8787
```

It creates `dev.db`, applies `cloudflare_app/schema.sql`, seeds all 20 country
packs from `owner_data/country_packs.json`, serves `cloudflare_app/public`, and
routes `/api/*` plus the installers through the real Worker fetch handler. Same
code as production, no Wrangler and no network.

- Portal: `http://localhost:8787/`
- Workspace: `http://localhost:8787/app.html`
- Owner console: `http://localhost:8787/admin.html` (header secret `dev-admin-secret`)

Development secrets are printed at startup and live only in this process. Set
`SESSION_HMAC_SECRET`, `ADMIN_SECRET` or `LS_WEBHOOK_SECRET` in the environment
to override them for a local client test. `dev.db` is git ignored.

## Local verification

```bash
cd tests && python -m unittest discover -s . -p "test_v7_1.py" -v
node tests/test_worker.mjs
node tests/test_worker_e2e.mjs
node --check cloudflare_app/src/worker.js
cd client_v7_1 && python main.py --doctor --plain
python main.py --version
```

Expected: 48 Python tests pass, 9 Worker unit tests pass, 71 Worker end to end
checks pass, doctor reports 26 checks and 0 failures, and the version prints
`RentaSweep by RENTAGONE v7.1.0`.

`tests/test_worker_e2e.mjs` loads `schema.sql` into `node:sqlite`, adapts the D1
API surface, and drives the real Worker fetch handler: signed session, nonce
replay, stale timestamp, the two device cap, trial stacking, FREE redaction and
the 15 a day cap, PRO unlock, signed lead sync and list plus a tampered query, payment approval, LemonSqueezy
signature, admin guards, pack upload, sandbox, installers and CORS preflight.

## Deploy

Read `DEPLOYMENT_CHECKLIST.md`. It is a numbered Cloudflare and GitHub sequence
that ends with a live portal, a signed session, and a compiled client release.

## Plans

| Plan | Limit | Notes |
| --- | --- | --- |
| FREE | 15 unlocked leads per rolling UTC day | Track A and B full contact data in the top 5 Tier-1 zones. Track C and GOD-TIER stay blinded |
| PRO | 1500 leads per calendar month | Track C unlocked, all 20 packs, cloud CRM |
| AGENCY | Unlimited | White label, priority webhooks, owner review |
| OWNER | Unlimited | Pack upload and admin console |

Blinded rows are redacted on the server with JavaScript and SQL, not in the
client. A patched client cannot reveal a hidden name, phone or email, and the
follower count is bucketed so a locked row cannot be reverse searched.

## Data safety

- No database, log, account file, secret or `.env` is included in this archive.
- `serp_config.json`, `rentagone_account.json` and any `*.db` file are ignored.
- The client pack file is a `remote_only` stub. Full coordinates live in
  `owner_data/country_packs.json` and in D1, never in a buyer build.
- Every secret is set with `wrangler secret put`, never committed.
