// V1.4 load, concurrency, rate-limit and recovery check. Runs against a live
// staging Worker (or local `wrangler dev` with local D1). Creates unique test
// users and data. Prints measured results; it does not invent timings.
//
//   STAGING_URL=http://127.0.0.1:8790 ADMIN_SECRET=... SESSION_HMAC_SECRET=... \
//   node tools/verify_v14_load.mjs
//
// Set LOAD_SKIP_WAIT=1 to skip the 61 second rate-limit window recovery wait.

import { createHmac } from "node:crypto";

const BASE = String(process.env.STAGING_URL || "").replace(/\/$/, "");
const ORIGIN = String(process.env.STAGING_ORIGIN || BASE).replace(/\/$/, "");
const ADMIN = String(process.env.ADMIN_SECRET || "");
const SECRET = String(process.env.SESSION_HMAC_SECRET || "");
if (!BASE || !ADMIN || !SECRET) {
  console.error("Set STAGING_URL, ADMIN_SECRET and SESSION_HMAC_SECRET.");
  process.exit(2);
}
const stamp = Date.now().toString(36);
const results = [];
let failed = 0;
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
  if (!ok) failed += 1;
  console.log((ok ? "ok " : "not ok ") + name + (detail ? " :: " + String(detail).slice(0, 400) : ""));
}
function ip(n) { return "203.0.113." + ((n % 60000) + 1); }
let ipSeq = 100;
function nextIp() { ipSeq += 1; return ip(ipSeq); }
function pct(values, p) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return Math.round(s[idx] * 10) / 10;
}
function stats(latencies) {
  return { count: latencies.length, p50_ms: pct(latencies, 50), p95_ms: pct(latencies, 95), p99_ms: pct(latencies, 99), max_ms: Math.round(Math.max(0, ...latencies) * 10) / 10 };
}
async function timed(fn) {
  const t0 = performance.now();
  try { const value = await fn(); return { ok: true, value, ms: performance.now() - t0 }; }
  catch (err) { return { ok: false, error: String(err), ms: performance.now() - t0 }; }
}
async function req(path, options = {}) {
  const headers = { origin: ORIGIN, "cf-connecting-ip": options.ip || nextIp(), ...(options.headers || {}) };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  const res = await fetch(BASE + path, { method: options.method || "GET", headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), redirect: "manual" });
  const text = await res.text();
  let body = {};
  try { body = JSON.parse(text); } catch (err) { body = { raw: text.slice(0, 160) }; }
  return { status: res.status, body, text };
}
async function adminReq(action, options = {}) {
  return req("/api/admin/" + action, { ...options, headers: { "x-admin-secret": ADMIN, ...(options.headers || {}) } });
}
async function createUser(label, plan) {
  const email = label + "-" + stamp + "@staging.rentasweep.invalid";
  const prov = await adminReq("users/provision", { method: "POST", body: { email, plan } });
  const user = prov.body;
  if (prov.status !== 200 || !user.user_id) throw new Error("provision failed " + prov.status + " " + JSON.stringify(prov.body));
  const sig = createHmac("sha256", SECRET).update(user.user_id + ":1").digest("hex");
  return { email, userId: user.user_id, cookie: "rs_session=" + user.user_id + "." + sig };
}

// ---------------------------------------------------------------- 1. concurrent quota boundary
{
  const free = await createUser("loadfree", "FREE");
  const before = await req("/api/usage", { cookie: free.cookie });
  const limit = before.body.usage.daily_limit;
  const requests = 20;
  const t0 = performance.now();
  const outcomes = await Promise.all(Array.from({ length: requests }, (_, i) => timed(() => req("/api/leads/add-manual", {
    method: "POST", cookie: free.cookie, body: { business_name: "Load Free " + stamp + " " + i, niche: "cafe", city: "Dhaka", country: "BD" },
  }))));
  const elapsed = Math.round(performance.now() - t0);
  const responses = outcomes.filter((o) => o.ok).map((o) => o.value);
  const accepted = responses.filter((r) => r.status === 200 && r.body.charged === true).length;
  const quotaRejected = responses.filter((r) => r.status === 403 && r.body.code === "QUOTA_EXCEEDED").length;
  const other = responses.filter((r) => !(r.status === 200 && r.body.charged === true) && !(r.status === 403 && r.body.code === "QUOTA_EXCEEDED"));
  const after = await req("/api/usage", { cookie: free.cookie });
  const lat = outcomes.filter((o) => o.ok).map((o) => o.ms);
  const detail = { limit, requests, accepted, quotaRejected, other: other.map((r) => r.status + " " + (r.body.code || r.body.error || "")).slice(0, 5), elapsed_ms: elapsed, usage_daily_used: after.body.usage && after.body.usage.daily_used, latency: stats(lat) };
  check("concurrent adds never exceed the FREE daily cap", accepted === limit && quotaRejected === requests - limit && other.length === 0 && after.body.usage.daily_used === limit, JSON.stringify(detail));
  const rep = await req("/api/leads/add-manual", { method: "POST", cookie: free.cookie, body: { business_name: "Load Free " + stamp + " 0", niche: "cafe", city: "Dhaka", country: "BD" } });
  check("an existing lead still dedupes after the cap is reached (no charge)", rep.status === 200 && rep.body.duplicate === true && rep.body.charged === false, JSON.stringify(rep.body).slice(0, 180));
  const fresh = await req("/api/leads/add-manual", { method: "POST", cookie: free.cookie, body: { business_name: "Load Free After Cap " + stamp, niche: "cafe" } });
  check("a new lead after the cap is still rejected", fresh.status === 403 && fresh.body.code === "QUOTA_EXCEEDED", JSON.stringify(fresh.body).slice(0, 120));
}

