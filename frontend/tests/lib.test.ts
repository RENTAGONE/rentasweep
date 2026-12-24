import test from "node:test";
import assert from "node:assert/strict";
import { scoreView, readScore } from "../src/lib/score.ts";
import { contactView, whatsappHref, telHref, LABEL_DIRECT_MOBILE, LABEL_VERIFIED_WHATSAPP, LABEL_RECEPTION, LABEL_UNKNOWN } from "../src/lib/contact.ts";
import { loadSavedViews, saveView, deleteSavedView } from "../src/lib/savedViews.ts";
import { safeReturnPath, safeExternalUrl, normaliseWebsiteInput } from "../src/lib/safeUrl.ts";
import { ApiError, describeError, classify } from "../src/lib/errors.ts";
import { queryFromParams, queryToParams, queryToApiParams, withFilter, EMPTY_QUERY, activeFilterCount, clearFilters, pageCount } from "../src/lib/filters.ts";
import { quotaView, hostOf, formatDate } from "../src/lib/format.ts";
import { leadFindings } from "../src/lib/findings.ts";
import { resolveCapabilities } from "../src/lib/capabilities.ts";
import { visibleRails } from "../src/lib/payments.ts";

test("score bands: exact boundaries and polarity", () => {
  assert.equal(scoreView(100).band, "critical");
  assert.equal(scoreView(70).band, "critical");
  assert.equal(scoreView(69).band, "amber");
  assert.equal(scoreView(69.9).band, "amber");
  assert.equal(scoreView(40).band, "amber");
  assert.equal(scoreView(39).band, "green");
  assert.equal(scoreView(0).band, "green");
  assert.equal(scoreView(0).value, 0, "zero is a real score, not missing");
});

test("score: missing, invalid and out-of-range are unavailable, never clamped or zero", () => {
  for (const bad of [null, undefined, "", "abc", NaN, -1, 101, 250, Infinity]) {
    const v = scoreView(bad);
    assert.equal(v.band, "unavailable", String(bad));
    assert.equal(v.value, null);
  }
  assert.equal(readScore("55"), 55);
});

test("contact: mobile label and WhatsApp status are separate facts", () => {
  assert.ok(LABEL_DIRECT_MOBILE.includes("Mobile number found"), LABEL_DIRECT_MOBILE);
  assert.ok(LABEL_DIRECT_MOBILE.includes("WhatsApp: unverified"), LABEL_DIRECT_MOBILE);
  assert.ok(!LABEL_DIRECT_MOBILE.startsWith("DIRECT MOBILE"), "must not look like a WhatsApp readiness badge");
  const view = contactView({ sniper_tags: ["DIRECT_MOBILE"], phone: "+639170000001" });
  assert.equal(view.whatsappVerified, false);
  assert.equal(whatsappHref(view), "");
});

test("contact: classification only from backend evidence", () => {
  assert.equal(contactView({ sniper_tags: ["DIRECT_MOBILE"], phone: "+639170000001" }).label, LABEL_DIRECT_MOBILE);
  assert.equal(contactView({ sniper_tags: ["DIRECT_MOBILE", "WHATSAPP_VERIFIED"], phone: "+639170000001" }).label, LABEL_VERIFIED_WHATSAPP);
  assert.equal(contactView({ sniper_tags: ["RECEPTION"], reception_number: "+6328000000" }).label, LABEL_RECEPTION);
  assert.equal(contactView({ sniper_tags: [], phone: "+639170000001" }).label, LABEL_UNKNOWN, "a mobile-looking number alone is not classified");
  assert.equal(contactView({ phone: "+639170000001" }).kind, "unknown");
  assert.equal(contactView({ sniper_tags: ["BURNING_AD_SPEND"] }).kind, "unknown");
  assert.equal(contactView({ sniper_tags: ["DIRECT_MOBILE", "RECEPTION"], phone: "+639170000001", reception_number: "+6328000000" }).kind, "both");
  assert.equal(contactView({ sniper_tags: ["WHATSAPP_VERIFIED"], phone: "+639170000001" }).whatsappVerified, false, "verification alone without a mobile tag is not enough");
});

test("contact: WhatsApp link only for verified WhatsApp evidence, never for an unverified mobile", () => {
  assert.equal(whatsappHref(contactView({ sniper_tags: ["DIRECT_MOBILE", "WHATSAPP_VERIFIED"], phone: "+63 917 000 0001" })), "https://wa.me/639170000001");
  assert.equal(whatsappHref(contactView({ sniper_tags: ["DIRECT_MOBILE"], phone: "+63 917 000 0001" })), "", "a mobile number alone never gets a WhatsApp link");
  assert.equal(whatsappHref(contactView({ sniper_tags: ["RECEPTION"], phone: "+63 917 000 0001" })), "");
  assert.equal(whatsappHref(contactView({ phone: "+63 917 000 0001" })), "");
  assert.equal(whatsappHref(contactView({ sniper_tags: ["DIRECT_MOBILE", "WHATSAPP_VERIFIED"], phone: "12" })), "", "too short to dial");
  assert.equal(telHref("+63 2 8000 0000"), "tel:+63280000000");
  assert.equal(telHref("abc"), "");
});

