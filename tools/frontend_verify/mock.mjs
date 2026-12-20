// MOCK API for sandbox verification only. Not the real Worker: results are labelled MOCKED in the report.
import http from "node:http";
import { readFileSync } from "node:fs";
const state = { authed: false, leads: [], statusCalls: [], bulkCalls: [], deleteCalls: [], exportCalls: 0, addCalls: [], quotaUsed: 3, scenario: {} };
function seed() {
  const L = [];
  const mk = (id, o) => L.push({ id, proof_id: "pf" + id, track: "Track A", business_name: "Lead " + id, niche: "dentist", zone: "Makati", country: "Philippines", website: `https://lead${id}.example.com`, normalized_domain: `lead${id}.example.com`, phone: "+63917000" + String(1000 + id), pipeline_status: "New", friction_score: 50, sniper_tags: [], followup_due: false, notes: "", deal_value: 0, deal_currency: "", leak_summary: "Slow mobile page", money_leaks: [{ code: "NO_BOOKING_CTA", impact: "high" }], ...o });
  const scores = [100, 70, 69, 40, 39, 0, null, "abc", 250, -4];
  for (let i = 1; i <= 130; i++) mk(i, { friction_score: i <= scores.length ? scores[i - 1] : (i * 7) % 100 });
  L[0].sniper_tags = ["DIRECT_MOBILE"]; L[1].sniper_tags = ["RECEPTION"]; L[1].reception_number = "+6328000001"; L[2].sniper_tags = []; L[3].sniper_tags = ["DIRECT_MOBILE", "RECEPTION"]; L[3].reception_number = "+6328000002";
  L[4].notes = "Existing note to keep"; L[4].deal_value = 1200; L[4].deal_currency = "USD";
  L[5].followup_due = true; L[5].pipeline_status = "Pitched"; L[6].proof_views = 3; L[6].hot_view = 1;
  L[7].locked = true; L[7].business_name = ""; L[7].teaser = "[LOCKED GOD-TIER] hidden"; L[7].website = ""; L[7].phone = "";
  L[0].website = "javascript:alert(1)";
  state.leads = L;
}
seed();
const json = (res, code, body, headers = {}) => { res.writeHead(code, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(body)); };
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => { try { r(JSON.parse(s || "{}")); } catch { r({}); } }); });
http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"); const p = u.pathname; const cookie = req.headers.cookie || ""; const authed = /rs_session=ok/.test(cookie);
  if (p === "/__mock/reset") { seed(); Object.assign(state, { statusCalls: [], bulkCalls: [], deleteCalls: [], addCalls: [], exportCalls: 0, scenario: {} }); return json(res, 200, { ok: true }); }
  if (p === "/__mock/state") return json(res, 200, state);
  if (p === "/__mock/scenario") { Object.assign(state.scenario, JSON.parse(u.searchParams.get("v") || "{}")); return json(res, 200, { ok: true }); }
  if (p === "/next/" || p === "/next") { res.writeHead(200, { "content-type": "text/html" }); return res.end(readFileSync("site.html")); }
  if (p.startsWith("/workspace")) { res.writeHead(200, { "content-type": "text/html" }); return res.end(readFileSync("workspace.html")); }
  if (p.startsWith("/next/")) { try { const f = readFileSync("." + p); res.writeHead(200, { "content-type": p.endsWith(".css") ? "text/css" : "text/javascript" }); return res.end(f); } catch { res.writeHead(404); return res.end(); } }
  if (!p.startsWith("/api/")) { res.writeHead(404); return res.end("nf"); }
  const sc = state.scenario;
  if (p === "/api/health") return json(res, 200, { ok: true, service: "rentasweep", version: "1.1.2" });
  if (p === "/api/config") {
    if (sc.configFail) return json(res, 500, { ok: false, error: "INTERNAL_ERROR" });
    return json(res, 200, { ok: true, brand: "RentaSweep", support_email: "rentasweep.app@gmail.com", payments_enabled: true, maintenance_mode: !!sc.maintenance, prices: { PRO: "$29/mo", AGENCY: "$79/mo" }, feature_flags: { PUBLIC_SIGNUP_ENABLED: sc.signupClosed ? false : true, EMAIL_AUTH_ENABLED: true },
      payment_rails: [{ name: "bKash", account: "", configured: false, enabled: true }, { name: "Nagad", account: "", configured: false, enabled: true }, { name: "USDT", account: "", configured: false, enabled: true }, ...(sc.noRails ? [] : [{ name: "Payoneer", account: "pay@example.invalid", configured: true, enabled: true, currency: "USD", note: "Send then submit the reference ID." }])] });
  }
  if (p === "/api/sandbox") { if (state.scenario.sandboxRate) return json(res, 429, { ok: false, code: "RATE_LIMITED", message: "Too many audits", retry_after: 600 }); return json(res, 200, { ok: true, live: true, sample: false, audit: { friction_score: 72, friction_max: 100, leak_summary: "2 conversion leaks found.", leak_count: 2, defect_codes: ["NO_BOOKING_CTA"], money_leaks: [{ code: "NO_BOOKING_CTA", impact: "high" }, { code: "SLOW_MOBILE", impact: "medium" }] } }); }
  if (p === "/api/auth/request-code") return json(res, 200, { ok: true, sent: true, message: "If that address can sign in, a code has been sent." });
  if (p === "/api/auth/verify") { const b = await body(req); if (b.code === "123456") { state.authed = true; return json(res, 200, { ok: true, email: b.email, plan: "FREE" }, { "set-cookie": "rs_session=ok; Path=/" }); } return json(res, 401, { ok: false, code: "INVALID_CODE", message: "invalid or expired code" }); }
  if (p === "/api/auth/signup") { const b = await body(req); if (b.email === "exists@example.invalid") return json(res, 200, { ok: true, existing: true }); return json(res, 200, { ok: true, created: true, redirect: "/workspace" }, { "set-cookie": "rs_session=ok; Path=/" }); }
  if (p === "/api/auth/logout") return json(res, 200, { ok: true }, { "set-cookie": "rs_session=; Path=/; Max-Age=0" });
  if (!authed) return json(res, 401, { ok: false, code: "SESSION_MISSING", message: "authentication required" });
  if (p === "/api/auth/me") return json(res, 200, { ok: true, email: "tester@example.invalid", plan: sc.plan || "FREE", role: "user", status: sc.hold ? "hold" : "active", quota_used: sc.quotaFull ? 15 : state.quotaUsed, quota_limit: 15, quota_reset_at: "2026-12-21T00:00:00Z", daily_stats: { pitched_today: 2, replied_today: 0, demos_today: 0, proof_views_today: 1 }, agency_profile: {}, devices: [{ device_hash: "dh1", device_name: "Laptop CLI", last_seen_at: "2026-12-19T10:00:00Z" }], pending_upgrade_count: 0, account: { name: "Tester" }, capabilities: { plan: sc.plan || "FREE", max_devices: 1, branch_management: sc.plan === "AGENCY", features: { export: sc.plan === "AGENCY", webhooks: sc.plan === "AGENCY", hunt_owner: false, referrals: true, payments: true } } });
  if (p === "/api/leads") {
    if (sc.leadsFail) return json(res, 500, { ok: false, code: "", error: "INTERNAL_ERROR" });
    let r = state.leads.slice(); const g = (k) => u.searchParams.get(k) || "";
    if (g("q")) r = r.filter((l) => (l.business_name + l.niche + l.zone).toLowerCase().includes(g("q").toLowerCase()));
    if (g("status")) r = r.filter((l) => l.pipeline_status === g("status"));
    if (g("sniper")) r = r.filter((l) => l.sniper_tags.includes(g("sniper")));
    if (g("followup_due") === "1") r = r.filter((l) => l.followup_due);
    if (g("hot_view") === "1") r = r.filter((l) => l.hot_view);
    const sv = (l) => (typeof l.friction_score === "number" && l.friction_score >= 0 && l.friction_score <= 100 ? l.friction_score : -1);
    if (!g("sort")) r.sort((a, b) => sv(b) - sv(a));
    const off = +g("offset") || 0, lim = +g("limit") || 50;
    if (sc.emptyAll) r = [];
    return json(res, 200, { ok: true, leads: r.slice(off, off + lim), count: Math.min(lim, Math.max(0, r.length - off)), total: r.length, monthly_used: 3 });
  }
  if (p === "/api/leads/status") { const b = await body(req); state.statusCalls.push(b); const l = state.leads.find((x) => x.id === b.id); if (l) { l.pipeline_status = b.status; l.notes = b.note || ""; l.deal_value = b.deal_value || 0; } return json(res, 200, { ok: true, status: b.status, next_followup_at: b.status === "Pitched" ? "2026-12-22T00:00:00Z" : null }); }
  if (p === "/api/leads/bulk") { const b = await body(req); state.bulkCalls.push(b); if (b.status) for (const id of b.ids) { const l = state.leads.find((x) => x.id === id); if (l) l.pipeline_status = b.status; } return json(res, 200, { ok: true, updated: sc.bulkPartial ? Math.max(0, (b.ids || []).length - 1) : (b.ids || []).length, requested: (b.ids || []).length, suppressed: (b.suppress || []).length, status: b.status || "" }); }
  if (p === "/api/leads/delete") { const b = await body(req); state.deleteCalls.push(b); state.leads = state.leads.filter((l) => !b.ids.includes(l.id)); return json(res, 200, { ok: true, deleted: b.ids.length }); }
  if (p === "/api/leads/add-manual") { const b = await body(req); state.addCalls.push(b); if (sc.addNetwork) { req.socket.destroy(); return; } return json(res, 200, { ok: true, created: true, duplicate: false, id: 999, friction_score: 61, quota: { remaining: 11 } }); }
  if (p === "/api/leads/pitch") return json(res, 200, { ok: true, primary_channel: "whatsapp", initial_pitch: "Hello, I looked at your site.", footer: "Sent via RentaSweep", day3_followup: "Following up.", cold_email: "Subject: Quick idea" });
  if (p === "/api/leads/export") { state.exportCalls++; if (sc.plan !== "AGENCY") return json(res, 403, { ok: false, code: "TIER_LOCKED", message: "plan" }); res.writeHead(200, { "content-type": "text/csv", "content-disposition": 'attachment; filename="rentasweep-leads.csv"' }); return res.end("id,name\n1,Lead 1\n"); }
  if (p === "/api/dnc") { if (req.method === "POST") { await body(req); return json(res, 200, { ok: true }); } return json(res, 200, { ok: true, entries: [{ id: 1, normalized_domain: "blocked.example.com", phone: "", reason: "asked", created_at: "2026-12-01T00:00:00Z" }] }); }
  if (p === "/api/referrals") return json(res, 200, { ok: true, code: "REF123", count: 1, cap: 10 });
  if (p === "/api/upgrades/mine") return json(res, 200, { ok: true, upgrade_requests: [], payments: [] });
  if (p === "/api/upgrades/request") { const b = await body(req); state.upgradeBody = b; return json(res, 200, { ok: true, status: "PENDING" }); }
  if (p === "/api/auth/profile") { await body(req); return json(res, 200, { ok: true }); }
  if (p === "/api/branches/summary") return json(res, 200, { ok: true, branches: [] });
  return json(res, 404, { ok: false, error: "not found" });
}).listen(8899, () => console.log("mock on 8899"));
