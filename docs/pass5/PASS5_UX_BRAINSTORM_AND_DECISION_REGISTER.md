# Pass 5 UX Brainstorm and Decision Register

Each entry lists the user problem, surface, decision and implementation evidence. All items focus on the owner-testable Pass 5 build.

## Pass 5 committed implementation
| # | Problem / opportunity | Surface | Decision and evidence |
| --- | --- | --- | --- |
| 1 | Public pages did not explain the product or pricing | Public site | Implemented `/product`, `/how-it-works`, `/pricing` in `features/site/Pages.tsx`; linked in header/footer and sitemap. |
| 2 | Global navigation was slow for keyboard users | Workspace | Added `CommandPalette.tsx` with Ctrl/Cmd+K, filter, arrow keys, Enter, Escape, theme toggle and docs link. |
| 3 | Deep links to a lead failed when the lead was not on the current page | Leads | `Leads.tsx` fetches `/api/leads/:id` and opens the drawer; shows a clear "Lead not available" dialog for missing or foreign leads. |
| 4 | Users could not see or re-run audits from one place | Audits | Added `Audits.tsx` and `POST /api/leads/audit`; records audit history without consuming quota. |
| 5 | Proof Cards had no management page | Proof Cards | Added `ProofCards.tsx` listing real leads with proof IDs and links. |
| 6 | Billing and plan details were buried in Account | Billing | Added `Billing.tsx` using authoritative `/api/auth/me` quota and the existing upgrade request API. |
| 7 | Preferences were mixed into Account | Settings | Added `Settings.tsx` for theme, default country and saved view management; stores browser preferences only. |
| 8 | Saved views were missing | Leads | Added `lib/savedViews.ts` (localStorage key `rs_saved_views`) and save/apply/delete UI. |
| 9 | Mobile numbers were treated as WhatsApp-ready | Lead display, CLI | Added conservative states; a WhatsApp action requires evidence. Covered by `tests/test_pass5.mjs` and frontend unit tests. |
| 10 | Lead detail lacked evidence, provenance and history | Lead drawer | Added business listing URL, rules version, audit time, findings with evidence/remediation/confidence, niche findings, social evidence, tags and audit history. |
| 11 | Audits had no industry-specific checks | Audit engine | Added structured rule registry v8.0.0 with 13 generic and 17 niche rules across six families. |
| 12 | Owner HQ lacked job inspection and rule/provider diagnostics | Owner HQ | Added Jobs, Rules and Diagnostics tabs and supporting read-only admin endpoints, all behind admin authorization. |
| 13 | Social profile links were not captured or explained | Discovery and lead detail | Extract public profile links with source and observed time; default activity `not_checked` with an explicit non-inactivity note. |
| 14 | Logo and palette needed a mature brand system | Brand | Recreated vector mark and lockup variants, replaced favicon/icon/OG raster assets, updated tokens to mature rose/cyan. |

## Designed extension points (future-ready, not enabled)
- Rule enable/disable and per-owner rule overrides: registry entries carry version metadata, but HQ shows rules read-only until safe versioned overrides exist.
- Country-pack editing UI in HQ: packs remain code/data driven and validated at load; no unvalidated mutation endpoint was added.
- Social activity providers: activity assessment accepts a per-platform result map, defaulting to `not_checked`; no scraping provider was added.
- Additional niche families: `NICHE_TESTS` and `AUDIT_RULE_REGISTRY` accept new test functions and entries.

## Deferred to later phases
- Live social activity checks through a permitted provider (requires platform terms review and credentials).
- Owner-editable rule configuration with preview, approval and rollback.
- Automated accessibility regression suite integrated into CI (this pass used focused checks, see the Responsive and Accessibility report).
- Full browser probe script packaged in the repository for reproducible cross-browser runs.

## Rejected
- Treating a mobile number as WhatsApp evidence (contradicts directive section 8.2).
- Client-side-only owner toggles or fake rule switches (directive sections 6.3 and 19.9).
- Fabricated testimonials, customer logos, ROI or revenue estimates on public pages or pitch hooks.
- Adding unapproved discovery or social providers.
