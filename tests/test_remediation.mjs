// Regression tests for BE-10, BE-22, BE-23, BE-24 and BE-26.
//
//   node tests/test_remediation.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";
import { makeD1, openDatabase } from "./lib/d1_sqlite.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(here, "..", "cloudflare_app", "schema.sql"), "utf8");
const HOST = "https://staging.rentasweep.test";
const SECRET = "staging-session-secret-remediation";
const ADMIN = "staging-admin-secret-remediation";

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
};

function stamp() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function addUser(email, plan, role = "member", extra = {}) {
  const columns = ["email", "name", "plan", "role", "status", "created_at"];
  const values = [email, email, plan, role, extra.status || "active", stamp()];
  for (const key of ["custom_daily_limit", "custom_monthly_limit", "custom_god_limit", "feature_overrides_json", "payout_hold", "agency_name", "agency_contact", "booking_url", "webhook_url"]) {
    if (extra[key] !== undefined) {
      columns.push(key);
      values.push(extra[key]);
    }
  }
  db.prepare("INSERT INTO users (" + columns.join(", ") + ") VALUES (" + columns.map(() => "?").join(", ") + ")").run(...values);
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email);
}

async function cookieFor(email) {
  const u = db.prepare("SELECT id, token_version FROM users WHERE email = ?").get(email);
  return "rs_session=" + u.id + "." + (await __test.hmacHex(SECRET, u.id + ":" + (u.token_version || 1)));
}

async function request(targetEnv, path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!options.noOrigin && !Object.prototype.hasOwnProperty.call(headers, "origin")) headers.origin = HOST;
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

const nowMs = Date.now();

// ---------------------------------------------------------------- BE-22
{
  const email = "be22_" + nowMs + "@staging.rentasweep.invalid";
  addUser(email, "FREE", "member", { custom_daily_limit: 1 });
  const cookie = await cookieFor(email);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    "<!doctype html><html><head><meta name='viewport' content='width=device-width'><title>Manual</title></head><body><form></form><a href='tel:+8801712345678'>call</a></body></html>",
    { status: 200, headers: { "content-type": "text/html" } }
  );
  try {
    const first = await request(env, "/api/leads/add-manual", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: { url: "https://be22-dup.example.invalid", business_name: "BE22 Duplicate Co", city: "Banani", country: "BD", niche: "dental", phone: "+8801712345678" },
    });
    const firstData = await first.json();
    const usedAfterFirst = db.prepare("SELECT daily_used FROM users WHERE email = ?").get(email).daily_used;
    check("BE-22 first manual add consumes one unlock", first.status === 200 && firstData.created === true && firstData.duplicate === false && usedAfterFirst === 1 && firstData.quota.remaining === 0, JSON.stringify({ created: firstData.created, duplicate: firstData.duplicate, remaining: firstData.quota && firstData.quota.remaining, usedAfterFirst }));

    const second = await request(env, "/api/leads/add-manual", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: { url: "https://be22-dup.example.invalid", business_name: "BE22 Duplicate Co", city: "Banani", country: "BD", niche: "dental", phone: "+8801712345678" },
    });
    const secondData = await second.json();
    const usedAfterSecond = db.prepare("SELECT daily_used FROM users WHERE email = ?").get(email).daily_used;
    const leadCount = db.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = (SELECT id FROM users WHERE email = ?)").get(email).c;
    check("BE-22 duplicate manual add does not consume quota", second.status === 200 && secondData.created === false && secondData.duplicate === true && secondData.id === firstData.id && usedAfterSecond === 1 && leadCount === 1 && secondData.quota.remaining === 0, JSON.stringify({ status: second.status, created: secondData.created, duplicate: secondData.duplicate, remaining: secondData.quota && secondData.quota.remaining, usedAfterSecond, leadCount }));

    const third = await request(env, "/api/leads/add-manual", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: { url: "https://be22-new.example.invalid", business_name: "BE22 New Co", city: "Banani", country: "BD", phone: "+8801712345679" },
    });
    const thirdData = await third.json();
    check("BE-22 new lead still blocked when quota is used", third.status === 403 && thirdData.code === "QUOTA_EXCEEDED", String(third.status));
  } finally {
    globalThis.fetch = realFetch;
  }
}

