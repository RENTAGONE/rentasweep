import test from "node:test";
import assert from "node:assert/strict";
import { request, setUnauthenticatedHandler, resetUnauthenticatedLatch } from "../src/api/client.ts";
import { ApiError } from "../src/lib/errors.ts";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

test("request: GET sends same-origin credentials, no body, no email param", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const out = await request<{ ok: boolean }>("GET", "/api/auth/me", {}, { fetchImpl: async (url, init) => { seen = { url, init }; return json(200, { ok: true }); } });
  assert.deepEqual(out, { ok: true });
  assert.equal(seen!.init.credentials, "same-origin");
  assert.equal(seen!.init.cache, "no-store");
  assert.equal(seen!.init.body, undefined);
  assert.equal(seen!.url.includes("email"), false);
});

test("request: POST serialises JSON and drops empty query values", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  await request("POST", "/api/leads/status", { body: { id: 1, status: "Pitched" }, query: { a: "", b: undefined, c: 2 } }, {
    fetchImpl: async (url, init) => { seen = { url, init }; return json(200, { ok: true }); },
  });
  assert.equal(seen!.url, "/api/leads/status?c=2");
  assert.equal((seen!.init.headers as Record<string, string>)["content-type"], "application/json");
  assert.equal(seen!.init.body, JSON.stringify({ id: 1, status: "Pitched" }));
});

test("request: ok:false body with HTTP 200 is an error, not a success", async () => {
  await assert.rejects(request("POST", "/x", { body: {} }, { fetchImpl: async () => json(200, { ok: false, code: "QUOTA_EXCEEDED", message: "used" }) }), (e: unknown) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.kind, "quota");
    return true;
  });
});

test("request: legacy error shape and retry_after are normalised", async () => {
  await assert.rejects(request("GET", "/x", {}, { fetchImpl: async () => json(429, { ok: false, code: "RATE_LIMITED", message: "slow", retry_after: 900 }) }), (e: unknown) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.retryAfter, 900);
    return true;
  });
  await assert.rejects(request("GET", "/x", {}, { fetchImpl: async () => json(403, { ok: false, error: "session not found" }) }), (e: unknown) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.kind, "forbidden");
    return true;
  });
});

test("request: network failure on a write marks the outcome unknown; on a read it does not", async () => {
  const boom = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(request("POST", "/x", { body: {} }, { fetchImpl: boom }), (e: unknown) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.kind, "network");
    assert.equal(e.outcomeUnknown, true);
    return true;
  });
  await assert.rejects(request("GET", "/x", {}, { fetchImpl: boom }), (e: unknown) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.outcomeUnknown, false);
    return true;
  });
});

test("request: malformed JSON is an integration error, no fabricated defaults", async () => {
  await assert.rejects(request("GET", "/x", {}, { fetchImpl: async () => new Response("<html>oops</html>", { status: 200 }) }), (e: unknown) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.kind, "malformed");
    return true;
  });
});

test("request: timeout aborts and reports TIMEOUT", async () => {
  await assert.rejects(
    request("GET", "/x", { timeoutMs: 20 }, { fetchImpl: (_u, init) => new Promise((_r, rej) => { init.signal!.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))); }) }),
    (e: unknown) => {
      assert.ok(e instanceof ApiError);
      assert.equal(e.kind, "timeout");
      return true;
    },
  );
});

test("401 triggers exactly one coordinated sign-out, auth screens opt out", async () => {
  let calls = 0;
  setUnauthenticatedHandler(() => { calls += 1; });
  const unauth = async () => json(401, { ok: false, code: "SESSION_MISSING", message: "x" });
  await assert.rejects(request("GET", "/api/leads", {}, { fetchImpl: unauth }));
  await assert.rejects(request("GET", "/api/leads", {}, { fetchImpl: unauth }));
  assert.equal(calls, 1, "repeated 401s do not loop");
  resetUnauthenticatedLatch();
  await assert.rejects(request("POST", "/api/auth/verify", { body: {}, coordinate401: false }, { fetchImpl: unauth }));
  assert.equal(calls, 1, "auth screens do not trigger the global handler");
  setUnauthenticatedHandler(null);
});
