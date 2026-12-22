# Pass 5 Baseline and Gap Report

Date: 2026-12-22
Source branch: `freebuff/5e57152988fded2a0f00c4c5`
Source HEAD: `b9b455a` (imported baseline commit; all Pass 5 work is uncommitted and not pushed)

## Baseline verified
- Archive: `rentasweep-v1.1.2-pass4-legacy-removed.zip`
- SHA-256 recomputed and matched: `7d4456b8524febc1ff95d0376bb431f3ed70bc81aaea0fa99f9af95244649669`
- The archive contained `repo/` at the Pass 4 final state: the canonical React site at `/`, the React workspace at `/workspace/*`, Worker-served `/hq`, Proof Cards at `/p/:proofId`, the `client_v7_1` CLI/TUI, and no `legacy_frontend/` directory.
- Baseline gaps reported by Pass 4 were reproduced in the source: no product/how-it-works/pricing pages, thin workspace routes for audits/proof cards/billing/settings, no lead-by-id API, no re-audit action, no tags editor, a mobile-number-equals-WhatsApp assumption in the web helper and CLI, no niche rule registry, no business listing URL field, and sparse owner HQ modules.

## Gaps addressed in Pass 5
| Area | Pass 5 change |
| --- | --- |
| Public site | New `/product`, `/how-it-works`, `/pricing`; refreshed landing preview label, discovery copy, WhatsApp FAQ; new logo lockup in header/footer. |
| Workspace | New `/workspace/audits`, `/workspace/proof-cards`, `/workspace/billing`, `/workspace/settings`; rewritten app shell and command palette (Ctrl/Cmd+K); robust `/workspace/leads/:id` deep link that fetches a lead outside the current page. |
| Lead detail | Listing profile URL, rules version, audit timestamp, evidence/remediation/confidence findings, niche findings, phone state, social presence, tags, audit history, re-run audit. |
| Phone and WhatsApp | Four conservative states. A `wa.me` link is produced only when `WHATSAPP_VERIFIED` evidence exists. |
| Social intelligence | Public profile links extracted from audited HTML with source and observation time; activity state `not_checked` by default; no login bypass. |
| Audit engine | Versioned registry v8.0.0 with 30 rules: 13 generic and 17 niche across six industry families. |
| Owner HQ | New Jobs, Rules and Diagnostics tabs; extended overview; server-authorized admin endpoints. |
| API and schema | Lead detail, re-audit, audit-rules, tags, plus owner jobs/detail/rules/diagnostics/reports; `tags_json` and `audit_history_json` columns. |
| Brand | New SVG mark/lockup variants, recolored tokens (mature rose, cyan), regenerated PNG icon, logo and OG card assets. |
| CLI/TUI | WhatsApp links now require `whatsapp_verified=True`; removed unverified mobile-to-WhatsApp links and estimated revenue strings from pitch hooks. |

## Gaps that remain or are blocked
- No Cloudflare credentials: staging deploy, real D1 migrations, real `OWNER` `/hq` session and production routing are NOT VERIFIED.
- No live provider keys, email provider keys or external social network access: all provider, email and page fetch checks in tests are mocked fixtures.
- Owner HQ rule/country-pack editing is read-only by design in this build; runtime configuration remains the real feature-flag control.
- Canonical Master Project Vault was not present in the checkout; no competing vault was created (see Known Limitations).
- Production deployment, commits and pushes were not performed.
