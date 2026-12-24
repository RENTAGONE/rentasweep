# V1.7 Phase 1 completion report

Date: 2026-12-23
Directive: V1.7.0 master Phase 1 completion directive (vt.md), all 22 parts and the final directive.
Source state: base import `b9b455a` plus uncommitted worktree changes in `/workspace/chats/5e57152988fded2a0f00c4c5/repo`.
Scope rule: Part 20 is the only Phase 1.1 expansion list. An unfinished Phase 1 item is reported as Phase 1, PARTIAL or BLOCKED by an external gate. It is not relabelled as Phase 1.1.
Old package: `rentasweep-v1.7-phase1-rc.zip` at workspace root with SHA-256 `0a7169575d615f2f1d799e0093db7bb70d4299890a255a5e8f79e5fd9fa046e8` is unchanged. New work exists only in the working tree and evidence outside the repository.
Owner limits kept: no production deployment, no production secret change, no commercial quota activation, no commit, no push.

## 1. New honest Phase 1 verdict

Phase 1 local implementation is COMPLETE across all 15 audit items. The release verdict is PARTIAL / NOT RELEASED.

Local evidence covers queue lifecycle, quota concurrency and replay, geocoding, BYOK encryption, taxonomy lifecycle, rule fallback assessment, GOD-TIER explainability, pack provenance, CLI controls, browser desktop and mobile flows, accessibility metrics and local backup and restore. Release approval is blocked by external gates that local work cannot satisfy: remote Cloudflare staging and D1 deployment, remote backup and rollback, live provider keys, live email delivery, production pack review, qualified legal counsel review and publication, owner entity details, TRWW accounts and real device or screen reader checks.

## 2. Requirement traceability matrix

