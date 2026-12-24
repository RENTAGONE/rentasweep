# V1.7 Phase 1.1 backlog

Date: 2026-12-23
These items are outside the Phase 1 release gate unless a release-critical dependency appears. Do not implement them inside V1.7 without explicit owner approval. No Phase 1.1 item was started in this work. Items partly addressed in V1.7 are marked.

Priority order:

1. Queue and durable step runner for discovery jobs. Persist partition progress, support resume, cancel, pause and selective retry. Removes request-time limits.
2. HQ rule lifecycle: draft, fixtures, preview, validation, approval, publish, rollback, audit trail. Read-only stays until then (V1.7 added lifecycle metadata and kept read-only).
3. Quota single authority: collapse admission counters and ledger into one source of truth or a transactional projection, retire legacy `consume_quota` or require strict signing by default, and add scheduled reconciliation alerts. V1.7 added reconciliation, baseline-aware audited adjustment, adjustment idempotency, rate limit, signature verification when present and optional strict mode; the dual record and strict default remain here.
4. Taxonomies lifecycle: draft, review, publish and rollback for industries and keywords. V1.7 added a read-only taxonomy admin view; editing remains here.
5. Real geocoder or coordinate bounds check for custom locations and stricter pack import validation. Dedicated ISO field for packs.
6. Country pack expansion to full priority-market hierarchy with sources, licences and QA states. Neighbourhood coverage is not a Phase 1 promise.
7. Taxonomy content expansion: sectors, sub-niches, service variants, local language aliases, ISIC and NACE mapping notes. Keep stable ids and versioning.
8. Saved-search automation, watchlists and monitoring.
9. Deep agency automation and branch workflows.
10. Advanced connector marketplace and additional discovery providers.
11. Light Pearl full theme parity.
12. Accessibility completion: full keyboard pass, screen reader check on discovery preview, HQ config and dialogs, automated scan after final UI edits, real mobile device checks.
13. Provider cost and health dashboard with explicit owner-triggered live probe and budget guard. V1.7 added configured-vs-verified summary with stored attempt counts; live probe stays here.
14. Advanced exports and report templates.
15. Retention and privacy operations automation: scheduled purge, subject request tracking, backup delete proof, provider copy checklist automation. V1.7 added summary, purge-expired, export-user, delete-user and a manual runbook.
16. Audit retention and event export from the HQ Security tab.
17. Backlog for billing: live payment reconciliation, invoice records, tax handling if the owner enables it.

Acceptance for each item: implementation, API contract if any, acceptance test with failure cases, docs and owner review. No fake controls.
