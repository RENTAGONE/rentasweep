// End to end Worker test with a real SQLite database standing in for D1.
//
//   node tests/test_worker_e2e.mjs
//
// Loads cloudflare_app/schema.sql into node:sqlite, adapts the D1 API surface
// (prepare, bind, first, all, run, batch), then drives the Worker through its
// public fetch handler. No Cloudflare account and no network are used, except
// that the sandbox sample path is exercised without a url so it never fetches.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";
import { makeD1, openDatabase, seedPacks } from "./lib/d1_sqlite.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(here, "..", "cloudflare_app", "schema.sql"), "utf8");

const HOST = "https://rentascout.test";
const SECRET = "e2e-session-secret";
const ADMIN = "e2e-admin-secret";
const LS_SECRET = "e2e-lemon-secret";

let passed = 0;
function check(name, condition, detail) {
  assert.ok(condition, name + (detail ? ": " + detail : ""));
  passed += 1;
  console.log("ok " + name);
}

// Minimal edge cache so the pack read path runs unmodified.
const cacheStore = new Map();
globalThis.caches = {
  default: {
    async match(request) {
      const hit = cacheStore.get(String(request.url));
      if (!hit) return undefined;
      return new Response(hit, { headers: { "content-type": "application/json" } });
    },
    async put(request, response) {
      cacheStore.set(String(request.url), await response.text());
    },
    async delete(request) {
      cacheStore.delete(String(request.url));
      return true;
    },
  },
};

function timestamp() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function nonce() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function signed(body) {
  const signature = await __test.hmacHex(SECRET, __test.canonical(body));
  return { ...body, signature };
}

function request(env, path, options = {}) {
  const url = HOST + path;
  return worker.fetch(
    new Request(url, {
      method: options.method || "GET",
      headers: options.headers || {},
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    env,
    { waitUntil() {} }
  );
}

function lead(overrides = {}) {
  return {
    place_id: "ChIJ" + nonce().slice(0, 8),
    name: "Smile Dental Studio",
    phone: "+880 1712-345678",
    zone: "Banani",
    country: "Bangladesh",
    track: "Track B",
    tier: "Tier-1",
    rating: 4.2,
    reviews: 24,
    site_url: "https://smile.example",
    ssl_ok: true,
    mobile_ready: true,
    site_load_seconds: 1.4,
    conversion_path: "form,booking",
    missing_ai_schema: false,
    ad_pixels: [],
    ...overrides,
  };
}

const db = openDatabase(process.env.RENTASCOUT_TEST_DB || ":memory:");
db.exec(schema);

const pack = {
  slug: "dhaka_bd",
  name: "Dhaka, Bangladesh",
  country: "Bangladesh",
  country_code: "+880",
  currency: "BDT",
  zones: [
    { number: 1, name: "Banani", tier: "Tier-1", coords: "@23.79000,90.40000,15z", coverage_priority: 1 },
    { number: 2, name: "Gulshan", tier: "Tier-1", coords: "@23.78000,90.41000,15z", coverage_priority: 2 },
  ],
};
seedPacks(db, JSON.stringify({ packs: [pack] }), timestamp());

const env = {
  DB: makeD1(db),
  SESSION_HMAC_SECRET: SECRET,
  ADMIN_SECRET: ADMIN,
  LATEST_VERSION: "7.1.2",
  LS_WEBHOOK_SECRET: LS_SECRET,
  DISCORD_WEBHOOK: "",
  PUBLIC_ORIGIN: HOST,
};

const email = "buyer@example.com";

// ------------------------------------------------------------------ session

{
  const response = await request(env, "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: {
      action: "session",
      email,
      license_key: "",
      device_id: "device-aaa",
      device_name: "test",
      timestamp: timestamp(),
      nonce: nonce(),
      requested_country: "dhaka_bd",
    },
  });
  check("unsigned session request rejected", response.status === 401);
  const body = await response.json();
  check("unsigned error is explicit", body.error === "request signature required", body.error);
}

