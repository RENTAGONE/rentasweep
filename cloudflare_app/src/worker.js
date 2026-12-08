/**
 * RentaScout by RENTAGONE v7.1 - Cloudflare Worker API.
 *
 * Bindings (wrangler.toml):
 *   DB                    D1 database
 *   ASSETS                static assets (wrangler [assets], automatic)
 *   SESSION_HMAC_SECRET   shared secret with the thin client
 *   ADMIN_SECRET          owner console header secret
 *   DOWNLOAD_BASE         GitHub Releases base URL for the installers
 *   LATEST_VERSION        advertised client version
 *   DISCORD_WEBHOOK       optional owner alert webhook
 *   LS_WEBHOOK_SECRET     optional LemonSqueezy signing secret
 *   PUBLIC_ORIGIN         canonical site origin for CORS
 *
 * Plans: FREE (15 unlocked leads per rolling UTC day), PRO (1500 per calendar
 * month), AGENCY and OWNER (unlimited).
 *
 * The Worker never returns an invented revenue figure. Every lead it returns
 * carries a factual friction score and the verified defect list only.
 */

const PLANS = ["FREE", "PRO", "AGENCY", "OWNER"];
const FREE_DAILY = 15;
const PRO_MONTHLY = 1500;
const MAX_DEVICES = 3 - 1; // two devices, expressed as a cap
const SESSION_WINDOW_SECONDS = 900;
const LEAD_BATCH_LIMIT = 100;
const SANDBOX_LIMIT_PER_MINUTE = 20;
const LOCKED_FIELDS = [
  "business_name", "name", "phone", "email", "address", "website", "site_url",
  "fb_url", "instagram_url", "wa_number", "wa_link", "maps_url", "place_id",
  "social_url", "channels_json", "normalized_domain", "canary_coords",
];

// Factual friction weights. They sum to 100, matching client_v7_1/friction.py.
// A missing website is the maximum possible friction (100). With a live site
// the seven defects below sum to exactly 100, so the score is a true percentage.
const DEFECT_WEIGHTS = {
  insecure_http: 20,
  no_mobile_viewport: 17,
  slow_mobile: 14,
  no_conversion_path: 22,
  no_local_schema: 9,
  wasted_ad_pixel: 10,
  local_alpha_gap: 8,
};

// ---------------------------------------------------------------- helpers

function json(body, status = 200, extraHeaders = {}) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...extraHeaders,
  };
  return new Response(JSON.stringify(body), { status, headers });
}

function text(body, status = 200, type = "text/plain; charset=utf-8") {
  return new Response(body, {
    status,
    headers: { "content-type": type, "cache-control": "no-store" },
  });
}

// Brand comes from the Worker variable APP_BRAND_NAME so a rebrand is a config
// change, never a code edit. The fallback matches wrangler.toml.
function brandName(env) {
  const configured = String((env && env.APP_BRAND_NAME) || "").trim();
  return configured || "RentaSweep";
}

// Proof view telemetry ignores link unfurlers and crawlers, which are not
// humans opening the report.
const BOT_USER_AGENT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|bingpreview|headless/i;

// The Cache API is optional: some managed Workers runtimes deny caches.default.
// Every call is guarded so a missing cache degrades to the D1-backed path.
async function cacheMatch(req) {
  try {
    if (typeof caches !== "undefined" && caches.default) return await caches.default.match(req);
  } catch (err) {}
  return undefined;
}
async function cachePut(req, res) {
  try {
    if (typeof caches !== "undefined" && caches.default) await caches.default.put(req, res);
  } catch (err) {}
}
async function cacheDelete(req) {
  try {
    if (typeof caches !== "undefined" && caches.default) return await caches.default.delete(req);
  } catch (err) {}
  return false;
}

function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function monthUtc() {
  return new Date().toISOString().slice(0, 7);
}

function canonical(value) {
  if (Array.isArray(value)) {
    return "[" + value.map(canonical).join(",") + "]";
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return (
      "{" +
      keys.map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") +
      "}"
    );
  }
  return JSON.stringify(value === undefined ? null : value);
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(String(message))
  );
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function cleanSecret(value) {
  const secret = String(value || "").trim();
  if (!secret || ["change-me", "placeholder", "secret", "your_hmac_secret"].includes(secret.toLowerCase())) {
    return "";
  }
  return secret;
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(String(value))
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function randomHex(bytes = 16) {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return Array.from(buffer)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function constantEqual(a, b) {
  const left = String(a || "");
  const right = String(b || "");
  if (left.length !== right.length) {
    return false;
  }
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return diff === 0;
}

function corsHeaders(env, request) {
  const origin = String(env.PUBLIC_ORIGIN || "").trim();
  const requestOrigin = request.headers.get("origin") || "";
  const allow = origin && requestOrigin && origin === requestOrigin ? origin : origin || "*";
  return {
    "access-control-allow-origin": allow,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, x-admin-secret",
    "access-control-max-age": "86400",
    vary: "origin",
  };
}

function corsResponse(env, request) {
  return new Response(null, { status: 204, headers: corsHeaders(env, request) });
}

function normalPlan(value) {
  const plan = String(value || "FREE").trim().toUpperCase();
  return PLANS.includes(plan) ? plan : "FREE";
}

function intOrZero(value) {
  const number = parseInt(value, 10);
  return Number.isFinite(number) ? number : 0;
}

function followerBucket(count) {
  const value = intOrZero(count);
  if (value >= 1000000) return Math.floor(value / 1000000) + "M+ Followers";
  if (value >= 1000) return Math.floor(value / 1000) + "K+ Followers";
  if (value > 0) return "Under 1K Followers";
  return "Follower count hidden";
}

function safeList(value) {
  return Array.isArray(value) ? value : [];
}

function publicUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  if (!/^https?:\/\//i.test(raw)) return "https://" + raw;
  return raw;
}

// The thin client signs the request body so an email alone never yields packs.
function unsignedBody(body) {
  const copy = { ...(body || {}) };
  delete copy.signature;
  return copy;
}

function unsignedQuery(url) {
  /** Query parameters minus signature, all as strings, for the request HMAC. */
  const out = {};
  for (const [key, value] of url.searchParams) {
    if (key !== "signature") out[key] = value;
  }
  return out;
}

async function verifyQuerySignature(url, secret) {
  if (!secret) return "SESSION_HMAC_SECRET is not configured";
  const provided = String(url.searchParams.get("signature") || "").trim();
  if (!provided) return "request signature required";
  const expected = await hmacHex(secret, canonical(unsignedQuery(url)));
  if (!constantEqual(expected, provided)) return "request signature rejected";
  return "";
}

// ---------------------------------------------------------------- packs

async function allPacks(env, ctx, allowedCountries) {
  // Edge Cache keeps D1 reads low: one cached pack document per tier bucket.
  const cacheKey = new Request(
    "https://rentascout.internal/packs/" + (allowedCountries || "all"),
    { method: "GET" }
  );
  const cached = await cacheMatch(cacheKey);
  if (cached) {
    try {
      return await cached.json();
    } catch (err) {
      // fall through to D1
    }
  }
  let rows;
  if (allowedCountries) {
    const slugs = allowedCountries.split(",").map((item) => item.trim()).filter(Boolean);
    if (!slugs.length) {
      rows = { results: [] };
    } else {
      const placeholders = slugs.map(() => "?").join(",");
      rows = await env.DB.prepare(
        "SELECT slug, name, currency, dial_code, pack_json FROM country_packs WHERE slug IN (" +
          placeholders +
          ")"
      )
        .bind(...slugs)
        .all();
    }
  } else {
    rows = await env.DB.prepare(
      "SELECT slug, name, currency, dial_code, pack_json FROM country_packs"
    ).all();
  }
  const packs = [];
  for (const row of rows.results || []) {
    try {
      packs.push(JSON.parse(row.pack_json));
    } catch (err) {
      packs.push({
        slug: row.slug,
        name: row.name,
        currency: row.currency,
        country_code: row.dial_code,
        zones: [],
      });
    }
  }
  const body = { packs };
  const response = json(body, 200, { "cache-control": "public, max-age=300" });
  if (ctx && ctx.waitUntil) {
    ctx.waitUntil(cachePut(cacheKey, response.clone()));
  }
  return body;
}

function canaryCoords(coords, seed) {
  /** Shift a zone pin by 1 to 9 units in the 5th decimal place, deterministically. */
  const raw = String(coords || "");
  const match = raw.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  if (!match) return raw;
  const stamp = String(seed || "");
  let hash = 0;
  for (let index = 0; index < stamp.length; index += 1) {
    hash = (hash * 31 + stamp.charCodeAt(index)) % 1000003;
  }
  const deltaLat = ((hash % 9) + 1) / 100000;
  const deltaLng = ((Math.floor(hash / 9) % 9) + 1) / 100000;
  const lat = (parseFloat(match[1]) + deltaLat).toFixed(5);
  const lng = (parseFloat(match[2]) + deltaLng).toFixed(5);
  return raw.replace(match[1], lat).replace(match[2], lng);
}

function stampPacks(packs, seed) {
  return (packs || []).map((pack) => {
    const copy = JSON.parse(JSON.stringify(pack || {}));
    copy.zones = (copy.zones || []).map((zone) => ({
      ...zone,
      coords: canaryCoords(zone.coords, seed + ":" + copy.slug + ":" + zone.name),
      canary: true,
    }));
    return copy;
  });
}

// ---------------------------------------------------------------- scoring

function defectList(lead) {
  const found = [];
  const siteUrl = String(lead.site_url || lead.website || "").trim();
  const conversion = String(lead.conversion_path || "none").toLowerCase();
  const pixels = safeList(lead.ad_pixels);
  if (!siteUrl) {
    found.push(["no_site", "No website on Maps or in organic search"]);
    return found;
  }
  if (lead.ssl_ok === false || lead.ssl_ok === 0) {
    found.push(["insecure_http", "Site loads over HTTP without TLS"]);
  }
  if (lead.mobile_ready === false || lead.mobile_ready === 0) {
    found.push(["no_mobile_viewport", "No mobile viewport meta tag"]);
  }
  const load = parseFloat(lead.site_load_seconds || lead.load_seconds || 0) || 0;
  if (load > 3.5) {
    found.push(["slow_mobile", "Measured " + load.toFixed(2) + "s response"]);
  }
  if (conversion === "none" || conversion === "") {
    found.push(["no_conversion_path", "No form, booking, tel or WhatsApp element"]);
  }
  if (lead.missing_ai_schema === true || lead.missing_ai_schema === 1) {
    found.push(["no_local_schema", "No LocalBusiness JSON-LD block"]);
  }
  if (pixels.length && (conversion === "none" || conversion === "")) {
    found.push(["wasted_ad_pixel", "Active pixels with no conversion path"]);
  }
  const alpha = lead.local_alpha;
  if (alpha && typeof alpha === "object" && intOrZero(alpha.reviews) > intOrZero(lead.reviews)) {
    found.push(["local_alpha_gap", "Local Alpha competitor holds more review proof"]);
  }
  return found;
}

function frictionScore(lead) {
  if (!String((lead && (lead.site_url || lead.website)) || "").trim()) {
    return 100;
  }
  const codes = new Set(defectList(lead).map((item) => item[0]));
  let score = 0;
  for (const [code, weight] of Object.entries(DEFECT_WEIGHTS)) {
    if (codes.has(code)) score += weight;
  }
  return Math.max(0, Math.min(100, score));
}

function leakSummary(lead) {
  const items = defectList(lead);
  if (!items.length) {
    return "No verifiable conversion friction found in the audited HTML.";
  }
  return items.map((item) => item[1] + ".").join(" ");
}

function capabilityTier(lead) {
  const hay = [
    lead.business_name, lead.name, lead.niche, lead.model, lead.track_note,
    lead.high_ticket_category,
  ]
    .map((value) => String(value || "").toLowerCase())
    .join(" ");
  const highTicket = ["implant", "invisalign", "laser", "dermatolog", "ivf",
    "fertility", "hair transplant", "orthodont", "cosmetic", "aesthetic", "lasik"]
    .some((marker) => hay.includes(marker));
  const multi = ["branch", "outlet", "chain", "locations", "group of clinics"]
    .some((marker) => hay.includes(marker)) || intOrZero(lead.branch_count) >= 2;
  if (highTicket) return "High-Ticket Specialist";
  if (multi) return "Multi-Branch Chain";
  return "Standard Practice";
}

function baselineScore(lead) {
  const rating = parseFloat(lead.rating || 0) || 0;
  const reviews = intOrZero(lead.reviews);
  const tier = String(lead.tier || "Tier-2").toLowerCase();
  const track = String(lead.track || "Track B");
  let score = 10;
  score += Math.max(0, Math.min(25, Math.round(((rating - 3.5) / 1.5) * 25)));
  score += Math.max(0, Math.min(25, Math.round((Math.min(reviews, 200) / 200) * 25)));
  score += tier.startsWith("tier-1") ? 20 : 8;
  score += track === "Track A" ? 20 : track === "Track C" ? 12 : 14;
  return Math.max(0, Math.min(100, score));
}

function isGodTier(lead, score) {
  const rating = parseFloat(lead.rating || 0) || 0;
  const reviews = intOrZero(lead.reviews);
  if (String(lead.track) === "Track C" && (intOrZero(lead.followers) >= 1000 || intOrZero(lead.views) >= 5000)) {
    return true;
  }
  if (score >= 88 && (safeList(lead.ad_pixels).length || !String(lead.site_url || ""))) {
    return true;
  }
  return rating >= 4.8 && reviews >= 40;
}

function scoreLead(input) {
  const lead = { ...(input || {}) };
  lead.friction_score = frictionScore(lead);
  lead.leak_summary = leakSummary(lead);
  lead.leak_count = defectList(lead).length;
  lead.capability_tier = lead.capability_tier || capabilityTier(lead);
  lead.score = baselineScore(lead);
  lead.god = isGodTier(lead, lead.score);
  lead.tier_label = lead.god ? "GOD-TIER" : "STANDARD";
  return lead;
}

function teaserFor(lead) {
  const tag = lead.god ? "GOD-TIER" : "TRACK C";
  const category = String(lead.capability_tier || lead.high_ticket_category || lead.niche || "practice");
  const zone = String(lead.zone || "unknown zone");
  const bucket = followerBucket(lead.followers);
  const leaks = intOrZero(lead.leak_count);
  return (
    "[LOCKED " + tag + "] " + category + " in " + zone + " | " + bucket +
    " | " + leaks + (leaks === 1 ? " Verified Conversion Leak" : " Verified Conversion Leaks")
  );
}

function redactLead(lead) {
  const clean = { ...lead };
  for (const field of LOCKED_FIELDS) {
    if (field in clean) clean[field] = "";
  }
  clean.locked = true;
  clean.follower_bucket = followerBucket(lead.followers);
  clean.teaser = teaserFor({ ...lead, follower_bucket: clean.follower_bucket });
  delete clean.followers;
  delete clean.views;
  delete clean.email_found;
  return clean;
}

function topTierOneZones(packs, limit = 5) {
  const zones = [];
  for (const pack of packs || []) {
    for (const zone of pack.zones || []) {
      if (String(zone.tier || "").toLowerCase().startsWith("tier-1")) {
        zones.push({ slug: pack.slug, ...zone });
      }
    }
  }
  zones.sort((a, b) => intOrZero(a.coverage_priority) - intOrZero(b.coverage_priority));
  return zones.slice(0, limit);
}

// ---------------------------------------------------------------- users

async function findUser(env, email, licenseKey) {
  const mail = String(email || "").trim().toLowerCase();
  if (mail) {
    return env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(mail).first();
  }
  if (licenseKey) {
    return env.DB.prepare("SELECT * FROM users WHERE license_key = ?").bind(licenseKey).first();
  }
  return null;
}

function quotaFor(plan, user) {
  const today = todayUtc();
  const month = monthUtc();
  let dailyUsed = intOrZero(user.daily_used);
  let monthlyUsed = intOrZero(user.monthly_used);
  if (String(user.daily_reset_at || "").slice(0, 10) !== today) {
    dailyUsed = 0;
  }
  if (String(user.monthly_reset_at || "").slice(0, 7) !== month) {
    monthlyUsed = 0;
  }
  if (plan === "AGENCY" || plan === "OWNER") {
    return { limit: -1, used: dailyUsed, remaining: -1, dailyUsed, monthlyUsed };
  }
  if (plan === "PRO") {
    return { limit: PRO_MONTHLY, used: monthlyUsed, remaining: Math.max(0, PRO_MONTHLY - monthlyUsed), dailyUsed, monthlyUsed };
  }
  return { limit: FREE_DAILY, used: dailyUsed, remaining: Math.max(0, FREE_DAILY - dailyUsed), dailyUsed, monthlyUsed };
}

async function bumpUsage(env, user, plan, unlockedCount) {
  const today = todayUtc();
  const month = monthUtc();
  const quota = quotaFor(plan, user);
  const nextDaily = quota.dailyUsed + Math.max(0, intOrZero(unlockedCount));
  const nextMonthly = quota.monthlyUsed + Math.max(0, intOrZero(unlockedCount));
  await env.DB.prepare(
    "UPDATE users SET daily_used = ?, daily_reset_at = ?, monthly_used = ?, monthly_reset_at = ? WHERE id = ?"
  )
    .bind(nextDaily, today, nextMonthly, month, user.id)
    .run();
  return { daily_used: nextDaily, monthly_used: nextMonthly };
}

async function registerDevice(env, user, deviceHash, deviceName) {
  const existing = await env.DB.prepare(
    "SELECT * FROM devices WHERE device_hash = ?"
  )
    .bind(deviceHash)
    .first();
  if (existing) {
    if (existing.user_id !== user.id) {
      // Trial stacking block: one device hash is bound to one account forever.
      return { ok: false, error: "This device is already bound to another account" };
    }
    await env.DB.prepare(
      "UPDATE devices SET last_seen_at = ? WHERE device_hash = ?"
    )
      .bind(nowIso(), deviceHash)
      .run();
    return { ok: true, trial_claimed: intOrZero(existing.trial_claimed) };
  }
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM devices WHERE user_id = ?"
  )
    .bind(user.id)
    .first();
  if (intOrZero(count && count.total) >= MAX_DEVICES) {
    return { ok: false, error: "Device limit reached. Ask support to reset a device." };
  }
  await env.DB.prepare(
    "INSERT INTO devices (device_hash, user_id, device_name, trial_claimed, last_seen_at) VALUES (?, ?, ?, 0, ?)"
  )
    .bind(deviceHash, user.id, String(deviceName || "unknown").slice(0, 60), nowIso())
    .run();
  return { ok: true, trial_claimed: 0 };
}

async function ensureUser(env, payload) {
  const mail = String(payload.email || "").trim().toLowerCase();
  if (!mail) {
    return { error: "email is required" };
  }
  let user = await findUser(env, mail);
  if (!user) {
    const license = String(payload.license_key || "").trim();
    const referral = String(payload.referral_code || "").trim();
    await env.DB.prepare(
      "INSERT INTO users (email, name, plan, license_key, allowed_countries, referral_code, referred_by, created_at) " +
        "VALUES (?, ?, 'FREE', ?, '', ?, ?, ?)"
    )
      .bind(
        mail,
        String(payload.name || "").slice(0, 80),
        license || null,
        referral || null,
        String(payload.referred_by || "") || null,
        nowIso()
      )
      .run();
    user = await findUser(env, mail);
  }
  return { user };
}

// ---------------------------------------------------------------- sessions

async function handleSession(env, ctx, request) {
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  if (!secret) {
    return json({ ok: false, error: "SESSION_HMAC_SECRET is not configured" }, 503);
  }
  let payload;
  try {
    payload = await request.json();
  } catch (err) {
    return json({ ok: false, error: "invalid json" }, 400);
  }

  const providedSignature = String(payload.signature || "").trim();
  if (!providedSignature) {
    return json({ ok: false, error: "request signature required" }, 401);
  }
  const expectedSignature = await hmacHex(secret, canonical(unsignedBody(payload)));
  if (!constantEqual(expectedSignature, providedSignature)) {
    return json({ ok: false, error: "request signature rejected" }, 401);
  }

  const nonce = String(payload.nonce || "").trim();
  const timestamp = String(payload.timestamp || "").trim();
  const deviceHash = String(payload.device_id || "").trim();
  if (!nonce || !timestamp || !deviceHash) {
    return json({ ok: false, error: "nonce, timestamp and device_id are required" }, 400);
  }
  const stamp = Date.parse(timestamp);
  if (!Number.isFinite(stamp) || Math.abs(Date.now() - stamp) > SESSION_WINDOW_SECONDS * 1000) {
    return json({ ok: false, error: "timestamp outside the 15 minute window" }, 401);
  }

  const seen = await env.DB.prepare("SELECT nonce FROM sessions WHERE nonce = ?")
    .bind(nonce)
    .first();
  if (seen) {
    return json({ ok: false, error: "nonce replay rejected" }, 401);
  }

  const { user, error } = await ensureUser(env, payload);
  if (error) {
    return json({ ok: false, error }, 400);
  }
  if (intOrZero(user.disabled) === 1) {
    return json({ ok: false, error: "account suspended" }, 403);
  }

  const device = await registerDevice(env, user, deviceHash, payload.device_name);
  if (!device.ok) {
    return json({ ok: false, error: device.error }, 403);
  }

  const plan = normalPlan(user.plan);
  const quota = quotaFor(plan, user);
  const allowed = String(user.allowed_countries || "").trim();
  const packs = stampPacks((await allPacks(env, ctx, allowed)).packs, deviceHash);
  const key = await sha256Hex(nonce + ":" + timestamp);

  const signed = {
    nonce,
    timestamp,
    requested_country: String(payload.requested_country || ""),
    email: String(user.email || ""),
    device_id: deviceHash,
    unlocked_packs: packs,
    account: {
      email: user.email,
      name: user.name || "",
      plan,
      license_key: user.license_key || "",
      referral_code: user.referral_code || "",
      trial_claimed: intOrZero(device.trial_claimed),
    },
    quota: {
      plan,
      limit: quota.limit,
      remaining: quota.remaining,
      daily_used: quota.dailyUsed,
      monthly_used: quota.monthlyUsed,
      unlocked_per_day: plan === "FREE" ? FREE_DAILY : null,
      monthly_cap: plan === "PRO" ? PRO_MONTHLY : null,
    },
    billing_config: billingConfig(env, plan),
    devices: {
      bound: MAX_DEVICES,
      reset_hint: "Ask support to reset a device slot.",
    },
    latest_version: String(env.LATEST_VERSION || "7.1.2"),
    update_notice: String(env.UPDATE_NOTICE || ""),
    issued_at: nowIso(),
    signing_key: key.slice(0, 16),
  };
  const signature = await hmacHex(secret, canonical(signed));

  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessions (nonce, user_id, created_at) VALUES (?, ?, ?)").bind(
      nonce,
      user.id,
      nowIso()
    ),
    env.DB.prepare("DELETE FROM sessions WHERE created_at < ?").bind(
      new Date(Date.now() - 7 * 86400000).toISOString()
    ),
    env.DB.prepare(
      "UPDATE users SET daily_used = ?, daily_reset_at = ?, monthly_used = ?, monthly_reset_at = ? WHERE id = ?"
    ).bind(quota.dailyUsed, todayUtc(), quota.monthlyUsed, monthUtc(), user.id),
  ]);

  return json({ ok: true, payload: signed, signature, latest_version: signed.latest_version });
}

