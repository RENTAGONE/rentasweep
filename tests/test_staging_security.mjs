// BE-20 / BE-21 staging security regression suite.
//
//   node tests/test_staging_security.mjs
//
// Runs the Worker against an isolated in-memory staging database with fixture
// accounts only (reserved .invalid domain). Never prints credentials, tokens
// or cookies.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";
import { makeD1, openDatabase } from "./lib/d1_sqlite.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(here, "..", "cloudflare_app", "schema.sql"), "utf8");
const HOST = "https://staging.rentasweep.test";
const SECRET = "staging-session-secret-be20";
const ADMIN = "staging-admin-secret-be20";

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
  LATEST_VERSION: "1.1.2-staging",
  PAYMENTS_ENABLED: "true",
  PUBLIC_SIGNUP_ENABLED: "true",
};

function stamp() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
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

function addUser(email, plan, role, status = "active", disabled = 0, branchId = null) {
  db.prepare(
    "INSERT INTO users (email, name, plan, role, branch_id, max_devices, token_version, status, disabled, created_at) VALUES (?, ?, ?, ?, ?, 2, 1, ?, ?, ?)"
  ).run(email, email, plan, role, branchId, status, disabled, stamp());
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email);
}

const stampNow = Date.now();
const agencyEmail = "agency_inviter_" + stampNow + "@staging.rentasweep.invalid";
const agency = addUser(agencyEmail, "AGENCY", "owner");
const agencyCookie = await cookieFor(agencyEmail);
const branchRes = await request(env, "/api/branches/mint", {
  method: "POST",
  headers: { "content-type": "application/json", cookie: agencyCookie },
  body: { name: "Staging Security Branch", region_code: "PH", commission_split_pct: 20 },
});
const branchData = await branchRes.json();
check("AGENCY can mint its own branch", branchRes.status === 200 && branchData.branch_id > 0, JSON.stringify(branchData));
const branchId = branchData.branch_id;

// Other agency branch (for ownership checks).
const otherAgencyEmail = "agency_other_" + stampNow + "@staging.rentasweep.invalid";
addUser(otherAgencyEmail, "AGENCY", "owner");
const otherBranchId = Number(
  db.prepare("INSERT INTO branches (owner_user_id, name, status, created_at) VALUES ((SELECT id FROM users WHERE email = ?), 'Other Branch', 'active', ?)")
    .run(otherAgencyEmail, stamp()).lastInsertRowid
);

// Isolated target accounts, one of each protected type.
const targets = [
  { email: "free_target_" + stampNow + "@staging.rentasweep.invalid", plan: "FREE", role: "member", status: "active", disabled: 0, branchId: null },
  { email: "pro_target_" + stampNow + "@staging.rentasweep.invalid", plan: "PRO", role: "member", status: "active", disabled: 0, branchId: null },
  { email: "owner_target_" + stampNow + "@staging.rentasweep.invalid", plan: "OWNER", role: "owner", status: "active", disabled: 0, branchId: null },
  { email: "member_target_" + stampNow + "@staging.rentasweep.invalid", plan: "FREE", role: "rep", status: "active", disabled: 0, branchId: otherBranchId },
  { email: "suspended_target_" + stampNow + "@staging.rentasweep.invalid", plan: "PRO", role: "rep", status: "suspended", disabled: 1, branchId: null },
].map((t) => {
  const row = addUser(t.email, t.plan, t.role, t.status, t.disabled, t.branchId);
  return { ...t, id: row.id };
});

// ---------------------------------------------------------------- BE-20
// Existing accounts: invitation is refused, nothing changes, no credential.

