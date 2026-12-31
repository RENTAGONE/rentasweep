// End to end Worker test with a real SQLite database standing in for D1.
//
//   node tests/test_worker_e2e.mjs
//
// Loads cloudflare_app/schema.sql into node:sqlite, adapts the D1 API surface
// (prepare, bind, first, all, run, batch), then drives the Worker through its
// public fetch handler. No Cloudflare account and no network are used, except
// that the sandbox sample path is exercised without a url so it never fetches.

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";
import { auditLead, classifyPhone, extractOwnerCandidates, hasPackPreset, rankChannels } from "../cloudflare_app/src/audit_engine.js";
import { hqHtml } from "../cloudflare_app/src/html_assets.js";
import { makeD1, openDatabase, seedPacks } from "./lib/d1_sqlite.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "..", "cloudflare_app", "public");
const hasPublicFrontend = existsSync(publicDir);
const retiredPublicFiles = ["workspace.html", "login.html", "signup.html", "verify.html", "device.html", "docs.html", "status.html", "privacy.html", "terms.html", "changelog.html", "lists.js"];
const ASSET_TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png" };
const ASSETS = {
  async fetch(input) {
    const req = new Request(input);
    const pathname = decodeURIComponent(new URL(req.url).pathname);
    const rel = normalize(pathname).replace(/^([/\\])+/, "");
    const file = resolve(publicDir, rel);
    if (!file.startsWith(publicDir) || !existsSync(file) || !statSync(file).isFile()) {
      return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
    }
    return new Response(readFileSync(file), { status: 200, headers: { "content-type": ASSET_TYPES[extname(file)] || "application/octet-stream" } });
  },
};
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
  const headers = { ...(options.headers || {}) };
  if (!options.noOrigin && !Object.prototype.hasOwnProperty.call(headers, "origin")) {
    headers.origin = HOST;
  }
  const response = await worker.fetch(
    new Request(url, {
      method: options.method || "GET",
      headers,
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
  ASSETS,
  SESSION_HMAC_SECRET: SECRET,
  ADMIN_SECRET: ADMIN,
  LATEST_VERSION: "1.0.0",
  LS_WEBHOOK_SECRET: LS_SECRET,
  DISCORD_WEBHOOK: "",
  PUBLIC_ORIGIN: HOST,
  PAYMENTS_ENABLED: "true",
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
  check("install.sh points at the public main source archive", shellBody.includes("RENTAGONE/rentasweep/archive/refs/heads/main.tar.gz") && !shellBody.toLowerCase().includes("renta" + "scout"));
  check("install.sh handles macOS with an isolated venv", shellBody.includes("Darwin") && shellBody.includes("python3") && shellBody.includes(".rentasweep/venv") && shellBody.includes(".local/bin/rentasweep"));
  check("install.sh avoids Linux package managers and uses pbcopy/open cleanly", !shellBody.includes("apt-get") && !shellBody.includes(" pkg ") && shellBody.includes("pbcopy") && shellBody.includes("open "));
  check("install.sh mentions the version", shellBody.includes("1.0.0"));

  const ps1 = await request(env, "/install.ps1");
  const ps1Body = await ps1.text();
  check("install.ps1 served", ps1.status === 200 && ps1Body.includes("rentasweep-client.tar.gz") && ps1Body.includes("rentasweep.cmd"));
  check("install.ps1 points at the public main source archive", ps1Body.includes("RENTAGONE/rentasweep/archive/refs/heads/main.tar.gz") && !ps1Body.toLowerCase().includes("renta" + "scout"));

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
  return "rs_session=" + u.id + "." + (await __test.hmacHex(SECRET, u.id + ":" + (u.token_version || 1)));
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
  const realInviteFetch = globalThis.fetch;
  let inviteMail = null;
  let memberCookie = "";
  try {
    globalThis.fetch = async (target, options = {}) => {
      if (/brevo\.com|resend\.com/.test(String(target))) {
        try { inviteMail = JSON.parse(options.body); } catch (err) { inviteMail = null; }
        return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "content-type": "application/json" } });
      }
      return realInviteFetch(target, options);
    };
    const inviteEnv = { ...env, BREVO_API_KEY: "e2e-brevo-key" };
    const member = await request(inviteEnv, "/api/branches/members" + q, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie },
      body: { branch_id: branchId, email: memberEmail, role: "rep" },
    });
    const memberData = await member.json();
    check("branch invitation creates the new member without returning credentials", member.status === 200 && memberData.invited === true && memberData.otp_code === undefined && memberData.magic_url === undefined, JSON.stringify(memberData));
    const mailText = String((inviteMail && (inviteMail.textContent || inviteMail.text)) || "");
    const linkMatch = mailText.match(/https?:\/\/[^\s]+\/verify\?magic=[^\s]+/);
    const magicLink = linkMatch ? new URL(linkMatch[0]) : null;
    check("invitation email magic link goes to /verify", Boolean(magicLink) && magicLink.pathname === "/verify" && Boolean(magicLink.searchParams.get("magic")) && Boolean(magicLink.searchParams.get("email")), mailText.slice(0, 80));
    const verifyInvite = await request(env, "/api/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.190" },
      body: { magic: magicLink ? magicLink.searchParams.get("magic") : "", email: memberEmail },
    });
    const verifyInviteData = await verifyInvite.json();
    memberCookie = String(verifyInvite.headers.get("set-cookie") || "").split(";")[0];
    check("invited member magic link verifies into a session", verifyInvite.status === 200 && verifyInviteData.ok === true && memberCookie.startsWith("rs_session="), JSON.stringify(verifyInviteData));
  } finally {
    globalThis.fetch = realInviteFetch;
  }
  const memberRow = db.prepare("SELECT branch_id, role FROM users WHERE email = ?").get(memberEmail);
  check("member scoped to branch", Number(memberRow.branch_id) === branchId && memberRow.role === "rep");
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
    headers: { "content-type": "application/json", cookie: ownerCookie },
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
    headers: { "content-type": "application/json", cookie: v72Cookie, "x-preview-tier": "FREE" },
    body: { email: v72Email, place_hash: placeHash, status: "Pitched" },
  });
  const pitchedData = await pitched.json();
  check("pitch schedules Day 2 follow up", pitched.status === 200 && pitchedData.followup_step === 1 && Boolean(pitchedData.next_followup_at), JSON.stringify(pitchedData));
  const step2 = await request(env, "/api/leads/status", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v72Cookie },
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
    headers: { "content-type": "application/json", cookie: v72Cookie },
    body: { email: v72Email, plan: "PRO", method: "bkash", transaction_id: "TXN-V72" },
  });
  const upgData = await upg.json();
  check("manual upgrade accepts transaction_id", upg.status === 200 && upgData.transaction_id === "TXN-V72", JSON.stringify(upgData));
  check("manual upgrade lists four payment methods with the Payoneer Gmail and no old support address", Boolean(upgData.methods && upgData.methods.bkash && upgData.methods.nagad && upgData.methods.usdt && upgData.methods.payoneer && upgData.methods.payoneer.email === "rentasweep.app@gmail.com") && !JSON.stringify(upgData.methods).includes("support@rentasweep.com"), JSON.stringify(upgData.methods));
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
  check("config carries four payment methods with the Payoneer Gmail and no old support address", Boolean(configData.payment_methods && configData.payment_methods.bkash && configData.payment_methods.nagad && configData.payment_methods.usdt && configData.payment_methods.payoneer && configData.payment_methods.payoneer.email === "rentasweep.app@gmail.com") && !JSON.stringify(configData.payment_methods).includes("support@rentasweep.com"));

  const deviceRedirect = await request(env, "/workspace/device?code=RS-1234");
  const deviceRedirectBody = await deviceRedirect.text();
  const builtPublicHtml = readFileSync(join(publicDir, "index.html"), "utf8");
  check("workspace device link serves the canonical React site shell", deviceRedirect.status === 200 && deviceRedirectBody === builtPublicHtml && String(deviceRedirect.headers.get("cache-control")) === "no-cache", String(deviceRedirect.status));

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
    check("retired legacy pages and lists.js are absent from the active public tree", retiredPublicFiles.every((f) => !existsSync(join(publicDir, f))) && !existsSync(join(here, "..", "legacy_frontend")), retiredPublicFiles.filter((f) => existsSync(join(publicDir, f))).join(","));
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

  // Status updates that omit note/deal fields must not erase stored values.
  db.prepare("UPDATE leads SET notes = ?, deal_value = ?, deal_currency = ? WHERE id = ?").run("keep-me", 2500, "USD", v2Row.id);
  const keepRes = await request(env, "/api/leads/status", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v2Cookie },
    body: { email: v2Email, id: v2Row.id, status: "Pitched" },
  });
  const keepBody = await keepRes.json();
  const keptRow = db.prepare("SELECT notes, deal_value, deal_currency, pipeline_status FROM leads WHERE id = ?").get(v2Row.id);
  check("status update without note/deal fields preserves notes and deal value", keepRes.status === 200 && keptRow.notes === "keep-me" && Number(keptRow.deal_value) === 2500 && keptRow.deal_currency === "USD" && keptRow.pipeline_status === "Pitched" && keepBody.note === "keep-me" && keepBody.deal_value === 2500 && keepBody.deal_currency === "USD", JSON.stringify({ keepBody, keptRow }));
  const clearRes = await request(env, "/api/leads/status", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v2Cookie },
    body: { email: v2Email, id: v2Row.id, status: "Pitched", note: "", deal_value: 0, deal_currency: "" },
  });
  const clearedRow = db.prepare("SELECT notes, deal_value, deal_currency FROM leads WHERE id = ?").get(v2Row.id);
  check("status update clears note/deal only when the fields are sent", clearRes.status === 200 && clearedRow.notes === "" && Number(clearedRow.deal_value) === 0 && clearedRow.deal_currency === "", JSON.stringify(clearedRow));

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
  const dupFirst = await request(env, "/api/dnc", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v2Cookie },
    body: { domain: "v2-dup.example", reason: "first" },
  });
  const dupSecond = await request(env, "/api/dnc", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v2Cookie },
    body: { domain: "v2-dup.example", reason: "again" },
  });
  const dupSecondData = await dupSecond.json();
  const dupCount = db.prepare("SELECT COUNT(*) AS c FROM dnc_list WHERE user_id = (SELECT id FROM users WHERE email = ?) AND normalized_domain = 'v2-dup.example'").get(v2Email);
  check("DNC add dedupes the same domain for one user", dupFirst.status === 200 && dupSecond.status === 200 && dupSecondData.duplicate === true && Number(dupCount.c) === 1, JSON.stringify({ dupSecondData, dupCount }));
  const dncOtherEmail = "dncother_" + Date.now() + "@rentagone.test";
  await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: { email: dncOtherEmail, plan: "PRO" },
  });
  const dncOtherCookie = await cookieFor(dncOtherEmail);
  const delOther = await request(env, "/api/dnc/delete", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: dncOtherCookie },
    body: { ids: [dupSecondData.id] },
  });
  const delOtherData = await delOther.json();
  const delOwn = await request(env, "/api/dnc/delete", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: v2Cookie },
    body: { ids: [dupSecondData.id] },
  });
  const delOwnData = await delOwn.json();
  const dupAfterDelete = db.prepare("SELECT COUNT(*) AS c FROM dnc_list WHERE user_id = (SELECT id FROM users WHERE email = ?) AND normalized_domain = 'v2-dup.example'").get(v2Email);
  check("DNC delete removes only the owner's entry", delOther.status === 200 && delOtherData.deleted === 0 && delOwn.status === 200 && delOwnData.deleted === 1 && Number(dupAfterDelete.c) === 0, JSON.stringify({ delOtherData, delOwnData, dupAfterDelete }));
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
  const payoneerRail = (configData.payment_rails || []).find((r) => r.name === "Payoneer") || {};
  check("support email is the current Gmail and the old support address never appears", configData.support_email === "rentasweep.app@gmail.com" && payoneerRail.account === "rentasweep.app@gmail.com" && payoneerRail.configured === true && !JSON.stringify(configData).includes("support@rentasweep.com"), JSON.stringify({ support: configData.support_email, payoneer: payoneerRail }));
  const emptyRails = (configData.payment_rails || []).filter((r) => !r.account);
  check("empty payment rails stay empty and say they are not configured", emptyRails.every((r) => r.number === "" && r.configured === false && r.note === "Not configured yet."), JSON.stringify(emptyRails));
  const railEnv = { ...env, PAY_BKASH_NUMBER: "person@example.com", PAY_NAGAD_NUMBER: "", PAY_USDT_ADDRESS: "TAddress123", PAY_PAYONEER_EMAIL: "rentasweep.app@gmail.com" };
  const railRes = await request(railEnv, "/api/config");
  const railData = await railRes.json();
  const bkashRail = (railData.payment_rails || []).find((r) => r.name === "bKash") || {};
  const usdtRail = (railData.payment_rails || []).find((r) => r.name === "USDT") || {};
  const payoneerLive = (railData.payment_rails || []).find((r) => r.name === "Payoneer") || {};
  check("an email in a phone or wallet field is hidden while USDT and the Payoneer Gmail show", bkashRail.configured === false && bkashRail.account === "" && usdtRail.configured === true && usdtRail.account === "TAddress123" && payoneerLive.account === "rentasweep.app@gmail.com" && !JSON.stringify(railData.payment_rails).includes("support@rentasweep.com"), JSON.stringify(railData.payment_rails));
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

  // Device pairing: /workspace stays the React workspace, and both device URLs
  // open the canonical React device screen which reads ?code= and posts user_code.
  const deepLink = await request(env, "/workspace?code=RS-1234");
  const deepBody = await deepLink.text();
  const builtWorkspaceHtml = readFileSync(join(publicDir, "workspace", "index.html"), "utf8");
  check("workspace?code opens the canonical React workspace shell", deepLink.status === 200 && deepBody === builtWorkspaceHtml, String(deepLink.status));
  const deviceLink = await request(env, "/workspace/device?code=RS-1234");
  const deviceLinkBody = await deviceLink.text();
  const deviceSiteHtml = readFileSync(join(publicDir, "index.html"), "utf8");
  check("workspace/device serves the canonical React device route shell", deviceLink.status === 200 && deviceLinkBody === deviceSiteHtml && String(deviceLink.headers.get("cache-control")) === "no-cache", String(deviceLink.status));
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
  check("device approve without a session is rejected", approveB.status === 401 && (await approveB.json()).ok === false);

  // Canonical routes serve the built React entries; old /next/ and .html URLs
  // redirect to the canonical routes; unknown paths get the branded 404.
  const builtSiteHtml = readFileSync(join(publicDir, "index.html"), "utf8");
  const builtShellHtml = readFileSync(join(publicDir, "workspace", "index.html"), "utf8");
  const cleanRoutes = {
    "/login": builtSiteHtml, "/signup": builtSiteHtml, "/verify": builtSiteHtml,
    "/logout": builtSiteHtml, "/device": builtSiteHtml, "/workspace": builtShellHtml,
    "/docs": builtSiteHtml, "/changelog": builtSiteHtml, "/status": builtSiteHtml,
    "/privacy": builtSiteHtml, "/terms": builtSiteHtml, "/workspace/device": builtSiteHtml,
  };
  // Public routes get a Worker-written head (title, description, share tags) for
  // the requested path. The body and scripts must still be the built shell.
  const sameShell = (body, shell) => body.slice(body.indexOf("<body")) === shell.slice(shell.indexOf("<body"));
  let cleanOk = true;
  for (const [cleanPath, want] of Object.entries(cleanRoutes)) {
    const res = await request(env, cleanPath);
    const body = await res.text();
    if (res.status !== 200 || !String(res.headers.get("content-type")).includes("text/html") || !sameShell(body, want)) {
      cleanOk = false;
      console.log("route mismatch", cleanPath, res.status);
    }
  }
  check("all canonical public paths serve the React site and workspace entries", cleanOk);
  const termsRoute = await request(env, "/terms");
  const termsBody = await termsRoute.text();
  check("public routes carry their own title and share tags", termsBody.includes("<title>Terms of service | RentaSweep</title>") && termsBody.includes('<meta property="og:title" content="Terms of service | RentaSweep"') && termsBody.includes('<link rel="canonical" href="') && termsBody.includes("/terms\""));
  for (const retiredPath of ["/next/", "/next/assets/whatever.js", "/workspace.html", "/login.html", "/app", "/app.html"]) {
    const retired = await request(env, retiredPath);
    const retiredBody = await retired.text();
    check("retired URL returns branded 404 with no redirect: " + retiredPath, retired.status === 404 && !retired.headers.get("location") && retiredBody.includes("404"), String(retired.status) + " " + retired.headers.get("location"));
  }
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
  check("wrangler runs the worker first for /hq, /hq.html and /admin routes", wrangler.includes('run_worker_first') && wrangler.includes('"/hq"') && wrangler.includes('"/hq/*"') && wrangler.includes('"/hq.html"') && wrangler.includes('"/admin"') && wrangler.includes('"/admin/*"') && wrangler.includes('"/admin.html"') && wrangler.includes('"/api/*"'));
  const reactBundleJs = readdirSync(join(publicDir, "assets")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(publicDir, "assets", f), "utf8")).join("\n");
  check("React status route handles 429 rate limits against /api/health", reactBundleJs.includes("RATE_LIMITED") && reactBundleJs.includes('"rate"') && reactBundleJs.includes('"/api/health"'));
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
  check("React public bundle carries account deletion copy, the current support Gmail and not the old address", reactBundleJs.includes("rentasweep.app@gmail.com") && !reactBundleJs.includes("support@rentasweep.com") && reactBundleJs.includes("delete your account"));
  check("React terms route carries the support email and explicit refund policy", reactBundleJs.includes("Refund policy") && reactBundleJs.includes("14 days") && reactBundleJs.includes("7 days") && reactBundleJs.includes("10 business days"));

  // Source hygiene checks need the v2 frontend files. They run in the full
  // repo and are skipped when only the backend archive is unpacked.
  if (hasPublicFrontend) {
    const publicFiles = readdirSync(publicDir).filter((f) => /\.(html|css|js|json|svg)$/.test(f)).map((f) => join(publicDir, f));
    let clean = true;
    for (const path of publicFiles) {
      const name = path;
      const text = readFileSync(path, "utf8");
      if (text.includes(String.fromCharCode(8212)) || text.includes(String.fromCharCode(8211)) || text.includes("!" + "!")) { clean = false; console.log("dash or double bang", name); }
      if (new RegExp("#" + "10b981", "i").test(text)) { clean = false; console.log("old green", name); }
      if (new RegExp("<" + "select[\\s>]", "i").test(text)) { clean = false; console.log("native select", name); }
      if (new RegExp("(^|[^A-Za-z0-9_$])(" + "alert|confirm|prompt" + ")\\s*\\(", "i").test(text.replace(/confirmDialog/g, ""))) { clean = false; console.log("native dialog", name); }
      if (text.toLowerCase().includes("renta" + "scout") || new RegExp("\\b" + "fi" + "ber" + "\\b", "i").test(text)) { clean = false; console.log("banned word", name); }
    }
    check("v2 frontend is free of banned markup, dashes and old brand", clean);
    const uiSource = readFileSync(join(publicDir, "ui.js"), "utf8");
    check("ui.js sniper fallback reads the backend defect codes", uiSource.includes("BURNING_AD_SPEND") && uiSource.includes("RICH_NO_WEBSITE") && uiSource.includes("DIRECT_MOBILE") && uiSource.includes("RECEPTION") && uiSource.includes("sniper_tags"));
    check("React device route posts user_code to the approval endpoint and relies on the session", reactBundleJs.includes("user_code") && reactBundleJs.includes("/api/auth/device/approve") && reactBundleJs.includes("/api/auth/me"));
    check("ui.js relies on the session cookie and exposes the new helpers", uiSource.includes("credentials:'same-origin'") && uiSource.includes("apiFetch:api") && uiSource.includes("note:alertIn") && uiSource.includes("labelFor") && uiSource.includes("R.otp=function"));
    const listsGone = await request(env, "/lists.js");
    check("retired lists.js is no longer shipped or served", !existsSync(join(publicDir, "lists.js")) && listsGone.status === 404, String(listsGone.status));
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
  // Self-serve signup creates a pending account, sends a code, and only the verified code opens a session.
  const signupEmail = "free_" + Date.now() + "@example.com";
  const signupEnv = { ...env, RESEND_API_KEY: "e2e-resend-key", BREVO_API_KEY: "" };
  const realFetch = globalThis.fetch;
  let signupMailText = "";
  globalThis.fetch = async (target, init = {}) => {
    if (String(target).includes("api.resend.com")) {
      try { signupMailText = String(JSON.parse(init.body || "{}").text || ""); } catch (err) {}
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const signupRes = await request(signupEnv, "/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.40" },
      body: { email: signupEmail, name: "Free User" },
    });
    const signupData = await signupRes.json();
    const signupSetCookie = String(signupRes.headers.get("set-cookie") || "");
    const signupTrialMs = signupData.trial_ends_at ? Date.parse(signupData.trial_ends_at) - Date.now() : 0;
    check(
      "POST /api/auth/signup starts a 7-day PRO trial, sends verification, and sets no session cookie",
      signupRes.status === 200 && signupData.ok === true && signupData.created === true && signupData.verification_required === true && signupData.plan === "PRO" && signupData.trial_days === 7 && signupTrialMs > 6.9 * 86400000 && signupTrialMs < 7.1 * 86400000 && signupData.redirect === "/verify" && !signupSetCookie.includes("rs_session="),
      JSON.stringify({ data: signupData, cookie: signupSetCookie })
    );
    const signupRow = db.prepare("SELECT * FROM users WHERE email = ?").get(signupEmail);
    check("signup row stored as pending PRO trial with an end time", Boolean(signupRow) && signupRow.plan === "PRO" && signupRow.status === "pending" && signupRow.trial_ends_at === signupData.trial_ends_at, JSON.stringify(signupRow && { status: signupRow.status, plan: signupRow.plan, trial_ends_at: signupRow.trial_ends_at }));
    const pendingCookie = await __test.sessionCookieFor(SECRET, signupRow);
    const pendingMe = await request(env, "/api/auth/me", { headers: { cookie: pendingCookie.split(";")[0] } });
    const pendingMeData = await pendingMe.json();
    check("a pending account cookie cannot access /api/auth/me", pendingMe.status === 403 && pendingMeData.code === "EMAIL_NOT_VERIFIED", JSON.stringify({ status: pendingMe.status, code: pendingMeData.code }));
    const signupCode = (signupMailText.match(/\b(\d{6})\b/) || [])[1] || "";
    check("signup sends a 6 digit verification code by email", /^\d{6}$/.test(signupCode) && signupMailText.includes("/verify?magic="), signupMailText.slice(0, 80));
    const verifyRes = await request(signupEnv, "/api/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.42" },
      body: { email: signupEmail, code: signupCode },
    });
    const verifyData = await verifyRes.json();
    const signupCookie = String(verifyRes.headers.get("set-cookie") || "");
    check(
      "email verification activates the account and sets a working cookie",
      verifyRes.status === 200 && verifyData.ok === true && verifyData.email === signupEmail && signupCookie.includes("rs_session=") && signupCookie.includes("SameSite=Lax"),
      JSON.stringify({ status: verifyRes.status, data: verifyData, cookie: signupCookie.slice(0, 30) })
    );
    const activeRow = db.prepare("SELECT status FROM users WHERE email = ?").get(signupEmail);
    check("verified signup row becomes active", Boolean(activeRow) && activeRow.status === "active", JSON.stringify(activeRow));
    const meRes = await request(env, "/api/auth/me?email=" + encodeURIComponent(signupEmail), { headers: { cookie: signupCookie.split(";")[0] } });
    const meData = await meRes.json();
    check("verified signup cookie authenticates /api/auth/me", meRes.status === 200 && meData.ok === true && meData.email === signupEmail, JSON.stringify(meData).slice(0, 140));
    check("auth/me reports the active PRO trial and its end time", meData.plan === "PRO" && meData.capabilities.plan === "PRO" && meData.trial_ends_at === signupData.trial_ends_at, JSON.stringify({ plan: meData.plan, trial_ends_at: meData.trial_ends_at }).slice(0, 160));
    db.prepare("UPDATE users SET trial_ends_at = ? WHERE email = ?").run(new Date(Date.now() - 60000).toISOString(), signupEmail);
    const expiredRes = await request(env, "/api/auth/me", { headers: { cookie: signupCookie.split(";")[0] } });
    const expiredData = await expiredRes.json();
    const expiredRow = db.prepare("SELECT plan, trial_ends_at FROM users WHERE email = ?").get(signupEmail);
    check("an ended PRO trial drops the account to FREE on the next request", expiredRes.status === 200 && expiredData.plan === "FREE" && expiredData.capabilities.plan === "FREE" && expiredRow.plan === "FREE" && expiredData.trial_ends_at === expiredRow.trial_ends_at, JSON.stringify({ plan: expiredData.plan, row: expiredRow }).slice(0, 200));
    let meOkCount = 0;
    for (let i = 0; i < 12; i += 1) {
      const probe = await request(env, "/api/auth/me", { headers: { cookie: signupCookie.split(";")[0], "cf-connecting-ip": "198.51.100.77" } });
      if (probe.status === 200) meOkCount += 1;
    }
    check("GET /api/auth/me accepts a normal burst of reloads (60/min bucket)", meOkCount === 12, "ok=" + meOkCount);
    const logoutRes = await request(env, "/api/auth/logout", {
      method: "POST",
      headers: { "content-type": "application/json", origin: HOST, cookie: signupCookie.split(";")[0] },
      body: {},
    });
    const replayRes = await request(env, "/api/auth/me", { headers: { cookie: signupCookie.split(";")[0] } });
    const replayData = await replayRes.json();
    check("logout revokes the presented session cookie", logoutRes.status === 200 && replayRes.status === 401 && replayData.code === "TOKEN_ROTATED", JSON.stringify({ status: replayRes.status, code: replayData.code }));
    const signupUserRow = db.prepare("SELECT * FROM users WHERE email = ?").get(signupEmail);
    const reloginCookie = await __test.sessionCookieFor(SECRET, signupUserRow);
    const reloginMe = await request(env, "/api/auth/me", { headers: { cookie: reloginCookie.split(";")[0] } });
    check("a fresh login cookie works after logout and differs from the revoked cookie", reloginMe.status === 200 && reloginCookie.split(";")[0] !== signupCookie.split(";")[0], "status=" + reloginMe.status);
  } finally {
    globalThis.fetch = realFetch;
  }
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
  const devSiteHtml = readFileSync(join(publicDir, "index.html"), "utf8");
  check("/workspace/device?code=RS-1234 serves the canonical React device route", devPage.status === 200 && devHtml === devSiteHtml && String(devPage.headers.get("cache-control")) === "no-cache", String(devPage.status));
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
  check(
    "unauthenticated body.email cannot approve a device or create an account",
    approveRes.status === 401 && approveData.ok === false && !db.prepare("SELECT id FROM users WHERE email = ?").get(oneEmail),
    JSON.stringify(approveData)
  );
  const oneEnv = { ...envOpen, RESEND_API_KEY: "e2e-one-key", BREVO_API_KEY: "" };
  const realFetchOne = globalThis.fetch;
  let oneMailText = "";
  globalThis.fetch = async (target, init = {}) => {
    if (String(target).includes("api.resend.com")) {
      try { oneMailText = String(JSON.parse(init.body || "{}").text || ""); } catch (err) {}
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
  };
  let oneCookie = "";
  try {
    const oneSignup = await request(oneEnv, "/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.53" },
      body: { email: oneEmail },
    });
    const oneSignupData = await oneSignup.json();
    const oneCode = (oneMailText.match(/\b(\d{6})\b/) || [])[1] || "";
    const oneVerify = await request(envOpen, "/api/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.54" },
      body: { email: oneEmail, code: oneCode },
    });
    const oneVerifyData = await oneVerify.json();
    oneCookie = String(oneVerify.headers.get("set-cookie") || "").split(";")[0];
    check("new signup verifies email before device approval", oneSignup.status === 200 && oneSignupData.verification_required === true && oneVerify.status === 200 && oneVerifyData.ok === true && oneCookie.startsWith("rs_session="), JSON.stringify({ signup: oneSignup.status, verify: oneVerify.status }));
  } finally {
    globalThis.fetch = realFetchOne;
  }
  const approveAuth = await request(envOpen, "/api/auth/device/approve", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: oneCookie, "cf-connecting-ip": "198.51.100.51" },
    body: { user_code: startData.user_code },
  });
  check("signed-in session approves a device", approveAuth.status === 200 && (await approveAuth.json()).approved === true, String(approveAuth.status));
  const pollRes = await request(envOpen, "/api/auth/device/poll", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.52" },
    body: { device_code: startData.device_code },
  });
  const pollData = await pollRes.json();
  check("approved device wakes the CLI poll", pollRes.status === 200 && pollData.status === "approved" && pollData.email === oneEmail && pollData.plan === "PRO", JSON.stringify(pollData));
}