function billingConfig(env, plan) {
  return {
    plans: {
      free: "$0 lifetime",
      pro: String(env.PRICE_PRO || "$29/mo"),
      agency: String(env.PRICE_AGENCY || "$79/mo"),
    },
    gateway: String(env.GATEWAY || "lemonsqueezy"),
    checkout_url: String(env.CHECKOUT_URL || ""),
    payment_instructions: String(
      env.PAYMENT_INSTRUCTIONS ||
        "Send bKash or Nagad to the owner number, then submit the TRX ID in Account."
    ),
    plan,
  };
}

// ---------------------------------------------------------------- score gate

async function handleScoreAndFilter(env, ctx, request) {
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  let payload;
  try {
    payload = await request.json();
  } catch (err) {
    return json({ ok: false, error: "invalid json" }, 400);
  }
  const signature = String(payload.signature || "").trim();
  const signedBody = payload.payload || {};
  if (!secret || !signature) {
    return json({ ok: false, error: "signature required" }, 401);
  }
  const expected = await hmacHex(secret, canonical(signedBody));
  if (!constantEqual(expected, signature)) {
    return json({ ok: false, error: "signature rejected" }, 401);
  }
  const stamp = Date.parse(String(signedBody.timestamp || ""));
  if (!Number.isFinite(stamp) || Math.abs(Date.now() - stamp) > SESSION_WINDOW_SECONDS * 1000) {
    return json({ ok: false, error: "request timestamp outside the 15 minute window" }, 401);
  }
  const email = String(signedBody.email || "").trim().toLowerCase();
  const user = email ? await findUser(env, email) : null;
  if (!user || intOrZero(user.disabled) === 1) {
    return json({ ok: false, error: "session not found" }, 403);
  }
  const plan = normalPlan(user.plan);
  const quota = quotaFor(plan, user);
  const allowed = String(user.allowed_countries || "").trim();
  const packs = (await allPacks(env, ctx, allowed)).packs;
  const tierOne = new Set(topTierOneZones(packs, 5).map((zone) => zone.name));

  // Leads come from the signed body, never the unsigned envelope, so a caller
  // cannot swap in different rows after the signature was produced.
  const rows = safeList(signedBody.leads).slice(0, LEAD_BATCH_LIMIT);
  const scored = rows.map((lead) => scoreLead(lead));
  const unlocked = [];
  const locked = [];

  for (const lead of scored) {
    const track = String(lead.track || "Track B");
    const blockedByPlan = plan === "FREE" && (track === "Track C" || lead.god || lead.tier_label === "GOD-TIER");
    const blockedByZone = plan === "FREE" && lead.zone && !tierOne.has(lead.zone) && track === "Track B" && lead.god;
    if (blockedByPlan || blockedByZone) {
      locked.push(redactLead(lead));
      continue;
    }
    unlocked.push(lead);
  }

  const allowedUnlocked = quota.remaining < 0 ? unlocked.length : Math.min(unlocked.length, quota.remaining);
  const payable = unlocked.slice(0, allowedUnlocked);
  const overflow = unlocked.slice(allowedUnlocked).map((lead) => redactLead(lead));
  if (payable.length) {
    await bumpUsage(env, user, plan, payable.length);
  }
  return json({
    ok: true,
    plan,
    unlocked: payable,
    locked: locked.concat(overflow),
    counts: {
      unlocked: payable.length,
      locked: locked.length + overflow.length,
      daily_remaining: quota.remaining < 0 ? -1 : Math.max(0, quota.remaining - payable.length),
    },
  });
}

// ---------------------------------------------------------------- leads

async function dncSets(env, userId) {
  const domains = new Set();
  const phones = new Set();
  try {
    const rows = await env.DB.prepare("SELECT normalized_domain, phone FROM dnc_list WHERE user_id = ?").bind(userId).all();
    for (const row of rows.results || []) {
      if (row.normalized_domain) domains.add(String(row.normalized_domain));
      if (row.phone) phones.add(String(row.phone));
    }
  } catch (err) {
    // DNC table absent on a very old schema: treat as empty.
  }
  return { domains, phones };
}

