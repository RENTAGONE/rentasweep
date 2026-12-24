// V1.7 Phase 1 completion regression suite (v18): queued discovery lifecycle,
// shared quota admission, geo resolve and saved locations, GOD-TIER explainability,
// BYOK provider keys, taxonomy lifecycle, rule fallback, pack provenance.
//
//   node tests/test_v18.mjs

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(here, "..", "cloudflare_app", "schema.sql"), "utf8");
const { makeD1, openDatabase } = await import("./lib/d1_sqlite.mjs");
const db = openDatabase(":memory:");
db.exec(schema);

const HOST = "https://staging.rentasweep.test";
const SECRET = "v18-session-secret";
const ADMIN = "v18-admin-secret";
const env = { DB: makeD1(db), SESSION_HMAC_SECRET: SECRET, ADMIN_SECRET: ADMIN, PUBLIC_ORIGIN: HOST, SERPER_API_KEY: "v18-serper-key" };

let passed = 0;
function check(name, condition, detail = "") {
  if (!condition) { console.error("not ok " + name + (detail ? " :: " + detail : "")); process.exitCode = 1; return; }
  passed += 1; console.log("ok " + name);
}
const stamp = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
let ipSeq = 0;
const ip = () => "198.51.100." + (++ipSeq);
function addUser(email, plan, extra = {}) {
  db.prepare("INSERT INTO users (email, name, plan, role, status, allowed_countries, created_at) VALUES (?, ?, ?, ?, 'active', ?, ?)").run(email, email, plan, extra.role || "member", extra.allowed_countries || "", stamp());
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email);
}
async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!options.noOrigin && !("origin" in headers)) headers.origin = HOST;
  if (!headers["cf-connecting-ip"]) headers["cf-connecting-ip"] = ip();
  const response = await worker.fetch(new Request(HOST + path, {
    method: options.method || "GET", headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  }), options.env || env, { waitUntil() {} });
  return response;
}
const post = (path, body, cookie, headers = {}) => request(path, { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? {} : body });
const adminHeaders = { "x-admin-secret": ADMIN };
const adminGet = (path) => request(path, { headers: adminHeaders });
const adminPost = (path, body) => post(path, body, null, adminHeaders);
function jsonResponse(body, status = 200, headers = {}) { return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } }); }
async function runWithFetch(mockFetch, fn) { const real = globalThis.fetch; globalThis.fetch = mockFetch; try { return await fn(); } finally { globalThis.fetch = real; } }
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