{
  const seedOff = await request(env, "/p/seedpf78014", { headers: { "user-agent": "Mozilla/5.0 (test browser)" } });
  check("/p/seedpf78014 is not public unless the demo card is enabled", seedOff.status === 404, String(seedOff.status));
  const seed = await request({ ...env, DEMO_PROOF_CARD_ENABLED: "true" }, "/p/seedpf78014", { headers: { "user-agent": "Mozilla/5.0 (test browser)" } });
  const seedHtml = await seed.text();
  check("/p/seedpf78014 renders the sample proof card when DEMO_PROOF_CARD_ENABLED is true", seed.status === 200 && seedHtml.includes("Friction score") && seedHtml.includes("Apex Commercial HVAC"), String(seed.status));

  const adminSummary = await request(env, "/api/branches/summary", { headers: { "x-admin-secret": ADMIN } });
  const adminSumData = await adminSummary.json();
  check("branch summary authenticates with x-admin-secret", adminSummary.status === 200 && adminSumData.ok === true && Array.isArray(adminSumData.branches), JSON.stringify(adminSumData).slice(0, 140));
  const noAuthSummary = await request(env, "/api/branches/summary");
  check("branch summary without auth stays 401", noAuthSummary.status === 401, String(noAuthSummary.status));
}

// -------------------------------------- v1.1.0 backend control plane

