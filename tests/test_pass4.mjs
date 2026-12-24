// Pass 4 web discovery and provider-status checks.
//
//   node tests/test_pass4.mjs
//
// Uses the real worker.js with an in-memory SQLite D1 shim. All discovery
// providers and website fetches are mocked: no network and no paid keys.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";
import { makeD1, openDatabase } from "./lib/d1_sqlite.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(here, "..", "cloudflare_app", "schema.sql"), "utf8");
const HOST = "https://staging.rentasweep.test";
const SECRET = "pass4-session-secret";
const ADMIN = "pass4-admin-secret";
const SERPER_KEY = "serper-secret-value-never-leak";
const SERPAPI_KEY = "serpapi-secret-value-never-leak";

let passed = 0;
function check(name, condition, detail = "") {
  if (!condition) {
    console.error("not ok " + name + (detail ? " :: " + detail : ""));
    process.exitCode = 1;
    return;
  }
  passed += 1;
  console.log("ok " + name);
}

const db = openDatabase(":memory:");
db.exec(schema);
const env = {
  DB: makeD1(db),
  SESSION_HMAC_SECRET: SECRET,
  ADMIN_SECRET: ADMIN,
  PUBLIC_ORIGIN: HOST,
  PAYMENTS_ENABLED: "true",
  PUBLIC_SIGNUP_ENABLED: "true",
  SERPER_API_KEY: SERPER_KEY,
  SERPAPI_API_KEY: SERPAPI_KEY,
};
const envNoKeys = { ...env, SERPER_API_KEY: "", SERPAPI_API_KEY: "" };

function stamp() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function addUser(email, plan, role = "member", extra = {}) {
  db.prepare("INSERT INTO users (email, name, plan, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(email, email, plan, role, extra.status || "active", stamp());
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email);
}

async function cookieFor(email) {
  const u = db.prepare("SELECT id, token_version FROM users WHERE email = ?").get(email);
  return "rs_session=" + u.id + "." + (await __test.hmacHex(SECRET, u.id + ":" + (u.token_version || 1)));
}

let ipCounter = 0;
function freshIp() {
  ipCounter += 1;
  return "203.0.113." + ipCounter;
}

async function request(targetEnv, path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!options.noOrigin && !Object.prototype.hasOwnProperty.call(headers, "origin")) headers.origin = HOST;
  if (!headers["cf-connecting-ip"]) headers["cf-connecting-ip"] = freshIp();
  const response = await worker.fetch(
    new Request(HOST + path, {
      method: options.method || "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    targetEnv,
    { waitUntil() {} }
  );
  return response;
}

async function postJson(targetEnv, path, body, cookie, extraHeaders = {}) {
  return request(targetEnv, path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...extraHeaders },
    body,
  });
}

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

const okHtml = '<html><head><title>Smile</title></head><body><h1>Smile Dental</h1><a href="tel:+8801712345678">Call</a><form><input name="name"></form><p>Welcome</p></body></html>';

const email = "p4free@staging.rentasweep.invalid";
const user = addUser(email, "FREE");
const cookie = await cookieFor(email);
const otherEmail = "p4other@staging.rentasweep.invalid";
addUser(otherEmail, "FREE");
const otherCookie = await cookieFor(otherEmail);

async function runWithFetch(mockFetch, fn) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
}