let firstSession = null;
{
  const body = await signed({
    action: "session",
    email,
    license_key: "",
    device_id: "device-aaa",
    device_name: "test",
    timestamp: timestamp(),
    nonce: nonce(),
    requested_country: "dhaka_bd",
  });
  const response = await request(env, "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  check("signed session accepted", response.status === 200, String(response.status));
  const data = await response.json();
  check("session ok flag", data.ok === true);
  check("plan is FREE for a new email", data.payload.account.plan === "FREE");
  check("latest version advertised", data.payload.latest_version === "7.1.2");
  check("quota limit is 15", data.payload.quota.limit === 15);
  check("one pack unlocked", data.payload.unlocked_packs.length === 1);
  const zones = data.payload.unlocked_packs[0].zones;
  check("canary shifted the 5th decimal", zones[0].coords !== pack.zones[0].coords, zones[0].coords);
  check("canary stays within one metre", /^@23\.79\d{3},90\.40\d{3},15z$/.test(zones[0].coords), zones[0].coords);

  const expected = await __test.hmacHex(SECRET, __test.canonical(data.payload));
  check("response signature verifies", expected === data.signature);
  firstSession = data.payload;
}

{
  const replay = await signed({
    action: "session",
    email,
    license_key: "",
    device_id: "device-aaa",
    device_name: "test",
    timestamp: timestamp(),
    nonce: "replay-nonce",
    requested_country: "dhaka_bd",
  });
  const first = await request(env, "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: replay,
  });
  check("first use of a nonce accepted", first.status === 200);
  const second = await request(env, "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: replay,
  });
  const data = await second.json();
  check("nonce replay rejected", second.status === 401 && /replay/.test(data.error), data.error);
}

{
  const stale = await signed({
    action: "session",
    email,
    license_key: "",
    device_id: "device-aaa",
    timestamp: "2020-01-01T00:00:00Z",
    nonce: nonce(),
  });
  const response = await request(env, "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: stale,
  });
  check("stale timestamp rejected", response.status === 401);
}

// ------------------------------------------------------------------ devices

{
  const other = await signed({
    action: "session",
    email,
    license_key: "",
    device_id: "device-bbb",
    device_name: "second",
    timestamp: timestamp(),
    nonce: nonce(),
  });
  const response = await request(env, "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: other,
  });
  check("second device allowed", response.status === 200);

  const third = await signed({
    action: "session",
    email,
    license_key: "",
    device_id: "device-ccc",
    device_name: "third",
    timestamp: timestamp(),
    nonce: nonce(),
  });
  const denied = await request(env, "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: third,
  });
  const data = await denied.json();
  check("third device blocked", denied.status === 403, String(denied.status));
  check("device error names the limit", /Device limit/.test(data.error), data.error);

  const stolen = await signed({
    action: "session",
    email: "second@example.com",
    license_key: "",
    device_id: "device-aaa",
    device_name: "stolen",
    timestamp: timestamp(),
    nonce: nonce(),
  });
  const blocked = await request(env, "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: stolen,
  });
  check("device hash cannot join a second account", blocked.status === 403);
}

// ------------------------------------------------- score, redact, and quota

async function signedSync(email, leads) {
  const body = { email, leads, timestamp: timestamp(), nonce: nonce() };
  body.signature = await __test.hmacHex(SECRET, __test.canonical(body));
  return body;
}

async function signedListQuery(params) {
  const query = { ...params, timestamp: timestamp(), nonce: nonce() };
  query.signature = await __test.hmacHex(SECRET, __test.canonical(query));
  return new URLSearchParams(query).toString();
}