{
  // Runtime config overrides, validation and public read paths.
  const cfgIp = "203.0.113.201";
  const adminCfgHeaders = { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": cfgIp };
  const badType = await request(env, "/api/admin/config", {
    method: "POST",
    headers: adminCfgHeaders,
    body: { FREE_DAILY_CAP: "abc" },
  });
  check("admin config rejects wrong type", badType.status === 400 && (await badType.json()).code === "INVALID_INPUT");
  const unknownCfg = await request(env, "/api/admin/config", {
    method: "POST",
    headers: adminCfgHeaders,
    body: { NOT_A_CONFIG_KEY: true },
  });
  check("admin config rejects unknown key", unknownCfg.status === 400 && (await unknownCfg.json()).code === "INVALID_INPUT");
  const setCfg = await request(env, "/api/admin/config", {
    method: "POST",
    headers: adminCfgHeaders,
    body: {
      FREE_DAILY_CAP: 2,
      PRICE_PRO: "$39/mo",
      PRICE_AGENCY: "$99/mo",
      PAYMENTS_ENABLED: true,
      PAY_BKASH_NUMBER: "01700000000",
      UPDATE_NOTICE: "Config notice",
      DEFAULT_MAX_DEVICES: 4,
      PRO_GOD_CAP: 5,
      AGENCY_GOD_CAP: 7,
      REFERRAL_CAP: 3,
      REFERRAL_BONUS_UNLOCKS: 25,
    },
  });
  const setCfgData = await setCfg.json();
  check("admin config accepts typed overrides", setCfg.status === 200 && setCfgData.ok === true && setCfgData.overrides.FREE_DAILY_CAP === 2 && Array.isArray(setCfgData.changed), JSON.stringify(setCfgData).slice(0, 180));
  const getCfg = await request(env, "/api/admin/config", { headers: { "x-admin-secret": ADMIN, "cf-connecting-ip": cfgIp } });
  const getCfgData = await getCfg.json();
  check("GET admin config returns overrides and effective config", getCfg.status === 200 && getCfgData.overrides.PRICE_PRO === "$39/mo" && getCfgData.config.MAINTENANCE_MODE === false, JSON.stringify(getCfgData).slice(0, 180));
  const pubCfg = await request(env, "/api/config");
  const pubCfgData = await pubCfg.json();
  check("public config reads live runtime price and payment rail", pubCfgData.prices.PRO === "$39/mo" && pubCfgData.prices.AGENCY === "$99/mo" && pubCfgData.payment_methods.bkash.number === "01700000000" && pubCfgData.payments_enabled === true && pubCfgData.update_notice === "Config notice", JSON.stringify({ prices: pubCfgData.prices, bkash: pubCfgData.payment_methods.bkash }));
  const cfgEmail = "cfg_" + Date.now() + "@rentagone.test";
  const cfgProv = await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: adminCfgHeaders,
    body: { email: cfgEmail, plan: "FREE" },
  });
  const cfgProvData = await cfgProv.json();
  check("DEFAULT_MAX_DEVICES runtime override applies to new provision", cfgProv.status === 200 && cfgProvData.max_devices === 4, JSON.stringify(cfgProvData).slice(0, 180));
  const cfgCookie = await cookieFor(cfgEmail);
  const cfgMe = await request(env, "/api/auth/me?email=" + encodeURIComponent(cfgEmail), { headers: { cookie: cfgCookie } });
  const cfgMeData = await cfgMe.json();
  check("FREE_DAILY_CAP runtime override changes quota limit", cfgMe.status === 200 && cfgMeData.quota.limit === 2 && cfgMeData.quota_limit === 2 && cfgMeData.max_devices === 4, JSON.stringify({ quota: cfgMeData.quota, max: cfgMeData.max_devices }));

  const maintOn = await request(env, "/api/admin/config", {
    method: "POST",
    headers: adminCfgHeaders,
    body: { MAINTENANCE_MODE: true },
  });
  check("MAINTENANCE_MODE can be enabled live", maintOn.status === 200 && (await maintOn.json()).config.MAINTENANCE_MODE === true);
  const maintSignup = await request(env, "/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.202" },
    body: { email: "maint_" + Date.now() + "@rentagone.test" },
  });
  const maintSignupData = await maintSignup.json();
  check("MAINTENANCE_MODE blocks non-admin writes with 503", maintSignup.status === 503 && maintSignupData.code === "MAINTENANCE_MODE", JSON.stringify(maintSignupData));
  const maintAdmin = await request(env, "/api/admin/config", { headers: { "x-admin-secret": ADMIN, "cf-connecting-ip": cfgIp } });
  check("admin config stays readable during maintenance", maintAdmin.status === 200, String(maintAdmin.status));
  const restoreCfg = await request(env, "/api/admin/config", {
    method: "POST",
    headers: adminCfgHeaders,
    body: {
      MAINTENANCE_MODE: false,
      FREE_DAILY_CAP: 15,
      PRICE_PRO: "$29/mo",
      PRICE_AGENCY: "$79/mo",
      PAYMENTS_ENABLED: true,
      PAY_BKASH_NUMBER: "",
      UPDATE_NOTICE: "",
      DEFAULT_MAX_DEVICES: 2,
      PRO_GOD_CAP: 30,
      AGENCY_GOD_CAP: 200,
      REFERRAL_CAP: 5,
      REFERRAL_BONUS_UNLOCKS: 50,
    },
  });
  check("runtime config restores cleanly", restoreCfg.status === 200 && (await restoreCfg.json()).config.MAINTENANCE_MODE === false);
  const restoredCfg = await request(env, "/api/config");
  const restoredData = await restoredCfg.json();
  check("public config reflects restored pricing", restoredData.prices.PRO === "$29/mo" && restoredData.maintenance_mode === false, JSON.stringify(restoredData.prices));
}

{
  // Cursor pagination on GET /api/admin/users with counts and filters.
  const prefix = "cursor_" + Date.now() + "_";
  const javaStamp = "cursor_" + Date.now();
  const insertCursor = db.prepare("INSERT INTO users (email, plan, status, created_at) VALUES (?, ?, ?, ?)");
  for (let i = 0; i < 5; i += 1) {
    insertCursor.run(prefix + i + "@rentagone.test", i === 4 ? "PRO" : "FREE", i === 4 ? "hold" : "active", timestamp());
  }
  const cursorIp = "203.0.113.203";
  const adminCursorHeaders = { "x-admin-secret": ADMIN, "cf-connecting-ip": cursorIp };
  const q = encodeURIComponent(prefix);
  const page1Res = await request(env, "/api/admin/users?limit=2&q=" + q, { headers: adminCursorHeaders });
  const page1 = await page1Res.json();
  check("admin users first cursor page returns two rows", page1Res.status === 200 && page1.ok === true && page1.users.length === 2 && page1.has_more === true && page1.next_cursor === page1.users[1].id, JSON.stringify(page1).slice(0, 180));
  check("admin users rows include lead and device counts", page1.users.every((u) => typeof u.leads_count === "number" && typeof u.devices_count === "number"), JSON.stringify(page1.users[0] && { leads: page1.users[0].leads_count, devices: page1.users[0].devices_count }));
  const page2Res = await request(env, "/api/admin/users?limit=2&q=" + q + "&cursor=" + page1.next_cursor, { headers: adminCursorHeaders });
  const page2 = await page2Res.json();
  check("admin users second cursor page moves below the cursor", page2Res.status === 200 && page2.users.length === 2 && page2.users.every((u) => Number(u.id) < Number(page1.next_cursor)) && page2.has_more === true, JSON.stringify(page2).slice(0, 180));
  const page3Res = await request(env, "/api/admin/users?limit=2&q=" + q + "&cursor=" + page2.next_cursor, { headers: adminCursorHeaders });
  const page3 = await page3Res.json();
  check("admin users final cursor page has one row and no next cursor", page3Res.status === 200 && page3.users.length === 1 && page3.has_more === false && page3.next_cursor === null, JSON.stringify(page3).slice(0, 180));
  const filterRes = await request(env, "/api/admin/users?q=" + q + "&plan=PRO&status=hold", { headers: adminCursorHeaders });
  const filtered = await filterRes.json();
  check("admin users filters by plan and status", filterRes.status === 200 && filtered.users.length === 1 && filtered.users[0].plan === "PRO" && filtered.users[0].status === "hold", JSON.stringify(filtered).slice(0, 180));
}

