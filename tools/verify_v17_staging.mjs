// V1.7 staging integration check. Runs against a real staging Worker + D1
// deployment (or a local `wrangler dev` with local D1). Point it at staging
// only. It creates uniquely named test users, a test pack and a test lead, and
// deletes the non-owner test accounts and the test pack at the end.
//
//   STAGING_URL=https://staging.example ADMIN_SECRET=... SESSION_HMAC_SECRET=... \
//   node tools/verify_v17_staging.mjs [--out /tmp/v17_staging.json]
//
// Optional: STAGING_ORIGIN overrides the Origin header (defaults to STAGING_URL).
// Optional: STAGING_ALLOW_NONSTAGING=1 lets a staging Worker with a hostname
// that does not contain "staging" run. Never use that flag against production.
// No secrets are printed. Results are printed as JSON summary lines.

import { createHmac } from "node:crypto";
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
const outPath = outIndex >= 0 ? args[outIndex + 1] : "";
const BASE = String(process.env.STAGING_URL || "").replace(/\/$/, "");
const ORIGIN = String(process.env.STAGING_ORIGIN || BASE).replace(/\/$/, "");
const ADMIN = String(process.env.ADMIN_SECRET || "");
const SECRET = String(process.env.SESSION_HMAC_SECRET || "");
if (!BASE || !ADMIN || !SECRET) {
  console.error("Set STAGING_URL, ADMIN_SECRET and SESSION_HMAC_SECRET.");
  process.exit(2);
}
let host = "";
try { host = new URL(BASE).hostname.toLowerCase(); } catch (err) { host = ""; }
const allowNonStaging = String(process.env.STAGING_ALLOW_NONSTAGING || "").trim() === "1";
if (!(host.includes("staging") || host === "localhost" || host === "127.0.0.1" || allowNonStaging)) {
  console.error("Refusing run: URL host must contain staging or be localhost/127.0.0.1. Set STAGING_ALLOW_NONSTAGING=1 only for a known non-production staging Worker.");
  process.exit(2);
}

const stamp = Date.now().toString(36);
const results = [];
const cleanup = [];
let failed = 0;
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 300) });
  if (!ok) failed += 1;
  console.log((ok ? "ok " : "not ok ") + name + (detail && !ok ? " :: " + String(detail).slice(0, 300) : ""));
}
let ipSeq = 0;
function ip(prefix = "198.51.100.") {
  ipSeq += 1;
  return prefix + (1 + (ipSeq % 200));
}
const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
function canonical(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (typeof value === "object") return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}
function hmac(text) {
  return createHmac("sha256", SECRET).update(text).digest("hex");
}
async function req(path, options = {}) {
  const headers = { origin: ORIGIN, "cf-connecting-ip": ip(), ...(options.headers || {}) };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  const res = await fetch(BASE + path, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    redirect: "manual",
  });
  const text = await res.text();
  let body = {};
  try { body = JSON.parse(text); } catch (err) { body = { raw: text.slice(0, 200) }; }
  let cookie = "";
  try {
    const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [res.headers.get("set-cookie") || ""];
    const raw = list.find((x) => x && x.startsWith("rs_session="));
    if (raw) cookie = raw.split(";")[0];
  } catch (err) { cookie = ""; }
  return { status: res.status, body, text, cookie };
}
async function adminReq(action, options = {}) {
  return req("/api/admin/" + action, { ...options, headers: { "x-admin-secret": ADMIN, ...(options.headers || {}) } });
}
async function createUser(label, plan) {
  const email = label + "-" + stamp + "@staging.rentasweep.invalid";
  const prov = await adminReq("users/provision", { method: "POST", body: { email, plan } });
  const user = prov.body;
  if (prov.status !== 200 || !user.user_id) return { email, prov, cookie: "", userId: 0 };
  let cookie = "";
  if (user.code) {
    const verify = await req("/api/auth/verify", { method: "POST", body: { email, code: user.code } });
    cookie = verify.cookie || "";
  }
  return { email, userId: user.user_id, code: user.code, cookie, provStatus: prov.status, prov };
}