// ---------------------------------------------------------------- BE-23
{
  const email = "be23_" + nowMs + "@staging.rentasweep.invalid";
  const user = addUser(email, "PRO", "member");
  const cookie = await cookieFor(email);
  db.prepare("INSERT INTO leads (user_id, place_hash, proof_id, business_name, pipeline_status, synced_at) VALUES (?, 'be23-a', 'pf_be23a', 'BE23 A', 'New', ?)").run(user.id, stamp());
  db.prepare("INSERT INTO leads (user_id, place_hash, proof_id, business_name, pipeline_status, synced_at) VALUES (?, 'be23-b', 'pf_be23b', 'BE23 B', 'New', ?)").run(user.id, stamp());
  const leadA = db.prepare("SELECT id FROM leads WHERE user_id = ? AND place_hash = 'be23-a'").get(user.id).id;
  const leadB = db.prepare("SELECT id FROM leads WHERE user_id = ? AND place_hash = 'be23-b'").get(user.id).id;

  const pitched = await request(env, "/api/leads/bulk", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { ids: [leadA, 999999], status: "Pitched" },
  });
  const pitchedData = await pitched.json();
  const rowA = db.prepare("SELECT pipeline_status, pitched_at, next_followup_at, followup_step FROM leads WHERE id = ?").get(leadA);
  const dayDelta = (Date.parse(rowA.next_followup_at) - Date.now()) / 86400000;
  check("BE-23 bulk returns real changed count", pitched.status === 200 && pitchedData.updated === 1 && pitchedData.requested === 2, JSON.stringify(pitchedData));
  check("BE-23 bulk Pitched schedules Day 2 follow-up like single route", rowA.pipeline_status === "Pitched" && Boolean(rowA.pitched_at) && rowA.followup_step === 1 && dayDelta > 1.9 && dayDelta < 2.1 && pitchedData.followup_due === false, JSON.stringify({ rowA, dayDelta }));

  const advance = await request(env, "/api/leads/bulk", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { ids: [leadA], status: "Pitched", advance_followup: true },
  });
  const advanceData = await advance.json();
  const rowAdv = db.prepare("SELECT followup_step, next_followup_at, pitched_at FROM leads WHERE id = ?").get(leadA);
  const advDays = (Date.parse(rowAdv.next_followup_at) - Date.now()) / 86400000;
  check("BE-23 bulk advance schedules Day 5", advance.status === 200 && advanceData.followup_step === 2 && rowAdv.followup_step === 2 && advDays > 4.9 && advDays < 5.1, JSON.stringify({ step: rowAdv.followup_step, advDays }));

  const cleared = await request(env, "/api/leads/bulk", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { ids: [leadA, leadB], status: "Demo", suppress: [{ domain: "https://ok.example.invalid" }, { domain: "" }] },
  });
  const clearedData = await cleared.json();
  const rowCleared = db.prepare("SELECT pipeline_status, pitched_at, next_followup_at, followup_step FROM leads WHERE id = ?").get(leadA);
  const dncCount = db.prepare("SELECT COUNT(*) AS c FROM dnc_list WHERE user_id = ?").get(user.id).c;
  check("BE-23 bulk non-Pitched clears follow-up and preserves pitched_at", cleared.status === 200 && clearedData.updated === 2 && rowCleared.pipeline_status === "Demo" && rowCleared.next_followup_at === null && rowCleared.followup_step === 0 && rowCleared.pitched_at === rowAdv.pitched_at, JSON.stringify({ clearedData, rowCleared }));
  check("BE-23 bulk suppressed reports real inserted count", clearedData.suppressed === 1 && dncCount === 1, JSON.stringify({ suppressed: clearedData.suppressed, dncCount }));

  const badStatus = await request(env, "/api/leads/bulk", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { ids: [leadA], status: "NotAStatus" },
  });
  check("BE-23 bulk rejects invalid status", badStatus.status === 400 && (await badStatus.json()).code === "INVALID_INPUT", String(badStatus.status));
}

