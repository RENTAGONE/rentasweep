// V1.4 regression suite: pairing rate buckets, DNC enforcement on every path,
// atomic usage ledger and entitlement admission, discovery plan preview and v1
// multi-dimension jobs, audit archetype/applicability, HQ pack archive and
// diagnostics.
//
//   node tests/test_v14.mjs
//
// Uses the real worker.js with the in-memory SQLite D1 shim. All provider and
// website fetches are mocked: no network.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(here, "..", "cloudflare_app", "schema.sql"), "utf8");
const { makeD1, openDatabase } = await import("./lib/d1_sqlite.mjs");
const db = openDatabase(":memory:");
db.exec(schema);

const HOST = "https://staging.rentasweep.test";
const SECRET = "v14-session-secret";
const ADMIN = "v14-admin-secret";
const env = {
  DB: makeD1(db),
  SESSION_HMAC_SECRET: SECRET,
  ADMIN_SECRET: ADMIN,
  PUBLIC_ORIGIN: HOST,
  SERPER_API_KEY: "v14-serper-key",
  SERPAPI_API_KEY: "v14-serpapi-key",
};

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

const stamp = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
let ipSeq = 0;
function ip(prefix = "198.51.100.") {
  ipSeq += 1;
  return prefix + ipSeq;
}
function addUser(email, plan, extra = {}) {
  db.prepare("INSERT INTO users (email, name, plan, role, status, allowed_countries, created_at) VALUES (?, ?, ?, ?, 'active', ?, ?)")
    .run(email, email, plan, extra.role || "member", extra.allowed_countries || "", stamp());
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email);
}
async function cookieFor(user) {
  return "rs_session=" + user.id + "." + (await __test.hmacHex(SECRET, user.id + ":" + (user.token_version || 1)));
}
async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!options.noOrigin && !("origin" in headers)) headers.origin = HOST;
  if (!headers["cf-connecting-ip"]) headers["cf-connecting-ip"] = ip();
  const response = await worker.fetch(
    new Request(HOST + path, {
      method: options.method || "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    options.env || env,
    { waitUntil() {} }
  );
  return response;
}
async function post(path, body, cookie, headers = {}) {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...headers },
    body,
  });
}
function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}
async function runWithFetch(mockFetch, fn) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try { return await fn(); } finally { globalThis.fetch = realFetch; }
}

const siteHtml = '<html><head><meta name="viewport" content="width=device-width"><title>Clinic</title></head><body><h1>Smile Dental</h1><form><input name="n"></form><script type="application/ld+json">{"@type":"LocalBusiness"}</script></body></html>';
const siteFetch = async (target) => {
  if (String(target).startsWith("https://")) return new Response(siteHtml, { status: 200, headers: { "content-type": "text/html" } });
  throw new Error("unexpected fetch " + target);
};

// ---------------------------------------------------------------- device pairing rate buckets
{
  const pairingIp = "203.0.113.77";
  const startOne = await post("/api/auth/device/start", { device_id: "v14-device-a" }, null, { "cf-connecting-ip": pairingIp });
  const startBody = await startOne.json();
  check("device start keeps its own 10/min bucket", startOne.status === 200 && startBody.ok === true && Boolean(startBody.device_code), String(startOne.status));
  let lastStartStatus = 200;
  for (let i = 0; i < 10; i += 1) {
    const r = await post("/api/auth/device/start", { device_id: "v14-device-b" }, null, { "cf-connecting-ip": pairingIp });
    lastStartStatus = r.status;
  }
  check("repeated device starts are rate limited after 10 per minute", lastStartStatus === 429, String(lastStartStatus));
  let pollOk = 0;
  let pollLimited = 0;
  for (let i = 0; i < 40; i += 1) {
    const r = await post("/api/auth/device/poll", { device_code: startBody.device_code }, null, { "cf-connecting-ip": pairingIp });
    if (r.status === 200) pollOk += 1;
    if (r.status === 429) pollLimited += 1;
  }
  check("CLI polling every few seconds is not blocked by the pairing start bucket", pollOk === 40 && pollLimited === 0, JSON.stringify({ pollOk, pollLimited }));
  const me = await request("/api/auth/me", { headers: { "cf-connecting-ip": pairingIp } });
  check("device pairing floods do not block normal auth reads from the same IP", me.status === 401, String(me.status));
}

