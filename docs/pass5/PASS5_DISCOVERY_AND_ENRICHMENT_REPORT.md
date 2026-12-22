# Pass 5 Discovery and Enrichment Report

## Discovery remains web-first
- Web discovery uses the preserved provider order and adapters (Serper Maps, SerpApi Maps, DuckDuckGo fallback where applicable); no new provider was added.
- `POST /api/discovery/jobs` still creates a persisted job and returns results after provider orchestration; ordinary web discovery does not require a local CLI.
- Discovery does not consume lead allowance; saving a lead through `/api/leads/add-manual` follows the existing quota and DNC policy path.
- Modes and provider availability come from the real server config and `/api/providers`; without keys the API returns an honest `PROVIDER_NOT_CONFIGURED` error. Local tests use mocked provider responses and are not live verification.

## Candidate enrichment fields
Each discovery candidate now carries, in addition to existing identity and audit fields:
- `business_profile_url`: actual Google Maps place URL built from the provider's `place_id`; empty when no place id exists. Never invented.
- `social_profiles`: public profile links found on the audited page HTML (see Social Intelligence report).
- `social_activity`: default `{ state: "not_checked", note: "Public social activity was not checked. This is not a claim of inactivity." }`.
- `phone_state` and `phone_state_label`: one of the four conservative states computed from phone type and explicit WhatsApp evidence.
- `whatsapp_verified`: true only when the audited page contains a real WhatsApp link.
- `rules_version`, `audited_at`, `niche_detected`, `niche_findings`, `findings`.

## Lead enrichment and provenance
- Manual add and discovery save preserve `place_id`, listing URL, social profiles, niche findings, audit findings and phone state in the lead payload.
- Phone normalization stays separate from classification: original source formatting is kept where no valid E.164 exists; valid numbers use E.164; classification is `MOBILE`, `FIXED_LINE`, `TOLL_FREE`, `VOIP` or `UNKNOWN`.
- Source provider, audit timestamp, rule version and observation timestamps are stored for evidence.
- Preservation of baseline candidate defect and score behavior: discovery candidate audits intentionally do not pass phone type into the generic audit input, keeping Pass 4 candidate scores and defect lists stable while phone state is computed separately for display. `tests/test_pass4.mjs` passed after this correction.

## Phone and WhatsApp states
| State | Trigger | UI action |
| --- | --- | --- |
| `VERIFIED_WHATSAPP` | Explicit WhatsApp link evidence on the audited page plus a usable number | WhatsApp link plus call option |
| `DIRECT_MOBILE_UNVERIFIED` | Number classified as mobile, no WhatsApp evidence | Call/tel action; label says WhatsApp unverified |
| `RECEPTION_LANDLINE` | Fixed line, toll free or reception number | Call action; no WhatsApp |
| `UNCLASSIFIED` | Insufficient or invalid evidence | No contact action; route not verified |

## Limitations
- No live provider credentials were available, so real provider result shapes, rate limits, paid usage and live page fetches were not verified.
- Coordinates and region-level fields are only present when a provider supplies them; they were not synthesized.
- Owner-editable country packs and niche mappings were not added to HQ in this build.
- Multi-source conflict display is limited to preserving source-specific values; the current provider pipeline does not perform a full cross-source reconciliation UI.
