// End to end Worker test with a real SQLite database standing in for D1.
//
//   node tests/test_worker_e2e.mjs
//
// Loads cloudflare_app/schema.sql into node:sqlite, adapts the D1 API surface
// (prepare, bind, first, all, run, batch), then drives the Worker through its
// public fetch handler. No Cloudflare account and no network are used, except
// that the sandbox sample path is exercised without a url so it never fetches.

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";
import { auditLead, classifyPhone, extractOwnerCandidates, hasPackPreset, rankChannels } from "../cloudflare_app/src/audit_engine.js";
import { workspaceHtml, hqHtml, pageHtml } from "../cloudflare_app/src/html_assets.js";
import { makeD1, openDatabase, seedPacks } from "./lib/d1_sqlite.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "..", "cloudflare_app", "public");
const hasPublicFrontend = existsSync(publicDir);
const schema = readFileSync(join(here, "..", "cloudflare_app", "schema.sql"), "utf8");

const HOST = "https://rentasweep.test";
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

async function request(env, path, options = {}) {
  const url = HOST + path;
  const pending = [];
  const response = await worker.fetch(
    new Request(url, {
      method: options.method || "GET",
      headers: options.headers || {},
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    env,
    { waitUntil(promise) { pending.push(Promise.resolve(promise)); } }
  );
  // Await deferred work so telemetry and background writes are observable.
  if (pending.length) await Promise.all(pending);
  return response;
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

const db = openDatabase(process.env.RENTASWEEP_TEST_DB || ":memory:");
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
  LATEST_VERSION: "1.0.0",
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
  check("latest version advertised", data.payload.latest_version === "1.0.0");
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
        variant_name: "RentaSweep PRO",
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
  check("install.sh served", shell.status === 200 && shellBody.includes("RentaSweep"));
  check("install.sh points at rentasweep-releases", shellBody.includes("RENTAGONE/rentasweep-releases") && !shellBody.toLowerCase().includes("renta" + "scout"));
  check("install.sh handles macOS with an isolated venv", shellBody.includes("Darwin") && shellBody.includes("python3") && shellBody.includes(".rentasweep/venv") && shellBody.includes(".local/bin/rentasweep"));
  check("install.sh avoids Linux package managers and uses pbcopy/open cleanly", !shellBody.includes("apt-get") && !shellBody.includes(" pkg ") && shellBody.includes("pbcopy") && shellBody.includes("open "));
  check("install.sh mentions the version", shellBody.includes("1.0.0"));

  const ps1 = await request(env, "/install.ps1");
  const ps1Body = await ps1.text();
  check("install.ps1 served", ps1.status === 200 && ps1Body.includes("rentasweep.exe"));
  check("install.ps1 points at rentasweep-releases", ps1Body.includes("RENTAGONE/rentasweep-releases") && !ps1Body.toLowerCase().includes("renta" + "scout"));

  const health = await request(env, "/api/health");
  const healthBody = await health.json();
  check("health endpoint", health.status === 200 && healthBody.version === "1.0.0");

  const preflight = await worker.fetch(
    new Request(HOST + "/api/session", { method: "OPTIONS", headers: { origin: HOST } }),
    env,
    { waitUntil() {} }
  );
  check("OPTIONS preflight answers 204", preflight.status === 204);
}

// -------------------------------------- multi-channel country router

{
  check("PH routes messenger first", __test.channelsForCountry("PH")[0] === "messenger");
  check("BD routes whatsapp first", __test.channelsForCountry("BD")[0] === "whatsapp");
  check("US routes sms first", __test.channelsForCountry("US")[0] === "sms");
  check("JP routes line first", __test.channelsForCountry("JP")[0] === "line");
  check("VN routes zalo first", __test.channelsForCountry("VN")[0] === "zalo");
  check("unknown country falls back to whatsapp", __test.channelsForCountry("ZZ")[0] === "whatsapp");
  const links = __test.extractChannelLinks('<a href="https://m.me/smile">chat</a><a href="viber://chat?number=63917">v</a>');
  check("extracts m.me messenger link", links.messenger === "https://m.me/smile", JSON.stringify(links));
  check("extracts viber link", String(links.viber || "").startsWith("viber://"), JSON.stringify(links));
  check("normalizedDomain strips protocol and www", __test.normalizedDomain("https://www.Smile.example/path") === "smile.example");
}

// -------------------------------------- branches, isolation, DNC, proof

async function cookieFor(email) {
  const u = db.prepare("SELECT id, token_version FROM users WHERE email = ?").get(email);
  return "rs_session=" + (await __test.hmacHex(SECRET, u.id + ":" + (u.token_version || 1)));
}

{
  const ownerEmail = "owner_" + Date.now() + "@rentagone.test";
  const prov = await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { email: ownerEmail, plan: "OWNER", max_devices: 5 },
  });
  check("owner provisioned", prov.status === 200, String(prov.status));
  db.prepare("UPDATE users SET role = 'owner' WHERE email = ?").run(ownerEmail);
  const ownerCookie = await cookieFor(ownerEmail);
  const q = "?email=" + encodeURIComponent(ownerEmail);

  const mint = await request(env, "/api/branches/mint" + q, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: ownerCookie },
    body: { name: "Manila Branch", region_code: "PH", commission_split_pct: 20, monthly_lead_cap: 100 },
  });
  const mintData = await mint.json();
  check("branch minted", mint.status === 200 && mintData.branch_id > 0, JSON.stringify(mintData));
  check("branch channels default to PH order", mintData.branch.default_channels[0] === "messenger");
  const branchId = mintData.branch_id;

  const memberEmail = "rep_" + Date.now() + "@rentagone.test";
  const member = await request(env, "/api/branches/members" + q, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: ownerCookie },
    body: { branch_id: branchId, email: memberEmail, role: "rep" },
  });
  const memberData = await member.json();
  check("branch member minted with OTP", member.status === 200 && /^\d{6}$/.test(memberData.otp_code || ""), JSON.stringify(memberData));
  const memberRow = db.prepare("SELECT branch_id, role FROM users WHERE email = ?").get(memberEmail);
  check("member scoped to branch", Number(memberRow.branch_id) === branchId && memberRow.role === "rep");
  const memberCookie = await cookieFor(memberEmail);
  const mq = "?email=" + encodeURIComponent(memberEmail);

  // DNC: member suppresses a domain, then a sync of that domain is skipped.
  const dnc = await request(env, "/api/dnc" + mq, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: memberCookie },
    body: { domain: "https://dncskip.example", reason: "asked" },
  });
  check("DNC add accepted", dnc.status === 200, String(dnc.status));

  const syncMember = await request(env, "/api/leads/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await signedSync(memberEmail, [
      lead({ place_id: "ChIJdnc", site_url: "https://dncskip.example", phone: "+639171000000" }),
      lead({ place_id: "ChIJmember", site_url: "https://member.example", phone: "+639172000000", country: "Philippines", rating: 4.5, reviews: 60, track: "Track C", followers: 3000, views: 9000 }),
    ]),
  });
  const syncData = await syncMember.json();
  check("DNC domain skipped on sync", syncData.skipped_dnc === 1, JSON.stringify(syncData));
  check("DNC lead not stored", db.prepare("SELECT COUNT(*) AS c FROM leads WHERE normalized_domain = 'dncskip.example'").get().c === 0);
  const godRow = db.prepare("SELECT is_god_tier, primary_channel, channels_json FROM leads WHERE normalized_domain = 'member.example'").get();
  check("god-tier flag stored", Number(godRow.is_god_tier) === 1, JSON.stringify(godRow));
  check("member lead routed to PH channel", (() => { const ch = JSON.parse(godRow.channels_json || "[]"); return ch[0] === "messenger"; })(), godRow.channels_json);

  // Branch isolation: member list shows only their own branch leads.
  const mList = await request(env, "/api/leads" + mq + "&limit=50", { headers: { cookie: memberCookie } });
  const mData = await mList.json();
  check("member lead list scoped", mData.ok === true && mData.leads.every((l) => Number(l.branch_id) === branchId), JSON.stringify(mData.leads.map((l) => l.branch_id)));

  // Pitch + bulk + proof card on the member lead.
  const leadRow = db.prepare("SELECT id, proof_id FROM leads WHERE normalized_domain = 'member.example'").get();
  const pitch = await request(env, "/api/leads/pitch" + mq, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: memberCookie },
    body: { id: leadRow.id, language: "taglish" },
  });
  const pitchData = await pitch.json();
  check("pitch compiles", pitch.status === 200 && typeof pitchData.initial_pitch === "string" && pitchData.initial_pitch.length > 10, JSON.stringify(pitchData).slice(0, 120));
  check("pitch returns day3 and cold email", typeof pitchData.day3_followup === "string" && typeof pitchData.cold_email === "string");
  check("pitch footer carries APP_BRAND_NAME", typeof pitchData.footer === "string" && pitchData.footer.includes("RentaSweep"), String(pitchData.footer));

  const bulk = await request(env, "/api/leads/bulk" + mq, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: memberCookie },
    body: { ids: [leadRow.id], status: "Pitched" },
  });
  check("bulk status update accepted", bulk.status === 200, String(bulk.status));
  const afterBulk = db.prepare("SELECT pipeline_status, pitched_at FROM leads WHERE id = ?").get(leadRow.id);
  check("bulk set Pitched and pitched_at", afterBulk.pipeline_status === "Pitched" && afterBulk.pitched_at, JSON.stringify(afterBulk));

  const proof = await request(env, "/p/" + leadRow.proof_id);
  const proofHtml = await proof.text();
  check("proof card renders", proof.status === 200 && proofHtml.includes("<html"), String(proof.status));
  check("proof card watermark uses APP_BRAND_NAME", proofHtml.includes("RentaSweep"), proofHtml.slice(0, 120));
  check("proof card sends brand header", proof.headers.get("x-app-brand") === "RentaSweep", String(proof.headers.get("x-app-brand")));

  // View telemetry: the GET above ran its waitUntil update, so the row and the
  // read APIs must now report the view.
  const viewed = db.prepare("SELECT proof_views, last_viewed_at FROM leads WHERE id = ?").get(leadRow.id);
  check("proof view increments proof_views", Number(viewed.proof_views) === 1, JSON.stringify(viewed));
  check("proof view stamps last_viewed_at", typeof viewed.last_viewed_at === "string" && viewed.last_viewed_at.length >= 10, JSON.stringify(viewed));
  const listAfterView = await request(env, "/api/leads" + mq + "&limit=50", { headers: { cookie: memberCookie } });
  const listAfterData = await listAfterView.json();
  const viewedLead = (listAfterData.leads || []).find((l) => l.id === leadRow.id);
  check("lead list exposes proof_views", Boolean(viewedLead) && Number(viewedLead.proof_views) >= 1 && Boolean(viewedLead.last_viewed_at), JSON.stringify(viewedLead && { proof_views: viewedLead.proof_views }));
  const meAfterView = await request(env, "/api/auth/me" + mq, { headers: { cookie: memberCookie } });
  const meAfterData = await meAfterView.json();
  check("daily stats expose proof_views_today", meAfterData.ok === true && Number(meAfterData.daily_stats.proof_views_today) >= 1, JSON.stringify(meAfterData.daily_stats));

  // Branch summary math.
  const summary = await request(env, "/api/branches/summary" + q, { headers: { cookie: ownerCookie } });
  const sumData = await summary.json();
  check("branch summary returns branches", summary.status === 200 && sumData.branches.some((b) => b.branch_id === branchId), JSON.stringify(sumData).slice(0, 120));
  const own = sumData.branches.find((b) => b.branch_id === branchId);
  check("branch summary counts leads", own.leads >= 1, JSON.stringify(own));
  check("branch split math", own.split_payout === Math.round(own.closed_value * 0.2 * 100) / 100, JSON.stringify(own));

  // Upgrades request path.
  const up = await request(env, "/api/upgrades/request", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: { email: ownerEmail, plan: "AGENCY" },
  });
  check("upgrade request stored", up.status === 200, String(up.status));
  check("upgrade row present", db.prepare("SELECT COUNT(*) AS c FROM upgrade_requests WHERE email = ?").get(ownerEmail).c >= 1);

  // QA cleanup removes disposable rows.
  const qaEmail = "qa_" + Date.now() + "@rentagone.test";
  await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { email: qaEmail, plan: "FREE" },
  });
  const cleanup = await request(env, "/api/admin/qa/cleanup", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: {},
  });
  check("qa cleanup ran", cleanup.status === 200, String(cleanup.status));
  check("qa user removed", db.prepare("SELECT COUNT(*) AS c FROM users WHERE email = ?").get(qaEmail).c === 0);
}