// ---------------------------------------------------------------- auth and validation
{
  const anonCreate = await postJson(env, "/api/discovery/jobs", { location: "Banani", category: "dentist" }, null);
  const anonCreateBody = await anonCreate.json();
  check("discovery requires a session", anonCreate.status === 401 && anonCreateBody.code === "SESSION_MISSING", String(anonCreate.status));

  const anonProviders = await request(env, "/api/providers");
  check("provider status requires a session", anonProviders.status === 401, String(anonProviders.status));

  const csrf = await request(env, "/api/discovery/jobs", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { location: "Banani", category: "dentist" },
    noOrigin: true,
  });
  check("discovery POST is CSRF protected", csrf.status === 403 && (await csrf.json()).code === "CSRF_REJECTED", String(csrf.status));

  const missing = await postJson(env, "/api/discovery/jobs", { location: "Banani" }, cookie);
  check("discovery requires category", missing.status === 400 && (await missing.json()).code === "INVALID_INPUT", String(missing.status));

  const badMode = await postJson(env, "/api/discovery/jobs", { location: "Banani", category: "dentist", mode: "turbo" }, cookie);
  check("discovery rejects unknown mode", badMode.status === 400, String(badMode.status));

  const noProvider = await postJson(envNoKeys, "/api/discovery/jobs", { location: "Banani", category: "dentist", mode: "api" }, cookie);
  const noProviderBody = await noProvider.json();
  check("api mode without keys fails honestly", noProvider.status === 503 && noProviderBody.code === "PROVIDER_NOT_CONFIGURED", JSON.stringify(noProviderBody));

  const holdEmail = "p4hold@staging.rentasweep.invalid";
  addUser(holdEmail, "FREE", "member", { status: "hold" });
  const holdCookie = await cookieFor(holdEmail);
  const hold = await postJson(env, "/api/discovery/jobs", { location: "Banani", category: "dentist" }, holdCookie);
  check("hold account cannot start discovery", hold.status === 403 && (await hold.json()).code === "ACCOUNT_ON_HOLD", String(hold.status));
}

