// V1.9: advanced lead filters and sorts, gated by the HQ feature rollout.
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
const SECRET = "v19-session-secret";
const ADMIN = "v19-admin-secret";
const env = { DB: makeD1(db), SESSION_HMAC_SECRET: SECRET, ADMIN_SECRET: ADMIN, PUBLIC_ORIGIN: HOST };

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
const adminPost = (path, body) => post(path, body, null, adminHeaders);

function addLead(user, o) {
  db.prepare(
    "INSERT INTO leads (user_id, place_hash, proof_id, business_name, status, synced_at, website, rating, reviews_count, phone_type, reception_number, primary_channel, defect_flags_json, payload_json, friction_score) VALUES (?, ?, ?, ?, 'LOCKED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(
    user.id, o.hash, "pf_" + o.hash, o.name, stamp(), o.website || null, o.rating || 0, o.reviews || 0,
    o.phone_type || "UNKNOWN", o.reception || null, o.channel || "email",
    JSON.stringify(o.flags || []), JSON.stringify({ whatsapp_verified: Boolean(o.whatsapp) }), o.score || 50
  );
}

const free = addUser("v19-free@staging.rentasweep.invalid", "FREE");
const pro = addUser("v19-pro@staging.rentasweep.invalid", "PRO");
const agency = addUser("v19-agency@staging.rentasweep.invalid", "AGENCY");
const freeCookie = await __test.sessionCookieFor(SECRET, free);
const proCookie = await __test.sessionCookieFor(SECRET, pro);
const agencyCookie = await __test.sessionCookieFor(SECRET, agency);

// Four leads cover every smart filter.
addLead(pro, { hash: "l1", name: "V19 Site Low Reviews", website: "https://one.example", rating: 3.2, reviews: 4, phone_type: "MOBILE", flags: ["DIRECT_MOBILE"], whatsapp: false, score: 40 });
addLead(pro, { hash: "l2", name: "V19 No Site Many Reviews", website: "", rating: 4.9, reviews: 120, reception: "+441234567890", channel: "call", flags: ["RECEPTION"], whatsapp: false, score: 55 });
addLead(pro, { hash: "l3", name: "V19 WhatsApp Verified", website: "https://three.example", rating: 4.4, reviews: 60, phone_type: "MOBILE", flags: ["DIRECT_MOBILE", "WHATSAPP_VERIFIED"], whatsapp: true, score: 30 });
addLead(pro, { hash: "l4", name: "V19 No Site Top Reviews", website: "none", rating: 4.6, reviews: 310, channel: "whatsapp", flags: [], whatsapp: false, score: 70 });

// ---------------------------------------------------------------- rollout catalog
{
  const res = await request("/api/admin/features", { headers: adminHeaders });
  const data = await res.json();
  const filters = data.features.find((f) => f.key === "lead_filters");
  const sort = data.features.find((f) => f.key === "lead_sort");
  check("HQ feature catalog includes lead_filters and lead_sort", res.status === 200 && Boolean(filters) && Boolean(sort));
  check("lead filters default to Free off and Pro/Agency live", filters && JSON.stringify(filters && data.rollout.lead_filters) === JSON.stringify({ FREE: "off", PRO: "live", AGENCY: "live" }), JSON.stringify(data.rollout.lead_filters));
  check("lead sort defaults to Free off and Pro/Agency live", JSON.stringify(data.rollout.lead_sort) === JSON.stringify({ FREE: "off", PRO: "live", AGENCY: "live" }), JSON.stringify(data.rollout.lead_sort));
}

// ---------------------------------------------------------------- capabilities
{
  const proMe = await (await request("/api/auth/me", { headers: { cookie: proCookie } })).json();
  const freeMe = await (await request("/api/auth/me", { headers: { cookie: freeCookie } })).json();
  const agencyMe = await (await request("/api/auth/me", { headers: { cookie: agencyCookie } })).json();
  check("PRO /api/auth/me exposes lead_filters and lead_sort", proMe.ok === true && proMe.capabilities.features.lead_filters === true && proMe.capabilities.features.lead_sort === true, JSON.stringify(proMe.capabilities && proMe.capabilities.features));
  check("AGENCY /api/auth/me exposes lead_filters and lead_sort", agencyMe.ok === true && agencyMe.capabilities.features.lead_filters === true && agencyMe.capabilities.features.lead_sort === true);
  check("FREE /api/auth/me hides lead_filters and lead_sort", freeMe.ok === true && freeMe.capabilities.features.lead_filters === false && freeMe.capabilities.features.lead_sort === false);
}