async function handleLeadsSync(env, ctx, request) {
  let payload;
  try {
    payload = await request.json();
  } catch (err) {
    return json({ ok: false, error: "invalid json" }, 400);
  }
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  if (!cleanSecret(payload.signature || "")) {
    return json({ ok: false, code: "SESSION_MISSING", error: "request signature required" }, 401);
  }
  if (!secret) {
    return json({ ok: false, error: "SESSION_HMAC_SECRET is not configured" }, 503);
  }
  const expected = await hmacHex(secret, canonical(unsignedBody(payload)));
  if (!constantEqual(expected, String(payload.signature || "").trim())) {
    return json({ ok: false, code: "INVALID_CODE", error: "request signature rejected" }, 401);
  }
  // Canonical CLI HMAC: Unix-second timestamp within 120s and a 5-minute nonce.
  if (payload.timestamp !== undefined) {
    const stamp = Date.parse(String(payload.timestamp));
    if (!Number.isFinite(stamp) || Math.abs(Date.now() - stamp) > 120 * 1000) {
      return json({ ok: false, code: "SESSION_EXPIRED", error: "timestamp outside the 120 second window" }, 401);
    }
  }
  const nonce = String(payload.nonce || "").trim();
  if (nonce) {
    const nonceKey = new Request("https://rentascout.internal/nonce/" + encodeURIComponent(String(payload.email || "anon")) + "/" + encodeURIComponent(nonce), { method: "GET" });
    if (await cacheMatch(nonceKey)) return json({ ok: false, code: "NONCE_REPLAY", error: "nonce replay rejected" }, 401);
    // Cache denied on managed runtimes: fall back to a unique sessions row.
    let replay = false;
    try {
      await env.DB.prepare("INSERT INTO sessions (nonce, user_id, created_at) VALUES (?, ?, ?)").bind("sync:" + nonce, null, nowIso()).run();
    } catch (err) {
      replay = true;
    }
    if (replay) return json({ ok: false, code: "NONCE_REPLAY", error: "nonce replay rejected" }, 401);
    await cachePut(nonceKey, new Response("1", { headers: { "cache-control": "max-age=300" } }));
  }
  const email = String(payload.email || "").trim().toLowerCase();
  const user = email ? await findUser(env, email) : null;
  if (!user) {
    return json({ ok: false, code: "SESSION_MISSING", error: "session not found" }, 403);
  }
  const branchId = intOrZero(user.branch_id) || null;
  const leads = safeList(payload.leads).slice(0, LEAD_BATCH_LIMIT);
  if (!leads.length) {
    return json({ ok: true, synced: 0 });
  }
  const { domains: dncDomains, phones: dncPhones } = await dncSets(env, user.id);
  // Deduplicate by normalized domain and phone per (user_id, branch_id) and skip DNC.
  const seen = new Set();
  const uniqueLeads = [];
  let skippedDnc = 0;
  for (const raw of leads) {
    const item = raw || {};
    const domain = normalizedDomain(item.website || item.site_url || item.normalized_domain || "");
    const phone = String(item.phone || "").trim().replace(/\D/g, "");
    if ((domain && dncDomains.has(domain)) || (phone && dncPhones.has(phone))) {
      skippedDnc += 1;
      continue;
    }
    const key = domain + "|" + phone;
    if (key !== "|") {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    uniqueLeads.push(item);
  }
  const statements = [];
  let godTagged = 0;
  const staged = [];
  // One query loads prior friction scores; avoids a per-lead D1 hit.
  const prevMap = new Map();
  try {
    const prevRows = await env.DB.prepare("SELECT place_hash, friction_score FROM leads WHERE user_id = ?").bind(user.id).all();
    for (const r of prevRows.results || []) prevMap.set(String(r.place_hash), intOrZero(r.friction_score));
  } catch (err) {}
  for (const raw of uniqueLeads) {
    const scored = scoreLead(raw);
    const placeKey = raw.place_hash || raw.place_id || raw.key || scored.name || "";
    if (!placeKey) continue;
    const placeHash = await sha256Hex(String(placeKey));
    const domain = normalizedDomain(raw.website || raw.site_url || "");
    const channelLinks = extractChannelLinks(raw.homepage_html || raw.html || "");
    const country = String(raw.country || "").slice(0, 80);
    const preset = channelsForCountry(raw.country_code || country);
    const verified = Object.keys(channelLinks);
    const channels = Array.from(new Set([...verified, ...preset])).filter((c) => c !== "instagram");
    const primary = verified.find((c) => preset.includes(c)) || channels[0] || "email";
    const rating = parseFloat(raw.rating || 0) || 0;
    const reviews = intOrZero(raw.reviews || raw.reviews_count);
    const god = (rating >= 4.3 && reviews >= 40 && (String(raw.track || "") === "Track C" || intOrZero(scored.friction_score) >= 70)) || scored.god;
    if (god) godTagged += 1;
    const proofId = "pf_" + placeHash.slice(0, 16);
    const prevScore = prevMap.has(placeHash) ? prevMap.get(placeHash) : null;
    const delta = prevScore === null ? 0 : intOrZero(scored.friction_score) - prevScore;
    const defects = defectList(scored).map((item) => ({ code: item[0], label: item[1] }));
    staged.push({
      scored, placeHash, domain, country, channels, primary, god, proofId, delta, defects,
      rating, reviews, branchId, raw,
    });
  }
  for (const item of staged) {
    const { scored, placeHash, domain, country, channels, primary, god, proofId, delta, defects, rating, reviews, branchId: bId, raw } = item;
    statements.push(
      env.DB.prepare(
        "INSERT INTO leads (user_id, branch_id, place_hash, proof_id, business_name, niche, country, zone, track, is_god_tier, " +
          "website, normalized_domain, phone, primary_channel, channels_json, email, social_url, rating, reviews_count, friction_score, " +
          "defect_flags_json, score_breakdown_json, ttfb_ms, tier, capability_tier, leak_summary, status, payload_json, first_seen_at, last_audited_at, score_delta, synced_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT(user_id, place_hash) DO UPDATE SET branch_id = excluded.branch_id, proof_id = excluded.proof_id, " +
          "business_name = excluded.business_name, niche = excluded.niche, country = excluded.country, zone = excluded.zone, track = excluded.track, " +
          "is_god_tier = excluded.is_god_tier, website = excluded.website, normalized_domain = excluded.normalized_domain, phone = excluded.phone, " +
          "primary_channel = excluded.primary_channel, channels_json = excluded.channels_json, email = excluded.email, social_url = excluded.social_url, " +
          "rating = excluded.rating, reviews_count = excluded.reviews_count, friction_score = excluded.friction_score, defect_flags_json = excluded.defect_flags_json, " +
          "score_breakdown_json = excluded.score_breakdown_json, ttfb_ms = excluded.ttfb_ms, tier = excluded.tier, capability_tier = excluded.capability_tier, " +
          "leak_summary = excluded.leak_summary, status = excluded.status, payload_json = excluded.payload_json, last_audited_at = excluded.last_audited_at, " +
          "score_delta = excluded.score_delta, synced_at = excluded.synced_at"
      ).bind(
        user.id, bId, placeHash, proofId,
        String(scored.name || scored.business_name || "").slice(0, 160),
        String(raw.niche || "").slice(0, 80), country, String(scored.zone || "").slice(0, 80),
        String(scored.track || ""), god ? 1 : 0,
        String(raw.website || raw.site_url || "").slice(0, 300), domain, String(scored.phone || "").slice(0, 40),
        primary, JSON.stringify(channels), String(scored.email_found || scored.email || "").slice(0, 160),
        String(raw.social_url || "").slice(0, 300), rating, reviews,
        intOrZero(scored.friction_score), JSON.stringify(defects), JSON.stringify(DEFECT_WEIGHTS), intOrZero(raw.ttfb_ms),
        String(scored.tier || ""), String(scored.capability_tier || ""), String(scored.leak_summary || ""),
        String(raw.status || "LOCKED").slice(0, 20), JSON.stringify(scored), nowIso(), nowIso(), delta, nowIso()
      )
    );
  }
  // One batch call counts as one query against the per-invocation limit.
  if (statements.length) await env.DB.batch(statements);

  // Outbound webhook for AGENCY accounts, wrapped so it never blocks the reply.
  if (normalPlan(user.plan) === "AGENCY" && String(user.webhook_url || "").trim() && staged.length) {
    const hook = String(user.webhook_url).trim();
    const body = JSON.stringify({ event: "leads.synced", count: staged.length, god_tier: godTagged, domains: staged.map((s) => s.domain).slice(0, 20) });
    if (ctx && ctx.waitUntil) {
      ctx.waitUntil(fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body }).catch(() => {}));
    }
  }
  // Non-critical event write, wrapped in waitUntil.
  if (ctx && ctx.waitUntil) {
    ctx.waitUntil(env.DB.prepare("INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (?, 'leads_sync', ?, ?, 'leads.sync', ?, ?)").bind(user.id, "synced " + statements.length, user.email, JSON.stringify({ synced: statements.length, skipped: skippedDnc, god: godTagged }), nowIso()).run().catch(() => {}));
  }
  return json({ ok: true, synced: statements.length, skipped_dnc: skippedDnc, god_tier: godTagged });
}

async function handleLeadsList(env, request) {
  const url = new URL(request.url);
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  // Browser sessions authenticate by HttpOnly cookie; the CLI by signed query.
  let user = await sessionUser(env, request);
  if (!user) {
    const denied = await verifyQuerySignature(url, secret);
    if (denied) {
      return json({ ok: false, error: denied }, 401);
    }
    const email = String(url.searchParams.get("email") || "").trim().toLowerCase();
    user = email ? await findUser(env, email) : null;
  }
  if (!user) {
    return json({ ok: false, error: "session not found" }, 403);
  }
  const clauses = ["user_id = ?"];
  const binds = [user.id];
  const track = String(url.searchParams.get("track") || "").trim();
  const zone = String(url.searchParams.get("zone") || "").trim();
  const status = String(url.searchParams.get("status") || "").trim();
  const search = String(url.searchParams.get("q") || "").trim();
  if (track) {
    clauses.push("track = ?");
    binds.push(track);
  }
  if (zone) {
    clauses.push("zone = ?");
    binds.push(zone);
  }
  if (status) {
    clauses.push("status = ?");
    binds.push(status);
  }
  if (search) {
    clauses.push("(business_name LIKE ? OR zone LIKE ?)");
    binds.push("%" + search + "%", "%" + search + "%");
  }
  // Branch members read only their own branch scope.
  if (intOrZero(user.branch_id) && !isManager(user)) {
    clauses.push("branch_id = ?");
    binds.push(intOrZero(user.branch_id));
  }
  const limit = Math.max(1, Math.min(200, intOrZero(url.searchParams.get("limit")) || 50));
  const offset = Math.max(0, intOrZero(url.searchParams.get("offset")) || 0);
  const rows = await env.DB.prepare(
    "SELECT id, branch_id, proof_id, track, tier, capability_tier, business_name, niche, phone, email, zone, country, " +
      "primary_channel, channels_json, website, normalized_domain, social_url, rating, reviews_count, is_god_tier, " +
      "friction_score, defect_flags_json, pipeline_status, deal_value, deal_currency, pitched_at, notes, score_delta, " +
      "leak_summary, status, proof_views, last_viewed_at, payload_json, synced_at FROM leads WHERE " +
      clauses.join(" AND ") +
      " ORDER BY friction_score DESC, synced_at DESC LIMIT ? OFFSET ?"
  )
    .bind(...binds, limit, offset)
    .all();
  const plan = normalPlan(user.plan);
  const quota = quotaFor(plan, user);
  const godLimit = plan === "FREE" ? 0 : plan === "PRO" ? 30 : plan === "AGENCY" ? 200 : -1;
  let godCount = 0;
  const leads = (rows.results || []).map((row) => {
    let payload = {};
    try {
      payload = JSON.parse(row.payload_json || "{}");
    } catch (err) {
      payload = {};
    }
    const lead = { ...payload, ...row };
    // Server-side redaction before serialization: strip identity/contact for
    // over-quota rows, locked Track C rows on FREE, and GOD-TIER rows over cap.
    const isGod = intOrZero(row.is_god_tier) === 1 || payload.god === true;
    let hide = false;
    if (plan === "FREE" && (String(row.track || "") === "Track C" || isGod)) hide = true;
    if (quota.remaining === 0) hide = true;
    if (isGod) {
      godCount += 1;
      if (godLimit >= 0 && godCount > godLimit) hide = true;
    }
    return hide ? redactLead(lead) : lead;
  });
  return json({ ok: true, leads, count: leads.length, total: intOrZero(user.monthly_used) });
}

// ---------------------------------------------------------------- sandbox

const sandboxHits = new Map();

function sandboxLimiter(ip) {
  const now = Date.now();
  const entry = sandboxHits.get(ip) || { count: 0, at: now };
  if (now - entry.at > 60000) {
    entry.count = 0;
    entry.at = now;
  }
  entry.count += 1;
  sandboxHits.set(ip, entry);
  return entry.count <= SANDBOX_LIMIT_PER_MINUTE;
}

function isBlockedHost(hostname) {
  const host = String(hostname || "").trim().toLowerCase();
  if (!host) return true;
  if (host === "localhost" || host === "::1" || host === "0.0.0.0") return true;
  // IPv4 checks
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]), b = Number(ipv4[2]);
    if (a === 127) return true; // loopback
    if (a === 10) return true; // RFC1918
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 169 && b === 254) return true; // link-local / metadata
    if (a === 0) return true;
  }
  return false;
}

async function auditExternal(url) {
  const target = publicUrl(url);
  // SSRF shield
  try {
    const parsed = new URL(target);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { site_url: target, fetched: false, error: "SSRF_BLOCKED: invalid protocol" };
    }
    if (parsed.username || parsed.password) {
      return { site_url: target, fetched: false, error: "SSRF_BLOCKED: credentials in URL" };
    }
    if (isBlockedHost(parsed.hostname)) {
      return { site_url: target, fetched: false, error: "SSRF_BLOCKED: blocked host" };
    }
  } catch (err) {
    return { site_url: target, fetched: false, error: "SSRF_BLOCKED: invalid URL" };
  }
  const facts = {
    site_url: target,
    fetched: false,
    http_status: null,
    ssl_ok: target.startsWith("https://"),
    mobile_ready: false,
    load_seconds: 0,
    conversion_path: "none",
    ad_pixels: [],
    schema_types: [],
    missing_ai_schema: true,
  };
  if (!target) return facts;
  const started = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const response = await fetch(target, {
      headers: { "user-agent": "RentaScout-FactAudit/7.1" },
      redirect: "follow",
      signal: controller.signal,
      cf: { cacheTtl: 0 },
    });
    clearTimeout(timer);
    facts.http_status = response.status;
    facts.load_seconds = Number(((Date.now() - started) / 1000).toFixed(2));
    facts.ttfb_ms = Date.now() - started;
    // Cap inspection to the first 150 KB plus a rolling last 15 KB tail so the
    // parse stays a few linear regex passes, safely under the 10 ms free CPU cap.
    const HEAD_CAP = 150 * 1024;
    const TAIL_CAP = 15 * 1024;
    const reader = response.body ? response.body.getReader() : null;
    let head = "";
    let tail = "";
    if (reader) {
      const decoder = new TextDecoder("utf-8");
      let consumed = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const piece = decoder.decode(chunk.value, { stream: true });
        consumed += piece.length;
        if (head.length < HEAD_CAP) {
          head += piece.slice(0, HEAD_CAP - head.length);
        }
        tail = (tail + piece).slice(-TAIL_CAP);
        if (consumed > HEAD_CAP + TAIL_CAP + 64 * 1024) {
          // Enough signal gathered; stop reading the rest of a large body.
          break;
        }
      }
      try {
        await reader.cancel();
      } catch (err) {
        // already closed
      }
    }
    const html = head + (tail && !head.endsWith(tail) ? tail : "");
    const low = html.toLowerCase();
    facts.channel_links = extractChannelLinks(html);
    facts.mixed_content = /(?:src|href)=["']http:\/\//i.test(html) && response.url.startsWith("https://");
    facts.dead_cta = /href=["']#["']/i.test(html) && !/<form/i.test(html);
    facts.has_localbusiness_jsonld = /"@type"\s*:\s*"(LocalBusiness|MedicalClinic|Dentist)"/i.test(html);
    const copyright = html.match(/(?:©|&copy;|copyright)\s*(?:20\d{2})(?:\s*-(20\d{2}))?/i);
    facts.stale_copyright = Boolean(copyright && copyright[2] && intOrZero(copyright[2]) < 2024);
    facts.fetched = Boolean(html);
    facts.ssl_ok = response.url.startsWith("https://");
    facts.mobile_ready = /<meta[^>]+name=["']viewport["']/i.test(html);
    facts.has_booking_widget = ["calendly", "fresha", "cliniko", "setmore", "booksy"]
      .some((marker) => low.includes(marker));
    facts.has_whatsapp_widget = ["wa.me/", "api.whatsapp.com", "whatsapp-widget"]
      .some((marker) => low.includes(marker));
    const conversion = [];
    if (low.includes("<form")) conversion.push("form");
    if (low.includes("tel:")) conversion.push("tel");
    if (facts.has_booking_widget || /\/(book|booking|appointment|contact)/.test(low)) conversion.push("booking");
    if (facts.has_whatsapp_widget) conversion.push("whatsapp");
    facts.conversion_path = conversion.length ? conversion.join(",") : "none";
    const pixels = [];
    if (low.includes("fbq(") || low.includes("connect.facebook.net")) pixels.push("Meta Pixel");
    if (low.includes("gtag(") || low.includes("googletagmanager.com")) pixels.push("Google Tag");
    if (low.includes("analytics.tiktok.com")) pixels.push("TikTok Pixel");
    facts.ad_pixels = pixels;
    const types = [];
    for (const type of ["LocalBusiness", "MedicalClinic", "Dentist", "FAQPage"]) {
      if (html.includes(type)) types.push(type);
    }
    facts.schema_types = types;
    facts.missing_ai_schema = types.length === 0;
  } catch (err) {
    facts.error = String(err && err.message ? err.message : err).slice(0, 120);
    facts.load_seconds = Number(((Date.now() - started) / 1000).toFixed(2));
  }
  return facts;
}

async function handleSandbox(env, request) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (!sandboxLimiter(ip)) {
    return json({ ok: false, error: "rate limited, try again in a minute" }, 429);
  }
  const url = new URL(request.url);
  const target = url.searchParams.get("url") || "";
  const niche = String(url.searchParams.get("niche") || "dental").slice(0, 40);
  const city = String(url.searchParams.get("city") || "Dhaka").slice(0, 40);

  if (target) {
    const facts = await auditExternal(target);
    const lead = scoreLead({
      ...facts,
      name: String(url.searchParams.get("name") || "Scanned website").slice(0, 80),
      zone: city,
      track: "Track B",
    });
    return json({
      ok: true,
      live: true,
      sample: false,
      audit: {
        friction_score: lead.friction_score,
        friction_max: 100,
        leak_summary: lead.leak_summary,
        leak_count: lead.leak_count,
        defect_codes: defectList(lead).map((item) => item[0]),
        capability_tier: lead.capability_tier,
        primary_channel: (() => { const preset = channelsForCountry(url.searchParams.get("country") || ""); const verified = Object.keys(facts.channel_links || {}); return verified.find((c) => preset.includes(c)) || preset[0]; })(),
        channels: channelsForCountry(url.searchParams.get("country") || ""),
        facts,
      },
    });
  }

  // No URL supplied: return the blind preview cards only, clearly marked as a
  // sample, so the landing page never claims a live audit it did not run.
  const teasers = [
    redactLead({
      track: "Track C",
      zone: city,
      capability_tier: niche.toLowerCase().includes("dental") ? "High-Ticket Specialist" : "Multi-Branch Chain",
      followers: 12400,
      views: 88000,
      leak_count: 3,
      god: true,
    }),
    redactLead({
      track: "Track C",
      zone: city,
      capability_tier: "Standard Practice",
      followers: 3100,
      views: 12000,
      leak_count: 2,
    }),
  ].map((lead) => ({ teaser: lead.teaser, zone: lead.zone, locked: true }));
  return json({
    ok: true,
    live: false,
    sample: true,
    message: "Paste a real website URL to run a live factual audit.",
    teasers,
  });
}