// -------------------------------------- v7.2 worldwide audit upgrades

{
  const mobileBd = classifyPhone("+8801712345678", "BD");
  check("BD number classifies MOBILE", mobileBd.type === "MOBILE" && mobileBd.e164 === "+8801712345678", JSON.stringify(mobileBd));
  const landlineUk = classifyPhone("+442079460958", "GB");
  check("UK landline classifies FIXED_LINE", landlineUk.type === "FIXED_LINE", JSON.stringify(landlineUk));
  const tollFreeUs = classifyPhone("+18005551234", "US");
  check("US toll free classifies TOLL_FREE", tollFreeUs.type === "TOLL_FREE", JSON.stringify(tollFreeUs));
  check("pack preset detects PH", hasPackPreset("PH") === true && hasPackPreset("ZZ") === false);
  const globalOrder = rankChannels({}, [], "MOBILE");
  check("global fallback starts whatsapp then sms", globalOrder[0] === "whatsapp" && globalOrder[1] === "sms", JSON.stringify(globalOrder.slice(0, 4)));
  const noSite = auditLead({ business_name: "No Site Co" }, { html: "" });
  check("audit tags missing website", noSite.defect_codes.includes("NO_WEBSITE"), JSON.stringify(noSite.defect_codes));
  const richNoSite = auditLead({ business_name: "Rich Co", rating: 4.6, reviews: 80, website: "https://rich.wixsite.com/x" }, { html: "" });
  check("audit tags rich no website", richNoSite.defect_codes.includes("RICH_NO_WEBSITE"), JSON.stringify(richNoSite.defect_codes));
  const wp = auditLead({ business_name: "WP Co", website: "https://wp.example", ssl_ok: true, rating: 3 }, { html: "<html><link href='/wp-content/x.css'><body>hello</body></html>" });
  check("audit detects WordPress", wp.tech_stack === "WordPress", wp.tech_stack);
  check("audit tags missing CTA", wp.defect_codes.includes("NO_CTA"), JSON.stringify(wp.defect_codes));

  const v72Email = "v72owner_" + Date.now() + "@rentagone.test";
  await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { email: v72Email, plan: "OWNER", max_devices: 5 },
  });
  db.prepare("UPDATE users SET plan = 'OWNER', role = 'owner' WHERE email = ?").run(v72Email);
  const v72Cookie = await cookieFor(v72Email);
  const v72q = "?email=" + encodeURIComponent(v72Email);
  const v72row = db.prepare("SELECT id, referral_code FROM users WHERE email = ?").get(v72Email);

  const ref = await request(env, "/api/referrals" + v72q, { headers: { cookie: v72Cookie } });
  const refData = await ref.json();
  check("referral code is RS-REF", ref.status === 200 && /^RS-REF-[0-9A-F]{4}$/.test(refData.code || ""), JSON.stringify(refData));
  check("referral cap is five", refData.cap === 5 && refData.count === 0, JSON.stringify(refData));

  const meTier = await request(env, "/api/auth/me" + v72q, { headers: { cookie: v72Cookie, "x-preview-tier": "FREE" } });
  const meTierData = await meTier.json();
  check("OWNER preview header applies FREE", meTier.status === 200 && meTierData.plan === "FREE" && meTierData.preview_tier === "FREE", JSON.stringify({ plan: meTierData.plan }));
  check("hunt owner flag defaults off", meTierData.flags.hunt_owner_agency_enabled === false);

  const placeHash = "v72" + Date.now();
  db.prepare("INSERT INTO leads (user_id, place_hash, proof_id, business_name, zone, status, synced_at, phone, website) VALUES (?, ?, ?, 'V72 Co', 'Banani', 'LOCKED', ?, '+8801712345678', 'https://v72.example')").run(v72row.id, placeHash, "pf_" + placeHash, timestamp());
  const v72Lead = db.prepare("SELECT id FROM leads WHERE place_hash = ?").get(placeHash);

  const pitched = await request(env, "/api/leads/status", {
    method: "POST",
    headers: { "content-type": "application/json", "x-preview-tier": "FREE" },
    body: { email: v72Email, place_hash: placeHash, status: "Pitched" },
  });
  const pitchedData = await pitched.json();
  check("pitch schedules Day 2 follow up", pitched.status === 200 && pitchedData.followup_step === 1 && Boolean(pitchedData.next_followup_at), JSON.stringify(pitchedData));
  const step2 = await request(env, "/api/leads/status", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: { email: v72Email, place_hash: placeHash, status: "Pitched", advance_followup: true },
  });
  const step2Data = await step2.json();
  check("second step schedules Day 5", step2Data.followup_step === 2, JSON.stringify(step2Data));

  const noUrl = await request(env, "/api/leads/hunt-owner" + v72q, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v72Cookie },
    body: {},
  });
  check("hunt owner needs a url", noUrl.status === 400, String(noUrl.status));

  const blockedHook = await request(env, "/api/leads/push-webhook" + v72q, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v72Cookie },
    body: { ids: [v72Lead.id], url: "http://127.0.0.1/hook" },
  });
  check("webhook push blocks loopback", blockedHook.status === 400, String(blockedHook.status));

  const upg = await request(env, "/api/upgrades/request", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: { email: v72Email, plan: "PRO", method: "bkash", transaction_id: "TXN-V72" },
  });
  const upgData = await upg.json();
  check("manual upgrade accepts transaction_id", upg.status === 200 && upgData.transaction_id === "TXN-V72", JSON.stringify(upgData));
  check("manual upgrade lists four payment methods", Boolean(upgData.methods && upgData.methods.bkash && upgData.methods.nagad && upgData.methods.usdt && upgData.methods.payoneer));
  const adminQueue = await request(env, "/api/admin/upgrade-requests", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: {},
  });
  const adminData = await adminQueue.json();
  check("admin queue exposes transaction_id", (adminData.requests || []).some((r) => r.transaction_id === "TXN-V72"), JSON.stringify(adminData.requests || []).slice(0, 140));
}