// ---------------------------------------------------------------- provider waterfall, audit, dedupe, DNC
{
  db.prepare("INSERT INTO dnc_list (user_id, normalized_domain, phone, reason, created_at) VALUES (?, ?, ?, 'test', ?)")
    .run(user.id, "dnc.example.invalid", "", stamp());
  const fetchCalls = [];
  const mock = async (target, init = {}) => {
    const url = String(target);
    fetchCalls.push({ url, method: init.method || "GET" });
    if (url === "https://google.serper.dev/maps") {
      const body = JSON.parse(init.body);
      check("serper query includes location and category", body.q === "dentist in Banani, Bangladesh", body.q);
      return jsonResponse({
        places: [
          { title: "Smile Dental", address: "Road 1, Banani", phoneNumber: "+880 1712-345678", website: "https://smile.example.invalid", placeId: "pA", rating: 4.2, ratingCount: 24 },
          { title: "Smile Dental Duplicate", website: "https://smile.example.invalid", placeId: "pA", rating: 4.2, ratingCount: 24 },
          { title: "Blocked DNC Clinic", website: "https://dnc.example.invalid", placeId: "pC", phoneNumber: "+880 1811-000000" },
          { title: "No Site Rich Clinic", address: "Road 9", phoneNumber: "+880 1911-222333", placeId: "pD", rating: 4.9, ratingCount: 82 },
        ],
      });
    }
    if (url.startsWith("https://smile.example.invalid")) {
      return new Response(okHtml, { status: 200, headers: { "content-type": "text/html" } });
    }
    throw new Error("unexpected fetch " + url);
  };
  const response = await runWithFetch(mock, () =>
    postJson(env, "/api/discovery/jobs", { location: "Banani", category: "dentist", country: "Bangladesh", limit: 5, mode: "hybrid" }, cookie)
  );
  const body = await response.json();
  const job = body.job || {};
  check("serper job returns 200 and completed state", response.status === 200 && body.ok === true && job.status === "completed", JSON.stringify({ status: response.status, jobStatus: job.status, body }));
  check("job records provider used and attempts", job.provider_used === "serper" && job.provider_attempts.length === 1 && job.provider_attempts[0].status === "ok", JSON.stringify(job.provider_attempts));
  check("job counts dedupe and DNC skips", job.counts && job.counts.found === 4 && job.counts.unique === 2 && job.counts.dnc_skipped === 1 && job.counts.audited === 1, JSON.stringify(job.counts));
  const audited = (job.candidates || []).find((c) => c.place_id === "pA");
  const noSite = (job.candidates || []).find((c) => c.place_id === "pD");
  check("audited candidate uses canonical friction score", audited && audited.audit_status === "audited" && audited.friction_score === 26 && audited.friction_band === "green", JSON.stringify(audited));
  check("audited candidate carries evidence-backed findings", audited && audited.defect_codes.includes("no_mobile_viewport") && audited.defect_codes.includes("no_local_schema") && audited.money_leaks.length === 2 && audited.leak_summary.includes("Search engines cannot confirm") && audited.leak_summary.includes("not built for mobile"), JSON.stringify(audited && { codes: audited.defect_codes, summary: audited.leak_summary }));
  check("missing website candidate scores 100 with no_website status", noSite && noSite.audit_status === "no_website" && noSite.friction_score === 100 && noSite.friction_band === "critical" && noSite.defect_codes.includes("no_site"), JSON.stringify(noSite));
  check("candidate source provider is recorded", audited && audited.source_provider === "serper" && noSite && noSite.source_provider === "serper", JSON.stringify({ a: audited && audited.source_provider, d: noSite && noSite.source_provider }));
  check("job persisted in jobs table", db.prepare("SELECT status, job_type, user_id FROM jobs WHERE id = ?").get(job.id)?.status === "completed" && db.prepare("SELECT job_type FROM jobs WHERE id = ?").get(job.id)?.job_type === "discovery", JSON.stringify(db.prepare("SELECT * FROM jobs WHERE id = ?").get(job.id)));
  check("discovery does not consume lead quota", db.prepare("SELECT daily_used FROM users WHERE id = ?").get(user.id).daily_used === 0, String(db.prepare("SELECT daily_used FROM users WHERE id = ?").get(user.id).daily_used));

  const ownGet = await request(env, "/api/discovery/jobs/" + job.id, { headers: { cookie } });
  const ownGetBody = await ownGet.json();
  check("owner can read a persisted discovery job", ownGet.status === 200 && ownGetBody.job.id === job.id && ownGetBody.job.candidates.length === 2, String(ownGet.status));

  const otherGet = await request(env, "/api/discovery/jobs/" + job.id, { headers: { cookie: otherCookie } });
  check("another user cannot read the job", otherGet.status === 404 && (await otherGet.json()).code === "NOT_FOUND", String(otherGet.status));

  const ownList = await request(env, "/api/discovery/jobs?limit=5", { headers: { cookie } });
  const ownListBody = await ownList.json();
  const otherList = await request(env, "/api/discovery/jobs?limit=5", { headers: { cookie: otherCookie } });
  const otherListBody = await otherList.json();
  check("job list is tenant scoped and omits candidates", ownList.status === 200 && ownListBody.jobs.length === 1 && !("candidates" in ownListBody.jobs[0]) && otherList.status === 200 && otherListBody.jobs.length === 0, JSON.stringify({ own: ownListBody.jobs.length, other: otherListBody.jobs.length }));

  // Save through the existing add-manual policy path.
  const websiteFetch = async (target) => {
    const url = String(target);
    if (url.startsWith("https://smile.example.invalid")) return new Response(okHtml, { status: 200, headers: { "content-type": "text/html" } });
    throw new Error("unexpected fetch " + url);
  };
  const saveBody = { url: audited.website, business_name: audited.business_name, city: audited.location, country: audited.country, niche: audited.category, phone: audited.phone, place_id: audited.place_id, rating: audited.rating, reviews: audited.reviews };
  const saved = await runWithFetch(websiteFetch, () => postJson(env, "/api/leads/add-manual", saveBody, cookie));
  const savedBody = await saved.json();
  check("saving a discovered candidate creates a lead and consumes one unlock", saved.status === 200 && savedBody.created === true && savedBody.friction_score === 26 && db.prepare("SELECT daily_used FROM users WHERE id = ?").get(user.id).daily_used === 1, JSON.stringify(savedBody));
  const savedAgain = await runWithFetch(websiteFetch, () => postJson(env, "/api/leads/add-manual", saveBody, cookie));
  const savedAgainBody = await savedAgain.json();
  check("saving the same candidate again is a duplicate and costs no quota", savedAgain.status === 200 && savedAgainBody.created === false && savedAgainBody.duplicate === true && db.prepare("SELECT daily_used FROM users WHERE id = ?").get(user.id).daily_used === 1, JSON.stringify(savedAgainBody));

  const rerun = await runWithFetch(mock, () =>
    postJson(env, "/api/discovery/jobs", { location: "Banani", category: "dentist", country: "Bangladesh", limit: 5, mode: "hybrid" }, cookie)
  );
  const rerunBody = await rerun.json();
  const rerunAudited = (rerunBody.job.candidates || []).find((c) => c.place_id === "pA");
  check("rerun marks an already saved candidate", rerun.status === 200 && rerunBody.job.counts.already_saved === 1 && rerunAudited && rerunAudited.already_saved === true, JSON.stringify(rerunBody.job && rerunBody.job.counts));
}