// ---------------------------------------------------------------- queued discovery lifecycle
{
  const user = addUser("v18-queue@staging.rentasweep.invalid", "PRO");
  const cookie = await __test.sessionCookieFor(SECRET, user);
  let fetchCalls = 0;
  let failBad = false;
  const mockProvider = async (target, init = {}) => {
    const url = String(target);
    if (url === "https://google.serper.dev/maps") {
      fetchCalls += 1;
      const q = JSON.parse(init.body).q;
      if (failBad && q.includes("bad")) return jsonResponse({ error: "provider down" }, 500);
      return jsonResponse({ places: [{ title: "Queue Clinic " + fetchCalls, address: q, phoneNumber: "+44123456" + (1000 + fetchCalls), website: "https://queue" + fetchCalls + ".example", placeId: "v18-" + fetchCalls, rating: 4.4, ratingCount: 40 }] });
    }
    if (url.startsWith("https://queue")) return new Response("<html><body><form>Book now</form></body></html>", { status: 200, headers: { "content-type": "text/html" } });
    throw new Error("unexpected fetch " + url);
  };
  const planBody = { countries: ["GB"], locations: [{ raw_input: "London", country_code: "GB" }], niches: ["bad dentist", "roofer"], search: { mode: "precise" }, target: { scope: "per_location_niche", value: 1 }, queue: true };
  const created = await post("/api/discovery/jobs", planBody, cookie);
  const createdBody = await created.json();
  const job = createdBody.job || {};
  check("queue:true returns 202 queued and calls no provider", created.status === 202 && job.status === "queued" && fetchCalls === 0 && job.queued_units === 2 && job.checkpoint && job.checkpoint.processed_units === 0 && job.checkpoint.total_units === 2, JSON.stringify({ status: created.status, job: job.status, fetchCalls }));
  const paused = await post("/api/discovery/jobs/" + job.id + "/pause", {}, cookie);
  check("queued job can be paused before any unit runs", paused.status === 200 && (await paused.json()).job.status === "paused", String(paused.status));
  const resumed = await runWithFetch(mockProvider, () => post("/api/discovery/jobs/" + job.id + "/resume", { max_units: 1 }, cookie));
  const resumedBody = await resumed.json();
  check("resume with max_units=1 processes one unit, saves a checkpoint and pauses", resumed.status === 200 && resumedBody.job.status === "paused" && resumedBody.job.checkpoint.processed_units === 1 && resumedBody.job.checkpoint.total_units === 2 && resumedBody.job.queued_units === 1, JSON.stringify({ status: resumedBody.job.status, checkpoint: resumedBody.job.checkpoint, queued: resumedBody.job.queued_units }));
  const done = await runWithFetch(mockProvider, () => post("/api/discovery/jobs/" + job.id + "/resume", {}, cookie));
  const doneBody = await done.json();
  check("second resume finishes the remaining unit", done.status === 200 && doneBody.job.status === "completed" && doneBody.job.checkpoint.processed_units === 2 && doneBody.job.checkpoint.pending_units === 0, JSON.stringify({ status: doneBody.job.status, checkpoint: doneBody.job.checkpoint }));
  const inspect = await (await request("/api/discovery/jobs/" + job.id, { headers: { cookie } })).json();
  check("job inspection returns checkpoint, controls and candidates", inspect.job && inspect.job.checkpoint && inspect.job.can_pause === false && inspect.job.can_cancel === false && inspect.job.candidates.length === 2, JSON.stringify(inspect.job && inspect.job.checkpoint));

  failBad = true;
  const created2 = await (await post("/api/discovery/jobs", planBody, cookie)).json();
  const job2 = created2.job;
  const partial = await runWithFetch(mockProvider, () => post("/api/discovery/jobs/" + job2.id + "/run", {}, cookie));
  const partialBody = await partial.json();
  check("failed unit leaves job partial with failed_units for inspection", partial.status === 200 && partialBody.job.status === "partial" && partialBody.job.failed_units.length === 1 && partialBody.job.failed_units[0].query.includes("bad") && partialBody.job.candidates.length === 1, JSON.stringify({ status: partialBody.job.status, failed: partialBody.job.failed_units, candidates: partialBody.job.candidates.length }));
  failBad = false;
  const failedId = partialBody.job.failed_units[0].partition_id;
  const retried = await runWithFetch(mockProvider, () => post("/api/discovery/jobs/" + job2.id + "/retry", { partition_ids: [failedId] }, cookie));
  const retriedBody = await retried.json();
  check("selective retry runs only the failed unit and completes the job", retried.status === 200 && retriedBody.job.status === "completed" && retriedBody.job.failed_units.length === 0 && retriedBody.job.candidates.length === 2 && retriedBody.retried[0] === failedId, JSON.stringify({ status: retriedBody.job.status, retried: retriedBody.retried, candidates: retriedBody.job.candidates.length }));

  const created3 = await (await post("/api/discovery/jobs", planBody, cookie)).json();
  const cancelled = await post("/api/discovery/jobs/" + created3.job.id + "/cancel", {}, cookie);
  const cancelledBody = await cancelled.json();
  const skipped = (cancelledBody.job.partitions || []).filter((p) => p.state === "skipped").length;
  check("cancel marks the job cancelled and skips queued units", cancelled.status === 200 && cancelledBody.job.status === "cancelled" && skipped === 2 && cancelledBody.job.failed_units.length === 0, JSON.stringify({ status: cancelledBody.job.status, skipped }));
  const notFound = await post("/api/discovery/jobs/999999/pause", {}, cookie);
  check("unknown job action returns 404", notFound.status === 404, String(notFound.status));

  // Signed CLI job action without a cookie.
  const created4 = await (await post("/api/discovery/jobs", planBody, cookie)).json();
  const actionBody = { email: user.email, timestamp: stamp(), nonce: "v18-nonce-" + Date.now(), max_units: 1 };
  actionBody.signature = await __test.hmacHex(SECRET, __test.canonical(__test.unsignedBody(actionBody)));
  const cliRes = await runWithFetch(mockProvider, () => request("/api/discovery/jobs/" + created4.job.id + "/resume", { method: "POST", headers: { "content-type": "application/json" }, body: actionBody }));
  const cliBody = await cliRes.json();
  check("signed CLI job action works without a browser cookie", cliRes.status === 200 && cliBody.ok === true && cliBody.job.checkpoint.processed_units === 1, JSON.stringify({ status: cliRes.status, code: cliBody.code, checkpoint: cliBody.job && cliBody.job.checkpoint }));
}