// ---------------------------------------------------------------- BE-24
{
  const email = "be24_" + nowMs + "@staging.rentasweep.invalid";
  addUser(email, "AGENCY", "owner");
  const cookie = await cookieFor(email);

  const save = await request(env, "/api/agency/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { agency_name: "BE24 Studio", agency_contact: "owner@be24.invalid", booking_url: "https://cal.example.invalid/be24", webhook_url: "https://hooks.example.invalid/be24" },
  });
  const saveData = await save.json();
  const savedRow = db.prepare("SELECT agency_name, agency_contact, booking_url, webhook_url FROM users WHERE email = ?").get(email);
  check("BE-24 agency profile saves fields", save.status === 200 && savedRow.agency_name === "BE24 Studio" && savedRow.webhook_url === "https://hooks.example.invalid/be24", JSON.stringify(savedRow));

  const clear = await request(env, "/api/agency/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { agency_name: "", agency_contact: "", booking_url: "", webhook_url: "" },
  });
  const clearData = await clear.json();
  const clearedRow = db.prepare("SELECT agency_name, agency_contact, booking_url, webhook_url FROM users WHERE email = ?").get(email);
  check("BE-24 agency profile clears fields with empty strings", clear.status === 200 && clearData.agency_name === "" && clearData.webhook_url === "" && clearedRow.agency_name === "" && clearedRow.agency_contact === "" && clearedRow.booking_url === "" && clearedRow.webhook_url === "", JSON.stringify(clearedRow));

  const loopback = await request(env, "/api/agency/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { webhook_url: "http://127.0.0.1/hook" },
  });
  const loopbackData = await loopback.json();
  check("BE-24 rejects loopback webhook URL", loopback.status === 400 && loopbackData.code === "INVALID_INPUT", JSON.stringify(loopbackData));
  const badScheme = await request(env, "/api/agency/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { webhook_url: "javascript:alert(1)" },
  });
  check("BE-24 rejects non-http webhook URL", badScheme.status === 400 && (await badScheme.json()).code === "INVALID_INPUT", String(badScheme.status));
  const metadata = await request(env, "/api/agency/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { webhook_url: "http://169.254.169.254/latest/meta-data" },
  });
  check("BE-24 rejects metadata webhook URL", metadata.status === 400, String(metadata.status));
  const hookRow = db.prepare("SELECT webhook_url FROM users WHERE email = ?").get(email).webhook_url;
  check("BE-24 invalid webhooks are not stored", hookRow === "", JSON.stringify(hookRow));

  const freeEmail = "be24free_" + nowMs + "@staging.rentasweep.invalid";
  addUser(freeEmail, "FREE", "member");
  const freeCookie = await cookieFor(freeEmail);
  const freeHook = await request(env, "/api/agency/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: freeCookie },
    body: { webhook_url: "https://hooks.example.invalid/free" },
  });
  check("BE-24 FREE cannot set a webhook URL", freeHook.status === 403 && (await freeHook.json()).code === "TIER_LOCKED", String(freeHook.status));
  const freeProfile = await request(env, "/api/agency/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: freeCookie },
    body: { agency_name: "Free Hijack" },
  });
  const freeProfileRow = db.prepare("SELECT agency_name FROM users WHERE email = ?").get(freeEmail);
  check("BE-24 FREE cannot use the agency profile route", freeProfile.status === 403 && (await freeProfile.json()).code === "TIER_LOCKED" && freeProfileRow.agency_name === "", JSON.stringify({ status: freeProfile.status, row: freeProfileRow }));

  const proEmail = "be24pro_" + nowMs + "@staging.rentasweep.invalid";
  addUser(proEmail, "PRO", "member");
  const proCookie = await cookieFor(proEmail);
  const proBrand = await request(env, "/api/agency/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: proCookie },
    body: { agency_name: "PRO Branding", agency_contact: "pro@example.invalid", booking_url: "https://cal.example.invalid/pro" },
  });
  const proBrandRow = db.prepare("SELECT agency_name, api_key_hash FROM users WHERE email = ?").get(proEmail);
  check("S-01 PRO can save Proof Card branding fields", proBrand.status === 200 && proBrandRow.agency_name === "PRO Branding", JSON.stringify(proBrandRow));
  db.prepare("UPDATE users SET webhook_url = ? WHERE email = ?").run("https://legacy-hook.example.invalid/p", proEmail);
  const proClear = await request(env, "/api/agency/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: proCookie },
    body: { webhook_url: "" },
  });
  const proClearRow = db.prepare("SELECT webhook_url FROM users WHERE email = ?").get(proEmail);
  check("S-01 PRO can clear an old webhook URL", proClear.status === 200 && proClearRow.webhook_url === "", JSON.stringify({ status: proClear.status, row: proClearRow }));
  const proHook = await request(env, "/api/agency/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: proCookie },
    body: { webhook_url: "https://hooks.example.invalid/pro" },
  });
  const proHookRow = db.prepare("SELECT webhook_url FROM users WHERE email = ?").get(proEmail);
  check("S-01 PRO cannot set a new webhook URL", proHook.status === 403 && (await proHook.json()).code === "TIER_LOCKED" && proHookRow.webhook_url === "", JSON.stringify({ status: proHook.status, row: proHookRow }));
  const proRotate = await request(env, "/api/agency/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: proCookie },
    body: { rotate_api_key: true },
  });
  const proRotateRow = db.prepare("SELECT api_key_hash FROM users WHERE email = ?").get(proEmail);
  check("S-01 PRO cannot rotate an agency API key and gets no silent success", proRotate.status === 403 && (await proRotate.json()).code === "TIER_LOCKED" && !proRotateRow.api_key_hash, JSON.stringify({ status: proRotate.status, row: proRotateRow }));
}