// ---------------------------------------------------------------- admin auth, HQ and schema
const owner = await createUser("v17owner", "OWNER");
check("admin provision returns a user id and sign-in code", owner.provStatus === 200 && owner.userId > 0 && Boolean(owner.code), JSON.stringify(owner.prov.body).slice(0, 160));
const ownerMe = await req("/api/auth/me", { cookie: owner.cookie });
check("session cookie verifies and /api/auth/me returns OWNER", ownerMe.status === 200 && ownerMe.body.plan === "OWNER" && Boolean(owner.cookie), JSON.stringify(ownerMe.body).slice(0, 160));
const noSecret = await req("/api/admin/config");
check("admin API rejects a request with no admin secret", noSecret.status === 401 || noSecret.status === 403, String(noSecret.status));
const hqOwner = await req("/hq", { cookie: owner.cookie });
check("HQ route loads for OWNER", hqOwner.status === 200 && hqOwner.text.includes("RentaSweep HQ"), String(hqOwner.status));
const probe = await createUser("v17probe", "PRO");
const hqProbe = await req("/hq", { cookie: probe.cookie });
check("HQ route is cloaked (404) for a signed-in PRO user", hqProbe.status === 404, String(hqProbe.status));
const cfgRes = await adminReq("config");
const cfg = cfgRes.body || {};
const schemaRow = (cfg.schema || []).find((row) => row.key === "FREE_MONTHLY_CAP");
check("config schema exposes type, default and allowed range", cfgRes.status === 200 && schemaRow && schemaRow.type === "integer" && schemaRow.default === 0 && Array.isArray(schemaRow.allowed) && schemaRow.allowed[0] === 0 && schemaRow.owner_approval === true, JSON.stringify(schemaRow));
const cfgBad = await adminReq("config", { method: "POST", body: { FREE_MONTHLY_CAP: "99999999" } });
check("config rejects an out-of-range integer and does not save it", cfgBad.status === 400 && cfgBad.body.code === "INVALID_INPUT" && /from 0 to 1000000/.test(cfgBad.body.error || ""), JSON.stringify(cfgBad.body).slice(0, 160));
const currentWindow = Number((cfg.config || {}).BURST_WINDOW_HOURS || 12);
const cfgSame = await adminReq("config", { method: "POST", body: { BURST_WINDOW_HOURS: String(currentWindow) } });
check("config accepts a valid value (saved unchanged window)", cfgSame.status === 200 && cfgSame.body.ok === true && Number((cfgSame.body.config || {}).BURST_WINDOW_HOURS) === currentWindow, JSON.stringify(cfgSame.body).slice(0, 160));

// ---------------------------------------------------------------- new admin views
for (const [action, keys] of [
  ["devices", ["devices", "counts"]],
  ["providers", ["providers", "checks"]],
  ["taxonomy", ["industries", "version"]],
  ["billing", ["prices", "payments", "requests"]],
  ["security?limit=20", ["events", "stats"]],
  ["data-ops/summary", ["counts", "cleanup", "retention"]],
]) {
  const res = await adminReq(action);
  const ok = res.status === 200 && keys.every((k) => res.body && res.body[k] !== undefined);
  check("admin " + action.split("?")[0] + " returns expected data", ok, "status " + res.status + " keys " + Object.keys(res.body || {}).slice(0, 8).join(","));
}
const provRes = await adminReq("providers");
const serper = ((provRes.body || {}).providers || []).find((p) => p.id === "serper");
check("providers keeps configured separate from verified", Boolean(serper) && serper.verified === false && Boolean(serper.check) && typeof serper.recent === "object", JSON.stringify(serper).slice(0, 200));
const taxonomy = (await adminReq("taxonomy")).body || {};
check("taxonomy exposes managed lifecycle, version, items and industries", taxonomy.lifecycle === "managed" && Array.isArray(taxonomy.industries) && taxonomy.industries.length > 0 && Array.isArray(taxonomy.items) && taxonomy.items.length > 0 && typeof taxonomy.version === "string", JSON.stringify({ version: taxonomy.version, lifecycle: taxonomy.lifecycle, items: (taxonomy.items || []).length, n: (taxonomy.industries || []).length }));