// ---------------------------------------------------------------- auth (email-bound, zero keys)

async function provisionUser(env, email, plan, maxDevices) {
  const mail = String(email || "").trim().toLowerCase();
  if (!mail) return { error: "email is required" };
  const normalPlanValue = normalPlan(plan);
  const devices = Math.max(1, Math.min(10, intOrZero(maxDevices) || 2));
  let user = await findUser(env, mail);
  if (!user) {
    await env.DB.prepare(
      "INSERT INTO users (email, name, plan, max_devices, token_version, status, created_at) VALUES (?, '', ?, ?, 1, 'active', ?)"
    ).bind(mail, normalPlanValue, devices, nowIso()).run();
    user = await findUser(env, mail);
  } else {
    await env.DB.prepare(
      "UPDATE users SET plan = ?, max_devices = ?, status = 'active' WHERE id = ?"
    ).bind(normalPlanValue, devices, user.id).run();
    user = await findUser(env, mail);
  }
  // Generate 6-digit OTP and magic token
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  const magicToken = randomHex(24);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const codeHash = await sha256Hex(otp);
  const magicHash = await sha256Hex(magicToken);
  await env.DB.prepare(
    "INSERT INTO auth_tokens (user_id, code_hash, magic_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)"
  ).bind(user.id, codeHash, magicHash, expiresAt, nowIso()).run();
  const origin = String(env.PUBLIC_ORIGIN || "https://rentascout-cloud.rentagone-social.workers.dev").replace(/\/$/, "");
  const magicUrl = origin + "/workspace?magic=" + magicToken;
  return { email: mail, plan: normalPlanValue, otp_code: otp, magic_url: magicUrl, expires_at: expiresAt };
}

async function burnToken(env, userId, codeOrMagic) {
  const hashed = await sha256Hex(codeOrMagic);
  const row = await env.DB.prepare(
    "SELECT * FROM auth_tokens WHERE user_id = ? AND (code_hash = ? OR magic_hash = ?) AND used_at IS NULL"
  ).bind(userId, hashed, hashed).first();
  if (!row) return { ok: false, code: "INVALID_CODE", error: "invalid or expired code" };
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return { ok: false, code: "SESSION_EXPIRED", error: "code expired" };
  }
  await env.DB.prepare("UPDATE auth_tokens SET used_at = ? WHERE id = ?").bind(nowIso(), row.id).run();
  return { ok: true };
}

function setSessionCookie(headers, value) {
  headers.set("set-cookie", value);
}

async function handleAuthVerify(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const email = String(payload.email || "").trim().toLowerCase();
  const code = String(payload.code || "").trim();
  const magic = String(payload.magic || payload.token || "").trim();
  const credential = code || magic;
  if (!credential) {
    return json({ ok: false, code: "SESSION_MISSING", message: "code or magic token required" }, 400);
  }
  let user = email ? await findUser(env, email) : null;
  // A magic link carries only the token: resolve the account from its hash.
  if (!user && magic) {
    const hashed = await sha256Hex(magic);
    const row = await env.DB.prepare("SELECT user_id, email FROM auth_tokens WHERE magic_hash = ? AND used_at IS NULL").bind(hashed).first();
    if (row) {
      if (row.email) user = await findUser(env, row.email);
      else if (row.user_id) user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(row.user_id).first();
    }
  }
  if (!user || String(user.status || "active") !== "active") {
    return json({ ok: false, code: "SESSION_MISSING", message: "account not found or suspended" }, 403);
  }
  const burn = await burnToken(env, user.id, credential);
  if (!burn.ok) {
    return json({ ok: false, code: burn.code || "INVALID_CODE", message: burn.error }, 401);
  }
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  const tokenVersion = intOrZero(user.token_version) || 1;
  const sessionValue = await hmacHex(secret, user.id + ":" + tokenVersion);
  const cookie = "rs_session=" + sessionValue + "; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000";
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const response = new Response(JSON.stringify({ ok: true, email: user.email, plan: normalPlan(user.plan) }), { status: 200, headers });
  response.headers.set("set-cookie", cookie);
  return response;
}

async function handleAuthLogout(env, request) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const response = new Response(JSON.stringify({ ok: true }), { status: 200, headers });
  response.headers.set("set-cookie", "rs_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0");
  return response;
}

async function handleAuthMe(env, request) {
  // Read session cookie
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/rs_session=([^;]+)/);
  const token = match ? match[1] : "";
  if (!token) {
    return json({ ok: false, code: "SESSION_MISSING", message: "not authenticated" }, 401);
  }
  // Find user by verifying token - we need email from query or token
  const email = String(new URL(request.url).searchParams.get("email") || "").trim().toLowerCase();
  const user = email ? await findUser(env, email) : null;
  if (!user) {
    return json({ ok: false, code: "SESSION_MISSING", message: "account not found" }, 403);
  }
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  const tokenVersion = intOrZero(user.token_version) || 1;
  const expected = await hmacHex(secret, user.id + ":" + tokenVersion);
  if (!constantEqual(expected, token)) {
    return json({ ok: false, code: "TOKEN_ROTATED", message: "session rotated, please re-authenticate" }, 401);
  }
  const plan = normalPlan(user.plan);
  const quota = quotaFor(plan, user);
  const godLimit = plan === "FREE" ? 0 : plan === "PRO" ? 30 : plan === "AGENCY" ? 200 : -1;
  // devices list
  let devices = [];
  try {
    const rows = await env.DB.prepare("SELECT device_hash, device_id, device_name, last_seen_at FROM devices WHERE user_id = ? AND revoked_at IS NULL").bind(user.id).all();
    devices = (rows && rows.results) || [];
  } catch (e) {}
  // territory stats
  let territoryStats = [];
  try {
    const rows = await env.DB.prepare("SELECT country, zone, COUNT(*) AS c FROM leads WHERE user_id = ? GROUP BY country, zone").bind(user.id).all();
    territoryStats = (rows && rows.results) || [];
  } catch (e) {}
  // branch info for scoped members
  let branchInfo = null;
  if (intOrZero(user.branch_id)) {
    try {
      const branch = await env.DB.prepare("SELECT id, name, region_code, default_channels_json, commission_split_pct FROM branches WHERE id = ?").bind(intOrZero(user.branch_id)).first();
      if (branch) branchInfo = { id: branch.id, name: branch.name, region_code: branch.region_code, default_channels: JSON.parse(branch.default_channels_json || "[]"), commission_split_pct: branch.commission_split_pct };
    } catch (e) {}
  }
  // daily CRM stats
  const today = todayUtc();
  let dailyStats = { pitched_today: 0, replied_today: 0, demos_today: 0, followups_due: 0, proof_views_today: 0 };
  try {
    const rows = await env.DB.batch([
      env.DB.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND pipeline_status = 'Pitched' AND substr(pitched_at,1,10) = ?").bind(user.id, today),
      env.DB.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND pipeline_status = 'Replied'").bind(user.id),
      env.DB.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND pipeline_status = 'Demo Sent'").bind(user.id),
      env.DB.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND pipeline_status = 'Pitched' AND pitched_at IS NOT NULL AND pitched_at < ?").bind(user.id, new Date(Date.now() - 3 * 86400000).toISOString()),
      env.DB.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND substr(last_viewed_at,1,10) = ?").bind(user.id, today),
    ]);
    dailyStats = {
      pitched_today: intOrZero(rows[0].results[0] && rows[0].results[0].c),
      replied_today: intOrZero(rows[1].results[0] && rows[1].results[0].c),
      demos_today: intOrZero(rows[2].results[0] && rows[2].results[0].c),
      followups_due: intOrZero(rows[3].results[0] && rows[3].results[0].c),
      proof_views_today: intOrZero(rows[4].results[0] && rows[4].results[0].c),
    };
  } catch (e) {}
  const agencyProfile = {
    agency_name: user.agency_name || "",
    agency_contact: user.agency_contact || "",
    booking_url: user.booking_url || "",
    webhook_url: plan === "AGENCY" || plan === "OWNER" ? (user.webhook_url || "") : "",
  };
  return json({
    ok: true,
    email: user.email,
    plan: plan,
    role: user.role || "member",
    branch_id: intOrZero(user.branch_id) || null,
    branch_info: branchInfo,
    quota_used: quota.dailyUsed || quota.monthlyUsed || 0,
    quota_limit: quota.limit,
    quota_reset_at: plan === "PRO" ? monthUtc() : today,
    god_tier_used: intOrZero(user.god_tier_used),
    god_tier_limit: godLimit,
    daily_stats: dailyStats,
    agency_profile: agencyProfile,
    devices: devices,
    feature_flags: {
      PAYMENTS_ENABLED: String(env.PAYMENTS_ENABLED || "false") === "true",
      PUBLIC_SIGNUP_ENABLED: String(env.PUBLIC_SIGNUP_ENABLED || "false") === "true",
      EMAIL_AUTH_ENABLED: String(env.EMAIL_AUTH_ENABLED || "false") === "true",
    },
    territory_stats: territoryStats,
    account: { email: user.email, name: user.name || "", plan, role: user.role || "member", status: user.status || "active" },
    quota: { plan, limit: quota.limit, remaining: quota.remaining, daily_used: quota.dailyUsed, monthly_used: quota.monthlyUsed },
    flags: {
      payments_enabled: String(env.PAYMENTS_ENABLED || "false") === "true",
      public_signup_enabled: String(env.PUBLIC_SIGNUP_ENABLED || "false") === "true",
      email_auth_enabled: String(env.EMAIL_AUTH_ENABLED || "false") === "true",
    },
  });
}

// CLI device code auth
const deviceCodeStore = new Map();

async function handleDeviceStart(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const deviceId = String(payload.device_id || "").trim() || randomHex(8);
  const userCode = "RS-" + String(Math.floor(1000 + Math.random() * 9000));
  const deviceCode = randomHex(16);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const now = nowIso();
  try {
    await env.DB.prepare("INSERT INTO device_codes (device_code, user_code, device_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)").bind(deviceCode, userCode, deviceId, expiresAt, now).run();
  } catch (e) {}
  return json({ ok: true, device_code: deviceCode, user_code: userCode, device_id: deviceId, expires_at: expiresAt });
}

async function handleDeviceApprove(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const userCode = String(payload.user_code || "").trim();
  const row = await env.DB.prepare("SELECT * FROM device_codes WHERE user_code = ?").bind(userCode).first();
  if (!row) return json({ ok: false, code: "SESSION_MISSING", message: "invalid device code" }, 404);
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return json({ ok: false, code: "SESSION_EXPIRED", message: "device code expired" }, 410);
  }
  // Get user from session cookie or email param
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/rs_session=([^;]+)/);
  const token = match ? match[1] : "";
  const email = String(payload.email || "").trim().toLowerCase();
  const user = email ? await findUser(env, email) : null;
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "account not found" }, 403);
  // verify token if cookie present
  if (token) {
    const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
    const tokenVersion = intOrZero(user.token_version) || 1;
    const expected = await hmacHex(secret, user.id + ":" + tokenVersion);
    if (!constantEqual(expected, token)) {
      return json({ ok: false, code: "TOKEN_ROTATED", message: "session rotated" }, 401);
    }
  }
  await env.DB.prepare("UPDATE device_codes SET approved_user_id = ?, approved_at = ? WHERE device_code = ?").bind(user.id, nowIso(), row.device_code).run();
  return json({ ok: true, approved: true });
}

async function handleDevicePoll(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const deviceCode = String(payload.device_code || "").trim();
  const row = await env.DB.prepare("SELECT * FROM device_codes WHERE device_code = ?").bind(deviceCode).first();
  if (!row) return json({ ok: false, code: "SESSION_MISSING", message: "invalid device code" }, 404);
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await env.DB.prepare("DELETE FROM device_codes WHERE device_code = ?").bind(deviceCode).run();
    return json({ ok: false, code: "SESSION_EXPIRED", message: "device code expired" }, 410);
  }
  if (!row.approved_user_id) {
    return json({ ok: true, status: "pending" });
  }
  const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(row.approved_user_id).first();
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "user not found" }, 404);
  // Check max_devices
  const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM devices WHERE user_id = ?").bind(user.id).first();
  if (intOrZero(count && count.total) >= intOrZero(user.max_devices || 2)) {
    return json({ ok: false, code: "TIER_LOCKED", message: "device limit reached" }, 403);
  }
  // Register device
  const deviceHash = row.device_id;
  const existing = await env.DB.prepare("SELECT * FROM devices WHERE device_hash = ?").bind(deviceHash).first();
  if (!existing) {
    await env.DB.prepare("INSERT INTO devices (device_hash, user_id, device_name, trial_claimed, last_seen_at) VALUES (?, ?, ?, 0, ?)").bind(deviceHash, user.id, "cli", nowIso()).run();
  }
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  const tokenVersion = intOrZero(user.token_version) || 1;
  const deviceToken = await hmacHex(secret, user.id + ":" + deviceHash + ":" + tokenVersion);
  await env.DB.prepare("DELETE FROM device_codes WHERE device_code = ?").bind(deviceCode).run();
  return json({ ok: true, status: "approved", device_token: deviceToken, email: user.email, plan: normalPlan(user.plan) });
}


