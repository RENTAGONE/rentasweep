# Pass 5 Product Inventory

## Public web pages (`frontend/src/features/site`)
- `/` Landing: positioning, live public audit form, workflow, score bands, plans teaser, FAQ (includes the conservative WhatsApp answer), footer.
- `/product` Product overview: audience, capability groups, operating modes, boundaries.
- `/how-it-works` Workflow: discover, inspect, audit, prioritize, contact, Proof Cards, CLI mention.
- `/pricing` Plan comparison from verified entitlement definitions and monthly prices.
- `/docs`, `/changelog`, `/status`, `/privacy`, `/terms`.
- Auth and access: `/login`, `/signup`, `/verify`, `/device`, `/workspace/device`, `/logout`.
- Proof Card: `/p/:proofId` (Worker-rendered, existing infrastructure preserved).

## Customer workspace (`frontend/src/features/app`)
- Shell (`AppShell.tsx`): logo lockup, grouped navigation, plan badge, Owner HQ link for OWNER, mobile scrollable nav, skip link, command palette (`CommandPalette.tsx`, Ctrl/Cmd+K: page search, theme toggle, docs, owner link).
- `/workspace` Overview: sign-in state, open leads, authoritative quota, follow-ups due, proof views, recent discovery runs, follow-ups due list, first-run empty state.
- `/workspace/discovery`: location, country, category, limit, mode, provider status, job start/refresh, result candidate cards with listing URL, phone state and social evidence, Save all eligible, save single candidate.
- `/workspace/leads`: search, filters (status, channel, sniper tags, follow-up due, proof viewed), sort, pagination, saved views in localStorage (`rs_saved_views`), bulk status/delete/DNC/webhook/export, add lead, lead drawer deep link, lead detail outside the current page.
- Lead drawer (`LeadDrawer.tsx`): identity, website, listing URL, location, niche, rating/reviews, score, rules version and audit time, Re-run audit, findings with evidence/remediation/confidence/rule version, niche findings, contact state and conservative WhatsApp label, social presence evidence, outreach templates (fixed, non-AI), status/note/tags/follow-up/deal editor, Proof Card link and view count, decision-maker hunt, history, next/previous lead navigation.
- `/workspace/audits`: audit table, band filtering, re-audit, open lead.
- `/workspace/proof-cards`: Proof Card list and links from leads.
- `/workspace/tools`: DNC, referrals, webhook test (existing).
- `/workspace/connections`: provider setup/validation and browser-provided keys (existing).
- `/workspace/agency`: branches and agency profile (existing).
- `/workspace/billing`: current plan, authoritative allowance, upgrade request flow (existing backend).
- `/workspace/account`: profile, devices and sessions, plan views (existing modules).
- `/workspace/settings`: theme, default country, saved views management, preference notes.
- `/workspace/device`: device approval screen.

## Owner HQ (`cloudflare_app/public/hq.html`, built into `cloudflare_app/src/html_assets.js`)
- Tabs: Overview, Users, Triage, Config, Ops, Jobs, Rules, Diagnostics.
- Jobs: status filter, job list, job detail sheet with user, provider, error summary, provider attempts and candidates.
- Rules: read-only registry view by version, industry families, rule metadata; provider configuration and secret presence (booleans only).
- Diagnostics: version, rules version, counts, runtime flags, job counts, latest failure; database reports by plan, account status, band, jobs, payments, upgrade requests and provider usage.

## CLI and TUI (`client_v7_1`)
- Entry points: `rentasweep_cli.py` / `rentasweep` command and the `rentasweep_tui` package.
- Runtime modules: discovery, providers, enricher, verifier, scorer, storage, exporter, fact sheet, teaser, track C, integrations, onboarding, diagnostics, markets and TUI engine/UI/ingest/audit.
- Pass 5 changes: contact routes return `whatsapp_verified`, `phone_state`, and `wa_link` only with evidence; pitch builders and pitch hooks do not emit an unverified mobile `wa.me` link or estimated revenue text.
- Packaging: `tools/package_cli.py --verify` produced a 57-file source bundle at `/tmp/rentasweep-client.tar.gz` and printed `RentaSweep CLI 1.0.0 (python)`.

## Backend (`cloudflare_app`)
- Worker API, D1 schema, SSRF-guarded audit fetcher, discovery jobs, auth/session/device flow, DNC, referrals, payments and upgrades, admin endpoints, Proof Card renderer and static metadata routes.
- New/changed modules: `src/audit_engine.js`, `src/worker.js`, `src/html_assets.js`, `schema.sql`, `wrangler.toml`, `wrangler.staging.toml`, `public/*` brand assets and `hq.html`.