// ---------------------------------------------------------------- Serper failure falls back to SerpApi; blocked website is not scored
{
  const calls = [];
  const mock = async (target) => {
    const url = String(target);
    calls.push(url);
    if (url === "https://google.serper.dev/maps") return jsonResponse({ error: "down" }, 500);
    if (url.startsWith("https://serpapi.com/search.json")) {
      return jsonResponse({ local_results: [{ title: "Metadata Trap", website: "http://169.254.169.254/latest/meta-data", place_id: "pMeta", phone: "+1 555 0100" }] });
    }
    throw new Error("unexpected fetch " + url);
  };
  const response = await runWithFetch(mock, () =>
    postJson(env, "/api/discovery/jobs", { location: "Austin", category: "dentist", country: "us", limit: 3, mode: "hybrid" }, cookie)
  );
  const body = await response.json();
  const job = body.job || {};
  check("serper failure falls back to SerpApi", response.status === 200 && job.status === "completed" && job.provider_used === "serpapi" && job.provider_attempts[0].provider === "serper" && job.provider_attempts[0].status === "error" && job.provider_attempts[1].provider === "serpapi" && job.provider_attempts[1].status === "ok", JSON.stringify(job.provider_attempts));
  const candidate = (job.candidates || [])[0];
  check("blocked website is marked blocked with no fabricated score", candidate && candidate.audit_status === "blocked" && candidate.friction_score === null && candidate.friction_band === null && candidate.defect_codes.length === 0, JSON.stringify(candidate));
  check("metadata host was never fetched", !calls.some((u) => u.includes("169.254.169.254")), JSON.stringify(calls));
}