{
  // Per-user hold, unsuspend, custom limits and feature overrides.
  const holdEmail = "hold_" + Date.now() + "@rentagone.test";
  const adminUsersHeaders = { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "203.0.113.204" };
  const prov = await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: adminUsersHeaders,
    body: { email: holdEmail, plan: "PRO", max_devices: 2 },
  });
  check("hold fixture user provisioned", prov.status === 200, String(prov.status));
  const holdRow = db.prepare("SELECT id, token_version FROM users WHERE email = ?").get(holdEmail);
  const holdUpdate = await request(env, "/api/admin/users/update", {
    method: "POST",
    headers: adminUsersHeaders,
    body: {
      id: holdRow.id,
      status: "hold",
      custom_daily_limit: 3,
      custom_monthly_limit: 4,
      custom_god_limit: 1,
      max_devices: 3,
      god_bonus: 2,
      payout_hold: 1,
      commission_pct: 12.5,
      feature_overrides: { export: false, cli_sync: false, webhooks: false },
      admin_notes: "hold check",
    },
  });
  const holdUpdateData = await holdUpdate.json();
  check("admin users/update stores hold, custom limits and features", holdUpdate.status === 200 && holdUpdateData.user.status === "hold" && holdUpdateData.user.disabled === 0 && holdUpdateData.user.custom_daily_limit === 3 && holdUpdateData.user.custom_monthly_limit === 4 && holdUpdateData.user.custom_god_limit === 1 && holdUpdateData.user.payout_hold === 1 && holdUpdateData.user.commission_pct === 12.5 && holdUpdateData.user.max_devices === 3, JSON.stringify(holdUpdateData).slice(0, 220));
  const holdStored = db.prepare("SELECT feature_overrides_json, payout_hold, commission_pct, admin_notes FROM users WHERE id = ?").get(holdRow.id);
  const holdFeatures = JSON.parse(holdStored.feature_overrides_json || "{}");
  check("admin users/update persists feature_overrides_json and notes", holdFeatures.export === false && holdFeatures.cli_sync === false && holdFeatures.webhooks === false && holdStored.payout_hold === 1 && holdStored.admin_notes === "hold check", JSON.stringify(holdStored));
  const holdCookie = await cookieFor(holdEmail);
  const holdMe = await request(env, "/api/auth/me?email=" + encodeURIComponent(holdEmail), { headers: { cookie: holdCookie } });
  const holdMeData = await holdMe.json();
  check("auth/me exposes hold fields and custom limits", holdMe.status === 200 && holdMeData.status === "hold" && holdMeData.payout_hold === 1 && holdMeData.custom_daily_limit === 3 && holdMeData.custom_monthly_limit === 4 && holdMeData.custom_god_limit === 1 && holdMeData.max_devices === 3 && holdMeData.quota_limit === 4 && holdMeData.god_tier_limit === 3 && holdMeData.feature_overrides.export === false, JSON.stringify({ status: holdMeData.status, quota: holdMeData.quota_limit, god: holdMeData.god_tier_limit, features: holdMeData.feature_overrides }));
  const holdAdd = await request(env, "/api/leads/add-manual?email=" + encodeURIComponent(holdEmail), {
    method: "POST",
    headers: { "content-type": "application/json", cookie: holdCookie },
    body: { business_name: "Hold Manual", city: "Banani" },
  });
  check("hold blocks manual add with ACCOUNT_ON_HOLD", holdAdd.status === 403 && (await holdAdd.json()).code === "ACCOUNT_ON_HOLD");
  const holdExport = await request(env, "/api/leads/export?email=" + encodeURIComponent(holdEmail), { headers: { cookie: holdCookie } });
  const holdExportData = await holdExport.json();
  check("hold blocks export with ACCOUNT_ON_HOLD", holdExport.status === 403 && holdExportData.code === "ACCOUNT_ON_HOLD" && holdExportData.message === "Account is temporarily on hold.");
  const holdSync = await request(env, "/api/leads/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await signedSync(holdEmail, [lead({ place_id: "ChIJholdsync" })]),
  });
  check("hold blocks sync with ACCOUNT_ON_HOLD", holdSync.status === 403 && (await holdSync.json()).code === "ACCOUNT_ON_HOLD");
  const holdScoreBody = {
    payload: {
      email: holdEmail, plan: "FREE", device_id: "hold-device", timestamp: timestamp(), nonce: nonce(),
      leads: [lead({ place_id: "ChIJholdscore" })],
    },
  };
  holdScoreBody.signature = await __test.hmacHex(SECRET, __test.canonical(holdScoreBody.payload));
  const holdScore = await request(env, "/api/score-and-filter", { method: "POST", headers: { "content-type": "application/json" }, body: holdScoreBody });
  check("hold blocks unlocks with ACCOUNT_ON_HOLD", holdScore.status === 403 && (await holdScore.json()).code === "ACCOUNT_ON_HOLD");

  const unsuspend = await request(env, "/api/admin/users/unsuspend", {
    method: "POST",
    headers: adminUsersHeaders,
    body: { email: holdEmail },
  });
  check("admin users/unsuspend reactivates the account", unsuspend.status === 200 && (await unsuspend.json()).status === "active" && db.prepare("SELECT status, disabled FROM users WHERE id = ?").get(holdRow.id).disabled === 0);
  const activeMe = await request(env, "/api/auth/me?email=" + encodeURIComponent(holdEmail), { headers: { cookie: holdCookie } });
  check("auth/me reports active after unsuspend", activeMe.status === 200 && (await activeMe.json()).status === "active");
  const featureSync = await request(env, "/api/leads/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await signedSync(holdEmail, [lead({ place_id: "ChIJfblock" + Date.now() })]),
  });
  check("cli_sync feature override blocks sync", featureSync.status === 403 && (await featureSync.json()).code === "FEATURE_DISABLED");
  const featureExport = await request(env, "/api/leads/export?email=" + encodeURIComponent(holdEmail), { headers: { cookie: holdCookie } });
  check("export feature override blocks export", featureExport.status === 403 && (await featureExport.json()).code === "FEATURE_DISABLED");
  const enableFeatures = await request(env, "/api/admin/users/update", {
    method: "POST",
    headers: adminUsersHeaders,
    body: { id: holdRow.id, feature_overrides: { export: true, cli_sync: true, webhooks: true } },
  });
  check("admin users/update merges feature overrides", enableFeatures.status === 200 && JSON.parse(db.prepare("SELECT feature_overrides_json FROM users WHERE id = ?").get(holdRow.id).feature_overrides_json).cli_sync === true);
  const enabledSync = await request(env, "/api/leads/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await signedSync(holdEmail, [lead({ place_id: "ChIJfreenow" + Date.now() })]),
  });
  check("enabled cli_sync override allows sync again", enabledSync.status === 200, String(enabledSync.status));
  const suspendUpdate = await request(env, "/api/admin/users/update", {
    method: "POST",
    headers: adminUsersHeaders,
    body: { id: holdRow.id, status: "suspended" },
  });
  const suspendData = await suspendUpdate.json();
  const afterSuspend = db.prepare("SELECT status, disabled, token_version FROM users WHERE id = ?").get(holdRow.id);
  check("suspended update sets disabled and rotates sessions", suspendUpdate.status === 200 && suspendData.user.status === "suspended" && afterSuspend.disabled === 1 && Number(afterSuspend.token_version) === Number(holdRow.token_version) + 1, JSON.stringify(afterSuspend));
  const oldCookieMe = await request(env, "/api/auth/me?email=" + encodeURIComponent(holdEmail), { headers: { cookie: holdCookie } });
  check("old session cookie is rejected after suspension rotation", oldCookieMe.status === 401 && (await oldCookieMe.json()).code === "TOKEN_ROTATED", String(oldCookieMe.status));
  const unsuspend2 = await request(env, "/api/admin/users/unsuspend", {
    method: "POST",
    headers: adminUsersHeaders,
    body: { email: holdEmail },
  });
  check("unsuspend clears suspended state", unsuspend2.status === 200 && db.prepare("SELECT status, disabled FROM users WHERE id = ?").get(holdRow.id).disabled === 0);
}