async function score(leads) {
  const body = {
    payload: {
      email,
      plan: "FREE",
      device_id: "device-aaa",
      timestamp: timestamp(),
      nonce: nonce(),
      leads,
    },
  };
  body.signature = await __test.hmacHex(SECRET, __test.canonical(body.payload));
  const response = await request(env, "/api/score-and-filter", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  return { status: response.status, data: await response.json() };
}

{
  const godLead = lead({
    place_id: "ChIJgod",
    track: "Track C",
    followers: 12000,
    views: 88000,
    site_url: "",
    ssl_ok: false,
    mobile_ready: false,
    conversion_path: "none",
    missing_ai_schema: true,
    capability_tier: "",
  });
  const plain = lead({ place_id: "ChIJplain" });
  const { status, data } = await score([godLead, plain]);
  check("score endpoint accepted", status === 200, String(status));
  check("track B lead unlocked", data.unlocked.length === 1, String(data.unlocked.length));
  check("track C god lead locked", data.locked.length === 1, String(data.locked.length));
  const hidden = data.locked[0];
  check("locked row has no name", hidden.name === "" || hidden.business_name === "", hidden.name);
  check("locked row has no phone", hidden.phone === "", hidden.phone);
  check("locked row has no socials", !hidden.fb_url && !hidden.instagram_url);
  check("locked row keeps a teaser", /^\[LOCKED GOD-TIER\]/.test(hidden.teaser), hidden.teaser);
  check("locked row buckets followers", /12K\+ Followers/.test(hidden.teaser), hidden.teaser);
  check("locked row drops the raw follower count", hidden.followers === undefined);
  check("locked row keeps a friction score", hidden.friction_score === 100);
}

{
  // Start the quota window clean so this block tests the daily cap alone.
  db.prepare("UPDATE users SET daily_used = 0, daily_reset_at = ? WHERE email = ?").run(
    new Date().toISOString().slice(0, 10),
    email
  );
  const fifteen = [];
  for (let index = 0; index < 16; index += 1) {
    fifteen.push(lead({ place_id: "ChIJquota" + index, name: "Clinic " + index }));
  }
  const { data } = await score(fifteen);
  check("free plan unlocks exactly 15", data.unlocked.length === 15, String(data.unlocked.length));
  check("the 16th is redacted", data.locked.length === 1, String(data.locked.length));
  const row = db.prepare("SELECT daily_used FROM users WHERE email = ?").get(email);
  check("daily usage recorded", Number(row.daily_used) === 15, String(row.daily_used));
}

{
  db.prepare("UPDATE users SET plan = 'PRO' WHERE email = ?").run(email);
  const many = [];
  for (let index = 0; index < 16; index += 1) {
    many.push(lead({ place_id: "ChIJpro" + index, name: "Pro Clinic " + index }));
  }
  const { data } = await score(many);
  check("pro plan unlocks all rows", data.unlocked.length === 16, String(data.unlocked.length));
  check("pro plan reports PRO", data.plan === "PRO", data.plan);
}

// -------------------------------------------------------------------- leads

{
  const unsigned = await request(env, "/api/leads/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: { email, leads: [lead({ place_id: "ChIJunsigned" })] },
  });
  check("unsigned lead sync rejected", unsigned.status === 401, String(unsigned.status));

  const response = await request(env, "/api/leads/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await signedSync(email, [lead({ place_id: "ChIJsync1", site_url: "https://sync1.example", phone: "+880 1712-111111" }), lead({ place_id: "ChIJsync2", site_url: "https://sync2.example", phone: "+880 1712-222222" })]),
  });
  const data = await response.json();
  check("signed lead sync accepted", response.status === 200, String(response.status));
  check("lead sync counted two rows", data.synced === 2, String(data.synced));

  const unsignedList = await request(env, "/api/leads?email=" + encodeURIComponent(email));
  check("unsigned lead list rejected", unsignedList.status === 401, String(unsignedList.status));

  const query = await signedListQuery({ email, limit: "10" });
  const listed = await request(env, "/api/leads?" + query);
  const body = await listed.json();
  check("signed lead list returns rows", body.ok === true && body.leads.length === 2, String(body.leads && body.leads.length));
  check("listed row carries friction", typeof body.leads[0].friction_score === "number");
  check("listed row has no revenue estimate", body.leads[0].est_monthly_leak === undefined);

  const tampered = query.replace("limit=10", "limit=200");
  const tamperedResponse = await request(env, "/api/leads?" + tampered);
  check("tampered lead query rejected", tamperedResponse.status === 401, String(tamperedResponse.status));

  const unknownQuery = await signedListQuery({ email: "nobody@example.com" });
  const unknown = await request(env, "/api/leads?" + unknownQuery);
  check("signed list rejects unknown email", unknown.status === 403, String(unknown.status));
}

// ---------------------------------------------------------------- payments

{
  const submit = await request(env, "/api/payments/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: { email, trx_id: "TRX123456", plan: "AGENCY", amount: "BDT 6500" },
  });
  const data = await submit.json();
  check("manual payment queued", submit.status === 200 && data.status === "PENDING", JSON.stringify(data));

  const duplicate = await request(env, "/api/payments/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: { email, trx_id: "TRX123456", plan: "AGENCY", amount: "BDT 6500" },
  });
  check("duplicate TRX rejected", duplicate.status === 409);

  const denied = await request(env, "/api/admin/overview");
  check("admin without secret is rejected", denied.status === 403);
  const wrong = await request(env, "/api/admin/overview", { headers: { "x-admin-secret": "nope" } });
  check("admin with wrong secret is rejected", wrong.status === 403);

  const overview = await request(env, "/api/admin/overview", { headers: { "x-admin-secret": ADMIN } });
  const stats = await overview.json();
  check("admin overview returns counts", overview.status === 200 && stats.ok === true);
  check("overview sees the pending payment", stats.pending_payments === 1, String(stats.pending_payments));
  check("overview lists the queue", stats.queue.length === 1 && stats.queue[0].trx_id === "TRX123456");

  const approve = await request(env, "/api/admin/payments/approve", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { id: stats.queue[0].id },
  });
  const approved = await approve.json();
  check("approval mints a license key", approve.status === 200 && /^RG7-/.test(approved.license_key), approved.license_key);
  check("approval sets AGENCY", approved.plan === "AGENCY", approved.plan);

  const row = db.prepare("SELECT plan, license_key FROM users WHERE email = ?").get(email);
  check("D1 stores the new plan", row.plan === "AGENCY", row.plan);
  check("D1 stores the minted key", /^RG7-/.test(row.license_key || ""), row.license_key);

  const reset = await request(env, "/api/admin/devices/reset", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { email },
  });
  const resetBody = await reset.json();
  check("device reset clears slots", reset.status === 200 && resetBody.removed === 2, JSON.stringify(resetBody));

  const revoke = await request(env, "/api/admin/keys/revoke", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { email },
  });
  check("revoke downgrades to FREE", revoke.status === 200);
  const after = db.prepare("SELECT plan, license_key FROM users WHERE email = ?").get(email);
  check("revoke clears the key", after.plan === "FREE" && after.license_key === null, JSON.stringify(after));
}