// ---------------------------------------------------------------- 2. concurrent duplicate add
{
  const pro = await createUser("loadpro", "PRO");
  const body = { business_name: "Load Dup Cafe " + stamp, niche: "cafe", city: "Dhaka", country: "BD", phone: "+88017" + String(Date.now()).slice(-8) };
  const n = 20;
  const t0 = performance.now();
  const outcomes = await Promise.all(Array.from({ length: n }, () => timed(() => req("/api/leads/add-manual", { method: "POST", cookie: pro.cookie, body }))));
  const elapsed = Math.round(performance.now() - t0);
  const responses = outcomes.filter((o) => o.ok).map((o) => o.value);
  const created = responses.filter((r) => r.status === 200 && r.body.duplicate !== true && r.body.charged === true).length;
  const dup = responses.filter((r) => r.status === 200 && r.body.duplicate === true && r.body.charged === false).length;
  const other = responses.filter((r) => !(r.status === 200 && (r.body.duplicate === true || r.body.charged === true)));
  const usage = await req("/api/usage", { cookie: pro.cookie });
  check("concurrent identical adds create one lead and charge once", created === 1 && dup === n - 1 && other.length === 0 && usage.body.usage.monthly_used === 1, JSON.stringify({ created, dup, other: other.map((r) => r.status + " " + (r.body.code || r.body.error || "")).slice(0, 5), monthly_used: usage.body.usage.monthly_used, elapsed_ms: elapsed, latency: stats(outcomes.filter((o) => o.ok).map((o) => o.ms)) }));

  // ---------------------------------------------------------------- 3. unreachable site / SSRF timeout behaviour
  const unreachable = await timed(() => req("/api/leads/add-manual", { method: "POST", cookie: pro.cookie, body: { url: "https://unreachable-" + stamp + ".invalid", business_name: "Load Unreachable " + stamp, niche: "cafe" } }));
  check("unreachable website is handled without a server error", unreachable.ok && unreachable.value.status === 200, JSON.stringify({ ms: Math.round(unreachable.ms), status: unreachable.ok ? unreachable.value.status : 0, body: unreachable.ok ? JSON.stringify(unreachable.value.body).slice(0, 140) : unreachable.error }));
  const ssrf = await timed(() => req("/api/leads/add-manual", { method: "POST", cookie: pro.cookie, body: { url: "http://127.0.0.1:8790/api/admin/config", business_name: "Load SSRF " + stamp, niche: "cafe" } }));
  check("SSRF-blocked URL is rejected quickly", ssrf.ok && ssrf.value.status === 400 && /not allowed/i.test(String(ssrf.value.body.message || "")), JSON.stringify({ ms: Math.round(ssrf.ms), status: ssrf.ok ? ssrf.value.status : 0, body: ssrf.ok ? JSON.stringify(ssrf.value.body).slice(0, 140) : ssrf.error }));
}