// ---------------------------------------------------------------- payments

async function notifyDiscord(env, content) {
  const hook = String(env.DISCORD_WEBHOOK || "").trim();
  if (!hook) return false;
  try {
    await fetch(hook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "RentaScout v7.1", content: String(content).slice(0, 1900) }),
    });
    return true;
  } catch (err) {
    return false;
  }
}

async function handlePaymentSubmit(env, request) {
  let payload;
  try {
    payload = await request.json();
  } catch (err) {
    return json({ ok: false, error: "invalid json" }, 400);
  }
  const email = String(payload.email || "").trim().toLowerCase();
  const trx = String(payload.trx_id || "").trim().slice(0, 120);
  const plan = normalPlan(payload.plan);
  if (!email || !trx) {
    return json({ ok: false, error: "email and trx_id are required" }, 400);
  }
  const user = await findUser(env, email);
  if (!user) {
    return json({ ok: false, error: "create an account first" }, 404);
  }
  const duplicate = await env.DB.prepare(
    "SELECT id FROM payments WHERE provider = ? AND trx_id = ?"
  )
    .bind("bkash_nagad", trx)
    .first();
  if (duplicate) {
    return json({ ok: false, error: "this TRX ID is already submitted" }, 409);
  }
  await env.DB.prepare(
    "INSERT INTO payments (user_id, provider, trx_id, amount, plan_requested, status, created_at) " +
      "VALUES (?, 'bkash_nagad', ?, ?, ?, 'PENDING', ?)"
  )
    .bind(user.id, trx, String(payload.amount || "").slice(0, 40), plan, nowIso())
    .run();
  await notifyDiscord(
    env,
    "New manual payment: " + email + " | " + plan + " | TRX " + trx + " | " + String(payload.amount || "")
  );
  return json({ ok: true, status: "PENDING", message: "Owner approval is manual and usually within 24 hours." });
}

async function mintLicense(env, user, plan) {
  const key =
    "RG7-" +
    randomHex(4).toUpperCase() +
    "-" +
    randomHex(4).toUpperCase() +
    "-" +
    randomHex(4).toUpperCase();
  await env.DB.prepare("UPDATE users SET plan = ?, license_key = ? WHERE id = ?")
    .bind(plan, key, user.id)
    .run();
  return key;
}

async function handleLemonWebhook(env, request) {
  const raw = await request.text();
  const secret = String(env.LS_WEBHOOK_SECRET || "").trim();
  if (!secret) {
    return json({ ok: false, error: "webhook secret not configured" }, 503);
  }
  const provided = String(request.headers.get("x-signature") || "").trim();
  const expected = await hmacHex(secret, raw);
  if (!constantEqual(expected, provided)) {
    return json({ ok: false, error: "signature rejected" }, 401);
  }
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (err) {
    return json({ ok: false, error: "invalid json" }, 400);
  }
  const meta = payload.meta || {};
  const attributes = (payload.data && payload.data.attributes) || {};
  const email = String(attributes.user_email || meta.email || "").trim().toLowerCase();
  const status = String(attributes.status || "").toLowerCase();
  const variant = String(attributes.variant_name || attributes.first_order_item && attributes.first_order_item.variant_name || "")
    .toLowerCase();
  const plan = variant.includes("agency") ? "AGENCY" : "PRO";
  if (!email) {
    return json({ ok: false, error: "no customer email" }, 400);
  }
  const user = await findUser(env, email);
  if (!user) {
    return json({ ok: true, ignored: "unknown customer" });
  }
  const trx = String(attributes.order_number || attributes.identifier || payload.data.id || "").slice(0, 80);
  if (status === "paid" || status === "active") {
    const key = await mintLicense(env, user, plan);
    await env.DB.prepare(
      "INSERT INTO payments (user_id, provider, trx_id, amount, plan_requested, status, created_at, reviewed_at) " +
        "VALUES (?, 'lemonsqueezy', ?, ?, ?, 'APPROVED', ?, ?)"
    )
      .bind(
        user.id,
        trx || randomHex(6),
        String(attributes.total || ""),
        plan,
        nowIso(),
        nowIso()
      )
      .run();
    await notifyDiscord(env, "LemonSqueezy paid: " + email + " -> " + plan + " key " + key);
    return json({ ok: true, plan, license_key: key });
  }
  if (status === "refunded" || status === "cancelled") {
    await env.DB.prepare("UPDATE users SET plan = 'FREE' WHERE id = ?").bind(user.id).run();
    await notifyDiscord(env, "Subscription ended: " + email + " downgraded to FREE");
  }
  return json({ ok: true, status });
}

// ---------------------------------------------------------------- admin

async function adminGuard(env, request) {
  const secret = String(env.ADMIN_SECRET || "").trim();
  if (!secret) return "ADMIN_SECRET is not configured";
  const provided = String(request.headers.get("x-admin-secret") || "").trim();
  if (!constantEqual(secret, provided)) return "admin secret rejected";
  return "";
}

async function handleAdmin(env, request, action) {
  const denied = await adminGuard(env, request);
  if (denied) {
    return json({ ok: false, error: denied }, 403);
  }
  let payload = {};
  if (request.method === "POST") {
    try {
      payload = await request.json();
    } catch (err) {
      payload = {};
    }
  }
  if (action === "overview") {
    const stats = await env.DB.batch([
      env.DB.prepare("SELECT COUNT(*) AS total FROM users"),
      env.DB.prepare("SELECT plan, COUNT(*) AS total FROM users GROUP BY plan"),
      env.DB.prepare("SELECT COUNT(*) AS total FROM leads"),
      env.DB.prepare("SELECT COUNT(*) AS total FROM payments WHERE status = 'PENDING'"),
      env.DB.prepare("SELECT COUNT(*) AS total FROM devices"),
      env.DB.prepare("SELECT COUNT(*) AS total FROM country_packs"),
    ]);
    const pending = await env.DB.prepare(
      "SELECT p.id, p.trx_id, p.amount, p.plan_requested, p.created_at, u.email FROM payments p " +
        "LEFT JOIN users u ON u.id = p.user_id WHERE p.status = 'PENDING' ORDER BY p.created_at LIMIT 50"
    ).all();
    return json({
      ok: true,
      users: intOrZero(stats[0].results[0] && stats[0].results[0].total),
      plans: stats[1].results || [],
      leads: intOrZero(stats[2].results[0] && stats[2].results[0].total),
      pending_payments: intOrZero(stats[3].results[0] && stats[3].results[0].total),
      devices: intOrZero(stats[4].results[0] && stats[4].results[0].total),
      packs: intOrZero(stats[5].results[0] && stats[5].results[0].total),
      queue: pending.results || [],
    });
  }
  if (action === "users/provision") {
    const email = String(payload.email || "").trim().toLowerCase();
    const plan = normalPlan(payload.plan || "FREE");
    const maxDevices = intOrZero(payload.max_devices) || 2;
    if (!email) return json({ ok: false, error: "email is required" }, 400);
    const result = await provisionUser(env, email, plan, maxDevices);
    if (result.error) return json({ ok: false, error: result.error }, 400);
    return json({ ok: true, ...result });
  }
  if (action === "upgrade-requests") {
    const rows = await env.DB.prepare("SELECT ur.id, ur.plan, ur.contact_handle, ur.note, ur.status, ur.created_at, u.email FROM upgrade_requests ur LEFT JOIN users u ON u.id = ur.user_id WHERE ur.status = 'PENDING' ORDER BY ur.created_at LIMIT 50").all();
    return json({ ok: true, requests: rows.results || [] });
  }
  if (action === "upgrade-requests/approve") {
    const id = intOrZero(payload.id);
    const req = await env.DB.prepare("SELECT * FROM upgrade_requests WHERE id = ?").bind(id).first();
    if (!req) return json({ ok: false, error: "request not found" }, 404);
    const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(req.user_id).first();
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    await env.DB.prepare("UPDATE users SET plan = ? WHERE id = ?").bind(normalPlan(req.plan), user.id).run();
    await env.DB.prepare("UPDATE upgrade_requests SET status = 'APPROVED', reviewed_at = ? WHERE id = ?").bind(nowIso(), id).run();
    return json({ ok: true, email: user.email, plan: normalPlan(req.plan) });
  }
  if (action === "upgrade-requests/reject") {
    await env.DB.prepare("UPDATE upgrade_requests SET status = 'REJECTED', reviewed_at = ? WHERE id = ?").bind(nowIso(), intOrZero(payload.id)).run();
    return json({ ok: true });
  }
  if (action === "users/rotate-sessions") {
    const email = String(payload.email || "").trim().toLowerCase();
    const user = email ? await findUser(env, email) : null;
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    await env.DB.prepare("UPDATE users SET token_version = token_version + 1 WHERE id = ?").bind(user.id).run();
    return json({ ok: true, email });
  }
  if (action === "users/suspend") {
    const email = String(payload.email || "").trim().toLowerCase();
    const user = email ? await findUser(env, email) : null;
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    await env.DB.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").bind(user.id).run();
    return json({ ok: true, email, status: "suspended" });
  }
  if (action === "users/kick-device") {
    const deviceHash = String(payload.device_hash || "").trim();
    if (!deviceHash) return json({ ok: false, error: "device_hash required" }, 400);
    await env.DB.prepare("DELETE FROM devices WHERE device_hash = ?").bind(deviceHash).run();
    return json({ ok: true });
  }
  if (action === "payments/approve") {
    const id = intOrZero(payload.id);
    const payment = await env.DB.prepare("SELECT * FROM payments WHERE id = ?").bind(id).first();
    if (!payment) return json({ ok: false, error: "payment not found" }, 404);
    const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(payment.user_id).first();
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    const plan = normalPlan(payment.plan_requested || "PRO");
    const key = await mintLicense(env, user, plan);
    await env.DB.prepare(
      "UPDATE payments SET status = 'APPROVED', reviewed_at = ? WHERE id = ?"
    )
      .bind(nowIso(), id)
      .run();
    await notifyDiscord(env, "Manual payment approved: " + user.email + " -> " + plan);
    return json({ ok: true, plan, license_key: key, email: user.email });
  }
  if (action === "payments/reject") {
    await env.DB.prepare(
      "UPDATE payments SET status = 'REJECTED', reviewed_at = ? WHERE id = ?"
    )
      .bind(nowIso(), intOrZero(payload.id))
      .run();
    return json({ ok: true });
  }
  if (action === "keys/mint") {
    const email = String(payload.email || "").trim().toLowerCase();
    const user = email ? await findUser(env, email) : null;
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    const plan = normalPlan(payload.plan || "PRO");
    const key = await mintLicense(env, user, plan);
    return json({ ok: true, email, plan, license_key: key });
  }
  if (action === "keys/revoke") {
    const email = String(payload.email || "").trim().toLowerCase();
    const user = email ? await findUser(env, email) : null;
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    await env.DB.prepare(
      "UPDATE users SET plan = 'FREE', license_key = NULL WHERE id = ?"
    )
      .bind(user.id)
      .run();
    return json({ ok: true, email, plan: "FREE" });
  }
  if (action === "devices/reset") {
    const email = String(payload.email || "").trim().toLowerCase();
    const user = email ? await findUser(env, email) : null;
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    const result = await env.DB.prepare("DELETE FROM devices WHERE user_id = ?")
      .bind(user.id)
      .run();
    return json({ ok: true, removed: intOrZero(result.meta && result.meta.changes) });
  }
  if (action === "packs") {
    const packs = safeList(payload.packs);
    if (!packs.length) {
      return json({ ok: false, error: "packs array is required" }, 400);
    }
    const statements = [];
    let zones = 0;
    for (const pack of packs) {
      const slug = String((pack && pack.slug) || "").trim();
      if (!slug) continue;
      zones += safeList(pack.zones).length;
      statements.push(
        env.DB.prepare(
          "INSERT INTO country_packs (slug, name, currency, dial_code, pack_json, updated_at) VALUES (?, ?, ?, ?, ?, ?) " +
            "ON CONFLICT(slug) DO UPDATE SET name = excluded.name, currency = excluded.currency, " +
            "dial_code = excluded.dial_code, pack_json = excluded.pack_json, updated_at = excluded.updated_at"
        ).bind(
          slug,
          String(pack.name || "").slice(0, 80),
          String(pack.currency || "").slice(0, 8),
          String(pack.country_code || pack.dial_code || "").slice(0, 12),
          JSON.stringify(pack),
          nowIso()
        )
      );
    }
    if (!statements.length) {
      return json({ ok: false, error: "no pack had a slug" }, 400);
    }
    await env.DB.batch(statements);
    await cacheDelete(new Request("https://rentascout.internal/packs/all", { method: "GET" }));
    return json({ ok: true, packs: statements.length, zones });
  }
  if (action === "broadcast") {
    const sent = await notifyDiscord(env, String(payload.message || ""));
    return json({ ok: sent, notified: sent });
  }
  if (action === "devices/kick") {
    const deviceHash = String(payload.device_hash || payload.device_id || "").trim();
    if (!deviceHash) return json({ ok: false, code: "INVALID_INPUT", message: "device_hash or device_id required" }, 400);
    const result = await env.DB.prepare("UPDATE devices SET revoked_at = ? WHERE device_hash = ? OR device_id = ?").bind(nowIso(), deviceHash, deviceHash).run();
    return json({ ok: true, revoked: intOrZero(result.meta && result.meta.changes) });
  }
  if (action === "users/rotate") {
    const email = String(payload.email || "").trim().toLowerCase();
    const user = email ? await findUser(env, email) : null;
    if (!user) return json({ ok: false, code: "NOT_FOUND", message: "user not found" }, 404);
    await env.DB.prepare("UPDATE users SET token_version = token_version + 1 WHERE id = ?").bind(user.id).run();
    return json({ ok: true, email, token_version: intOrZero(user.token_version) + 1 });
  }
  if (action === "upgrades/resolve") {
    const id = intOrZero(payload.id);
    const decision = String(payload.decision || payload.status || "APPROVED").toUpperCase();
    const req = await env.DB.prepare("SELECT * FROM upgrade_requests WHERE id = ?").bind(id).first();
    if (!req) return json({ ok: false, code: "NOT_FOUND", message: "request not found" }, 404);
    if (decision === "APPROVED") {
      const plan = normalPlan(req.requested_plan || req.plan || "PRO");
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET plan = ? WHERE id = ?").bind(plan, req.user_id),
        env.DB.prepare("UPDATE upgrade_requests SET status = 'APPROVED', reviewed_at = ? WHERE id = ?").bind(nowIso(), id),
      ]);
      return json({ ok: true, id, status: "APPROVED", plan });
    }
    await env.DB.prepare("UPDATE upgrade_requests SET status = 'REJECTED', reviewed_at = ? WHERE id = ?").bind(nowIso(), id).run();
    return json({ ok: true, id, status: "REJECTED" });
  }
  if (action === "qa/cleanup") {
    const like = "qa_%@rentagone.test";
    const results = await env.DB.batch([
      env.DB.prepare("DELETE FROM leads WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?)").bind(like),
      env.DB.prepare("DELETE FROM dnc_list WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?)").bind(like),
      env.DB.prepare("DELETE FROM devices WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?)").bind(like),
      env.DB.prepare("DELETE FROM auth_tokens WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?)").bind(like),
      env.DB.prepare("DELETE FROM branches WHERE owner_user_id IN (SELECT id FROM users WHERE email LIKE ?) OR name LIKE 'QA %'").bind(like),
      env.DB.prepare("DELETE FROM users WHERE email LIKE ?").bind(like),
    ]);
    const removed = results.reduce((sum, r) => sum + intOrZero(r.meta && r.meta.changes), 0);
    return json({ ok: true, removed });
  }
  return json({ ok: false, error: "unknown admin action" }, 404);
}