for (const target of targets) {
  const before = db.prepare("SELECT role, branch_id, status, disabled, token_version FROM users WHERE id = ?").get(target.id);
  const tokensBefore = db.prepare("SELECT COUNT(*) AS c FROM auth_tokens WHERE user_id = ?").get(target.id).c;
  const res = await request(env, "/api/branches/members", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: agencyCookie },
    body: { branch_id: branchId, email: target.email, role: "branch_lead" },
  });
  const body = await res.json();
  const after = db.prepare("SELECT role, branch_id, status, disabled, token_version FROM users WHERE id = ?").get(target.id);
  const tokensAfter = db.prepare("SELECT COUNT(*) AS c FROM auth_tokens WHERE user_id = ?").get(target.id).c;
  check("BE-20 refuse invitation for existing " + target.plan + " account", res.status === 409 && body.code === "ACCOUNT_EXISTS", JSON.stringify({ status: res.status, code: body.code }));
  check("BE-20 no credential returned for " + target.plan + " target", body.otp_code === undefined && body.magic_url === undefined && !JSON.stringify(body).match(/\b\d{6}\b/) && !JSON.stringify(body).includes("magic="), "response keys=" + Object.keys(body).join(","));
  check("BE-20 role, branch, status and disabled unchanged for " + target.plan, JSON.stringify(before) === JSON.stringify(after), JSON.stringify({ before, after }));
  check("BE-20 no auth token issued for " + target.plan, tokensBefore === tokensAfter && tokensAfter === 0, String(tokensAfter));
}

// An inviter cannot turn a credential into a session for a target account.
{
  const owner = targets.find((t) => t.plan === "OWNER");
  const res = await request(env, "/api/branches/members", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: agencyCookie },
    body: { branch_id: branchId, email: owner.email, role: "rep" },
  });
  const body = await res.json();
  // Any attempt to verify with the (absent) fields must fail and must not
  // produce a session cookie.
  const verify = await request(env, "/api/auth/verify", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.20" },
    body: { email: owner.email, code: body.otp_code || "", magic: body.magic_url || "" },
  });
  check("BE-20 invitations cannot obtain a session for an existing account", res.status === 409 && verify.status !== 200 && !String(verify.headers.get("set-cookie") || "").includes("rs_session="), String(verify.status));
}

// Suspended target cannot be reactivated or receive a credential.
{
  const suspended = targets.find((t) => t.status === "suspended");
  const res = await request(env, "/api/branches/members", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: agencyCookie },
    body: { branch_id: branchId, email: suspended.email, role: "rep" },
  });
  const row = db.prepare("SELECT status, disabled FROM users WHERE id = ?").get(suspended.id);
  check("BE-20 suspended account stays suspended and disabled", res.status === 409 && row.status === "suspended" && row.disabled === 1, JSON.stringify(row));
  const verify = await request(env, "/api/auth/verify", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.21" },
    body: { email: suspended.email, magic: "not-a-real-token" },
  });
  check("BE-20 suspended account cannot verify", verify.status === 403 || verify.status === 401, String(verify.status));
}

// Invalid invitations and authorization checks.
{
  const badEmail = await request(env, "/api/branches/members", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: agencyCookie },
    body: { branch_id: branchId, email: "not-an-email", role: "rep" },
  });
  check("invalid invitation email rejected", badEmail.status === 400 && (await badEmail.json()).code === "INVALID_INPUT");
  const badRole = await request(env, "/api/branches/members", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: agencyCookie },
    body: { branch_id: branchId, email: "new_" + stampNow + "@staging.rentasweep.invalid", role: "owner" },
  });
  check("invalid invitation role rejected", badRole.status === 400 && (await badRole.json()).code === "INVALID_INPUT");
  const missingBranch = await request(env, "/api/branches/members", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: agencyCookie },
    body: { branch_id: 999999, email: "new_" + stampNow + "@staging.rentasweep.invalid", role: "rep" },
  });
  check("unknown branch rejected", missingBranch.status === 404 && (await missingBranch.json()).code === "BRANCH_FORBIDDEN");
  const foreignBranch = await request(env, "/api/branches/members", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: agencyCookie },
    body: { branch_id: otherBranchId, email: "new_" + stampNow + "@staging.rentasweep.invalid", role: "rep" },
  });
  check("another agency's branch rejected", foreignBranch.status === 403 && (await foreignBranch.json()).code === "BRANCH_FORBIDDEN");
  const noSession = await request(env, "/api/branches/members", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: { branch_id: branchId, email: "new_" + stampNow + "@staging.rentasweep.invalid", role: "rep" },
  });
  check("invitation requires a session", noSession.status === 401);
  const freeEmail = "free_inviter_" + stampNow + "@staging.rentasweep.invalid";
  addUser(freeEmail, "FREE", "member");
  const freeCookie = await cookieFor(freeEmail);
  const notManager = await request(env, "/api/branches/members", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: freeCookie },
    body: { branch_id: branchId, email: "new_" + stampNow + "@staging.rentasweep.invalid", role: "rep" },
  });
  check("non-manager cannot invite", notManager.status === 403 && (await notManager.json()).code === "TIER_LOCKED");
}

