// V1.7 regression suite: runtime config validation, usage reconciliation and
// audited adjustments, devices/providers/taxonomy/billing/security/data-ops
// admin endpoints, draft pack review and activation, sign-in email failure
// handling, signed discovery job reads and signed legacy consume_quota.
//
//   node tests/test_v17.mjs
//
// Uses the real worker.js with the in-memory SQLite D1 shim. All provider,
// email and website fetches are mocked: no network.

import { createHash } from "node:crypto";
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
const SECRET = "v17-session-secret";
const ADMIN = "v17-admin-secret";
const env = {
  DB: makeD1(db),
  SESSION_HMAC_SECRET: SECRET,
  ADMIN_SECRET: ADMIN,
  PUBLIC_ORIGIN: HOST,
  SERPER_API_KEY: "v17-serper-key",
  SERPAPI_API_KEY: "v17-serpapi-key",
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
const adminHeaders = { "x-admin-secret": ADMIN };
const adminGet = (path) => request(path, { headers: adminHeaders });
const adminPost = (path, body) => post(path, body, null, adminHeaders);
function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}
async function runWithFetch(mockFetch, fn) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try { return await fn(); } finally { globalThis.fetch = realFetch; }
}
const today = new Date().toISOString().slice(0, 10);
const month = new Date().toISOString().slice(0, 7);
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

// ---------------------------------------------------------------- config schema + range validation
{
  const cfgRes = await adminGet("/api/admin/config");
  const cfg = await cfgRes.json();
  const schemaRow = (cfg.schema || []).find((row) => row.key === "FREE_MONTHLY_CAP");
  check("config GET returns schema metadata for runtime keys", cfgRes.status === 200 && schemaRow && schemaRow.type === "integer" && schemaRow.default === 0 && Array.isArray(schemaRow.allowed) && schemaRow.allowed[0] === 0 && schemaRow.owner_approval === true && schemaRow.category, JSON.stringify(schemaRow));
  const tooHigh = await adminPost("/api/admin/config", { FREE_MONTHLY_CAP: "99999999" });
  const tooHighBody = await tooHigh.json();
  check("config POST rejects an out-of-range integer with the allowed range", tooHigh.status === 400 && tooHighBody.code === "INVALID_INPUT" && /from 0 to 1000000/.test(tooHighBody.error), JSON.stringify(tooHighBody));
  const negative = await adminPost("/api/admin/config", { FREE_MONTHLY_CAP: "-1" });
  check("config POST rejects a negative cap", negative.status === 400, String(negative.status));
  const badType = await adminPost("/api/admin/config", { FREE_MONTHLY_CAP: "abc" });
  check("config POST rejects a non-integer string", badType.status === 400, String(badType.status));
  const afterBad = await (await adminGet("/api/admin/config")).json();
  check("rejected config values are not saved", afterBad.config.FREE_MONTHLY_CAP === 0 && !Object.prototype.hasOwnProperty.call(afterBad.overrides || {}, "FREE_MONTHLY_CAP"), JSON.stringify(afterBad.overrides));
  const good = await adminPost("/api/admin/config", { BURST_WINDOW_HOURS: "24" });
  const goodBody = await good.json();
  const afterGood = await (await adminGet("/api/admin/config")).json();
  check("valid config value is saved and shown in overrides", good.status === 200 && goodBody.ok === true && afterGood.config.BURST_WINDOW_HOURS === 24 && afterGood.overrides.BURST_WINDOW_HOURS === 24, JSON.stringify({ goodBody, overrides: afterGood.overrides }));
  const reset = await adminPost("/api/admin/config", { BURST_WINDOW_HOURS: "12" });
  check("config can be reset to the default window", reset.status === 200 && (await reset.json()).ok === true, String(reset.status));
  const noAuth = await post("/api/admin/config", { FREE_MONTHLY_CAP: "5" }, null);
  check("admin config rejects a request without admin auth", noAuth.status === 401 || noAuth.status === 403, String(noAuth.status));
}

