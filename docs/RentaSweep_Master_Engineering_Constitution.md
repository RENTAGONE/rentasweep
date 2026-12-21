# RentaSweep Master Engineering Constitution

Status: persistent rulebook. Applies to every change in this repository.
Owner: RentaSweep product and engineering.
Last reviewed: 2026-12-20.

This file is the top of the rulebook. It records how the product must behave, how it is built, and how a release is accepted. It describes the code that exists, not an imagined system. When code and a rule disagree, record the conflict, fix the code or update the rule after review, and do not hide the difference.

## 1. Rule hierarchy

1. Level 0 - Security and data integrity. Never weaken authentication, authorization, CSRF, SSRF, secret handling, tenant isolation, or stored user data for convenience or appearance.
2. Level 1 - Product truth. The interface, docs, pricing copy, CLI output, and reports must match real backend behavior, real plan limits, real configured providers, and real test results.
3. Level 2 - Architecture and contracts. Systems keep their ownership and respect the Worker API contract. The backend is authoritative for identity, plans, quotas, persistence, and privileged actions.
4. Level 3 - Design system and accessibility. Components use shared tokens and patterns. Accessibility is part of completion, not polish.
5. Level 4 - Page and workflow rules. Each surface follows its product rules and mobile rules.
6. Level 5 - Implementation preference. Local style choices must not contradict higher levels.
7. Level 6 - Experimental ideas. Optional work must not destabilize the product.

If two rules conflict, follow the lower number and write the conflict in `docs/quality/change_log.md` or `docs/quality/known_limitations.md`.

## 2. Sources of truth

| Subject | Authoritative location |
| --- | --- |
| API routes, status codes, error codes | `cloudflare_app/src/worker.js` and `docs/API_CONTRACT.md` |
| Schema and indexes | `cloudflare_app/schema.sql` plus idempotent Worker migrations in `ensureSchema` |
| Audit scoring and findings | `cloudflare_app/src/audit_engine.js` |
| Plan entitlements and quotas | Worker functions `quotaFor`, `godLimitFor`, `featureEnabled`, `capabilitiesFor` |
| Frontend API types and calls | `frontend/src/api/types.ts`, `frontend/src/api/endpoints.ts` |
| Design tokens | `frontend/src/styles/tokens.css` |
| Shared frontend components | `frontend/src/ui/kit.tsx` |
| CLI behavior and commands | `client_v7_1/rentasweep_tui/cli.py` and `client_v7_1/rentasweep_cli.py` |
| CLI release bundle | `tools/package_cli.py` |
| Staging fixtures | `tools/seed_staging.mjs` |
| Environment variables | `cloudflare_app/wrangler.toml`, `wrangler.staging.toml`, `tools/dev_server.mjs`, `docs/engineering/configuration_inventory.md` |
| Current status and remaining work | `docs/TASK_TRACKER.md`, `docs/quality/release_acceptance_matrix.md` |

## 3. Non-negotiable rules

- Do not claim verification without a command, test, or observed response. State the environment: local Node/SQLite staging, Cloudflare staging, production, fixtures, or live provider.
- A local SQLite stand-in for D1 is not proof of Cloudflare D1 behavior. A local staging pass is not proof of production.
- Never invent provider results, customer logos, testimonials, revenue numbers, uptime numbers, or completed payment events.
- Never expose secrets, stack traces, SQL errors, session tokens, one-time codes, or private account data in responses, logs, docs, or release archives.
- Preserve existing security checks and add regression coverage when behavior changes.
- Do not silently delete user data. Omitted fields in a partial update must stay unchanged unless the contract explicitly says they clear.
- Public pages must serve real routes or clearly say a feature is unavailable. Hide unconfigured payment rails and email sign-in actions that cannot work.
- No production deploy, destructive D1 migration, or paid provider change without explicit owner approval and a verified staging pass.
- Keep the repository free of generated test bloat: screenshots, raw audit captures, database files, logs, caches, and node_modules are not shipped in source archives. Reports stay short and evidence-based.
- Docs must not contain placeholder download links for features claimed as available. If a release asset is required, verify the URL or mark it blocked.

## 4. Change discipline

For each change: inspect the real path, find the cause, list affected systems, define expected behavior, implement the smallest coherent repair, add or update tests, run the focused check and affected regressions, inspect the UI when the change affects it, update the relevant rule or report, and record limitations.

Update `docs/TASK_TRACKER.md` after each work block. Update `docs/quality/release_acceptance_matrix.md` only when evidence exists. Add a dated entry to `docs/quality/change_log.md` for behavior or contract changes.

## 5. Launch blocker policy

- P0: auth bypass, cross-account leakage, data corruption, secret exposure, unsafe admin access, destructive database behavior.
- P1: signup/login unusable, discovery broken, audit engine integration broken, lead persistence broken, advertised Proof Card route broken, advertised CLI install/execution broken, export data wrong, incorrect entitlement grant, critical API mismatch.
- P2: major workflow friction, broken secondary actions, significant responsive or accessibility defect, incomplete docs, wrong secondary account information.
- P3: minor visual, copy, spacing, or noncritical animation issue.

P0 and P1 block release. Resolve P2 where practical. Do not polish P3 while P1 issues remain. Every issue entry needs ID, route or component, severity, reproduction, expected, actual, evidence, type, recommended correction, and release-blocker flag.

## 6. Rulebook index

Engineering:
- `docs/engineering/architecture_map.md`
- `docs/engineering/architecture_rules.md`
- `docs/engineering/frontend_rules.md`
- `docs/engineering/backend_rules.md`
- `docs/engineering/database_rules.md`
- `docs/engineering/api_contract_rules.md`
- `docs/engineering/security_rules.md`
- `docs/engineering/error_handling_rules.md`
- `docs/engineering/testing_rules.md`
- `docs/engineering/deployment_rules.md`
- `docs/engineering/configuration_inventory.md`

Design system:
- `docs/design-system/design_constitution.md`
- `docs/design-system/components_and_interaction.md`
- `docs/design-system/brand_assets.md`
- `docs/design-system/visual_spec.md`

Product:
- `docs/product/product_behavior_rules.md`

Quality:
- `docs/quality/release_acceptance_matrix.md`
- `docs/quality/interaction_acceptance_matrix.md`
- `docs/quality/security_acceptance_matrix.md`
- `docs/quality/real_user_test_plan.md`
- `docs/quality/cli_compatibility_matrix.md`
- `docs/quality/export_validation_plan.md`
- `docs/quality/known_limitations.md`
- `docs/quality/change_log.md`
- `docs/quality/release_candidate_v1.1.2.md`

Tracker:
- `docs/TASK_TRACKER.md`

Existing reference documents kept in force: `docs/API_CONTRACT.md`, `docs/STAGING.md`, `DEPLOYMENT_CHECKLIST.md`, `client_v7_1/SETUP_GUIDE.md`, `client_v7_1/RENTASWEEP_TUI.md`.

## 7. Definition of done for a release claim

A feature can be called launch-ready only when all of these are true: the code path exists and is reachable; server authorization and validation are enforced; unit, integration, or end-to-end tests cover the changed behavior; a browser or CLI check observed the real result; errors and empty states are handled; docs and pricing match the implementation; mobile and keyboard behavior are checked for UI changes; security checks pass; and every environment claim states exactly what was and was not tested.