// ---------------------------------------------------------------- FREE is locked
{
  const locked = await request("/api/leads?website=no", { headers: { cookie: freeCookie } });
  const lockedBody = await locked.json();
  check("FREE user gets 403 FEATURE_DISABLED for a smart filter", locked.status === 403 && lockedBody.code === "FEATURE_DISABLED", locked.status + " " + JSON.stringify(lockedBody));
  const lockedSort = await request("/api/leads?sort=reviews_desc", { headers: { cookie: freeCookie } });
  const lockedSortBody = await lockedSort.json();
  check("FREE user gets 403 FEATURE_DISABLED for an advanced sort", lockedSort.status === 403 && lockedSortBody.code === "FEATURE_DISABLED", lockedSort.status + " " + JSON.stringify(lockedSortBody));
  const plain = await request("/api/leads?sort=newest", { headers: { cookie: freeCookie } });
  check("FREE user still uses the base sorts", plain.status === 200, String(plain.status));
}

// ---------------------------------------------------------------- PRO smart filters
{
  const get = async (qs) => {
    const res = await request("/api/leads?" + qs, { headers: { cookie: proCookie } });
    const body = await res.json();
    return { status: res.status, names: (body.leads || []).map((l) => l.business_name), body };
  };
  const yes = await get("website=yes");
  check("website=yes returns only leads with a website", yes.status === 200 && yes.names.length === 2 && yes.names.every((n) => n.includes("Site Low") || n.includes("WhatsApp")), JSON.stringify(yes.names));
  const no = await get("website=no");
  check("website=no returns only leads without a website", no.status === 200 && no.names.length === 2 && no.names.every((n) => n.includes("No Site")), JSON.stringify(no.names));
  const reviews = await get("min_reviews=100");
  check("min_reviews=100 returns the 120 and 310 review leads", reviews.status === 200 && reviews.names.length === 2 && reviews.names.some((n) => n.includes("Many Reviews")) && reviews.names.some((n) => n.includes("Top Reviews")), JSON.stringify(reviews.names));
  const wa = await get("whatsapp=yes");
  check("whatsapp=yes returns only the WhatsApp verified lead", wa.status === 200 && wa.names.length === 1 && wa.names[0] === "V19 WhatsApp Verified", JSON.stringify(wa.names));
  const noWa = await get("whatsapp=no");
  check("whatsapp=no returns the three leads without WhatsApp", noWa.status === 200 && noWa.names.length === 3 && !noWa.names.includes("V19 WhatsApp Verified"), JSON.stringify(noWa.names));
  const rec = await get("reception=yes");
  check("reception=yes returns only the reception lead", rec.status === 200 && rec.names.length === 1 && rec.names[0] === "V19 No Site Many Reviews", JSON.stringify(rec.names));
  const noRec = await get("reception=no");
  check("reception=no returns the other three leads", noRec.status === 200 && noRec.names.length === 3 && !noRec.names.includes("V19 No Site Many Reviews"), JSON.stringify(noRec.names));
  const combo = await get("website=no&min_reviews=200&reception=no");
  check("smart filters combine (website=no, min_reviews=200, reception=no)", combo.status === 200 && combo.names.length === 1 && combo.names[0] === "V19 No Site Top Reviews", JSON.stringify(combo.names));
  const sniper = await get("sniper=WHATSAPP_VERIFIED");
  check("sniper=WHATSAPP_VERIFIED filters in SQL", sniper.status === 200 && sniper.names.length === 1 && sniper.names[0] === "V19 WhatsApp Verified", JSON.stringify(sniper.names));
}

// ---------------------------------------------------------------- PRO advanced sorts
{
  const order = async (sort) => {
    const res = await request("/api/leads?sort=" + sort, { headers: { cookie: proCookie } });
    const body = await res.json();
    return { status: res.status, names: (body.leads || []).map((l) => l.business_name) };
  };
  const reviews = await order("reviews_desc");
  check("sort=reviews_desc orders by review count", reviews.status === 200 && reviews.names[0] === "V19 No Site Top Reviews" && reviews.names[1] === "V19 No Site Many Reviews", JSON.stringify(reviews.names));
  const rating = await order("rating_desc");
  check("sort=rating_desc orders by rating", rating.status === 200 && rating.names[0] === "V19 No Site Many Reviews", JSON.stringify(rating.names));
  const asc = await order("friction_asc");
  check("sort=friction_asc puts the lowest friction first", asc.status === 200 && asc.names[0] === "V19 WhatsApp Verified" && asc.names[asc.names.length - 1] === "V19 No Site Top Reviews", JSON.stringify(asc.names));
}