// ---------------------------------------------------------------- hybrid falls back to DuckDuckGo; api mode fails honestly
{
  const ddgHtml = '<html><body><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Ffree.example.invalid%2Fclinic">Free Clinic &amp; Co</a></body></html>';
  const calls = [];
  const mock = async (target) => {
    const url = String(target);
    calls.push(url);
    if (url === "https://google.serper.dev/maps") return jsonResponse({ error: "down" }, 503);
    if (url.startsWith("https://serpapi.com/search.json")) return jsonResponse({ error: "down" }, 502);
    if (url === "https://html.duckduckgo.com/html/") return new Response(ddgHtml, { status: 200, headers: { "content-type": "text/html" } });
    if (url.startsWith("https://free.example.invalid")) {
      return new Response('<html><head><meta name="viewport" content="width=device-width"><script type="application/ld+json">{"@type":"LocalBusiness"}</script></head><body><form></form><a href="tel:+15550101">Call</a></body></html>', { status: 200, headers: { "content-type": "text/html" } });
    }
    throw new Error("unexpected fetch " + url);
  };
  const hybrid = await runWithFetch(mock, () =>
    postJson(env, "/api/discovery/jobs", { location: "Manila", category: "dentist", mode: "hybrid", limit: 2 }, cookie)
  );
  const hybridBody = await hybrid.json();
  const job = hybridBody.job || {};
  check("hybrid waterfall reaches DuckDuckGo when paid providers fail", hybrid.status === 200 && job.status === "completed" && job.provider_used === "duckduckgo" && job.counts.found === 1, JSON.stringify({ status: hybrid.status, job }));
  const freeCandidate = (job.candidates || [])[0];
  check("DuckDuckGo result is normalized and dedecoded", freeCandidate && freeCandidate.business_name === "Free Clinic & Co" && freeCandidate.website === "https://free.example.invalid/clinic" && freeCandidate.source_provider === "duckduckgo", JSON.stringify(freeCandidate));
  check("clean website can score 0 with canonical defects absent", freeCandidate && freeCandidate.audit_status === "audited" && freeCandidate.friction_score === 0 && freeCandidate.friction_band === "green", JSON.stringify(freeCandidate));
  check("paid provider failures are recorded", job.provider_attempts[0].error === "http_503" && job.provider_attempts[1].error === "http_502", JSON.stringify(job.provider_attempts));

  const apiFail = await runWithFetch(mock, () =>
    postJson(env, "/api/discovery/jobs", { location: "Manila", category: "dentist", mode: "api", limit: 2 }, cookie)
  );
  const apiFailBody = await apiFail.json();
  check("api mode with all providers failing records a failed job", apiFail.status === 200 && apiFailBody.ok === true && apiFailBody.job.status === "failed" && apiFailBody.job.error_summary.length > 0 && apiFailBody.job.candidates.length === 0, JSON.stringify(apiFailBody));

  const freeOnly = await runWithFetch(mock, () =>
    postJson(envNoKeys, "/api/discovery/jobs", { location: "Manila", category: "dentist", mode: "hybrid", limit: 2 }, cookie)
  );
  const freeOnlyBody = await freeOnly.json();
  const skipped = freeOnlyBody.job.provider_attempts.filter((a) => a.status === "skipped" && a.reason === "not_configured");
  check("hybrid without keys skips unconfigured paid providers and uses free", freeOnly.status === 200 && freeOnlyBody.job.provider_used === "duckduckgo" && skipped.length === 2, JSON.stringify(freeOnlyBody.job && freeOnlyBody.job.provider_attempts));
}

// ---------------------------------------------------------------- provider status and rate limit
{
  const statusRes = await request(env, "/api/providers", { headers: { cookie } });
  const raw = await statusRes.text();
  const body = JSON.parse(raw);
  const ids = (body.providers || []).map((p) => p.id);
  check("provider status lists the approved waterfall", statusRes.status === 200 && ids.join(",") === "serper,serpapi,duckduckgo" && body.priority.join(",") === "serper,serpapi,duckduckgo", JSON.stringify(body.providers));
  check("provider status reports configured booleans without key values", body.providers[0].configured === true && !raw.includes(SERPER_KEY) && !raw.includes(SERPAPI_KEY) && body.key_storage === "server_encrypted" && body.user_keys_supported === true, raw);

  const envOneKey = { ...env, SERPAPI_API_KEY: "" };
  const oneKey = await request(envOneKey, "/api/providers", { headers: { cookie } });
  const oneKeyBody = await oneKey.json();
  check("provider status reflects a missing secondary key", oneKey.status === 200 && oneKeyBody.providers[0].configured === true && oneKeyBody.providers[1].configured === false && oneKeyBody.providers[2].configured === true, JSON.stringify(oneKeyBody.providers));

  const rateIp = "198.51.100.77";
  let lastStatus = 0;
  let lastBody = null;
  for (let i = 0; i < 11; i += 1) {
    const res = await postJson(env, "/api/discovery/jobs", { location: "Banani" }, cookie, { "cf-connecting-ip": rateIp });
    lastStatus = res.status;
    lastBody = await res.json();
  }
  check("discovery creation is rate limited after 10 runs per minute", lastStatus === 429 && lastBody.code === "RATE_LIMITED" && lastBody.retry_after === 60, JSON.stringify({ lastStatus, lastBody }));
}