| Audit item | Requirement | Implementation | Evidence | Status |
| --- | --- | --- | --- | --- |
| 1 | Queued discovery lifecycle, checkpointing, pause, resume, cancellation, failed-unit inspection, selective retry | `discoveryLegacyPlan`, `processDiscoveryJob`, `handleDiscoveryJobAction`, queue branch stores initial plan and checkpoint, routes `/api/discovery/jobs/:id/{run,pause,resume,cancel,retry}` | `tests/test_v18.mjs` lifecycle checks, 37 passed; browser_v18 queue and cancel | VERIFIED local |
| 2 | Safe HQ rule-management assessment or Part 6.9 fallback | Rules GET returns `edit_mode: read_only_fallback`, `assessment` with status, containment, fallback delivered, limitation and next step; HQ rules card renders it | v18 rule fallback check; browser_v18 HQ rules check | VERIFIED local fallback |
| 3 | Taxonomy lifecycle from Parts 6.9 and 10.4 | `taxonomy_items`, `taxonomy_revisions`, seed, impact preview, transition validation, rollback and audit; HQ taxonomy tab controls and history | v18 lifecycle, invalid transition, history and rollback; local staging verify 45 checks; browser_v18 HQ taxonomy | VERIFIED local |
| 4 | One authoritative quota system shared by web and CLI, concurrency and idempotency proof | Guarded `users` daily and monthly counters shared by web and CLI; `usage_ledger` is idempotent audit and reconciliation; `consume_quota` uses guarded bump and rolls back ledger claim on denial | v18 parallel race, denied charges zero, winner replay zero, usage authority checks | VERIFIED local |
| 5 | Geocoder, coordinate bounds, ambiguity candidates, saved locations, microgrid strategy | `POST /api/geo/resolve`, saved location table and routes, bounds and ambiguity handling, `MICROGRID_STRATEGY` documented | v18 geo and saved checks; local staging verify | VERIFIED local; microgrid tiling documented for Phase 1.1 |
| 6 | GOD-TIER qualification explainability | `godTierExplanation`, `god_explanation` on lead score and shaped leads, Lead drawer qualification section | v18 factor checks; browser_v18 lead drawer check | VERIFIED local |
| 7 | Complete web and CLI shared discovery pipeline and parser parity | Server discovery flags in CLI, signed job actions, shared Worker audit and lead sync | TUI 88 tests; v18 signed CLI job action; local staging verify | PARTIAL: local paths verified, live provider and remote device flow blocked |
| 8 | CLI output controls, stable error envelopes, CSV and JSONL exports | `--quiet`, `--verbose`, `--no-input`, error envelope fields, `export --format jsonl` and CSV | TUI 88 tests; CLI reference update | VERIFIED local |
| 9 | Provider dashboard requirements, DataForSEO evaluation, BYOK controls | Encrypted `user_provider_keys`, key list and delete, provider status, Connections BYOK panel, DataForSEO evaluation card | v18 BYOK and provider checks; pass4 51 checks; browser_v18 BYOK check | VERIFIED local controls; live provider and DataForSEO activation blocked |
| 10 | Priority-market country-pack inspection, provenance, validation, coverage | `packProvenanceView` in pack list and admin output with provenance, validation and coverage fields | v18 pack provenance check; local pack validation suite | VERIFIED local; production content review blocked |
| 11 | Full Phase 1 accessibility requirements | Mobile 44px targets, 16px body and inputs, focus-visible, labels, live toast, reduced motion, semantic controls | Browser v17 51 checks and browser v18 accessibility metrics; CSS source audit | PARTIAL: local Chromium checks pass, screen reader, Safari, Firefox and real devices unavailable |
| 12 | Complete HQ configuration dependencies and privileged-action audit coverage | Config schema with dependency and approval metadata, taxonomy and pack audit events, admin action logging | v17 67 checks, v18 checks, local staging verify | PARTIAL: full config dependency matrix needs owner review |
| 13 | Desktop and mobile browser verification of every required workflow | Headless Chromium walkthrough on final assets | browser_v17 51 of 51; browser_v18 15 of 15; screenshots under `release/v1.7/evidence/completion_browser/` | VERIFIED local Chromium; real devices unavailable |
| 14 | Final-source concurrency, interruption, recovery, backup and rollback | Queue checkpoint recovery, parallel quota test, local SQLite backup and restore check, migration and rollback runbook | v18 concurrency and lifecycle; `local_backup_restore.json` | PARTIAL: local passed, remote D1 backup and rollback blocked |
| 15 | Legal-document reconciliation with counsel and publication as external gates | Privacy, retention, subprocessor register and DPA annex updated; README lists external gates | `docs/v1.7/legal/`, `V17_LEGAL_RECONCILIATION.md` | PARTIAL: documents reconciled locally, counsel review and publication blocked |

## 3. Implementation evidence

- Worker: `cloudflare_app/src/worker.js` and `cloudflare_app/schema.sql` add saved locations, provider keys, taxonomy items and revisions, queue state and checkpoint, geo resolution, quota authority, GOD-TIER explanation, rule fallback assessment and pack provenance.
- CLI: `client_v7_1/rentasweep_tui/cli.py` and `ingest.py` add quiet, verbose and no-input controls, stable errors, JSONL export, server discovery flags and job actions.
- Web: `frontend/src/features/app/Discovery.tsx`, `Connections.tsx`, `LeadDrawer.tsx`, API types and endpoints, and `styles/app.css`.
- HQ: `cloudflare_app/public/hq.html` with rebuilt `src/html_assets.js`.
- Legal and operational docs under `docs/v1.7/`.

## 4. Regression results

All commands were run after the final source edit unless noted.

| Suite | Count | Result |
| --- | --- | --- |
| `node tests/test_worker.mjs` | 10 | passed |
| `node tests/test_html_audit.mjs` | 16 | passed |
| `node tests/test_worker_e2e.mjs` | 395 | passed |
| `node tests/test_pass4.mjs` | 51 | passed |
| `node tests/test_pass5.mjs` | 79 | passed |
| `node tests/test_remediation.mjs` | 40 | passed |
| `node tests/test_staging_security.mjs` | 39 | passed |
| `node tests/test_frontend_integration.mjs` | 72 | passed |
| `node tests/test_v14.mjs` | 66 | passed |
| `node tests/test_v17.mjs` | 67 | passed |
| `node tests/test_v18.mjs` | 37 | passed |
| Node total | 872 | passed |
| TUI `python3 -m unittest discover -s tests -q` | 88 | passed |
| Frontend `npm test` | 26 | passed |
| Safety and ASCII `python3 tests/test_v7_1.py` | 61 | passed |
| Frontend `npm run build` | build | passed |
| Local staging verify against dev server | 45 | passed |
| Local SQLite backup and restore | 1 | passed |