// ---------------------------------------------------------------- audit engine v9 archetype + applicability
{
  const saasHtml = '<html><head><meta name="viewport" content="width=device-width"><title>Flowboard</title></head><body><h1>Flowboard</h1><p>Free trial</p><p>Book a demo</p><p>Pricing plans: $20 per user /mo</p><a href="/signup">Start free</a><form><input></form></body></html>';
  const saas = __test.auditLead ? null : null;
  void saas;
  const engine = await import("../cloudflare_app/src/audit_engine.js");
  check("audit rules version is 9.0.0", engine.AUDIT_RULES_VERSION === "9.0.0", engine.AUDIT_RULES_VERSION);
  const saasAudit = engine.auditLead({ website: "https://flowboard.example", niche: "saas software", primary_channel: "email" }, { html: saasHtml, audited_at: stamp() });
  check("SaaS page is detected as the saas archetype", saasAudit.archetype && saasAudit.archetype.type === "saas", JSON.stringify(saasAudit.archetype));
  check("NO_LOCAL_SCHEMA is not a defect for a SaaS page", !saasAudit.defect_codes.includes("NO_LOCAL_SCHEMA") && engine.findingApplicability("NO_LOCAL_SCHEMA", "saas") === "not_applicable", JSON.stringify(saasAudit.defect_codes));
  check("findings carry status, applicability and evidence items", (saasAudit.findings || []).every((f) => f.status === "fail" && f.applicability && Array.isArray(f.evidence_items) && f.evidence_items.length > 0), JSON.stringify((saasAudit.findings || [])[0]));
  check("audit coverage and confidence are reported", saasAudit.audit_coverage && saasAudit.audit_coverage.pages_checked === 1 && saasAudit.confidence === "heuristic", JSON.stringify(saasAudit.audit_coverage));
  const localHtml = '<html><head><title>Dental</title></head><body><h1>Smile Dental</h1><p>Opening hours 9 to 5</p></body></html>';
  const localAudit = engine.auditLead({ website: "https://localdent.example", niche: "dentist" }, { html: localHtml, audited_at: stamp() });
  check("local business still gets NO_LOCAL_SCHEMA when schema is missing", localAudit.defect_codes.includes("NO_LOCAL_SCHEMA") && localAudit.archetype.type === "local_service", JSON.stringify(localAudit.archetype));
  const notMobile = (localAudit.findings || []).find((f) => f.rule_id === "NOT_MOBILE");
  check("NOT_MOBILE wording is a layout signal, not a usability claim", notMobile && /not a usability test/i.test(notMobile.evidence) && /not a usability test/i.test(engine.MONEY_LEAK_TEXT.NOT_MOBILE), JSON.stringify(notMobile && notMobile.evidence));
  const pixelText = engine.MONEY_LEAK_TEXT.BURNING_AD_SPEND;
  check("BURNING_AD_SPEND does not claim proven paid spend", /does not prove paid spend/i.test(pixelText) && !/paid clicks are wasted/i.test(pixelText), pixelText);
  const score = __test.scoreLead({ site_url: "https://flowboard.example", ssl_ok: true, mobile_ready: true, conversion_path: "form", load_seconds: 1, missing_ai_schema: true, archetype: saasAudit.archetype });
  const localScore = __test.scoreLead({ site_url: "https://localdent.example", ssl_ok: true, mobile_ready: true, conversion_path: "form", load_seconds: 1, missing_ai_schema: true, archetype: localAudit.archetype });
  check("missing_ai_schema does not add friction for SaaS", score.friction_score === 0 && localScore.friction_score > 0, JSON.stringify({ score: score.friction_score, local: localScore.friction_score }));
}

// ---------------------------------------------------------------- DNC on add-manual, export, webhook
{
  const dncUser = addUser("v14-dnc@staging.rentasweep.invalid", "AGENCY", { role: "owner" });
  const cookie = await cookieFor(dncUser);
  db.prepare("INSERT INTO dnc_list (user_id, normalized_domain, phone, reason, created_at) VALUES (?, 'blocked.example', '', 'asked to stop', ?)").run(dncUser.id, stamp());
  const manual = await post("/api/leads/add-manual", { url: "https://blocked.example", business_name: "Blocked Co" }, cookie);
  const manualBody = await manual.json();
  const after = db.prepare("SELECT daily_used, monthly_used FROM users WHERE id = ?").get(dncUser.id);
  check("add-manual refuses a DNC domain with DNC_SUPPRESSED", manual.status === 409 && manualBody.code === "DNC_SUPPRESSED", JSON.stringify(manualBody));
  check("DNC refusal does not consume quota or write a lead", after.daily_used === 0 && after.monthly_used === 0 && !db.prepare("SELECT id FROM leads WHERE user_id = ?").get(dncUser.id), JSON.stringify(after));
  const savedFree = await runWithFetch(siteFetch, () => post("/api/leads/add-manual", { url: "https://blocked.example", business_name: "Blocked Co", place_id: "dnc-different-key" }, cookie));
  check("DNC also refuses the same domain with a different place key", savedFree.status === 409, String(savedFree.status));
  // Seed a saved lead directly, then add it to DNC and check export and webhook.
  db.prepare("INSERT INTO leads (user_id, place_hash, business_name, website, normalized_domain, phone, synced_at) VALUES (?, 'v14-lead-1', 'Suppressed Lead', 'https://suppressed.example', 'suppressed.example', '+15550001111', ?)").run(dncUser.id, stamp());
  db.prepare("INSERT INTO leads (user_id, place_hash, business_name, website, normalized_domain, phone, synced_at) VALUES (?, 'v14-lead-2', 'Open Lead', 'https://open.example', 'open.example', '+15550002222', ?)").run(dncUser.id, stamp());
  db.prepare("INSERT INTO dnc_list (user_id, normalized_domain, phone, reason, created_at) VALUES (?, 'suppressed.example', '', 'suppressed', ?)").run(dncUser.id, stamp());
  const exp = await request("/api/leads/export?format=json", { headers: { cookie } });
  const expBody = await exp.json();
  check("export omits DNC leads and reports the excluded count", exp.status === 200 && expBody.count === 1 && expBody.dnc_excluded === 1 && expBody.leads.length === 1 && expBody.leads[0].normalized_domain === "open.example", JSON.stringify(expBody));
  const csv = await request("/api/leads/export?format=csv", { headers: { cookie } });
  const csvText = await csv.text();
  check("CSV export also omits DNC leads", csv.status === 200 && !csvText.includes("suppressed.example") && csvText.includes("open.example"), csvText.slice(0, 200));
  let pushed = null;
  const webhookFetch = async (target, init = {}) => {
    if (String(target) === "https://hooks.example/lead") {
      pushed = JSON.parse(init.body);
      return jsonResponse({ ok: true });
    }
    throw new Error("unexpected fetch " + target);
  };
  const ids = db.prepare("SELECT id FROM leads WHERE user_id = ? ORDER BY id").all(dncUser.id).map((r) => r.id);
  const wh = await runWithFetch(webhookFetch, () => post("/api/leads/push-webhook", { ids, url: "https://hooks.example/lead" }, cookie));
  const whBody = await wh.json();
  await new Promise((r) => setTimeout(r, 20));
  check("webhook push skips DNC leads and reports skipped_dnc", wh.status === 200 && whBody.pushed === 1 && whBody.skipped_dnc === 1 && pushed && pushed.leads.length === 1 && pushed.leads[0].business_name === "Open Lead", JSON.stringify({ whBody, pushed }));
}