// ---------------------------------------------------------------- validation, limits, empty results, malformed provider
{
  const nullRes = await request(env, "/api/discovery/jobs", { method: "POST", headers: { "content-type": "application/json", cookie }, body: null });
  check("discovery rejects a JSON null body with 400", nullRes.status === 400 && (await nullRes.json()).code === "INVALID_INPUT", String(nullRes.status));
  const arrayRes = await request(env, "/api/discovery/jobs", { method: "POST", headers: { "content-type": "application/json", cookie }, body: [] });
  check("discovery rejects an array body with 400", arrayRes.status === 400 && (await arrayRes.json()).code === "INVALID_INPUT", String(arrayRes.status));

  const seenLimits = [];
  const manyPlaces = Array.from({ length: 12 }, (_, i) => ({ title: "Clamp Clinic " + i, placeId: "clamp" + i, address: "Road " + i }));
  const clampMock = async (target, init = {}) => {
    const url = String(target);
    if (url === "https://google.serper.dev/maps") {
      seenLimits.push(JSON.parse(init.body).num);
      return jsonResponse({ places: manyPlaces });
    }
    throw new Error("unexpected fetch " + url);
  };
  const high = await runWithFetch(clampMock, () => postJson(env, "/api/discovery/jobs", { location: "Dhanmondi", category: "clinic", mode: "api", limit: 50 }, cookie));
  const highBody = await high.json();
  check("discovery clamps a limit above 10", high.status === 200 && highBody.job.limit === 10 && highBody.job.candidates.length === 10 && seenLimits[0] === 10 && highBody.job.counts.found === 10 && highBody.job.provider_attempts[0].results === 12, JSON.stringify({ limit: highBody.job && highBody.job.limit, n: highBody.job && highBody.job.candidates.length, seen: seenLimits }));
  const low = await runWithFetch(clampMock, () => postJson(env, "/api/discovery/jobs", { location: "Dhanmondi", category: "clinic", mode: "api", limit: -3 }, cookie));
  const lowBody = await low.json();
  check("discovery clamps a negative limit to 1", low.status === 200 && lowBody.job.limit === 1 && lowBody.job.candidates.length === 1 && seenLimits[1] === 1, JSON.stringify({ limit: lowBody.job && lowBody.job.limit, seen: seenLimits }));

  const emptyMock = async (target) => {
    if (String(target) === "https://html.duckduckgo.com/html/") return new Response("<html><body><div class=\"no-results\">No results.</div></body></html>", { status: 200, headers: { "content-type": "text/html" } });
    throw new Error("unexpected fetch " + target);
  };
  const empty = await runWithFetch(emptyMock, () => postJson(env, "/api/discovery/jobs", { location: "Nowhere", category: "clinic", mode: "free", limit: 5 }, cookie));
  const emptyBody = await empty.json();
  check("empty provider results complete with zero candidates and an honest message", empty.status === 200 && emptyBody.job.status === "completed" && emptyBody.job.candidates.length === 0 && emptyBody.job.counts.found === 0 && emptyBody.job.error_summary.includes("No businesses were returned") && emptyBody.job.provider_attempts[0].status === "empty", JSON.stringify(emptyBody.job));

  const malformedMock = async (target) => {
    const url = String(target);
    if (url === "https://google.serper.dev/maps") return new Response("not json", { status: 200, headers: { "content-type": "application/json" } });
    if (url.startsWith("https://serpapi.com/search.json")) return jsonResponse({ local_results: [{ title: "Malformed Fallback", place_id: "pMal", phone: "+1 555 0199" }] });
    throw new Error("unexpected fetch " + url);
  };
  const malformed = await runWithFetch(malformedMock, () => postJson(env, "/api/discovery/jobs", { location: "Austin", category: "clinic", mode: "api", limit: 3 }, cookie));
  const malformedBody = await malformed.json();
  check("malformed provider JSON is a recorded error and the next provider runs", malformed.status === 200 && malformedBody.job.status === "completed" && malformedBody.job.provider_used === "serpapi" && malformedBody.job.provider_attempts[0].status === "error" && malformedBody.job.provider_attempts[0].error === "network_error", JSON.stringify(malformedBody.job && malformedBody.job.provider_attempts));
}