{
  // User tools: manual add, filters, export, delete, upgrades history, device revoke, profile and webhook.
  const toolsEmail = "tools_" + Date.now() + "@rentagone.test";
  const toolsAdminHeaders = { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "203.0.113.207" };
  const toolsProv = await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: toolsAdminHeaders,
    body: { email: toolsEmail, plan: "AGENCY", max_devices: 2 },
  });
  check("tools fixture user provisioned as AGENCY", toolsProv.status === 200 && (await toolsProv.json()).plan === "AGENCY");
  const toolsRow = db.prepare("SELECT id FROM users WHERE email = ?").get(toolsEmail);
  const toolsCookie = await cookieFor(toolsEmail);
  const tq = "?email=" + encodeURIComponent(toolsEmail);

  db.prepare("INSERT INTO devices (device_hash, user_id, device_name, trial_claimed, last_seen_at) VALUES (?, ?, 'tools-device', 0, ?)").run("tools-device-hash", toolsRow.id, timestamp());
  const revoke = await request(env, "/api/auth/device/revoke" + tq, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: toolsCookie, "cf-connecting-ip": "203.0.113.207" },
    body: { device_hash: "tools-device-hash" },
  });
  const revokeData = await revoke.json();
  const deviceAfterRevoke = db.prepare("SELECT revoked_at FROM devices WHERE device_hash = ?").get("tools-device-hash");
  check("POST /api/auth/device/revoke revokes an owned device", revoke.status === 200 && revokeData.revoked === 1 && Boolean(deviceAfterRevoke.revoked_at), JSON.stringify(revokeData));
  const profile = await request(env, "/api/auth/profile" + tq, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: toolsCookie, "cf-connecting-ip": "203.0.113.208" },
    body: { name: "Tools User" },
  });
  check("POST /api/auth/profile updates display name", profile.status === 200 && db.prepare("SELECT name FROM users WHERE id = ?").get(toolsRow.id).name === "Tools User");

  const mineTrx = "MINE-" + Date.now();
  const upgradeReq = await request(env, "/api/upgrades/request", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: toolsCookie },
    body: { email: toolsEmail, plan: "PRO", method: "bkash", transaction_id: mineTrx },
  });
  check("upgrade request fixture accepted", upgradeReq.status === 200, String(upgradeReq.status));
  const mine = await request(env, "/api/upgrades/mine" + tq, { headers: { cookie: toolsCookie } });
  const mineData = await mine.json();
  check("GET /api/upgrades/mine returns own requests and payments", mine.status === 200 && mineData.upgrade_requests.some((r) => r.transaction_id === mineTrx) && mineData.payments.some((p) => p.trx_id === mineTrx), JSON.stringify(mineData).slice(0, 200));

  const realFetch = globalThis.fetch;
  let fetchCalls = [];
  globalThis.fetch = async (target) => {
    fetchCalls.push(String(target));
    return new Response("<!doctype html><html><head><meta name='viewport' content='width=device-width'><title>Manual</title></head><body><form></form><a href='tel:+8801712345678'>call</a></body></html>", { status: 200, headers: { "content-type": "text/html" } });
  };
  try {
    const addOne = await request(env, "/api/leads/add-manual" + tq, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: toolsCookie },
      body: { url: "https://manual-one.example", business_name: "Manual Dental One", city: "Banani", country: "BD", niche: "dental", phone: "+8801712345678", email: "one@manual.example" },
    });
    const addOneData = await addOne.json();
    check("POST /api/leads/add-manual audits and saves a lead", addOne.status === 200 && addOneData.ok === true && addOneData.id > 0 && addOneData.proof_id && typeof addOneData.friction_score === "number" && fetchCalls.length >= 1, JSON.stringify(addOneData).slice(0, 220));
    const addTwo = await request(env, "/api/leads/add-manual" + tq, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: toolsCookie },
      body: { url: "https://manual-two.example", business_name: "Manual Dental Two", city: "Banani", country: "BD", niche: "dental", phone: "+8801712345679" },
    });
    const addTwoData = await addTwo.json();
    check("second manual lead saved", addTwo.status === 200 && addTwoData.ok === true && addTwoData.id > 0);
    const rowsAfterAdd = db.prepare("SELECT id, primary_channel FROM leads WHERE user_id = ? ORDER BY id").all(toolsRow.id);
    check("manual leads stored in leads table", rowsAfterAdd.length === 2, String(rowsAfterAdd.length));
    const channelValue = rowsAfterAdd[0].primary_channel || "whatsapp";
    db.prepare("UPDATE leads SET hot_view = 1 WHERE id = ?").run(addOneData.id);

    const filtered = await request(env, "/api/leads" + tq + "&q=Manual%20Dental%20One", { headers: { cookie: toolsCookie } });
    const filteredData = await filtered.json();
    check("GET /api/leads total is filtered count and monthly_used is separate", filtered.status === 200 && filteredData.total === 1 && filteredData.count === 1 && typeof filteredData.monthly_used === "number" && filteredData.monthly_used >= 2, JSON.stringify({ total: filteredData.total, count: filteredData.count, monthly_used: filteredData.monthly_used }));
    const hotList = await request(env, "/api/leads" + tq + "&hot_view=1", { headers: { cookie: toolsCookie } });
    const hotData = await hotList.json();
    check("GET /api/leads hot_view=1 filters hot rows", hotList.status === 200 && hotData.total === 1 && hotData.leads.length === 1 && Number(hotData.leads[0].hot_view) === 1, JSON.stringify(hotData).slice(0, 160));
    const channelList = await request(env, "/api/leads" + tq + "&channel=" + encodeURIComponent(channelValue), { headers: { cookie: toolsCookie } });
    const channelData = await channelList.json();
    check("GET /api/leads channel filter works", channelList.status === 200 && channelData.total >= 1 && channelData.leads.every((l) => l.primary_channel === channelValue), JSON.stringify({ channel: channelValue, total: channelData.total }));
    for (const sort of ["newest", "friction_desc", "views_desc", "followup"]) {
      const sorted = await request(env, "/api/leads" + tq + "&sort=" + sort, { headers: { cookie: toolsCookie } });
      check("GET /api/leads accepts sort=" + sort, sorted.status === 200 && (await sorted.json()).ok === true);
    }

    const expJson = await request(env, "/api/leads/export" + tq + "&format=json", { headers: { cookie: toolsCookie } });
    const expJsonData = await expJson.json();
    check("GET /api/leads/export json returns all unlocked rows", expJson.status === 200 && expJsonData.ok === true && expJsonData.count === 2 && expJsonData.leads.every((l) => l.locked !== true), JSON.stringify(expJsonData).slice(0, 180));
    const expCsv = await request(env, "/api/leads/export" + tq + "&format=csv", { headers: { cookie: toolsCookie } });
    const expCsvText = await expCsv.text();
    check("GET /api/leads/export csv returns a text/csv attachment", expCsv.status === 200 && String(expCsv.headers.get("content-type")).includes("text/csv") && expCsvText.includes("Manual Dental One") && String(expCsv.headers.get("content-disposition")).includes("attachment"), expCsvText.slice(0, 80));
    db.prepare("UPDATE leads SET business_name = ? WHERE id = ?").run("=SUM(1,1)", addOneData.id);
    db.prepare("UPDATE leads SET business_name = ? WHERE id = ?").run("+1+1", addTwoData.id);
    const storedPhone = db.prepare("SELECT phone FROM leads WHERE id = ?").get(addOneData.id).phone;
    const safeCsv = await request(env, "/api/leads/export" + tq + "&format=csv", { headers: { cookie: toolsCookie } });
    const safeCsvText = await safeCsv.text();
    check("CSV export neutralizes formula cells and keeps phone numbers", safeCsv.status === 200 && safeCsvText.includes("'=SUM(1,1)") && safeCsvText.includes("'+1+1") && Boolean(storedPhone) && safeCsvText.includes(storedPhone) && !safeCsvText.includes("'" + storedPhone), JSON.stringify({ phone: storedPhone, sample: safeCsvText.slice(0, 120) }));

    const del = await request(env, "/api/leads/delete" + tq, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: toolsCookie },
      body: { ids: [addOneData.id] },
    });
    check("POST /api/leads/delete removes owned lead", del.status === 200 && (await del.json()).deleted === 1 && !db.prepare("SELECT id FROM leads WHERE id = ?").get(addOneData.id));
    const tooManyIds = Array.from({ length: 101 }, (_, i) => i + 1);
    const delTooMany = await request(env, "/api/leads/delete" + tq, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: toolsCookie },
      body: { ids: tooManyIds },
    });
    check("POST /api/leads/delete rejects more than 100 ids", delTooMany.status === 400);

    let webhookCalls = [];
    globalThis.fetch = async (target, options = {}) => {
      webhookCalls.push({ url: String(target), options });
      return new Response("ok", { status: 200 });
    };
    const hookTest = await request(env, "/api/leads/test-webhook" + tq, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: toolsCookie, "cf-connecting-ip": "203.0.113.209" },
      body: { url: "https://hooks.example/ping" },
    });
    const hookData = await hookTest.json();
    let pingBody = {};
    try { pingBody = JSON.parse(webhookCalls[0].options.body); } catch (err) { pingBody = {}; }
    check("POST /api/leads/test-webhook sends webhook.test ping", hookTest.status === 200 && hookData.sent === true && webhookCalls.length === 1 && pingBody.event === "webhook.test" && typeof pingBody.timestamp === "string", JSON.stringify(hookData));
    const hookBlocked = await request(env, "/api/leads/test-webhook" + tq, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: toolsCookie, "cf-connecting-ip": "203.0.113.209" },
      body: { url: "http://169.254.169.254/latest/meta-data" },
    });
    check("POST /api/leads/test-webhook blocks metadata host", hookBlocked.status === 400 && (await hookBlocked.json()).code === "INVALID_INPUT" && webhookCalls.length === 1);
    const hookIpv6 = await request(env, "/api/leads/test-webhook" + tq, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: toolsCookie },
      body: { url: "http://[fc00::1]/hook" },
    });
    check("POST /api/leads/test-webhook blocks IPv6 unique local host", hookIpv6.status === 400);
  } finally {
    globalThis.fetch = realFetch;
  }

  const disableHooks = await request(env, "/api/admin/users/update", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "203.0.113.210" },
    body: { id: toolsRow.id, feature_overrides: { webhooks: false } },
  });
  check("webhooks feature override stored", disableHooks.status === 200);
  const hookDisabled = await request(env, "/api/leads/test-webhook" + tq, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: toolsCookie },
    body: { url: "https://hooks.example/ping" },
  });
  check("webhooks feature override blocks test-webhook", hookDisabled.status === 403 && (await hookDisabled.json()).code === "FEATURE_DISABLED");

  const csrfHeaders = { "content-type": "application/json", cookie: toolsCookie, origin: "https://evil.example", "cf-connecting-ip": "203.0.113.211" };
  const csrfBad = await request(env, "/api/auth/profile" + tq, {
    method: "POST",
    headers: csrfHeaders,
    body: { name: "Evil Name" },
  });
  check("CSRF rejects cross-origin cookie write", csrfBad.status === 403 && (await csrfBad.json()).code === "CSRF_REJECTED" && db.prepare("SELECT name FROM users WHERE id = ?").get(toolsRow.id).name === "Tools User", String(csrfBad.status));
  const csrfMissing = await request(env, "/api/auth/profile" + tq, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: toolsCookie, "cf-connecting-ip": "203.0.113.211" },
    body: { name: "No Origin Name" },
    noOrigin: true,
  });
  check("CSRF rejects cookie write without Origin or Referer", csrfMissing.status === 403 && (await csrfMissing.json()).code === "CSRF_REJECTED");
  const csrfGood = await request(env, "/api/auth/profile" + tq, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: toolsCookie, referer: HOST + "/workspace", "cf-connecting-ip": "203.0.113.211" },
    body: { name: "Tools User" },
    noOrigin: true,
  });
  check("CSRF accepts same-origin Referer", csrfGood.status === 200, String(csrfGood.status));
}

{
  // Complete admin views: detail, events, branch update and pack list/delete.
  const adminIp = "203.0.113.213";
  const adminHeaders = { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": adminIp };
  const toolsEmail = db.prepare("SELECT email FROM users WHERE email LIKE 'tools_%' ORDER BY id DESC LIMIT 1").get().email;
  const toolsRow = db.prepare("SELECT id FROM users WHERE email = ?").get(toolsEmail);
  const detail = await request(env, "/api/admin/users/detail?email=" + encodeURIComponent(toolsEmail), { headers: adminHeaders });
  const detailData = await detail.json();
  check("GET /api/admin/users/detail returns user, devices, upgrades, payments and referrals", detail.status === 200 && detailData.user.email === toolsEmail && Array.isArray(detailData.devices) && Array.isArray(detailData.upgrade_requests) && Array.isArray(detailData.payments) && typeof detailData.referrals_count === "number", JSON.stringify(detailData).slice(0, 180));
  const eventsRes = await request(env, "/api/admin/events?limit=5&kind=admin_config", { headers: adminHeaders });
  const eventsData = await eventsRes.json();
  check("GET /api/admin/events returns cursor-paginated audit feed", eventsRes.status === 200 && Array.isArray(eventsData.events) && eventsData.events.length >= 1 && eventsData.events.every((e) => e.kind === "admin_config") && typeof eventsData.has_more === "boolean", JSON.stringify(eventsData).slice(0, 180));
  const branchInsert = db.prepare("INSERT INTO branches (owner_user_id, name, status, created_at) VALUES (?, ?, 'active', ?)").run(toolsRow.id, "Admin Branch", timestamp());
  const branchId = Number(branchInsert.lastInsertRowid);
  const branchUpdate = await request(env, "/api/admin/branches/update", {
    method: "POST",
    headers: adminHeaders,
    body: { branch_id: branchId, status: "paused", commission_split_pct: 15.5, monthly_lead_cap: 75, branding_name: "Tools Brand", booking_url: "https://cal.example/tools" },
  });
  const branchData = await branchUpdate.json();
  check("POST /api/admin/branches/update updates branch fields", branchUpdate.status === 200 && branchData.branch.status === "paused" && branchData.branch.commission_split_pct === 15.5 && branchData.branch.monthly_lead_cap === 75 && branchData.branch.branding_name === "Tools Brand" && branchData.branch.booking_url === "https://cal.example/tools", JSON.stringify(branchData).slice(0, 200));
  const packsRes = await request(env, "/api/admin/packs", { headers: { "x-admin-secret": ADMIN, "cf-connecting-ip": "203.0.113.214" } });
  const packsData = await packsRes.json();
  const dhaka = (packsData.packs || []).find((p) => p.slug === "dhaka_bd") || {};
  check("GET /api/admin/packs lists packs with zone counts", packsRes.status === 200 && dhaka.zone_count === 2 && dhaka.zones_count === 2, JSON.stringify(dhaka));
  const packDeleteUnconfirmed = await request(env, "/api/admin/packs/delete", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "203.0.113.214" },
    body: { slug: "us_general" },
  });
  check("POST /api/admin/packs/delete refuses an unconfirmed permanent delete", packDeleteUnconfirmed.status === 400 && db.prepare("SELECT slug FROM country_packs WHERE slug = 'us_general'").get());
  const packDelete = await request(env, "/api/admin/packs/delete", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "203.0.113.214" },
    body: { slug: "us_general", confirm_slug: "us_general" },
  });
  const packDeleteData = await packDelete.json();
  check("POST /api/admin/packs/delete deletes a pack by slug when confirmed", packDelete.status === 200 && packDeleteData.deleted === 1 && !db.prepare("SELECT slug FROM country_packs WHERE slug = 'us_general'").get());
}

{
  // Constant-time compare, admin brute-force lockout and OTP single use.
  check("timingSafeEqual accepts equal strings and rejects differences", __test.timingSafeEqual("alpha", "alpha") === true && __test.timingSafeEqual("alpha", "beta") === false && __test.timingSafeEqual("short", "longer") === false);
  const lockIp = "203.0.113.250";
  for (let i = 0; i < 5; i += 1) {
    const bad = await request(env, "/api/admin/overview", { headers: { "x-admin-secret": "wrong-secret-" + i, "cf-connecting-ip": lockIp } });
    if (i === 0) check("wrong admin secret still returns 403", bad.status === 403, String(bad.status));
  }
  const locked = await request(env, "/api/admin/overview", { headers: { "x-admin-secret": ADMIN, "cf-connecting-ip": lockIp } });
  const lockedData = await locked.json();
  check("five failed admin attempts trigger a 429 lockout", locked.status === 429 && lockedData.code === "ADMIN_LOCKED" && lockedData.retry_after > 0, JSON.stringify(lockedData));
  const failedEvents = db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'admin_auth_failed' AND actor = ?").get(lockIp);
  check("failed admin attempts are logged to events", Number(failedEvents.c) >= 5, String(failedEvents.c));

  const otpEmail = "otp_" + Date.now() + "@rentagone.test";
  const otpProv = await request(env, "/api/admin/users/provision", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "203.0.113.251" },
    body: { email: otpEmail, plan: "PRO" },
  });
  const otpProvData = await otpProv.json();
  const verifyHeaders = { "content-type": "application/json", "cf-connecting-ip": "203.0.113.252" };
  const firstVerify = await request(env, "/api/auth/verify", { method: "POST", headers: verifyHeaders, body: { email: otpEmail, code: otpProvData.code } });
  const secondVerify = await request(env, "/api/auth/verify", { method: "POST", headers: verifyHeaders, body: { email: otpEmail, code: otpProvData.code } });
  const secondVerifyData = await secondVerify.json();
  const otpRow = db.prepare("SELECT used_at FROM auth_tokens WHERE email = ? ORDER BY id DESC LIMIT 1").get(otpEmail);
  check("OTP verifies once and rejects reuse", firstVerify.status === 200 && secondVerify.status === 401 && secondVerifyData.code === "INVALID_CODE" && Boolean(otpRow.used_at), JSON.stringify(secondVerifyData));
}