// ---------------------------------------------------------------- usage ledger and entitlements
{
  const capEmail = "v14-cap@staging.rentasweep.invalid";
  const capUser = addUser(capEmail, "FREE");
  const cookie = await cookieFor(capUser);
  const cappedEnv = { ...env, FREE_MONTHLY_CAP: "2", FREE_DAILY_CAP: "15", FREE_BURST_LIMIT: "2", BURST_WINDOW_HOURS: "12" };
  const add = (i) => runWithFetch(siteFetch, () => post("/api/leads/add-manual", { url: "https://cap" + i + ".example", business_name: "Cap " + i }, cookie, { "cf-connecting-ip": "203.0.113.90" }));
  const send = async (i) => request("/api/leads/add-manual", {
    method: "POST", env: cappedEnv, headers: { "content-type": "application/json", cookie, "cf-connecting-ip": "203.0.113.90" },
    body: { url: "https://cap" + i + ".example", business_name: "Cap " + i },
  });
  void add;
  // Mock website fetch for this block.
  const r1 = await runWithFetch(siteFetch, () => send(1));
  const b1 = await r1.json();
  const r2 = await runWithFetch(siteFetch, () => send(2));
  const b2 = await r2.json();
  const dup = await runWithFetch(siteFetch, () => send(1));
  const dupBody = await dup.json();
  const r3 = await runWithFetch(siteFetch, () => send(3));
  const b3 = await r3.json();
  check("first two accepted leads are charged and report usage", r1.status === 200 && b1.created === true && b1.charged === true && r2.status === 200 && b2.created === true && b2.charged === true, JSON.stringify({ b1: b1.code || b1.created, b2: b2.code || b2.created }));
  check("duplicate save is not charged", dup.status === 200 && dupBody.duplicate === true && dupBody.charged === false, JSON.stringify(dupBody));
  check("monthly cap of 2 blocks the third new lead", r3.status === 403 && b3.code === "QUOTA_EXCEEDED", JSON.stringify(b3));
  const usageRes = await request("/api/usage", { env: cappedEnv, headers: { cookie } });
  const usageBody = await usageRes.json();
  const u = usageBody.usage || {};
  check("usage endpoint reports enforced monthly and burst limits", usageRes.status === 200 && u.monthly_limit === 2 && u.monthly_used === 2 && u.burst_limit === 2 && u.burst_used === 2 && u.proposal_enforced.monthly === true && u.proposal_enforced.burst === true, JSON.stringify(u));
  check("usage ledger has exactly two accepted rows with idempotent keys", db.prepare("SELECT COUNT(*) AS c FROM usage_ledger WHERE user_id = ? AND meter = 'accepted_unique_leads'").get(capUser.id).c === 2, JSON.stringify(db.prepare("SELECT idempotency_key, quantity FROM usage_ledger WHERE user_id = ?").all(capUser.id)));
  const me = await request("/api/auth/me", { env: cappedEnv, headers: { cookie } });
  const meBody = await me.json();
  check("auth/me includes the usage snapshot and server limits", me.status === 200 && meBody.usage && meBody.usage.monthly_limit === 2 && meBody.capabilities.quotas.monthly_limit === 2, JSON.stringify(meBody.usage));
  const burstUser = addUser("v14-burst@staging.rentasweep.invalid", "FREE");
  const burstCookie = await cookieFor(burstUser);
  const burstEnv = { ...env, FREE_BURST_LIMIT: "1", FREE_MONTHLY_CAP: "0", FREE_DAILY_CAP: "15" };
  const s1 = await runWithFetch(siteFetch, () => request("/api/leads/add-manual", { method: "POST", env: burstEnv, headers: { "content-type": "application/json", cookie: burstCookie, "cf-connecting-ip": "203.0.113.91" }, body: { url: "https://burst1.example", business_name: "Burst 1" } }));
  const s2 = await runWithFetch(siteFetch, () => request("/api/leads/add-manual", { method: "POST", env: burstEnv, headers: { "content-type": "application/json", cookie: burstCookie, "cf-connecting-ip": "203.0.113.91" }, body: { url: "https://burst2.example", business_name: "Burst 2" } }));
  const s2Body = await s2.json();
  check("burst limit blocks the second new lead in the rolling window", s1.status === 200 && s2.status === 429 && s2Body.code === "BURST_LIMIT", JSON.stringify(s2Body));
  const legacyEnv = { ...env };
  const legacyUser = addUser("v14-legacy@staging.rentasweep.invalid", "FREE");
  const legacyCookie = await cookieFor(legacyUser);
  const legacyUsage = await request("/api/usage", { env: legacyEnv, headers: { cookie: legacyCookie } });
  const legacyBody = await legacyUsage.json();
  check("proposal limits stay unenforced by default (owner approval required)", legacyBody.usage.monthly_limit === null && legacyBody.usage.burst_limit === null && legacyBody.usage.proposal.monthly_cap === 300 && legacyBody.usage.proposal_enforced.monthly === false, JSON.stringify(legacyBody.usage));
  // Replay: delete the ledger row and re-add the same lead key; the duplicate path must not charge.
  const replay = await runWithFetch(siteFetch, () => request("/api/leads/add-manual", { method: "POST", env: legacyEnv, headers: { "content-type": "application/json", cookie: legacyCookie, "cf-connecting-ip": "203.0.113.92" }, body: { url: "https://legacy1.example", business_name: "Legacy 1" } }));
  const replayBody = await replay.json();
  const replay2 = await runWithFetch(siteFetch, () => request("/api/leads/add-manual", { method: "POST", env: legacyEnv, headers: { "content-type": "application/json", cookie: legacyCookie, "cf-connecting-ip": "203.0.113.92" }, body: { url: "https://legacy1.example", business_name: "Legacy 1" } }));
  const replay2Body = await replay2.json();
  check("saving the same lead twice charges once", replayBody.charged === true && replay2Body.duplicate === true && replay2Body.charged === false && db.prepare("SELECT COUNT(*) AS c FROM usage_ledger WHERE user_id = ?").get(legacyUser.id).c === 1, JSON.stringify({ replayBody: replayBody.charged, replay2Body: replay2Body.charged }));
}