// New account invitation: email only, no credential to inviter, /verify magic URL.
let inviteToken = "";
{
  const inviteEmail = "new_invitee_" + stampNow + "@staging.rentasweep.invalid";
  const inviteEnv = { ...env, BREVO_API_KEY: "staging-brevo-key" };
  const realFetch = globalThis.fetch;
  let mailPayload = null;
  globalThis.fetch = async (url, options = {}) => {
    if (/brevo\.com/.test(String(url))) {
      mailPayload = JSON.parse(options.body);
      return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "content-type": "application/json" } });
    }
    throw new Error("unexpected external fetch during staging security test: " + String(url));
  };
  try {
    const res = await request(inviteEnv, "/api/branches/members", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: agencyCookie },
      body: { branch_id: branchId, email: inviteEmail, role: "rep" },
    });
    const body = await res.json();
    check("new account invitation accepted", res.status === 200 && body.invited === true && body.email === inviteEmail && body.role === "rep" && body.branch_id === branchId, JSON.stringify(body));
    check("new account invitation returns no credentials", body.otp_code === undefined && body.magic_url === undefined && !JSON.stringify(body).includes("magic="), "keys=" + Object.keys(body).join(","));
    const to = mailPayload && mailPayload.to && mailPayload.to[0] && mailPayload.to[0].email;
    const text = String((mailPayload && (mailPayload.textContent || mailPayload.text)) || "");
    const match = text.match(/https?:\/\/[^\s]+\/verify\?magic=[^\s]+/);
    const link = match ? new URL(match[0].replace(/[).,]+$/, "")) : null;
    inviteToken = link ? link.searchParams.get("magic") || "" : "";
    check("invitation email sent to intended invitee", to === inviteEmail, String(to || "no recipient"));
    check("BE-21 invitation magic URL points at /verify", Boolean(link) && link.pathname === "/verify" && link.searchParams.get("email") === inviteEmail && inviteToken.length === 64, link ? link.pathname : "no link");
    check("invitation email never points at /workspace?magic", !text.includes("/workspace?magic="));
  } finally {
    globalThis.fetch = realFetch;
  }

  // Complete the invitation flow through /api/auth/verify.
  const verifyHeaders = { "content-type": "application/json", "cf-connecting-ip": "198.51.100.30" };
  const verify = await request(env, "/api/auth/verify", {
    method: "POST",
    headers: verifyHeaders,
    body: { magic: inviteToken, email: inviteEmail },
  });
  const verifyBody = await verify.json();
  const cookie = String(verify.headers.get("set-cookie") || "").split(";")[0];
  check("BE-21 invited user verifies into a session", verify.status === 200 && verifyBody.ok === true && cookie.startsWith("rs_session="), JSON.stringify(verifyBody));
  const me = await request(env, "/api/auth/me", { headers: { cookie } });
  const meData = await me.json();
  check("invited user session is scoped to branch and role", me.status === 200 && meData.email === inviteEmail && meData.role === "rep" && meData.branch_id === branchId && meData.branch_info && meData.branch_info.id === branchId && meData.plan === "FREE", JSON.stringify({ role: meData.role, branch: meData.branch_id, plan: meData.plan }));
  const reuse = await request(env, "/api/auth/verify", {
    method: "POST",
    headers: verifyHeaders,
    body: { magic: inviteToken, email: inviteEmail },
  });
  check("BE-21 invitation token is single use", reuse.status === 401, String(reuse.status));

  // No email provider: refuse before creating the account.
  const noMailEmail = "nomail_" + stampNow + "@staging.rentasweep.invalid";
  const noMail = await request(env, "/api/branches/members", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: agencyCookie },
    body: { branch_id: branchId, email: noMailEmail, role: "rep" },
  });
  const noMailBody = await noMail.json();
  const created = db.prepare("SELECT id FROM users WHERE email = ?").get(noMailEmail);
  check("invitation without email provider fails closed", noMail.status === 503 && noMailBody.code === "EMAIL_NOT_CONFIGURED" && !created, JSON.stringify(noMailBody));
}

if (process.exitCode) {
  console.error("staging security tests FAILED");
} else {
  console.log("\nstaging security tests passed: " + passed);
}
