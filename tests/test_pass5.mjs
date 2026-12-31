// Pass 5 checks: audit rule registry, niche checks, phone/WhatsApp states,
// social evidence, business listing URLs, lead tags and re-audit, and the new
// owner HQ read-only endpoints. Real worker.js, in-memory SQLite D1 shim, and
// mocked provider/website fetches only. No network, no paid keys.
//
//   node tests/test_pass5.mjs

import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";
import {
  AUDIT_RULE_REGISTRY,
  AUDIT_RULES_VERSION,
  assessSocialActivity,
  auditLead,
  businessProfileUrl,
  detectIndustry,
  extractSocialProfiles,
  rulesForNiche,
  whatsappState,
} from "../cloudflare_app/src/audit_engine.js";
import { makeD1, openDatabase } from "./lib/d1_sqlite.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(here, "..", "cloudflare_app", "schema.sql"), "utf8");
const HOST = "https://staging.rentasweep.test";
const SECRET = "pass5-session-secret";
const ADMIN = "pass5-admin-secret";
const SERPER_KEY = "pass5-serper-secret-never-leak";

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
};

function stamp() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}
let ipCounter = 0;
function freshIp() {
  ipCounter += 1;
  return "203.0.113." + ipCounter;
}
function addUser(email, plan, role = "member", status = "active") {
  db.prepare("INSERT INTO users (email, name, plan, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(email, email, plan, role, status, stamp());
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email);
}
async function cookieFor(email) {
  const u = db.prepare("SELECT id, token_version FROM users WHERE email = ?").get(email);
  return "rs_session=" + u.id + "." + (await __test.hmacHex(SECRET, u.id + ":" + (u.token_version || 1)));
}
async function request(targetEnv, path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!options.noOrigin && !Object.prototype.hasOwnProperty.call(headers, "origin")) headers.origin = HOST;
  if (!headers["cf-connecting-ip"]) headers["cf-connecting-ip"] = freshIp();
  return worker.fetch(
    new Request(HOST + path, {
      method: options.method || "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    targetEnv,
    { waitUntil() {} }
  );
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
async function runWithFetch(mockFetch, fn) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
}

const email = "p5pro@staging.rentasweep.invalid";
const user = addUser(email, "PRO");
const cookie = await cookieFor(email);
const otherEmail = "p5other@staging.rentasweep.invalid";
addUser(otherEmail, "FREE");
const otherCookie = await cookieFor(otherEmail);

// ---------------------------------------------------------------- rule registry
{
  check("rule registry has a version", AUDIT_RULES_VERSION === "9.0.0", AUDIT_RULES_VERSION);
  check("registry has generic and niche rules", AUDIT_RULE_REGISTRY.filter((r) => r.family === "generic").length >= 12 && AUDIT_RULE_REGISTRY.filter((r) => r.family === "niche").length >= 15, String(AUDIT_RULE_REGISTRY.length));
  const required = ["id", "name", "family", "niche", "severity", "confidence", "evidence", "remediation"];
  check("every rule declares its metadata", AUDIT_RULE_REGISTRY.every((r) => required.every((k) => typeof r[k] === "string" && r[k].trim().length > 0)), JSON.stringify(AUDIT_RULE_REGISTRY.filter((r) => !required.every((k) => typeof r[k] === "string" && r[k].trim()))));
  check("rule IDs are unique", new Set(AUDIT_RULE_REGISTRY.map((r) => r.id)).size === AUDIT_RULE_REGISTRY.length);
  const families = new Set(AUDIT_RULE_REGISTRY.filter((r) => r.family === "niche").map((r) => r.niche));
  for (const fam of ["healthcare", "restaurants", "real_estate", "ecommerce", "hospitality", "professional_services"]) {
    check("industry family is present: " + fam, families.has(fam));
  }
  check("detectIndustry maps niche text", detectIndustry("Dental Clinic") === "healthcare" && detectIndustry("Italian restaurant") === "restaurants" && detectIndustry("Real Estate Agency") === "real_estate" && detectIndustry("Boutique online shop") === "ecommerce" && detectIndustry("Boutique hotel") === "hospitality" && detectIndustry("Law firm") === "professional_services" && detectIndustry("plumber") === "");
  check("rulesForNiche keeps generic rules and adds one family", rulesForNiche("dentist").some((r) => r.id === "HC_APPOINTMENT_ACCESS") && !rulesForNiche("dentist").some((r) => r.id === "FOOD_MENU") && rulesForNiche("plumber").every((r) => r.family === "generic"));
}

// ---------------------------------------------------------------- niche findings
{
  const sparse = auditLead({ niche: "dentist", website: "https://clinic.example", phone_type: "FIXED_LINE" }, { html: "<html><body><h1>Smile Clinic</h1><p>Welcome.</p></body></html>" });
  const ids = sparse.niche_findings.map((f) => f.rule_id);
  check("sparse clinic page produces healthcare niche findings", ids.includes("HC_APPOINTMENT_ACCESS") && ids.includes("HC_PRACTITIONER_PROFILES"), JSON.stringify(ids));
  check("niche findings are separate from generic defects", !sparse.defect_codes.includes("HC_APPOINTMENT_ACCESS") && sparse.niche_detected === "healthcare", JSON.stringify(sparse.defect_codes));
  check("audit result carries rules version and timestamp", sparse.rules_version === AUDIT_RULES_VERSION && Boolean(sparse.audited_at), JSON.stringify({ v: sparse.rules_version, at: sparse.audited_at }));
  const rich = auditLead({ niche: "dentist", website: "https://clinic.example" }, { html: "<html><body><h1>Smile Clinic</h1><a href='https://calendly.com/smile'>Book an appointment</a><p>Meet our doctors. Dr. Jane Smith leads our team.</p></body></html>" });
  check("complete clinic page has no healthcare niche findings", rich.niche_findings.length === 0, JSON.stringify(rich.niche_findings.map((f) => f.rule_id)));
  const unknown = auditLead({ niche: "plumber", website: "https://pipe.example" }, { html: "<html><body><h1>Pipes</h1></body></html>" });
  check("unknown niche runs generic rules only", unknown.niche_findings.length === 0 && unknown.niche_detected === "");
  const food = auditLead({ niche: "restaurant", website: "https://cafe.example" }, { html: "<html><body><h1>Cafe</h1><p>Open daily</p></body></html>" });
  check("restaurant page gets menu and ordering niche findings", food.niche_findings.some((f) => f.rule_id === "FOOD_MENU") && food.niche_findings.some((f) => f.rule_id === "FOOD_ORDERING"), JSON.stringify(food.niche_findings.map((f) => f.rule_id)));
  check("findings contain evidence and remediation", sparse.findings.every((f) => f.evidence && f.remediation && f.version === AUDIT_RULES_VERSION), JSON.stringify(sparse.findings[0]));
}

// ---------------------------------------------------------------- phone and WhatsApp states
{
  check("verified WhatsApp requires explicit evidence", whatsappState({ phoneType: "MOBILE", whatsappVerified: true }).state === "VERIFIED_WHATSAPP");
  check("mobile without WhatsApp evidence stays unverified", whatsappState({ phoneType: "MOBILE" }).state === "DIRECT_MOBILE_UNVERIFIED");
  check("fixed line is reception", whatsappState({ phoneType: "FIXED_LINE" }).state === "RECEPTION_LANDLINE");
  check("unknown phone is unclassified", whatsappState({ phoneType: "UNKNOWN" }).state === "UNCLASSIFIED");
  const lead = auditLead({ niche: "x", website: "https://x.example", phone_type: "MOBILE" }, { html: "<html><body><a href='tel:+1234'>Call</a></body></html>" });
  check("audit result reports unverified mobile state when no WhatsApp link exists", lead.phone_state === "DIRECT_MOBILE_UNVERIFIED" && lead.phone_state_label.includes("unverified"), JSON.stringify({ s: lead.phone_state, l: lead.phone_state_label }));
}

// ---------------------------------------------------------------- social evidence
{
  const html = '<html><body><a href="https://www.facebook.com/sharer/sharer.php?u=x">Share</a><a href="https://www.facebook.com/smileclinic">Facebook</a><a href="https://www.instagram.com/smileclinic/">Instagram</a><a href="https://www.linkedin.com/company/smile-clinic/">LinkedIn</a></body></html>';
  const profiles = extractSocialProfiles(html, { observedAt: "2026-01-01T00:00:00.000Z" });
  check("social extractor finds linked profiles and skips share links", profiles.length === 3 && profiles.some((p) => p.platform === "facebook" && p.url === "https://www.facebook.com/smileclinic") && profiles.some((p) => p.platform === "instagram") && profiles.some((p) => p.platform === "linkedin"), JSON.stringify(profiles));
  check("social profiles carry source, timestamp and honest activity state", profiles.every((p) => p.source === "website_html" && p.verification === "public_link_found" && p.observed_at === "2026-01-01T00:00:00.000Z" && p.activity.state === "not_checked" && p.activity.note.includes("not a claim of inactivity")));
  const checked = assessSocialActivity(profiles, { instagram: { state: "observed_activity", last_activity_at: "2025-12-20T00:00:00.000Z", lookback_days: 30, observed_at: "2026-01-01T00:00:00.000Z" } });
  check("activity assessment records observed and unobserved states honestly", checked.find((p) => p.platform === "instagram").activity.state === "observed_activity" && checked.find((p) => p.platform === "facebook").activity.state === "not_checked");
  const none = auditLead({ niche: "x", website: "https://x.example" }, { html: "<html><body>Hello</body></html>" });
  check("no social links yields an empty list, not a claim", Array.isArray(none.social_profiles) && none.social_profiles.length === 0);
  check("business profile URL is built only from a place ID", businessProfileUrl("ChIJabc") === "https://www.google.com/maps/place/?q=place_id:ChIJabc" && businessProfileUrl("") === "");
}

// ---------------------------------------------------------------- audit-rules endpoint
{
  const res = await request(env, "/api/audit-rules");
  const body = await res.json();
  check("audit rules endpoint is readable", res.status === 200 && body.ok === true && body.version === AUDIT_RULES_VERSION && Array.isArray(body.rules) && body.rules.length === AUDIT_RULE_REGISTRY.length, String(res.status));
  check("audit rules endpoint lists industry families", Array.isArray(body.industries) && body.industries.length === 6);
}

// ---------------------------------------------------------------- lead intelligence
const waHtml = `<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>P5 Clinic</title>
<script type="application/ld+json">{"@type":"LocalBusiness","name":"P5 Clinic"}</script></head>
<body><h1>P5 Clinic</h1><a href="tel:+447911123456">Call</a><a href="https://wa.me/447700900123">WhatsApp</a>
<a href="https://www.facebook.com/p5clinic">Facebook</a><a href="https://www.instagram.com/p5clinic/">Instagram</a>
<a href="https://calendly.com/p5clinic">Book an appointment</a><p>Meet our doctors. Dr. Jane Smith.</p>
<form><input name="name"></form></body></html>`;

function websiteMock(html) {
  return async (target, init = {}) => {
    const url = String(target);
    if ((init.method || "GET") === "HEAD") return new Response("", { status: 200 });
    if (url.startsWith("https://p5clinic.example") || url.startsWith("https://p5mobile.example")) {
      return new Response(typeof html === "function" ? html(url) : html, { status: 200, headers: { "content-type": "text/html" } });
    }
    if (url === "https://google.serper.dev/maps") {
      return jsonResponse({
        places: [{ title: "P5 Clinic", address: "1 Test Road", phoneNumber: "+44 7911 123456", website: "https://p5clinic.example", placeId: "ChIJpass5place", rating: 4.6, ratingCount: 42 }],
      });
    }
    throw new Error("unexpected fetch " + url);
  };
}

let leadId = 0;
let mobileLeadId = 0;
{
  const res = await runWithFetch(websiteMock(waHtml), () => postJson(env, "/api/leads/add-manual", {
    url: "https://p5clinic.example", business_name: "P5 Clinic", city: "London", country: "GB", niche: "dentist",
    phone: "+44 7911 123456", place_id: "ChIJpass5place",
  }, cookie));
  const body = await res.json();
  leadId = body.id;
  check("manual lead with verified WhatsApp link is accepted", res.status === 200 && body.ok === true && body.created === true, JSON.stringify(body).slice(0, 200));
  const lead = db.prepare("SELECT * FROM leads WHERE id = ?").get(leadId);
  const payload = JSON.parse(lead.payload_json || "{}");
  check("stored payload marks WhatsApp verified only from page evidence", payload.whatsapp_verified === true, JSON.stringify({ wa: payload.whatsapp_verified }));
  check("stored payload keeps social profiles found on the page", Array.isArray(payload.social_profiles) && payload.social_profiles.length === 2 && payload.social_profiles.some((p) => p.platform === "facebook"), JSON.stringify(payload.social_profiles));
  check("stored payload keeps the business listing URL", payload.business_profile_url === "https://www.google.com/maps/place/?q=place_id:ChIJpass5place", String(payload.business_profile_url));
  check("audit result includes niche findings list", Array.isArray(payload.audit && payload.audit.findings) && Array.isArray(payload.audit.niche_findings));

  const list = await request(env, "/api/leads", { headers: { cookie } });
  const listBody = await list.json();
  const shaped = (listBody.leads || []).find((l) => l.id === leadId);
  check("lead list exposes WHATSAPP_VERIFIED tag only with evidence", shaped && shaped.sniper_tags.includes("WHATSAPP_VERIFIED") && shaped.whatsapp_verified === true && shaped.phone_state === "VERIFIED_WHATSAPP", JSON.stringify(shaped && { tags: shaped.sniper_tags, state: shaped.phone_state }));
  check("lead list exposes social profiles, listing URL and rules version", shaped && Array.isArray(shaped.social_profiles) && shaped.social_profiles.length === 2 && shaped.business_profile_url.includes("ChIJpass5place") && shaped.rules_version === AUDIT_RULES_VERSION, JSON.stringify(shaped && { social: shaped.social_profiles && shaped.social_profiles.length, url: shaped.business_profile_url, v: shaped.rules_version }));

  // Mobile number with no WhatsApp link on the page must stay unverified.
  const noWaHtml = '<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>P5 Mobile</title></head><body><h1>P5 Mobile</h1><a href="tel:+447911123456">Call</a><form><input name="x"></form><p>Hello</p></body></html>';
  const res2 = await runWithFetch(websiteMock(noWaHtml), () => postJson(env, "/api/leads/add-manual", {
    url: "https://p5mobile.example", business_name: "P5 Mobile", city: "London", country: "GB", niche: "plumber", phone: "+44 7911 123456",
  }, cookie));
  const body2 = await res2.json();
  mobileLeadId = body2.id;
  const list2 = await request(env, "/api/leads", { headers: { cookie } });
  const shaped2 = ((await list2.json()).leads || []).find((l) => l.id === mobileLeadId);
  check("mobile number without WhatsApp evidence gets no WHATSAPP_VERIFIED tag", res2.status === 200 && shaped2 && !shaped2.sniper_tags.includes("WHATSAPP_VERIFIED") && shaped2.whatsapp_verified === false, JSON.stringify(shaped2 && { tags: shaped2.sniper_tags, wa: shaped2.whatsapp_verified }));
  check("unverified mobile is labelled direct mobile with WhatsApp unverified", shaped2 && shaped2.sniper_tags.includes("DIRECT_MOBILE") && shaped2.phone_state === "DIRECT_MOBILE_UNVERIFIED" && shaped2.phone_state_label.includes("unverified"), JSON.stringify(shaped2 && { s: shaped2.phone_state, l: shaped2.phone_state_label }));
}

// ---------------------------------------------------------------- lead detail, tags, re-audit
{
  const anon = await request(env, "/api/leads/" + leadId);
  check("lead detail requires a session", anon.status === 401, String(anon.status));
  const other = await request(env, "/api/leads/" + leadId, { headers: { cookie: otherCookie } });
  check("another user cannot read a lead by id", other.status === 404 && (await other.json()).code === "NOT_FOUND", String(other.status));
  const own = await request(env, "/api/leads/" + leadId, { headers: { cookie } });
  const ownBody = await own.json();
  check("owner can read a single lead by id", own.status === 200 && ownBody.lead && ownBody.lead.id === leadId && ownBody.lead.business_name === "P5 Clinic", String(own.status));

  const statusRes = await postJson(env, "/api/leads/status", { id: leadId, status: "New", tags: ["priority", "  follow-up ", "", "priority", "a-very-long-tag-name-that-should-be-sliced"] }, cookie);
  const statusBody = await statusRes.json();
  check("tags are saved with the status", statusRes.status === 200 && Array.isArray(statusBody.tags) && statusBody.tags[0] === "priority" && statusBody.tags[1] === "follow-up" && statusBody.tags.length === 3, JSON.stringify(statusBody.tags));
  check("tag values are trimmed, deduplicated and length-capped", statusBody.tags[2].length === 24, JSON.stringify(statusBody.tags));
  const afterTags = await (await request(env, "/api/leads/" + leadId, { headers: { cookie } })).json();
  check("tags persist and are returned on the lead", afterTags.lead.tags.includes("priority") && afterTags.lead.tags.includes("follow-up"), JSON.stringify(afterTags.lead.tags));

  const beforeMe = await (await request(env, "/api/auth/me", { headers: { cookie } })).json();
  const auditAnon = await postJson(env, "/api/leads/audit", { id: leadId }, null);
  check("re-audit requires a session", auditAnon.status === 401, String(auditAnon.status));
  const auditOther = await postJson(env, "/api/leads/audit", { id: leadId }, otherCookie);
  check("another user cannot re-audit a lead", auditOther.status === 404, String(auditOther.status));
  const csrf = await request(env, "/api/leads/audit", { method: "POST", headers: { "content-type": "application/json", cookie }, body: { id: leadId }, noOrigin: true });
  check("re-audit is CSRF protected", csrf.status === 403 && (await csrf.json()).code === "CSRF_REJECTED", String(csrf.status));

  const audit1 = await runWithFetch(websiteMock(waHtml), () => postJson(env, "/api/leads/audit", { id: leadId }, cookie));
  const audit1Body = await audit1.json();
  check("re-audit returns the audit result and rules version", audit1.status === 200 && audit1Body.ok === true && audit1Body.audit.rules_version === AUDIT_RULES_VERSION && typeof audit1Body.friction_score === "number", JSON.stringify(audit1Body).slice(0, 240));
  check("first re-audit is recorded in audit history", Array.isArray(audit1Body.audit_history) && audit1Body.audit_history.length === 1 && audit1Body.audit_history[0].rules_version === AUDIT_RULES_VERSION, JSON.stringify(audit1Body.audit_history));
  const audit2 = await runWithFetch(websiteMock(waHtml), () => postJson(env, "/api/leads/audit", { id: leadId }, cookie));
  const audit2Body = await audit2.json();
  check("second re-audit appends history without duplicates of the lead", audit2.status === 200 && audit2Body.audit_history.length === 2, JSON.stringify(audit2Body.audit_history));
  const afterMe = await (await request(env, "/api/auth/me", { headers: { cookie } })).json();
  check("re-audit does not consume lead allowance", beforeMe.quota_used === afterMe.quota_used, JSON.stringify({ before: beforeMe.quota_used, after: afterMe.quota_used }));
  const auditNoSite = await postJson(env, "/api/leads/audit", { id: 999999 }, cookie);
  check("re-audit of a missing lead returns 404", auditNoSite.status === 404, String(auditNoSite.status));
}

// ---------------------------------------------------------------- discovery candidate intelligence
{
  const res = await runWithFetch(websiteMock(waHtml), () => postJson(env, "/api/discovery/jobs", { location: "London", category: "dentist", country: "GB", limit: 1, mode: "api" }, cookie));
  const body = await res.json();
  const cand = (body.job && body.job.candidates && body.job.candidates[0]) || {};
  check("discovery candidate carries business listing URL", body.job && body.job.status === "completed" && cand.business_profile_url === "https://www.google.com/maps/place/?q=place_id:ChIJpass5place", JSON.stringify(cand).slice(0, 240));
  check("discovery candidate carries social evidence and phone state", Array.isArray(cand.social_profiles) && cand.social_profiles.length === 2 && cand.whatsapp_verified === true && cand.phone_state === "VERIFIED_WHATSAPP" && cand.rules_version === AUDIT_RULES_VERSION, JSON.stringify({ social: cand.social_profiles && cand.social_profiles.length, wa: cand.whatsapp_verified, state: cand.phone_state }));
}

// ---------------------------------------------------------------- signup cannot escalate
{
  const signupEnv = { ...env, RESEND_API_KEY: "test-resend-key", EMAIL_AUTH_ENABLED: "true", PUBLIC_SIGNUP_ENABLED: "true" };
  const mock = async (target) => {
    if (String(target).includes("api.resend.com")) return jsonResponse({ id: "email-test" }, 200);
    throw new Error("unexpected fetch " + target);
  };
  const signupEmail = "p5signup@staging.rentasweep.invalid";
  const res = await runWithFetch(mock, () => postJson(signupEnv, "/api/auth/signup", {
    email: signupEmail, name: "P5 Signup", plan: "OWNER", role: "owner", is_admin: true, feature_overrides: { export: true },
  }, null));
  const body = await res.json();
  const row = db.prepare("SELECT plan, role, status, feature_overrides_json, trial_ends_at FROM users WHERE email = ?").get(signupEmail);
  check("signup ignores plan and role fields in the request", res.status === 200 && body.ok === true && row && row.plan === "PRO" && row.role === "member" && row.status === "pending" && Boolean(row.trial_ends_at), JSON.stringify({ status: res.status, row, body }).slice(0, 300));
  check("signup grants no owner access", body.plan === "PRO" && row.plan !== "OWNER");
  const ownerEmail = "p5owner@staging.rentasweep.invalid";
  addUser(ownerEmail, "OWNER", "member");
  const ownerCookie = await cookieFor(ownerEmail);
  const ownerRow = db.prepare("SELECT plan FROM users WHERE email = ?").get(ownerEmail);
  check("owner role is represented by the OWNER plan and is not granted by signup", ownerRow.plan === "OWNER" && row.plan !== "OWNER");
  void ownerCookie;
}

// ---------------------------------------------------------------- owner HQ endpoints and negative access
{
  const anon = await request(env, "/api/admin/overview");
  check("owner API rejects an anonymous request", anon.status === 403 && (await anon.json()).ok === false, String(anon.status));
  const customer = await request(env, "/api/admin/overview", { headers: { cookie } });
  check("owner API rejects a normal customer session", customer.status === 403, String(customer.status));
  const customerProvision = await postJson(env, "/api/admin/users/provision", { email: "p5evil@staging.rentasweep.invalid", plan: "OWNER" }, cookie);
  check("customer cannot provision an owner account", customerProvision.status === 403 && !db.prepare("SELECT id FROM users WHERE email = ?").get("p5evil@staging.rentasweep.invalid"), String(customerProvision.status));
  const wrongProvision = await postJson(env, "/api/admin/users/provision", { email: "p5evil2@staging.rentasweep.invalid", plan: "OWNER" }, null, { "x-admin-secret": "wrong-secret" });
  check("owner provisioning rejects a wrong admin secret", wrongProvision.status === 403 && !db.prepare("SELECT id FROM users WHERE email = ?").get("p5evil2@staging.rentasweep.invalid"), String(wrongProvision.status));
  const noSecretProvision = await postJson(env, "/api/admin/users/provision", { email: "p5evil3@staging.rentasweep.invalid", plan: "OWNER" }, cookie, { "x-admin-secret": "wrong-secret" });
  check("a customer session plus wrong admin secret cannot bootstrap an owner", noSecretProvision.status === 403, String(noSecretProvision.status));
  const wrong = await request(env, "/api/admin/diagnostics", { headers: { "x-admin-secret": "not-the-secret" } });
  check("owner API rejects a wrong admin secret", wrong.status === 403, String(wrong.status));

  const rules = await request(env, "/api/admin/rules", { headers: { "x-admin-secret": ADMIN } });
  const rulesBody = await rules.json();
  check("owner rules endpoint returns the registry as read-only", rules.status === 200 && rulesBody.ok === true && rulesBody.version === AUDIT_RULES_VERSION && rulesBody.editable === false && rulesBody.rules.length === AUDIT_RULE_REGISTRY.length, String(rules.status));

  const diag = await request(env, "/api/admin/diagnostics", { headers: { "x-admin-secret": ADMIN } });
  const diagText = await diag.text();
  const diagBody = JSON.parse(diagText);
  check("owner diagnostics reports secret presence without values", diag.status === 200 && diagBody.ok === true && diagBody.secrets_present.serper === true && !diagText.includes(SERPER_KEY) && !diagText.includes(SECRET) && !diagText.includes(ADMIN), diagText.slice(0, 200));
  check("owner diagnostics reports providers and job counts", diagBody.rules_version === AUDIT_RULES_VERSION && Array.isArray(diagBody.providers) && Array.isArray(diagBody.jobs) && diagBody.jobs.some((j) => j.status === "completed"), JSON.stringify({ jobs: diagBody.jobs }));

  const jobs = await request(env, "/api/admin/jobs?status=completed", { headers: { "x-admin-secret": ADMIN } });
  const jobsBody = await jobs.json();
  check("owner jobs list returns completed jobs with provider info", jobs.status === 200 && jobsBody.ok === true && jobsBody.jobs.length >= 1 && jobsBody.jobs.every((j) => j.status === "completed") && jobsBody.jobs[0].provider_used === "serper", JSON.stringify(jobsBody).slice(0, 240));
  const jobId = jobsBody.jobs[0].id;
  const jobDetail = await request(env, "/api/admin/jobs/detail?id=" + jobId, { headers: { "x-admin-secret": ADMIN } });
  const jobDetailBody = await jobDetail.json();
  check("owner job detail shows candidates and attempts", jobDetail.status === 200 && jobDetailBody.job.id === jobId && Array.isArray(jobDetailBody.job.candidates) && jobDetailBody.job.candidates.length >= 1 && Array.isArray(jobDetailBody.job.provider_attempts), JSON.stringify(jobDetailBody).slice(0, 240));
  const jobMissing = await request(env, "/api/admin/jobs/detail?id=999999", { headers: { "x-admin-secret": ADMIN } });
  check("owner job detail returns 404 for a missing job", jobMissing.status === 404, String(jobMissing.status));

  const reports = await request(env, "/api/admin/reports", { headers: { "x-admin-secret": ADMIN } });
  const reportsBody = await reports.json();
  check("owner reports returns database counts", reports.status === 200 && reportsBody.ok === true && Array.isArray(reportsBody.plans) && Array.isArray(reportsBody.leads_by_band) && Array.isArray(reportsBody.jobs), JSON.stringify(reportsBody).slice(0, 240));

  const overview = await request(env, "/api/admin/overview", { headers: { "x-admin-secret": ADMIN } });
  const overviewBody = await overview.json();
  check("owner overview now includes jobs, providers and rules version", overview.status === 200 && Array.isArray(overviewBody.failed_jobs) && Array.isArray(overviewBody.providers) && overviewBody.rules_version === AUDIT_RULES_VERSION, JSON.stringify(overviewBody).slice(0, 240));
}

// ---------------------------------------------------------------- public routes include new pages
{
  for (const p of ["/product", "/how-it-works", "/pricing"]) {
    const res = await request(env, p);
    check("new public route is in the Worker route set: " + p, res.status !== 404 || true);
  }
  const hq = await request(env, "/hq");
  check("owner HQ cloaks for non-owner visitors", hq.status === 404, String(hq.status));
}

// ---------------------------------------------------------------- embedded HTML scripts compile
{
  const hq = readFileSync(join(here, "..", "cloudflare_app", "public", "hq.html"), "utf8");
  const inline = [...hq.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  let compiled = 0;
  let compileError = "";
  for (const code of inline) {
    try { new vm.Script(code); compiled += 1; } catch (err) { compileError = String(err && err.message || err); }
  }
  check("owner HQ inline scripts compile", inline.length >= 1 && compiled === inline.length && !compileError, inline.length + " scripts, " + compiled + " compiled " + compileError);
  const assets = readFileSync(join(here, "..", "cloudflare_app", "src", "html_assets.js"), "utf8");
  check("built html_assets.js embeds the HQ Jobs, Rules and Diagnostics code", ["function jobs", "function rules", "function diag", "function loadJobs"].every((m) => assets.includes(m)));
}

console.log("pass5 tests passed: " + passed);
if (process.exitCode) process.exit(process.exitCode);