// ---------------------------------------------------------------- BE-26
{
  const plans = [
    { email: "be26free_" + nowMs + "@staging.rentasweep.invalid", plan: "FREE", expectGod: 0, webhooks: false, branding: false, branch: false },
    { email: "be26pro_" + nowMs + "@staging.rentasweep.invalid", plan: "PRO", expectGod: 30, webhooks: false, branding: true, branch: false },
    { email: "be26agency_" + nowMs + "@staging.rentasweep.invalid", plan: "AGENCY", expectGod: 200, webhooks: true, branding: true, branch: true },
    { email: "be26owner_" + nowMs + "@staging.rentasweep.invalid", plan: "OWNER", expectGod: -1, webhooks: true, branding: true, branch: true },
  ];
  const seen = {};
  for (const item of plans) {
    addUser(item.email, item.plan, item.plan === "AGENCY" || item.plan === "OWNER" ? "owner" : "member");
    const cookie = await cookieFor(item.email);
    const res = await request(env, "/api/auth/me", { headers: { cookie } });
    const data = await res.json();
    seen[item.plan] = data;
    const cap = data.capabilities || {};
    check("BE-26 /api/auth/me exposes capabilities for " + item.plan, res.status === 200 && cap.plan === item.plan && cap.quotas && typeof cap.quotas.limit === "number" && cap.god_tier.limit === item.expectGod && typeof cap.max_devices === "number", JSON.stringify(cap).slice(0, 180));
    check("BE-26 " + item.plan + " feature gates match Worker rules", cap.features && cap.features.webhooks === item.webhooks && cap.features.proof_branding === item.branding && cap.features.hunt_owner === (item.plan === "OWNER") && cap.branch_management === item.branch && cap.features.export === (item.plan !== "FREE") && cap.features.referrals === true && cap.features.payments === true, JSON.stringify(cap.features));
  }
  check("BE-26 FREE quota limit is 15", seen.FREE.capabilities.quotas.limit === 15 && seen.FREE.quota_limit === 15);
  check("BE-26 PRO quota limit is 1500", seen.PRO.capabilities.quotas.limit === 1500 && seen.PRO.quota_limit === 1500);
  check("BE-26 AGENCY and OWNER quota is unlimited", seen.AGENCY.capabilities.quotas.limit === -1 && seen.OWNER.capabilities.quotas.limit === -1);

  // Feature override is reflected.
  const overrideEmail = "be26override_" + nowMs + "@staging.rentasweep.invalid";
  addUser(overrideEmail, "AGENCY", "owner", { feature_overrides_json: JSON.stringify({ export: false, webhooks: false }) });
  const overrideCookie = await cookieFor(overrideEmail);
  const overrideRes = await request(env, "/api/auth/me", { headers: { cookie: overrideCookie } });
  const overrideData = await overrideRes.json();
  check("BE-26 feature overrides are reflected in capabilities", overrideData.capabilities.features.export === false && overrideData.capabilities.features.webhooks === false && overrideData.feature_overrides.export === false, JSON.stringify(overrideData.capabilities.features));

  // Runtime flag HUNT_OWNER_AGENCY_ENABLED exposes AGENCY hunting only when on.
  const huntEnv = { ...env, HUNT_OWNER_AGENCY_ENABLED: "true" };
  const agencyEmail = plans.find((p) => p.plan === "AGENCY").email;
  const agencyCookie = await cookieFor(agencyEmail);
  const huntOn = await request(huntEnv, "/api/auth/me", { headers: { cookie: agencyCookie, origin: HOST } });
  const huntOnData = await huntOn.json();
  check("BE-26 HUNT_OWNER_AGENCY_ENABLED=true enables AGENCY hunt capability", huntOnData.capabilities.features.hunt_owner === true && huntOnData.flags.hunt_owner_agency_enabled === true, JSON.stringify(huntOnData.capabilities.features));

  // OWNER preview header changes capability plan without widening the real role.
  const ownerEmail = plans.find((p) => p.plan === "OWNER").email;
  const ownerCookie = await cookieFor(ownerEmail);
  const preview = await request(env, "/api/auth/me", { headers: { cookie: ownerCookie, "x-preview-tier": "FREE" } });
  const previewData = await preview.json();
  check("BE-26 OWNER preview header updates capability plan", preview.status === 200 && previewData.capabilities.plan === "FREE" && previewData.capabilities.branch_management === true, JSON.stringify({ plan: previewData.capabilities.plan, branch: previewData.capabilities.branch_management }));
}

