# Product Behavior Rules

## 1. Public website and pricing

- Landing explains what RentaSweep does, who it is for, how discovery and auditing relate, how to start, and what plans cost. It must not use invented logos, testimonials, statistics, or revenue claims.
- Live website audit box accepts http/https URLs, calls `/api/sandbox`, and shows only a real returned score and findings. It states that automated findings may be wrong and that a result is not carried into a new account.
- The illustrative lead preview is labelled as illustrative and contains no real businesses, scores, or counts.
- Prices come from `/api/config` (`prices.PRO`, `prices.AGENCY`). Free is $0. Upgrade happens inside the workspace. Never show an unconfigured payment rail.
- Public CTAs lead to real routes. The Docs page lists real install commands, device pairing, HMAC secret requirement, sweep, sync, status, leads, export, DNC, update, and troubleshooting instructions.
- The canonical public `/` is indexable with description, canonical `/`, OG/Twitter image `/og-card.png`, favicon, and manifest; workspace HTML stays `noindex`. Individual client-side sections do not have separate canonical URLs. The legacy frontend is removed; retired `/next*` paths return the branded 404. Brand assets follow `docs/design-system/brand_assets.md`; no screenshots or test bloat go into public assets.
- When `email_auth_enabled=false`, hide Log in and Create account in the public header, hide the landing Create account CTA with an unavailable note, and disable the signup form with a truthful banner.

## 2. Authentication and accounts

- Accounts use email and one-time codes or magic links. No passwords.
- Signup requires email verification before a session: new signup creates a pending FREE account, sends a 6 digit code plus magic link, and returns no session cookie. Existing email returns a generic "account already exists" message with no session and no email. Without a configured email provider or with email auth off, new-account signup returns 503 `EMAIL_NOT_CONFIGURED`. Pending accounts cannot authenticate (`ACCOUNT_PENDING`; `/api/auth/me` returns `EMAIL_NOT_VERIFIED`). Verify or sign-in code success activates the pending account before issuing the session cookie.
- Sign-in codes and magic links expire in 15 minutes and are single use. Verify errors are generic to avoid account enumeration.
- Device pairing: `rentasweep login` prints a code and approval link. A signed-in user approves the code. Poll returns a device token and saves the account file with mode 0600. Device limit is enforced server-side.
- Logout clears cookies and revokes the presented browser session signature. CLI logout removes the local account file; it does not revoke the device row from the server (the user can revoke it on the Account page).
- Suspended accounts see an error state. Hold accounts can read but cannot write or export. Maintenance mode blocks unsafe API calls and shows read-only state.

## 3. Workspace overview, leads, and drawer

- Overview uses real `/api/auth/me` data and, where loaded, real leads/usage. No fabricated graphs or metrics. New accounts see onboarding and clear next actions.
- Leads supports server filters: search `q`, status, channel, sort (friction/newest/views/follow-up), sniper tags, follow-up due, Proof Card viewed, page size, and offset. Only expose filters the Worker supports.
- Lead detail drawer shows business identity, location, niche, rating, score with band and polarity note, parsed audit findings and codes, contact channels, phone routing labels from server tags, pitch templates, status/note/deal/follow-up editor, Proof Card link and views, decision-maker section when capability allows, notes and sync record.
- Saving status updates only fields present in the body; note, deal value, and currency persist. Marking Pitched schedules follow-up; another status clears scheduled follow-up while keeping `pitched_at`.
- Add lead by URL and/or name runs a real audit and consumes one unlock for a new lead. Duplicate updates without consuming quota. A no-website lead is intentionally score 100 (maximum friction).
- Bulk actions: set status, send to webhook (if capability), add to DNC, delete. Max 100 ids. Results report real changed counts.

## 4. Tools, Agency, Account, upgrades