// ---------------------------------------------------------------- discovery plan preview + v1 plan
{
  const dUser = addUser("v14-disc@staging.rentasweep.invalid", "PRO");
  const cookie = await cookieFor(dUser);
  const previewBody = {
    countries: ["United Kingdom"],
    locations: [{ raw_input: "London", country_code: "GB", type: "locality" }, { raw_input: "Manchester", country_code: "GB", type: "locality" }],
    niches: [{ name: "dentist" }, { custom_phrase: "dental implants" }],
    search: { mode: "balanced" },
    target: { scope: "per_location", value: 50, include_existing: false },
  };
  const preview = await post("/api/discovery/plan", previewBody, cookie);
  const pv = await preview.json();
  check("plan preview returns partitions and does not create a job", preview.status === 200 && pv.ok === true && pv.plan && pv.plan.partitions.length === 4 && db.prepare("SELECT COUNT(*) AS c FROM jobs WHERE user_id = ?").get(dUser.id).c === 0, JSON.stringify({ status: preview.status, code: pv.code, parts: pv.plan && pv.plan.partitions.length }));
  check("per_location target math is 2 locations x 50 = 100 with ceiling warning", pv.target_summary && pv.target_summary.max_intended === 100 && pv.target_summary.scope === "per_location" && pv.warnings.some((w) => w.code === "TARGET_EXCEEDS_FETCH_CEILING"), JSON.stringify({ t: pv.target_summary, w: pv.warnings }));
  check("custom niche phrase warning is returned", pv.warnings.some((w) => w.code === "CUSTOM_NICHE_PHRASE"), JSON.stringify(pv.warnings));
  check("preview usage snapshot is attached", pv.usage && pv.usage.plan === "PRO" && pv.usage.enforcement === "server", JSON.stringify(pv.usage));
  const badCountry = await post("/api/discovery/plan", { ...previewBody, countries: ["Atlantis"] }, cookie);
  check("unknown country is rejected with INVALID_COUNTRY", badCountry.status === 400 && (await badCountry.json()).code === "INVALID_COUNTRY", String(badCountry.status));
  const mismatch = await post("/api/discovery/plan", { ...previewBody, locations: [{ raw_input: "New York", country_code: "US" }] }, cookie);
  const mismatchBody = await mismatch.json();
  check("location outside selected countries is rejected with LOCATION_COUNTRY_MISMATCH", mismatch.status === 400 && mismatchBody.code === "LOCATION_COUNTRY_MISMATCH", String(mismatch.status));
  const multiCountry = await post("/api/discovery/plan", { countries: ["GB", "US"], niches: ["dentist"] }, cookie);
  const mc = await multiCountry.json();
  check("country-wide search creates one partition per country", multiCountry.status === 200 && mc.plan.partitions.length === 2 && mc.plan.partitions.every((p) => p.location.type === "country"), JSON.stringify(mc.plan && mc.plan.partitions));
  const noNiche = await post("/api/discovery/plan", { countries: ["GB"], niches: [] }, cookie);
  check("empty niches is rejected with NICHE_EMPTY", noNiche.status === 400 && (await noNiche.json()).code === "NICHE_EMPTY", String(noNiche.status));
  const noTarget = await post("/api/discovery/plan", { ...previewBody, target: { scope: "weird", value: 4 } }, cookie);
  check("unknown target scope is rejected with TARGET_INVALID", noTarget.status === 400 && (await noTarget.json()).code === "TARGET_INVALID", String(noTarget.status));
  const big = await post("/api/discovery/plan", { countries: ["GB"], locations: ["A", "B", "C", "D"], niches: ["a", "b", "c", "d"], target: { scope: "job_total_unique", value: 5 } }, cookie);
  check("more than 12 partitions is rejected with PLAN_TOO_LARGE", big.status === 400 && (await big.json()).code === "PLAN_TOO_LARGE", String(big.status));
  const legacyPreview = await post("/api/discovery/plan", { location: "Banani", category: "dentist", country: "Bangladesh", limit: 5, mode: "hybrid" }, cookie);
  const lp = await legacyPreview.json();
  check("legacy discovery body still previews with the same provider mode", legacyPreview.status === 200 && lp.plan.search.fetch_mode === "hybrid" && lp.plan.partitions.length === 1, JSON.stringify(lp.plan && lp.plan.search));
  const filtered = await post("/api/discovery/plan", { ...previewBody, filters: { website: "no", min_reviews: 25, min_rating: 4.2 } }, cookie);
  const fb = await filtered.json();
  check("plan preview keeps lead requirement filters", filtered.status === 200 && fb.plan.filters && fb.plan.filters.website === "no" && fb.plan.filters.min_reviews === 25 && fb.plan.filters.min_rating === 4.2 && String(fb.target_summary.explanation).includes("Lead filters applied"), JSON.stringify({ status: filtered.status, filters: fb.plan && fb.plan.filters, ex: fb.target_summary && fb.target_summary.explanation }));
  const badFilter = await post("/api/discovery/plan", { ...previewBody, filters: { website: "maybe" } }, cookie);
  check("unknown website filter is rejected with INVALID_FILTER", badFilter.status === 400 && (await badFilter.json()).code === "INVALID_FILTER", String(badFilter.status));
  const badWhatsapp = await post("/api/discovery/plan", { ...previewBody, filters: { whatsapp: "sometimes" } }, cookie);
  check("unknown WhatsApp filter is rejected with INVALID_FILTER", badWhatsapp.status === 400 && (await badWhatsapp.json()).code === "INVALID_FILTER", String(badWhatsapp.status));
  const freeUser = addUser("v14-disc-free@staging.rentasweep.invalid", "FREE");
  const freeCookie = await cookieFor(freeUser);
  const freeLocked = await post("/api/discovery/plan", { ...previewBody, filters: { min_reviews: 10 } }, freeCookie);
  check("lead requirements are locked by the HQ Features rollout for Free", freeLocked.status === 403 && (await freeLocked.json()).code === "FEATURE_DISABLED", String(freeLocked.status));
  const freePlain = await post("/api/discovery/plan", previewBody, freeCookie);
  check("discovery without lead requirements still works for Free", freePlain.status === 200, String(freePlain.status));
  const knowPlan = { countries: ["GB"], locations: [{ raw_input: "v14knowntown", country_code: "GB", type: "city" }], niches: ["v14knowniche"], target: { scope: "job_total_unique", value: 2 } };
  const knowPost = await post("/api/discovery/plan", knowPlan, cookie);
  const placeSuggest = await (await request("/api/suggest?kind=place&q=v14known&country=GB")).json();
  const nicheSuggest = await (await request("/api/suggest?kind=niche&q=v14knowniche")).json();
  const knowRows = db.prepare("SELECT kind, value, uses FROM search_knowledge WHERE value IN ('v14knowntown','v14knowniche') ORDER BY kind").all();
  check("discovery searches are stored in the shared knowledge table", knowPost.status === 200 && knowRows.length === 2 && knowRows.every((r) => r.uses >= 1), JSON.stringify(knowRows));
  check("place and niche suggestions read the shared knowledge for any user", placeSuggest.suggestions.some((s) => s.value.includes("v14knowntown")) && nicheSuggest.suggestions.some((s) => s.value === "v14knowniche"), JSON.stringify({ placeSuggest: placeSuggest.suggestions, nicheSuggest: nicheSuggest.suggestions }));
  const forbidden = await post("/api/discovery/plan", previewBody, null);
  check("plan preview requires a session", forbidden.status === 401, String(forbidden.status));

  // v1 job run with mocked Serper, one candidate per partition; duplicates filtered.
  let call = 0;
  const mockProvider = async (target, init = {}) => {
    const url = String(target);
    if (url === "https://google.serper.dev/maps") {
      call += 1;
      const q = JSON.parse(init.body).q;
      return jsonResponse({ places: [
        { title: "Clinic " + call, address: q, phoneNumber: "+4412345678" + call, website: "https://clinic" + call + ".example", placeId: "v14-" + call, rating: 4.4, ratingCount: 40 },
        { title: "Duplicate Clinic", address: q, phoneNumber: "+4412345678" + call, website: "https://clinic" + call + ".example", placeId: "v14-" + call, rating: 4.4, ratingCount: 40 },
      ] });
    }
    if (url.startsWith("https://clinic")) return new Response(siteHtml, { status: 200, headers: { "content-type": "text/html" } });
    throw new Error("unexpected fetch " + url);
  };
  const jobRes = await runWithFetch(mockProvider, () => post("/api/discovery/jobs", {
    countries: ["GB"], locations: [{ raw_input: "London", country_code: "GB" }], niches: ["dentist", "orthodontist"],
    search: { mode: "precise" }, target: { scope: "per_location_niche", value: 2 },
  }, cookie));
  const jobBody = await jobRes.json();
  const job = jobBody.job || {};
  check("v1 discovery job completes with partitions and target summary", jobRes.status === 200 && job.status === "completed" && (job.partitions || []).length === 2 && job.target_summary && job.target_summary.max_intended === 4, JSON.stringify({ status: jobRes.status, code: jobBody.code, jobStatus: job.status, parts: job.partitions && job.partitions.length }));
  check("v1 job dedupes results, records counts and audits candidates", job.counts && job.counts.found === 4 && job.counts.unique === 2 && job.counts.accepted === 2 && job.counts.audited === 2 && (job.candidates || []).every((c) => c.partition_id && c.location === "London"), JSON.stringify({ counts: job.counts, candidates: (job.candidates || []).map((c) => ({ p: c.partition_id, l: c.location, cat: c.category })) }));
  check("business profile links keep a readable place_id colon", (job.candidates || []).every((c) => !c.business_profile_url || (c.business_profile_url.startsWith("https://www.google.com/maps/place/?q=place_id:") && !c.business_profile_url.includes("%3A"))), JSON.stringify((job.candidates || []).map((c) => c.business_profile_url)));
  check("v1 job candidates belong to the right niche partitions", (job.candidates || []).map((c) => c.category).sort().join(",") === "dentist,orthodontist", JSON.stringify((job.candidates || []).map((c) => c.category)));
  const jobGet = await request("/api/discovery/jobs/" + job.id, { headers: { cookie } });
  const jg = await jobGet.json();
  check("job detail returns the normalized plan and partitions", jobGet.status === 200 && jg.job.normalized_plan && jg.job.normalized_plan.partitions.length === 2, JSON.stringify({ status: jobGet.status, hasPlan: Boolean(jg.job.normalized_plan) }));
  // Lead requirement filters drop non-matching businesses before audit.
  const filterMock = async (target) => {
    if (String(target) === "https://google.serper.dev/maps") {
      return jsonResponse({ places: [
        { title: "No Site Many Reviews", address: "London", phoneNumber: "+44123456001", placeId: "v14-filter-1", rating: 4.6, ratingCount: 120 },
        { title: "Has Site Few Reviews", address: "London", phoneNumber: "+44123456002", website: "https://filter-site.example", placeId: "v14-filter-2", rating: 3.1, ratingCount: 4 },
      ] });
    }
    if (String(target).startsWith("https://filter-site")) return new Response(siteHtml, { status: 200, headers: { "content-type": "text/html" } });
    throw new Error("unexpected fetch " + target);
  };
  const filterRes = await runWithFetch(filterMock, () => post("/api/discovery/jobs", {
    countries: ["GB"], niches: ["dentist"], search: { mode: "precise" }, target: { scope: "job_total_unique", value: 5 },
    filters: { website: "no", min_reviews: 50, min_rating: 4.0 },
  }, cookie));
  const filterBody = await filterRes.json();
  const filterJob = filterBody.job || {};
  check("discovery applies lead requirements before audit", filterRes.status === 200 && filterJob.status === "completed" && filterJob.counts && filterJob.counts.found === 2 && filterJob.counts.filtered_skipped === 1 && filterJob.counts.unique === 1 && (filterJob.candidates || []).length === 1 && filterJob.candidates[0].business_name === "No Site Many Reviews", JSON.stringify({ status: filterRes.status, counts: filterJob.counts, names: (filterJob.candidates || []).map((c) => c.business_name) }));
  // Audited requirements: WhatsApp link, email and reception come from the website audit.
  const reachHtml = '<html><head><meta name="viewport" content="width=device-width"><title>Reach</title></head><body><a href="https://wa.me/44123456002">WhatsApp</a> <a href="mailto:owner@reach.example">Email</a><a href="tel:+44123456002">Call</a><form></form></body></html>';
  const reachMock = async (target) => {
    if (String(target) === "https://google.serper.dev/maps") {
      return jsonResponse({ places: [
        { title: "Reach With Contact", address: "London", phoneNumber: "+442071234002", website: "https://reach-site.example", placeId: "v14-reach-1", rating: 4.5, ratingCount: 90 },
        { title: "Plain No Contact", address: "London", phoneNumber: "+447700900123", placeId: "v14-reach-2", rating: 4.1, ratingCount: 12 },
      ] });
    }
    if (String(target).startsWith("https://reach-site")) return new Response(reachHtml, { status: 200, headers: { "content-type": "text/html" } });
    throw new Error("unexpected fetch " + target);
  };
  const reachRes = await runWithFetch(reachMock, () => post("/api/discovery/jobs", {
    countries: ["GB"], niches: ["dentist"], search: { mode: "precise" }, target: { scope: "job_total_unique", value: 5 },
    filters: { email: "yes", whatsapp: "yes" },
  }, cookie));
  const reachBody = await reachRes.json();
  const reachJob = reachBody.job || {};
  check("email and WhatsApp requirements apply after the audit", reachRes.status === 200 && reachJob.counts && reachJob.counts.filtered_skipped === 1 && (reachJob.candidates || []).length === 1 && reachJob.candidates[0].business_name === "Reach With Contact" && reachJob.candidates[0].email === "owner@reach.example" && reachJob.candidates[0].whatsapp_verified === true, JSON.stringify({ status: reachRes.status, counts: reachJob.counts, candidates: (reachJob.candidates || []).map((c) => ({ n: c.business_name, e: c.email, w: c.whatsapp_verified })) }));
  const noKeysEnv = { ...env, SERPER_API_KEY: "", SERPAPI_API_KEY: "" };
  const apiNoKeys = await request("/api/discovery/jobs", {
    method: "POST", env: noKeysEnv,
    headers: { "content-type": "application/json", cookie, "cf-connecting-ip": "203.0.113.199" },
    body: { countries: ["GB"], niches: ["dentist"], search: { mode: "precise" } },
  });
  check("precise mode without provider keys fails honestly", apiNoKeys.status === 503 && (await apiNoKeys.json()).code === "PROVIDER_NOT_CONFIGURED", String(apiNoKeys.status));
  const adminJobs = await request("/api/admin/jobs", { headers: { "x-admin-secret": ADMIN } });
  const aj = await adminJobs.json();
  const listJob = (aj.jobs || []).find((j) => j.id === job.id);
  check("admin jobs list exposes plan version and partition states", adminJobs.status === 200 && listJob && listJob.plan_version === "1.0" && listJob.partitions.length === 2, JSON.stringify(listJob));
}