// -------------------------------------- v7.2 waterfall, hot view, referrals

{
  const owners = extractOwnerCandidates("<h3>Jane Doe</h3><p>Founder</p><p>Contact our team today</p>");
  check("owner hunter extracts name and title", owners.some((o) => o.name === "Jane Doe" && o.title === "Founder"), JSON.stringify(owners));

  const wfEmail = "v72wf_" + Date.now() + "@rentagone.test";
  await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { email: wfEmail, plan: "OWNER", max_devices: 3 },
  });
  const wfSync = await request(env, "/api/leads/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await signedSync(wfEmail, [
      lead({
        place_id: "ChIJwf" + Date.now(),
        name: "London Legal Co",
        phone: "+442079460958",
        country: "United Kingdom",
        country_code: "GB",
        site_url: "https://londonlegal.example",
        homepage_html: "<html><body><a href='tel:+447911123456'>Call us</a><a href='mailto:hi@londonlegal.example'>Email</a></body></html>",
      }),
    ]),
  });
  check("waterfall sync accepted", wfSync.status === 200, String(wfSync.status));
  const wfRow = db.prepare("SELECT phone_type, reception_number, secondary_phone, primary_channel, outreach_url, money_leak_summary, tech_stack FROM leads WHERE normalized_domain = 'londonlegal.example'").get();
  check("landline tagged FIXED_LINE", wfRow.phone_type === "FIXED_LINE", JSON.stringify(wfRow));
  check("reception number kept", wfRow.reception_number === "+442079460958", String(wfRow.reception_number));
  check("secondary mobile found in HTML", wfRow.secondary_phone === "+447911123456", String(wfRow.secondary_phone));
  check("mobile promoted to WhatsApp", wfRow.primary_channel === "whatsapp", String(wfRow.primary_channel));
  check("outreach url is wa.me", String(wfRow.outreach_url || "").startsWith("https://wa.me/447911123456"), String(wfRow.outreach_url));
  check("money leak summary is plain English", String(wfRow.money_leak_summary || "").length > 20, String(wfRow.money_leak_summary));

  const wfLead = db.prepare("SELECT id, proof_id FROM leads WHERE normalized_domain = 'londonlegal.example'").get();
  await request(env, "/p/" + wfLead.proof_id);
  const hot = db.prepare("SELECT hot_view, proof_views FROM leads WHERE id = ?").get(wfLead.id);
  check("first view flags HOT_VIEW", Number(hot.hot_view) === 1 && Number(hot.proof_views) >= 1, JSON.stringify(hot));

  const wfCookie = await cookieFor(wfEmail);
  const wfq = "?email=" + encodeURIComponent(wfEmail);
  const freeCard = await request(env, "/p/" + wfLead.proof_id + wfq, { headers: { cookie: wfCookie, "x-preview-tier": "FREE" } });
  const freeHtml = await freeCard.text();
  check("FREE proof card keeps the badge", freeHtml.includes("Audited with RentaSweep"), freeHtml.slice(0, 160));
  const paidCard = await request(env, "/p/" + wfLead.proof_id + wfq, { headers: { cookie: wfCookie, "x-preview-tier": "PRO" } });
  const paidHtml = await paidCard.text();
  check("paid proof card drops the badge", !paidHtml.includes("Audited with RentaSweep"), paidHtml.slice(0, 160));
  check("proof card shows the money leak", paidHtml.includes("What this costs"));

  // Referral credit: referrer earns 50 unlocks after the referred user pairs a
  // device and completes a first sync. Cap is five per account.
  const refCode = "RS-REF-A1B2";
  const referrerEmail = "refsrc_" + Date.now() + "@rentagone.test";
  const referredEmail = "refnew_" + Date.now() + "@rentagone.test";
  db.prepare("INSERT INTO users (email, plan, referral_code, created_at) VALUES (?, 'FREE', ?, ?)").run(referrerEmail, refCode, timestamp());
  db.prepare("INSERT INTO users (email, plan, referral_code, referred_by, created_at) VALUES (?, 'FREE', 'RS-REF-C3D4', ?, ?)").run(referredEmail, refCode, timestamp());
  const referredRow = db.prepare("SELECT id FROM users WHERE email = ?").get(referredEmail);
  db.prepare("INSERT INTO devices (device_hash, user_id, device_name, trial_claimed, last_seen_at) VALUES (?, ?, 'cli', 0, ?)").run("dev_" + Date.now(), referredRow.id, timestamp());
  const refSync = await request(env, "/api/leads/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await signedSync(referredEmail, [lead({ place_id: "ChIJref" + Date.now(), site_url: "https://reflead.example" })]),
  });
  check("referred user sync accepted", refSync.status === 200, String(refSync.status));
  const referrerRow = db.prepare("SELECT bonus_unlocks, referrals_count FROM users WHERE email = ?").get(referrerEmail);
  check("referrer earns 50 unlocks", Number(referrerRow.bonus_unlocks) === 50 && Number(referrerRow.referrals_count) === 1, JSON.stringify(referrerRow));
  const refLedger = db.prepare("SELECT COUNT(*) AS c FROM referrals WHERE referrer_user_id = (SELECT id FROM users WHERE email = ?)").get(referrerEmail);
  check("referral ledger row written", Number(refLedger.c) === 1, JSON.stringify(refLedger));
}

