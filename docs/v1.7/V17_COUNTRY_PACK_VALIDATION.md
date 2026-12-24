# V1.7 country pack validation

Date: 2026-12-23
Status: PARTIAL. Local upload validation, lifecycle, coverage states and mismatch guard verified. Production pack content not available and not reviewed.

## What was implemented and verified

- Active pack list excludes `draft` and `archived` packs (`allPacks`), so only active packs enter sessions and plan guards.
- Pack upload runs `validatePackInput` before any write. It checks slug format and uniqueness handling, non-empty name, country name or ISO code, at least one zone, zone name and parseable coordinates with bounds. Invalid payload returns 400 `INVALID_INPUT` with a `details` array and saves nothing. Verified in `tests/test_v17.mjs` and local staging script.
- Valid upload upserts the pack with `status='draft'` and clears archive metadata. Pack list returns status, archived metadata, `coverage_state` and ISO. Draft packs are not active.
- `packs/activate` validates the stored pack and sets `status='active'`. Verified locally.
- `packs/archive` requires a reason, keeps the row and sets archived metadata; archived packs are excluded from active sessions and guards. `packs/restore` sets active.
- `packs/delete` requires `confirm_slug` equal to slug; normal removal should use archive.
- Coverage states used: registry only, geography imported, geography source-verified, sample validated, provider tested, QA passed, production approved. Coverage state is derived and shown in HQ; it is not self-certified by upload.
- Mismatch guard indexes zone names and aliases from active packs per account and rejects a plan location listed under a different country. It runs in plan preview, v1 job creation and legacy job creation before any provider call and before any job row is created. ISO comes from pack `country`, `name`, explicit ISO field or known slug token. Dial codes stored in `country_code` are ignored for ISO.
- CLI plan rejects a location not present in the selected unlocked pack unless explicit coordinates or a saved place match. It never swaps in another pack or country silently.
- Tests cover United Kingdom with New York rejected, United Kingdom with London accepted, v1 job rejection, legacy job rejection, CLI rejection, invalid upload saving nothing, draft then activate, archive and guarded delete. The staging script creates temporary GB and US guard packs, verifies London accepted and New York rejected, then removes them; it passed 45/45 against the local dev server.

## Current honest state of priority markets

| Market | Local evidence | State |
| --- | --- | --- |
| United Kingdom | Test and demo packs with London zones; staging guard pack in script | Sample validated only locally |
| United States | Test and demo packs with New York zones; staging guard pack in script | Sample validated only locally |
| Bangladesh | Dhaka fixture with Banani zone | Sample validated only locally |
| Canada, Australia, UAE, Saudi Arabia, Singapore, Germany, Netherlands, Ireland | Demo and benchmark scenario names only | Registry and fixture only |
| Any production market | Production D1 not reachable from workspace | NOT TESTED |

No market should be called a complete pack or production approved from this work.

## Remaining work before release

1. Export production `country_packs` rows into a staging copy after owner approval.
2. Check each active pack: ISO country, country name, zone names and coordinates, source licence, version and last update.
3. Run a sample plan per priority market on staging and record location accuracy and provider results.
4. Mark packs that only have a registry row as registry only. Do not present them as complete markets.
5. Decide whether to add a dedicated ISO field and stricter coordinate bounds validation in a future migration.
6. Investigate the production UK-to-New-York incident root cause on real rows; the runtime guard prevents the class of error when packs are accurate but does not prove the old data was correct.

## Known limitations

- The offline guard cannot detect a mismatch when active packs do not contain the chosen location at all. Unknown custom locations pass through as written and may return results outside the selected country. The plan preview warns about custom niche phrases, not custom locations.
- Zone names and aliases can be ambiguous across countries. Ambiguity should fail safe in pack review; do not add broad aliases without review.
- Pack upload validation checks structure and coordinate syntax, not factual accuracy or licence. Coverage states reflect evidence, not marketing.