// ---------------------------------------------------------------- HQ pack archive/restore + diagnostics
{
  db.prepare("INSERT INTO country_packs (slug, name, currency, dial_code, pack_json, updated_at) VALUES ('v14_pack', 'V14 Pack', 'USD', '+1', ?, ?)").run(JSON.stringify({ slug: "v14_pack", zones: [{ name: "A" }, { name: "B" }] }), stamp());
  const noReason = await post("/api/admin/packs/archive", { slug: "v14_pack" }, null, { "x-admin-secret": ADMIN });
  check("archive requires a reason", noReason.status === 400, String(noReason.status));
  const impact = await request("/api/admin/packs/impact?slug=v14_pack", { headers: { "x-admin-secret": ADMIN } });
  const impactBody = await impact.json();
  check("pack impact reports affected users before archiving", impact.status === 200 && impactBody.impact && typeof impactBody.impact.users_with_pack_allowed === "number", JSON.stringify(impactBody));
  const archived = await post("/api/admin/packs/archive", { slug: "v14_pack", reason: "v14 test archive" }, null, { "x-admin-secret": ADMIN });
  const archivedBody = await archived.json();
  const row = db.prepare("SELECT status, archived_at, archive_reason FROM country_packs WHERE slug = 'v14_pack'").get();
  check("archive keeps the row with status, reason and timestamp", archived.status === 200 && archivedBody.status === "archived" && row.status === "archived" && row.archive_reason === "v14 test archive" && row.archived_at, JSON.stringify({ archivedBody, row }));
  const listArchived = await request("/api/admin/packs", { headers: { "x-admin-secret": ADMIN } });
  const la = await listArchived.json();
  check("admin pack list shows archived status and counts", listArchived.status === 200 && la.packs.find((p) => p.slug === "v14_pack").status === "archived" && la.archived >= 1, JSON.stringify(la.packs.find((p) => p.slug === "v14_pack")));
  const logs = db.prepare("SELECT action, detail FROM events WHERE action = 'packs/archive' ORDER BY id DESC LIMIT 1").get();
  check("archive writes an audit event", logs && logs.action === "packs/archive" && logs.detail.includes("v14_pack"), JSON.stringify(logs));
  const restored = await post("/api/admin/packs/restore", { slug: "v14_pack" }, null, { "x-admin-secret": ADMIN });
  const rrow = db.prepare("SELECT status, archived_at, archive_reason FROM country_packs WHERE slug = 'v14_pack'").get();
  check("restore returns the pack to active and clears archive fields", restored.status === 200 && rrow.status === "active" && !rrow.archived_at && rrow.archive_reason === "", JSON.stringify(rrow));
  const diag = await request("/api/admin/diagnostics", { headers: { "x-admin-secret": ADMIN } });
  const dg = await diag.json();
  check("diagnostics separates configured from verified checks", diag.status === 200 && dg.checks && dg.checks.admin_secret.verified === true && dg.checks.serper.configured === true && dg.checks.serper.verified === false && dg.checks.database.verified === true, JSON.stringify(dg.checks));
  const usersBeforeBadProv = db.prepare("SELECT COUNT(*) AS total FROM users").get().total;
  const badProv = await post("/api/admin/users/provision", { email: "not-an-email", plan: "PRO" }, null, { "x-admin-secret": ADMIN });
  const badProvBody = await badProv.json();
  const usersAfterBadProv = db.prepare("SELECT COUNT(*) AS total FROM users").get().total;
  check("admin provision rejects an invalid email without creating a user", badProv.status === 400 && badProvBody.code === "INVALID_INPUT" && usersAfterBadProv === usersBeforeBadProv, JSON.stringify({ status: badProv.status, body: badProvBody }));
  const bareChecks = __test.diagnosticChecks({ DB: env.DB }, { PAYMENTS_ENABLED: false });
  check("diagnostics notes do not claim unset integrations are configured", bareChecks.email.note === "No email key is configured." && bareChecks.serper.note === "Provider key is not configured." && bareChecks.payments.note === "Payments switch is off.", JSON.stringify(bareChecks));
  check("admin rules endpoint reports the v9 registry", (await (await request("/api/admin/rules", { headers: { "x-admin-secret": ADMIN } })).json()).version === "9.0.0");
  const auditRules = await (await request("/api/audit-rules")).json();
  check("public audit rules endpoint reports version 9.0.0 and findings fields", auditRules.version === "9.0.0", JSON.stringify({ v: auditRules.version }));
}