test("saved views: stored in this browser only, trimmed and removable", () => {
  const store: Record<string, string> = {};
  const original = (globalThis as any).window;
  (globalThis as any).window = { localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } } };
  try {
    assert.equal(loadSavedViews().length, 0);
    saveView("Dentists", { ...EMPTY_QUERY, q: "dental", status: "New" });
    saveView("Follow-ups", { ...EMPTY_QUERY, followupDue: true });
    const views = loadSavedViews();
    assert.equal(views.length, 2);
    assert.equal(views[0].name, "Follow-ups");
    assert.equal(views[0].query.followupDue, true);
    assert.equal(views[1].query.q, "dental");
    deleteSavedView("Follow-ups");
    assert.equal(loadSavedViews().length, 1);
  } finally {
    (globalThis as any).window = original;
  }
});

test("safeReturnPath rejects open redirects", () => {
  const allow = ["/workspace", "/next"];
  assert.equal(safeReturnPath("/workspace/leads?q=a", allow, "/workspace"), "/workspace/leads?q=a");
  for (const bad of ["https://evil.test/workspace", "//evil.test", "/\\evil", "javascript:alert(1)", "/workspace\n/x", "/other", "/workspace/../x:y/..//", 42, null]) {
    const out = safeReturnPath(bad, allow, "/workspace");
    if (bad === "/workspace/../x:y/..//") assert.ok(out.startsWith("/workspace"));
    else assert.equal(out, "/workspace", String(bad));
  }
  assert.equal(safeReturnPath("/workspacex", allow, "/fallback"), "/fallback", "prefix must match a path segment");
});

test("external urls: only http(s)", () => {
  assert.equal(safeExternalUrl("javascript:alert(1)"), "");
  assert.equal(safeExternalUrl("data:text/html,x"), "");
  assert.equal(safeExternalUrl("example.com/a"), "https://example.com/a");
  assert.equal(safeExternalUrl("http://example.com"), "http://example.com/");
});

test("website input validation", () => {
  assert.equal(normaliseWebsiteInput("example.com").ok, true);
  assert.equal(normaliseWebsiteInput("https://example.com/path?x=1").ok, true);
  assert.equal(normaliseWebsiteInput("").ok, false);
  assert.equal(normaliseWebsiteInput("not a url").ok, false);
  assert.equal(normaliseWebsiteInput("ftp://example.com").ok, false);
  assert.equal(normaliseWebsiteInput("localhost").ok, false);
});

test("error classification and copy", () => {
  assert.equal(classify(403, "ACCOUNT_ON_HOLD"), "hold");
  assert.equal(classify(503, "MAINTENANCE_MODE"), "maintenance");
  assert.equal(classify(403, "TIER_LOCKED"), "tier");
  assert.equal(classify(401, ""), "unauthenticated");
  assert.equal(classify(500, ""), "server");
  assert.equal(classify(403, "CSRF_REJECTED"), "csrf");
  const v = describeError(new ApiError({ status: 0, code: "NETWORK", message: "x", outcomeUnknown: true }));
  assert.equal(v.kind, "network");
  assert.match(v.message, /could not confirm/i);
  const raw = describeError(new ApiError({ status: 500, code: "", message: "SQLITE_ERROR: no such table" }));
  assert.doesNotMatch(raw.message, /SQLITE/, "raw server text is not shown for unexpected failures");
  assert.equal(describeError(new Error("boom")).kind, "unknown");
  assert.match(describeError(new ApiError({ status: 429, code: "RATE_LIMITED", message: "", retryAfter: 900 })).message, /15 minute/);
  const dnc = describeError(new ApiError({ status: 409, code: "DNC_SUPPRESSED", message: "This business is on your Do Not Contact list." }));
  assert.equal(dnc.title, "On your Do Not Contact list");
  assert.match(dnc.message, /Do Not Contact/);
});

test("lead query: URL round trip, unknown values ignored, paging resets on filter change", () => {
  const q = queryFromParams(new URLSearchParams("q=dental&status=Pitched&sniper=DIRECT_MOBILE&followup_due=1&sort=newest&page=2&size=25"));
  assert.deepEqual([q.q, q.status, q.sniper, q.followupDue, q.sort, q.page, q.pageSize], ["dental", "Pitched", "DIRECT_MOBILE", true, "newest", 2, 25]);
  const bad = queryFromParams(new URLSearchParams("status=Hacked&sniper=EVIL&sort=drop_table&page=-1&size=9999&channel=fax"));
  assert.deepEqual([bad.status, bad.sniper, bad.sort, bad.page, bad.pageSize, bad.channel], ["", "", "", 0, 50, ""]);
  assert.equal(withFilter({ ...EMPTY_QUERY, page: 3 }, { status: "New" }).page, 0);
  assert.equal(queryToParams(EMPTY_QUERY).toString(), "");
  assert.equal(queryToParams(q).get("followup_due"), "1");
});