// -------------------------------------- integration pass A (web UI + worker)

{
  const config = await request(env, "/api/config");
  const configData = await config.json();
  check("public config answers", config.status === 200 && configData.ok === true, String(config.status));
  check("config carries payment instructions", typeof configData.payment_instructions === "string" && configData.payment_instructions.length > 10);
  check("config carries four payment rails", Boolean(configData.payment_methods && configData.payment_methods.bkash && configData.payment_methods.nagad && configData.payment_methods.usdt && configData.payment_methods.payoneer));

  const deviceRedirect = await request(env, "/workspace/device?code=RS-1234");
  const deviceRedirectBody = await deviceRedirect.text();
  check("workspace device link serves the device page", deviceRedirect.status === 200 && deviceRedirectBody.includes("Approve a device"), String(deviceRedirect.status));

  const dncEmail = "dnccli_" + Date.now() + "@rentagone.test";
  await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { email: dncEmail, plan: "PRO" },
  });
  const signedGet = await request(env, "/api/dnc?" + await signedListQuery({ email: dncEmail }));
  check("DNC accepts a signed query", signedGet.status === 200, String(signedGet.status));
  const dncBody = { email: dncEmail, domain: "https://signed-dnc.example", phone: "+8801712000999", timestamp: timestamp(), nonce: nonce() };
  dncBody.signature = await __test.hmacHex(SECRET, __test.canonical(dncBody));
  const signedPost = await request(env, "/api/dnc", { method: "POST", headers: { "content-type": "application/json" }, body: dncBody });
  check("DNC accepts a signed body", signedPost.status === 200, String(signedPost.status));
  const dncRow = db.prepare("SELECT COUNT(*) AS c FROM dnc_list WHERE normalized_domain = 'signed-dnc.example'").get();
  check("signed DNC entry stored", Number(dncRow.c) === 1, JSON.stringify(dncRow));
  const badSig = await request(env, "/api/dnc", { method: "POST", headers: { "content-type": "application/json" }, body: { email: dncEmail, domain: "bad.example", timestamp: timestamp(), nonce: nonce(), signature: "0".repeat(64) } });
  check("DNC rejects a bad signature", badSig.status === 401, String(badSig.status));

  const tagsEmail = "tags_" + Date.now() + "@rentagone.test";
  await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { email: tagsEmail, plan: "PRO" },
  });
  const tagsSync = await request(env, "/api/leads/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await signedSync(tagsEmail, [
      lead({
        place_id: "ChIJtags" + Date.now(),
        name: "Tag Parity Co",
        phone: "+442079460958",
        country: "United Kingdom",
        country_code: "GB",
        site_url: "https://tagparity.example",
        homepage_html: "<html><body><a href='tel:+447911123456'>Mobile</a></body></html>",
      }),
    ]),
  });
  check("tag parity sync accepted", tagsSync.status === 200, String(tagsSync.status));
  const tagsRow = db.prepare("SELECT defect_flags_json FROM leads WHERE normalized_domain = 'tagparity.example'").get();
  const tagsJson = String((tagsRow && tagsRow.defect_flags_json) || "[]");
  check("lead carries RECEPTION tag", tagsJson.includes("RECEPTION"), tagsJson.slice(0, 160));
  check("lead carries DIRECT_MOBILE tag", tagsJson.includes("DIRECT_MOBILE"), tagsJson.slice(0, 160));

  if (hasPublicFrontend) {
    const ui = readFileSync(join(publicDir, "ui.js"), "utf8");
    check("ui.js shares sniper labels", ui.includes("'AD BURN'") && ui.includes("'RICH NO SITE'") && ui.includes("'DIRECT MOBILE'") && ui.includes("'RECEPTION'"));
    const ws = readFileSync(join(publicDir, "workspace.html"), "utf8");
    check("workspace pre-fills the pair code", ws.includes("state.pendingCode") && ws.includes("openCliPairing") && ws.includes("RS-[A-Z0-9]{3,8}"));
    check("workspace focuses Approve after the code arrives", ws.includes("qs('#cli-submit').focus()") && ws.includes("RS.tabs.select(el.toolTabs, 'cli')"));
    check("workspace calls the real device approval endpoint", ws.includes("/api/auth/device/approve"));
    check("workspace renders config payment rails", ws.includes("up-pay") && ws.includes("RS.config()") && ws.includes("RS.paymentRails"));
  }
}