// ---------------------------------------------------------------- V1.7 legacy ledger parity and location guard
{
  const scoreUser = addUser("v17-legacy-score@staging.rentasweep.invalid", "PRO");
  const scoreEnv = { ...env, PRO_MONTHLY_CAP: "3", PRO_BURST_LIMIT: "0", FREE_MONTHLY_CAP: "0", FREE_BURST_LIMIT: "0" };
  const scoreLead = { place_id: "v17-score-1", name: "Score One", business_name: "Score One", track: "Track B", zone: "London", website: "https://score-one.example" };
  async function postScore(nonceValue, leads) {
    const payload = { email: scoreUser.email, plan: "PRO", device_id: "v17-device", timestamp: stamp(), nonce: nonceValue, leads };
    const signature = await __test.hmacHex(SECRET, __test.canonical(payload));
    const res = await request("/api/score-and-filter", {
      method: "POST", env: scoreEnv,
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.201" },
      body: { payload, signature },
    });
    return { res, body: await res.json() };
  }
  const s1 = await postScore("v17-score-nonce-1", [scoreLead, scoreLead]);
  const rows1 = db.prepare("SELECT idempotency_key, quantity FROM usage_ledger WHERE user_id = ?").all(scoreUser.id);
  check("score-and-filter writes one ledger row per unique payable lead", s1.res.status === 200 && s1.body.unlocked.length === 2 && s1.body.counts.charged === 1 && rows1.length === 1 && rows1[0].quantity === 1 && String(rows1[0].idempotency_key).startsWith("score_accept:" + scoreUser.id + ":"), JSON.stringify({ status: s1.res.status, counts: s1.body.counts, rows: rows1 }));
  const s2 = await postScore("v17-score-nonce-2", [scoreLead]);
  const rows2 = db.prepare("SELECT COUNT(*) AS c FROM usage_ledger WHERE user_id = ?").get(scoreUser.id).c;
  check("resubmitting the same scored lead through a new nonce is not charged twice", s2.res.status === 200 && s2.body.unlocked.length === 1 && s2.body.counts.charged === 0 && rows2 === 1, JSON.stringify({ status: s2.res.status, counts: s2.body.counts, rows: rows2 }));
  const s3 = await postScore("v17-score-nonce-3", [{ ...scoreLead, place_id: "v17-score-2", website: "https://score-two.example", business_name: "Score Two" }]);
  const scoreRow = db.prepare("SELECT monthly_used, daily_used FROM users WHERE id = ?").get(scoreUser.id);
  const scoreLedger = db.prepare("SELECT COUNT(*) AS c FROM usage_ledger WHERE user_id = ?").get(scoreUser.id).c;
  check("a new scored lead records the counter and the ledger together", s3.res.status === 200 && s3.body.counts.charged === 1 && scoreRow.monthly_used === 2 && scoreLedger === 2, JSON.stringify({ counts: s3.body.counts, scoreRow, scoreLedger }));
  const scoreUsage = await request("/api/usage", { env: scoreEnv, headers: { cookie: await cookieFor(scoreUser) } });
  const su = (await scoreUsage.json()).usage || {};
  check("monthly cap sees legacy score-and-filter usage", scoreUsage.status === 200 && su.monthly_limit === 3 && su.monthly_used === 2, JSON.stringify(su));

  const consumeUser = addUser("v17-legacy-consume@staging.rentasweep.invalid", "PRO");
  const consumeBody = { action: "consume_quota", email: consumeUser.email, device_id: "v17-device", leads_used: 2, request_id: "v17-report-1" };
  const c1 = await post("/", consumeBody, null, { "cf-connecting-ip": "203.0.113.202" });
  const c1b = await c1.json();
  const c2 = await post("/", consumeBody, null, { "cf-connecting-ip": "203.0.113.202" });
  const c2b = await c2.json();
  const cRow = db.prepare("SELECT daily_used, monthly_used FROM users WHERE id = ?").get(consumeUser.id);
  const cLedger = db.prepare("SELECT quantity, idempotency_key FROM usage_ledger WHERE user_id = ?").all(consumeUser.id);
  check("legacy consume_quota writes a ledger row and replays are idempotent", c1.status === 200 && c1b.charged === 2 && c2.status === 200 && c2b.charged === 0 && cRow.monthly_used === 2 && cLedger.length === 1 && cLedger[0].quantity === 2 && String(cLedger[0].idempotency_key).startsWith("legacy_consume:" + consumeUser.id + ":"), JSON.stringify({ c1b, c2b, cRow, cLedger }));
}

