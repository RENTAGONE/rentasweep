# RentaSweep V1.4 audit and defect register

## Inputs inspected
- PART 1: master directive, README, discovery defect dossier, R01-R16 (including JSON contracts and entitlement proposal), changelog.
- PART 2 and PART 3: both recordings, every frame at 1.5 s, no audio track.
- Repository: Worker, audit engine, schema, HQ console, React workspace and public site, CLI/TUI package, tests, deployment config.

## Confirmed defects (with evidence)
| ID | Screen / workflow | Defect | Status in this slice |
| --- | --- | --- | --- |
| D1 | CLI login and device approval | Outer `/api/auth/*` limiter (10/min/IP) also counted CLI device polling every 3 s and repeated starts, causing "Too many requests" and repeated re-pairing. | Fixed: device routes use separate buckets (start 10/min, approve 20/min, poll 120/min, revoke 20/min). |
| D2 | CLI demo mode | `ensure_ready` paired on every demo command, printing `PAIR THIS DEVICE` and a new code each run. | Fixed: demo mode sets the demo identity without pairing. |
| D3 | CLI repeat command / READY | Coordinate input was saved as the generic name `Custom coordinates`; generated commands lost the real coordinates. READY did not show country or pack. | Fixed: coordinate label keeps the coordinates, command uses original input/coordinates, READY shows country/pack and coordinates. |
| D4 | Lead drawer and contact labels | Mobile number was shown as `DIRECT MOBILE: WhatsApp unverified`, mixing a phone fact with a WhatsApp status badge. | Fixed: `Mobile number found | WhatsApp: unverified`; WhatsApp action still requires verified evidence. |
| D5 | Discovery correctness | No plan preview, no multi-country/location/niche partitions, no target scope modes, no partition visibility, no CLI/plan export path. | Fixed: `POST /api/discovery/plan` preview plus v1 `POST /api/discovery/jobs` with partitions, target ceilings, dedupe, warnings and plan download. |
| D6 | Audit engine false positives | `NO_LOCAL_SCHEMA` and `RICH_NO_WEBSITE` applied to every site regardless of archetype; wording claimed "wasted" ad spend and "not built for mobile" as facts. | Fixed in engine v9.0.0: archetype inference, applicability per rule, honest evidence wording, evidence items, coverage and confidence fields. |
| D7 | DNC enforcement | `add-manual` accepted a suppressed domain, export included DNC leads, webhook push sent DNC leads. | Fixed: 409 `DNC_SUPPRESSED`, export excludes and reports `dnc_excluded`, webhook skips and reports `skipped_dnc`. |
| D8 | Usage accounting and entitlements | `bumpUsage` was a non-atomic read-then-write; no ledger; no monthly or rolling-window enforcement option; no usage surface. | Fixed: `usage_ledger` with idempotency key, guard inside the UPDATE, `/api/usage`, usage in `/api/auth/me` and signed session. Proposal values stay off by default. |
| D9 | HQ Ops packs | Hard delete with no reason, impact preview or rollback. | Fixed: archive with required reason and impact preview, restore, audit events; permanent delete requires typed slug confirmation. |
| D10 | HQ stale error | Global `#err` banner kept `email is required` after switching tabs from Triage to Ops. | Fixed: tab changes clear the banner; Triage provision errors bind to the email field. |
| D11 | HQ config, rules, jobs, diagnostics | Long flat config, narrow rule rows, empty jobs state looked identical to request failure, diagnostics only showed booleans. | Fixed: grouped searchable config with unsaved/saved state, expandable rule cards with filters, distinct jobs error/empty states, configured vs verified checks. |
| D12 | Audits and pricing mobile | Wide tables forced horizontal scrolling on phones; audit scoped text was easy to misread as full history. | Fixed: audit result cards and pricing plan cards; scope note states it is not full history. |
| D13 | Add lead dialog | All optional fields shown at once. | Fixed: city, country, phone and email are under "More details (optional)". |
| D14 | Leads DNC error | A 409 `DNC_SUPPRESSED` response was shown as generic "That already exists" copy instead of the Do Not Contact guidance. Found in final browser verification. | Fixed in `frontend/src/lib/errors.ts`: specific title and server message for `DNC_SUPPRESSED`. Re-verified in browser and unit test. |
| D15 | HQ Rules cards | Every rule card printed `vundefined` because registry rows have no per-rule version. Found in final browser verification. | Fixed in `cloudflare_app/public/hq.html`: use the rule version or the registry version. Re-verified: `v9.0.0`, no `vundefined`. |
| D16 | HQ Diagnostics notes | Email, Serper and SerpApi checks said "configured" in the note even when `configured: no`. Found in final browser verification. | Fixed in `diagnosticChecks`: notes now reflect the real configured state. Re-verified in browser and V1.4 unit test. |
| D17 | HQ provision validation | `POST /api/admin/users/provision` accepted `not-an-email` and created a user; HQ only checked for an empty field. Found in final browser verification. | Fixed in `users/provision`: email format check returns 400 `INVALID_INPUT`; HQ shows the field error inline. Re-verified in browser and V1.4 unit test. |

## Hypotheses and items not reproducible here
- UK pack to New York North mismatch: bundled `client_v7_1/markets/country_packs.json` is an empty remote stub, and server packs come from D1 (`dhaka_bd` in the seed tool). The root cause needs the production pack rows. Mitigated by no pack/country mixing in the new plan builder and by country/pack shown in READY. Still not proven fixed; production pack review is an owner action before release.
- Real provider quality, real email delivery, real device/OS behaviour, screen reader behaviour and production D1 performance were not exercised. Free DuckDuckGo returned HTTP 403 in the dev server and zero candidates through local workerd.
- Real Cloudflare staging deploy and remote D1 migration could not be run because no Cloudflare credentials exist in the workspace. Local workerd + local D1 passed 39 integration checks and 13 load checks.
- Legacy CLI quota paths (`/api/score-and-filter`, `consume_quota`) still use counters and do not write `usage_ledger`. This blocks enabling the proposed monthly/rolling caps; it is acceptable while those caps remain 0/off by default.

## Document vs code contradictions
- V1.4 proposal (FREE 300/month + 15 per rolling 12h, PRO 3,000, AGENCY 200 GOD-TIER) differs from live config defaults (FREE 15/day, PRO 1,500/month, PRO GOD 30, AGENCY GOD 200). Code keeps live defaults and adds opt-in config keys, so no silent billing change occurs.
- Public pricing page text still describes live defaults, not the proposal. It will need an owner-approved copy change together with any value change.
- Old version string in existing tests was `8.0.0`; rule registry is now `9.0.0` and the existing test was updated.
- CLI has no plan-file or multi-dimension execution. Web plans that cannot map to one sweep command show that limit and offer the plan JSON instead of inventing flags.