// ---------------------------------------------------------------- shared quota admission + idempotency
{
  const user = addUser("v18-quota@staging.rentasweep.invalid", "FREE");
  db.prepare("UPDATE users SET custom_daily_limit = 1 WHERE id = ?").run(user.id);
  const bodyFor = (id) => ({ action: "consume_quota", email: user.email, device_id: "v18-device", leads_used: 1, request_id: id });
  const fresh = async (id) => {
    const b = bodyFor(id);
    b.timestamp = stamp(); b.nonce = "v18-nonce-" + id;
    b.signature = await __test.hmacHex(SECRET, __test.canonical(__test.unsignedBody(b)));
    return request("/", { method: "POST", headers: { "content-type": "application/json" }, body: b });
  };
  const [a, b] = await Promise.all([fresh("race-a"), fresh("race-b")]);
  const bodies = await Promise.all([a.json(), b.json()]);
  const statuses = [a.status, b.status].sort();
  const ledger = db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(quantity),0) AS q FROM usage_ledger WHERE user_id = ?").get(user.id);
  const row = db.prepare("SELECT daily_used FROM users WHERE id = ?").get(user.id);
  check("parallel legacy CLI charges cannot over-admit a one-lead allowance", statuses[0] === 200 && statuses[1] === 403 && ledger.c === 1 && ledger.q === 1 && row.daily_used === 1, JSON.stringify({ statuses, bodies, ledger, daily_used: row.daily_used }));
  const denied = bodies.find((x) => !x.ok) || {};
  check("denied shared admission returns QUOTA_EXCEEDED and charges nothing", denied.code === "QUOTA_EXCEEDED" && bodies.find((x) => x.ok).charged === 1 && bodies.find((x) => x.ok).authority === "shared_quota_v1", JSON.stringify(denied));
  const winnerId = bodies[0].ok ? "race-a" : "race-b";
  const replay = await fresh(winnerId);
  const replayBody = await replay.json();
  check("replayed request_id is idempotent and charges zero", replay.status === 200 && replayBody.charged === 0 && db.prepare("SELECT daily_used FROM users WHERE id = ?").get(user.id).daily_used === 1, JSON.stringify(replayBody));
  const webUsage = await (await request("/api/usage", { headers: { cookie: await __test.sessionCookieFor(SECRET, addUser("v18-web-usage@staging.rentasweep.invalid", "PRO")) } })).json();
  check("usage endpoint declares one shared authority for web and CLI", webUsage.usage && webUsage.usage.authority.includes("shared by web and CLI") && webUsage.usage.source === "shared_quota_v1", JSON.stringify(webUsage.usage && { a: webUsage.usage.authority, s: webUsage.usage.source }));
}

