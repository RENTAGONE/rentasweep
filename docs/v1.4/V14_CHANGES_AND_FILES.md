# V1.4 changes and files

## Backend (cloudflare_app/src/worker.js)
- Device pairing rate buckets separate from the general `/api/auth/` bucket.
- `usage_ledger` table plus `FREE_MONTHLY_CAP`, `FREE_BURST_LIMIT`, `PRO_BURST_LIMIT`, `BURST_WINDOW_HOURS`, `AGENCY_FAIR_USE_CAP` runtime keys (default 0 = not enforced).
- Atomic guarded usage increment, idempotent ledger row per first accepted lead, `/api/usage`, usage snapshots in `/api/usage`, `/api/auth/me`, `/api/session` and the signed session payload for the CLI.
- DNC checks on `add-manual`, export, and webhook push.
- Discovery plan normalizer, `POST /api/discovery/plan`, v1 multi-partition `POST /api/discovery/jobs`, target scopes, dedupe, CLI-partition states, admin jobs detail fields.
- Pack archive, restore, impact endpoints; archive status in pack listing and active-pack query; permanent delete requires `confirm_slug`.
- Diagnostics `checks` with configured vs verified; rules endpoint reports v9.0.0.
- Final verification fixes: diagnostics notes now reflect real configured state; admin provision rejects invalid email addresses with 400 `INVALID_INPUT` before creating a user.

## Audit engine (cloudflare_app/src/audit_engine.js)
- Version 9.0.0; `detectArchetype`, `findingApplicability`; archetype-aware `NO_LOCAL_SCHEMA` and `RICH_NO_WEBSITE`.
- Findings carry `status`, `applicability`, `evidence_items`, `method`, `limitations`; audit result adds `archetype`, `audit_coverage`, `confidence`.
- Honest wording for `NOT_MOBILE` and `BURNING_AD_SPEND`.

## Schema (cloudflare_app/schema.sql and SCHEMA_ALTERS)
- New table `usage_ledger` with unique idempotency key and user/time index.
- `country_packs` gains `status`, `archived_at`, `archived_by`, `archive_reason`.

## Frontend (frontend/src)
- `api/types.ts`, `api/endpoints.ts`: plan preview, usage, v1 discovery types and endpoints.
- `features/app/Discovery.tsx`: multi-country/location/niche composer, target scope, preview table, warnings, usage, plan JSON download, single-query CLI command with copy, partition results, partial state.
- `lib/contact.ts`: separate mobile and WhatsApp label.
- `lib/errors.ts`: `DNC_SUPPRESSED` keeps its own title and server message (found and fixed in final browser verification).
- `features/app/Audits.tsx`: responsive audit cards and clearer scope note.
- `features/app/Leads.tsx`: optional lead fields behind a disclosure.
- `features/app/Account.tsx`: monthly and rolling-window usage from `/api/usage`.
- `features/site/Pages.tsx`: pricing comparison as responsive plan cards.
- `styles/app.css`: plan cards, audit cards.

## HQ (cloudflare_app/public/hq.html, src/html_assets.js regenerated)
- Stale error cleared on tab change.
- Grouped, searchable runtime config with unsaved/saved state and proposal warning.
- Pack archive/restore/impact UI, typed confirmation for permanent delete.
- Field-bound provision errors; jobs empty vs error states; job target and partition detail.
- Expandable filterable rule cards; configured vs verified diagnostics; boolean-only runtime display.
- Final verification fix: rule cards fall back to the registry version instead of printing `vundefined`.

## CLI (client_v7_1/rentasweep_tui)
- `cli.py`: demo no longer pairs; status shows monthly cap and rolling window when set; offline place message is actionable.
- `session.py`: summarize exposes monthly cap and burst fields.
- `geo.py`: coordinate place name preserves coordinates and raw input.
- `wizard.py`: repeat command uses pack+zone, coordinates, or original saved input; READY shows country/pack and coordinates.

## Build outputs (cloudflare_app/public)
- `index.html` and hashed assets from the final `npm run build`:
  - `assets/app-0rkP0KUC.css`
  - `assets/app-QMd0WHen.js`
  - `assets/site-Dm45NuWY.js`
  - `assets/workspace-DMWVSb7c.js`
- Hashed names change on each rebuild. Do not hand-edit these files; rebuild them.

## Tests and verification tools
- New `tests/test_v14.mjs` (57 checks, up from 55 after verification fixes).
- Updated `tests/test_pass5.mjs` version assertion, `tests/test_worker_e2e.mjs` delete confirmation contract, `frontend/tests/lib.test.ts` label and DNC error tests, `client_v7_1/tests/test_rentasweep_tui.py` CLI regression tests.
- New `tools/verify_v14_staging.mjs`: 39-check staging integration harness for a real Worker + D1 URL.
- New `tools/verify_v14_load.mjs`: 13-check load, concurrency, rate-limit and recovery harness.

## Documentation (docs/v1.4, docs/TASK_TRACKER.md)
- `V14_AUDIT_AND_DEFECT_REGISTER.md`: D1-D17 plus hypotheses and production gaps.
- `V14_TEST_REPORT.md`: final automated, browser, staging integration, performance and PASS/FAIL/NOT TESTED results.
- `V14_MIGRATION_AND_ROLLBACK.md`: additive migration, verified local D1 schema, rollback and security evidence.
- `V14_KNOWN_LIMITATIONS.md`: blockers vs acceptable limitations.
- `V14_OWNER_ACTIONS_AND_APPROVALS.md`: required owner decisions and approvals.
- `V14_CONTINUATION_PLAN.md`: remaining staging and follow-up steps.
- `V14_RELEASE_HANDOFF.md`: reproducible handoff, file manifest and exact commands.
- `docs/TASK_TRACKER.md`: V1.4 final verification section.