// ---------------------------------------------------------------- timeouts, partial failures and empty-first fallback
{
  const timeoutMock = async (target) => {
    const url = String(target);
    if (url === "https://google.serper.dev/maps") {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    }
    if (url.startsWith("https://serpapi.com/search.json")) {
      return jsonResponse({ local_results: [{ title: "Timeout Fallback Clinic", website: "https://unreachable.example.invalid", place_id: "pT1", phone: "+1 555 0101" }] });
    }
    if (url.startsWith("https://unreachable.example.invalid")) throw new TypeError("network down");
    throw new Error("unexpected fetch " + url);
  };
  const timeout = await runWithFetch(timeoutMock, () => postJson(env, "/api/discovery/jobs", { location: "Seattle", category: "clinic", mode: "hybrid", limit: 2 }, cookie));
  const timeoutBody = await timeout.json();
  const timeoutJob = timeoutBody.job || {};
  const timeoutCandidate = (timeoutJob.candidates || [])[0];
  check("provider timeout is recorded as timeout and the next provider answers", timeout.status === 200 && timeoutJob.status === "completed" && timeoutJob.provider_used === "serpapi" && timeoutJob.provider_attempts[0].error === "timeout" && timeoutJob.provider_attempts[1].status === "ok", JSON.stringify(timeoutJob.provider_attempts));
  check("an unreachable candidate website keeps a null score and an honest reason", timeoutCandidate && timeoutCandidate.audit_status === "unreachable" && timeoutCandidate.friction_score === null && timeoutCandidate.friction_band === null && timeoutCandidate.leak_summary.includes("could not be fetched") && timeoutCandidate.defect_codes.length === 0, JSON.stringify(timeoutCandidate));

  const emptyFirstMock = async (target) => {
    const url = String(target);
    if (url === "https://google.serper.dev/maps") return jsonResponse({ places: [] });
    if (url.startsWith("https://serpapi.com/search.json")) return jsonResponse({ local_results: [{ title: "Partial No Site", place_id: "pPart", phone: "+1 555 0123" }] });
    throw new Error("unexpected fetch " + url);
  };
  const partial = await runWithFetch(emptyFirstMock, () => postJson(env, "/api/discovery/jobs", { location: "Denver", category: "clinic", mode: "hybrid", limit: 2 }, cookie));
  const partialBody = await partial.json();
  const partialJob = partialBody.job || {};
  const partialCandidate = (partialJob.candidates || [])[0];
  check("an empty first provider falls through to the next provider", partial.status === 200 && partialJob.status === "completed" && partialJob.provider_used === "serpapi" && partialJob.provider_attempts[0].status === "empty" && partialJob.provider_attempts[1].status === "ok" && partialJob.counts.found === 1, JSON.stringify(partialJob.provider_attempts));
  check("no-website candidate from partial fallback keeps canonical score 100", partialCandidate && partialCandidate.audit_status === "no_website" && partialCandidate.friction_score === 100 && partialCandidate.friction_band === "critical", JSON.stringify(partialCandidate));
}

