// Per-device signing secret and admin session tests.
//
//   node tests/test_device_secret.mjs
//
// Runs the real Worker against an in-memory SQLite D1 stand-in.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";
import { makeD1, openDatabase } from "./lib/d1_sqlite.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(here, "..", "cloudflare_app", "schema.sql"), "utf8");
const HOST = "https://rentasweep.test";
const GLOBAL_SECRET = "test-global-session-secret";
const ADMIN = "test-admin-secret";
const db = openDatabase(":memory:");
db.exec(schema);
const env = {
  DB: makeD1(db),
  SESSION_HMAC_SECRET: GLOBAL_SECRET,
  ADMIN_SECRET: ADMIN,
  PUBLIC_ORIGIN: HOST,
  PAYMENTS_ENABLED: "true",
  EMAIL_AUTH_ENABLED: "false",
};

let passed = 0;
function check(name, condition, detail) {
  assert.ok(condition, name + (detail ? ": " + detail : ""));
  passed += 1;
  console.log("ok " + name);
}
function stamp() { return new Date().toISOString().replace(/\.\d{3}Z$/, "Z"); }
function nonce() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16))).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function sign(secret, body) {
  return { ...body, signature: await __test.hmacHex(secret, __test.canonical(body)) };
}
async function signQuery(secret, params) {
  return { ...params, signature: await __test.hmacHex(secret, __test.canonical(params)) };
}
let ipTick = 1;
async function request(path, options = {}) {
  const pending = [];
  const headers = { ...(options.headers || {}) };
  if (!Object.prototype.hasOwnProperty.call(headers, "origin")) headers.origin = HOST;
  if (!headers["cf-connecting-ip"]) headers["cf-connecting-ip"] = "198.51.100." + (ipTick++ % 200);
  const res = await worker.fetch(new Request(HOST + path, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  }), env, { waitUntil(p) { pending.push(Promise.resolve(p)); } });
  if (pending.length) await Promise.all(pending);
  return res;
}

const email = "owner@example.com";