// ---------------------------------------------------------------- usage reconcile, adjust and audit
const pro = await createUser("v17pro", "PRO");
const leadBody = { business_name: "V17 Reconcile Co " + stamp, niche: "cafe", city: "Dhaka", country: "BD", phone: "+88017" + String(Date.now()).slice(-8) };
const addLead = await req("/api/leads/add-manual", { method: "POST", cookie: pro.cookie, body: leadBody });
check("manual lead is accepted and charged", addLead.status === 200 && addLead.body.charged === true, JSON.stringify(addLead.body).slice(0, 200));
const rec1 = await adminReq("usage?email=" + encodeURIComponent(pro.email));
const recUser1 = ((rec1.body || {}).users || [])[0] || {};
check("usage reconcile shows counter and ledger matched after a normal lead", rec1.status === 200 && recUser1.counter_monthly === 1 && recUser1.ledger_monthly === 1 && recUser1.matched === true, JSON.stringify(recUser1).slice(0, 220));
const requestId = "v17-staging-adjust-" + stamp;
const adj = await adminReq("usage/adjust", { method: "POST", body: { email: pro.email, quantity: -1, reason: "v17 staging verification correction", request_id: requestId } });
const adjBody = adj.body || {};
check("usage adjust removes the charge and keeps reconciliation matched", adj.status === 200 && adjBody.duplicate === false && adjBody.reconciliation && adjBody.reconciliation.matched === true && adjBody.reconciliation.counter_monthly === 0, JSON.stringify(adjBody).slice(0, 240));
const adjAgain = await adminReq("usage/adjust", { method: "POST", body: { email: pro.email, quantity: -1, reason: "v17 staging verification correction", request_id: requestId } });
check("usage adjust is idempotent for the same request_id", adjAgain.status === 200 && adjAgain.body.duplicate === true && adjAgain.body.reconciliation && adjAgain.body.reconciliation.counter_monthly === 0, JSON.stringify(adjAgain.body).slice(0, 200));
const secAdj = await adminReq("security?kind=admin_usage_adjust&limit=10");
check("usage adjust writes an admin audit event", secAdj.status === 200 && (secAdj.body.events || []).some((e) => String(e.detail || "").includes(pro.email) || String(e.meta_json || "").includes(requestId)), JSON.stringify((secAdj.body.events || []).slice(0, 1)).slice(0, 200));

// ---------------------------------------------------------------- pack draft, validation, activate, archive, delete
const packSlug = "v17_" + stamp;
const badPack = await adminReq("packs", { method: "POST", body: { packs: [{ slug: "Bad Slug!", name: "", country: "", zones: [{ name: "", coords: "nonsense" }] }] } });
check("pack upload rejects invalid packs", badPack.status === 400 && badPack.body.code === "INVALID_INPUT" && Array.isArray(badPack.body.details), JSON.stringify(badPack.body).slice(0, 200));
const goodPack = await adminReq("packs", { method: "POST", body: { packs: [{ slug: packSlug, name: "V17 Staging Check", country: "United States", country_code: "+1", zones: [{ name: "V17 Zone", coords: "@40.7128,-74.0060,15z" }] }] } });
check("pack upload saves a valid pack as draft", goodPack.status === 200 && goodPack.body.status === "draft" && goodPack.body.packs === 1, JSON.stringify(goodPack.body).slice(0, 160));
const packsList = await adminReq("packs");
const draftPack = ((packsList.body || {}).packs || []).find((p) => p.slug === packSlug);
check("pack list shows draft status and coverage state", Boolean(draftPack) && draftPack.status === "draft" && draftPack.coverage_state === "geography_imported", JSON.stringify(draftPack));
const activate = await adminReq("packs/activate", { method: "POST", body: { slug: packSlug } });
check("pack activation moves draft to active", activate.status === 200 && activate.body.status === "active", JSON.stringify(activate.body).slice(0, 160));
const archive = await adminReq("packs/archive", { method: "POST", body: { slug: packSlug, reason: "v17 staging check cleanup" } });
check("test pack archive succeeds with a reason", archive.status === 200 && archive.body.status === "archived", JSON.stringify(archive.body).slice(0, 160));
const delBlank = await adminReq("packs/delete", { method: "POST", body: { slug: packSlug } });
check("permanent pack delete requires confirm_slug", delBlank.status === 400 && delBlank.body.code === "CONFIRM_REQUIRED", JSON.stringify(delBlank.body).slice(0, 160));
const delPack = await adminReq("packs/delete", { method: "POST", body: { slug: packSlug, confirm_slug: packSlug } });
cleanup.push({ item: "pack " + packSlug, ok: delPack.status === 200 && delPack.body.deleted === 1 });
check("test pack is permanently deleted with typed confirmation", delPack.status === 200 && delPack.body.deleted === 1, JSON.stringify(delPack.body).slice(0, 160));