// -------------------------------------------------------- webhook and packs

{
  const payload = {
    meta: { event_name: "order_created" },
    data: {
      id: "order-991",
      attributes: {
        user_email: "webhook@example.com",
        status: "paid",
        total: "2900",
        variant_name: "RentaScout PRO",
        order_number: "LS-991",
      },
    },
  };
  // The buyer must exist before a webhook can bind a key to them.
  db.prepare(
    "INSERT INTO users (email, name, plan, created_at) VALUES (?, ?, 'FREE', ?)"
  ).run("webhook@example.com", "Webhook Buyer", timestamp());

  const raw = JSON.stringify(payload);
  const signature = await __test.hmacHex(LS_SECRET, raw);
  const response = await worker.fetch(
    new Request(HOST + "/api/webhooks/lemonsqueezy", {
      method: "POST",
      headers: { "content-type": "application/json", "x-signature": signature },
      body: raw,
    }),
    env,
    { waitUntil() {} }
  );
  const data = await response.json();
  check("webhook with valid signature accepted", response.status === 200, String(response.status));
  check("webhook mints a PRO key", data.plan === "PRO" && /^RG7-/.test(data.license_key), JSON.stringify(data));

  const bad = await worker.fetch(
    new Request(HOST + "/api/webhooks/lemonsqueezy", {
      method: "POST",
      headers: { "content-type": "application/json", "x-signature": "deadbeef" },
      body: raw,
    }),
    env,
    { waitUntil() {} }
  );
  check("webhook with bad signature rejected", bad.status === 401);

  const upload = await request(env, "/api/admin/packs", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { packs: [{ ...pack, slug: "us_general", name: "United States" }] },
  });
  const uploaded = await upload.json();
  check("pack upload accepted", upload.status === 200 && uploaded.zones === 2, JSON.stringify(uploaded));

  const packs = db.prepare("SELECT COUNT(*) AS total FROM country_packs").get();
  check("D1 now holds two packs", Number(packs.total) === 2, String(packs.total));
}

// ------------------------------------------------------- sandbox, installers

{
  const sample = await request(env, "/api/sandbox?niche=dental&city=Dhaka");
  const data = await sample.json();
  check("sandbox sample is labelled", data.ok === true && data.sample === true);
  check("sandbox sample returns blind cards", data.teasers.length === 2);
  check("sandbox teaser has no business name", /^\[LOCKED /.test(data.teasers[0].teaser), data.teasers[0].teaser);

  const shell = await request(env, "/install.sh");
  const shellBody = await shell.text();
  check("install.sh served", shell.status === 200 && shellBody.includes("rentagone"));
  check("install.sh registers rg", shellBody.includes("rg"));
  check("install.sh mentions the version", shellBody.includes("7.1.2"));

  const ps1 = await request(env, "/install.ps1");
  const ps1Body = await ps1.text();
  check("install.ps1 served", ps1.status === 200 && ps1Body.includes("rentagone.exe"));

  const health = await request(env, "/api/health");
  const healthBody = await health.json();
  check("health endpoint", health.status === 200 && healthBody.version === "7.1.2");

  const preflight = await worker.fetch(
    new Request(HOST + "/api/session", { method: "OPTIONS", headers: { origin: HOST } }),
    env,
    { waitUntil() {} }
  );
  check("OPTIONS preflight answers 204", preflight.status === 204);
}

// --------------------------------------------------------------------- done

const leakCheck = db
  .prepare("SELECT COUNT(*) AS total FROM leads WHERE payload_json LIKE '%est_monthly_leak%'")
  .get();
check("no stored lead carries a revenue estimate", Number(leakCheck.total) === 0, String(leakCheck.total));

db.close();
console.log("");
console.log("worker e2e tests passed: " + passed);
