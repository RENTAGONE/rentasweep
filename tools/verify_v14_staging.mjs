// V1.4 staging integration check. Runs against a real Worker + D1 deployment
// (or a local `wrangler dev` with local D1). It creates its own test users and
// data with unique suffixes, so point it at staging only.
//
//   STAGING_URL=http://127.0.0.1:8790 \
//   ADMIN_SECRET=... SESSION_HMAC_SECRET=... \
//   node tools/verify_v14_staging.mjs
//
// Optional: STAGING_ORIGIN overrides the Origin header (defaults to STAGING_URL).
// No secrets are printed. Results are printed as JSON summary lines.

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
  results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 300) });
  if (!ok) failed += 1;
  console.log((ok ? "ok " : "not ok ") + name + (detail && !ok ? " :: " + String(detail).slice(0, 300) : ""));
}
function ip(prefix = "198.51.100.") {
  return prefix + (1 + Math.floor(Math.random() * 200));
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
function sessionCookie(userId, tokenVersion = 1) {
  const sig = createHmac("sha256", SECRET).update(userId + ":" + tokenVersion).digest("hex");
  return "rs_session=" + userId + "." + sig;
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
  if (!cookie) cookie = sessionCookie(user.user_id, 1);
  return { email, userId: user.user_id, code: user.code, magic: user.magic_url, cookie, provStatus: prov.status, prov };
}

// ---------------------------------------------------------------- migrations / auth
const owner = await createUser("v14owner", "OWNER");
check("admin provision returns a user id and sign-in code", owner.provStatus === 200 && owner.userId > 0 && Boolean(owner.code), JSON.stringify(owner.prov.body));
const ownerMe = await req("/api/auth/me", { cookie: owner.cookie });
check("session cookie verifies and /api/auth/me returns the OWNER plan", ownerMe.status === 200 && ownerMe.body.plan === "OWNER", JSON.stringify(ownerMe.body).slice(0, 200));
if (!ownerMe.body.ok && owner.code) {
  const verify = await req("/api/auth/verify", { method: "POST", body: { email: owner.email, code: owner.code } });
  check("OTP verify sets a session cookie on the real Worker", verify.status === 200 && Boolean(verify.cookie), "status " + verify.status);
}
const noAuth = await req("/api/usage");
check("unauthenticated usage read is rejected", noAuth.status === 401, String(noAuth.status));

// ---------------------------------------------------------------- HQ permissions and cloaking
const hqNoSecret = await req("/api/admin/config");
check("admin API rejects a request with no admin secret", hqNoSecret.status === 403, String(hqNoSecret.status));
const hqCfg = await adminReq("config");
check("admin API accepts the admin secret and returns config", hqCfg.status === 200 && Boolean(hqCfg.body.config), String(hqCfg.status));
const hqProbe = await createUser("v14probe", "PRO");
const hqAsPro = await req("/hq", { cookie: hqProbe.cookie });
check("HQ route is cloaked (404) for a signed-in PRO user", hqAsPro.status === 404, String(hqAsPro.status));
const hqAsOwner = await req("/hq", { cookie: owner.cookie });
check("HQ route loads for an OWNER account", hqAsOwner.status === 200 && hqAsOwner.text.includes("RentaSweep HQ"), String(hqAsOwner.status));
const diag = await adminReq("diagnostics");
const diagChecks = (diag.body && diag.body.checks) || {};
check("diagnostics reports configured vs verified checks", diag.status === 200 && Boolean(diagChecks.database) && diagChecks.database.verified === true, JSON.stringify(diagChecks).slice(0, 200));
check("diagnostics never returns secret values", !JSON.stringify(diag.body).includes(ADMIN) && !JSON.stringify(diag.body).includes(SECRET), "secret leaked");

// ---------------------------------------------------------------- usage accounting, dedupe, DNC
const pro = await createUser("v14pro", "PRO");
const usage0 = await req("/api/usage", { cookie: pro.cookie });
check("PRO usage starts at 0 of 1500", usage0.status === 200 && usage0.body.usage.monthly_limit === 1500 && usage0.body.usage.monthly_used === 0, JSON.stringify(usage0.body).slice(0, 200));
const dncAdd = await req("/api/dnc", { method: "POST", cookie: pro.cookie, body: { domain: "dnc-live-" + stamp + ".example", reason: "v1.4 staging check" } });
const dncDomain = "dnc-live-" + stamp + ".example";
const dncAdd2 = dncAdd.status === 200 ? dncAdd : await req("/api/dnc", { method: "POST", cookie: pro.cookie, body: { domain: dncDomain, reason: "v1.4 staging check" } });
check("DNC entry can be added", dncAdd2.status === 200 && dncAdd2.body.ok === true, JSON.stringify(dncAdd2.body));
const dncLead = await req("/api/leads/add-manual", { method: "POST", cookie: pro.cookie, body: { url: "https://dnc-live-" + stamp + ".example", business_name: "DNC Live Co" } });
check("add-manual refuses a DNC domain with DNC_SUPPRESSED", dncLead.status === 409 && dncLead.body.code === "DNC_SUPPRESSED", JSON.stringify(dncLead.body).slice(0, 160));
const usageAfterDnc = await req("/api/usage", { cookie: pro.cookie });
check("DNC refusal does not charge usage", usageAfterDnc.body.usage.monthly_used === 0, JSON.stringify(usageAfterDnc.body.usage));
const leadBody = { business_name: "Wrangler Verify Cafe " + stamp, niche: "cafe", city: "Dhaka", country: "BD", phone: "+88017" + String(Date.now()).slice(-8) };
const add1 = await req("/api/leads/add-manual", { method: "POST", cookie: pro.cookie, body: leadBody });
check("first unique manual lead is accepted and charged", add1.status === 200 && add1.body.dup !== true && add1.body.duplicate !== true && add1.body.charged === true, JSON.stringify(add1.body).slice(0, 200));
const add2 = await req("/api/leads/add-manual", { method: "POST", cookie: pro.cookie, body: leadBody });
check("duplicate manual lead is accepted without a second charge", add2.status === 200 && add2.body.duplicate === true && add2.body.charged === false, JSON.stringify(add2.body).slice(0, 200));
const usageAfterAdd = await req("/api/usage", { cookie: pro.cookie });
check("usage advanced exactly once after add plus duplicate", usageAfterAdd.status === 200 && usageAfterAdd.body.usage.monthly_used === 1, JSON.stringify(usageAfterAdd.body.usage));

// ---------------------------------------------------------------- tenant isolation
const proB = await createUser("v14prob", "PRO");
const bAddDnc = await req("/api/leads/add-manual", { method: "POST", cookie: proB.cookie, body: { url: "https://dnc-live-" + stamp + ".example", business_name: "B Tenant Co" } });
check("another tenant is not blocked by the first tenant's DNC entry", bAddDnc.status === 200, JSON.stringify(bAddDnc.body).slice(0, 160));
const bLeads = await req("/api/leads?limit=50", { cookie: proB.cookie });
const bList = (bLeads.body.leads || []).map((l) => l.business_name);
check("second tenant cannot list the first tenant's lead", bLeads.status === 200 && !bList.includes(leadBody.business_name), JSON.stringify(bList).slice(0, 200));
const bExport = await req("/api/leads/export?format=json", { cookie: proB.cookie });
check("second tenant export does not include the first tenant's lead", bExport.status === 200 && !bExport.text.includes(leadBody.business_name), "status " + bExport.status);
const aLeads = await req("/api/leads?limit=50", { cookie: pro.cookie });
const aLeadId = (aLeads.body.leads || []).find((l) => l.business_name === leadBody.business_name)?.id;
if (aLeadId) {
  const crossLead = await req("/api/leads/" + aLeadId, { cookie: proB.cookie });
  check("second tenant cannot read the first tenant's lead by id", crossLead.status === 404 || crossLead.status === 403, String(crossLead.status));
}

// ---------------------------------------------------------------- device pairing and rate buckets
const pairingIp = "203.0.113.210";
const start1 = await req("/api/auth/device/start", { method: "POST", headers: { "cf-connecting-ip": pairingIp }, body: { device_id: "wr-device-" + stamp, device_name: "wrangler-cli" } });
check("device pairing start returns a device code and user code", start1.status === 200 && Boolean(start1.body.device_code) && /^RS-\d{4}$/.test(String(start1.body.user_code || "")), JSON.stringify(start1.body).slice(0, 160));
const pollPending = await req("/api/auth/device/poll", { method: "POST", headers: { "cf-connecting-ip": pairingIp }, body: { device_code: start1.body.device_code } });
check("device poll before approval reports pending", pollPending.status === 200 && pollPending.body.status === "pending", JSON.stringify(pollPending.body));
const approve = await req("/api/auth/device/approve", { method: "POST", cookie: pro.cookie, headers: { "cf-connecting-ip": pairingIp }, body: { user_code: start1.body.user_code } });
check("signed-in user can approve a device code", approve.status === 200 && approve.body.approved === true, JSON.stringify(approve.body).slice(0, 160));
const pollApproved = await req("/api/auth/device/poll", { method: "POST", headers: { "cf-connecting-ip": pairingIp }, body: { device_code: start1.body.device_code } });
check("device poll after approval returns a device token", pollApproved.status === 200 && pollApproved.body.status === "approved" && Boolean(pollApproved.body.device_token), JSON.stringify(pollApproved.body).slice(0, 160));
let lastStart = 0;
for (let i = 0; i < 11; i += 1) {
  const r = await req("/api/auth/device/start", { method: "POST", headers: { "cf-connecting-ip": pairingIp }, body: { device_id: "wr-flood-" + stamp + "-" + i } });
  lastStart = r.status;
}
check("device start is rate limited after its own bucket fills", lastStart === 429, String(lastStart));
let pollOk = 0;
for (let i = 0; i < 5; i += 1) {
  const r = await req("/api/auth/device/poll", { method: "POST", headers: { "cf-connecting-ip": pairingIp }, body: { device_code: "missing-" + stamp } });
  if (r.status !== 429) pollOk += 1;
}
check("device poll is not blocked by the device start bucket", pollOk === 5, String(pollOk));

// ---------------------------------------------------------------- discovery plan, jobs, failures
const planBody = {
  countries: ["GB", "US"],
  locations: [{ raw_input: "London", country_code: "GB" }, { raw_input: "New York", country_code: "US" }],
  niches: ["dentist", "dental clinic"],
  search: { mode: "expanded" },
  target: { scope: "per_location_niche", value: 2 },
};
const planRes = await req("/api/discovery/plan", { method: "POST", cookie: pro.cookie, body: planBody });
const ts = planRes.body.target_summary || {};
check("multi-dimension plan preview returns 4 partitions and ceiling 8", planRes.status === 200 && ts.partitions === 4 && ts.max_intended === 8, JSON.stringify(ts));
const badCountry = await req("/api/discovery/plan", { method: "POST", cookie: pro.cookie, body: { ...planBody, countries: ["Atlantis"] } });
check("unknown country is rejected", badCountry.status === 400 || badCountry.status === 422, String(badCountry.status));
const mismatch = await req("/api/discovery/plan", { method: "POST", cookie: pro.cookie, body: { ...planBody, locations: [{ raw_input: "New York", country_code: "US" }], countries: ["GB"] } });
check("location country mismatch is rejected or warned", mismatch.status === 400 || mismatch.status === 422 || (mismatch.body.errors || []).length > 0 || (mismatch.body.warnings || []).length > 0, JSON.stringify(mismatch.body).slice(0, 180));
const jobRun = await req("/api/discovery/jobs", {
  method: "POST", cookie: pro.cookie,
  body: { countries: ["BD"], locations: [{ raw_input: "Dhaka", country_code: "BD" }], niches: ["dentist"], search: { mode: "expanded", fetch_mode: "free" }, target: { scope: "job_total_unique", value: 2 } },
});
const runJob = jobRun.body.job || {};
check("discovery job runs synchronously and returns a terminal state", jobRun.status === 200 && ["completed", "partial", "failed", "empty"].includes(runJob.status), JSON.stringify({ status: jobRun.status, job: runJob.status, error: jobRun.body.error || runJob.error_summary }));
if (runJob.status === "failed") {
  check("failed discovery job reports provider failure honestly", /provider/i.test(String(runJob.error_summary || "")) && (runJob.candidates || []).length === 0, String(runJob.error_summary));
}
const jobsList = await req("/api/discovery/jobs?limit=10", { cookie: pro.cookie });
check("discovery job is persisted and listed for its owner", jobsList.status === 200 && (jobsList.body.jobs || []).some((j) => j.id === runJob.id), "job " + runJob.id);
const jobsListB = await req("/api/discovery/jobs?limit=10", { cookie: proB.cookie });
check("another tenant cannot see the discovery job in its list", jobsListB.status === 200 && !(jobsListB.body.jobs || []).some((j) => j.id === runJob.id), "leak");
if (runJob.id) {
  const jobDetailB = await req("/api/discovery/jobs/" + runJob.id, { cookie: proB.cookie });
  check("another tenant cannot read the discovery job by id", jobDetailB.status === 404 || jobDetailB.status === 403, String(jobDetailB.status));
}

// ---------------------------------------------------------------- packs archive, restore, delete guard
const packBody = { packs: [{ slug: "wr_" + stamp, name: "Wrangler Staging", country: "United States", country_code: "+1", currency: "USD", dial_code: "+1", zones: [{ number: 1, name: "Zone One", tier: "Tier-1", coords: "@0,0,12z" }] }] };
const packSlug = "wr_" + stamp;
const packUp = await adminReq("packs", { method: "POST", body: packBody });
check("admin can upload a country pack", packUp.status === 200, JSON.stringify(packUp.body).slice(0, 160));
const impact = await adminReq("packs/impact?slug=" + packSlug);
check("pack impact is reported before archive", impact.status === 200 && Boolean(impact.body.impact), JSON.stringify(impact.body).slice(0, 160));
const archBlank = await adminReq("packs/archive", { method: "POST", body: { slug: packSlug, reason: "" } });
check("archive rejects an empty reason", archBlank.status === 400, String(archBlank.status));
const arch = await adminReq("packs/archive", { method: "POST", body: { slug: packSlug, reason: "v1.4 staging check" } });
check("archive with a reason succeeds and is reversible", arch.status === 200 && arch.body.status === "archived" && arch.body.reversible === true, JSON.stringify(arch.body));
const restore = await adminReq("packs/restore", { method: "POST", body: { slug: packSlug } });
check("archived pack can be restored", restore.status === 200 && restore.body.status === "active", JSON.stringify(restore.body));
const delCleanup = await adminReq("packs/delete", { method: "POST", body: { slug: packSlug, confirm_slug: packSlug } });
check("test pack can be permanently deleted with confirm_slug", delCleanup.status === 200 && delCleanup.body.deleted === 1, JSON.stringify(delCleanup.body));
const delNo = await adminReq("packs/delete", { method: "POST", body: { slug: packSlug } });
check("permanent delete requires confirm_slug", delNo.status === 400 && delNo.body.code === "CONFIRM_REQUIRED", JSON.stringify(delNo.body));

// ---------------------------------------------------------------- summary
console.log("\nSUMMARY " + JSON.stringify({ passed: results.filter((r) => r.ok).length, failed, total: results.length }));
if (failed > 0) process.exitCode = 1;