// ---------------------------------------------------------------- usage reconciliation + audited adjust
{
  const usageUser = addUser("v17-usage@staging.rentasweep.invalid", "FREE");
  db.prepare("INSERT INTO usage_ledger (user_id, event_type, meter, quantity, idempotency_key, meta_json, created_at) VALUES (?, 'lead_accept', 'accepted_unique_leads', 2, 'v17-usage-ledger-1', '{}', ?)").run(usageUser.id, stamp());
  db.prepare("UPDATE users SET daily_used = 5, monthly_used = 5, daily_reset_at = ?, monthly_reset_at = ? WHERE id = ?").run(today, month, usageUser.id);
  const recRes = await adminGet("/api/admin/usage?email=" + encodeURIComponent(usageUser.email));
  const rec = await recRes.json();
  const row = rec.users && rec.users[0];
  check("usage reconcile reports counter vs ledger drift for one user", recRes.status === 200 && rec.ledger_available === true && rec.totals.mismatch === 1 && row && row.counter_monthly === 5 && row.ledger_monthly === 2 && row.delta_monthly === 3 && row.matched === false, JSON.stringify({ totals: rec.totals, row }));
  const filtered = await (await adminGet("/api/admin/usage?mismatch=1")).json();
  check("usage reconcile mismatch filter keeps only drifted users", filtered.users.length >= 1 && filtered.users.every((u) => u.matched === false) && filtered.users.some((u) => u.email === usageUser.email), JSON.stringify(filtered.users.map((u) => u.email)));
  const noReason = await adminPost("/api/admin/usage/adjust", { email: usageUser.email, quantity: -3 });
  check("usage adjust requires a reason", noReason.status === 400 && (await noReason.json()).code === "INVALID_INPUT", String(noReason.status));
  const zero = await adminPost("/api/admin/usage/adjust", { email: usageUser.email, quantity: 0, reason: "no change" });
  check("usage adjust rejects a zero quantity", zero.status === 400, String(zero.status));
  const missing = await adminPost("/api/admin/usage/adjust", { email: "nobody@staging.rentasweep.invalid", quantity: 1, reason: "test" });
  check("usage adjust returns 404 for an unknown account", missing.status === 404, String(missing.status));
  const adj = await adminPost("/api/admin/usage/adjust", { email: usageUser.email, quantity: -3, reason: "remove duplicate charge", request_id: "v17-adjust-1" });
  const adjBody = await adj.json();
  const userAfter = db.prepare("SELECT daily_used, monthly_used FROM users WHERE id = ?").get(usageUser.id);
  const ledgerRows = db.prepare("SELECT event_type, quantity, meta_json FROM usage_ledger WHERE user_id = ? ORDER BY id").all(usageUser.id);
  check("usage adjust writes one ledger row and moves both counters", adj.status === 200 && adjBody.duplicate === false && userAfter.daily_used === 2 && userAfter.monthly_used === 2 && ledgerRows.length === 2 && ledgerRows[1].event_type === "admin_adjustment" && ledgerRows[1].quantity === -3 && JSON.parse(ledgerRows[1].meta_json).reason === "remove duplicate charge", JSON.stringify({ adjBody: adjBody.changed, userAfter, ledgerRows }));
  check("usage adjust returns a matched reconciliation after the change", adjBody.reconciliation && adjBody.reconciliation.matched === true && adjBody.reconciliation.delta_monthly === 0, JSON.stringify(adjBody.reconciliation));
  const again = await adminPost("/api/admin/usage/adjust", { email: usageUser.email, quantity: -3, reason: "remove duplicate charge", request_id: "v17-adjust-1" });
  const againBody = await again.json();
  const userAgain = db.prepare("SELECT daily_used, monthly_used FROM users WHERE id = ?").get(usageUser.id);
  const ledgerCount = db.prepare("SELECT COUNT(*) AS c FROM usage_ledger WHERE user_id = ?").get(usageUser.id).c;
  check("usage adjust is idempotent for the same request_id", again.status === 200 && againBody.duplicate === true && userAgain.daily_used === 2 && userAgain.monthly_used === 2 && ledgerCount === 2, JSON.stringify({ againBody, userAgain, ledgerCount }));
  const auditEvent = db.prepare("SELECT kind, action, meta_json FROM events WHERE kind = 'admin_usage_adjust' ORDER BY id DESC LIMIT 1").get();
  const auditMeta = auditEvent ? JSON.parse(auditEvent.meta_json || "{}") : {};
  check("usage adjust writes an admin audit event with request metadata", auditEvent && auditEvent.action === "usage/adjust" && auditMeta.reason === "remove duplicate charge" && auditMeta.result === "ok" && auditMeta.before && auditMeta.after, JSON.stringify(auditEvent));

  // ------------------------------------------------------------ devices list + kick + audit events
  db.prepare("INSERT INTO devices (device_hash, device_id, user_id, device_name, last_seen_at) VALUES ('v17-device-hash-1', 'v17-device-1', ?, 'Owner Laptop', ?)").run(usageUser.id, stamp());
  const devRes = await adminGet("/api/admin/devices?q=usage");
  const devBody = await devRes.json();
  check("devices list returns joined account, device and counts", devRes.status === 200 && devBody.devices.some((d) => d.device_hash === "v17-device-hash-1" && d.email === usageUser.email && d.device_name === "Owner Laptop") && typeof devBody.counts.active === "number" && typeof devBody.counts.revoked === "number" && typeof devBody.counts.pending_device_codes === "number", JSON.stringify({ counts: devBody.counts, count: devBody.devices.length }));
  const kick = await adminPost("/api/admin/devices/kick", { device_hash: "v17-device-hash-1" });
  const kickBody = await kick.json();
  const kickedRow = db.prepare("SELECT revoked_at FROM devices WHERE device_hash = 'v17-device-hash-1'").get();
  const kickEvent = db.prepare("SELECT kind, action FROM events WHERE kind = 'admin_devices_kick' ORDER BY id DESC LIMIT 1").get();
  check("devices kick revokes the device and writes an audit event", kick.status === 200 && kickBody.revoked === 1 && Boolean(kickedRow.revoked_at) && kickEvent && kickEvent.action === "devices/kick", JSON.stringify({ kickBody, kickedRow, kickEvent }));

  const other = addUser("v17-admin-actions@staging.rentasweep.invalid", "FREE");
  db.prepare("INSERT INTO devices (device_hash, device_id, user_id, device_name, last_seen_at) VALUES ('v17-device-hash-2', 'v17-device-2', ?, 'Phone', ?)").run(other.id, stamp());
  const reset = await adminPost("/api/admin/devices/reset", { email: other.email });
  const resetBody = await reset.json();
  check("devices reset removes bound devices and logs the action", reset.status === 200 && resetBody.removed === 1 && db.prepare("SELECT COUNT(*) AS c FROM devices WHERE user_id = ?").get(other.id).c === 0 && db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'admin_devices_reset'").get().c >= 1, JSON.stringify(resetBody));
  const rotate = await adminPost("/api/admin/users/rotate-sessions", { email: other.email });
  check("rotate sessions increments token version and logs", rotate.status === 200 && db.prepare("SELECT token_version FROM users WHERE id = ?").get(other.id).token_version === 2 && db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'admin_users_rotate'").get().c >= 1, String(rotate.status));
  const mint = await adminPost("/api/admin/keys/mint", { email: other.email, plan: "PRO" });
  const mintBody = await mint.json();
  check("keys mint returns a key and logs without exposing it in audit detail", mint.status === 200 && /^RG7-/.test(mintBody.license_key || "") && db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'admin_keys_mint'").get().c >= 1 && db.prepare("SELECT detail FROM events WHERE kind = 'admin_keys_mint' ORDER BY id DESC LIMIT 1").get().detail.indexOf(mintBody.license_key) < 0, JSON.stringify({ status: mint.status, plan: mintBody.plan }));
  const revoke = await adminPost("/api/admin/keys/revoke", { email: other.email });
  check("keys revoke returns the account to FREE and logs", revoke.status === 200 && db.prepare("SELECT plan FROM users WHERE id = ?").get(other.id).plan === "FREE" && db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'admin_keys_revoke'").get().c >= 1, String(revoke.status));
  await adminPost("/api/admin/keys/mint", { email: other.email, plan: "PRO" });
  db.prepare("INSERT INTO devices (device_hash, device_id, user_id, device_name, last_seen_at) VALUES ('v17-device-hash-3', 'v17-device-3', ?, 'Tablet', ?)").run(other.id, stamp());
  const kickUserDevice = await adminPost("/api/admin/users/kick-device", { device_hash: "v17-device-hash-3" });
  check("users kick-device deletes the device and logs", kickUserDevice.status === 200 && db.prepare("SELECT COUNT(*) AS c FROM devices WHERE device_hash = 'v17-device-hash-3'").get().c === 0 && db.prepare("SELECT COUNT(*) AS c FROM events WHERE action = 'users/kick-device'").get().c >= 1, String(kickUserDevice.status));
  const suspend = await adminPost("/api/admin/users/suspend", { email: other.email });
  check("users suspend marks the account and logs", suspend.status === 200 && db.prepare("SELECT status FROM users WHERE id = ?").get(other.id).status === "suspended" && db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'admin_users_suspend'").get().c >= 1, String(suspend.status));
}

// ---------------------------------------------------------------- providers, taxonomy, billing, security
{
  const providerUser = addUser("v17-providers@staging.rentasweep.invalid", "PRO");
  db.prepare("INSERT INTO jobs (user_id, job_type, payload_json, status, result_json, created_at, updated_at) VALUES (?, 'discovery', '{}', 'completed', ?, ?, ?)").run(
    providerUser.id,
    JSON.stringify({ provider_used: "serper", provider_attempts: [{ provider: "serper", status: "ok" }, { provider: "duckduckgo", status: "error", error: "403 blocked" }] }),
    stamp(), stamp()
  );
  const provRes = await adminGet("/api/admin/providers");
  const prov = await provRes.json();
  const serper = (prov.providers || []).find((p) => p.id === "serper");
  const ddg = (prov.providers || []).find((p) => p.id === "duckduckgo");
  check("providers endpoint keeps configured separate from verified", provRes.status === 200 && serper && serper.configured === true && serper.verified === false && serper.check && serper.check.status === "configured_not_verified" && prov.checks && prov.checks.serper.configured === true && prov.checks.serper.verified === false, JSON.stringify(serper));
  check("providers endpoint reports stored attempts per provider", serper.recent && serper.recent.attempts === 1 && serper.recent.ok === 1 && ddg.recent && ddg.recent.attempts === 1 && ddg.recent.errors === 1 && ddg.recent.last_error.includes("403"), JSON.stringify({ serper: serper.recent, ddg: ddg.recent }));
  const taxonomy = await (await adminGet("/api/admin/taxonomy")).json();
  const firstIndustry = (taxonomy.industries || [])[0];
  check("taxonomy endpoint exposes version, industries, rules and sample keywords read-only", taxonomy.ok === true && taxonomy.version === "9.0.0" && taxonomy.industries.length >= 5 && firstIndustry && Array.isArray(firstIndustry.niche_rules) && Array.isArray(firstIndustry.keywords) && firstIndustry.keywords.length > 0 && taxonomy.generic_rules > 0 && taxonomy.lifecycle === "managed" && Array.isArray(taxonomy.statuses) && taxonomy.statuses.length >= 5, JSON.stringify({ version: taxonomy.version, count: taxonomy.industries.length, first: firstIndustry && firstIndustry.id, lifecycle: taxonomy.lifecycle }));
  db.prepare("INSERT INTO upgrade_requests (user_id, email, plan, requested_plan, method, transaction_id, status, created_at) VALUES (?, ?, 'PRO', 'PRO', 'bkash', 'TRX-V17-1', 'PENDING', ?)").run(providerUser.id, providerUser.email, stamp());
  db.prepare("INSERT INTO payments (user_id, provider, trx_id, amount, plan_requested, status, created_at) VALUES (?, 'bkash', 'PAY-V17-1', '4900', 'PRO', 'PENDING', ?)").run(providerUser.id, stamp());
  const billing = await (await adminGet("/api/admin/billing")).json();
  check("billing endpoint lists payments, upgrade requests and price labels", billing.ok === true && billing.prices && typeof billing.prices.PRO === "string" && Array.isArray(billing.payment_rails) && billing.payments.some((p) => p.trx_id === "PAY-V17-1" && p.email === providerUser.email) && billing.requests.some((r) => r.transaction_id === "TRX-V17-1" && r.email === providerUser.email), JSON.stringify({ prices: billing.prices, payments: billing.payments.length, requests: billing.requests.length }));
  db.prepare("INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (NULL, 'admin_auth_failed', 'bad admin secret', ?, 'admin/auth', '{}', ?)").run("198.51.100.250", stamp());
  const security = await (await adminGet("/api/admin/security?kind=admin_auth_failed")).json();
  check("security endpoint returns filtered audit events with 24h stats", security.ok === true && security.events.length >= 1 && security.events.every((e) => e.kind === "admin_auth_failed") && security.stats.failed_admin_last_24h >= 1 && typeof security.stats.active_devices === "number", JSON.stringify(security.stats));
  const secAll = await (await adminGet("/api/admin/security?limit=100")).json();
  check("security default view includes admin audit actions", secAll.events.some((e) => e.kind === "admin_usage_adjust") && secAll.events.some((e) => e.kind === "admin_devices_kick"), JSON.stringify(secAll.events.map((e) => e.kind).slice(0, 10)));
}

// ---------------------------------------------------------------- pack draft upload, validation, activation
{
  const invalid = await adminPost("/api/admin/packs", { packs: [{ slug: "Bad Slug!", name: "", country: "", zones: [{ name: "", coords: "nonsense" }] }] });
  const invalidBody = await invalid.json();
  check("pack upload rejects invalid packs and saves nothing", invalid.status === 400 && invalidBody.code === "INVALID_INPUT" && Array.isArray(invalidBody.details) && invalidBody.details[0].errors.length >= 3 && db.prepare("SELECT COUNT(*) AS c FROM country_packs WHERE slug = 'Bad Slug!'").get().c === 0, JSON.stringify(invalidBody));
  const valid = await adminPost("/api/admin/packs", { packs: [{ slug: "v17_draft", name: "V17 Draft", country: "United Kingdom", country_code: "+44", zones: [{ name: "Leeds", coords: "@53.8008,-1.5491,15z" }, { name: "Bristol", coords: "@51.4545,-2.5879,15z" }] }] });
  const validBody = await valid.json();
  const draftRow = db.prepare("SELECT status, archived_at, archive_reason FROM country_packs WHERE slug = 'v17_draft'").get();
  check("pack upload saves a valid pack as draft", valid.status === 200 && validBody.status === "draft" && validBody.packs === 1 && validBody.zones === 2 && draftRow.status === "draft" && !draftRow.archived_at, JSON.stringify({ validBody, draftRow }));
  const listRes = await adminGet("/api/admin/packs");
  const list = await listRes.json();
  const listed = (list.packs || []).find((p) => p.slug === "v17_draft");
  check("pack list shows draft status, coverage state and counts", listRes.status === 200 && listed && listed.status === "draft" && listed.coverage_state === "geography_imported" && listed.zone_count === 2 && Boolean(listed.iso) && list.drafts >= 1 && list.active === 0, JSON.stringify({ listed, drafts: list.drafts, active: list.active }));
  const activate = await adminPost("/api/admin/packs/activate", { slug: "v17_draft" });
  const activateBody = await activate.json();
  const activeRow = db.prepare("SELECT status, archived_at FROM country_packs WHERE slug = 'v17_draft'").get();
  const activateEvent = db.prepare("SELECT detail FROM events WHERE kind = 'admin_packs_activate' ORDER BY id DESC LIMIT 1").get();
  check("pack activation moves the draft to active and logs the event", activate.status === 200 && activateBody.status === "active" && activeRow.status === "active" && !activeRow.archived_at && activateEvent && activateEvent.detail.includes("v17_draft"), JSON.stringify({ activateBody, activeRow, activateEvent }));
  const missing = await adminPost("/api/admin/packs/activate", { slug: "no_such_pack" });
  check("activating a missing pack returns 404", missing.status === 404, String(missing.status));
  db.prepare("INSERT INTO country_packs (slug, name, currency, dial_code, pack_json, updated_at, status) VALUES ('v17_broken', 'Broken', 'USD', '+1', '{}', ?, 'draft')").run(stamp());
  const broken = await adminPost("/api/admin/packs/activate", { slug: "v17_broken" });
  const brokenBody = await broken.json();
  check("activating a pack that fails validation returns 400 and keeps it draft", broken.status === 400 && brokenBody.code === "INVALID_INPUT" && db.prepare("SELECT status FROM country_packs WHERE slug = 'v17_broken'").get().status === "draft", JSON.stringify(brokenBody));
}

// ---------------------------------------------------------------- sign-in email failure, success, rate limit
{
  const emailUser = addUser("v17-email@staging.rentasweep.invalid", "FREE");
  const emailEnv = { ...env, RESEND_API_KEY: "re_v17_test_key", EMAIL_FROM: "RentaSweep <noreply@rentasweep.test>" };
  const failingFetch = async () => new Response("provider down", { status: 500 });
  const failRes = await runWithFetch(failingFetch, () => request("/api/auth/request-code", { method: "POST", env: emailEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.210" }, body: { email: emailUser.email } }));
  const failBody = await failRes.json();
  const failEvent = db.prepare("SELECT kind, action, meta_json FROM events WHERE kind = 'email_send_failed' ORDER BY id DESC LIMIT 1").get();
  check("request-code reports EMAIL_SEND_FAILED and logs when the provider fails", failRes.status === 502 && failBody.ok === false && failBody.code === "EMAIL_SEND_FAILED" && failEvent && failEvent.action === "auth.request_code" && JSON.parse(failEvent.meta_json).provider === "resend", JSON.stringify({ failBody, failEvent }));
  let sentCount = 0;
  let sentBody = "";
  const okFetch = async (target, init = {}) => {
    sentCount += 1;
    sentBody = String(init.body || "");
    return jsonResponse({ id: "email_v17_1" });
  };
  const okRes = await runWithFetch(okFetch, () => request("/api/auth/request-code", { method: "POST", env: emailEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.210" }, body: { email: emailUser.email } }));
  const okBody = await okRes.json();
  check("request-code succeeds and sends a code to the configured provider", okRes.status === 200 && okBody.ok === true && okBody.sent === true && sentCount === 1 && sentBody.includes(emailUser.email) && sentBody.includes("sign-in code"), JSON.stringify({ okBody, sentCount }));
  const second = await runWithFetch(okFetch, () => request("/api/auth/request-code", { method: "POST", env: emailEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.210" }, body: { email: emailUser.email } }));
  const third = await runWithFetch(okFetch, () => request("/api/auth/request-code", { method: "POST", env: emailEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.210" }, body: { email: emailUser.email } }));
  const fourth = await runWithFetch(okFetch, () => request("/api/auth/request-code", { method: "POST", env: emailEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.210" }, body: { email: emailUser.email } }));
  const fourthBody = await fourth.json();
  check("request-code is limited to three requests per email per 15 minutes", second.status === 200 && third.status === 429 && fourth.status === 429 && fourthBody.code === "RATE_LIMITED", JSON.stringify({ second: second.status, third: third.status, fourth: fourth.status, fourthBody }));
  const invalidEmail = await request("/api/auth/request-code", { method: "POST", env: emailEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.211" }, body: { email: "not-an-email" } });
  check("request-code rejects an invalid email", invalidEmail.status === 400 && (await invalidEmail.json()).code === "INVALID_INPUT", String(invalidEmail.status));
  let brevoUrl = "";
  const brevoUser = addUser("v17-brevo@staging.rentasweep.invalid", "FREE");
  const brevoEnv = { ...env, BREVO_API_KEY: "brevo_v17_key" };
  const brevoFetch = async (target) => { brevoUrl = String(target); return jsonResponse({ messageId: "brevo_1" }); };
  const brevoRes = await runWithFetch(brevoFetch, () => request("/api/auth/request-code", { method: "POST", env: brevoEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.212" }, body: { email: brevoUser.email } }));
  check("Brevo is used when only BREVO_API_KEY is configured", brevoRes.status === 200 && brevoUrl === "https://api.brevo.com/v3/smtp/email", brevoUrl);
  const noKey = await request("/api/auth/request-code", { method: "POST", headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.213" }, body: { email: brevoUser.email } });
  check("request-code stays closed when no email provider is configured", noKey.status === 503 && (await noKey.json()).code === "EMAIL_NOT_CONFIGURED", String(noKey.status));
}

// ---------------------------------------------------------------- signed GET discovery jobs
{
  const jobUser = addUser("v17-jobs@staging.rentasweep.invalid", "PRO");
  const otherUser = addUser("v17-jobs-other@staging.rentasweep.invalid", "PRO");
  const insertJob = db.prepare("INSERT INTO jobs (user_id, job_type, payload_json, status, result_json, created_at, updated_at) VALUES (?, 'discovery', ?, 'completed', ?, ?, ?)");
  const jobInfo = insertJob.run(jobUser.id, JSON.stringify({ location: "London", category: "dentist", country: "GB", mode: "hybrid", limit: 5, query: "dentist in London" }), JSON.stringify({ provider_used: "serper", counts: { returned: 1, saved: 1 }, candidates: [{ business_name: "Signed Job Lead", friction_score: 55 }] }), stamp(), stamp());
  const jobId = Number(jobInfo.lastInsertRowid || jobInfo.lastID);
  async function signedQuery(params) {
    const signature = await __test.hmacHex(SECRET, __test.canonical(params));
    return new URLSearchParams({ ...params, signature }).toString();
  }
  const listQs = await signedQuery({ email: jobUser.email, limit: "5", timestamp: stamp(), nonce: "v17-jobs-list-1" });
  const listRes = await request("/api/discovery/jobs?" + listQs);
  const list = await listRes.json();
  const listed = (list.jobs || []).find((j) => j.id === jobId);
  check("signed query lists discovery jobs without exposing candidates", listRes.status === 200 && listed && listed.location === "London" && listed.category === "dentist" && listed.query === "dentist in London" && !Object.prototype.hasOwnProperty.call(listed, "candidates"), JSON.stringify(list));
  const replay = await request("/api/discovery/jobs?" + listQs);
  check("replayed signed job list is rejected", replay.status === 401, String(replay.status));
  const detailQs = await signedQuery({ email: jobUser.email, timestamp: stamp(), nonce: "v17-jobs-detail-1" });
  const detailRes = await request("/api/discovery/jobs/" + jobId + "?" + detailQs);
  const detail = await detailRes.json();
  check("signed query returns job detail with candidates", detailRes.status === 200 && detail.job && detail.job.id === jobId && Array.isArray(detail.job.candidates) && detail.job.candidates[0].business_name === "Signed Job Lead", JSON.stringify(detail));
  const foreignQs = await signedQuery({ email: otherUser.email, timestamp: stamp(), nonce: "v17-jobs-detail-2" });
  const foreign = await request("/api/discovery/jobs/" + jobId + "?" + foreignQs);
  check("another account cannot read the job by signed query", foreign.status === 404, String(foreign.status));
  const unsigned = await request("/api/discovery/jobs");
  check("unsigned job list without a session is rejected", unsigned.status === 401, String(unsigned.status));
  const badSigQs = listQs.replace(/signature=[a-f0-9]+/, "signature=" + "0".repeat(64));
  const badSig = await request("/api/discovery/jobs?" + badSigQs);
  check("tampered job list signature is rejected", badSig.status === 401, String(badSig.status));
}

// ---------------------------------------------------------------- signed legacy consume_quota
{
  const legacyUser = addUser("v17-legacy-signed@staging.rentasweep.invalid", "PRO");
  const strictEnv = { ...env, ENFORCE_LEGACY_CONSUME_SIGNATURE: "true" };
  const unsigned = await request("/", { method: "POST", env: strictEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.220" }, body: { action: "consume_quota", email: legacyUser.email, device_id: "v17-device", leads_used: 2, request_id: "v17-legacy-unsigned" } });
  const unsignedBody = await unsigned.json();
  check("strict mode rejects unsigned legacy consume_quota", unsigned.status === 401 && unsignedBody.code === "SIGNATURE_REQUIRED", JSON.stringify(unsignedBody));
  const body = { action: "consume_quota", email: legacyUser.email, license_key: "", device_id: "v17-device", timestamp: stamp(), nonce: "v17-legacy-nonce-1", request_id: "v17-legacy-signed-1", leads_used: 2, sweeps_today: 1 };
  const signature = await __test.hmacHex(SECRET, __test.canonical(body));
  const signed = await request("/", { method: "POST", env: strictEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.220" }, body: { ...body, signature } });
  const signedBody = await signed.json();
  const ledger = db.prepare("SELECT quantity, idempotency_key FROM usage_ledger WHERE user_id = ?").all(legacyUser.id);
  check("signed legacy consume_quota is accepted and writes the ledger once", signed.status === 200 && signedBody.charged === 2 && ledger.length === 1 && String(ledger[0].idempotency_key).startsWith("legacy_consume:" + legacyUser.id + ":"), JSON.stringify({ signedBody, ledger }));
  const replay = await request("/", { method: "POST", env: strictEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.220" }, body: { ...body, signature } });
  check("replaying the same signed consume request does not charge twice", replay.status === 200 && (await replay.json()).charged === 0 && db.prepare("SELECT COUNT(*) AS c FROM usage_ledger WHERE user_id = ?").get(legacyUser.id).c === 1, String(replay.status));
  const badBody = { ...body, request_id: "v17-legacy-signed-bad", nonce: "v17-legacy-nonce-bad" };
  const bad = await request("/", { method: "POST", env: strictEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.220" }, body: { ...badBody, signature: "0".repeat(64) } });
  check("invalid legacy consume signature is rejected", bad.status === 401 && /signature rejected/.test((await bad.json()).error || ""), String(bad.status));
  const staleBody = { ...body, request_id: "v17-legacy-signed-stale", nonce: "v17-legacy-nonce-stale", timestamp: "2020-01-01T00:00:00Z" };
  const staleSig = await __test.hmacHex(SECRET, __test.canonical(staleBody));
  const stale = await request("/", { method: "POST", env: strictEnv, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.220" }, body: { ...staleBody, signature: staleSig } });
  check("stale legacy consume timestamp is rejected", stale.status === 401 && /timestamp outside/.test((await stale.json()).error || ""), String(stale.status));
  const relaxed = await request("/", { method: "POST", env, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.221" }, body: { action: "consume_quota", email: "nobody-legacy@staging.rentasweep.invalid", device_id: "v17-device", leads_used: 1, request_id: "v17-legacy-relaxed" } });
  check("unsigned legacy consume still works when enforcement is off", relaxed.status === 404, String(relaxed.status));
  let last = 0;
  for (let i = 0; i < 31; i += 1) {
    const res = await request("/", { method: "POST", env, headers: { "content-type": "application/json", origin: HOST, "cf-connecting-ip": "203.0.113.222" }, body: { action: "consume_quota", email: "nobody-legacy@staging.rentasweep.invalid", device_id: "v17-device", leads_used: 1, request_id: "v17-legacy-rate-" + i } });
    last = res.status;
    if (i < 30 && res.status === 429) break;
  }
  check("legacy consume_quota is rate limited after 30 calls per minute", last === 429, String(last));
}

// ---------------------------------------------------------------- data operations: export, purge, delete
{
  const summary = await (await adminGet("/api/admin/data-ops/summary")).json();
  check("data-ops summary reports row counts and cleanup candidates", summary.ok === true && typeof summary.counts.users === "number" && typeof summary.counts.leads === "number" && summary.cleanup && typeof summary.cleanup.expired_auth_tokens === "number" && summary.retention && typeof summary.retention.usage_ledger === "string", JSON.stringify({ counts: summary.counts, cleanup: summary.cleanup }));
  const expired = "2020-01-01T00:00:00Z";
  const purgeUser = addUser("v17-purge@staging.rentasweep.invalid", "FREE");
  db.prepare("INSERT INTO auth_tokens (user_id, email, code_hash, magic_hash, expires_at, created_at) VALUES (?, ?, 'oldhash1', 'oldhash2', ?, ?)").run(purgeUser.id, purgeUser.email, expired, expired);
  db.prepare("INSERT INTO device_codes (device_code, user_code, device_id, status, expires_at, created_at) VALUES ('v17-old-code', 'RS-0001', 'v17-device', 'pending', ?, ?)").run(expired, expired);
  db.prepare("INSERT INTO sessions (nonce, user_id, created_at) VALUES ('revoked_session:v17-old', ?, ?)").run(purgeUser.id, expired);
  const before = await (await adminGet("/api/admin/data-ops/summary")).json();
  check("cleanup candidates include expired tokens, codes and old revoked sessions", before.cleanup.expired_auth_tokens >= 1 && before.cleanup.expired_device_codes >= 1 && before.cleanup.expired_revoked_sessions >= 1, JSON.stringify(before.cleanup));
  const purge = await adminPost("/api/admin/data-ops/purge-expired", {});
  const purgeBody = await purge.json();
  const after = await (await adminGet("/api/admin/data-ops/summary")).json();
  check("purge-expired removes expired auth rows and logs the action", purge.status === 200 && purgeBody.removed.auth_tokens >= 1 && purgeBody.removed.device_codes >= 1 && purgeBody.removed.revoked_sessions >= 1 && after.cleanup.expired_auth_tokens === 0 && after.cleanup.expired_device_codes === 0 && after.cleanup.expired_revoked_sessions === 0 && db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'admin_data_ops_purge'").get().c >= 1, JSON.stringify({ removed: purgeBody.removed, after: after.cleanup }));

  const victim = addUser("v17-victim@staging.rentasweep.invalid", "PRO");
  const referrer = addUser("v17-referrer@staging.rentasweep.invalid", "PRO");
  db.prepare("UPDATE users SET api_key_hash = 'v17-secret-api-key-hash' WHERE id = ?").run(victim.id);
  db.prepare("INSERT INTO leads (user_id, place_hash, business_name, website, normalized_domain, synced_at) VALUES (?, 'v17-victim-lead', 'Victim Lead', 'https://victim.example', 'victim.example', ?)").run(victim.id, stamp());
  db.prepare("INSERT INTO dnc_list (user_id, normalized_domain, phone, reason, created_at) VALUES (?, 'victim-dnc.example', '', 'request', ?)").run(victim.id, stamp());
  db.prepare("INSERT INTO jobs (user_id, job_type, payload_json, status, result_json, created_at, updated_at) VALUES (?, 'discovery', '{}', 'completed', '{}', ?, ?)").run(victim.id, stamp(), stamp());
  db.prepare("INSERT INTO usage_ledger (user_id, event_type, meter, quantity, idempotency_key, meta_json, created_at) VALUES (?, 'lead_accept', 'accepted_unique_leads', 1, 'v17-victim-ledger', '{}', ?)").run(victim.id, stamp());
  db.prepare("INSERT INTO devices (device_hash, device_id, user_id, device_name, last_seen_at) VALUES ('v17-victim-device', 'v17-victim-device', ?, 'Victim Phone', ?)").run(victim.id, stamp());
  db.prepare("INSERT INTO payments (user_id, provider, trx_id, amount, plan_requested, status, created_at) VALUES (?, 'bkash', 'PAY-V17-VICTIM', '4900', 'PRO', 'APPROVED', ?)").run(victim.id, stamp());
  db.prepare("INSERT INTO upgrade_requests (user_id, email, plan, status, created_at) VALUES (?, ?, 'PRO', 'APPROVED', ?)").run(victim.id, victim.email, stamp());
  db.prepare("INSERT INTO saved_locations (user_id, name, raw_input, country_code, lat, lng, radius_km, source, created_at) VALUES (?, 'Victim Office', 'Leeds', 'GB', 53.8, -1.55, 5, 'manual', ?)").run(victim.id, stamp());
  db.prepare("INSERT INTO user_provider_keys (user_id, provider, key_cipher, key_mask, created_at, updated_at) VALUES (?, 'serper', 'v1:victim-ciphertext-secret', 'sk-***1234', ?, ?)").run(victim.id, stamp(), stamp());
  db.prepare("INSERT INTO referrals (referrer_user_id, referred_user_id, created_at) VALUES (?, ?, ?)").run(referrer.id, victim.id, stamp());
  const exported = await adminPost("/api/admin/data-ops/export-user", { email: victim.email });
  const exportedBody = await exported.json();
  const bundle = exportedBody.bundle || {};
  check("export-user returns the account bundle without the API key hash", exported.status === 200 && bundle.user && bundle.user.email === victim.email && !Object.prototype.hasOwnProperty.call(bundle.user, "api_key_hash") && JSON.stringify(bundle).indexOf("v17-secret-api-key-hash") < 0 && bundle.leads.length === 1 && bundle.dnc_list.length === 1 && bundle.jobs.length === 1 && bundle.devices.length === 1 && bundle.usage_ledger.length === 1 && bundle.payments.length === 1 && bundle.upgrade_requests.length === 1 && bundle.referrals.as_referred.length === 1, JSON.stringify({ keys: Object.keys(bundle), userKeys: bundle.user && Object.keys(bundle.user), counts: { leads: (bundle.leads || []).length, dnc: (bundle.dnc_list || []).length } }));
  check("export-user includes saved locations and masked provider keys without ciphertext", bundle.saved_locations && bundle.saved_locations.length === 1 && bundle.provider_keys && bundle.provider_keys.length === 1 && bundle.provider_keys[0].key_mask === "sk-***1234" && !Object.prototype.hasOwnProperty.call(bundle.provider_keys[0], "key_cipher") && JSON.stringify(bundle).indexOf("victim-ciphertext-secret") < 0, JSON.stringify({ saved: (bundle.saved_locations || []).length, keys: bundle.provider_keys }));
  check("export-user logs an audit event", db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'admin_data_ops_export'").get().c >= 1, "missing event");
  const mismatch = await adminPost("/api/admin/data-ops/delete-user", { email: victim.email, confirm_email: "wrong@staging.rentasweep.invalid", reason: "privacy request" });
  check("delete-user requires a matching confirm_email", mismatch.status === 400 && (await mismatch.json()).code === "CONFIRM_REQUIRED", String(mismatch.status));
  const noReason = await adminPost("/api/admin/data-ops/delete-user", { email: victim.email, confirm_email: victim.email });
  check("delete-user requires a reason", noReason.status === 400 && (await noReason.json()).code === "INVALID_INPUT", String(noReason.status));
  const deleted = await adminPost("/api/admin/data-ops/delete-user", { email: victim.email, confirm_email: victim.email, reason: "privacy deletion request" });
  const deletedBody = await deleted.json();
  const victimGone = !db.prepare("SELECT id FROM users WHERE id = ?").get(victim.id);
  const leftovers = ["leads", "dnc_list", "jobs", "usage_ledger", "devices", "payments", "upgrade_requests", "saved_locations", "user_provider_keys"].filter((table) => db.prepare("SELECT COUNT(*) AS c FROM " + table + " WHERE user_id = ?").get(victim.id).c > 0);
  const refLeft = db.prepare("SELECT COUNT(*) AS c FROM referrals WHERE referred_user_id = ?").get(victim.id).c;
  const deleteEvent = db.prepare("SELECT detail, actor, meta_json FROM events WHERE kind = 'admin_data_ops_delete_user' ORDER BY id DESC LIMIT 1").get();
  check("delete-user removes active D1 rows and keeps an audit event without the account", deleted.status === 200 && deletedBody.removed.leads === 1 && deletedBody.removed.dnc_list === 1 && deletedBody.removed.jobs === 1 && deletedBody.removed.usage_ledger === 1 && deletedBody.removed.devices === 1 && deletedBody.removed.payments === 1 && deletedBody.removed.upgrade_requests === 1 && deletedBody.removed.saved_locations === 1 && deletedBody.removed.user_provider_keys === 1 && victimGone && leftovers.length === 0 && refLeft === 0 && deleteEvent && deleteEvent.detail.includes("privacy deletion request") && JSON.parse(deleteEvent.meta_json).result === "ok", JSON.stringify({ removed: deletedBody.removed, leftovers, refLeft, deleteEvent }));
  const goneExport = await adminPost("/api/admin/data-ops/export-user", { email: victim.email });
  check("exporting the deleted account returns 404", goneExport.status === 404, String(goneExport.status));

  const ownerUser = addUser("v17-owner-protect@staging.rentasweep.invalid", "OWNER", { role: "owner" });
  const ownerDel = await adminPost("/api/admin/data-ops/delete-user", { email: ownerUser.email, confirm_email: ownerUser.email, reason: "should be blocked" });
  check("OWNER accounts cannot be deleted from HQ", ownerDel.status === 403 && (await ownerDel.json()).code === "OWNER_PROTECTED" && Boolean(db.prepare("SELECT id FROM users WHERE id = ?").get(ownerUser.id)), String(ownerDel.status));

  const branchOwner = addUser("v17-branch-owner@staging.rentasweep.invalid", "AGENCY");
  const member = addUser("v17-branch-member@staging.rentasweep.invalid", "AGENCY");
  const branchInfo = db.prepare("INSERT INTO branches (owner_user_id, name, created_at) VALUES (?, 'V17 Branch', ?)").run(branchOwner.id, stamp());
  const branchId = Number(branchInfo.lastInsertRowid || branchInfo.lastID);
  db.prepare("UPDATE users SET branch_id = ? WHERE id = ?").run(branchId, member.id);
  const branchDel = await adminPost("/api/admin/data-ops/delete-user", { email: branchOwner.email, confirm_email: branchOwner.email, reason: "branch test" });
  check("delete-user refuses an account that owns a branch with other members", branchDel.status === 409 && (await branchDel.json()).code === "BRANCH_HAS_MEMBERS" && Boolean(db.prepare("SELECT id FROM users WHERE id = ?").get(branchOwner.id)), String(branchDel.status));
  db.prepare("UPDATE users SET branch_id = NULL WHERE id = ?").run(member.id);
  const branchDel2 = await adminPost("/api/admin/data-ops/delete-user", { email: branchOwner.email, confirm_email: branchOwner.email, reason: "branch test after reassignment" });
  const branchDel2Body = await branchDel2.json();
  check("delete-user succeeds after the branch is emptied and removes the branch row", branchDel2.status === 200 && branchDel2Body.removed.branches === 1 && !db.prepare("SELECT id FROM branches WHERE id = ?").get(branchId) && Boolean(db.prepare("SELECT id FROM users WHERE id = ?").get(member.id)), JSON.stringify(branchDel2Body));
}

console.log("\nv17 tests passed: " + passed);
if (process.exitCode) process.exit(process.exitCode);