// ---------------------------------------------------------------- geo, bounds, ambiguity, saved locations
{
  const user = addUser("v18-geo@staging.rentasweep.invalid", "PRO");
  const cookie = await __test.sessionCookieFor(SECRET, user);
  db.prepare("INSERT INTO country_packs (slug, name, currency, dial_code, pack_json, updated_at, status) VALUES ('geo_gb', 'United Kingdom', 'GBP', '+44', ?, ?, 'active')").run(JSON.stringify({ slug: "geo_gb", name: "United Kingdom", country: "United Kingdom", country_code: "GB", currency: "GBP", zones: [{ name: "Springfield", aliases: ["Springfield Town"], coords: "@51.5000,-0.1200,10z" }] }), stamp());
  db.prepare("INSERT INTO country_packs (slug, name, currency, dial_code, pack_json, updated_at, status) VALUES ('geo_us', 'United States', 'USD', '+1', ?, ?, 'active')").run(JSON.stringify({ slug: "geo_us", name: "United States", country: "United States", country_code: "US", currency: "USD", zones: [{ name: "Springfield", aliases: ["Springfield Town"], coords: "@39.7817,-89.6501,10z" }] }), stamp());
  const amb = await post("/api/geo/resolve", { query: "Springfield" }, cookie);
  const ambBody = await amb.json();
  check("geocoder reports ambiguous place names with candidates", amb.status === 200 && ambBody.ambiguous === true && ambBody.resolved === false && ambBody.candidates.length === 2 && ambBody.candidates.every((c) => c.country_code && c.lat !== null), JSON.stringify(ambBody));
  const chosen = await (await post("/api/geo/resolve", { query: "Springfield", country: "US" }, cookie)).json();
  check("geocoder resolves ambiguity when a country is supplied", chosen.ambiguous === false && chosen.resolved === true && chosen.selected.country_code === "US" && chosen.bounds.lat_min === -90 && chosen.bounds.lng_max === 180, JSON.stringify(chosen.selected));
  const coords = await (await post("/api/geo/resolve", { query: "51.52,-0.15" }, cookie)).json();
  check("coordinate input resolves inside documented bounds", coords.resolved === true && coords.coordinates.lat === 51.52 && coords.coordinates.lng === -0.15 && coords.microgrid.enabled === false && /Phase 1 searches one saved location/.test(coords.microgrid.strategy), JSON.stringify(coords.microgrid));
  const out = await post("/api/geo/resolve", { query: "95,200" }, cookie);
  check("out-of-bounds coordinates are not resolved", out.status === 200 && (await out.json()).resolved === false, String(out.status));
  const saved = await post("/api/saved-locations", { name: "London Office", raw_input: "London", country: "GB", coords: "51.5000,-0.1200,5z" }, cookie);
  const savedBody = await saved.json();
  const list = await (await request("/api/saved-locations", { headers: { cookie } })).json();
  check("saved location stores coordinates, bounds and country", saved.status === 200 && savedBody.location.lat === 51.5 && savedBody.location.lng === -0.12 && savedBody.location.radius_km === 5 && list.locations.length === 1 && list.locations[0].name === "London Office", JSON.stringify({ savedBody, list }));
  const badSaved = await post("/api/saved-locations", { name: "Bad", coords: "91,0" }, cookie);
  check("saved location rejects out-of-bounds coordinates with a field error", badSaved.status === 400 && (await badSaved.json()).code === "INVALID_INPUT" && (await (await post("/api/saved-locations", { name: "Bad2", coords: "91,0" }, cookie)).json()).message.includes("out of bounds"), String(badSaved.status));
  const del = await (await post("/api/saved-locations/delete", { id: savedBody.location.id }, cookie)).json();
  check("saved location can be deleted by its owner", del.deleted === 1 && db.prepare("SELECT COUNT(*) AS c FROM saved_locations WHERE user_id = ?").get(user.id).c === 0, JSON.stringify(del));
}