// Legacy signed session creates the account and a device without a secret.
{
  const body = await sign(GLOBAL_SECRET, { email, name: "Owner", device_id: "legacy-device", device_name: "old cli", timestamp: stamp(), nonce: nonce(), requested_country: "" });
  const res = await request("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body });
  check("legacy session with the global secret still works", res.status === 200, String(res.status));
}
const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
db.prepare("UPDATE users SET plan = 'OWNER', role = 'owner', max_devices = 10 WHERE id = ?").run(user.id);
const sessionSig = await __test.hmacHex(GLOBAL_SECRET, user.id + ":1");
const ownerCookie = "rs_session=" + user.id + "." + sessionSig;

// Pair a device and check the issued per-device secret.
let deviceSecret = "";
{
  const startRes = await request("/api/auth/device/start", { method: "POST", headers: { "content-type": "application/json" }, body: { device_id: "paired-device-1", device_name: "new cli" } });
  const start = await startRes.json();
  check("pairing starts", startRes.status === 200 && Boolean(start.user_code), JSON.stringify(start));
  const approveRes = await request("/api/auth/device/approve", { method: "POST", headers: { "content-type": "application/json", cookie: ownerCookie }, body: { user_code: start.user_code } });
  check("signed-in owner approves the device", approveRes.status === 200, String(approveRes.status));
  const pollRes = await request("/api/auth/device/poll", { method: "POST", headers: { "content-type": "application/json" }, body: { device_code: start.device_code } });
  const poll = await pollRes.json();
  deviceSecret = String(poll.device_secret || "");
  check("poll returns device_secret and device_id", pollRes.status === 200 && /^[a-f0-9]{64}$/.test(deviceSecret) && poll.device_id === "paired-device-1", JSON.stringify({ status: pollRes.status, id: poll.device_id, len: deviceSecret.length }));
  const row = db.prepare("SELECT device_secret FROM devices WHERE device_hash = ?").get("paired-device-1");
  check("device_secret is stored on the device row", row && row.device_secret === deviceSecret);
}

// Signed session with the per-device secret.
{
  const body = await sign(deviceSecret, { email, name: "Owner", device_id: "paired-device-1", device_name: "new cli", timestamp: stamp(), nonce: nonce(), requested_country: "" });
  const res = await request("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body });
  const data = await res.json();
  const expected = data.payload ? await __test.hmacHex(deviceSecret, __test.canonical(data.payload)) : "";
  const ok = res.status === 200 && expected === data.signature;
  check("signed session works with the device secret and signs the reply with it", ok, String(res.status));
  // The same device cannot sign with the old global secret.
  const stale = await sign(GLOBAL_SECRET, { email, name: "Owner", device_id: "paired-device-1", device_name: "new cli", timestamp: stamp(), nonce: nonce(), requested_country: "" });
  const bad = await request("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: stale });
  check("a paired device rejects the global secret", bad.status === 401, String(bad.status));
  // Legacy device with no stored secret still accepts the global secret.
  const legacy = await sign(GLOBAL_SECRET, { email, name: "Owner", device_id: "legacy-device", device_name: "old cli", timestamp: stamp(), nonce: nonce(), requested_country: "" });
  const legacyRes = await request("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: legacy });
  check("legacy device without a secret still accepts the global secret", legacyRes.status === 200, String(legacyRes.status));
}

// Signed reads and writes.
{
  const params = await signQuery(deviceSecret, { email, device_id: "paired-device-1", limit: "1", timestamp: stamp(), nonce: nonce() });
  const res = await request("/api/leads?" + new URLSearchParams(params));
  check("signed GET /api/leads works with the device secret", res.status === 200, String(res.status));
  const badParams = await signQuery(GLOBAL_SECRET, { email, device_id: "paired-device-1", limit: "1", timestamp: stamp(), nonce: nonce() });
  const badRes = await request("/api/leads?" + new URLSearchParams(badParams));
  check("signed GET /api/leads rejects the global secret for a paired device", badRes.status === 401, String(badRes.status));

  const dnc = await signQuery(deviceSecret, { email, device_id: "paired-device-1", timestamp: stamp(), nonce: nonce() });
  const dncRes = await request("/api/dnc?" + new URLSearchParams(dnc));
  check("signed GET /api/dnc works with the device secret", dncRes.status === 200, String(dncRes.status));

  const syncBody = await sign(deviceSecret, { email, device_id: "paired-device-1", leads: [{ business_name: "Test Co", website: "https://test.example", place_id: "p1" }], timestamp: stamp(), nonce: nonce() });
  const syncRes = await request("/api/leads/sync", { method: "POST", headers: { "content-type": "application/json" }, body: syncBody });
  check("signed POST /api/leads/sync works with the device secret", syncRes.status === 200, String(syncRes.status));
  const syncBad = await sign(GLOBAL_SECRET, { email, device_id: "paired-device-1", leads: [], timestamp: stamp(), nonce: nonce() });
  const syncBadRes = await request("/api/leads/sync", { method: "POST", headers: { "content-type": "application/json" }, body: syncBad });
  check("signed POST /api/leads/sync rejects the global secret for a paired device", syncBadRes.status === 401, String(syncBadRes.status));
}

// /api/device/pair alias. A signed-in browser starts pairing, the CLI claims it.
{
  const startRes = await request("/api/auth/device/start", { method: "POST", headers: { "content-type": "application/json", cookie: ownerCookie }, body: { device_id: "web-pair-device" } });
  const start = await startRes.json();
  check("browser-started pairing is approved at once", startRes.status === 200 && start.web_started === true, JSON.stringify(start));
  const claimRes = await request("/api/device/pair", { method: "POST", headers: { "content-type": "application/json" }, body: { user_code: start.user_code, device_id: "web-pair-device" } });
  const claim = await claimRes.json();
  check("POST /api/device/pair claims the code and returns a secret", claimRes.status === 200 && /^[a-f0-9]{64}$/.test(String(claim.device_secret || "")), JSON.stringify({ status: claimRes.status, len: String(claim.device_secret || "").length }));
  const pollRes = await request("/api/auth/device/poll", { method: "POST", headers: { "content-type": "application/json" }, body: { device_code: claim.device_code } });
  const poll = await pollRes.json();
  check("poll keeps the same secret issued at claim", pollRes.status === 200 && poll.device_secret === claim.device_secret, JSON.stringify({ status: pollRes.status }));
}

// Admin session validation survives isolate changes, lock invalidates it, and
// signed-out loads never count toward the lockout.
{
  const unlockRes = await request("/api/admin/unlock", { method: "POST", headers: { "content-type": "application/json", cookie: ownerCookie }, body: { secret: ADMIN } });
  const unlock = await unlockRes.json();
  const adminCookie = String(unlockRes.headers.get("set-cookie") || "").split(";")[0];
  check("admin unlock sets a signed cookie", unlockRes.status === 200 && unlock.ok === true && adminCookie.startsWith("rs_admin_session="), JSON.stringify(unlock));
  // A fresh request reads the cookie only, with no shared in-memory epoch.
  const cfg = await request("/api/admin/config", { headers: { cookie: ownerCookie + "; " + adminCookie } });
  check("admin cookie works on a later request", cfg.status === 200, String(cfg.status));
  const lockRes = await request("/api/admin/lock", { method: "POST", headers: { "content-type": "application/json", cookie: ownerCookie + "; " + adminCookie }, body: {} });
  check("admin lock succeeds", lockRes.status === 200, String(lockRes.status));
  const afterLock = await request("/api/admin/config", { headers: { cookie: ownerCookie + "; " + adminCookie } });
  check("locked admin cookie is rejected", afterLock.status === 403, String(afterLock.status));
  const unlock2 = await request("/api/admin/unlock", { method: "POST", headers: { "content-type": "application/json", cookie: ownerCookie }, body: { secret: ADMIN } });
  const cookie2 = String(unlock2.headers.get("set-cookie") || "").split(";")[0];
  const cfg2 = await request("/api/admin/config", { headers: { cookie: ownerCookie + "; " + cookie2 } });
  check("unlock after a lock issues a working cookie", unlock2.status === 200 && cfg2.status === 200, JSON.stringify({ unlock: unlock2.status, cfg: cfg2.status }));
  for (let i = 0; i < 6; i += 1) await request("/api/admin/overview");
  const stillOpen = await request("/api/admin/overview", { headers: { "x-admin-secret": ADMIN } });
  check("signed-out admin page loads do not trigger a lockout", stillOpen.status === 200, String(stillOpen.status));
}

console.log("device secret tests passed: " + passed);