// ---------------------------------------------------------------- plan mismatch guard against active packs
// Create two clearly named guard packs so the check does not depend on whether
// the staging database already holds production pack data.
const guardGb = "v17_gb_" + stamp;
const guardUs = "v17_us_" + stamp;
const guardUp = await adminReq("packs", { method: "POST", body: { packs: [
  { slug: guardGb, name: "V17 Guard United Kingdom", country: "United Kingdom", country_code: "+44", zones: [{ name: "V17 London", coords: "@51.5072,-0.1276,15z" }] },
  { slug: guardUs, name: "V17 Guard United States", country: "United States", country_code: "+1", zones: [{ name: "V17 New York", coords: "@40.7128,-74.0060,15z" }] },
] } });
const guardGbAct = await adminReq("packs/activate", { method: "POST", body: { slug: guardGb } });
const guardUsAct = await adminReq("packs/activate", { method: "POST", body: { slug: guardUs } });
check("temporary GB and US guard packs are active", guardUp.status === 200 && guardGbAct.status === 200 && guardUsAct.status === 200, JSON.stringify({ up: guardUp.status, gb: guardGbAct.status, us: guardUsAct.status }));
const planGood = { countries: ["United Kingdom"], locations: [{ raw_input: "V17 London", country_code: "GB" }], niches: ["dentist"], target: { scope: "job_total_unique", value: 5 } };
const goodPlan = await req("/api/discovery/plan", { method: "POST", cookie: pro.cookie, body: planGood });
check("plan preview accepts London under United Kingdom when the GB pack lists it", goodPlan.status === 200 && goodPlan.body.ok === true, "status " + goodPlan.status + " code " + (goodPlan.body.code || "") + " message " + (goodPlan.body.message || ""));
const crossPlan = await req("/api/discovery/plan", { method: "POST", cookie: pro.cookie, body: { ...planGood, locations: [{ raw_input: "V17 New York", country_code: "GB" }] } });
check("plan preview rejects New York under United Kingdom with LOCATION_COUNTRY_MISMATCH", crossPlan.status === 400 && crossPlan.body.code === "LOCATION_COUNTRY_MISMATCH" && /country pack/i.test(crossPlan.body.message || ""), "status " + crossPlan.status + " code " + (crossPlan.body.code || "") + " message " + (crossPlan.body.message || ""));
for (const slug of [guardGb, guardUs]) {
  await adminReq("packs/archive", { method: "POST", body: { slug, reason: "v17 staging guard pack cleanup" } });
  const gone = await adminReq("packs/delete", { method: "POST", body: { slug, confirm_slug: slug } });
  cleanup.push({ item: "guard pack " + slug, ok: gone.status === 200 && gone.body.deleted === 1 });
}

// ---------------------------------------------------------------- signed discovery job reads
const signed = { email: pro.email, limit: "5", timestamp: nowIso(), nonce: "v17-staging-jobs-" + stamp };
signed.signature = hmac(canonical(signed));
const qs = new URLSearchParams(signed).toString();
const jobsSigned = await req("/api/discovery/jobs?" + qs);
check("signed query lists discovery jobs for the account", jobsSigned.status === 200 && Array.isArray(jobsSigned.body.jobs), "status " + jobsSigned.status + " code " + (jobsSigned.body.code || ""));
const jobsReplay = await req("/api/discovery/jobs?" + qs);
check("replayed signed job list is rejected", jobsReplay.status === 401, String(jobsReplay.status));
const jobsUnsigned = await req("/api/discovery/jobs");
check("unsigned job list without a session is rejected", jobsUnsigned.status === 401, String(jobsUnsigned.status));

// ---------------------------------------------------------------- signed legacy consume_quota
const leg = await createUser("v17consume", "FREE");
const legBody = { action: "consume_quota", email: leg.email, license_key: "", device_id: "v17-staging-device", timestamp: nowIso(), nonce: "v17-staging-legacy-" + stamp, request_id: "v17-staging-legacy-req-" + stamp, leads_used: 1, sweeps_today: 1 };
legBody.signature = hmac(canonical(legBody));
const legBad = await req("/", { method: "POST", body: { ...legBody, signature: "0".repeat(64) } });
check("invalid legacy consume signature is rejected", legBad.status === 401 && /signature rejected/.test(legBad.body.error || ""), "status " + legBad.status + " error " + (legBad.body.error || ""));
const legOk = await req("/", { method: "POST", body: legBody });
check("signed legacy consume_quota is accepted and charged", legOk.status === 200 && legOk.body.charged === 1, "status " + legOk.status + " body " + JSON.stringify(legOk.body).slice(0, 160));
const legReplay = await req("/", { method: "POST", body: legBody });
check("replayed signed legacy consume does not charge again", legReplay.status === 200 && legReplay.body.charged === 0, "status " + legReplay.status + " body " + JSON.stringify(legReplay.body).slice(0, 160));
const legUnsigned = await req("/", { method: "POST", body: { action: "consume_quota", email: leg.email, device_id: "v17-staging-device", leads_used: 1, request_id: "v17-unsigned-" + stamp } });
const enforcement = legUnsigned.status === 401 && legUnsigned.body.code === "SIGNATURE_REQUIRED"
  ? "on"
  : legUnsigned.status === 200 && legUnsigned.body.ok === true && legUnsigned.body.charged === 1
    ? "off"
    : "unexpected";