// -------------------------------------- v1.1.0 final merge: cloaking, vault, OTP, filters

{
  const health = await request(env, "/api/health");
  const healthData = await health.json();
  check("GET /api/health reports sandbox ok", health.status === 200 && healthData.sandbox === "ok", JSON.stringify(healthData));

  const hqOwnerEmail = "hqowner_" + Date.now() + "@rentagone.test";
  const hqAdminHeaders = { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "203.0.113.220" };
  const provOwner = await request(env, "/api/admin/users/provision", { method: "POST", headers: hqAdminHeaders, body: { email: hqOwnerEmail, plan: "OWNER" } });
  check("HQ OWNER fixture provisioned", provOwner.status === 200);
  const ownerCookie = await cookieFor(hqOwnerEmail);
  const guestHq = await request(env, "/hq");
  const guestHqBody = await guestHq.text();
  check("GET /hq cloaks as 404 for guests", guestHq.status === 404 && guestHqBody.includes("404") && !guestHqBody.includes("Owner unlock") && !guestHqBody.includes("rs_admin_session"), String(guestHq.status));
  const guestAdmin = await request(env, "/admin");
  check("GET /admin cloaks as 404 for guests", guestAdmin.status === 404, String(guestAdmin.status));
  const guestHqHtml = await request(env, "/hq.html");
  check("GET /hq.html cloaks as 404 for guests", guestHqHtml.status === 404, String(guestHqHtml.status));
  for (const plan of ["FREE", "PRO", "AGENCY"]) {
    const planEmail = "hq" + plan.toLowerCase() + "_" + Date.now() + "@rentagone.test";
    await request(env, "/api/admin/users/provision", { method: "POST", headers: hqAdminHeaders, body: { email: planEmail, plan } });
    const planCookie = await cookieFor(planEmail);
    const res = await request(env, "/hq", { headers: { cookie: planCookie } });
    check("GET /hq returns 404 for " + plan + " session", res.status === 404 && !(await res.text()).includes("Owner unlock"), String(res.status));
  }
  const ownerHq = await request(env, "/hq", { headers: { cookie: ownerCookie } });
  const ownerHqBody = await ownerHq.text();
  check("GET /hq returns 200 for an active OWNER session", ownerHq.status === 200 && ownerHqBody === hqHtml, String(ownerHq.status));
  const ownerAdmin = await request(env, "/admin", { headers: { cookie: ownerCookie } });
  check("GET /admin redirects an OWNER session to /hq", ownerAdmin.status === 301 && String(ownerAdmin.headers.get("location") || "").endsWith("/hq"), String(ownerAdmin.status));

  const unlockBad = await request(env, "/api/admin/unlock", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: ownerCookie, "cf-connecting-ip": "203.0.113.221" },
    body: { secret: "wrong-vault-secret" },
  });
  check("POST /api/admin/unlock rejects a wrong secret", unlockBad.status === 403, String(unlockBad.status));
  const unlockOk = await request(env, "/api/admin/unlock", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: ownerCookie, "cf-connecting-ip": "203.0.113.222" },
    body: { secret: ADMIN },
  });
  const unlockData = await unlockOk.json();
  const unlockCookieHeader = String(unlockOk.headers.get("set-cookie") || "");
  const adminPair = unlockCookieHeader.split(";")[0];
  check("POST /api/admin/unlock sets a signed rs_admin_session cookie",
    unlockOk.status === 200 && unlockData.ok === true && unlockData.unlocked === true && unlockData.expires_in === 7200 &&
    unlockCookieHeader.includes("rs_admin_session=") && unlockCookieHeader.includes("HttpOnly") && unlockCookieHeader.includes("SameSite=Strict") && unlockCookieHeader.includes("Max-Age=7200"),
    unlockCookieHeader.slice(0, 140));
  const bothCookies = ownerCookie + "; " + adminPair;
  const vaultOverview = await request(env, "/api/admin/overview", { headers: { cookie: bothCookies, "cf-connecting-ip": "203.0.113.223" } });
  check("rs_admin_session unlocks /api/admin/overview without x-admin-secret", vaultOverview.status === 200 && (await vaultOverview.json()).ok === true, String(vaultOverview.status));
  const vaultSummary = await request(env, "/api/branches/summary", { headers: { cookie: bothCookies, "cf-connecting-ip": "203.0.113.224" } });
  check("rs_admin_session unlocks /api/branches/summary for HQ", vaultSummary.status === 200 && (await vaultSummary.json()).ok === true, String(vaultSummary.status));
  const adminOnly = await request(env, "/api/admin/overview", { headers: { cookie: adminPair, "cf-connecting-ip": "203.0.113.225" } });
  check("rs_admin_session without OWNER rs_session is rejected", adminOnly.status === 403, String(adminOnly.status));
  const vaultEvents = db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'admin_unlock'").get();
  check("owner vault unlock is written to events", Number(vaultEvents.c) >= 1, String(vaultEvents.c));
  const lockRes = await request(env, "/api/admin/lock", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: bothCookies, "cf-connecting-ip": "203.0.113.226" },
    body: {},
  });
  const lockData = await lockRes.json();
  check("POST /api/admin/lock clears rs_admin_session", lockRes.status === 200 && lockData.ok === true && lockData.locked === true && String(lockRes.headers.get("set-cookie") || "").includes("Max-Age=0"), JSON.stringify(lockData));
  const afterLock = await request(env, "/api/admin/overview", { headers: { cookie: bothCookies, "cf-connecting-ip": "203.0.113.227" } });
  check("POST /api/admin/lock revokes the old admin session", afterLock.status === 403, String(afterLock.status));
}

{
  // Session-only identity: no body.email or ?email= fallback anywhere.
  const idEmail = "identity_" + Date.now() + "@rentagone.test";
  const idHeaders = { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "203.0.113.230" };
  await request(env, "/api/admin/users/provision", { method: "POST", headers: idHeaders, body: { email: idEmail, plan: "PRO" } });
  const idCookie = await cookieFor(idEmail);
  const otherEmail = "other_" + Date.now() + "@rentagone.test";
  await request(env, "/api/admin/users/provision", { method: "POST", headers: idHeaders, body: { email: otherEmail, plan: "FREE" } });
  const idRow = db.prepare("SELECT id FROM users WHERE email = ?").get(idEmail);
  db.prepare("INSERT INTO leads (user_id, place_hash, proof_id, business_name, status, synced_at) VALUES (?, 'identityhash', 'pf_identity', 'Identity Lead', 'LOCKED', ?)").run(idRow.id, timestamp());
  const noCookieBulk = await request(env, "/api/leads/bulk", { method: "POST", headers: { "content-type": "application/json" }, body: { email: idEmail, ids: [1], status: "Pitched" } });
  check("POST /api/leads/bulk rejects body.email without a session", noCookieBulk.status === 401, String(noCookieBulk.status));
  const noCookieStatus = await request(env, "/api/leads/status", { method: "POST", headers: { "content-type": "application/json" }, body: { email: idEmail, place_hash: "identityhash", status: "Pitched" } });
  check("POST /api/leads/status rejects body.email without a session", noCookieStatus.status === 401, String(noCookieStatus.status));
  const noCookieExport = await request(env, "/api/leads/export?format=json&email=" + encodeURIComponent(idEmail));
  check("GET /api/leads/export rejects ?email= without a session", noCookieExport.status === 401, String(noCookieExport.status));
  const noCookieMe = await request(env, "/api/auth/me?email=" + encodeURIComponent(idEmail));
  check("GET /api/auth/me rejects ?email= without a session", noCookieMe.status === 401, String(noCookieMe.status));
  const noCookieApprove = await request(env, "/api/auth/device/approve", { method: "POST", headers: { "content-type": "application/json" }, body: { user_code: "RS-NONE", email: idEmail } });
  check("POST /api/auth/device/approve rejects body.email without a session", noCookieApprove.status === 401, String(noCookieApprove.status));
  const noCookieDnc = await request(env, "/api/dnc?email=" + encodeURIComponent(idEmail));
  check("GET /api/dnc rejects ?email= without a session", noCookieDnc.status === 401, String(noCookieDnc.status));
  const noCookieAgency = await request(env, "/api/agency/profile", { method: "POST", headers: { "content-type": "application/json" }, body: { email: idEmail, agency_name: "Spoof" } });
  check("POST /api/agency/profile rejects body.email without a session", noCookieAgency.status === 401, String(noCookieAgency.status));
  const noCookieRefs = await request(env, "/api/referrals?email=" + encodeURIComponent(idEmail));
  check("GET /api/referrals rejects ?email= without a session", noCookieRefs.status === 401, String(noCookieRefs.status));
  const noCookieMine = await request(env, "/api/upgrades/mine?email=" + encodeURIComponent(idEmail));
  check("GET /api/upgrades/mine rejects ?email= without a session", noCookieMine.status === 401, String(noCookieMine.status));
  const noCookieRevoke = await request(env, "/api/auth/device/revoke", { method: "POST", headers: { "content-type": "application/json" }, body: { email: idEmail, device_hash: "x" } });
  check("POST /api/auth/device/revoke rejects body.email without a session", noCookieRevoke.status === 401, String(noCookieRevoke.status));
  const noCookieProfile = await request(env, "/api/auth/profile", { method: "POST", headers: { "content-type": "application/json" }, body: { email: idEmail, name: "Spoof" } });
  check("POST /api/auth/profile rejects body.email without a session", noCookieProfile.status === 401, String(noCookieProfile.status));
  const switchMe = await request(env, "/api/auth/me?email=" + encodeURIComponent(otherEmail), { headers: { cookie: idCookie } });
  const switchData = await switchMe.json();
  check("a valid cookie cannot be switched with ?email= to another account", switchMe.status === 200 && switchData.email === idEmail && switchData.email !== otherEmail, JSON.stringify({ got: switchData.email }));
  const ownExport = await request(env, "/api/leads/export?format=json", { headers: { cookie: idCookie } });
  const ownExportData = await ownExport.json();
  check("GET /api/leads/export works with the session cookie only", ownExport.status === 200 && ownExportData.ok === true && ownExportData.leads.some((l) => l.business_name === "Identity Lead"), JSON.stringify(ownExportData).slice(0, 140));
}