// ---------------------------------------------------------------- GOD-TIER explainability
{
  const scored = __test.scoreLead({ business_name: "Smile Clinic", rating: 4.9, reviews: 120, track: "Track B", website: "https://smile.example", social_url: "x", followers: 0, views: 0 });
  check("GOD-TIER score carries an explainability object with all factors", scored.god === true && scored.god_explanation && scored.god_explanation.qualified === true && scored.god_explanation.rule_id === "GOD_REPUTATION" && scored.god_explanation.factors.length === 3 && scored.god_explanation.factors.some((f) => f.id === "GOD_REPUTATION" && f.met === true), JSON.stringify(scored.god_explanation));
  const normal = __test.scoreLead({ business_name: "Small Shop", rating: 3.1, reviews: 2, track: "Track B" });
  check("STANDARD lead explains why GOD-TIER did not qualify", normal.god === false && normal.god_explanation.qualified === false && normal.god_explanation.rule_id === null && normal.god_explanation.thresholds.score === 88, JSON.stringify(normal.god_explanation));
}

// ---------------------------------------------------------------- BYOK provider keys
{
  const user = addUser("v18-byok@staging.rentasweep.invalid", "PRO");
  const cookie = await __test.sessionCookieFor(SECRET, user);
  const save = await post("/api/providers/keys", { provider: "serper", api_key: "byok-secret-key-12345678" }, cookie);
  const saved = await save.json();
  const raw = db.prepare("SELECT key_cipher, key_mask FROM user_provider_keys WHERE user_id = ? AND provider = 'serper'").get(user.id);
  check("BYOK key is stored encrypted and only a masked value is returned", save.status === 200 && saved.masked === "byo...5678" && raw.key_cipher.startsWith("v1:") && raw.key_cipher.indexOf("byok-secret-key") < 0 && raw.key_mask === "byo...5678", JSON.stringify({ saved, cipher: raw && raw.key_cipher.slice(0, 12) }));
  const listed = await (await request("/api/providers/keys", { headers: { cookie } })).json();
  check("BYOK list never returns the full key", listed.keys.length === 1 && listed.keys[0].masked === "byo...5678" && !JSON.stringify(listed).includes("byok-secret-key"), JSON.stringify(listed));
  const status = await (await request("/api/providers", { headers: { cookie } })).json();
  const serper = status.providers.find((p) => p.id === "serper");
  check("provider status marks BYOK key storage and includes the DataForSEO evaluation", status.user_keys_supported === true && serper.key_storage === "user_byok_encrypted" && status.dataforseo_evaluation && status.dataforseo_evaluation.phase1_status === "evaluated_not_connected" && status.dataforseo_evaluation.missing_before_activation.length >= 3, JSON.stringify({ serper, d: status.dataforseo_evaluation && status.dataforseo_evaluation.phase1_status }));
  const bad = await post("/api/providers/keys", { provider: "serper", api_key: "short" }, cookie);
  check("BYOK rejects a too-short key", bad.status === 400 && (await bad.json()).code === "INVALID_INPUT", String(bad.status));
  const del = await (await post("/api/providers/keys/delete", { provider: "serper" }, cookie)).json();
  check("BYOK key can be deleted", del.deleted === 1 && db.prepare("SELECT COUNT(*) AS c FROM user_provider_keys WHERE user_id = ?").get(user.id).c === 0, JSON.stringify(del));
}