// ---------------------------------------------------------------- installer

function installerScript(env) {
  const base = String(env.DOWNLOAD_BASE || "https://github.com/RENTAGONE/rentascout-releases/releases/latest/download").replace(/\/$/, "");
  return `#!/usr/bin/env sh
# RentaScout by RENTAGONE v7.1 installer
# Detects the OS and CPU, downloads the signed Nuitka binary, and registers
# the global commands rentagone and rg. No Python is required on the target.
set -eu

VERSION="\${RENTASCOUT_VERSION:-7.1.2}"
BASE="${base}"
BIN_DIR="\${RENTASCOUT_BIN_DIR:-$HOME/.local/bin}"
mkdir -p "$BIN_DIR"

os="$(uname -s)"
arch="$(uname -m)"
asset=""
case "$os" in
  Darwin)
    asset="rentascout-macos-\${arch}.bin"
    ;;
  Linux)
    case "$arch" in
      aarch64|arm64) asset="rentascout-linux-arm64.bin" ;;
      x86_64|amd64) asset="rentascout-linux-x64.bin" ;;
      *) echo "Unsupported Linux architecture: $arch" >&2; exit 1 ;;
    esac
    ;;
  *)
    echo "Use install.ps1 on Windows." >&2
    exit 1
    ;;
esac

url="$BASE/$asset"
echo "Downloading $url"
if command -v curl >/dev/null 2>&1; then
  curl -fL --retry 3 -o "$BIN_DIR/rentagone" "$url"
else
  wget -O "$BIN_DIR/rentagone" "$url"
fi
chmod +x "$BIN_DIR/rentagone"
ln -sf "$BIN_DIR/rentagone" "$BIN_DIR/rg"

case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "Add this to your shell profile: export PATH=\\"$BIN_DIR:\\$PATH\\"" ;;
esac

echo "Installed. Run: rentagone --doctor"
echo "Short command: rg --version"
`;
}

function installerPs1(env) {
  const base = String(env.DOWNLOAD_BASE || "https://github.com/RENTAGONE/rentascout-releases/releases/latest/download").replace(/\/$/, "");
  return `# RentaScout by RENTAGONE v7.1 installer for Windows
# Downloads the Nuitka binary and registers the global commands rentagone and rg.
$ErrorActionPreference = "Stop"
$Base = "${base}"
$BinDir = Join-Path $env:LOCALAPPDATA "RentaScout"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
$Asset = "rentascout-windows-x64.exe"
$Target = Join-Path $BinDir "rentagone.exe"
Write-Host "Downloading $Base/$Asset"
Invoke-WebRequest -Uri "$Base/$Asset" -OutFile $Target -UseBasicParsing
Copy-Item $Target (Join-Path $BinDir "rg.exe") -Force
$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($UserPath -notlike "*$BinDir*") {
  [Environment]::SetEnvironmentVariable("Path", $UserPath + ";" + $BinDir, "User")
}
Write-Host "Installed to $BinDir"
Write-Host "Open a new terminal and run: rentagone --doctor"
`;
}

// ---------------------------------------------------------------- multi-channel country router

// Country priority defaults. Never assume WhatsApp for every market.
const CHANNEL_DEFAULTS = {
  PH: ["messenger", "viber", "whatsapp", "call", "email"],
  BD: ["whatsapp", "messenger", "call", "email"],
  IN: ["whatsapp", "messenger", "call", "email"],
  AE: ["whatsapp", "messenger", "call", "email"],
  GB: ["whatsapp", "messenger", "call", "email"],
  SG: ["whatsapp", "messenger", "call", "email"],
  BR: ["whatsapp", "messenger", "call", "email"],
  US: ["sms", "email", "call", "messenger"],
  CA: ["sms", "email", "call", "messenger"],
  AU: ["sms", "email", "call", "messenger"],
  JP: ["line", "email", "call"],
  TH: ["line", "email", "call"],
  TW: ["line", "email", "call"],
  VN: ["zalo", "messenger", "call"],
};

const COUNTRY_NAME_TO_CODE = {
  philippines: "PH", bangladesh: "BD", india: "IN", "united arab emirates": "AE", uae: "AE",
  "united kingdom": "GB", uk: "GB", singapore: "SG", brazil: "BR", "united states": "US",
  usa: "US", canada: "CA", australia: "AU", japan: "JP", thailand: "TH", taiwan: "TW", vietnam: "VN",
};

function channelsForCountry(country) {
  const raw = String(country || "").trim();
  let code = raw.toUpperCase();
  if (code.length > 2) {
    code = COUNTRY_NAME_TO_CODE[raw.toLowerCase()] || code.slice(0, 2);
  }
  return (CHANNEL_DEFAULTS[code] || ["whatsapp", "email", "call"]).slice();
}

function normalizedDomain(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "";
  let host = raw.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].split("?")[0];
  host = host.replace(/:\d+$/, "");
  return host;
}