{
  // Self-serve email OTP: unconfigured, Resend, Brevo and rate limiting.
  const otpUserEmail = "emailotp_" + Date.now() + "@rentagone.test";
  const otpAdminHeaders = { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "203.0.113.231" };
  await request(env, "/api/admin/users/provision", { method: "POST", headers: otpAdminHeaders, body: { email: otpUserEmail, plan: "FREE" } });
  const envNone = { ...env, RESEND_API_KEY: "", BREVO_API_KEY: "" };
  const notCfg = await request(envNone, "/api/auth/request-code", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.232" }, body: { email: otpUserEmail } });
  const notCfgData = await notCfg.json();
  check("POST /api/auth/request-code answers 503 EMAIL_NOT_CONFIGURED with no provider", notCfg.status === 503 && notCfgData.code === "EMAIL_NOT_CONFIGURED", JSON.stringify(notCfgData));
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (target, init) => {
    calls.push({ url: String(target), init: init || {} });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const envResend = { ...env, RESEND_API_KEY: "re_test_key", BREVO_API_KEY: "" };
    const resendRes = await request(envResend, "/api/auth/request-code", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.233" }, body: { email: otpUserEmail } });
    const resendData = await resendRes.json();
    const resendCall = calls.find((c) => c.url.includes("api.resend.com"));
    const resendPayload = resendCall ? JSON.parse(resendCall.init.body) : {};
    const tokenRow = db.prepare("SELECT code_hash, expires_at, used_at FROM auth_tokens WHERE email = ? ORDER BY id DESC LIMIT 1").get(otpUserEmail);
    check("POST /api/auth/request-code dispatches through Resend",
      resendRes.status === 200 && resendData.ok === true && resendData.sent === true && resendData.message === "If an account exists, a sign-in code was sent." &&
      Boolean(resendCall) && String(resendCall.init.headers.authorization || "").includes("Bearer re_test_key") &&
      Array.isArray(resendPayload.to) && resendPayload.to[0] === otpUserEmail && resendPayload.from === "noreply@rentasweep.app" && /\d{6}/.test(resendPayload.text || ""), JSON.stringify(resendData));
    check("request-code stores a 15 minute one time auth token", Boolean(tokenRow) && tokenRow.used_at === null && Date.parse(tokenRow.expires_at) - Date.now() > 10 * 60 * 1000, JSON.stringify(tokenRow));
    calls.length = 0;
    const envBrevo = { ...env, RESEND_API_KEY: "", BREVO_API_KEY: "brevo_test_key" };
    const brevoRes = await request(envBrevo, "/api/auth/request-code", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.234" }, body: { email: otpUserEmail } });
    const brevoCall = calls.find((c) => c.url.includes("api.brevo.com"));
    const brevoPayload = brevoCall ? JSON.parse(brevoCall.init.body) : {};
    check("POST /api/auth/request-code dispatches through Brevo",
      brevoRes.status === 200 && Boolean(brevoCall) && String(brevoCall.init.headers["api-key"] || "") === "brevo_test_key" &&
      brevoPayload.sender && brevoPayload.sender.name === "RentaSweep" && brevoPayload.sender.email === "noreply@rentasweep.app" &&
      Array.isArray(brevoPayload.to) && brevoPayload.to[0].email === otpUserEmail && /\d{6}/.test(brevoPayload.textContent || ""), JSON.stringify(brevoPayload).slice(0, 160));
    const unknownRes = await request(envResend, "/api/auth/request-code", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.235" }, body: { email: "nobody_" + Date.now() + "@example.org" } });
    const unknownData = await unknownRes.json();
    check("request-code returns the generic message for unknown emails", unknownRes.status === 200 && unknownData.ok === true && unknownData.message === "If an account exists, a sign-in code was sent." && unknownData.sent === true, JSON.stringify(unknownData));
    const rlEmail = "ratelimit_" + Date.now() + "@example.org";
    let rlFourth = null;
    for (let i = 0; i < 4; i += 1) {
      const res = await request(envResend, "/api/auth/request-code", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.236" }, body: { email: rlEmail } });
      if (i === 3) rlFourth = res;
      else if (res.status !== 200) check("request-code first three calls pass", false, String(res.status));
    }
    const rlData = await rlFourth.json();
    check("request-code rate limits to 3 per email per 15 minutes", rlFourth.status === 429 && rlData.code === "RATE_LIMITED", JSON.stringify(rlData));
  } finally {
    globalThis.fetch = realFetch;
  }
}

{
  // Server-side sniper and follow-up filters.
  const filterEmail = "filters_" + Date.now() + "@rentagone.test";
  const filterAdminHeaders = { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": "203.0.113.237" };
  await request(env, "/api/admin/users/provision", { method: "POST", headers: filterAdminHeaders, body: { email: filterEmail, plan: "PRO" } });
  const filterCookie = await cookieFor(filterEmail);
  const filterRow = db.prepare("SELECT id FROM users WHERE email = ?").get(filterEmail);
  const ins = db.prepare("INSERT INTO leads (user_id, place_hash, proof_id, business_name, status, synced_at, defect_flags_json, phone_type, reception_number, primary_channel, website, rating, reviews_count, pipeline_status, pitched_at, friction_score) VALUES (?, ?, ?, ?, 'LOCKED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 50)");
  ins.run(filterRow.id, "fburn", "pf_fburn", "Filter Ad Burn", timestamp(), JSON.stringify(["BURNING_AD_SPEND"]), "UNKNOWN", "", "whatsapp", "https://burn.example", 4.0, 10, "New", null);
  ins.run(filterRow.id, "frich", "pf_frich", "Filter Rich No Site", timestamp(), "[]", "UNKNOWN", "", "whatsapp", "", 4.8, 80, "New", null);
  ins.run(filterRow.id, "fmobile", "pf_fmobile", "Filter Mobile", timestamp(), "[]", "MOBILE", "", "whatsapp", "https://mobile.example", 4.0, 10, "New", null);
  ins.run(filterRow.id, "frecep", "pf_frecep", "Filter Reception", timestamp(), "[]", "FIXED_LINE", "+8801712000001", "call", "https://recep.example", 4.0, 10, "New", null);
  ins.run(filterRow.id, "fdue", "pf_fdue", "Filter Due Old", timestamp(), "[]", "UNKNOWN", "", "whatsapp", "https://due.example", 4.0, 10, "Pitched", new Date(Date.now() - 4 * 86400000).toISOString().replace(/\.\d{3}Z$/, "Z"));
  ins.run(filterRow.id, "ffresh", "pf_ffresh", "Filter Fresh Pitch", timestamp(), "[]", "UNKNOWN", "", "whatsapp", "https://fresh.example", 4.0, 10, "Pitched", timestamp());
  for (const [sniper, name] of [["BURNING_AD_SPEND", "Filter Ad Burn"], ["RICH_NO_WEBSITE", "Filter Rich No Site"], ["DIRECT_MOBILE", "Filter Mobile"], ["RECEPTION", "Filter Reception"]]) {
    const res = await request(env, "/api/leads?sniper=" + sniper + "&limit=50", { headers: { cookie: filterCookie } });
    const data = await res.json();
    check("GET /api/leads?sniper=" + sniper + " filters in SQL and updates total", res.status === 200 && data.total === 1 && data.count === 1 && data.leads[0].business_name === name, JSON.stringify({ total: data.total, names: (data.leads || []).map((l) => l.business_name) }));
  }
  const dueRes = await request(env, "/api/leads?followup_due=1&limit=50", { headers: { cookie: filterCookie } });
  const dueData = await dueRes.json();
  check("GET /api/leads?followup_due=1 filters in SQL and updates total", dueRes.status === 200 && dueData.total === 1 && dueData.count === 1 && dueData.leads[0].business_name === "Filter Due Old" && dueData.leads[0].followup_due === true, JSON.stringify({ total: dueData.total, names: (dueData.leads || []).map((l) => l.business_name) }));
}

{
  // Live SOCIAL_* overrides through /api/admin/config. Support and Payoneer keys are current.
  const socialIp = "203.0.113.238";
  const socialHeaders = { "content-type": "application/json", "x-admin-secret": ADMIN, "cf-connecting-ip": socialIp };
  const emailKey = await request(env, "/api/admin/config", {
    method: "POST",
    headers: socialHeaders,
    body: { SUPPORT_EMAIL: "help@example.org" },
  });
  check("admin config accepts a support email override", emailKey.status === 200, String(emailKey.status));
  const setSocial = await request(env, "/api/admin/config", {
    method: "POST",
    headers: socialHeaders,
    body: { PAYMENT_INSTRUCTIONS: "Pay, then send the transaction ID.", SOCIAL_IG_URL: "https://instagram.com/rentasweep", SOCIAL_X_URL: "javascript:void(0)", SOCIAL_TT_URL: "", SOCIAL_YT_URL: "https://youtube.com/@rentasweep" },
  });
  const setSocialData = await setSocial.json();
  check("admin config accepts live string keys for socials and keeps support keys", setSocial.status === 200 && setSocialData.config.SUPPORT_EMAIL === "help@example.org" && typeof setSocialData.config.PAY_PAYONEER_EMAIL === "string" && setSocialData.config.SOCIAL_IG_URL === "https://instagram.com/rentasweep", JSON.stringify(setSocialData).slice(0, 200));
  const cfgRes = await request(env, "/api/config");
  const cfgData = await cfgRes.json();
  check("GET /api/config exposes support_email and keeps valid https socials only",
    cfgData.support_email === "help@example.org" && cfgData.payment_instructions === "Pay, then send the transaction ID." &&
    cfgData.socials.ig === "https://instagram.com/rentasweep" && cfgData.socials.x === "" && cfgData.socials.tt === "" && cfgData.socials.yt === "https://youtube.com/@rentasweep",
    JSON.stringify({ support: cfgData.support_email, socials: cfgData.socials }));
  const restoreSocial = await request(env, "/api/admin/config", {
    method: "POST",
    headers: socialHeaders,
    body: { SUPPORT_EMAIL: "rentasweep.app@gmail.com", PAYMENT_INSTRUCTIONS: "Pick a payment rail, send the amount for your plan, then submit the transaction ID in the upgrade dialog.", SOCIAL_IG_URL: "", SOCIAL_X_URL: "", SOCIAL_TT_URL: "", SOCIAL_YT_URL: "" },
  });
  const cfgAfterRestore = await (await request(env, "/api/config")).json();
  check("support and social config restores cleanly", restoreSocial.status === 200 && cfgAfterRestore.support_email === "rentasweep.app@gmail.com");
}

{
  // Sandbox live results cache per URL for 5 minutes.
  const realFetch = globalThis.fetch;
  let sandboxCalls = 0;
  globalThis.fetch = async () => {
    sandboxCalls += 1;
    return new Response("<!doctype html><html><head><meta name='viewport' content='width=device-width'><title>Cache Test</title></head><body><h1>Cache Test</h1><a href='tel:+8801712000002'>call</a></body></html>", { status: 200, headers: { "content-type": "text/html" } });
  };
  try {
    const sandboxHeaders = { "content-type": "application/json", "cf-connecting-ip": "203.0.113.239" };
    const first = await request(env, "/api/sandbox", { method: "POST", headers: sandboxHeaders, body: { url: "https://cache-test.example", niche: "dental", city: "Austin", country: "US" } });
    const firstData = await first.json();
    const afterFirst = sandboxCalls;
    const second = await request(env, "/api/sandbox", { method: "POST", headers: sandboxHeaders, body: { url: "https://cache-test.example", niche: "dental", city: "Austin", country: "US" } });
    const secondData = await second.json();
    check("POST /api/sandbox caches live results per URL for 5 minutes",
      first.status === 200 && firstData.ok === true && firstData.live === true && second.status === 200 && secondData.ok === true && afterFirst >= 1 && sandboxCalls === afterFirst && firstData.audit.friction_score === secondData.audit.friction_score,
      JSON.stringify({ afterFirst, sandboxCalls, first: first.status, second: second.status }));
  } finally {
    globalThis.fetch = realFetch;
  }
}

{
  // Static assets and Claude frontend reconciliation.
  const listsRes = await request(env, "/lists.js");
  check("retired /lists.js is not served", listsRes.status === 404, String(listsRes.status));
  const uiRes = await request(env, "/ui.js");
  const uiBody = await uiRes.text();
  check("worker serves /ui.js with cookie auth, RS.note, RS.labelFor and the OTP helper", uiRes.status === 200 && uiBody.includes("labelFor") && uiBody.includes("note:alertIn") && uiBody.includes("credentials:'same-origin'") && uiBody.includes("apiFetch:api") && uiBody.includes("R.otp=function"), String(uiRes.status));
  const cssRes = await request(env, "/styles.css");
  const cssBody = await cssRes.text();
  // The Owner HQ section is scoped under body.hq and has its own larger radii.
  // The legacy design system rules before that block still keep small radii.
  const hqCssAt = cssBody.indexOf("Owner HQ. V2.0 unslop pass");
  const legacyCss = hqCssAt > 0 ? cssBody.slice(0, hqCssAt) : cssBody;
  check("worker serves /styles.css with small radii and two column mobile footer", cssRes.status === 200 && legacyCss.includes("--r-lg:6px") && legacyCss.includes("grid-template-columns:repeat(2,minmax(0,1fr))") && !/border-radius:\s*(1[0-9]|[2-9][0-9])px/.test(legacyCss), String(cssRes.status));
  const swRes = await request(env, "/sw.js");
  const manifestRes = await request(env, "/manifest.json");
  check("worker serves /sw.js and /manifest.json", swRes.status === 200 && manifestRes.status === 200 && String(manifestRes.headers.get("content-type")).includes("manifest"), String(swRes.status) + "/" + String(manifestRes.status));
  check("legacy_frontend directory is removed from the delivered product", !existsSync(join(here, "..", "legacy_frontend")));
  check("active public HTML is only the React shells, owner console, branded 404 and offline fallback", JSON.stringify(readdirSync(publicDir).filter((f) => f.endsWith(".html")).sort()) === JSON.stringify(["404.html", "hq.html", "index.html", "offline.html"]) && !existsSync(join(publicDir, "lists.js")), readdirSync(publicDir).filter((f) => f.endsWith(".html")).join(","));
  check("hq.html uses user detail field names and admin branch summary", hqHtml.includes("feature_overrides") && hqHtml.includes("device_hash") && hqHtml.includes("/api/branches/summary") && hqHtml.includes("/api/admin/unlock") && hqHtml.includes("/api/admin/lock") && !hqHtml.includes("x-admin-secret") && !hqHtml.includes("localStorage.setItem"));
  check("owner HQ page keeps header, footer and theme parity with support settings and no old email", hqHtml.includes('class="rs-head"') && hqHtml.includes('id="theme"') && hqHtml.includes('class="rs-foot"') && hqHtml.includes("SUPPORT_EMAIL") && hqHtml.includes("PAY_PAYONEER_EMAIL") && !hqHtml.includes("support@rentasweep.com") && hqHtml.includes("/ui.js"));
  // Canonical React copy checks: docs, legal and auth flows live in the built bundle.
  const reactJs = readdirSync(join(publicDir, "assets")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(publicDir, "assets", f), "utf8")).join("\n");
  check("React public bundle carries docs, legal and auth flow copy", ["install.sh", "install.ps1", "rentasweep login", "Refund policy", "14 days", "/api/auth/verify", "/api/auth/device/approve", "/api/upgrades/request", "magic", "rentasweep.app@gmail.com"].every((m) => reactJs.includes(m)) && !reactJs.includes("support@rentasweep.com"));
  check("React public bundle carries changelog and legal content", ["Dual-Polarity Design System", "Proof Cards", "Worldwide Phone Waterfall", "v1.0.0 | Initial Public Release", "delete your account", "10 business days", "rentasweep sweep --place", "rentasweep status"].every((m) => reactJs.includes(m)));
}

// ------------------------------------------------------- v1.1.2 email auth flag

{
  const brevoEnv = { ...env, BREVO_API_KEY: "brevo-test-key", RESEND_API_KEY: "" };
  const brevoRes = await request(brevoEnv, "/api/config");
  const brevoData = await brevoRes.json();
  check(
    "GET /api/config returns email_auth_enabled true when BREVO_API_KEY is present",
    brevoRes.status === 200 && brevoData.email_auth_enabled === true && brevoData.flags && brevoData.flags.email_auth_enabled === true && brevoData.feature_flags && brevoData.feature_flags.EMAIL_AUTH_ENABLED === true,
    JSON.stringify({ email_auth_enabled: brevoData.email_auth_enabled, flags: brevoData.flags }).slice(0, 200)
  );
  const resendEnv = { ...env, BREVO_API_KEY: "", RESEND_API_KEY: "resend-test-key" };
  const resendRes = await request(resendEnv, "/api/config");
  const resendData = await resendRes.json();
  check("GET /api/config returns email_auth_enabled true when RESEND_API_KEY is present", resendRes.status === 200 && resendData.email_auth_enabled === true, String(resendData.email_auth_enabled));
  const noProviderEnv = { ...env, BREVO_API_KEY: "", RESEND_API_KEY: "" };
  const noProviderRes = await request(noProviderEnv, "/api/config");
  const noProviderData = await noProviderRes.json();
  check("GET /api/config keeps email_auth_enabled false without an email provider", noProviderRes.status === 200 && noProviderData.email_auth_enabled === false, String(noProviderData.email_auth_enabled));
  const oldMeta = db.prepare("SELECT value FROM meta WHERE key = 'runtime_config_json'").get();
  try {
    db.prepare("INSERT INTO meta (key, value, updated_at) VALUES ('runtime_config_json', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").run(JSON.stringify({ EMAIL_AUTH_ENABLED: false }), new Date().toISOString());
    await new Promise((resolve) => setTimeout(resolve, 2100));
    const overrideRes = await request(brevoEnv, "/api/config");
    const overrideData = await overrideRes.json();
    check("runtime_config_json overrides email_auth_enabled to false when a provider exists", overrideRes.status === 200 && overrideData.email_auth_enabled === false, String(overrideData.email_auth_enabled));
  } finally {
    if (oldMeta && oldMeta.value != null) {
      db.prepare("INSERT INTO meta (key, value, updated_at) VALUES ('runtime_config_json', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").run(oldMeta.value, new Date().toISOString());
    } else {
      db.prepare("DELETE FROM meta WHERE key = 'runtime_config_json'").run();
    }
  }
  const pngRes = await request(env, "/icon-192.png");
  check("worker serves PNG icons from the static asset map", pngRes.status === 200 && String(pngRes.headers.get("content-type")).includes("image/png"), String(pngRes.status));
}

// ------------------------------------- pass 3 independent audit regressions

{
  const auditEmail = "audit_signed_" + Date.now() + "@rentagone.test";
  db.prepare("INSERT INTO users (email, name, plan, role, status, created_at) VALUES (?, ?, 'PRO', 'member', 'active', ?)")
    .run(auditEmail, auditEmail, timestamp());
  const replayQuery = await signedListQuery({ email: auditEmail, limit: "10" });
  const replayFirst = await request(env, "/api/leads?" + replayQuery);
  const replaySecond = await request(env, "/api/leads?" + replayQuery);
  check("signed query nonce replay is rejected", replayFirst.status === 200 && replaySecond.status === 401, JSON.stringify({ first: replayFirst.status, second: replaySecond.status }));
  const staleParams = { email: auditEmail, limit: "10", timestamp: "2020-01-01T00:00:00Z", nonce: nonce() };
  staleParams.signature = await __test.hmacHex(SECRET, __test.canonical(staleParams));
  const staleQuery = await request(env, "/api/leads?" + new URLSearchParams(staleParams).toString());
  check("signed query with a stale timestamp is rejected", staleQuery.status === 401, String(staleQuery.status));
  const missingNonceParams = { email: auditEmail, limit: "10", timestamp: timestamp() };
  missingNonceParams.signature = await __test.hmacHex(SECRET, __test.canonical(missingNonceParams));
  const missingNonce = await request(env, "/api/leads?" + new URLSearchParams(missingNonceParams).toString());
  check("signed query without a nonce is rejected", missingNonce.status === 401, String(missingNonce.status));
  const dncReplayBody = { email: auditEmail, domain: "audit-replay.example", timestamp: timestamp(), nonce: nonce() };
  dncReplayBody.signature = await __test.hmacHex(SECRET, __test.canonical(dncReplayBody));
  const dncFirst = await request(env, "/api/dnc", { method: "POST", headers: { "content-type": "application/json" }, body: dncReplayBody });
  const dncSecond = await request(env, "/api/dnc", { method: "POST", headers: { "content-type": "application/json" }, body: dncReplayBody });
  check("signed DNC body nonce replay is rejected", dncFirst.status === 200 && dncSecond.status === 401, JSON.stringify({ first: dncFirst.status, second: dncSecond.status }));
  const syncNoNonce = { email: auditEmail, leads: [], timestamp: timestamp() };
  syncNoNonce.signature = await __test.hmacHex(SECRET, __test.canonical(syncNoNonce));
  const syncNoNonceRes = await request(env, "/api/leads/sync", { method: "POST", headers: { "content-type": "application/json" }, body: syncNoNonce });
  check("signed sync without a nonce is rejected", syncNoNonceRes.status === 401, String(syncNoNonceRes.status));
  const syncStale = { email: auditEmail, leads: [], timestamp: "2020-01-01T00:00:00Z", nonce: nonce() };
  syncStale.signature = await __test.hmacHex(SECRET, __test.canonical(syncStale));
  const syncStaleRes = await request(env, "/api/leads/sync", { method: "POST", headers: { "content-type": "application/json" }, body: syncStale });
  check("signed sync with a stale timestamp is rejected", syncStaleRes.status === 401 && (await syncStaleRes.json()).code === "SESSION_EXPIRED", String(syncStaleRes.status));
  const scorePayload = { email: auditEmail, plan: "PRO", device_id: "audit-score-device", timestamp: timestamp(), nonce: nonce(), leads: [] };
  const scoreBody = { payload: scorePayload };
  scoreBody.signature = await __test.hmacHex(SECRET, __test.canonical(scorePayload));
  const scoreFirst = await request(env, "/api/score-and-filter", { method: "POST", headers: { "content-type": "application/json" }, body: scoreBody });
  const scoreSecond = await request(env, "/api/score-and-filter", { method: "POST", headers: { "content-type": "application/json" }, body: scoreBody });
  check("score-and-filter nonce replay is rejected", scoreFirst.status === 200 && scoreSecond.status === 401, JSON.stringify({ first: scoreFirst.status, second: scoreSecond.status }));

  const suspendedEmail = "audit_susp_" + Date.now() + "@rentagone.test";
  db.prepare("INSERT INTO users (email, name, plan, role, status, disabled, created_at) VALUES (?, ?, 'PRO', 'member', 'suspended', 1, ?)")
    .run(suspendedEmail, suspendedEmail, timestamp());
  const suspQuery = await request(env, "/api/leads?" + await signedListQuery({ email: suspendedEmail }));
  check("suspended account cannot read leads with a signed query", suspQuery.status === 403, String(suspQuery.status));
  const suspDncBody = { email: suspendedEmail, domain: "audit-suspended.example", timestamp: timestamp(), nonce: nonce() };
  suspDncBody.signature = await __test.hmacHex(SECRET, __test.canonical(suspDncBody));
  const suspDnc = await request(env, "/api/dnc", { method: "POST", headers: { "content-type": "application/json" }, body: suspDncBody });
  check("suspended account cannot add DNC with a signed body", suspDnc.status === 401, String(suspDnc.status));
  const suspDncQuery = await request(env, "/api/dnc?" + await signedListQuery({ email: suspendedEmail }));
  check("suspended account cannot read DNC with a signed query", suspDncQuery.status === 401, String(suspDncQuery.status));

  const holdEmail = "audit_hold_" + Date.now() + "@rentagone.test";
  db.prepare("INSERT INTO users (email, name, plan, role, status, created_at) VALUES (?, ?, 'PRO', 'member', 'hold', ?)")
    .run(holdEmail, holdEmail, timestamp());
  const holdCookie = await cookieFor(holdEmail);
  const holdDnc = await request(env, "/api/dnc", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: holdCookie },
    body: { domain: "audit-hold.example" },
  });
  check("hold account cannot add DNC", holdDnc.status === 403 && (await holdDnc.json()).code === "ACCOUNT_ON_HOLD", String(holdDnc.status));
  const holdDncList = await request(env, "/api/dnc", { headers: { cookie: holdCookie } });
  check("hold account can still read DNC", holdDncList.status === 200, String(holdDncList.status));
}

{
  const ownerEmail = "audit_owner_" + Date.now() + "@rentagone.test";
  db.prepare("INSERT INTO users (email, name, plan, role, status, created_at) VALUES (?, ?, 'OWNER', 'owner', 'active', ?)")
    .run(ownerEmail, ownerEmail, timestamp());
  const ownerCookie = await cookieFor(ownerEmail);
  const freeEmail = "audit_free_" + Date.now() + "@rentagone.test";
  db.prepare("INSERT INTO users (email, name, plan, role, status, created_at) VALUES (?, ?, 'FREE', 'member', 'active', ?)")
    .run(freeEmail, freeEmail, timestamp());
  const freeCookie = await cookieFor(freeEmail);
  const anonGet = await request(env, "/hq", { noOrigin: true });
  const anonHead = await request(env, "/hq", { method: "HEAD", noOrigin: true });
  const freeHead = await request(env, "/hq", { method: "HEAD", headers: { cookie: freeCookie }, noOrigin: true });
  const ownerGet = await request(env, "/hq", { headers: { cookie: ownerCookie } });
  check("/hq cloaks anonymous GET and HEAD with 404", anonGet.status === 404 && anonHead.status === 404, JSON.stringify({ get: anonGet.status, head: anonHead.status }));
  check("/hq cloaks non-owner HEAD with 404", freeHead.status === 404, String(freeHead.status));
  check("/hq serves the owner", ownerGet.status === 200, String(ownerGet.status));
}

{
  const failEmail = "audit_mailfail_" + Date.now() + "@rentagone.test";
  const failEnv = { ...env, RESEND_API_KEY: "audit-fail-key", BREVO_API_KEY: "" };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (target) => {
    if (String(target).includes("api.resend.com")) {
      return new Response(JSON.stringify({ message: "provider unavailable" }), { status: 503, headers: { "content-type": "application/json" } });
    }
    throw new Error("unexpected fetch in audit mail failure test: " + String(target));
  };
  try {
    const res = await request(failEnv, "/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.50" },
      body: { email: failEmail, name: "Mail Fail" },
    });
    const data = await res.json();
    const row = db.prepare("SELECT status FROM users WHERE email = ?").get(failEmail);
    check("signup reports 502 when the email provider rejects the message", res.status === 502 && data.code === "EMAIL_SEND_FAILED" && !String(res.headers.get("set-cookie") || "").includes("rs_session=") && Boolean(row) && row.status === "pending", JSON.stringify({ status: res.status, code: data.code, row }));
  } finally {
    globalThis.fetch = realFetch;
  }
}

// --------------------------------------------------------------------- done

const leakCheck = db
  .prepare("SELECT COUNT(*) AS total FROM leads WHERE payload_json LIKE '%est_monthly_leak%'")
  .get();
check("no stored lead carries a revenue estimate", Number(leakCheck.total) === 0, String(leakCheck.total));

db.close();
console.log("");
console.log("worker e2e tests passed: " + passed);