- Tools: CLI install commands, DNC list with add and remove, referrals when allowed, webhook test when capability allows.
- DNC: per-user dedupe on domain or phone; remove entries on Tools. Sweeps skip DNC domains and phones. Bulk DNC skips existing duplicates and reports inserted count.
- Agency: profile fields and branch creation/summary for plans with branch management. FREE is denied the whole profile route (`TIER_LOCKED`). PRO may save Proof Card branding fields (`agency_name`, `agency_contact`, `booking_url`) and clear `webhook_url`, but a non-empty webhook URL or API key rotation is `TIER_LOCKED`; AGENCY/OWNER have full access. PRO sees "Not available on your plan" on direct navigation for agency-only controls. Branch closed value adds deal values without currency grouping (documented limitation).
- Account: profile name, email (read-only), paired devices with revoke, plan/quota/GOD-TIER usage, reset dates, upgrade request form with only configured rails, and upgrade/payment history.
- Upgrade: submitting a request does not upgrade the plan. Owner approval in HQ changes plan state. Never simulate payment success.

## 5. Audit and Proof Cards

- Score polarity: 70-100 Critical, 40-69 Amber, below 40 Green. Higher means worse friction. Explain this everywhere.
- Findings come from actual page checks (no website, HTTP, broken SSL, dead links, missing CTA, missing local schema, heavy page, missing mobile viewport, slow response, ad pixels, rich/no website, mobile/reception signals). Each finding has a code, label, and plain-English impact. No invented revenue loss.
- Proof Card `/p/:proof_id` is public and uses persisted lead/audit data. It must not show notes, deal value, account email, or private data. Views increment asynchronously for non-bot GET. Invalid ID returns 404; inactive owner returns 403. Branding follows plan capability.

## 6. CLI

- Commands: `login`, `status`, `logout`, `sweep`, `sync`, `leads`, `dnc list|add`, `export`; flags `--version`, `--doctor`, `--api`, `--account`, `--hmac-secret`, `--serp-key`, `--json`, `--compact`, `--wide`, `--demo`, `--yes`. `sweep` also supports `--country`, `--zone`, `--place`/`--city`, `--niche`, `--limit`, `--deep`, `--mode`, `--free`. `export` supports `--format csv|xlsx|json` and `--out`.
- Install requires Python 3.9+ and uses an isolated venv with `rich`, `requests`, and `openpyxl`. Launchers are `rentasweep` and compatibility alias `rentagone`. Do not install `rg` because it collides with ripgrep.
- Sweeps run locally, audit public sites, queue leads, sync in batches via signed routes, and read back server scores/channels. Free Mode needs no key. SerpApi mode uses the user's own key.
- CLI output must reflect real server responses. A rejected sync exits nonzero and keeps queued leads. `--doctor` reports missing API, secret, or account as failures until setup is complete.
- Account and config files stay in the user's working folder (or overrides). Re-running the installer updates the program without deleting them.

## 7. Exports

- Workspace export uses `GET /api/leads/export` with active filters, max 2000 rows, server redaction and plan gates. CSV is UTF-8 with attachment filename.
- CLI export fetches authorized leads, skips locked rows, and writes CSV/JSON/XLSX to `--out`. Validate files by opening them with independent parsers.
- CSV/XLSX text cells that start with `=`, `-`, `@`, tab, or CR get a leading apostrophe `'`. Leading `+` is prefixed unless the value is phone-like (`^\+[0-9][0-9() .-]*$`, 6-20 digits, max 32 chars), so phone numbers keep `+`. Non-phone `+` formulas are neutralized. JSON exports keep raw values; XLSX numeric cell types stay numeric. Worker, CLI, and legacy CSV export share this rule.

## 8. HQ and operator duties

- `/hq` is OWNER-only. It must keep server-side protection and cloaked 404 for others. Review users, upgrades, payments, packs, and session rotation through authorized endpoints.
- Support email shown in legal and error pages comes from runtime `support_email`. Keep legal copy aligned with actual data behavior.

## 9. Documentation and support

- Customer docs must match real commands and routes. Do not publish placeholder download URLs or describe an unimplemented feature as available. State limitations honestly. Support channel is the configured support email.
