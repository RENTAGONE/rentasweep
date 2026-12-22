# Pass 5 Changelog

## New and rebuilt web experience
- Added public pages `/product`, `/how-it-works` and `/pricing`, plus navigation, footer links, titles, sitemap entries and Worker route config.
- Rebuilt the workspace shell with new logo lockup, grouped navigation, plan badge, owner link and a Ctrl/Cmd+K command palette.
- Added workspace pages `/workspace/audits`, `/workspace/proof-cards`, `/workspace/billing` and `/workspace/settings`.
- Added saved lead views stored in the browser (`rs_saved_views`) with save, apply and delete.
- Lead deep links now load the lead by id even outside the current page, with a clear not-available dialog for missing or foreign ids.
- Lead drawer now shows listing profile URL, rules version, audit timestamp, evidence/remediation/confidence findings, niche findings, phone state, social presence, tags, audit history and a Re-run audit action.
- Overview now shows recent discovery runs and follow-ups due; Discovery adds Save all eligible and shows candidate listing, phone state and social evidence.

## Brand and assets
- Added `logo-mark.svg`, `logo-mark-light.svg`, `logo-mark-mono.svg`, `logo-lockup.svg`, `logo-lockup-light.svg` and updated `logo.svg`, `icon.svg`, `og-card.svg`.
- Regenerated `logo.png`, `icon-192.png`, `icon-512.png` and `og-card.png` from the new SVG sources; fixed OG badge layout.
- Moved accent tokens to mature rose/cyan; updated manifest colours and HTML metadata.

## Audit engine v8.0.0
- Added declarative rule registry with 30 rules: 13 generic and 17 niche across healthcare, restaurants, real estate, e-commerce, hospitality and professional services.
- Added industry detection and niche rule selection; niche findings stay separate from generic defect codes and scores.
- Added social profile extraction, activity assessment default `not_checked`, business profile URL builder and four-state phone/WhatsApp logic.
- Audit results now carry findings, niche findings, social profiles, phone state, rules version and audit timestamp.

## API, schema and owner HQ
- Added `GET /api/audit-rules`, `GET /api/leads/:id`, `POST /api/leads/audit`; extended `POST /api/leads/status` with validated tags.
- Added `leads.tags_json` and `leads.audit_history_json` with additive schema and ALTER statements.
- Extended owner overview with jobs, failed jobs, providers and rules version; added admin jobs list, job detail, rules, diagnostics and reports actions.
- Added Jobs, Rules and Diagnostics tabs to `/hq` with the brand mark; all admin access remains server-authorized and cloaked for non-owners.

## CLI and TUI
- WhatsApp links require explicit `whatsapp_verified=True` evidence; mobile-only numbers stay unverified and get call links. Added phone state to contact routes.
- Removed generated mobile `wa.me` links from pitch builders, buttons and teasers when not verified.
- Removed unverified estimated revenue leak text from pitch hooks.
- Updated CLI tests for conservative states and verified evidence cases.

## Tests and fixes
- Added `tests/test_pass5.mjs` (79 checks) and new frontend unit tests; updated integration test for new routes and assets.
- Fixed HQ inline script syntax caught during browser verification and added an automated compile check.
- Fixed local dev server public path set for the three new public routes.
- Preserved Pass 4 candidate scoring/defect behavior after a regression was caught by `test_pass4.mjs`.

## Documentation
- Added 21 `docs/pass5/PASS5_*.md` reports covering baseline, inventory, UX decisions, routes, migration, brand, implementation, API, CLI/TUI, discovery, social, audit rules, owner HQ, security, accessibility, tests, limitations, owner testing guide, owner actions, changelog and release manifest.
- Updated `docs/TASK_TRACKER.md` and README with Pass 5 status.

## Not included
- No production deployment, commit, push, DNS or production secret change.
- No live provider, email, social or Cloudflare staging verification.
