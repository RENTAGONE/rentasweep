# V1.7 scraping validation report

Date: 2026-12-23
Status: NOT RUN against live providers. Mocked pipeline checks and the benchmark harness self-test passed. Live accuracy remains BLOCKED.

## What is verified locally

- Discovery plan preview rejects unknown countries and cross-country pack locations before any provider call with 400 `LOCATION_COUNTRY_MISMATCH`.
- v1 multi-dimension jobs build location x niche partitions, apply target scopes, dedupe by provider id, domain, phone and name, skip DNC entries, audit candidates and report honest empty and failure states.
- Mocked Serper responses in `tests/test_v14.mjs` show raw results, unique leads, audited candidates and correct partition attribution.
- A job with zero provider results ends as `completed` with an explanatory `error_summary`, not as success with fabricated leads.
- A provider outage or rate limit ends in `failed` or `partial` with provider attempts recorded and no silent provider switch.
- The CLI plan command runs multiple resolved partitions in order and reports per-partition counts and partial results.
- Candidate audits use the existing SSRF guard. Loopback URLs are rejected before fetch.
- `tests/test_v17.mjs` and the local staging script confirm signed discovery job list and detail, replay rejection and unsigned rejection.
- Email signature failure path, pack validation, and the 21-scenario benchmark request set were validated offline.

## Benchmark harness

Tool: `tools/benchmark_scraping.mjs`.

Scenario set: 21 scenarios S01 to S21.

| Group | Scenarios |
| --- | --- |
| Single-market single-niche | S01 to S11 covering United Kingdom, United States, Canada, Australia, Bangladesh, United Arab Emirates, Saudi Arabia, Singapore, Germany, Netherlands and Ireland |
| Multi-dimension | S20 multi-location and multi-niche plan producing 4 partitions |
| Custom coordinates | S21 custom coordinates dentist plan producing 1 partition |

Modes:

- `node tools/benchmark_scraping.mjs --mock` is an offline self-test. It validates every scenario request body through the real Worker `__test.normalizeDiscoveryPlan`, checks report shape and makes no network call. It produces NO scraping accuracy numbers.
- `node tools/benchmark_scraping.mjs --live --out /tmp/v17_benchmark.json` is gated. It requires `BENCHMARK_ALLOW_LIVE=1`, `STAGING_URL` whose host contains staging or is localhost/127.0.0.1, `BENCHMARK_EMAIL` and `BENCHMARK_COOKIE` with a valid PRO or higher staging session cookie, plus a configured provider. It adds 6.5 second pacing between provider work, never prints the cookie, and records configuration and provider availability honestly. Cost remains `not_measured`; no pricing is invented.

Mock result on 2026-12-23:

```
MOCK SELF-TEST {"scenarios":21,"passed":21,"failed":0}
```

Evidence: `release/v1.7/evidence/benchmark_mock.log`.

## What is not verified

- No live Serper or SerpApi call was made. No keys exist in the workspace.
- DuckDuckGo returned HTTP 403 in the previous V1.4 dev-server check and zero candidates through local workerd. It is not proven usable.
- No geographic precision, category precision, unique yield, duplicate rate, false merge rate, coverage or cost per accepted lead was measured on real results.
- No controlled live benchmark dataset for priority markets exists yet. The scenario list and harness exist; live runs do not.

## Required live test plan (owner approval and staging needed)

1. Use an isolated staging deployment with an explicit provider spend limit.
2. Export active packs to staging and confirm the markets under test exist and are reviewed.
3. Run one UK borough or London zone query for one niche, for example Harley Street, dentist.
4. Run one US city and state query, one Bangladesh city query, one UAE or Singapore query and one custom coordinate query.
5. Run a multi-location, multi-niche plan with a total target and a per-location-niche target.
6. Run an empty market and a provider outage test with a temporary bad key.
7. For each case record: input, provider, raw results, normalized candidates, accepted unique leads, duplicates, rejections, DNC skips, failed partitions, location accuracy, niche relevance, latency, provider requests, cost if measurable, ledger charge, job ID and logs.
8. Do not publish a universal accuracy number from a small sample.

## Honest conclusion

The pipeline logic is tested with mocked provider data and the harness self-test passes 21 of 21. Real scraping remains unproven and blocks gates G6 and G7. No live benchmark result or accuracy claim is made in this report.