// ------------------------------------------------ integration pass v2 wiring

{
  const v2Email = "v2wired_" + Date.now() + "@rentagone.test";
  await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { email: v2Email, plan: "PRO", max_devices: 4 },
  });
  const v2Cookie = await cookieFor(v2Email);
  const v2Query = "?email=" + encodeURIComponent(v2Email);
  const v2Sync = await request(env, "/api/leads/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await signedSync(v2Email, [
      lead({
        place_id: "ChIJv2" + Date.now(),
        name: "V2 Wiring Co",
        site_url: "https://v2wiring.example",
        country: "United Kingdom",
        country_code: "GB",
      }),
    ]),
  });
  check("v2 fixture lead sync accepted", v2Sync.status === 200, String(v2Sync.status));
  const v2Row = db.prepare("SELECT id, proof_id, place_hash FROM leads WHERE normalized_domain = 'v2wiring.example'").get();
  db.prepare("UPDATE leads SET defect_flags_json = ? WHERE id = ?").run(
    JSON.stringify([{ code: "BURNING_AD_SPEND" }, { code: "RICH_NO_WEBSITE" }, { code: "DIRECT_MOBILE" }, { code: "RECEPTION" }]),
    v2Row.id
  );

  // Sniper tags: the stored backend defects render as the exact four codes.
  const v2List = await request(env, "/api/leads" + v2Query + "&limit=50", { headers: { cookie: v2Cookie } });
  const v2ListData = await v2List.json();
  const v2Lead = (v2ListData.leads || []).find((item) => item.id === v2Row.id) || {};
  const expectedTags = ["BURNING_AD_SPEND", "RICH_NO_WEBSITE", "DIRECT_MOBILE", "RECEPTION"];
  check("leads list exposes stored sniper_tags", Array.isArray(v2Lead.sniper_tags) && expectedTags.every((tag) => v2Lead.sniper_tags.includes(tag)), JSON.stringify(v2Lead.sniper_tags));
  check("sniper_tags keep all four codes once each", v2Lead.sniper_tags && v2Lead.sniper_tags.length === 4, JSON.stringify(v2Lead.sniper_tags));
  check("fresh lead is not followup due", v2Lead.followup_due === false, JSON.stringify(v2Lead.followup_due));

  // Single status updates accept every v2 CRM status and return pitched_at.
  const statuses = ["New", "Replied", "Demo", "Closed", "Lost"];
  for (const status of statuses) {
    const res = await request(env, "/api/leads/status", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: v2Cookie },
      body: { email: v2Email, id: v2Row.id, status },
    });
    const data = await res.json();
    check("single status accepts " + status, res.status === 200 && data.status === status, JSON.stringify(data));
  }
  const pitchedRes = await request(env, "/api/leads/status", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v2Cookie },
    body: { email: v2Email, id: v2Row.id, status: "Pitched" },
  });
  const pitchedBody = await pitchedRes.json();
  check("Pitched status returns pitched_at timestamp", pitchedRes.status === 200 && typeof pitchedBody.pitched_at === "string" && !Number.isNaN(Date.parse(pitchedBody.pitched_at)), JSON.stringify(pitchedBody));
  check("Pitched status is not yet followup due", pitchedBody.followup_due === false);

  // Three or more days in Pitched flips the followup badge on GET /api/leads.
  const oldStamp = new Date(Date.now() - 4 * 86400000).toISOString().replace(/\.\d{3}Z$/, "Z");
  db.prepare("UPDATE leads SET pitched_at = ? WHERE id = ?").run(oldStamp, v2Row.id);
  const dueList = await request(env, "/api/leads" + v2Query + "&limit=50&status=Pitched", { headers: { cookie: v2Cookie } });
  const dueData = await dueList.json();
  const dueLead = (dueData.leads || []).find((item) => item.id === v2Row.id) || {};
  check("Pitched lead 3+ days old is followup due", dueLead.followup_due === true && dueLead.pitched_at === oldStamp, JSON.stringify({ due: dueLead.followup_due, at: dueLead.pitched_at }));
  const demoFilter = await request(env, "/api/leads" + v2Query + "&status=Demo", { headers: { cookie: v2Cookie } });
  check("Demo status filter answers", demoFilter.status === 200, String(demoFilter.status));

  // Bulk update accepts v2 statuses and suppress sends Lost plus DNC entries.
  const bulkSuppress = await request(env, "/api/leads/bulk", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v2Cookie },
    body: {
      email: v2Email,
      ids: [v2Row.id],
      status: "Lost",
      suppress: [{ domain: "v2-suppressed.example", phone: "+8801712000123" }],
    },
  });
  const bulkSuppressData = await bulkSuppress.json();
  const afterSuppress = db.prepare("SELECT pipeline_status FROM leads WHERE id = ?").get(v2Row.id);
  const dncSuppressed = db.prepare("SELECT COUNT(*) AS c FROM dnc_list WHERE normalized_domain = 'v2-suppressed.example'").get();
  check("bulk suppress accepts Lost", bulkSuppress.status === 200 && bulkSuppressData.updated === 1 && bulkSuppressData.suppressed === 1, JSON.stringify(bulkSuppressData));
  check("bulk Lost stored on the lead", afterSuppress.pipeline_status === "Lost", String(afterSuppress.pipeline_status));
  check("bulk suppress writes the DNC entry", Number(dncSuppressed.c) === 1, JSON.stringify(dncSuppressed));
  const bulkPitch = await request(env, "/api/leads/bulk", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v2Cookie },
    body: { email: v2Email, ids: [v2Row.id], status: "Demo" },
  });
  check("bulk update accepts Demo", bulkPitch.status === 200, String(bulkPitch.status));
  const badStatus = await request(env, "/api/leads/status", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v2Cookie },
    body: { email: v2Email, id: v2Row.id, status: "NotAStatus" },
  });
  check("unknown status stays rejected", badStatus.status === 400, String(badStatus.status));

  // Config shape for the v2 portal: four copyable rails, uppercase prices, flags.
  const v2ConfigRes = await request(env, "/api/config");
  const configData = await v2ConfigRes.json();
  check("config has four payment_rails", Array.isArray(configData.payment_rails) && configData.payment_rails.length === 4, JSON.stringify(configData.payment_rails));
  const railNames = (configData.payment_rails || []).map((r) => r.name);
  check("payment rails are bKash, Nagad, USDT and Payoneer", ["bKash", "Nagad", "USDT", "Payoneer"].every((n) => railNames.includes(n)), JSON.stringify(railNames));
  check("every rail has a string account field", (configData.payment_rails || []).every((r) => typeof r.account === "string"), JSON.stringify(configData.payment_rails));
  const emptyRails = (configData.payment_rails || []).filter((r) => !r.account);
  check("empty payment rails never show a support email inside the number field", emptyRails.every((r) => !String(r.account).includes("@") && r.number === "" && r.configured === false && String(r.note).includes("Live number via support@rentasweep.com")), JSON.stringify(emptyRails));
  const railEnv = { ...env, PAY_BKASH_NUMBER: "", PAY_NAGAD_NUMBER: "", PAY_USDT_ADDRESS: "", PAY_PAYONEER_EMAIL: "support@rentasweep.com" };
  const railRes = await request(railEnv, "/api/config");
  const railData = await railRes.json();
  const payoneerRail = (railData.payment_rails || []).find((r) => r.name === "Payoneer") || {};
  const bkashRail = (railData.payment_rails || []).find((r) => r.name === "bKash") || {};
  check("Payoneer stays configured and copyable while empty rails stay empty", payoneerRail.configured === true && payoneerRail.account === "support@rentasweep.com" && bkashRail.configured === false && bkashRail.number === "", JSON.stringify({ payoneerRail, bkashRail }));
  check("prices use the uppercase keys the v2 portal reads", typeof configData.prices.PRO === "string" && typeof configData.prices.AGENCY === "string" && configData.prices.FREE === "$0", JSON.stringify(configData.prices));
  check("config carries uppercase feature_flags", configData.feature_flags && typeof configData.feature_flags.PUBLIC_SIGNUP_ENABLED === "boolean");

  // Upgrade submit takes four fields with no referral requirement.
  const trx = "V2TXN" + Date.now();
  const upgrade = await request(env, "/api/upgrades/request", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v2Cookie },
    body: { email: v2Email, plan: "PRO", method: "bKash", transaction_id: trx },
  });
  const upgradeData = await upgrade.json();
  check("upgrade submit accepts email, plan, method and transaction_id", upgrade.status === 200 && upgradeData.status === "PENDING" && upgradeData.transaction_id === trx, JSON.stringify(upgradeData));
  const upgradeRow = db.prepare("SELECT plan, method, transaction_id, status FROM upgrade_requests WHERE transaction_id = ?").get(trx);
  check("upgrade request stored without a referral field", Boolean(upgradeRow) && upgradeRow.status === "PENDING" && upgradeRow.plan === "PRO", JSON.stringify(upgradeRow));

  // Device pairing: both URLs open the workspace, approval works with a cookie
  // and with email only (inline sign in).
  const deepLink = await request(env, "/workspace?code=RS-1234");
  const deepBody = await deepLink.text();
  check("workspace?code opens the workspace with the prefill script", deepLink.status === 200 && deepBody.includes("state.pendingCode") && deepBody.includes("openCliPairing"));
  const deviceLink = await request(env, "/workspace/device?code=RS-1234");
  const deviceLinkBody = await deviceLink.text();
  check("workspace/device serves the device page with the same code", deviceLink.status === 200 && deviceLinkBody.includes("Approve a device") && deviceLinkBody.includes("code-readout"), String(deviceLink.status));
  const startA = await request(env, "/api/auth/device/start", { method: "POST", headers: { "content-type": "application/json" }, body: { device_id: "v2dev-a-" + Date.now(), os_info: "test" } });
  const startAData = await startA.json();
  const approveA = await request(env, "/api/auth/device/approve", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v2Cookie },
    body: { user_code: startAData.user_code, email: v2Email },
  });
  check("device approve works for an already signed in browser", approveA.status === 200 && (await approveA.json()).approved === true, JSON.stringify(startAData));
  const startB = await request(env, "/api/auth/device/start", { method: "POST", headers: { "content-type": "application/json" }, body: { device_id: "v2dev-b-" + Date.now(), os_info: "test" } });
  const startBData = await startB.json();
  const approveB = await request(env, "/api/auth/device/approve", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: { user_code: startBData.user_code, email: v2Email },
  });
  check("device approve works right after inline sign in", approveB.status === 200 && (await approveB.json()).approved === true);

  // Clean HTML routes resolve to the server-rendered template snapshots and
  // unknown paths get the branded 404.
  const cleanRoutes = {
    "/login": pageHtml["/login"], "/signup": pageHtml["/signup"], "/verify": pageHtml["/verify"],
    "/logout": pageHtml["/logout"], "/device": pageHtml["/device"], "/workspace": workspaceHtml,
    "/hq": hqHtml, "/docs": pageHtml["/docs"], "/changelog": pageHtml["/changelog"],
    "/status": pageHtml["/status"], "/privacy": pageHtml["/privacy"], "/terms": pageHtml["/terms"],
  };
  let cleanOk = true;
  for (const [cleanPath, want] of Object.entries(cleanRoutes)) {
    const res = await request(env, cleanPath);
    const body = await res.text();
    if (res.status !== 200 || !String(res.headers.get("content-type")).includes("text/html") || body !== want) {
      cleanOk = false;
      console.log("route mismatch", cleanPath, res.status);
    }
  }
  check("all twelve clean HTML paths serve their matching template", cleanOk);
  const missing = await request(env, "/this-route-does-not-exist");
  const missingBody = await missing.text();
  check("unknown route serves the branded 404 page", missing.status === 404 && missingBody.includes("404") && missingBody.toLowerCase().includes("rentasweep"), missingBody.slice(0, 120));
  const apiMissing = await request(env, "/api/definitely-missing");
  check("/api/* unknown route stays JSON 404", apiMissing.status === 404 && (await apiMissing.json()).ok === false);
  const proof = await request(env, "/p/" + v2Row.proof_id);
  check("SSR proof card still renders", proof.status === 200 && (await proof.text()).includes("Friction score"));

  // Sandbox rate limit response maps to limited, not down.
  const wrangler = readFileSync(join(here, "..", "cloudflare_app", "wrangler.toml"), "utf8");
  check("wrangler serves 404.html on unknown routes", wrangler.includes('not_found_handling = "404-page"'));
  const statusPage = pageHtml["/status"];
  check("status page maps 429 to limited", statusPage.includes("RATE_LIMITED") && statusPage.includes("e.status === 429") && statusPage.includes("'limited'"));
  let limited = false;
  for (let i = 0; i < 15 && !limited; i += 1) {
    const res = await request(env, "/api/sandbox", { headers: { "cf-connecting-ip": "203.0.113.9" } });
    if (res.status === 429) {
      const data = await res.json();
      limited = data.code === "RATE_LIMITED";
    }
  }
  check("sandbox rate limit answers 429 with RATE_LIMITED code", limited);

  // Legal copy carries a real support email and explicit refund terms.
  const privacy = pageHtml["/privacy"];
  const terms = pageHtml["/terms"];
  check("privacy lists the support email", privacy.includes("support@rentasweep.com"));
  check("terms lists the support email", terms.includes("support@rentasweep.com"));
  check("terms carry an explicit refund policy", terms.includes("Refund policy") && terms.includes("14 days") && terms.includes("7 days") && terms.includes("10 business days"));

  // Source hygiene checks need the v2 frontend files. They run in the full
  // repo and are skipped when only the backend archive is unpacked.
  if (hasPublicFrontend) {
    const publicFiles = readdirSync(publicDir).filter((f) => /\.(html|css|js|json|svg)$/.test(f));
    let clean = true;
    for (const name of publicFiles) {
      const text = readFileSync(join(publicDir, name), "utf8");
      if (text.includes(String.fromCharCode(8212)) || text.includes(String.fromCharCode(8211)) || text.includes("!" + "!")) { clean = false; console.log("dash or double bang", name); }
      if (/linear-gradient|radial-gradient|conic-gradient/i.test(text)) { clean = false; console.log("gradient", name); }
      if (/#10b981/i.test(text)) { clean = false; console.log("old green", name); }
      if (/<select[\s>]/i.test(text)) { clean = false; console.log("native select", name); }
      if (/(^|[^A-Za-z0-9_$])(alert|confirm|prompt)\s*\(/i.test(text.replace(/confirmDialog/g, ""))) { clean = false; console.log("native dialog", name); }
      if (text.toLowerCase().includes("renta" + "scout") || /\bfiber\b/i.test(text)) { clean = false; console.log("banned word", name); }
    }
    check("v2 frontend is free of banned markup, dashes and old brand", clean);
    const uiSource = readFileSync(join(publicDir, "ui.js"), "utf8");
    check("ui.js sniper fallback reads the backend defect codes", uiSource.includes("BURNING_AD_SPEND") && uiSource.includes("RICH_NO_WEBSITE") && uiSource.includes("DIRECT_MOBILE") && uiSource.includes("RECEPTION") && uiSource.includes("sniper_tags"));
    const devicePage = readFileSync(join(publicDir, "device.html"), "utf8");
    check("device page calls the same approval endpoint", devicePage.includes("/api/auth/device/approve"));
    check("ui.js sends the session email on every API call", uiSource.includes("url.pathname.indexOf('/api/') === 0"));
  } else {
    console.log("note: cloudflare_app/public not present, frontend source checks skipped");
  }
}

// -------------------------------------- Pass 1 core stability checks

{
  // Fresh D1 with no schema loaded: provision must migrate and answer 200.
  const freshDb = openDatabase(":memory:");
  const freshEnv = { ...env, DB: makeD1(freshDb) };
  const freshEmail = "fresh_" + Date.now() + "@example.com";
  const prov = await request(freshEnv, "/api/admin/users/provision", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "198.51.100.20" },
    body: { email: freshEmail, plan: "PRO", max_devices: 3 },
  });
  const provData = await prov.json();
  check(
    "provision works on a fresh D1 with no schema loaded",
    prov.status === 200 && provData.ok === true && provData.email === freshEmail && provData.plan === "PRO" && provData.user_id > 0 && provData.max_devices === 3 && /^\d{6}$/.test(String(provData.code || "")) && String(provData.magic_url || "").includes("/verify?magic="),
    JSON.stringify(provData).slice(0, 240)
  );
  const freshRow = freshDb.prepare("SELECT email, plan, license_key, referral_code FROM users WHERE email = ?").get(freshEmail);
  check("fresh provision row stored in D1 with license and referral codes", Boolean(freshRow) && freshRow.plan === "PRO" && Boolean(freshRow.license_key) && Boolean(freshRow.referral_code), JSON.stringify(freshRow));
  const verifyCode = await request(freshEnv, "/api/auth/verify", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.21" },
    body: { email: freshEmail, code: provData.code },
  });
  const verifyCodeData = await verifyCode.json();
  check(
    "provision code verifies through /api/auth/verify",
    verifyCode.status === 200 && verifyCodeData.ok === true && verifyCodeData.email === freshEmail && String(verifyCode.headers.get("set-cookie") || "").includes("rs_session="),
    JSON.stringify(verifyCodeData)
  );
  const magicEmail = "magic_" + Date.now() + "@example.com";
  const provMagic = await request(freshEnv, "/api/admin/users/provision", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "198.51.100.22" },
    body: { email: magicEmail, plan: "PRO", max_devices: 2 },
  });
  const provMagicData = await provMagic.json();
  const magicUrl = new URL(provMagicData.magic_url);
  const rawMagic = magicUrl.searchParams.get("magic");
  check(
    "provision magic_url points at /verify with a 32 byte token and email",
    provMagic.status === 200 && magicUrl.pathname === "/verify" && Boolean(rawMagic) && rawMagic.length === 64 && magicUrl.searchParams.get("email") === magicEmail,
    String(provMagicData.magic_url)
  );
  const verifyMagic = await request(freshEnv, "/api/auth/verify", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.23" },
    body: { magic: rawMagic, email: magicEmail },
  });
  const verifyMagicData = await verifyMagic.json();
  check(
    "provision magic token verifies through /api/auth/verify",
    verifyMagic.status === 200 && verifyMagicData.ok === true && verifyMagicData.email === magicEmail,
    JSON.stringify(verifyMagicData)
  );
  freshDb.close();
}