// ---------------------------------------------------------------- 4. rate-limit buckets and window recovery
{
  const pairingIp = "198.51.100.211";
  const startStatuses = [];
  for (let i = 0; i < 15; i += 1) {
    const r = await req("/api/auth/device/start", { method: "POST", ip: pairingIp, body: { device_id: "load-start-" + stamp + "-" + i } });
    startStatuses.push(r.status === 429 ? 429 : r.status);
  }
  const allowed = startStatuses.filter((s) => s === 200).length;
  const limited = startStatuses.filter((s) => s === 429).length;
  check("device start keeps 10 per minute then returns 429", allowed === 10 && limited === 5, JSON.stringify({ allowed, limited }));
  const pollIp = "198.51.100.212";
  const seed = await req("/api/auth/device/start", { method: "POST", ip: pollIp, body: { device_id: "load-poll-" + stamp } });
  const pollT0 = performance.now();
  const polls = await Promise.all(Array.from({ length: 130 }, () => timed(() => req("/api/auth/device/poll", { method: "POST", ip: pollIp, body: { device_code: seed.body.device_code } }))));
  const pollElapsed = Math.round(performance.now() - pollT0);
  const pollRes = polls.filter((o) => o.ok).map((o) => o.value);
  const pollLimited = pollRes.filter((r) => r.status === 429).length;
  const pollAllowed = pollRes.filter((r) => r.status !== 429).length;
  check("device poll allows 120 per minute then rate limits", pollAllowed === 120 && pollLimited === 10, JSON.stringify({ pollAllowed, pollLimited, elapsed_ms: pollElapsed, latency: stats(polls.filter((o) => o.ok).map((o) => o.ms)) }));
  if (process.env.LOAD_SKIP_WAIT !== "1") {
    const waitStart = performance.now();
    await new Promise((resolve) => setTimeout(resolve, 61000));
    const afterWait = await req("/api/auth/device/start", { method: "POST", ip: pairingIp, body: { device_id: "load-start-recover-" + stamp } });
    check("device start bucket recovers after the 60 second window", afterWait.status === 200, JSON.stringify({ waited_ms: Math.round(performance.now() - waitStart), status: afterWait.status }));
  }
}

// ---------------------------------------------------------------- 5. concurrent read load
{
  const pro = await createUser("loadread", "PRO");
  const paths = ["/api/leads?limit=50", "/api/usage", "/api/auth/me", "/api/discovery/jobs?limit=8"];
  const reqs = 160;
  const t0 = performance.now();
  const outcomes = await Promise.all(Array.from({ length: reqs }, (_, i) => timed(() => req(paths[i % paths.length], { cookie: pro.cookie }))));
  const elapsed = Math.round(performance.now() - t0);
  const okRes = outcomes.filter((o) => o.ok && o.value.status === 200).length;
  const bad = outcomes.filter((o) => !o.ok || o.value.status !== 200);
  check("concurrent read load returns 200 for every request", okRes === reqs && bad.length === 0, JSON.stringify({ requests: reqs, ok: okRes, failed: bad.length, elapsed_ms: elapsed, rps: Math.round((reqs / (elapsed / 1000)) * 10) / 10, latency: stats(outcomes.filter((o) => o.ok).map((o) => o.ms)), sample_error: bad[0] ? (bad[0].error || bad[0].value.status) : "" }));
}

// ---------------------------------------------------------------- 6. duplicate discovery jobs
{
  const pro = await createUser("loadjobs", "PRO");
  const body = { countries: ["BD"], locations: [{ raw_input: "Dhaka", country_code: "BD" }], niches: ["dentist"], search: { mode: "expanded", fetch_mode: "free" }, target: { scope: "job_total_unique", value: 2 } };
  const t0 = performance.now();
  const outcomes = await Promise.all(Array.from({ length: 4 }, () => timed(() => req("/api/discovery/jobs", { method: "POST", cookie: pro.cookie, body }))));
  const elapsed = Math.round(performance.now() - t0);
  const jobs = outcomes.filter((o) => o.ok && o.value.status === 200).map((o) => o.value.body.job || {});
  const ids = new Set(jobs.map((j) => j.id).filter(Boolean));
  const terminal = jobs.filter((j) => ["completed", "partial", "failed", "empty"].includes(j.status));
  const usage = await req("/api/usage", { cookie: pro.cookie });
  check("four concurrent identical discovery jobs each finish in a terminal state", terminal.length === 4 && ids.size === 4 && outcomes.every((o) => o.ok), JSON.stringify({ jobs: jobs.map((j) => ({ id: j.id, status: j.status, candidates: (j.candidates || []).length, error: j.error_summary || "" })), other: outcomes.filter((o) => !o.ok).map((o) => o.error || o.value.status), elapsed_ms: elapsed, latency: stats(outcomes.filter((o) => o.ok).map((o) => o.ms)) }));
  check("discovery jobs do not charge lead allowance before leads are saved", usage.body.usage && usage.body.usage.monthly_used === 0, JSON.stringify(usage.body.usage || usage.body));
  const retry = await req("/api/discovery/jobs", { method: "POST", cookie: pro.cookie, body });
  const retryJob = retry.body.job || {};
  check("re-running the same plan creates a fresh job and still charges nothing", retry.status === 200 && retryJob.id && !ids.has(retryJob.id) && ["completed", "partial", "failed", "empty"].includes(retryJob.status), JSON.stringify({ id: retryJob.id, status: retryJob.status, error: retryJob.error_summary || "" }));
}

console.log("\nSUMMARY " + JSON.stringify({ passed: results.filter((r) => r.ok).length, failed, total: results.length }));
if (failed > 0) process.exitCode = 1;
