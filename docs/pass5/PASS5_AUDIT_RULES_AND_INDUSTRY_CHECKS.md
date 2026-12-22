# Pass 5 Audit Rules and Industry Checks

## Registry architecture
- Engine version: `AUDIT_RULES_VERSION = "8.0.0"`.
- `AUDIT_RULE_REGISTRY` contains 30 declarative rules: 13 generic and 17 niche.
- Each rule declares: `id` (generic rules also expose `code`), `name`, `family` (`generic` or `niche`), `niche` (`all` or a family id), `severity`, `confidence`, `evidence`, `remediation`, and a version through `AUDIT_RULES_VERSION`.
- Rule detection is separated from copy: generic checks are existing evidence-based page/fact tests; niche checks are small predicate functions in `NICHE_TESTS` mapped to declarative rule entries. Adding a family or check requires a registry entry and a predicate, not new branches in the scoring path.

## Generic rules (13)
`NO_WEBSITE`, `NO_HTTPS`, `BROKEN_SSL`, `BROKEN_LINK`, `NO_CTA`, `NO_LOCAL_SCHEMA`, `HEAVY_PAGE`, `NOT_MOBILE`, `SLOW_PAGE`, `BURNING_AD_SPEND`, `DIRECT_MOBILE`, `RECEPTION`, `RICH_NO_WEBSITE`.
- Score polarity is unchanged: higher friction is worse; Critical 70 and above, Amber 40 to 69, Green below 40.
- Existing defect codes and scores are preserved; niche findings are returned separately and are not added to generic `defect_codes`.

## Niche families and checks (17)
| Family | Detection keywords examples | Rules |
| --- | --- | --- |
| Healthcare and clinics | dent, clinic, doctor, medical, health, hospital | `HC_APPOINTMENT_ACCESS`, `HC_PRACTITIONER_PROFILES` |
| Restaurants and food | restaurant, cafe, coffee, bakery, pizza, food | `FOOD_MENU`, `FOOD_ORDERING`, `FOOD_HOURS` |
| Real estate | real estate, realty, property, realtor, broker | `RE_LISTINGS`, `RE_INQUIRY`, `RE_AGENT_PROFILES` |
| E-commerce | e-commerce, online shop, online store, shopify, boutique shop, retail | `EC_CHECKOUT_PATH`, `EC_POLICY_PAGES`, `EC_PRODUCT_INFO` |
| Hospitality | hotel, resort, hostel, guest house, bnb, motel, villa | `HOSP_BOOKING_PATH`, `HOSP_AMENITIES`, `HOSP_ROOMS` |
| Professional services | law, lawyer, legal, accounting, consult, architect, financial, insurance | `PRO_SERVICES`, `PRO_CREDENTIALS`, `PRO_TEAM` |

`detectIndustry` uses keyword matching over the lead niche/category text and returns an empty string for unknown niches. A category such as "Boutique hotel" resolves to hospitality after keyword tuning.

## Output
`auditLead` returns:
- `findings`: generic findings with `rule_id`, `name`, `family`, `niche`, `severity`, `confidence`, `evidence`, `remediation`, `version`.
- `niche_findings`: findings for the detected family only; empty when no family matches.
- `niche_detected`: detected family id or empty.
- `rules_version`, `audited_at`, `phone_state`, `phone_state_label`, `social_profiles`, `social_activity`.
- Existing `defect_codes`, `money_leaks`, `money_leak_summary`, `friction_score` behavior is retained.

## UI and API surfaces
- Lead drawer groups findings with evidence, remediation, rule id and version; niche findings are shown in their own section.
- `GET /api/audit-rules` (public) and `GET /api/admin/rules` (owner) return the registry as read-only (`editable: false`) with a note explaining that rules are versioned in code. No fake toggle is rendered.
- Owner HQ Rules tab shows the registry, severity, confidence and version, plus provider configuration and secret presence.
- Re-audit through `POST /api/leads/audit` records the new engine version and audit history.

## Limitations and next steps
- Niche checks are heuristic wording/signal checks, not a certification of quality, legality, medical, financial or safety practice. No judging of clinical or professional quality is performed.
- Rule enable/disable, per-owner overrides, preview/approval/rollback and immutable rule history storage are not enabled; the registry is versioned in code and documented as an extension point.
- No claim of complete accessibility or security certification is made from these checks.
- Rule copy is English; localization-ready structure exists but no language switching is provided.

## Verification
`tests/test_pass5.mjs` checks registry version, rule metadata completeness, unique IDs, all six families, industry detection, generic/niche separation, sparse clinic findings, complete clinic page without niche findings, unknown niche generic-only behavior, restaurant findings, evidence/remediation fields and the rules endpoints. Pass 4 and remediation suites still pass unchanged in count and behavior.