{
  // POST /api/sandbox: live audit for a custom city and custom niche, plus
  // graceful fallback when the target refuses the edge fetch.
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (target) => {
    if (String(target).includes("blocked.example")) throw new Error("blocked by target");
    return new Response("<!doctype html><html><head><title>Test</title></head><body><h1>Test</h1></body></html>", { status: 200, headers: { "content-type": "text/html" } });
  };
  try {
    const liveRes = await request(env, "/api/sandbox", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.30" },
      body: { url: "https://example.test/custom", city: "Lisbon, Portugal", country: "PT", niche: "Custom Niche XYZ" },
    });
    const liveData = await liveRes.json();
    check(
      "POST /api/sandbox runs a live audit for custom city and niche",
      liveRes.status === 200 && liveData.ok === true && liveData.live === true && liveData.audit && typeof liveData.audit.friction_score === "number" && liveData.niche === "Custom Niche XYZ" && liveData.city === "Lisbon, Portugal",
      JSON.stringify(liveData).slice(0, 240)
    );
    const blockedRes = await request(env, "/api/sandbox", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.31" },
      body: { url: "https://blocked.example", city: "Nowhere", niche: "Anything" },
    });
    const blockedData = await blockedRes.json();
    check(
      "POST /api/sandbox falls back gracefully when the target blocks bots",
      blockedRes.status === 200 && blockedData.ok === true && blockedData.audit && blockedData.audit.facts && blockedData.audit.facts.fetched === false && Boolean(blockedData.audit.facts.error),
      JSON.stringify(blockedData).slice(0, 240)
    );
  } finally {
    globalThis.fetch = realFetch;
  }
}

