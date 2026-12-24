// V1.7 scraping benchmark harness.
//
//   node tools/benchmark_scraping.mjs --mock
//     Offline self-test. Validates every scenario request body against the real
//     Worker plan normalizer and checks the report shape. Makes no network call
//     and produces NO scraping accuracy numbers.
//
//   BENCHMARK_ALLOW_LIVE=1 STAGING_URL=https://staging.example \
//   BENCHMARK_COOKIE='rs_session=...' BENCHMARK_EMAIL=pro@example.invalid \
//   node tools/benchmark_scraping.mjs --live --out /tmp/v17_benchmark.json
//     Runs the scenarios against a staging deployment using a signed-in PRO (or
//     higher) test account cookie. The cookie is read from the environment only
//     and never printed. Use an isolated staging deployment with an approved
//     provider spend cap. This script does not change provider keys or quotas.
//
// The live run is a small controlled sample, not a universal accuracy claim.
// No pricing or cost number is invented; cost stays "not_measured".

import { writeFileSync } from "node:fs";
import worker, { __test } from "../cloudflare_app/src/worker.js";

const args = process.argv.slice(2);
const mock = args.includes("--mock");
const live = args.includes("--live");
const outIndex = args.indexOf("--out");
const outPath = outIndex >= 0 ? args[outIndex + 1] : "";

const MARKETS = [
  { id: "GB", country: "United Kingdom" },
  { id: "US", country: "United States" },
  { id: "CA", country: "Canada" },
  { id: "AU", country: "Australia" },
  { id: "BD", country: "Bangladesh" },
  { id: "AE", country: "United Arab Emirates" },
  { id: "SA", country: "Saudi Arabia" },
  { id: "SG", country: "Singapore" },
  { id: "DE", country: "Germany" },
  { id: "NL", country: "Netherlands" },
  { id: "IE", country: "Ireland" },
];

function v1Scenario(id, market, label, locations, niches, target, note = "") {
  return {
    id,
    market,
    label,
    note,
    body: {
      countries: [market],
      locations: locations.map(([raw_input, country_code]) => ({ raw_input, country_code, type: "locality" })),
      niches,
      search: { mode: "balanced" },
      target,
    },
  };
}

