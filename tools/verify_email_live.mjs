// V1.7 live email verification against an isolated staging deployment.
//
//   EMAIL_TEST_ALLOW_LIVE=1 STAGING_URL=https://staging.example \
//   EMAIL_TEST_ADDRESS=you+rentasweep-test@your-inbox.example \
//   EMAIL_TEST_OTP=123456 \
//   node tools/verify_email_live.mjs
//
// Use EMAIL_TEST_MAGIC=<token from the magic link> instead of EMAIL_TEST_OTP if
// you prefer to test the magic link path. The token or code comes from the real
// test inbox; this script cannot read the inbox by itself.
//
// The script refuses production hosts. It requests three sign-in emails in total
// (rate limit test), verifies one credential, checks invalid and replay
// rejection, then signs out the test session.
//
// Optional: --out /tmp/v17_email.json writes the JSON result. STAGING_ORIGIN
// overrides the Origin header (defaults to STAGING_URL). No secrets or codes are
// printed.

import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
const outPath = outIndex >= 0 ? args[outIndex + 1] : "";
const base = String(process.env.STAGING_URL || "").replace(/\/$/, "");
const origin = String(process.env.STAGING_ORIGIN || base).replace(/\/$/, "");
const allow = String(process.env.EMAIL_TEST_ALLOW_LIVE || "").trim();
const address = String(process.env.EMAIL_TEST_ADDRESS || "").trim().toLowerCase();
const otp = String(process.env.EMAIL_TEST_OTP || "").trim();
const magic = String(process.env.EMAIL_TEST_MAGIC || "").trim();

if (!base || !allow || !address || (!otp && !magic)) {
  console.error("Set EMAIL_TEST_ALLOW_LIVE=1, STAGING_URL, EMAIL_TEST_ADDRESS and one of EMAIL_TEST_OTP or EMAIL_TEST_MAGIC. Nothing was sent.");
  process.exit(2);
}
let host = "";
try { host = new URL(base).hostname.toLowerCase(); } catch (err) { host = ""; }
if (!(host.includes("staging") || host === "localhost" || host === "127.0.0.1")) {
  console.error("Refusing live email test: host must contain staging or be localhost/127.0.0.1.");
  process.exit(2);
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
  console.error("EMAIL_TEST_ADDRESS must be a valid email address.");
  process.exit(2);
}

let ipSeq = 0;
function ip() {
  ipSeq += 1;
  return "203.0.113." + (200 + (ipSeq % 40));
}

const results = [];
let failed = 0;
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 240) });
  if (!ok) failed += 1;
  console.log((ok ? "ok " : "not ok ") + name + (detail ? " :: " + String(detail).slice(0, 240) : ""));
}

async function req(path, options = {}) {
  const headers = { accept: "application/json", origin, "cf-connecting-ip": ip(), ...(options.headers || {}) };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  const response = await fetch(base + path, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    redirect: "manual",
  });
  const text = await response.text();
  let body = {};
  try { body = JSON.parse(text); } catch (err) { body = { raw: text.slice(0, 200) }; }
  let cookie = "";
  try {
    const list = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [response.headers.get("set-cookie") || ""];
    const raw = list.find((x) => x && x.startsWith("rs_session="));
    if (raw) cookie = raw.split(";")[0];
  } catch (err) { cookie = ""; }
  return { status: response.status, body, text, cookie };
}

const genericHint = "If an account exists, a sign-in code was sent.";
const send1 = await req("/api/auth/request-code", { method: "POST", body: { email: address } });
const send1Ok = send1.status === 200 && send1.body && send1.body.ok === true && send1.body.sent === true && String(send1.body.message || "") === genericHint;
check("request-code accepts the test address and does not reveal account existence", send1Ok, "status " + send1.status + " code " + (send1.body && send1.body.code));
if (send1.status === 503 || send1.status === 502) {
  check("email provider is configured and accepted the send", false, "status " + send1.status + " " + (send1.body && (send1.body.code || send1.body.message || "")));
}

const invalidCode = otp && otp !== "000000" ? "000000" : "111111";
const invalid = await req("/api/auth/verify", { method: "POST", body: { email: address, code: invalidCode } });
check("an invalid code is rejected", invalid.status === 401 && invalid.body && invalid.body.ok === false && ["INVALID_CODE", "SESSION_MISSING"].includes(String(invalid.body.code)), "status " + invalid.status + " code " + (invalid.body && invalid.body.code));

let verify;
if (otp) {
  verify = await req("/api/auth/verify", { method: "POST", body: { email: address, code: otp } });
} else {
  verify = await req("/api/auth/verify", { method: "POST", body: { email: address, magic } });
}
check("the code or magic token from the test inbox verifies and sets rs_session", verify.status === 200 && verify.body && verify.body.ok === true && Boolean(verify.cookie) && String(verify.body.email || "").toLowerCase() === address, "status " + verify.status + " cookie " + (verify.cookie ? "present" : "missing") + " code " + (verify.body && verify.body.code));

let sessionCookie = verify.cookie || "";
if (sessionCookie) {
  const me = await req("/api/auth/me", { cookie: sessionCookie });
  check("the new session cookie reads /api/auth/me", me.status === 200 && me.body && me.body.ok === true && String(me.body.email || "").toLowerCase() === address, "status " + me.status + " plan " + (me.body && me.body.plan));
} else {
  check("the new session cookie reads /api/auth/me", false, "no session cookie");
}

const replay = otp
  ? await req("/api/auth/verify", { method: "POST", body: { email: address, code: otp } })
  : await req("/api/auth/verify", { method: "POST", body: { email: address, magic } });
check("replaying the same code or magic token is rejected", replay.status === 401 && replay.body && replay.body.ok === false, "status " + replay.status + " code " + (replay.body && replay.body.code));

const send2 = await req("/api/auth/request-code", { method: "POST", body: { email: address } });
const send3 = await req("/api/auth/request-code", { method: "POST", body: { email: address } });
check("the next two sign-in requests are still accepted (three total per 15 minutes)", send2.status === 200 && send3.status === 200, "second " + send2.status + " third " + send3.status);
const send4 = await req("/api/auth/request-code", { method: "POST", body: { email: address } });
check("the fourth sign-in request is rate limited with 429 RATE_LIMITED", send4.status === 429 && send4.body && send4.body.code === "RATE_LIMITED" && Number(send4.body.retry_after) > 0, "status " + send4.status + " code " + (send4.body && send4.body.code));

if (sessionCookie) {
  const logout = await req("/api/auth/logout", { method: "POST", cookie: sessionCookie, body: {} });
  check("logout succeeds for the test session", logout.status === 200 && logout.body && logout.body.ok === true, "status " + logout.status);
  const afterLogout = await req("/api/auth/me", { cookie: sessionCookie });
  check("the logged-out session cookie is rejected", afterLogout.status === 401, "status " + afterLogout.status);
} else {
  check("logout succeeds for the test session", false, "no session cookie");
  check("the logged-out session cookie is rejected", false, "no session cookie");
}

const report = {
  tool: "verify_email_live",
  version: "1.7",
  generated_at: new Date().toISOString(),
  staging_url: base,
  test_address_masked: address.replace(/^(.).*(@.*)$/, "$1***$2"),
  credential_kind: otp ? "otp" : "magic",
  passed: results.filter((r) => r.ok).length,
  failed,
  total: results.length,
  results,
};
if (outPath) writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log("\nSUMMARY " + JSON.stringify({ passed: report.passed, failed, total: report.total }));
if (failed > 0) process.exitCode = 1;