{
  // Self serve FREE signup creates the account and sets a working cookie.
  const signupEmail = "free_" + Date.now() + "@example.com";
  const signupRes = await request(env, "/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.40" },
    body: { email: signupEmail, name: "Free User" },
  });
  const signupData = await signupRes.json();
  const signupCookie = String(signupRes.headers.get("set-cookie") || "");
  check(
    "POST /api/auth/signup creates an active FREE user and sets a cookie",
    signupRes.status === 200 && signupData.ok === true && signupData.created === true && signupData.plan === "FREE" && signupData.redirect === "/workspace" && signupCookie.includes("rs_session=") && signupCookie.includes("SameSite=Lax"),
    JSON.stringify(signupData)
  );
  const signupRow = db.prepare("SELECT email, plan, status FROM users WHERE email = ?").get(signupEmail);
  check("signup row stored as active FREE", Boolean(signupRow) && signupRow.plan === "FREE" && signupRow.status === "active", JSON.stringify(signupRow));
  const meRes = await request(env, "/api/auth/me?email=" + encodeURIComponent(signupEmail), { headers: { cookie: signupCookie.split(";")[0] } });
  const meData = await meRes.json();
  check("signup cookie authenticates /api/auth/me", meRes.status === 200 && meData.ok === true && meData.email === signupEmail, JSON.stringify(meData).slice(0, 140));
  const againRes = await request(env, "/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.41" },
    body: { email: signupEmail },
  });
  const againData = await againRes.json();
  check(
    "signup for an existing email answers existing",
    againRes.status === 200 && againData.ok === true && againData.existing === true && againData.message === "Account already exists. Sign in with your 6 digit code or magic link.",
    JSON.stringify(againData)
  );
}