The first combined Node run had a stale pass4 provider assertion and timed out after 471 checks. The assertion was updated to encrypted BYOK values, the suites were rerun in smaller batches, and the new total is 872 passed. The v18 test had two test harness corrections: queued units now assert the real initial plan count and replay uses the request id that won the race.

## 5. Browser evidence

Scripts and outputs are outside the repository under `release/v1.7/evidence/`:

- `browser_v17.cjs`: final build at port 3012, 51 of 51 checks passed, 0 page errors, 0 failed requests. 4 console errors were observed and reviewed: two expected cloaked 404 responses on `/hq` and two expected 403 `/api/admin/config` calls before the admin gate. Screenshots in `completion_browser/browser/`.
- `browser_v18.cjs`: 15 of 15 checks passed, 0 page errors, 0 console errors. Covers discovery queue initial checkpoint and cancel, Connections BYOK mask, DataForSEO card, lead drawer GOD-TIER factors, HQ taxonomy controls and history, HQ rules Part 6.9 assessment, mobile overflow and 44px and 16px metrics. Screenshots in `completion_browser/`.
- `browser_walkthrough.json` and `browser_v18.json` hold structured results.

Earlier recordings Batch1 and Batch2 contact sheets plus RS-R12 and RS-R16 materials were inspected in the prior work and retained as the observed design reference. This report does not replace those observations with generic layout assumptions.

## 6. Remaining blockers and exact external gates

1. Remote Cloudflare staging and D1 deployment, remote backup, point-in-time restore, rollback and load: need Cloudflare credentials and D1 database id.
2. Live Serper, SerpApi and DataForSEO calls: need provider keys and owner approval. DuckDuckGo live check earlier returned 403.
3. Real email OTP and magic-link delivery: need Resend or Brevo key and a test inbox.
4. Production country-pack content and priority-market review: need production pack export and owner sign-off.
5. Qualified legal counsel review, publication and owner entity details: external owner gate.
6. TRWW tester accounts and invitations: owner approval and staging access.
7. Real iOS and Android devices, Safari, Firefox and screen readers: not available in this environment. Local verification used headless Chromium only.
8. Owner review of the full HQ config dependency matrix.

## 7. Local operational checks

Queue checkpoint recovery and interruption behavior were exercised by pausing after one unit, resuming, cancelling and selective retrying failed partitions in v18. Local SQLite backup used a schema fixture, copied a backup, applied a destructive change and restored the backup copy. The restored fixture had the base item and no broken change. Remote D1 backup and rollback remain blocked and are documented in `V17_MIGRATION_AND_ROLLBACK.md`.

## 8. Stabilization pass update (2026-12-24)

The stabilization audit is recorded in `V17_STABILIZATION_AUDIT.md`. It fixed secure randomness in the Worker, complete export and deletion for saved locations and BYOK rows, fail-closed BYOK encryption, the doubled Settings device link, theme state synchronization, deal value validation and clearing, intended client validation messages, mobile table readability, HQ mobile event stacking and minor copy and duplicate-control issues.

Final reruns: 874 Node checks, 61 Python safety checks, 88 TUI tests, 26 frontend unit tests, frontend build, 21 local staging fixture checks, 45 local staging API checks, 51 browser v17 checks, 15 browser v18 checks, 16 stabilization browser checks and local backup and restore all passed. The old RC is unchanged. The fresh stabilized RC and its checksum are recorded outside the archive under `release/v1.7/evidence/stabilization/`. Local implementation verdict remains PASS for stabilization; release verdict remains PARTIAL / NOT RELEASED because the external gates in section 6 are unchanged.