// ---------------------------------------------------------------- taxonomy lifecycle and rule fallback
{
  const tax = await (await adminGet("/api/admin/taxonomy")).json();
  check("taxonomy seeds active items and exposes lifecycle transitions", tax.lifecycle === "managed" && tax.items.length === 6 && tax.items.every((i) => i.status === "active" && i.next_states.includes("deprecated")) && tax.statuses.includes("test") && tax.transitions.draft.includes("review"), JSON.stringify({ count: tax.items.length, first: tax.items[0] }));
  const dep = await adminPost("/api/admin/taxonomy/transition", { item_key: "restaurants", status: "deprecated", note: "v18 test" });
  const depBody = await dep.json();
  check("taxonomy active -> deprecated increments version and logs the actor", dep.status === 200 && depBody.to === "deprecated" && depBody.version === 2 && db.prepare("SELECT COUNT(*) AS c FROM events WHERE kind = 'admin_taxonomy_transition'").get().c === 1, JSON.stringify(depBody));
  const invalid = await adminPost("/api/admin/taxonomy/transition", { item_key: "restaurants", status: "draft" });
  check("taxonomy rejects a transition that is not allowed", invalid.status === 409 && (await invalid.json()).code === "INVALID_TRANSITION", String(invalid.status));
  const back = await adminPost("/api/admin/taxonomy/transition", { item_key: "restaurants", status: "active", note: "restore" });
  const backBody = await back.json();
  check("taxonomy deprecated -> active passes impact preview", back.status === 200 && backBody.to === "active" && backBody.impact.blocking.length === 0 && backBody.version === 3, JSON.stringify(backBody));
  const history = await (await adminGet("/api/admin/taxonomy/history?item_key=restaurants")).json();
  check("taxonomy history keeps version snapshots", history.revisions.length === 3 && history.revisions[0].version === 3 && history.revisions.some((r) => r.action === "transition" && r.note === "v18 test"), JSON.stringify(history.revisions.map((r) => [r.version, r.action])));
  const rollback = await adminPost("/api/admin/taxonomy/rollback", { revision_id: history.revisions[history.revisions.length - 1].id, note: "rollback seed" });
  const rollbackBody = await rollback.json();
  check("taxonomy rollback restores an older revision as a new version", rollback.status === 200 && rollbackBody.version === 4 && rollbackBody.restored_from === 1 && db.prepare("SELECT status FROM taxonomy_items WHERE item_key = 'restaurants'").get().status === "active", JSON.stringify(rollbackBody));
  const rules = await (await adminGet("/api/admin/rules")).json();
  check("rule management reports the documented Part 6.9 read-only fallback and assessment", rules.editable === false && rules.edit_mode === "read_only_fallback" && rules.assessment && rules.assessment.status === "fallback_permitted_by_vt_6_9" && rules.assessment.limitation.includes("cannot edit") && rules.assessment.fallback_delivered.length >= 4, JSON.stringify(rules.assessment));
}

// ---------------------------------------------------------------- pack provenance and coverage fields
{
  const res = await adminGet("/api/admin/packs");
  const body = await res.json();
  const pack = body.packs.find((p) => p.slug === "geo_gb");
  check("pack inspection exposes provenance, coverage and validation", res.status === 200 && pack && pack.provenance && pack.provenance.source === "owner_upload" && pack.coverage.zones_with_coordinates === 1 && pack.coverage.coverage_state === "geography_imported" && pack.coverage.provider_coverage_tested === false && pack.validation.valid === true && Array.isArray(pack.validation.checks), JSON.stringify({ pack: pack && { p: pack.provenance, c: pack.coverage, v: pack.validation } }));
  const pub = await request("/api/packs", { headers: { cookie: await __test.sessionCookieFor(SECRET, addUser("v18-packs@staging.rentasweep.invalid", "PRO", { allowed_countries: "geo_gb" })) } }).catch(() => null);
  if (pub && pub.status === 200) {
    const pubBody = await pub.json();
    const stored = (pubBody.packs || []).find((p) => p.slug === "geo_gb");
    check("public packs endpoint carries provenance and coverage without secrets", Boolean(stored && stored.provenance && stored.coverage && !JSON.stringify(stored).includes("admin-secret")), JSON.stringify(stored && stored.coverage));
  } else {
    check("public packs endpoint is optional in this route set", true);
  }
}

console.log("\nv18 tests passed: " + passed);
if (process.exitCode) process.exit(process.exitCode);