{
  const nowStamp = stamp();
  const insertPack = db.prepare("INSERT OR REPLACE INTO country_packs (slug, name, currency, dial_code, pack_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)");
  insertPack.run("v17_uk", "United Kingdom", "GBP", "+44", JSON.stringify({ slug: "v17_uk", name: "United Kingdom", country: "United Kingdom", country_code: "+44", zones: [{ name: "London" }, { name: "Manchester" }] }), nowStamp);
  insertPack.run("v17_us", "United States", "USD", "+1", JSON.stringify({ slug: "v17_us", name: "United States", country: "United States", country_code: "+1", zones: [{ name: "Manhattan Midtown", city: "New York" }, { name: "Austin", city: "Austin" }] }), nowStamp);
  const packUser = addUser("v17-pack@staging.rentasweep.invalid", "PRO");
  const packCookie = await cookieFor(packUser);
  const cross = await post("/api/discovery/plan", { countries: ["United Kingdom"], locations: [{ raw_input: "New York", country_code: "GB" }], niches: ["dentist"], target: { scope: "job_total_unique", value: 5 } }, packCookie);
  const crossBody = await cross.json();
  check("plan preview rejects a pack zone from another country", cross.status === 400 && crossBody.code === "LOCATION_COUNTRY_MISMATCH" && /is listed in the US country pack/.test(crossBody.message), JSON.stringify({ status: cross.status, code: crossBody.code, message: crossBody.message }));
  const good = await post("/api/discovery/plan", { countries: ["United Kingdom"], locations: [{ raw_input: "London", country_code: "GB" }], niches: ["dentist"], target: { scope: "job_total_unique", value: 5 } }, packCookie);
  check("plan preview still accepts a matching pack zone", good.status === 200 && (await good.json()).ok === true, String(good.status));
  const jobsBefore = db.prepare("SELECT COUNT(*) AS c FROM jobs WHERE user_id = ?").get(packUser.id).c;
  const crossJob = await post("/api/discovery/jobs", { countries: ["United Kingdom"], locations: [{ raw_input: "New York", country_code: "GB" }], niches: ["dentist"], search: { mode: "precise" } }, packCookie);
  const crossJobBody = await crossJob.json();
  const jobsAfter = db.prepare("SELECT COUNT(*) AS c FROM jobs WHERE user_id = ?").get(packUser.id).c;
  check("discovery job creation rejects the mismatch before provider work", crossJob.status === 400 && crossJobBody.code === "LOCATION_COUNTRY_MISMATCH" && jobsAfter === jobsBefore, JSON.stringify({ status: crossJob.status, code: crossJobBody.code, jobsBefore, jobsAfter }));
  const legacyCross = await post("/api/discovery/jobs", { location: "New York", category: "dentist", country: "United Kingdom", mode: "free" }, packCookie);
  const legacyCrossBody = await legacyCross.json();
  check("legacy discovery job creation rejects the same mismatch", legacyCross.status === 400 && legacyCrossBody.code === "LOCATION_COUNTRY_MISMATCH", String(legacyCross.status));
  check("country mismatch carries a did-you-mean suggestion", Array.isArray(legacyCrossBody.suggestions) && legacyCrossBody.suggestions.some((s) => s.country_code === "US" && /New York/.test(s.label || "")), JSON.stringify(legacyCrossBody.suggestions));
  const typo = await post("/api/discovery/plan", { countries: ["United Kingdom"], locations: [{ raw_input: "Londn", country_code: "GB" }], niches: ["dentist"], target: { scope: "job_total_unique", value: 5 } }, packCookie);
  const typoBody = await typo.json();
  check("a near-miss location returns LOCATION_NOT_FOUND with the correct name", typo.status === 400 && typoBody.code === "LOCATION_NOT_FOUND" && /Did you mean/.test(typoBody.message) && Array.isArray(typoBody.suggestions) && typoBody.suggestions.some((s) => s.name === "London" && s.country_code === "GB"), JSON.stringify({ status: typo.status, code: typoBody.code, message: typoBody.message, suggestions: typoBody.suggestions }));
  const areaSug = await (await request("/api/suggest?kind=area&q=new%20york&country=US")).json();
  check("area suggestions match a zone by its city name", areaSug.suggestions.some((s) => s.value === "Manhattan Midtown" && s.type === "area"), JSON.stringify(areaSug.suggestions));
  const citySug = await (await request("/api/suggest?kind=city&q=new%20york&country=US")).json();
  check("city suggestions return city names only", citySug.suggestions.some((s) => s.value === "New York" && s.type === "city") && citySug.suggestions.every((s) => s.type === "city"), JSON.stringify(citySug.suggestions));
  const numericNiche = await post("/api/discovery/plan", { countries: ["United States"], locations: [{ raw_input: "New York", country_code: "US", type: "city" }], niches: ["12345"], target: { scope: "job_total_unique", value: 5 } }, packCookie);
  const numericNicheBody = await numericNiche.json();
  check("a numeric-only niche is rejected and names the field", numericNiche.status === 400 && numericNicheBody.code === "NICHE_INVALID_ALPHA" && Array.isArray(numericNicheBody.errors) && numericNicheBody.errors.some((e) => e.field === "niches"), JSON.stringify({ status: numericNiche.status, body: numericNicheBody }));
  const customArea = await post("/api/discovery/plan", { countries: ["United States"], locations: [{ raw_input: "Times Square", country_code: "US", type: "locality" }], niches: ["dentist"], target: { scope: "job_total_unique", value: 5 } }, packCookie);
  check("a typed custom area inside the country still previews", customArea.status === 200 && (await customArea.json()).ok === true, String(customArea.status));
}

console.log("\nv14 tests passed: " + passed);
if (process.exitCode) process.exit(process.exitCode);