// ---------------------------------------------------------------- DNC phone filtering, quota exhaustion, tenant isolation on save
{
  db.prepare("INSERT INTO dnc_list (user_id, normalized_domain, phone, reason, created_at) VALUES (?, ?, ?, 'phone test', ?)")
    .run(user.id, "", "+8801911000000", stamp());
  const dncMock = async (target) => {
    const url = String(target);
    if (url === "https://google.serper.dev/maps") {
      return jsonResponse({ places: [
        { title: "DNC Phone Clinic", phoneNumber: "+880 1911-000000", placeId: "pDncPhone" },
        { title: "Allowed Phone Clinic", phoneNumber: "+880 1711-000099", placeId: "pDncAllowed" },
      ] });
    }
    throw new Error("unexpected fetch " + url);
  };
  const dnc = await runWithFetch(dncMock, () => postJson(env, "/api/discovery/jobs", { location: "Banani", category: "clinic", country: "Bangladesh", mode: "api", limit: 5 }, cookie));
  const dncBody = await dnc.json();
  const allowed = (dncBody.job.candidates || []).find((c) => c.place_id === "pDncAllowed");
  check("DNC phone entry filters the matching candidate", dnc.status === 200 && dncBody.job.counts.dnc_skipped >= 1 && dncBody.job.counts.unique === 1 && Boolean(allowed) && !(dncBody.job.candidates || []).some((c) => c.place_id === "pDncPhone"), JSON.stringify(dncBody.job.counts));

  const quotaEmail = "p4quota@staging.rentasweep.invalid";
  const quotaUser = addUser(quotaEmail, "FREE");
  const today = new Date().toISOString().slice(0, 10);
  db.prepare("UPDATE users SET daily_used = 15, daily_reset_at = ? WHERE id = ?").run(today, quotaUser.id);
  const quotaCookie = await cookieFor(quotaEmail);
  const quotaSave = await postJson(env, "/api/leads/add-manual", { business_name: "Quota Clinic", place_id: "pQuotaSave" }, quotaCookie);
  const quotaSaveBody = await quotaSave.json();
  check("saving a candidate at zero remaining quota is rejected without changing usage", quotaSave.status === 403 && quotaSaveBody.code === "QUOTA_EXCEEDED" && db.prepare("SELECT daily_used FROM users WHERE id = ?").get(quotaUser.id).daily_used === 15, JSON.stringify(quotaSaveBody));

  const otherBefore = db.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ?").get(user.id).c;
  const otherId = db.prepare("SELECT id FROM users WHERE email = ?").get(otherEmail).id;
  const tenantSave = await postJson(env, "/api/leads/add-manual", { business_name: "Other Tenant Clinic", place_id: "pTenantSave", city: "Banani", country: "Bangladesh", niche: "clinic" }, otherCookie);
  const tenantSaveBody = await tenantSave.json();
  const otherLead = db.prepare("SELECT user_id FROM leads WHERE place_id = ?").get("pTenantSave");
  const otherAfter = db.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ?").get(user.id).c;
  const otherUsed = db.prepare("SELECT daily_used FROM users WHERE id = ?").get(otherId).daily_used;
  check("saving a candidate from another tenant stays isolated to that tenant", tenantSave.status === 200 && tenantSaveBody.created === true && otherLead && otherLead.user_id === otherId && otherAfter === otherBefore && otherUsed === 1, JSON.stringify({ status: tenantSave.status, otherLead, otherAfter, otherBefore, otherUsed }));

  const providerAgain = await request(env, "/api/providers", { headers: { cookie } });
  const providerAgainBody = await providerAgain.json();
  check("provider status exposes modes and storage without secrets", providerAgain.status === 200 && providerAgainBody.modes.join(",") === "api,hybrid,free" && providerAgainBody.providers.find((p) => p.id === "duckduckgo").key_storage === "none" && providerAgainBody.providers.find((p) => p.id === "serper").key_storage === "server", JSON.stringify(providerAgainBody));
}

console.log("\npass 4 tests passed: " + passed);