// Extract only verified channel links from audited HTML, in priority order.
const CHANNEL_LINK_PATTERNS = [
  ["whatsapp", /https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/[^"'<>\s]*/i],
  ["messenger", /https?:\/\/m\.me\/[^"'<>\s]*/i],
  ["viber", /viber:\/\/[^"'<>\s]*/i],
  ["line", /https?:\/\/line\.me\/[^"'<>\s]*/i],
  ["zalo", /https?:\/\/zalo\.me\/[^"'<>\s]*/i],
  ["email", /mailto:[^"'<>\s]+/i],
  ["call", /tel:[^"'<>\s]+/i],
  ["instagram", /https?:\/\/(?:www\.)?instagram\.com\/[^"'<>\s]*/i],
];

function extractChannelLinks(html) {
  const found = {};
  const source = String(html || "");
  for (const [channel, pattern] of CHANNEL_LINK_PATTERNS) {
    const match = source.match(pattern);
    if (match) found[channel] = match[0];
  }
  return found;
}

// ---------------------------------------------------------------- session helper

async function sessionUser(env, request) {
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/rs_session=([^;]+)/);
  const token = match ? match[1] : "";
  const email = String(new URL(request.url).searchParams.get("email") || "").trim().toLowerCase();
  if (!token || !email) return null;
  const user = await findUser(env, email);
  if (!user || String(user.status || "active") !== "active") return null;
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  const tokenVersion = intOrZero(user.token_version) || 1;
  const expected = await hmacHex(secret, user.id + ":" + tokenVersion);
  if (!constantEqual(expected, token)) return null;
  return user;
}

function isManager(user) {
  const plan = normalPlan(user && user.plan);
  return plan === "OWNER" || plan === "AGENCY" || String((user && user.role) || "") === "owner";
}

// ---------------------------------------------------------------- branches

async function handleBranchMint(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (!isManager(user)) return json({ ok: false, code: "TIER_LOCKED", message: "branch minting requires OWNER or AGENCY" }, 403);
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const name = String(payload.name || "").trim().slice(0, 80);
  if (!name) return json({ ok: false, code: "INVALID_INPUT", message: "name is required" }, 400);
  const channels = safeList(payload.default_channels).length ? safeList(payload.default_channels) : channelsForCountry(payload.region_code || "");
  const split = Math.max(0, Math.min(100, parseFloat(payload.commission_split_pct) || 0));
  await env.DB.prepare(
    "INSERT INTO branches (owner_user_id, name, region_code, default_channels_json, monthly_lead_cap, branding_name, branding_contact, booking_url, commission_split_pct, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)"
  ).bind(
    user.id, name, String(payload.region_code || "").slice(0, 12),
    JSON.stringify(channels), intOrZero(payload.monthly_lead_cap),
    String(payload.branding_name || "").slice(0, 80), String(payload.branding_contact || "").slice(0, 120),
    String(payload.booking_url || "").slice(0, 300), split, nowIso()
  ).run();
  const branch = await env.DB.prepare("SELECT * FROM branches WHERE owner_user_id = ? ORDER BY id DESC LIMIT 1").bind(user.id).first();
  return json({ ok: true, branch_id: branch.id, branch: { id: branch.id, name: branch.name, region_code: branch.region_code, default_channels: JSON.parse(branch.default_channels_json || "[]"), commission_split_pct: branch.commission_split_pct, status: branch.status } });
}

async function handleBranchMembers(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (!isManager(user)) return json({ ok: false, code: "TIER_LOCKED", message: "member minting requires OWNER or AGENCY" }, 403);
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const branchId = intOrZero(payload.branch_id);
  const branch = await env.DB.prepare("SELECT * FROM branches WHERE id = ?").bind(branchId).first();
  if (!branch) return json({ ok: false, code: "BRANCH_FORBIDDEN", message: "branch not found" }, 404);
  if (normalPlan(user.plan) !== "OWNER" && intOrZero(branch.owner_user_id) !== user.id) {
    return json({ ok: false, code: "BRANCH_FORBIDDEN", message: "branch is not yours" }, 403);
  }
  const email = String(payload.email || "").trim().toLowerCase();
  const role = String(payload.role || "rep").trim();
  if (!email) return json({ ok: false, code: "INVALID_INPUT", message: "email is required" }, 400);
  if (!["branch_lead", "rep"].includes(role)) return json({ ok: false, code: "INVALID_INPUT", message: "role must be branch_lead or rep" }, 400);
  let member = await findUser(env, email);
  if (!member) {
    await env.DB.prepare(
      "INSERT INTO users (email, name, plan, role, branch_id, max_devices, token_version, status, created_at) VALUES (?, '', 'FREE', ?, ?, 2, 1, 'active', ?)"
    ).bind(email, role, branchId, nowIso()).run();
    member = await findUser(env, email);
  } else {
    await env.DB.prepare("UPDATE users SET role = ?, branch_id = ?, status = 'active' WHERE id = ?").bind(role, branchId, member.id).run();
    member = await findUser(env, email);
  }
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  const magicToken = randomHex(24);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO auth_tokens (user_id, email, code_hash, magic_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(member.id, email, await sha256Hex(otp), await sha256Hex(magicToken), expiresAt, nowIso()).run();
  const origin = String(env.PUBLIC_ORIGIN || "https://rentascout-cloud.rentagone-social.workers.dev").replace(/\/$/, "");
  return json({ ok: true, email, role, branch_id: branchId, otp_code: otp, magic_url: origin + "/workspace?magic=" + magicToken, expires_at: expiresAt });
}

async function handleBranchSummary(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (!isManager(user)) return json({ ok: false, code: "TIER_LOCKED", message: "summary requires OWNER or AGENCY" }, 403);
  const scope = normalPlan(user.plan) === "OWNER" ? "" : " AND owner_user_id = ?";
  const binds = normalPlan(user.plan) === "OWNER" ? [] : [user.id];
  const branches = (await env.DB.prepare("SELECT * FROM branches WHERE status = 'active'" + scope).bind(...binds).all()).results || [];
  const summary = [];
  for (const branch of branches) {
    const stats = await env.DB.prepare(
      "SELECT COUNT(*) AS leads, SUM(CASE WHEN pipeline_status = 'Pitched' THEN 1 ELSE 0 END) AS pitched, SUM(CASE WHEN pipeline_status = 'Closed' THEN deal_value ELSE 0 END) AS closed FROM leads WHERE branch_id = ?"
    ).bind(branch.id).first();
    const closedValue = parseFloat(stats && stats.closed) || 0;
    const splitPct = parseFloat(branch.commission_split_pct) || 0;
    summary.push({
      branch_id: branch.id,
      name: branch.name,
      region_code: branch.region_code,
      leads: intOrZero(stats && stats.leads),
      pitched: intOrZero(stats && stats.pitched),
      closed_value: closedValue,
      split_payout: Math.round(closedValue * (splitPct / 100) * 100) / 100,
      commission_split_pct: splitPct,
    });
  }
  return json({ ok: true, branches: summary });
}

// ---------------------------------------------------------------- DNC

async function handleDncAdd(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const domain = normalizedDomain(payload.domain || payload.website || "");
  const phone = String(payload.phone || "").replace(/\D/g, "");
  if (!domain && !phone) return json({ ok: false, code: "INVALID_INPUT", message: "domain or phone is required" }, 400);
  const branchId = payload.branch_id != null ? intOrZero(payload.branch_id) : (intOrZero(user.branch_id) || null);
  await env.DB.prepare(
    "INSERT INTO dnc_list (user_id, branch_id, normalized_domain, phone, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(user.id, branchId, domain, phone, String(payload.reason || "").slice(0, 200), nowIso()).run();
  return json({ ok: true, domain, phone });
}

async function handleDncList(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  const rows = await env.DB.prepare("SELECT id, normalized_domain, phone, reason, created_at FROM dnc_list WHERE user_id = ? ORDER BY created_at DESC LIMIT 200").bind(user.id).all();
  return json({ ok: true, entries: rows.results || [] });
}

// ---------------------------------------------------------------- bulk + pitch

async function handleLeadsBulk(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const ids = safeList(payload.ids).map((id) => intOrZero(id)).filter((id) => id > 0);
  const status = String(payload.status || "").trim();
  const validStatuses = ["New", "Pitched", "Replied", "Demo Sent", "Closed", "Dropped"];
  const statements = [];
  if (ids.length && validStatuses.includes(status)) {
    for (const id of ids.slice(0, 100)) {
      statements.push(
        env.DB.prepare("UPDATE leads SET pipeline_status = ?, pitched_at = CASE WHEN ? = 'Pitched' THEN ? ELSE pitched_at END WHERE id = ? AND user_id = ?")
          .bind(status, status, nowIso(), id, user.id)
      );
    }
  }
  const suppress = safeList(payload.suppress);
  for (const entry of suppress.slice(0, 100)) {
    const domain = normalizedDomain(entry && (entry.domain || entry.website) || "");
    const phone = String((entry && entry.phone) || "").replace(/\D/g, "");
    if (!domain && !phone) continue;
    statements.push(
      env.DB.prepare("INSERT INTO dnc_list (user_id, branch_id, normalized_domain, phone, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(user.id, intOrZero(user.branch_id) || null, domain, phone, "bulk", nowIso())
    );
  }
  if (statements.length) await env.DB.batch(statements);
  return json({ ok: true, updated: ids.length, suppressed: suppress.length });
}

function compilePitch(lead, brand) {
  const flags = safeList(lead.defect_flags);
  const name = String(lead.business_name || lead.name || "your business");
  const channel = String(lead.primary_channel || "email");
  const zone = String(lead.zone || "your area");
  const appBrand = String(brand || "RentaSweep").trim() || "RentaSweep";
  const top = flags.slice(0, 3).map((f) => String(f.label || f.code || f)).join(", ");
  const defectText = top || "a few conversion gaps";
  return {
    primary_channel: channel,
    footer: "Audited with " + appBrand + ". Reply STOP to opt out.",
    english: "Hi " + name + ", I audited your site in " + zone + " and found " + defectText + ". I can fix these and recover the leads you are losing. Open to a 10 minute call?",
    banglish: "Assalamu alaikum " + name + ", ami apnar " + zone + " er site ta audit korechi. " + defectText + " paoa gese. Eta fix kore lead barano jay. 10 minute kotha bolbo?",
    taglish: "Hi " + name + ", na-audit ko ang site ninyo sa " + zone + " at may nakita akong " + defectText + ". Kaya kong ayusin ito para dumami ang leads. Pwede tayong mag-usap ng 10 minuto?",
  };
}

async function handleLeadsPitch(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  let lead = null;
  if (payload.id) {
    lead = await env.DB.prepare("SELECT * FROM leads WHERE id = ? AND user_id = ?").bind(intOrZero(payload.id), user.id).first();
  }
  if (!lead && payload.business_name) lead = payload;
  if (!lead) return json({ ok: false, code: "NOT_FOUND", message: "lead not found" }, 404);
  let flags = [];
  try { flags = JSON.parse(lead.defect_flags_json || lead.defect_flags || "[]"); } catch (e) { flags = []; }
  const pitch = compilePitch({ ...lead, defect_flags: flags, primary_channel: lead.primary_channel || "email" }, brandName(env));
  const lang = String(payload.language || "english").toLowerCase();
  const body = pitch[lang] || pitch.english;
  const day3 = "Following up on my audit of " + String(lead.business_name || "your site") + ": " + (flags.slice(0, 2).map((f) => f.label || f.code || f).join(", ") || "the defects") + " are still live. Want the fix list?";
  return json({
    ok: true,
    primary_channel: pitch.primary_channel,
    initial_pitch: body,
    footer: pitch.footer,
    day3_followup: day3,
    cold_email: "Subject: A quick audit of " + String(lead.business_name || "your site") + "\n\n" + body + "\n\n" + pitch.footer,
  });
}

// ---------------------------------------------------------------- agency profile

async function handleAgencyProfile(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const plan = normalPlan(user.plan);
  const agencyName = String(payload.agency_name || user.agency_name || "").slice(0, 80);
  const agencyContact = String(payload.agency_contact || user.agency_contact || "").slice(0, 120);
  const bookingUrl = String(payload.booking_url || user.booking_url || "").slice(0, 300);
  let webhookUrl = String(user.webhook_url || "");
  let apiKey = "";
  if (plan === "AGENCY" || plan === "OWNER") {
    if (payload.webhook_url !== undefined) webhookUrl = String(payload.webhook_url || "").slice(0, 300);
    if (payload.rotate_api_key) {
      apiKey = "rk_" + randomHex(16);
      await env.DB.prepare("UPDATE users SET api_key_hash = ? WHERE id = ?").bind(await sha256Hex(apiKey), user.id).run();
    }
  }
  await env.DB.prepare("UPDATE users SET agency_name = ?, agency_contact = ?, booking_url = ?, webhook_url = ? WHERE id = ?")
    .bind(agencyName, agencyContact, bookingUrl, webhookUrl, user.id).run();
  return json({ ok: true, agency_name: agencyName, agency_contact: agencyContact, booking_url: bookingUrl, webhook_url: webhookUrl, api_key: apiKey || undefined });
}

// ---------------------------------------------------------------- proof card

const PROOF_CSS = "body{margin:0;background:#0A0A0B;color:#FAFAFA;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}.card{max-width:640px;margin:48px auto;padding:32px;background:#131316;border:1px solid #26262B;border-radius:16px}.k{color:#8E8E98;font-size:12px;text-transform:uppercase;letter-spacing:.08em}.v{font-size:18px;font-weight:600;margin-top:4px}.score{font-size:48px;font-weight:700;color:#FF4F00}.w{color:#8E8E98;font-size:12px;margin-top:24px}.tag{display:inline-block;margin:4px 6px 0 0;padding:3px 9px;border-radius:999px;border:1px solid #26262B;color:#10B981;font-size:12px}";

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function handleProofCard(env, ctx, request, proofId) {
  const brand = brandName(env);
  const userAgent = String(request.headers.get("user-agent") || "");
  // View telemetry is fire and forget: increment off the response path, ignore
  // bot and HEAD traffic, and never let a write failure break the card.
  if (request.method === "GET" && !BOT_USER_AGENT.test(userAgent) && ctx && ctx.waitUntil) {
    ctx.waitUntil(
      env.DB.prepare("UPDATE leads SET proof_views = COALESCE(proof_views, 0) + 1, last_viewed_at = ? WHERE proof_id = ?")
        .bind(nowIso(), proofId)
        .run()
        .catch(() => {})
    );
  }
  const cacheKey = new Request("https://rentascout.internal/proof/" + encodeURIComponent(brand) + "/" + encodeURIComponent(proofId), { method: "GET" });
  const cached = await cacheMatch(cacheKey);
  if (cached) return cached;
  const lead = await env.DB.prepare("SELECT * FROM leads WHERE proof_id = ?").bind(proofId).first();
  if (!lead) {
    const notFound = new Response("<html><body style='background:#0A0A0B;color:#FAFAFA;font-family:system-ui;text-align:center;padding-top:120px'>Proof card not found on " + escapeHtml(brand) + "</body></html>", { status: 404, headers: { "content-type": "text/html; charset=utf-8", "x-app-brand": brand } });
    return notFound;
  }
  const owner = await env.DB.prepare("SELECT plan, agency_name, status FROM users WHERE id = ?").bind(lead.user_id).first();
  const plan = normalPlan(owner && owner.plan);
  const suspended = String((owner && owner.status) || "active") !== "active";
  let flags = [];
  try { flags = JSON.parse(lead.defect_flags_json || "[]"); } catch (e) { flags = []; }
  const whiteLabel = plan === "PRO" || plan === "AGENCY" || plan === "OWNER" || Boolean(lead.branch_id);
  const watermark = whiteLabel ? escapeHtml((owner && owner.agency_name) || brand + " report") : "Audited with " + escapeHtml(brand);
  const tags = flags.slice(0, 6).map((f) => "<span class='tag'>" + escapeHtml(f.label || f.code || f) + "</span>").join("");
  const notice = suspended ? "<p class='w'>This report is unavailable while the account is suspended.</p>" : "";
  const html = "<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>" + escapeHtml(lead.business_name || "Audit") + " - " + escapeHtml(brand) + " Proof</title><style>" + PROOF_CSS + "</style></head><body><div class='card'><div class='k'>Website friction audit</div><div class='v'>" + escapeHtml(lead.business_name || "Business") + "</div><div class='k' style='margin-top:24px'>Friction score</div><div class='score'>" + intOrZero(lead.friction_score) + "<span style='font-size:18px;color:#8E8E98'>/100</span></div>" + (tags ? "<div style='margin-top:16px'>" + tags + "</div>" : "") + notice + "<div class='w'>" + watermark + "</div></div></body></html>";
  const response = new Response(html, { status: suspended ? 403 : 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60", "x-app-brand": brand } });
  if (ctx && ctx.waitUntil && !suspended) {
    ctx.waitUntil(cachePut(cacheKey, response.clone()));
  }
  return response;
}

// ---------------------------------------------------------------- upgrades

async function handleUpgradeRequest(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const email = String(payload.email || "").trim().toLowerCase();
  const user = email ? await findUser(env, email) : await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "account not found" }, 404);
  const plan = normalPlan(payload.plan || payload.requested_plan || "PRO");
  if (String(env.PAYMENTS_ENABLED || "false") === "true") {
    return json({ ok: false, code: "TIER_LOCKED", message: "payments are enabled, use checkout" }, 400);
  }
  await env.DB.prepare(
    "INSERT INTO upgrade_requests (user_id, email, plan, requested_plan, contact_handle, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)"
  ).bind(user.id, user.email, plan, plan, String(payload.contact_handle || "").slice(0, 120), String(payload.note || "").slice(0, 500), nowIso()).run();
  return json({ ok: true, status: "PENDING" });
}

// ---------------------------------------------------------------- router

const rateLimitBuckets = new Map();

function rateLimit(ip, key, limit, windowMs) {
  const now = Date.now();
  const bucketKey = ip + ":" + key;
  const entry = rateLimitBuckets.get(bucketKey) || { count: 0, at: now };
  if (now - entry.at > windowMs) {
    entry.count = 0;
    entry.at = now;
  }
  entry.count += 1;
  rateLimitBuckets.set(bucketKey, entry);
  return entry.count <= limit;
}

import { indexHtml, workspaceHtml, hqHtml, notFoundHtml } from "./html_assets.js";

async function handleApi(env, ctx, request) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === "GET" && path === "/api/health") {
    return json({ ok: true, service: "rentascout", version: String(env.LATEST_VERSION || "7.1.2") });
  }
  if (request.method === "POST" && (path === "/api/session" || path === "/")) {
    let copy;
    try {
      copy = request.clone();
    } catch (err) {
      copy = request;
    }
    let body = {};
    try {
      body = await copy.json();
    } catch (err) {
      return json({ ok: false, error: "invalid json" }, 400);
    }
    const action = String(body.action || "session").trim().toLowerCase();
    if (action === "session" || path === "/api/session") {
      return handleSession(env, ctx, new Request(request.url, { method: "POST", body: JSON.stringify(body), headers: request.headers }));
    }
    if (action === "billing") {
      return json({ ok: true, billing_config: billingConfig(env, "FREE") });
    }
    if (action === "register" || action === "status") {
      const user = await findUser(env, body.email, body.license);
      if (!user) {
        return json({ ok: false, error: "user not found" }, 404);
      }
      return json({
        ok: true,
        account: {
          email: user.email,
          name: user.name || "",
          plan: normalPlan(user.plan),
          license_key: user.license_key || "",
          referral_code: user.referral_code || "",
        },
      });
    }
    if (action === "consume_quota") {
      const user = await findUser(env, body.email, body.license_key);
      if (!user) return json({ ok: false, error: "user not found" }, 404);
      const plan = normalPlan(user.plan);
      const usage = await bumpUsage(env, user, plan, intOrZero(body.leads_used));
      const quota = quotaFor(plan, { ...user, ...usage });
      return json({
        ok: true,
        leads_used: usage.daily_used,
        sweeps_today: 0,
        bound_devices: MAX_DEVICES,
        quota: { limit: quota.limit, remaining: quota.remaining },
      });
    }
    if (action === "submit_payment") {
      return handlePaymentSubmit(env, request);
    }
    return json({ ok: false, error: "unknown action" }, 404);
  }
  if (request.method === "POST" && path === "/api/score-and-filter") {
    return handleScoreAndFilter(env, ctx, request);
  }
  if (request.method === "POST" && path === "/api/leads/sync") {
    try {
      return await handleLeadsSync(env, ctx, request);
    } catch (e) {
      return json({ ok: false, code: "INTERNAL", message: "lead sync failed, retry shortly" }, 500);
    }
  }
  if (request.method === "POST" && path === "/api/leads/bulk") {
    return handleLeadsBulk(env, request);
  }
  if (request.method === "POST" && path === "/api/leads/pitch") {
    return handleLeadsPitch(env, request);
  }
  if (request.method === "GET" && path === "/api/leads") {
    return handleLeadsList(env, request);
  }
  if (request.method === "POST" && path === "/api/branches/mint") {
    return handleBranchMint(env, request);
  }
  if (request.method === "POST" && path === "/api/branches/members") {
    return handleBranchMembers(env, request);
  }
  if (request.method === "GET" && path === "/api/branches/summary") {
    return handleBranchSummary(env, request);
  }
  if (request.method === "POST" && path === "/api/dnc") {
    return handleDncAdd(env, request);
  }
  if (request.method === "GET" && path === "/api/dnc") {
    return handleDncList(env, request);
  }
  if (request.method === "POST" && path === "/api/agency/profile") {
    return handleAgencyProfile(env, request);
  }
  if (request.method === "POST" && (path === "/api/upgrades/request" || path === "/api/upgrade-requests")) {
    return handleUpgradeRequest(env, request);
  }
  if (request.method === "POST" && path === "/api/leads/status") {
    let payload = {};
    try { payload = await request.json(); } catch (e) { payload = {}; }
    const email = String(payload.email || "").trim().toLowerCase();
    const user = email ? await findUser(env, email) : null;
    if (!user) return json({ ok: false, error: "session not found" }, 403);
    const placeHash = String(payload.place_hash || "").trim();
    const proofId = String(payload.proof_id || "").trim();
    const status = String(payload.status || "").trim();
    const note = String(payload.note || "").trim().slice(0, 500);
    const dealValue = parseFloat(payload.deal_value) || 0;
    const dealCurrency = String(payload.deal_currency || "").slice(0, 8);
    const validStatuses = ["New", "Pitched", "Replied", "Demo Sent", "Closed", "Dropped"];
    if (!validStatuses.includes(status)) return json({ ok: false, code: "INVALID_INPUT", error: "invalid status" }, 400);
    const conditions = ["user_id = ?"];
    const binds = [user.id];
    if (placeHash) { conditions.push("place_hash = ?"); binds.push(placeHash); }
    else if (proofId) { conditions.push("proof_id = ?"); binds.push(proofId); }
    else if (payload.id) { conditions.push("id = ?"); binds.push(intOrZero(payload.id)); }
    else return json({ ok: false, code: "INVALID_INPUT", error: "place_hash, proof_id or id required" }, 400);
    const clearsFollowup = status === "Replied" || status === "Demo Sent" || status === "Closed";
    await env.DB.prepare(
      "UPDATE leads SET pipeline_status = ?, notes = ?, deal_value = ?, deal_currency = ?, " +
        "pitched_at = CASE WHEN ? = 'Pitched' THEN ? ELSE pitched_at END WHERE " + conditions.join(" AND ")
    ).bind(status, note, dealValue, dealCurrency, status, nowIso(), ...binds).run();
    return json({ ok: true, status, note, deal_value: dealValue, deal_currency: dealCurrency, followup_cleared: clearsFollowup });
  }
  if (request.method === "GET" && path === "/api/sandbox") {
    return handleSandbox(env, request);
  }
  // Auth routes
  if (request.method === "POST" && path === "/api/auth/verify") {
    return handleAuthVerify(env, request);
  }
  if (request.method === "POST" && path === "/api/auth/logout") {
    return handleAuthLogout(env, request);
  }
  if (request.method === "GET" && path === "/api/auth/me") {
    return handleAuthMe(env, request);
  }
  if (request.method === "POST" && path === "/api/auth/device/start") {
    return handleDeviceStart(env, request);
  }
  if (request.method === "POST" && path === "/api/auth/device/approve") {
    return handleDeviceApprove(env, request);
  }
  if (request.method === "POST" && path === "/api/auth/device/poll") {
    return handleDevicePoll(env, request);
  }
  if (request.method === "POST" && path === "/api/payments/submit") {
    return handlePaymentSubmit(env, request);
  }
  if (request.method === "POST" && path === "/api/webhooks/lemonsqueezy") {
    return handleLemonWebhook(env, request);
  }
  if (path.startsWith("/api/admin/")) {
    const action = path.replace("/api/admin/", "");
    return handleAdmin(env, request, action);
  }
  if (path === "/api/admin") {
    return handleAdmin(env, request, "overview");
  }
  return json({ ok: false, error: "not found" }, 404);
}

// Test surface. Offline tests import this object directly, with no bindings.
export const __test = {
  scoreLead,
  redactLead,
  teaserFor,
  frictionScore,
  defectList,
  followerBucket,
  capabilityTier,
  canonical,
  hmacHex,
  unsignedBody,
  unsignedQuery,
  verifyQuerySignature,
  canaryCoords,
  quotaFor,
  normalPlan,
  channelsForCountry,
  normalizedDomain,
  extractChannelLinks,
  compilePitch,
};

// Isolate-level boot flag: migrations run once per cold start, never per request.
let schemaBooted = false;

const SCHEMA_STATEMENTS = [
  "CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT, plan TEXT NOT NULL DEFAULT 'FREE', role TEXT NOT NULL DEFAULT 'member', branch_id INTEGER, max_devices INTEGER NOT NULL DEFAULT 2, token_version INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'active', agency_name TEXT DEFAULT '', agency_contact TEXT DEFAULT '', booking_url TEXT DEFAULT '', api_key_hash TEXT, webhook_url TEXT DEFAULT '', license_key TEXT UNIQUE, allowed_countries TEXT DEFAULT '', daily_used INTEGER NOT NULL DEFAULT 0, daily_reset_at TEXT, monthly_used INTEGER NOT NULL DEFAULT 0, monthly_reset_at TEXT, god_tier_used INTEGER NOT NULL DEFAULT 0, referral_code TEXT UNIQUE, referred_by TEXT, disabled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS branches (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_user_id INTEGER NOT NULL, name TEXT NOT NULL, region_code TEXT DEFAULT '', default_channels_json TEXT DEFAULT '[]', monthly_lead_cap INTEGER NOT NULL DEFAULT 0, branding_name TEXT DEFAULT '', branding_contact TEXT DEFAULT '', booking_url TEXT DEFAULT '', commission_split_pct REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS devices (id INTEGER PRIMARY KEY AUTOINCREMENT, device_hash TEXT UNIQUE, device_id TEXT, user_id INTEGER NOT NULL, device_name TEXT, trial_claimed INTEGER NOT NULL DEFAULT 0, last_seen_at TEXT NOT NULL, revoked_at TEXT)",
  "CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, branch_id INTEGER, place_hash TEXT NOT NULL, proof_id TEXT, business_name TEXT, niche TEXT, country TEXT, zone TEXT, track TEXT, is_god_tier INTEGER NOT NULL DEFAULT 0, website TEXT, normalized_domain TEXT, phone TEXT, primary_channel TEXT DEFAULT 'none', channels_json TEXT DEFAULT '[]', email TEXT, social_url TEXT, rating REAL DEFAULT 0, reviews_count INTEGER DEFAULT 0, friction_score INTEGER DEFAULT 0, defect_flags_json TEXT DEFAULT '[]', score_breakdown_json TEXT DEFAULT '{}', ttfb_ms INTEGER DEFAULT 0, pipeline_status TEXT DEFAULT 'New', deal_value REAL DEFAULT 0, deal_currency TEXT DEFAULT '', pitched_at TEXT, notes TEXT, first_seen_at TEXT, last_audited_at TEXT, score_delta INTEGER DEFAULT 0, tier TEXT, capability_tier TEXT, leak_summary TEXT, status TEXT DEFAULT 'LOCKED', payload_json TEXT, proof_views INTEGER NOT NULL DEFAULT 0, last_viewed_at TEXT, synced_at TEXT NOT NULL, UNIQUE (user_id, place_hash))",
  "CREATE TABLE IF NOT EXISTS dnc_list (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, branch_id INTEGER, normalized_domain TEXT, phone TEXT, reason TEXT, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, branch_id INTEGER, job_type TEXT NOT NULL, payload_json TEXT, status TEXT NOT NULL DEFAULT 'queued', result_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS country_packs (slug TEXT PRIMARY KEY, name TEXT, currency TEXT, dial_code TEXT, pack_json TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, provider TEXT NOT NULL, trx_id TEXT NOT NULL, amount TEXT, plan_requested TEXT, status TEXT NOT NULL DEFAULT 'PENDING', created_at TEXT NOT NULL, reviewed_at TEXT, note TEXT)",
  "CREATE TABLE IF NOT EXISTS sessions (nonce TEXT PRIMARY KEY, user_id INTEGER, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, kind TEXT, detail TEXT, actor TEXT, action TEXT, meta_json TEXT, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT)",
  "CREATE TABLE IF NOT EXISTS auth_tokens (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, email TEXT, code_hash TEXT NOT NULL, magic_hash TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS device_codes (device_code TEXT PRIMARY KEY, code TEXT, user_code TEXT NOT NULL, device_id TEXT NOT NULL, device_name TEXT, user_id INTEGER, approved_user_id INTEGER, approved_at TEXT, status TEXT NOT NULL DEFAULT 'pending', expires_at TEXT NOT NULL, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS upgrade_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, email TEXT, plan TEXT NOT NULL, requested_plan TEXT, contact_handle TEXT, note TEXT, status TEXT NOT NULL DEFAULT 'PENDING', created_at TEXT NOT NULL, reviewed_at TEXT)",
  "CREATE INDEX IF NOT EXISTS idx_leads_scope_domain ON leads(user_id, branch_id, normalized_domain)",
  "CREATE INDEX IF NOT EXISTS idx_leads_pipeline ON leads(user_id, branch_id, pipeline_status, pitched_at)",
  "CREATE INDEX IF NOT EXISTS idx_leads_territory ON leads(user_id, branch_id, country, zone)",
  "CREATE INDEX IF NOT EXISTS idx_leads_proof ON leads(proof_id)",
  "CREATE INDEX IF NOT EXISTS idx_leads_branch ON leads(branch_id)",
  "CREATE INDEX IF NOT EXISTS idx_dnc_scope ON dnc_list(user_id, branch_id, normalized_domain, phone)",
  "CREATE INDEX IF NOT EXISTS idx_branches_owner ON branches(owner_user_id, status)",
  "CREATE INDEX IF NOT EXISTS idx_branches_status ON branches(status)",
  "CREATE INDEX IF NOT EXISTS idx_users_branch ON users(branch_id)",
];

// Columns added after the first release. ALTERs are best effort: a fresh D1 gets
// them from CREATE TABLE, an older D1 upgrades in place, and a duplicate column
// error is expected and ignored.
const SCHEMA_ALTERS = [
  "ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'member'",
  "ALTER TABLE users ADD COLUMN branch_id INTEGER",
  "ALTER TABLE users ADD COLUMN agency_name TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN agency_contact TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN booking_url TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN api_key_hash TEXT",
  "ALTER TABLE users ADD COLUMN webhook_url TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN god_tier_used INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE leads ADD COLUMN branch_id INTEGER",
  "ALTER TABLE leads ADD COLUMN proof_id TEXT",
  "ALTER TABLE leads ADD COLUMN niche TEXT",
  "ALTER TABLE leads ADD COLUMN normalized_domain TEXT",
  "ALTER TABLE leads ADD COLUMN primary_channel TEXT DEFAULT 'none'",
  "ALTER TABLE leads ADD COLUMN channels_json TEXT DEFAULT '[]'",
  "ALTER TABLE leads ADD COLUMN social_url TEXT",
  "ALTER TABLE leads ADD COLUMN rating REAL DEFAULT 0",
  "ALTER TABLE leads ADD COLUMN reviews_count INTEGER DEFAULT 0",
  "ALTER TABLE leads ADD COLUMN is_god_tier INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE leads ADD COLUMN defect_flags_json TEXT DEFAULT '[]'",
  "ALTER TABLE leads ADD COLUMN score_breakdown_json TEXT DEFAULT '{}'",
  "ALTER TABLE leads ADD COLUMN proof_views INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE leads ADD COLUMN last_viewed_at TEXT",
  "ALTER TABLE leads ADD COLUMN ttfb_ms INTEGER DEFAULT 0",
  "ALTER TABLE leads ADD COLUMN website TEXT",
  "ALTER TABLE leads ADD COLUMN deal_value REAL DEFAULT 0",
  "ALTER TABLE leads ADD COLUMN deal_currency TEXT DEFAULT ''",
  "ALTER TABLE leads ADD COLUMN pitched_at TEXT",
  "ALTER TABLE leads ADD COLUMN first_seen_at TEXT",
  "ALTER TABLE leads ADD COLUMN last_audited_at TEXT",
  "ALTER TABLE leads ADD COLUMN score_delta INTEGER DEFAULT 0",
  "ALTER TABLE devices ADD COLUMN device_id TEXT",
  "ALTER TABLE devices ADD COLUMN revoked_at TEXT",
  "ALTER TABLE auth_tokens ADD COLUMN email TEXT",
  "ALTER TABLE device_codes ADD COLUMN code TEXT",
  "ALTER TABLE device_codes ADD COLUMN user_id INTEGER",
  "ALTER TABLE device_codes ADD COLUMN device_name TEXT",
  "ALTER TABLE device_codes ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'",
  "ALTER TABLE events ADD COLUMN actor TEXT",
  "ALTER TABLE events ADD COLUMN action TEXT",
  "ALTER TABLE events ADD COLUMN meta_json TEXT",
  "ALTER TABLE upgrade_requests ADD COLUMN email TEXT",
  "ALTER TABLE upgrade_requests ADD COLUMN requested_plan TEXT",
];

async function ensureSchema(env) {
  if (schemaBooted) return;
  for (const sql of SCHEMA_STATEMENTS) {
    try {
      await env.DB.prepare(sql).run();
    } catch (err) {
      // A concurrent isolate may have created it already; keep going.
    }
  }
  for (const sql of SCHEMA_ALTERS) {
    try {
      await env.DB.prepare(sql).run();
    } catch (err) {
      // Duplicate column on a current schema: expected.
    }
  }
  // Composite indexes reference columns added by ALTER on migrated tables, so
  // create them after the ALTER pass, not in the CREATE TABLE pass.
  const SCHEMA_INDEXES = [
    "CREATE INDEX IF NOT EXISTS idx_leads_scope_domain ON leads(user_id, branch_id, normalized_domain)",
    "CREATE INDEX IF NOT EXISTS idx_leads_pipeline ON leads(user_id, branch_id, pipeline_status, pitched_at)",
    "CREATE INDEX IF NOT EXISTS idx_leads_territory ON leads(user_id, branch_id, country, zone)",
    "CREATE INDEX IF NOT EXISTS idx_leads_proof ON leads(proof_id)",
    "CREATE INDEX IF NOT EXISTS idx_leads_branch ON leads(branch_id)",
    "CREATE INDEX IF NOT EXISTS idx_dnc_scope ON dnc_list(user_id, branch_id, normalized_domain, phone)",
    "CREATE INDEX IF NOT EXISTS idx_branches_status ON branches(status)",
    "CREATE INDEX IF NOT EXISTS idx_users_branch ON users(branch_id)",
  ];
  for (const sql of SCHEMA_INDEXES) {
    try {
      await env.DB.prepare(sql).run();
    } catch (err) {
      // An older D1 that never got the column: skip the index, keep serving.
    }
  }
  schemaBooted = true;
}

export default {
  async fetch(request, env, ctx) {
    await ensureSchema(env);
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return corsResponse(env, request);
    }

    // Clean URL redirects (301).
    if (path === "/app.html" || path === "/app") {
      return Response.redirect(new URL("/workspace", url).toString(), 301);
    }
    if (path === "/admin.html" || path === "/admin") {
      return Response.redirect(new URL("/hq", url).toString(), 301);
    }

    if (request.method === "GET" && path.startsWith("/p/")) {
      return handleProofCard(env, ctx, request, decodeURIComponent(path.slice(3)));
    }

    if (path === "/install.sh") {
      return text(installerScript(env), 200, "text/x-shellscript; charset=utf-8");
    }
    if (path === "/install.ps1") {
      return text(installerPs1(env), 200, "text/plain; charset=utf-8");
    }

    if (path === "/robots.txt") {
      const origin = String(env.PUBLIC_ORIGIN || "https://rentascout-cloud.rentagone-social.workers.dev").replace(/\/$/, "");
      const brand = brandName(env);
      const body = "# " + brand + " robots\nUser-agent: *\nAllow: /\nDisallow: /hq\nDisallow: /workspace\nDisallow: /api/\n\nSitemap: " + origin + "/sitemap.xml\n";
      return new Response(body, { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-app-brand": brand } });
    }
    if (path === "/sitemap.xml") {
      const origin = String(env.PUBLIC_ORIGIN || "https://rentascout-cloud.rentagone-social.workers.dev").replace(/\/$/, "");
      const brand = brandName(env);
      const body =
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        "<!-- " + escapeHtml(brand) + " sitemap -->\n" +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        "  <url><loc>" + origin + "/</loc></url>\n" +
        "</urlset>\n";
      return new Response(body, { status: 200, headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "no-store", "x-app-brand": brand } });
    }

    if (path.startsWith("/api/")) {
      const ip = request.headers.get("cf-connecting-ip") || "unknown";
      const rateLimitedPaths = ["/api/admin/", "/api/auth/", "/api/sandbox", "/api/payments/submit"];
      if (rateLimitedPaths.some((p) => path.startsWith(p) || path === p)) {
        if (!rateLimit(ip, path.split("/").slice(0, 4).join("/"), 10, 60000)) {
          const headers = new Headers(corsHeaders(env, request));
          headers.set("content-type", "application/json; charset=utf-8");
          return new Response(JSON.stringify({ ok: false, code: "RATE_LIMITED", message: "too many requests", retry_after: 60 }), { status: 429, headers });
        }
      }
      const response = await handleApi(env, ctx, request);
      const headers = new Headers(response.headers);
      for (const [key, value] of Object.entries(corsHeaders(env, request))) {
        headers.set(key, value);
      }
      // Security headers
      headers.set("content-security-policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'");
      headers.set("x-content-type-options", "nosniff");
      headers.set("x-frame-options", "DENY");
      headers.set("referrer-policy", "no-referrer");
      return new Response(response.body, { status: response.status, headers });
    }

    // Clean route to named HTML files (inlined to avoid Assets redirect loop).
    let html = null;
    if (path === "/" || path === "") html = indexHtml;
    else if (path === "/workspace") html = workspaceHtml;
    else if (path === "/hq") html = hqHtml;
    if (html !== null) {
      return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    }
    // Static assets via ASSETS binding.
    if (env.ASSETS) {
      const asset = await env.ASSETS.fetch(new Request(new URL(path, url), request));
      if (asset.status !== 404) {
        return asset;
      }
      // Custom 404 for unmapped routes, rebranded from APP_BRAND_NAME at runtime.
      const brand = brandName(env);
      const branded404 = notFoundHtml.split("RentaScout by RENTAGONE").join(escapeHtml(brand)).split("RentaScout").join(escapeHtml(brand));
      return new Response(branded404, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "x-app-brand": brand } });
    }
    const brand = brandName(env);
    return new Response(brand + " route not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "x-app-brand": brand } });
    return json({ ok: false, error: "assets binding missing" }, 500);
  },
};
