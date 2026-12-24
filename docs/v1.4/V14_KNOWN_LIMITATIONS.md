# V1.4 known limitations

These are the limitations after final verification. Items marked blocker must be closed before a production release or before a related feature is enabled.

## Release blockers before production
- Remote Cloudflare staging deploy and remote D1 migration were not run. Verification used local workerd + local D1 only. No Cloudflare credentials exist in the workspace. Run the staging deploy and migration, then repeat `tools/verify_v14_staging.mjs` and `tools/verify_v14_load.mjs` against staging.
- Real paid discovery providers (Serper, SerpApi) were not tested because no keys exist here. Free DuckDuckGo returned HTTP 403 in the dev server and zero candidates through local workerd. Run a controlled live provider test on staging before release.
- Production country-pack rows were not available. The UK-to-New-York mismatch root cause is still unproven. Review and correct or archive the affected production packs before release.
- Real email delivery (Resend/Brevo) and OTP/magic-link delivery were not tested. Email auth was disabled in local verification. Configure and test a provider on staging before enabling email auth.

## Blocker only if proposed caps are enabled
- Legacy CLI quota paths (`/api/score-and-filter` and `consume_quota`) still enforce the existing counters atomically but do not write `usage_ledger`. Monthly and rolling-window caps are not enforced on those paths. This is acceptable while `FREE_MONTHLY_CAP`, `FREE_BURST_LIMIT`, `PRO_BURST_LIMIT` and `AGENCY_FAIR_USE_CAP` remain 0/off. Wire those paths to the ledger before enabling the V1.4 proposal values.

## Accepted documented limitations for this slice
- Discovery jobs still run synchronously inside the request. The v1 plan limit is 12 partitions, 10 provider results fetched per partition, and 1,000 intended leads per job. No background queue was added. Large plans are slow and can hit request limits.
- The v1 plan builder runs partitions sequentially to avoid provider bursts.
- CLI cannot execute a multi-dimension plan or read plan JSON. It receives one sweep command only when the plan maps exactly; otherwise the web UI states that and offers the JSON download.
- The bundled client `country_packs.json` is still an empty remote stub; real packs come from D1. Pack upload validates only that a slug exists. There is no geocoder or semantic check that a zone name, coordinates and country agree.
- `usage_ledger` records accepted leads for new lead acceptance and the current session quota path. Legacy CLI paths described above are the gap.
- Archetype detection is a heuristic from HTML markers and niche text. Unknown sites keep the conservative local-service rule set.
- Niche findings remain keyword checks; a missing keyword is not proof a feature is absent, and each finding states this limitation.
- Pricing page copy still shows live plan defaults. Proposal values (FREE 300/month and 15 per rolling 12h, PRO 3,000, AGENCY 200 GOD-TIER) need owner approval before any live change.
- HQ rule cards show registry fields; rules are still not editable from HQ (matches R16 direction for this slice). The rules API reports `editable:false`.
- Browser verification ran in headless Chromium at 1440x900 and 390x844. Real phones, tablets, Safari, Firefox and screen readers were not tested. An automated accessibility scanner was not rerun after the final UI edits.
- Performance numbers were measured on a single local workerd process with local SQLite on a shared cloud VM. They do not represent Cloudflare edge latency, remote D1 contention, or multi-region throughput.
- Real provider timeout and retry paths were verified with mocked tests only. Live provider timeout and retry were not measured.