check("unsigned legacy consume behaviour is recorded (strict rejects, relaxed accepts and charges)", enforcement !== "unexpected", "status " + legUnsigned.status + " enforcement " + enforcement + " code " + (legUnsigned.body.code || ""));
console.log("info ENFORCE_LEGACY_CONSUME_SIGNATURE is " + (enforcement === "on" ? "on: unsigned legacy calls are rejected with 401 SIGNATURE_REQUIRED" : "off: unsigned legacy calls are still accepted for backward compatibility; set the variable to true after CLI fleet upgrade"));

// ---------------------------------------------------------------- data operations export and delete
const victim = await createUser("v17victim", "FREE");
await req("/api/leads/add-manual", { method: "POST", cookie: victim.cookie, body: { business_name: "V17 Victim Lead " + stamp, niche: "cafe", city: "Dhaka", country: "BD", phone: "+88018" + String(Date.now()).slice(-8) } });
const exp = await adminReq("data-ops/export-user", { method: "POST", body: { email: victim.email } });
const bundle = (exp.body || {}).bundle || {};
check("export-user returns active rows without api_key_hash", exp.status === 200 && bundle.user && bundle.user.email === victim.email && !Object.prototype.hasOwnProperty.call(bundle.user, "api_key_hash") && Array.isArray(bundle.leads) && bundle.leads.length >= 1, "status " + exp.status + " keys " + Object.keys(bundle).slice(0, 8).join(","));
const delMismatch = await adminReq("data-ops/delete-user", { method: "POST", body: { email: victim.email, confirm_email: "wrong@staging.rentasweep.invalid", reason: "v17 staging check" } });
check("delete-user requires a matching confirm_email", delMismatch.status === 400 && delMismatch.body.code === "CONFIRM_REQUIRED", String(delMismatch.status));
const delUser = await adminReq("data-ops/delete-user", { method: "POST", body: { email: victim.email, confirm_email: victim.email, reason: "v17 staging check cleanup" } });
check("delete-user removes the account and its active rows", delUser.status === 200 && delUser.body.removed && delUser.body.removed.users === 1 && delUser.body.removed.leads >= 1, "status " + delUser.status + " removed " + JSON.stringify((delUser.body || {}).removed).slice(0, 160));
const expGone = await adminReq("data-ops/export-user", { method: "POST", body: { email: victim.email } });
check("export after deletion returns 404", expGone.status === 404, String(expGone.status));

// ---------------------------------------------------------------- public legal routes and diagnostics
const refund = await req("/refund");
const cookiesPage = await req("/cookies");
const sitemap = await req("/sitemap.xml");
check("public /refund and /cookies routes serve the site shell", refund.status === 200 && cookiesPage.status === 200 && refund.text.includes("/assets/"), "refund " + refund.status + " cookies " + cookiesPage.status);
check("sitemap lists /refund and /cookies", sitemap.status === 200 && sitemap.text.includes("/refund</loc>") && sitemap.text.includes("/cookies</loc>"), "status " + sitemap.status);
const diag = await adminReq("diagnostics");
const diagChecks = (diag.body || {}).checks || {};
check("diagnostics reports configured vs verified without secrets", diag.status === 200 && Boolean(diagChecks.email) && Boolean(diagChecks.serper) && !JSON.stringify(diag.body).includes(ADMIN) && !JSON.stringify(diag.body).includes(SECRET), "status " + diag.status + " email configured " + Boolean(diagChecks.email && diagChecks.email.configured));

// ---------------------------------------------------------------- cleanup non-owner test accounts
for (const item of [probe, pro, leg]) {
  if (!item.userId || item.email === owner.email) continue;
  const del = await adminReq("data-ops/delete-user", { method: "POST", body: { email: item.email, confirm_email: item.email, reason: "v17 staging verification cleanup" } });
  cleanup.push({ item: "user " + item.email, ok: del.status === 200 });
}
for (const item of cleanup) console.log((item.ok ? "ok " : "warn ") + "cleanup " + item.item);

const summary = { passed: results.filter((r) => r.ok).length, failed, total: results.length };
console.log("\nSUMMARY " + JSON.stringify({ ...summary, cleanup_ok: cleanup.every((c) => c.ok) }));
if (outPath) writeFileSync(outPath, JSON.stringify({ tool: "verify_v17_staging", generated_at: new Date().toISOString(), staging_url: BASE, summary, cleanup, results }, null, 2) + "\n", "utf8");
if (failed > 0) process.exitCode = 1;
