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
  const cached = await caches.default.match(cacheKey);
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
    ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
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
    latest_version: String(env.LATEST_VERSION || "7.1.0"),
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

async function handleLeadsSync(env, request) {
  let payload;
  try {
    payload = await request.json();
  } catch (err) {
    return json({ ok: false, error: "invalid json" }, 400);
  }
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  if (!cleanSecret(payload.signature || "")) {
    return json({ ok: false, error: "request signature required" }, 401);
  }
  if (!secret) {
    return json({ ok: false, error: "SESSION_HMAC_SECRET is not configured" }, 503);
  }
  const expected = await hmacHex(secret, canonical(unsignedBody(payload)));
  if (!constantEqual(expected, String(payload.signature || "").trim())) {
    return json({ ok: false, error: "request signature rejected" }, 401);
  }
  const email = String(payload.email || "").trim().toLowerCase();
  const user = email ? await findUser(env, email) : null;
  if (!user) {
    return json({ ok: false, error: "session not found" }, 403);
  }
  const leads = safeList(payload.leads).slice(0, LEAD_BATCH_LIMIT);
  if (!leads.length) {
    return json({ ok: true, synced: 0 });
  }
  const statements = [];
  for (const lead of leads) {
    const raw = lead || {};
    const scored = scoreLead(raw);
    const placeKey = raw.place_hash || raw.place_id || raw.key || scored.name || "";
    if (!placeKey) continue;
    const placeHash = await sha256Hex(String(placeKey));
    statements.push(
      env.DB.prepare(
        "INSERT INTO leads (user_id, place_hash, track, tier, capability_tier, business_name, phone, email, zone, country, " +
          "friction_score, leak_summary, status, payload_json, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT(user_id, place_hash) DO UPDATE SET track = excluded.track, tier = excluded.tier, " +
          "capability_tier = excluded.capability_tier, business_name = excluded.business_name, phone = excluded.phone, " +
          "email = excluded.email, zone = excluded.zone, country = excluded.country, friction_score = excluded.friction_score, " +
          "leak_summary = excluded.leak_summary, status = excluded.status, payload_json = excluded.payload_json, " +
          "synced_at = excluded.synced_at"
      ).bind(
        user.id,
        placeHash,
        String(scored.track || ""),
        String(scored.tier || ""),
        String(scored.capability_tier || ""),
        String(scored.name || scored.business_name || "").slice(0, 160),
        String(scored.phone || "").slice(0, 40),
        String(scored.email_found || scored.email || "").slice(0, 160),
        String(scored.zone || "").slice(0, 80),
        String(scored.country || "").slice(0, 80),
        intOrZero(scored.friction_score),
        String(scored.leak_summary || ""),
        String(raw.status || "LOCKED").slice(0, 20),
        JSON.stringify(scored),
        nowIso()
      )
    );
  }
  // One batch call counts as one query against the per-invocation limit.
  await env.DB.batch(statements);
  return json({ ok: true, synced: statements.length });
}

async function handleLeadsList(env, request) {
  const url = new URL(request.url);
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  const denied = await verifyQuerySignature(url, secret);
  if (denied) {
    return json({ ok: false, error: denied }, 401);
  }
  const email = String(url.searchParams.get("email") || "").trim().toLowerCase();
  const user = email ? await findUser(env, email) : null;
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
  const limit = Math.max(1, Math.min(200, intOrZero(url.searchParams.get("limit")) || 50));
  const offset = Math.max(0, intOrZero(url.searchParams.get("offset")) || 0);
  const rows = await env.DB.prepare(
    "SELECT track, tier, capability_tier, business_name, phone, email, zone, country, friction_score, " +
      "leak_summary, status, payload_json, synced_at FROM leads WHERE " +
      clauses.join(" AND ") +
      " ORDER BY friction_score DESC, synced_at DESC LIMIT ? OFFSET ?"
  )
    .bind(...binds, limit, offset)
    .all();
  const leads = (rows.results || []).map((row) => {
    let payload = {};
    try {
      payload = JSON.parse(row.payload_json || "{}");
    } catch (err) {
      payload = {};
    }
    return { ...payload, ...row };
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

async function auditExternal(url) {
  const target = publicUrl(url);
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
    const response = await fetch(target, {
      headers: { "user-agent": "RentaScout-FactAudit/7.1" },
      redirect: "follow",
      cf: { cacheTtl: 0 },
    });
    facts.http_status = response.status;
    facts.load_seconds = Number(((Date.now() - started) / 1000).toFixed(2));
    const reader = response.body ? response.body.getReader() : null;
    let html = "";
    if (reader) {
      let size = 0;
      const decoder = new TextDecoder("utf-8");
      while (size < 65536) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        html += decoder.decode(chunk.value, { stream: true });
      }
      try {
        await reader.cancel();
      } catch (err) {
        // already closed
      }
    }
    const low = html.toLowerCase();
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
    await caches.default.delete(
      new Request("https://rentascout.internal/packs/all", { method: "GET" })
    );
    return json({ ok: true, packs: statements.length, zones });
  }
  if (action === "broadcast") {
    const sent = await notifyDiscord(env, String(payload.message || ""));
    return json({ ok: sent, notified: sent });
  }
  return json({ ok: false, error: "unknown admin action" }, 404);
}

// ---------------------------------------------------------------- installer

function installerScript(env) {
  const base = String(env.DOWNLOAD_BASE || "https://github.com/OWNER/rentascout/releases/latest/download").replace(/\/$/, "");
  return `#!/usr/bin/env sh
# RentaScout by RENTAGONE v7.1 installer
# Detects the OS and CPU, downloads the signed Nuitka binary, and registers
# the global commands rentagone and rg. No Python is required on the target.
set -eu

VERSION="\${RENTASCOUT_VERSION:-7.1.0}"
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
  const base = String(env.DOWNLOAD_BASE || "https://github.com/OWNER/rentascout/releases/latest/download").replace(/\/$/, "");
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

// ---------------------------------------------------------------- router

async function handleApi(env, ctx, request) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === "GET" && path === "/api/health") {
    return json({ ok: true, service: "rentascout", version: String(env.LATEST_VERSION || "7.1.0") });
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
    return handleLeadsSync(env, request);
  }
  if (request.method === "GET" && path === "/api/leads") {
    return handleLeadsList(env, request);
  }
  if (request.method === "GET" && path === "/api/sandbox") {
    return handleSandbox(env, request);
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
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return corsResponse(env, request);
    }

    if (path === "/install.sh") {
      return text(installerScript(env), 200, "text/x-shellscript; charset=utf-8");
    }
    if (path === "/install.ps1") {
      return text(installerPs1(env), 200, "text/plain; charset=utf-8");
    }

    if (path.startsWith("/api/")) {
      const response = await handleApi(env, ctx, request);
      const headers = new Headers(response.headers);
      for (const [key, value] of Object.entries(corsHeaders(env, request))) {
        headers.set(key, value);
      }
      return new Response(response.body, { status: response.status, headers });
    }

    // Static assets from public/ with an SPA-safe fallback.
    if (env.ASSETS) {
      const asset = await env.ASSETS.fetch(request);
      if (asset.status !== 404) {
        return asset;
      }
      const index = await env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
      if (index.status === 200) {
        return index;
      }
      return asset;
    }
    return json({ ok: false, error: "assets binding missing" }, 500);
  },
};