// ---------------------------------------------------------------- BE-10
{
  const email = "be10_" + nowMs + "@staging.rentasweep.invalid";
  addUser(email, "FREE", "member");
  const cookie = await cookieFor(email);
  const otherEmail = "be10other_" + nowMs + "@staging.rentasweep.invalid";
  addUser(otherEmail, "FREE", "member");

  const cfg = await request(env, "/api/config");
  const cfgData = await cfg.json();
  check("BE-10 /api/config exposes payments flag, rails and prices", cfg.status === 200 && cfgData.payments_enabled === true && Array.isArray(cfgData.payment_rails) && cfgData.payment_rails.length === 4 && cfgData.payment_rails.some((r) => r.name === "Payoneer" && r.account === "rentasweep.app@gmail.com") && cfgData.support_email === "rentasweep.app@gmail.com" && !JSON.stringify(cfgData).includes("support@rentasweep.com") && cfgData.prices.PRO === "$29/mo" && cfgData.prices.AGENCY === "$79/mo", JSON.stringify({ enabled: cfgData.payments_enabled, rails: cfgData.payment_rails && cfgData.payment_rails.length }));

  const trx = "BE10-TRX-" + nowMs;
  const canonical = await request(env, "/api/upgrades/request", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { email: otherEmail, plan: "PRO", method: "bkash", transaction_id: trx },
  });
  const canonicalData = await canonical.json();
  const row = db.prepare("SELECT user_id, email, plan, method, transaction_id, status FROM upgrade_requests WHERE transaction_id = ?").get(trx);
  const ownerId = db.prepare("SELECT id FROM users WHERE email = ?").get(email).id;
  const payment = db.prepare("SELECT user_id, provider, trx_id, plan_requested, status FROM payments WHERE trx_id = ?").get(trx);
  check("BE-10 canonical /api/upgrades/request uses the session account", canonical.status === 200 && canonicalData.status === "PENDING" && row.user_id === ownerId && row.email === email && payment && payment.user_id === ownerId, JSON.stringify({ canonicalData, row, payment }));

  const legacyTrx = "BE10-LEGACY-" + nowMs;
  const legacy = await request(env, "/api/payments/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: { email, trx_id: legacyTrx, plan: "PRO", amount: "BDT 3000" },
  });
  const legacyData = await legacy.json();
  check("BE-10 legacy /api/payments/submit stays active while payments are enabled", legacy.status === 200 && legacyData.status === "PENDING", JSON.stringify(legacyData));

  const disabledEnv = { ...env, PAYMENTS_ENABLED: "false" };
  const disabledCanonical = await request(disabledEnv, "/api/upgrades/request", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: { plan: "PRO", method: "bkash", transaction_id: "BE10-OFF-A-" + nowMs },
  });
  const disabledCanonicalData = await disabledCanonical.json();
  const disabledLegacy = await request(disabledEnv, "/api/payments/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: { email, trx_id: "BE10-OFF-B-" + nowMs, plan: "PRO" },
  });
  const disabledLegacyData = await disabledLegacy.json();
  check("BE-10 PAYMENTS_ENABLED=false gates both payment routes", disabledCanonical.status === 403 && disabledCanonicalData.code === "FEATURE_DISABLED" && disabledLegacy.status === 403 && disabledLegacyData.code === "FEATURE_DISABLED", JSON.stringify({ canonical: disabledCanonical.status, legacy: disabledLegacy.status }));
  const blockedRows = db.prepare("SELECT COUNT(*) AS c FROM upgrade_requests WHERE transaction_id LIKE 'BE10-OFF-%'").get().c;
  check("BE-10 disabled payments write no request rows", blockedRows === 0, String(blockedRows));
}

if (process.exitCode) {
  console.error("remediation tests FAILED");
} else {
  console.log("\nremediation tests passed: " + passed);
}