const SCENARIOS = [
  v1Scenario("S01", "GB", "London Harley Street dentists", [["Harley Street", "GB"]], ["dentist"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S02", "GB", "London Shoreditch roofers", [["Shoreditch", "GB"]], ["roofers"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S03", "GB", "Manchester plumbers", [["Manchester", "GB"]], ["plumbers"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S04", "GB", "Birmingham electricians", [["Birmingham", "GB"]], ["electricians"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S05", "US", "New York dentists", [["New York", "US"]], ["dentist"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S06", "US", "Austin HVAC", [["Austin", "US"]], ["hvac"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S07", "US", "Chicago lawyers", [["Chicago", "US"]], ["lawyers"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S08", "CA", "Toronto dentists", [["Toronto", "CA"]], ["dentist"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S09", "CA", "Vancouver plumbers", [["Vancouver", "CA"]], ["plumbers"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S10", "AU", "Sydney dentists", [["Sydney", "AU"]], ["dentist"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S11", "AU", "Melbourne plumbers", [["Melbourne", "AU"]], ["plumbers"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S12", "BD", "Dhaka Banani dentists", [["Banani", "BD"]], ["dentist"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S13", "BD", "Dhaka Gulshan roofers", [["Gulshan", "BD"]], ["roofers"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S14", "AE", "Dubai dental clinics", [["Dubai", "AE"]], ["dental clinic"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S15", "SA", "Riyadh contractors", [["Riyadh", "SA"]], ["contractors"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S16", "SG", "Singapore dental clinics", [["Singapore", "SG"]], ["dental clinic"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S17", "DE", "Berlin dentists", [["Berlin", "DE"]], ["dentist"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S18", "NL", "Amsterdam dentists", [["Amsterdam", "NL"]], ["dentist"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S19", "IE", "Dublin dentists", [["Dublin", "IE"]], ["dentist"], { scope: "job_total_unique", value: 10 }),
  v1Scenario("S20", "GB", "Multi-location multi-niche plan", [["London", "GB"], ["Manchester", "GB"]], ["dentist", "orthodontist"], { scope: "per_location_niche", value: 5 }, "4 partitions, max intended 20"),
  {
    id: "S21",
    market: "GB",
    label: "Custom coordinates dentist",
    note: "Legacy request shape with explicit lat,lng coordinates and no pack zone",
    body: { location: "51.52,-0.15", category: "dentists", country: "GB", mode: "hybrid", limit: 10 },
  },
];

function canonical(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (typeof value === "object") {
    return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function planFor(scenario) {
  const result = __test.normalizeDiscoveryPlan(scenario.body);
  return result;
}

async function runMock() {
  const rows = [];
  let failed = 0;
  for (const scenario of SCENARIOS) {
    const result = planFor(scenario);
    const plan = result.plan || {};
    const parts = (plan.partitions || []).length;
    const ok = result.ok === true && result.errors.length === 0 && parts >= 1;
    if (!ok) failed += 1;
    rows.push({
      id: scenario.id,
      market: scenario.market,
      label: scenario.label,
      ok,
      partitions: parts,
      fetch_mode: plan.search && plan.search.fetch_mode,
      max_intended: plan.target_summary && plan.target_summary.max_intended,
      errors: result.errors,
      warnings: (result.warnings || []).map((w) => w.code || w),
    });
    console.log((ok ? "ok " : "not ok ") + scenario.id + " " + scenario.label + " | partitions " + parts + " | mode " + (plan.search && plan.search.fetch_mode) + (ok ? "" : " :: " + JSON.stringify(result.errors)));
  }
  const multi = rows.find((r) => r.id === "S20");
  if (multi && multi.partitions !== 4) {
    failed += 1;
    console.log("not ok S20 expected 4 partitions, got " + multi.partitions);
  }
  const report = {
    tool: "benchmark_scraping",
    version: "1.7",
    generated_at: new Date().toISOString(),
    mock: true,
    live: false,
    note: "Offline harness self-test only. No provider was called and no scraping accuracy is measured here.",
    scenarios_total: SCENARIOS.length,
    scenarios_ok: rows.filter((r) => r.ok).length,
    failed,
    scenarios: rows,
  };
  if (outPath) writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log("\nMOCK SELF-TEST " + JSON.stringify({ scenarios: SCENARIOS.length, passed: rows.filter((r) => r.ok).length, failed }));
  if (failed > 0) process.exitCode = 1;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestJson(base, cookie, method, path, body, origin) {
  const response = await fetch(base + path, {
    method,
    headers: {
      accept: "application/json",
      cookie,
      origin,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = {};
  try { data = JSON.parse(text); } catch (err) { data = { raw: text.slice(0, 200) }; }
  return { status: response.status, data };
}

async function runLive() {
  const base = String(process.env.STAGING_URL || "").replace(/\/$/, "");
  const cookie = String(process.env.BENCHMARK_COOKIE || "").trim();
  const email = String(process.env.BENCHMARK_EMAIL || "").trim();
  const allow = String(process.env.BENCHMARK_ALLOW_LIVE || "").trim();
  const delayMs = Math.max(0, Number(process.env.BENCHMARK_DELAY_MS || 6500));
  if (!base || !cookie || !allow) {
    console.error("Live mode needs STAGING_URL, BENCHMARK_COOKIE (rs_session=...) and BENCHMARK_ALLOW_LIVE=1. Nothing was sent.");
    process.exit(2);
  }
  let host = "";
  try { host = new URL(base).hostname.toLowerCase(); } catch (err) { host = ""; }
  const stagingHost = host.includes("staging") || host === "localhost" || host === "127.0.0.1";
  if (!stagingHost) {
    console.error("Refusing live run: URL host must contain staging or be localhost/127.0.0.1. This tool does not run against production.");
    process.exit(2);
  }
  const origin = String(process.env.STAGING_ORIGIN || base).replace(/\/$/, "");
  if (!/^rs_session=/.test(cookie)) {
    console.error("BENCHMARK_COOKIE must be the rs_session cookie pair, for example rs_session=123.nonce.signature.");
    process.exit(2);
  }

  const preflight = [];
  let hardFail = "";
  const me = await requestJson(base, cookie, "GET", "/api/auth/me", undefined, origin);
  const planName = String((me.data && me.data.plan) || "").toUpperCase();
  const planOk = me.status === 200 && ["PRO", "AGENCY", "OWNER"].includes(planName);
  preflight.push({ check: "signed-in PRO or higher test account", ok: planOk, detail: "status " + me.status + " plan " + (planName || "unknown") });
  if (!planOk) hardFail = "Account preflight failed: need a signed-in PRO, AGENCY or OWNER test account cookie.";
  const providersRes = await requestJson(base, cookie, "GET", "/api/providers", undefined, origin);
  const providers = (providersRes.data && providersRes.data.providers) || [];
  const paid = providers.find((p) => (p.id === "serper" || p.id === "serpapi") && p.configured);
  const free = providers.find((p) => p.id === "duckduckgo" && p.free);
  const providerOk = providersRes.status === 200 && Boolean(paid || free);
  preflight.push({ check: "a discovery provider is configured", ok: providerOk, detail: paid ? "paid provider configured: " + paid.id : free ? "free fallback only, paid provider not configured" : "none configured" });
  if (!providerOk && !hardFail) hardFail = "No discovery provider is configured on this staging deployment.";
  if (email) preflight.push({ check: "test account label", ok: true, detail: email.replace(/^(.).*(@.*)$/, "$1***$2") });
  for (const item of preflight) console.log((item.ok ? "ok " : "not ok ") + item.check + " :: " + item.detail);
  if (hardFail) {
    console.error(hardFail);
    process.exit(1);
  }

  let askedAt = 0;
  const rows = [];
  for (let index = 0; index < SCENARIOS.length; index += 1) {
    const scenario = SCENARIOS[index];
    const wait = Math.max(0, delayMs - (Date.now() - askedAt));
    if (index > 0 && wait > 0) await sleep(wait);
    const started = Date.now();
    askedAt = started;
    let response = await requestJson(base, cookie, "POST", "/api/discovery/jobs", scenario.body, origin);
    if (response.status === 429 && response.data && response.data.retry_after) {
      await sleep(Number(response.data.retry_after) * 1000 + 500);
      askedAt = Date.now();
      response = await requestJson(base, cookie, "POST", "/api/discovery/jobs", scenario.body, origin);
    }
    const elapsed = Date.now() - started;
    const job = (response.data && response.data.job) || {};
    const counts = job.counts || {};
    const attempts = job.provider_attempts || [];
    const status = String(job.status || "").toLowerCase();
    const ok = response.status === 200 && ["completed", "partial", "empty"].includes(status);
    rows.push({
      id: scenario.id,
      market: scenario.market,
      label: scenario.label,
      note: scenario.note || "",
      http_status: response.status,
      ok,
      job_id: job.id || null,
      status: job.status || "",
      error_code: (response.data && response.data.code) || "",
      error_summary: job.error_summary || (response.data && response.data.message) || "",
      provider_used: job.provider_used || null,
      provider_attempts: attempts.map((a) => ({ provider: a.provider, status: a.status, count: a.count, error: a.error || "" })),
      partitions: (job.partitions || []).length,
      counts: {
        found: Number(counts.found || 0),
        unique: Number(counts.unique || 0),
        accepted: Number(counts.accepted || 0),
        audited: Number(counts.audited || 0),
        saved: Number(counts.saved || 0),
        dnc_skipped: Number(counts.dnc_skipped || 0),
      },
      candidates_returned: (job.candidates || []).length,
      latency_ms: elapsed,
      cost: "not_measured",
    });
    console.log((ok ? "ok " : "not ok ") + scenario.id + " " + scenario.label + " | http " + response.status + " | status " + (job.status || "-") + " | unique " + Number(counts.unique || 0) + " | accepted " + Number(counts.accepted || 0) + " | " + elapsed + "ms" + (ok ? "" : " :: " + (job.error_summary || (response.data && response.data.message) || "")));
    if (response.status === 401 || response.status === 403) {
      console.error("Authentication rejected; stopping live run.");
      break;
    }
  }
  const totals = rows.reduce((acc, row) => {
    acc.found += row.counts.found;
    acc.unique += row.counts.unique;
    acc.accepted += row.counts.accepted;
    acc.audited += row.counts.audited;
    acc.latency_ms += row.latency_ms;
    if (row.ok) acc.ok += 1; else acc.failed += 1;
    return acc;
  }, { found: 0, unique: 0, accepted: 0, audited: 0, latency_ms: 0, ok: 0, failed: 0 });
  const report = {
    tool: "benchmark_scraping",
    version: "1.7",
    generated_at: new Date().toISOString(),
    mock: false,
    live: true,
    staging_url: base,
    account_plan: planName,
    note: "Small controlled staging sample. Single run per scenario. Not a universal accuracy claim. Cost is not measured. Provider terms and licences must be reviewed separately.",
    preflight,
    scenarios_total: SCENARIOS.length,
    scenarios_run: rows.length,
    totals,
    scenarios: rows,
  };
  if (outPath) writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log("\nLIVE BENCHMARK " + JSON.stringify({ run: rows.length, ok: totals.ok, failed: totals.failed, found: totals.found, unique: totals.unique, accepted: totals.accepted }));
  if (totals.failed > 0 || rows.length < SCENARIOS.length) process.exitCode = 1;
}

if (mock && live) {
  console.error("Choose either --mock or --live.");
  process.exit(2);
} else if (mock) {
  await runMock();
} else if (live) {
  await runLive();
} else {
  console.log("Scraping benchmark harness. Use --mock for the offline self-test or --live with the required environment variables (see the header of this file). No live run was started.");
  process.exit(0);
}