test("lead query: API params use exact supported names and offset", () => {
  const p = queryToApiParams({ ...EMPTY_QUERY, sniper: "RICH_NO_WEBSITE", followupDue: true, hotView: true, page: 2, pageSize: 25, q: "x" });
  assert.equal(p.get("sniper"), "RICH_NO_WEBSITE");
  assert.equal(p.get("followup_due"), "1");
  assert.equal(p.get("hot_view"), "1");
  assert.equal(p.get("limit"), "25");
  assert.equal(p.get("offset"), "50");
  assert.equal(p.has("email"), false, "no ?email= on browser session routes");
  assert.equal(queryToApiParams({ ...EMPTY_QUERY, page: 4 }, false).has("offset"), false, "export carries filters but not paging");
  assert.equal(activeFilterCount({ ...EMPTY_QUERY, sniper: "RECEPTION", followupDue: true }), 2);
  assert.equal(clearFilters({ ...EMPTY_QUERY, sniper: "RECEPTION", sort: "newest" }).sort, "newest");
  assert.equal(pageCount(101, 50), 3);
  assert.equal(pageCount(0, 50), 0);
});

test("quota: unknown is never unlimited; only -1 is unlimited", () => {
  assert.equal(quotaView(3, -1).state, "unlimited");
  assert.equal(quotaView(3, undefined).state, "unknown");
  assert.equal(quotaView(3, null).state, "unknown");
  const k = quotaView(15, 15, 0);
  assert.equal(k.state, "known");
  assert.equal(k.exhausted, true);
  assert.equal(quotaView(0, 15, 15).exhausted, false);
  assert.equal(quotaView(undefined, 15).used, null, "unknown usage is not zero");
});

test("capabilities: unknown means unavailable and fail closed", () => {
  assert.equal(resolveCapabilities(null, null).known, false);
  const me = { ok: true, email: "a@b.invalid", status: "active", capabilities: { plan: "FREE", features: { export: true, webhooks: false, payments: true } } };
  const cfg = { ok: true, payments_enabled: true };
  const c = resolveCapabilities(me, cfg);
  assert.equal(c.exportLeads, true);
  assert.equal(c.webhooks, false);
  assert.equal(c.huntOwner, false, "absent flag is not allowed");
  assert.equal(c.manageBranches, false);
  assert.equal(c.payments, true);
  assert.equal(resolveCapabilities({ ...me, status: "hold" }, cfg).onHold, true);
  assert.equal(resolveCapabilities(me, null).payments, false, "no config means payments not offered");
  assert.equal(resolveCapabilities(me, { ok: true, payments_enabled: false }).payments, false);
});

test("payment rails: unconfigured rails are hidden (owner decision D6)", () => {
  const config = {
    ok: true,
    payments_enabled: true,
    payment_rails: [
      { name: "bKash", account: "", configured: false, enabled: true },
      { name: "Nagad", account: "", configured: false, enabled: true },
      { name: "USDT", account: "", configured: false, enabled: true },
      { name: "Payoneer", account: "pay@example.invalid", configured: true, enabled: true, note: "Send then submit the ID", currency: "USD" },
    ],
  };
  const rails = visibleRails(config);
  assert.deepEqual(rails.map((r) => r.name), ["Payoneer"]);
  assert.deepEqual(visibleRails({ ...config, payments_enabled: false }), []);
  assert.deepEqual(visibleRails(null), []);
  assert.deepEqual(visibleRails({ ok: true, payment_rails: [{ name: "X", account: "  ", configured: true }] }), [], "configured but blank is hidden");
});

test("formatDate: a month string is shown as a month, not the first day", () => {
  const month = formatDate("2026-12");
  assert.match(month, /2026/);
  assert.match(month, /December/i);
  assert.equal(/\b1\b|Dec 1/.test(month), false);
  assert.equal(formatDate(""), "");
  assert.equal(formatDate("not-a-date"), "");
});

test("leadFindings: reads arrays and JSON strings from the Worker", () => {
  assert.deepEqual(leadFindings({ id: 1 }), { leaks: [], codes: [] });
  const fromArrays = leadFindings({ id: 2, money_leaks: [{ code: "NO_CTA", impact: "high" }], defect_codes: ["NO_CTA", "SLOW"] });
  assert.equal(fromArrays.codes.join(","), "NO_CTA,SLOW");
  assert.equal(fromArrays.leaks.length, 2);
  const fromJson = leadFindings({ id: 3, defect_flags_json: JSON.stringify([{ code: "NO_CTA", label: "Missing call to action" }]), payload_json: JSON.stringify({ defect_codes: ["SLOW_MOBILE"] }) });
  assert.equal(fromJson.codes.join(","), "NO_CTA,SLOW_MOBILE");
  assert.equal(fromJson.leaks[0].label, "Missing call to action");
  assert.equal(fromJson.leaks.length, 2);
  const bad = leadFindings({ id: 4, defect_flags_json: "{not json", payload_json: "oops" });
  assert.deepEqual(bad, { leaks: [], codes: [] });
});

test("hostOf never presents a non-http scheme as a host", () => {
  assert.equal(hostOf("https://www.example.com/a"), "example.com");
  assert.equal(hostOf("example.com"), "example.com");
  assert.equal(hostOf("javascript:alert(1)"), "");
  assert.equal(hostOf(""), "");
});
