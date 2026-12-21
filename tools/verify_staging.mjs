// Verify the seeded local staging environment through the real Worker fetch
// handler. Run tools/seed_staging.mjs first.
//
//   node tools/verify_staging.mjs [--db .staging/rentasweep-staging.sqlite]

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";
import { makeD1, openDatabase } from "../tests/lib/d1_sqlite.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
function arg(name, fallback) {
  const index = process.argv.indexOf("--" + name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}
const dbFile = resolve(root, arg("db", join(".staging", "rentasweep-staging.sqlite")));
if (!existsSync(dbFile)) {
  console.error("Staging database not found. Run: node tools/seed_staging.mjs");
  process.exit(1);
}
const SECRET = process.env.STAGING_SESSION_SECRET || "dev-session-secret-change-me";
const HOST = "https://rentasweep-staging.local";
const publicDir = join(root, "cloudflare_app", "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const db = openDatabase(dbFile);
const env = {
  DB: makeD1(db),
  ASSETS: {
    async fetch(input) {
      const pathname = decodeURIComponent(new URL(new Request(input).url).pathname);
      const file = resolve(publicDir, normalize(pathname).replace(/^([/\\])+/, ""));
      if (!file.startsWith(publicDir) || !existsSync(file) || !statSync(file).isFile()) {
        return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
      }
      return new Response(readFileSync(file), { status: 200, headers: { "content-type": TYPES[extname(file)] || "application/octet-stream" } });
    },
  },
  SESSION_HMAC_SECRET: SECRET,
  ADMIN_SECRET: "dev-admin-secret",
  PUBLIC_ORIGIN: HOST,
  LATEST_VERSION: "1.1.2-staging",
  PAYMENTS_ENABLED: "true",
  PUBLIC_SIGNUP_ENABLED: "true",
  EMAIL_AUTH_ENABLED: "true",
  HUNT_OWNER_AGENCY_ENABLED: "false",
};

async function request(path, options = {}) {
  const headers = { origin: HOST, ...(options.headers || {}) };
  return worker.fetch(
    new Request(HOST + path, {
      method: options.method || "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    env,
    { waitUntil() {} }
  );
}

async function cookieFor(email) {
  const u = db.prepare("SELECT id, token_version FROM users WHERE email = ?").get(email);
  if (!u) throw new Error("missing fixture " + email);
  return "rs_session=" + u.id + "." + (await __test.hmacHex(SECRET, u.id + ":" + (u.token_version || 1)));
}

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log((ok ? "ok " : "NOT OK ") + name + (detail ? " :: " + detail : ""));
}

const accounts = {
  free: "free@staging.rentasweep.invalid",
  pro: "pro@staging.rentasweep.invalid",
  agency: "agency@staging.rentasweep.invalid",
  owner: "owner@staging.rentasweep.invalid",
  member: "member@staging.rentasweep.invalid",
  suspended: "suspended@staging.rentasweep.invalid",
  hold: "hold@staging.rentasweep.invalid",
};

const cfgRes = await request("/api/config");
const cfg = await cfgRes.json();
record("GET /api/config on staging", cfgRes.status === 200 && cfg.ok === true && cfg.payments_enabled === true, "rails=" + (cfg.payment_rails || []).length);

for (const [label, email] of Object.entries(accounts)) {
  const cookie = await cookieFor(email);
  const res = await request("/api/auth/me", { headers: { cookie } });
  const data = await res.json();
  if (label === "suspended") {
    record("suspended fixture blocked at /api/auth/me", res.status === 403 && data.code === "ACCOUNT_SUSPENDED", JSON.stringify(data));
  } else if (label === "hold") {
    record("on-hold fixture /api/auth/me", res.status === 200 && data.status === "hold" && data.payout_hold === 1, "status=" + data.status);
    const holdExport = await request("/api/leads/export", { headers: { cookie } });
    const holdBody = await holdExport.json();
    record("on-hold fixture blocked on export", holdExport.status === 403 && holdBody.code === "ACCOUNT_ON_HOLD", JSON.stringify(holdBody));
  } else {
    record("fixture " + label + " /api/auth/me", res.status === 200 && data.email === email && data.capabilities && data.capabilities.plan === data.plan, "plan=" + data.plan + " role=" + data.role + " branch=" + (data.branch_id ?? "null"));
  }
}

// FREE leads: one locked god lead and one unlocked lead.
{
  const cookie = await cookieFor(accounts.free);
  const res = await request("/api/leads?limit=50", { headers: { cookie } });
  const data = await res.json();
  const locked = (data.leads || []).find((l) => l.track === "Track C");
  const unlocked = (data.leads || []).find((l) => l.track === "Track A");
  record("FREE lead list covers locked and unlocked fixtures", res.status === 200 && Boolean(locked) && locked.locked === true && !locked.business_name && Boolean(unlocked) && unlocked.locked !== true && unlocked.business_name === "Staging Open Lead", "total=" + data.total + " count=" + data.count);
}

// PRO history and branch summary for AGENCY; branch member scope.
{
  const proCookie = await cookieFor(accounts.pro);
  const mine = await request("/api/upgrades/mine", { headers: { cookie: proCookie } });
  const mineData = await mine.json();
  record("PRO upgrade/payment history fixture", mine.status === 200 && mineData.upgrade_requests.length >= 1 && mineData.payments.length >= 1, "upgrades=" + mineData.upgrade_requests.length + " payments=" + mineData.payments.length);
}
{
  const agencyCookie = await cookieFor(accounts.agency);
  const summary = await request("/api/branches/summary", { headers: { cookie: agencyCookie } });
  const sumData = await summary.json();
  const branch = (sumData.branches || [])[0] || {};
  record("AGENCY branch summary fixture", summary.status === 200 && branch.branch_id > 0 && branch.leads >= 1 && typeof branch.split_payout === "number", JSON.stringify({ name: branch.name, leads: branch.leads, closed_value: branch.closed_value, split_payout: branch.split_payout }));
  const dnc = await request("/api/dnc", { headers: { cookie: agencyCookie } });
  const dncData = await dnc.json();
  record("DNC fixture readable", dnc.status === 200 && dncData.entries.length >= 1, "entries=" + dncData.entries.length);
  const proof = await request("/p/pf_staging_agency_branch");
  const proofBody = await proof.text();
  const views = db.prepare("SELECT proof_views FROM leads WHERE proof_id = 'pf_staging_agency_branch'").get().proof_views;
  record("Proof Card fixture renders", proof.status === 200 && proofBody.includes("Staging Agency Branch Lead") && proof.headers.get("content-security-policy") !== null, "views=" + views);
  const hooks = await request("/api/leads/test-webhook", { method: "POST", headers: { "content-type": "application/json", cookie: agencyCookie }, body: { url: "http://127.0.0.1/hook" } });
  record("SSRF guard stays on for webhook test", hooks.status === 400, String(hooks.status));
}
{
  const memberCookie = await cookieFor(accounts.member);
  const res = await request("/api/auth/me", { headers: { cookie: memberCookie } });
  const data = await res.json();
  record("branch member fixture scoped to branch", res.status === 200 && data.branch_id === data.branch_info.id && data.role === "rep", "branch=" + data.branch_id);
}

// Frontend integration on staging.
{
  const home = await request("/");
  const homeBody = await home.text();
  record("canonical public site served at /", home.status === 200 && homeBody.includes('rel="canonical" href="/"') && homeBody.includes("/assets/") && Boolean(home.headers.get("content-security-policy")), String(home.status));
  const login = await request("/login");
  const loginBody = await login.text();
  record("canonical login route serves the React shell", login.status === 200 && loginBody === homeBody, String(login.status));
  const retiredNext = await request("/next/");
  const retiredNextBody = await retiredNext.text();
  record("retired /next/ is a branded 404, not a second app", retiredNext.status === 404 && retiredNextBody.includes("404") && Boolean(retiredNext.headers.get("content-security-policy")), String(retiredNext.status));
  const shell = await request("/workspace/leads");
  const shellBody = await shell.text();
  record("workspace shell served at /workspace/*", shell.status === 200 && shellBody.includes("Workspace | RentaSweep") && shellBody.includes("/assets/") && Boolean(shell.headers.get("content-security-policy")), String(shell.status));
  const api = await request("/api/health");
  const apiData = await api.json();
  record("API works alongside frontend routes", api.status === 200 && apiData.ok === true, JSON.stringify(apiData));
}

const failed = results.filter((r) => !r.ok);
console.log("\nstaging verification: " + (results.length - failed.length) + "/" + results.length + " checks passed");
if (failed.length) process.exit(1);