// ---------------------------------------------------------------- HQ rollout switch
{
  const open = await adminPost("/api/admin/features/update", { features: { lead_filters: { FREE: "live", PRO: "live", AGENCY: "live" } } });
  const openBody = await open.json();
  check("HQ features/update accepts the new keys", open.status === 200 && openBody.ok === true && openBody.rollout.lead_filters.FREE === "live", open.status + " " + JSON.stringify(openBody));
  const freeNow = await request("/api/leads?website=no", { headers: { cookie: freeCookie } });
  check("after HQ releases lead_filters to Free, the FREE filter request passes", freeNow.status === 200, String(freeNow.status));
  const freeSortStillLocked = await request("/api/leads?sort=reviews_desc", { headers: { cookie: freeCookie } });
  check("lead_sort stays locked for Free while only lead_filters is released", freeSortStillLocked.status === 403, String(freeSortStillLocked.status));
  const bad = await adminPost("/api/admin/features/update", { features: { lead_filters: { PRO: "maybe" } } });
  check("HQ features/update rejects an unknown state", bad.status === 400, String(bad.status));
  const restore = await adminPost("/api/admin/features/update", { features: { lead_filters: { FREE: "off", PRO: "live", AGENCY: "live" } } });
  check("HQ features/update can restore the default rollout", restore.status === 200);
}

// ---------------------------------------------------------------- per-user override
{
  const detail = await (await request("/api/admin/users/detail?id=" + free.id, { headers: adminHeaders })).json();
  check("HQ user detail loads for the override test", detail.ok === true && detail.user && detail.user.email === free.email);
  const upd = await adminPost("/api/admin/users/update", { id: free.id, feature_overrides: { lead_filters: true, lead_sort: true } });
  check("HQ user update accepts the new feature override keys", upd.status === 200, String(upd.status));
  const freeMe = await (await request("/api/auth/me", { headers: { cookie: freeCookie } })).json();
  check("a per-user override turns lead_filters and lead_sort on for FREE", freeMe.capabilities.features.lead_filters === true && freeMe.capabilities.features.lead_sort === true);
  const res = await request("/api/leads?sort=reviews_desc", { headers: { cookie: freeCookie } });
  check("FREE with the override can use the advanced sort", res.status === 200, String(res.status));
}

// ---------------------------------------------------------------- export honours the gate and filter
{
  const exp = await request("/api/leads/export?format=json&website=no", { headers: { cookie: proCookie } });
  const body = await exp.json();
  const rows = Array.isArray(body.leads) ? body.leads : [];
  check("PRO export applies the smart filter", exp.status === 200 && rows.length === 2 && rows.every((r) => !r.website || r.website === "none"), exp.status + " " + rows.length);
  const freeExp = await request("/api/leads/export?format=json&website=no", { headers: { cookie: freeCookie } });
  check("FREE export is blocked by the filter gate", freeExp.status === 403, String(freeExp.status));
}

// ---------------------------------------------------------------- admin queues, suggestions, offline and proof theme
{
  const pay = await request("/api/admin/payments", { headers: adminHeaders });
  const payBody = await pay.json();
  check("HQ payments queue answers for Triage instead of unknown admin action", pay.status === 200 && payBody.ok === true && Array.isArray(payBody.payments), pay.status + " " + JSON.stringify(payBody).slice(0, 80));
  const allReq = await request("/api/admin/upgrade-requests?status=all", { headers: adminHeaders });
  const allBody = await allReq.json();
  check("HQ upgrade requests can list every status", allReq.status === 200 && allBody.ok === true && Array.isArray(allBody.requests));

  const nicheSug = await (await request("/api/suggest?kind=niche&q=den", { headers: { cookie: proCookie } })).json();
  check("niche suggestions return curated matches for a partial word", nicheSug.ok === true && nicheSug.suggestions.some((s) => /dent/i.test(s.value)), JSON.stringify(nicheSug).slice(0, 120));
  db.prepare("INSERT OR REPLACE INTO country_packs (slug, name, currency, dial_code, pack_json, updated_at, status, archived_at, archived_by, archive_reason) VALUES ('dhaka_bd', 'Dhaka, Bangladesh', 'BDT', '+880', ?, ?, 'active', NULL, NULL, '')").run(JSON.stringify({ slug: "dhaka_bd", country_code: "BD", zones: [{ name: "Banani", tier: "Tier-1" }] }), stamp());
  const placeSug = await (await request("/api/suggest?kind=place&q=ban&country=BD", { headers: { cookie: proCookie } })).json();
  check("location suggestions resolve zones from active country packs", placeSug.ok === true && placeSug.suggestions.some((s) => s.value === "Banani"), JSON.stringify(placeSug).slice(0, 120));

  const offlineRes = await request("/offline");
  const offlineBody = await offlineRes.text();
  check("offline page is self-contained and carries the current support Gmail only", offlineRes.status === 200 && offlineBody.includes("You are offline") && !offlineBody.includes("/assets/") && offlineBody.includes("rentasweep.app@gmail.com") && !offlineBody.includes("support@rentasweep"));
  const cfg = await (await request("/api/config")).json();
  check("public config exposes the current support Gmail", cfg.support_email === "rentasweep.app@gmail.com" && !JSON.stringify(cfg).includes("support@rentasweep"), JSON.stringify(cfg.support_email));
}

console.log("v19 tests passed: " + passed);
if (process.exitCode) process.exit(process.exitCode);