{
  // One tap device approval with a new email when public signup is on.
  const envOpen = { ...env, PUBLIC_SIGNUP_ENABLED: "true" };
  const devPage = await request(env, "/workspace/device?code=RS-1234");
  const devHtml = await devPage.text();
  check("/workspace/device?code=RS-1234 serves HTTP 200", devPage.status === 200 && devHtml.includes("Approve a device") && devHtml.includes("device-form"), String(devPage.status));
  const startRes = await request(env, "/api/auth/device/start", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.50" },
    body: { device_id: "onetap-" + Date.now(), os_info: "test" },
  });
  const startData = await startRes.json();
  const oneEmail = "onetap_" + Date.now() + "@example.com";
  const approveRes = await request(envOpen, "/api/auth/device/approve", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.51" },
    body: { user_code: startData.user_code, email: oneEmail },
  });
  const approveData = await approveRes.json();
  const approveCookie = String(approveRes.headers.get("set-cookie") || "");
  check(
    "one tap device approve creates a FREE account and session cookie",
    approveRes.status === 200 && approveData.ok === true && approveData.approved === true && approveData.email === oneEmail && approveData.plan === "FREE" && approveCookie.includes("rs_session="),
    JSON.stringify(approveData)
  );
  const pollRes = await request(envOpen, "/api/auth/device/poll", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.52" },
    body: { device_code: startData.device_code },
  });
  const pollData = await pollRes.json();
  check("one tap approve wakes the CLI poll", pollRes.status === 200 && pollData.status === "approved" && pollData.email === oneEmail && pollData.plan === "FREE", JSON.stringify(pollData));
}

{
  const seed = await request(env, "/p/seedpf78014", { headers: { "user-agent": "Mozilla/5.0 (test browser)" } });
  const seedHtml = await seed.text();
  check("/p/seedpf78014 renders the sample proof card", seed.status === 200 && seedHtml.includes("Friction score") && seedHtml.includes("Apex Commercial HVAC"), String(seed.status));

  const adminSummary = await request(env, "/api/branches/summary", { headers: { "x-admin-secret": ADMIN } });
  const adminSumData = await adminSummary.json();
  check("branch summary authenticates with x-admin-secret", adminSummary.status === 200 && adminSumData.ok === true && Array.isArray(adminSumData.branches), JSON.stringify(adminSumData).slice(0, 140));
  const noAuthSummary = await request(env, "/api/branches/summary");
  check("branch summary without auth stays 401", noAuthSummary.status === 401, String(noAuthSummary.status));
}

// --------------------------------------------------------------------- done

const leakCheck = db
  .prepare("SELECT COUNT(*) AS total FROM leads WHERE payload_json LIKE '%est_monthly_leak%'")
  .get();
check("no stored lead carries a revenue estimate", Number(leakCheck.total) === 0, String(leakCheck.total));

db.close();
console.log("");
console.log("worker e2e tests passed: " + passed);
