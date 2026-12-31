/**
 * RentaSweep by RENTAGONE v7.1 - Cloudflare Worker API.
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

// CLI auto-update identity. Update both values together with the packaged bundle.
const CLI_BUILD_ID = "2026-12-31.3";
const CLI_BUNDLE_SHA256 = "82ed4a6a8be9e1f55926e8c90c346731a64d96de9a349b14b21c9080a808fba1";
const PLANS = ["FREE", "PRO", "AGENCY", "OWNER"];
const FREE_DAILY = 15;
const PRO_MONTHLY = 1500;
const MAX_DEVICES = 3 - 1; // fallback cap when runtime config is absent
const SESSION_WINDOW_SECONDS = 900;
const RUNTIME_KEY = "runtime_config_json";
const RUNTIME_DEFAULTS = {
  PUBLIC_SIGNUP_ENABLED: true,
  TRIAL_DAYS: 7,
  PAYMENTS_ENABLED: false,
  MAINTENANCE_MODE: false,
  HUNT_OWNER_AGENCY_ENABLED: false,
  EMAIL_AUTH_ENABLED: false,
  PRICE_PRO: "$29/mo",
  PRICE_AGENCY: "$79/mo",
  UPDATE_NOTICE: "",
  PAY_BKASH_NUMBER: "",
  PAY_NAGAD_NUMBER: "",
  PAY_USDT_ADDRESS: "",
  PAY_USDT_NETWORK: "TRC20",
  PAY_PAYONEER_EMAIL: "rentasweep.app@gmail.com",
  SUPPORT_EMAIL: "rentasweep.app@gmail.com",
  PAYMENT_INSTRUCTIONS: "Pick a payment rail, send the amount for your plan, then submit the transaction ID in the upgrade dialog.",
  SOCIAL_IG_URL: "",
  SOCIAL_X_URL: "",
  SOCIAL_TT_URL: "",
  SOCIAL_YT_URL: "",
  FREE_DAILY_CAP: 15,
  FREE_WINDOW_HOURS: 24,
  PRO_MONTHLY_CAP: 1500,
  PRO_GOD_CAP: 30,
  AGENCY_GOD_CAP: 200,
  // V1.4 entitlement controls. 0 means "not enforced" so existing deployments
  // keep their live billing until the owner sets an approved value in HQ.
  FREE_MONTHLY_CAP: 0,
  FREE_BURST_LIMIT: 0,
  PRO_BURST_LIMIT: 0,
  BURST_WINDOW_HOURS: 12,
  AGENCY_FAIR_USE_CAP: 0,
  DEFAULT_MAX_DEVICES: 2,
  REFERRAL_BONUS_UNLOCKS: 50,
  REFERRAL_CAP: 5,
};
const RUNTIME_BOOL_KEYS = [
  "PUBLIC_SIGNUP_ENABLED", "PAYMENTS_ENABLED", "MAINTENANCE_MODE", "HUNT_OWNER_AGENCY_ENABLED",
  "EMAIL_AUTH_ENABLED",
];
const RUNTIME_INT_KEYS = [
  "FREE_DAILY_CAP", "FREE_WINDOW_HOURS", "PRO_MONTHLY_CAP", "PRO_GOD_CAP", "AGENCY_GOD_CAP",
  "DEFAULT_MAX_DEVICES", "REFERRAL_BONUS_UNLOCKS", "REFERRAL_CAP", "TRIAL_DAYS",
  "FREE_MONTHLY_CAP", "FREE_BURST_LIMIT", "PRO_BURST_LIMIT", "BURST_WINDOW_HOURS",
  "AGENCY_FAIR_USE_CAP",
];
// Allowed integer ranges for runtime settings. Values outside these are rejected
// before anything is saved, so a malformed number cannot silently break limits.
const RUNTIME_INT_LIMITS = {
  FREE_DAILY_CAP: [0, 100000],
  FREE_WINDOW_HOURS: [1, 168],
  PRO_MONTHLY_CAP: [0, 1000000],
  PRO_GOD_CAP: [0, 100000],
  AGENCY_GOD_CAP: [0, 100000],
  DEFAULT_MAX_DEVICES: [1, 50],
  REFERRAL_BONUS_UNLOCKS: [0, 10000],
  REFERRAL_CAP: [0, 1000],
  TRIAL_DAYS: [0, 90],
  FREE_MONTHLY_CAP: [0, 1000000],
  FREE_BURST_LIMIT: [0, 100000],
  PRO_BURST_LIMIT: [0, 100000],
  BURST_WINDOW_HOURS: [1, 168],
  AGENCY_FAIR_USE_CAP: [0, 1000000],
};
// Metadata shown by Owner HQ for each runtime setting. It describes the real
// type, default and change behaviour; it is not a second source of values.
const RUNTIME_KEY_META = {
  FREE_DAILY_CAP: { category: "Amounts and caps", label: "FREE leads per allowance window", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  FREE_WINDOW_HOURS: { category: "Amounts and caps", label: "FREE allowance window in hours (24 = UTC day)", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  FREE_MONTHLY_CAP: { category: "Amounts and caps", label: "FREE monthly cap (0 = off)", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  FREE_BURST_LIMIT: { category: "Amounts and caps", label: "FREE leads per rolling window (0 = off)", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  BURST_WINDOW_HOURS: { category: "Amounts and caps", label: "Rolling window length in hours", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PRO_MONTHLY_CAP: { category: "Amounts and caps", label: "PRO leads per calendar month", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PRO_BURST_LIMIT: { category: "Amounts and caps", label: "PRO leads per rolling window (0 = off)", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PRO_GOD_CAP: { category: "Amounts and caps", label: "PRO GOD-TIER leads", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  AGENCY_GOD_CAP: { category: "Amounts and caps", label: "AGENCY GOD-TIER leads", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  AGENCY_FAIR_USE_CAP: { category: "Amounts and caps", label: "AGENCY monthly fair-use cap (0 = off)", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  DEFAULT_MAX_DEVICES: { category: "Amounts and caps", label: "Default paired device slots", requires_redeploy: false, safe_in_staging: true, owner_approval: false },
  REFERRAL_BONUS_UNLOCKS: { category: "Amounts and caps", label: "Referral bonus unlocks", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  REFERRAL_CAP: { category: "Amounts and caps", label: "Referral cap", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PAYMENTS_ENABLED: { category: "Prices and payment rails", label: "Manual payment requests enabled", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PRICE_PRO: { category: "Prices and payment rails", label: "PRO price label", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PRICE_AGENCY: { category: "Prices and payment rails", label: "AGENCY price label", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PAY_BKASH_NUMBER: { category: "Prices and payment rails", label: "bKash number", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PAY_NAGAD_NUMBER: { category: "Prices and payment rails", label: "Nagad number", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PAY_USDT_ADDRESS: { category: "Prices and payment rails", label: "USDT address", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PAY_USDT_NETWORK: { category: "Prices and payment rails", label: "USDT network", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PAY_PAYONEER_EMAIL: { category: "Prices and payment rails", label: "Payoneer email", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  PAYMENT_INSTRUCTIONS: { category: "Prices and payment rails", label: "Payment instructions", requires_redeploy: false, safe_in_staging: true, owner_approval: false },
  PUBLIC_SIGNUP_ENABLED: { category: "Access and switches", label: "Public signup enabled", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  TRIAL_DAYS: { category: "Access and switches", label: "New account PRO trial days (0 = off)", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  MAINTENANCE_MODE: { category: "Access and switches", label: "Maintenance mode", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  HUNT_OWNER_AGENCY_ENABLED: { category: "Access and switches", label: "Owner hunt for AGENCY", requires_redeploy: false, safe_in_staging: true, owner_approval: false },
  EMAIL_AUTH_ENABLED: { category: "Access and switches", label: "Email sign-in enabled", requires_redeploy: false, safe_in_staging: true, owner_approval: true },
  UPDATE_NOTICE: { category: "Messages and links", label: "Update notice", requires_redeploy: false, safe_in_staging: true, owner_approval: false },
  SUPPORT_EMAIL: { category: "Messages and links", label: "Support email", requires_redeploy: false, safe_in_staging: true, owner_approval: false },
  SOCIAL_IG_URL: { category: "Messages and links", label: "Instagram URL", requires_redeploy: false, safe_in_staging: true, owner_approval: false },
  SOCIAL_X_URL: { category: "Messages and links", label: "X URL", requires_redeploy: false, safe_in_staging: true, owner_approval: false },
  SOCIAL_TT_URL: { category: "Messages and links", label: "TikTok URL", requires_redeploy: false, safe_in_staging: true, owner_approval: false },
  SOCIAL_YT_URL: { category: "Messages and links", label: "YouTube URL", requires_redeploy: false, safe_in_staging: true, owner_approval: false },
};
// V1.4 owner proposal. Shown for decisions only; the numbers above are what the
// server enforces until the owner approves and sets them.
const PLAN_PROPOSAL = {
  FREE: { price_usd: 0, monthly_cap: 300, burst_limit: 15, burst_window_hours: 12, price_label: "$0" },
  PRO: { price_usd: 29, monthly_cap: 3000, burst_limit: 500, burst_window_hours: 12, price_label: "$29/month" },
  AGENCY: { price_usd: 79, monthly_cap: null, burst_limit: null, burst_window_hours: 0, god_cap: 200, price_label: "$79/month" },
};
const RUNTIME_STRING_KEYS = [
  "PRICE_PRO", "PRICE_AGENCY", "UPDATE_NOTICE", "PAY_BKASH_NUMBER",
  "PAY_NAGAD_NUMBER", "PAY_USDT_ADDRESS", "PAY_USDT_NETWORK",
  "PAY_PAYONEER_EMAIL", "SUPPORT_EMAIL", "PAYMENT_INSTRUCTIONS", "SOCIAL_IG_URL", "SOCIAL_X_URL", "SOCIAL_TT_URL", "SOCIAL_YT_URL",
];
const RUNTIME_ALL_KEYS = [
  ...RUNTIME_BOOL_KEYS, ...RUNTIME_INT_KEYS, ...RUNTIME_STRING_KEYS,
];
const FEATURE_OVERRIDE_KEYS = ["hunt_owner", "webhooks", "export", "cli_sync", "proof_branding", "web_discovery", "cli_handoff", "audits", "proof_cards", "social_proof", "scheduled_runs", "branches", "lead_filters", "lead_sort", "tester"];
let runtimeCache = { db: null, fingerprint: "", at: 0, overrides: {}, value: null };
const adminLockouts = new Map();
const adminVaultEpochs = new Map();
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

// BE-08: HTML security headers shared by every HTML response. The policy allows
// the inline bootstrap scripts used by the owner console, Proof Cards and the
// Vite build, plus the Google Fonts stylesheet the Proof Card already loads.
const HTML_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

function htmlSecurityHeaders(extra = {}) {
  return {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": HTML_CSP,
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    ...extra,
  };
}

// Canonical React build assets are content-hashed under /assets/.
function isHashedAssetPath(path) {
  return /^\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.(?:js|css|woff2?|png|svg|webp)$/.test(path);
}

// Canonical React public routes. Each one serves the built public entry HTML
// from ASSETS and the client router resolves the real path.
const PUBLIC_APP_ROUTES = new Set([
  "/", "/index.html", "/product", "/how-it-works", "/pricing", "/login", "/signup", "/verify", "/logout", "/device", "/docs", "/cli",
  "/changelog", "/status", "/privacy", "/terms", "/refund", "/cookies", "/offline", "/500",
]);

// Per-page title, description and robots for shared links. The public shell is
// one HTML file, so the Worker writes the head for the requested path on the
// server before crawlers and link unfurlers read it.
const PUBLIC_PAGE_META = {
  "/": { title: "Website audit and lead workspace", description: "Audit a business website, score its conversion friction, and prepare outreach backed by findings you can show. Free to start." },
  "/product": { title: "Product", description: "Discover businesses, audit their public websites, explain conversion friction and keep every lead and follow-up in one workspace." },
  "/how-it-works": { title: "How it works", description: "See how RentaSweep runs discovery, audits public websites, scores conversion friction and turns findings into Proof Cards." },
  "/pricing": { title: "Pricing", description: "Free, Pro and Agency plans with live lead allowances, feature lists and monthly capacity. Paid plans start after payment review." },
  "/cli": { title: "Command line", description: "Install the RentaSweep command line tool, pair your device and run multi-lead sweeps that sync to your workspace." },
  "/docs": { title: "Docs", description: "Set up the RentaSweep command line tool, pair a device, run sweeps, sync leads and export results." },
  "/changelog": { title: "Changelog", description: "Shipped changes to RentaSweep, including Owner HQ, CLI pairing, manual payments and Proof Cards." },
  "/status": { title: "Status", description: "Live checks of the RentaSweep API health, maintenance mode and reported version from your browser." },
  "/privacy": { title: "Privacy policy", description: "What RentaSweep stores, why it stores it and the choices you have over account and lead data." },
  "/terms": { title: "Terms of service", description: "The terms that apply when you use RentaSweep for website audits, lead discovery and outreach tracking." },
  "/refund": { title: "Refund policy", description: "How to ask for a refund on a RentaSweep paid plan and how approved refunds are processed." },
  "/cookies": { title: "Cookie policy", description: "The cookies and local storage RentaSweep uses for sign-in, security and preferences." },
  "/login": { title: "Log in", description: "Log in to your RentaSweep workspace.", noindex: true },
  "/signup": { title: "Create account", description: "Create a free RentaSweep account and run your first website discovery.", noindex: true },
  "/verify": { title: "Enter code", description: "Enter your one-time code to finish signing in to RentaSweep.", noindex: true },
  "/device": { title: "Approve device", description: "Approve a command line device for your RentaSweep account.", noindex: true },
  "/logout": { title: "Sign out", description: "Sign out of RentaSweep.", noindex: true },
  "/offline": { title: "You are offline", description: "Reconnect, then reload this page.", noindex: true },
  "/500": { title: "500: something broke on our side", description: "Reload in a moment, or check the RentaSweep status page.", noindex: true },
};

function injectPageMeta(html, path, origin, brand) {
  const meta = PUBLIC_PAGE_META[path];
  if (!meta) return html;
  const title = path === "/" ? brand + " | " + meta.title : meta.title + " | " + brand;
  const desc = meta.description;
  const robots = meta.noindex ? "noindex,nofollow" : "index,follow";
  const image = origin + "/og-card.png";
  const url = origin + (path === "/" ? "/" : path);
  const safeTitle = escapeHtml(title).replace(/"/g, "&quot;");
  const safeDesc = escapeHtml(desc).replace(/"/g, "&quot;");
  let out = html;
  out = out.replace(/<title>[^<]*<\/title>/, "<title>" + safeTitle + "</title>");
  const setMeta = (attr, key, value) => {
    const re = new RegExp('(<meta ' + attr + '="' + key.replace(/[:]/g, "\\:") + '" content=")[^"]*(")');
    if (re.test(out)) out = out.replace(re, "$1" + value + "$2");
    else out = out.replace("</head>", '<meta ' + attr + '="' + key + '" content="' + value + '" />\n</head>');
  };
  setMeta("name", "description", safeDesc);
  setMeta("name", "robots", robots);
  setMeta("property", "og:title", safeTitle);
  setMeta("property", "og:description", safeDesc);
  setMeta("property", "og:url", url);
  setMeta("property", "og:image", image);
  setMeta("name", "twitter:title", safeTitle);
  setMeta("name", "twitter:description", safeDesc);
  setMeta("name", "twitter:image", image);
  out = out.replace(/<link rel="canonical" href="[^"]*"\s*\/>/, '<link rel="canonical" href="' + url + '" />');
  return out;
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

function secureRandomInt(maxExclusive) {
  const span = Number(maxExclusive);
  if (!Number.isFinite(span) || span <= 0) return 0;
  const limit = Math.floor(0x100000000 / span) * span;
  const buffer = new Uint32Array(1);
  let value = 0;
  do {
    crypto.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= limit);
  return value % span;
}

function secureSixDigitCode() {
  return String(100000 + secureRandomInt(900000));
}

function secureUserCode() {
  return "RS-" + String(1000 + secureRandomInt(9000));
}

function timingSafeEqual(a, b) {
  const left = String(a == null ? "" : a);
  const right = String(b == null ? "" : b);
  const limit = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let index = 0; index < limit; index += 1) {
    diff |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return diff === 0;
}

function constantEqual(a, b) {
  return timingSafeEqual(a, b);
}

function envBoolean(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const raw = String(value).trim().toLowerCase();
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return fallback;
}

function envInt(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function coerceRuntimeValue(key, value) {
  if (RUNTIME_BOOL_KEYS.includes(key)) {
    return typeof value === "boolean" ? { ok: true, value } : { ok: false };
  }
  if (RUNTIME_INT_KEYS.includes(key)) {
    let parsed = null;
    if (typeof value === "number" && Number.isFinite(value) && Math.floor(value) === value) {
      parsed = value;
    } else if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
      parsed = parseInt(value.trim(), 10);
    }
    if (parsed === null) return { ok: false };
    const limits = RUNTIME_INT_LIMITS[key];
    if (limits && (parsed < limits[0] || parsed > limits[1])) return { ok: false, reason: "range" };
    return { ok: true, value: parsed };
  }
  if (RUNTIME_STRING_KEYS.includes(key)) {
    return typeof value === "string" ? { ok: true, value: value.slice(0, 500) } : { ok: false };
  }
  return { ok: false };
}

function emailProviderConfigured(env) {
  return Boolean(String((env && env.BREVO_API_KEY) || "").trim() || String((env && env.RESEND_API_KEY) || "").trim());
}

function runtimeFingerprint(env) {
  return RUNTIME_ALL_KEYS.map((key) => String(env && env[key] != null ? env[key] : "")).join("|") +
    "|" + (emailProviderConfigured(env) ? "provider" : "no-provider");
}

function invalidateRuntimeConfig(db) {
  if (!db || runtimeCache.db === db || runtimeCache.db === null) {
    runtimeCache = { db: null, fingerprint: "", at: 0, overrides: {}, value: null };
  }
}

async function readRuntimeOverrides(env) {
  const db = env && env.DB;
  if (!db || typeof db.prepare !== "function") return {};
  try {
    const row = await db.prepare("SELECT value FROM meta WHERE key = ?").bind(RUNTIME_KEY).first();
    if (!row || !row.value) return {};
    const parsed = JSON.parse(row.value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed;
  } catch (err) {
    return {};
  }
}

async function runtimeConfig(env) {
  const db = env && env.DB;
  const fingerprint = runtimeFingerprint(env);
  const now = Date.now();
  if (
    runtimeCache.db === db &&
    runtimeCache.fingerprint === fingerprint &&
    runtimeCache.value &&
    now - runtimeCache.at < 2000
  ) {
    return runtimeCache.value;
  }
  const overrides = await readRuntimeOverrides(env);
  const value = {};
  for (const key of RUNTIME_BOOL_KEYS) {
    let next = key === "EMAIL_AUTH_ENABLED"
      ? (emailProviderConfigured(env) ? true : envBoolean(env && env[key], false))
      : envBoolean(env && env[key], RUNTIME_DEFAULTS[key]);
    if (Object.prototype.hasOwnProperty.call(overrides, key)) {
      const coerced = coerceRuntimeValue(key, overrides[key]);
      if (coerced.ok) next = coerced.value;
    }
    value[key] = next;
  }
  for (const key of RUNTIME_INT_KEYS) {
    let next = envInt(env && env[key], RUNTIME_DEFAULTS[key]);
    if (Object.prototype.hasOwnProperty.call(overrides, key)) {
      const coerced = coerceRuntimeValue(key, overrides[key]);
      if (coerced.ok) next = coerced.value;
    }
    value[key] = next;
  }
  for (const key of RUNTIME_STRING_KEYS) {
    let next = env && env[key] != null && env[key] !== "" ? String(env[key]) : RUNTIME_DEFAULTS[key];
    if (Object.prototype.hasOwnProperty.call(overrides, key)) {
      const coerced = coerceRuntimeValue(key, overrides[key]);
      if (coerced.ok) next = coerced.value;
    }
    value[key] = next;
  }
  runtimeCache = { db, fingerprint, at: now, overrides, value };
  return value;
}

function hasNumericValue(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
}

function nullableInt(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return parseInt(value.trim(), 10);
  return undefined;
}

function featureOverridesFor(user) {
  try {
    const parsed = JSON.parse(String((user && user.feature_overrides_json) || "{}"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch (err) {}
  return {};
}

function featureEnabled(user, key, fallback = true) {
  const overrides = featureOverridesFor(user);
  if (Object.prototype.hasOwnProperty.call(overrides, key) && typeof overrides[key] === "boolean") {
    return overrides[key];
  }
  return fallback;
}

// ---------------------------------------------------------------- owner email, owner auth, device auth

const DEFAULT_OWNER_EMAILS = ["rentasweep.app@gmail.com", "rentagone@gmail.com", "rentagone.social@gmail.com"];
const OWNER_EMAIL_DOMAINS = ["rentasweep.app", "rentagone.social"];

function ownerEmails(env, cfg) {
  const raw = String((cfg && cfg.OWNER_EMAILS) || (env && env.OWNER_EMAILS) || "").trim();
  const extra = raw.split(/[,\s]+/).map((v) => v.trim().toLowerCase()).filter(Boolean);
  return new Set([...DEFAULT_OWNER_EMAILS, ...extra]);
}

function isOwnerEmail(env, cfg, email) {
  const value = String(email || "").trim().toLowerCase();
  if (!value) return false;
  if (ownerEmails(env, cfg).has(value)) return true;
  const domain = value.split("@")[1] || "";
  return OWNER_EMAIL_DOMAINS.includes(domain);
}

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const clean = String(hex || "").trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  return out;
}

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(bytes) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of new Uint8Array(bytes)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text) {
  const clean = String(text || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function totpStepNow() {
  return Math.floor(Date.now() / 1000 / 30);
}

async function totpCodeForStep(secretB32, step) {
  const keyData = base32Decode(secretB32);
  if (!keyData.length) return "";
  const key = await crypto.subtle.importKey("raw", keyData, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  view.setUint32(0, Math.floor(step / 0x100000000));
  view.setUint32(4, step >>> 0);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, buf));
  const offset = sig[sig.length - 1] & 15;
  const binary = ((sig[offset] & 127) << 24) | ((sig[offset + 1] & 255) << 16) | ((sig[offset + 2] & 255) << 8) | (sig[offset + 3] & 255);
  return String(binary % 1000000).padStart(6, "0");
}

async function verifyTotp(secretB32, code, lastStep) {
  const clean = String(code || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return { ok: false, step: 0 };
  const now = totpStepNow();
  for (const delta of [0, -1, 1]) {
    const step = now + delta;
    if (lastStep && step <= intOrZero(lastStep)) continue;
    const expected = await totpCodeForStep(secretB32, step);
    if (expected && timingSafeEqual(expected, clean)) return { ok: true, step };
  }
  return { ok: false, step: 0 };
}

async function hashOwnerPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const baseKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(password || "")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 120000, hash: "SHA-256" }, baseKey, 256);
  return "pbkdf2$120000$" + bytesToHex(salt) + "$" + bytesToHex(bits);
}

async function verifyOwnerPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Math.max(1000, Math.min(500000, intOrZero(parts[1])));
  const salt = hexToBytes(parts[2]);
  const baseKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(password || "")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, baseKey, 256);
  return timingSafeEqual(bytesToHex(bits), parts[3]);
}

function ownerAuthStatus(user) {
  return {
    configured: Boolean((user && (user.owner_password_hash || user.owner_totp_enabled)) || false),
    password_set: Boolean(user && user.owner_password_hash),
    totp_enabled: Boolean(user && intOrZero(user.owner_totp_enabled) === 1),
    updated_at: (user && user.owner_auth_updated_at) || "",
  };
}

// Authenticate a paired CLI device by its device receipt. The token is the
// same HMAC(secret, user_id + ":" + device_hash + ":" + token_version) issued
// by /api/auth/device/poll and stored in the CLI account file.
async function deviceAuthUser(env, request) {
  const deviceId = String(request.headers.get("x-device-id") || "").trim();
  const token = String(request.headers.get("x-device-token") || "").trim();
  if (!deviceId || !token) return null;
  const device = await env.DB.prepare("SELECT * FROM devices WHERE device_hash = ?").bind(deviceId).first();
  if (!device || device.revoked_at) return null;
  const user = await applyTrialExpiry(env, await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(device.user_id).first());
  if (!user || isAccountBlocked(user)) return null;
  const secret = cleanSecret(device.device_secret) || cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  if (!secret) return null;
  const version = intOrZero(user.token_version) || 1;
  const expected = await hmacHex(secret, user.id + ":" + deviceId + ":" + version);
  if (!timingSafeEqual(expected, token)) return null;
  try { await env.DB.prepare("UPDATE devices SET last_seen_at = ? WHERE device_hash = ?").bind(nowIso(), deviceId).run(); } catch (err) {}
  return { user, device };
}

// Per-device signing secret. The Worker issues one 32-byte hex secret per
// paired device and stores it on the device row. Signed CLI requests are
// checked with that secret, so a paired CLI never needs a shared server key.
// The global SESSION_HMAC_SECRET stays as an optional fallback for devices
// paired before this change and for internal or admin callers.
async function deviceSecretFor(env, deviceId) {
  const id = String(deviceId || "").trim();
  if (!id) return "";
  try {
    const device = await env.DB.prepare("SELECT device_secret, revoked_at FROM devices WHERE device_hash = ?").bind(id).first();
    if (!device || device.revoked_at) return "";
    return cleanSecret(device.device_secret);
  } catch (err) {
    return "";
  }
}

async function signingSecretFor(env, request, source) {
  let deviceId = "";
  try { deviceId = String(request.headers.get("x-device-id") || "").trim(); } catch (err) { deviceId = ""; }
  if (!deviceId && source) {
    if (typeof source.get === "function") deviceId = String(source.get("device_id") || "").trim();
    else deviceId = String(source.device_id || "").trim();
  }
  if (deviceId) {
    const perDevice = await deviceSecretFor(env, deviceId);
    if (perDevice) return perDevice;
  }
  return cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
}

async function promoteOwnerEmail(env, cfg, user) {
  if (!user || !isOwnerEmail(env, cfg, user.email)) return user;
  if (normalPlan(user.plan) === "OWNER") return user;
  try {
    await env.DB.prepare("UPDATE users SET plan = 'OWNER', role = 'owner', trial_ends_at = NULL WHERE id = ?").bind(user.id).run();
    return { ...user, plan: "OWNER", role: "owner" };
  } catch (err) {
    return user;
  }
}

function deviceLimitFor(user, cfg) {
  if (user && hasNumericValue(user.max_devices) && intOrZero(user.max_devices) > 0) {
    return Math.max(1, Math.min(50, intOrZero(user.max_devices)));
  }
  return Math.max(1, Math.min(50, (cfg && intOrZero(cfg.DEFAULT_MAX_DEVICES)) || RUNTIME_DEFAULTS.DEFAULT_MAX_DEVICES));
}

function godLimitFor(plan, user, cfg) {
  let limit;
  if (plan === "FREE") limit = 0;
  else if (plan === "PRO") limit = cfg ? intOrZero(cfg.PRO_GOD_CAP) : RUNTIME_DEFAULTS.PRO_GOD_CAP;
  else if (plan === "AGENCY") limit = cfg ? intOrZero(cfg.AGENCY_GOD_CAP) : RUNTIME_DEFAULTS.AGENCY_GOD_CAP;
  else limit = -1;
  if (user && hasNumericValue(user.custom_god_limit)) {
    limit = Math.max(-1, intOrZero(user.custom_god_limit));
  }
  if (limit >= 0) limit += Math.max(0, intOrZero(user && user.god_bonus));
  return limit;
}

function isAccountOnHold(user) {
  return Boolean(user) && String(user.status || "active") === "hold";
}

function isAccountSuspended(user) {
  return Boolean(user) && (intOrZero(user.disabled) === 1 || String(user.status || "active") === "suspended");
}

function isAccountUnverified(user) {
  return Boolean(user) && String(user.status || "active") === "pending";
}

function isAccountBlocked(user) {
  return isAccountSuspended(user) || isAccountUnverified(user);
}

function accountOnHoldResponse() {
  return json({ ok: false, code: "ACCOUNT_ON_HOLD", message: "Account is temporarily on hold." }, 403);
}

function validSocialUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return "";
    return parsed.toString();
  } catch (err) {
    return "";
  }
}

function cfgString(env, cfg, key, fallback) {
  if (cfg && cfg[key] != null) return String(cfg[key]);
  if (env && env[key] != null) return String(env[key]);
  return fallback;
}

async function logAdminEvent(env, kind, detail, action, meta = {}, userId = null, actor = "admin") {
  try {
    const record = { ...(meta || {}) };
    if (!record.request_id) record.request_id = randomHex(8);
    if (!record.result) record.result = "ok";
    await env.DB.prepare(
      "INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      userId == null ? null : intOrZero(userId),
      String(kind || "admin").slice(0, 80),
      String(detail || "").slice(0, 500),
      String(actor || "admin").slice(0, 120),
      String(action || "").slice(0, 120),
      JSON.stringify(record),
      nowIso()
    ).run();
  } catch (err) {}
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

// Owner only preview. The header is read only for an authenticated OWNER and is
// ignored for every other plan, so no user can widen their own access.
function previewPlanFor(request, user) {
  const base = normalPlan(user && user.plan);
  if (base !== "OWNER") return base;
  const requested = String((request && request.headers.get("x-preview-tier")) || "").trim().toUpperCase();
  return PLANS.includes(requested) ? requested : base;
}

function huntOwnerAgencyEnabled(env, cfg) {
  if (cfg && typeof cfg.HUNT_OWNER_AGENCY_ENABLED === "boolean") return cfg.HUNT_OWNER_AGENCY_ENABLED;
  return String(env.HUNT_OWNER_AGENCY_ENABLED || "false") === "true";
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

function signedTimestampFresh(value, windowSeconds = SESSION_WINDOW_SECONDS) {
  const stamp = Date.parse(String(value || ""));
  return Number.isFinite(stamp) && Math.abs(Date.now() - stamp) <= windowSeconds * 1000;
}

async function consumeSignedNonce(env, prefix, nonce) {
  const raw = String(nonce || "").trim();
  if (!raw || raw.length > 128) return false;
  try {
    await env.DB.prepare("INSERT INTO sessions (nonce, user_id, created_at) VALUES (?, ?, ?)")
      .bind(prefix + ":" + raw, null, nowIso())
      .run();
  } catch (err) {
    return false;
  }
  try {
    await env.DB.prepare("DELETE FROM sessions WHERE created_at < ? AND nonce NOT LIKE 'revoked_session:%'")
      .bind(new Date(Date.now() - 7 * 86400000).toISOString())
      .run();
  } catch (err) {}
  return true;
}

async function verifyQuerySignature(url, secret, env, prefix = "query") {
  if (!secret) return "SESSION_HMAC_SECRET is not configured";
  const provided = String(url.searchParams.get("signature") || "").trim();
  if (!provided) return "request signature required";
  const expected = await hmacHex(secret, canonical(unsignedQuery(url)));
  if (!constantEqual(expected, provided)) return "request signature rejected";
  if (!signedTimestampFresh(url.searchParams.get("timestamp"))) return "request timestamp outside the 15 minute window";
  const nonce = String(url.searchParams.get("nonce") || "").trim();
  if (!nonce) return "request nonce required";
  if (env && env.DB) {
    const fresh = await consumeSignedNonce(env, prefix, nonce);
    if (!fresh) return "nonce replay rejected";
  }
  return "";
}

// ---------------------------------------------------------------- packs

function packProvenanceView(doc, row) {
  const pack = doc && typeof doc === "object" ? doc : {};
  const zones = safeList(pack.zones);
  const withCoords = zones.filter((zone) => parseCoordPair(zone && zone.coords)).length;
  const iso = discoveryPackCountry({ ...pack, slug: (row && row.slug) || pack.slug });
  const provided = pack.provenance && typeof pack.provenance === "object" ? pack.provenance : {};
  const validation = validatePackInput({ ...pack, slug: (row && row.slug) || pack.slug, name: pack.name || (row && row.name) });
  const state = !zones.length ? "registry_only" : withCoords === zones.length ? "geography_imported" : "geography_partial";
  return {
    ...pack,
    slug: (row && row.slug) || pack.slug,
    name: pack.name || (row && row.name) || "",
    currency: pack.currency || (row && row.currency) || "",
    country_code: iso || pack.country_code || "",
    provenance: {
      source: String(provided.source || pack.source || "owner_upload").slice(0, 120),
      source_url: String(provided.source_url || "").slice(0, 300),
      source_version: String(provided.source_version || provided.version || "unstated").slice(0, 80),
      license: String(provided.license || "owner_supplied_unstated").slice(0, 120),
      imported_at: (row && row.updated_at) || provided.imported_at || null,
      imported_by: String(provided.imported_by || "admin").slice(0, 120),
      checksum: String(provided.checksum || "").slice(0, 128),
      note: provided.note || "Provenance is shown as supplied by the pack owner. It is not independently verified unless a source URL and review are recorded.",
    },
    coverage: {
      country_code: iso || "",
      zone_count: zones.length,
      zones_with_coordinates: withCoords,
      coverage_state: state,
      provider_coverage_tested: false,
      note: "Coverage counts stored pack zones and coordinates. It does not claim that a live provider returns results in every zone.",
    },
    validation: {
      valid: validation.errors.length === 0,
      errors: validation.errors,
      validated_at: (row && row.updated_at) || null,
      checks: ["slug format", "name present", "zone name present", "coordinates inside lat/lng bounds", "country or ISO present"],
    },
  };
}

async function allPacks(env, ctx, allowedCountries) {
  // Edge Cache keeps D1 reads low: one cached pack document per tier bucket.
  const cacheKey = new Request(
    "https://rentasweep.internal/packs/" + (allowedCountries || "all"),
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
        "SELECT slug, name, currency, dial_code, pack_json, updated_at, COALESCE(status,'active') AS status, archived_at, archive_reason FROM country_packs WHERE COALESCE(status,'active') NOT IN ('archived','draft') AND slug IN (" +
          placeholders +
          ")"
      )
        .bind(...slugs)
        .all();
    }
  } else {
    rows = await env.DB.prepare(
      "SELECT slug, name, currency, dial_code, pack_json, updated_at, COALESCE(status,'active') AS status, archived_at, archive_reason FROM country_packs WHERE COALESCE(status,'active') NOT IN ('archived','draft')"
    ).all();
  }
  const packs = [];
  for (const row of rows.results || []) {
    try {
      packs.push(packProvenanceView(JSON.parse(row.pack_json), row));
    } catch (err) {
      packs.push(packProvenanceView({
        slug: row.slug,
        name: row.name,
        currency: row.currency,
        country_code: row.dial_code,
        zones: [],
      }, row));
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
  const archetypeType = (lead.archetype && lead.archetype.type) || detectArchetype("", lead.niche || "", siteUrl).type;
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
  // Local-business schema only applies to local sites. A SaaS or online store
  // without LocalBusiness JSON-LD is not a defect.
  if ((lead.missing_ai_schema === true || lead.missing_ai_schema === 1) && findingApplicability("NO_LOCAL_SCHEMA", archetypeType) !== "not_applicable") {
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
  const multi = ["branch", "outlet", "chain", "locations", "group of locations"]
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

function godTierExplanation(lead, score) {
  const rating = parseFloat(lead.rating || 0) || 0;
  const reviews = intOrZero(lead.reviews);
  const followers = intOrZero(lead.followers);
  const views = intOrZero(lead.views);
  const adPixels = safeList(lead.ad_pixels);
  const hasSite = Boolean(String(lead.site_url || lead.website || "").trim());
  const rules = [
    { id: "GOD_TRACK_C_AUDIENCE", met: String(lead.track) === "Track C" && (followers >= 1000 || views >= 5000), label: "Track C audience has 1,000+ followers or 5,000+ views", observed: { track: String(lead.track || ""), followers, views } },
    { id: "GOD_SCORE_AND_SIGNAL", met: score >= 88 && (adPixels.length > 0 || !hasSite), label: "Score is 88+ and the business either runs ad pixels or has no website", observed: { score, ad_pixels: adPixels.length, has_website: hasSite } },
    { id: "GOD_REPUTATION", met: rating >= 4.8 && reviews >= 40, label: "Rating is 4.8+ with at least 40 reviews", observed: { rating, reviews } },
  ];
  const matched = rules.find((rule) => rule.met) || null;
  return {
    qualified: Boolean(matched),
    tier_label: matched ? "GOD-TIER" : "STANDARD",
    label: matched ? "GOD-TIER" : "STANDARD",
    rule_id: matched ? matched.id : null,
    rule_label: matched ? matched.label : "No GOD-TIER qualification rule matched.",
    score,
    factors: rules.map((rule) => ({ id: rule.id, label: rule.label, met: rule.met, observed: rule.observed })),
    thresholds: { score: 88, rating: 4.8, reviews: 40, followers: 1000, views: 5000 },
    method: "Deterministic rules evaluated on the stored lead record; no model or hidden signal is used.",
  };
}

function isGodTier(lead, score) {
  return godTierExplanation(lead, score).qualified;
}

function scoreLead(input) {
  const lead = { ...(input || {}) };
  lead.friction_score = frictionScore(lead);
  lead.leak_summary = leakSummary(lead);
  lead.leak_count = defectList(lead).length;
  lead.capability_tier = lead.capability_tier || capabilityTier(lead);
  lead.score = baselineScore(lead);
  lead.god_explanation = godTierExplanation(lead, lead.score);
  lead.god = lead.god_explanation.qualified;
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

// New self-serve accounts start on a short PRO trial. When the end time passes
// the plan drops to FREE on the next request that loads the user. OWNER, FREE
// and manually upgraded accounts are never touched.
const TRIAL_MAX_DAYS = 90;
function trialEndIso(trialDays, now = Date.now()) {
  const days = Math.max(0, Math.min(TRIAL_MAX_DAYS, intOrZero(trialDays)));
  if (!days) return null;
  return new Date(now + days * 86400000).toISOString();
}
async function applyTrialExpiry(env, user) {
  if (!user) return user;
  const plan = normalPlan(user.plan);
  if (plan === "FREE" || plan === "OWNER") return user;
  const ends = Date.parse(String(user.trial_ends_at || ""));
  if (!Number.isFinite(ends) || ends > Date.now()) return user;
  try {
    await env.DB.prepare("UPDATE users SET plan = 'FREE' WHERE id = ? AND plan = ?").bind(user.id, plan).run();
  } catch (err) {}
  return { ...user, plan: "FREE" };
}

async function findUser(env, email, licenseKey) {
  const mail = String(email || "").trim().toLowerCase();
  let user = null;
  if (mail) {
    user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(mail).first();
  } else if (licenseKey) {
    user = await env.DB.prepare("SELECT * FROM users WHERE license_key = ?").bind(licenseKey).first();
  }
  return applyTrialExpiry(env, user);
}

function quotaFor(plan, user, cfg) {
  const today = todayUtc();
  const month = monthUtc();
  const bonus = Math.max(0, intOrZero(user && user.bonus_unlocks));
  let dailyUsed = intOrZero(user && user.daily_used);
  let monthlyUsed = intOrZero(user && user.monthly_used);
  if (String((user && user.daily_reset_at) || "").slice(0, 10) !== today) {
    dailyUsed = 0;
  }
  if (String((user && user.monthly_reset_at) || "").slice(0, 7) !== month) {
    monthlyUsed = 0;
  }
  const freeWindowHours = Math.max(1, intOrZero(cfg && cfg.FREE_WINDOW_HOURS) || 24);
  const windowedFree = plan === "FREE" && freeWindowHours !== 24;
  const burstLimitRaw = plan === "FREE" ? (windowedFree ? intOrZero(cfg && cfg.FREE_DAILY_CAP) : intOrZero(cfg && cfg.FREE_BURST_LIMIT)) : plan === "PRO" ? intOrZero(cfg && cfg.PRO_BURST_LIMIT) : 0;
  let burstWindowHours = Math.max(1, intOrZero(cfg && cfg.BURST_WINDOW_HOURS) || RUNTIME_DEFAULTS.BURST_WINDOW_HOURS);
  if (windowedFree) burstWindowHours = freeWindowHours;
  const burstLimit = burstLimitRaw > 0 ? burstLimitRaw + (windowedFree ? bonus : 0) : null;
  const monthlyProxy = user && hasNumericValue(user.custom_monthly_limit)
    ? Math.max(0, intOrZero(user.custom_monthly_limit))
    : plan === "FREE" ? intOrZero(cfg && cfg.FREE_MONTHLY_CAP)
      : plan === "PRO" ? intOrZero(cfg && cfg.PRO_MONTHLY_CAP)
        : plan === "AGENCY" ? intOrZero(cfg && cfg.AGENCY_FAIR_USE_CAP) : 0;
  const monthlyCap = monthlyProxy > 0 ? monthlyProxy + bonus : -1;
  const extras = { monthlyCap, burstLimit, burstWindowHours, windowedFree };
  if (plan === "OWNER") {
    return { limit: -1, used: dailyUsed, remaining: -1, dailyUsed, monthlyUsed, ...extras };
  }
  if (plan === "AGENCY") {
    const remaining = monthlyCap >= 0 ? Math.max(0, monthlyCap - monthlyUsed) : -1;
    return { limit: monthlyCap >= 0 ? monthlyCap : -1, used: monthlyUsed, remaining, dailyUsed, monthlyUsed, ...extras };
  }
  const proxy = plan === "PRO"
    ? ((user && hasNumericValue(user.custom_monthly_limit))
        ? Math.max(0, intOrZero(user.custom_monthly_limit))
        : Math.max(0, cfg ? intOrZero(cfg.PRO_MONTHLY_CAP) : PRO_MONTHLY))
    : ((user && hasNumericValue(user.custom_daily_limit))
        ? Math.max(0, intOrZero(user.custom_daily_limit))
        : Math.max(0, cfg ? intOrZero(cfg.FREE_DAILY_CAP) : FREE_DAILY));
  const limit = proxy + bonus;
  if (plan === "PRO") {
    const effective = monthlyCap >= 0 ? Math.min(limit, monthlyCap) : limit;
    return { limit: effective, used: monthlyUsed, remaining: Math.max(0, effective - monthlyUsed), dailyUsed, monthlyUsed, ...extras };
  }
  const planRemaining = Math.max(0, limit - dailyUsed);
  const cappedByMonth = monthlyCap >= 0 ? Math.max(0, monthlyCap - monthlyUsed) : planRemaining;
  return { limit, used: dailyUsed, remaining: Math.min(planRemaining, cappedByMonth), dailyUsed, monthlyUsed, ...extras };
}

// Atomic, reset-aware counter increment. No read-then-write race: the reset is
// evaluated inside the UPDATE using SQLite's current stored values.
async function bumpUsage(env, user, plan, unlockedCount, godCount = 0) {
  const today = todayUtc();
  const month = monthUtc();
  const n = Math.max(0, intOrZero(unlockedCount));
  const g = Math.max(0, intOrZero(godCount));
  await env.DB.prepare(
    "UPDATE users SET " +
      "daily_used = CASE WHEN substr(COALESCE(daily_reset_at,''),1,10) = ? THEN daily_used + ? ELSE ? END, daily_reset_at = ?, " +
      "monthly_used = CASE WHEN substr(COALESCE(monthly_reset_at,''),1,7) = ? THEN monthly_used + ? ELSE ? END, monthly_reset_at = ?, " +
      "god_tier_used = god_tier_used + ? WHERE id = ?"
  )
    .bind(today, n, n, today, month, n, n, month, g, user.id)
    .run();
  const fresh = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
  const quota = quotaFor(plan, fresh || user);
  return { daily_used: quota.dailyUsed, monthly_used: quota.monthlyUsed };
}

// Server-side admission + atomic increment for lead acceptance. Returns ok:false
// without changing counters when a cap, burst window or GOD-TIER allowance is
// already spent (for example by a parallel request).
async function bumpUsageGuarded(env, plan, user, cfg, unlockedCount, godCount = 0) {
  const today = todayUtc();
  const month = monthUtc();
  const n = Math.max(0, intOrZero(unlockedCount));
  const g = Math.max(0, intOrZero(godCount));
  const quota = quotaFor(plan, user, cfg);
  const dailyLimit = plan === "FREE" && !quota.windowedFree ? quota.limit : -1;
  if (quota.burstLimit != null && (quota.windowedFree || plan === "PRO")) {
    const windowStart = new Date(Date.now() - quota.burstWindowHours * 3600000).toISOString();
    const windowTotals = await ledgerTotals(env, user.id, windowStart);
    if (windowTotals.available && windowTotals.total + n > quota.burstLimit) return { ok: false, quota };
  }
  const monthlyLimit = quota.monthlyCap >= 0 ? quota.monthlyCap : plan === "PRO" ? quota.limit : -1;
  const godLimit = g > 0 ? godLimitFor(plan, user, cfg) : -1;
  const result = await env.DB.prepare(
    "UPDATE users SET " +
      "daily_used = CASE WHEN substr(COALESCE(daily_reset_at,''),1,10) = ? THEN daily_used + ? ELSE ? END, daily_reset_at = ?, " +
      "monthly_used = CASE WHEN substr(COALESCE(monthly_reset_at,''),1,7) = ? THEN monthly_used + ? ELSE ? END, monthly_reset_at = ?, " +
      "god_tier_used = god_tier_used + ? WHERE id = ? " +
      "AND (? < 0 OR (CASE WHEN substr(COALESCE(daily_reset_at,''),1,10) = ? THEN daily_used ELSE 0 END) + ? <= ?) " +
      "AND (? < 0 OR (CASE WHEN substr(COALESCE(monthly_reset_at,''),1,7) = ? THEN monthly_used ELSE 0 END) + ? <= ?) " +
      "AND (? < 0 OR god_tier_used + ? <= ?)"
  )
    .bind(
      today, n, n, today, month, n, n, month, g, user.id,
      dailyLimit, today, n, dailyLimit,
      monthlyLimit, month, n, monthlyLimit,
      godLimit, g, godLimit
    )
    .run();
  const changed = intOrZero(result.meta && result.meta.changes) > 0;
  const fresh = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
  return { ok: changed, quota: quotaFor(plan, fresh || user, cfg) };
}

// One ledger row per billable event. The idempotency key makes retries, replays
// and duplicate deliveries safe: a second insert changes 0 rows and is not charged.
async function recordUsageEvent(env, event) {
  const now = nowIso();
  try {
    const result = await env.DB.prepare(
      "INSERT OR IGNORE INTO usage_ledger (user_id, branch_id, event_type, meter, quantity, lead_id, job_id, idempotency_key, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(
        event.userId, event.branchId || null, String(event.eventType || "lead_accepted"),
        String(event.meter || "accepted_unique_leads"), Math.max(0, intOrZero(event.quantity) || 1),
        event.leadId || null, event.jobId || null, String(event.idempotencyKey || ""),
        JSON.stringify(event.meta || {}), now
      )
      .run();
    return { recorded: intOrZero(result.meta && result.meta.changes) > 0, available: true };
  } catch (err) {
    // Older deployments without the table still enforce quota through users.
    return { recorded: false, available: false };
  }
}

// Stable identity for a scored lead on the legacy CLI path. The same business
// keeps the same key across sweeps, so retries and duplicate submissions do not
// charge again. Missing identity fields fall back to a per-request index.
function legacyLeadIdentity(lead) {
  const src = lead || {};
  const website = src.website || src.site_url || src.url || "";
  return String(
    src.place_hash || src.place_id || src.key || src.normalized_domain ||
    (website ? normalizedDomain(website) : "") ||
    (src.phone ? String(src.phone).replace(/\D/g, "") : "") ||
    src.business_name || src.name || src.title || ""
  ).trim().toLowerCase();
}

async function usageSnapshot(env, plan, user, cfg) {
  const quota = quotaFor(plan, user, cfg);
  const windowStart = new Date(Date.now() - quota.burstWindowHours * 3600000).toISOString();
  let burstUsed = null;
  let acceptedMonth = null;
  if (quota.burstLimit != null || plan !== "OWNER") {
    try {
      if (quota.burstLimit != null) {
        const row = await env.DB.prepare(
          "SELECT COALESCE(SUM(quantity), 0) AS total FROM usage_ledger WHERE user_id = ? AND meter = 'accepted_unique_leads' AND event_type <> 'admin_adjustment' AND created_at >= ?"
        ).bind(user.id, windowStart).first();
        burstUsed = intOrZero(row && row.total);
      }
      if (plan === "AGENCY") {
        const monthStart = monthUtc() + "-01T00:00:00.000Z";
        const row = await env.DB.prepare(
          "SELECT COALESCE(SUM(quantity), 0) AS total FROM usage_ledger WHERE user_id = ? AND meter = 'accepted_unique_leads' AND event_type <> 'admin_adjustment' AND created_at >= ?"
        ).bind(user.id, monthStart).first();
        acceptedMonth = intOrZero(row && row.total);
      }
    } catch (err) {
      burstUsed = null;
    }
  }
  let remaining = quota.remaining;
  if (quota.windowedFree) {
    const burstRem = quota.burstLimit != null && burstUsed != null ? Math.max(0, quota.burstLimit - burstUsed) : null;
    const monthRem = quota.monthlyCap >= 0 ? Math.max(0, quota.monthlyCap - quota.monthlyUsed) : -1;
    if (burstRem != null) remaining = monthRem >= 0 ? Math.min(burstRem, monthRem) : burstRem;
  }
  const proposal = PLAN_PROPOSAL[plan] || null;
  return {
    plan,
    enforcement: "server",
    authority: "users.daily_used + users.monthly_used guarded admission counters, shared by web and CLI; usage_ledger is the idempotent audit trail",
    source: "shared_quota_v1",
    daily_limit: plan === "FREE" || plan === "AGENCY" || plan === "OWNER" ? quota.limit : null,
    daily_used: quota.dailyUsed,
    monthly_limit: quota.monthlyCap >= 0 ? quota.monthlyCap : plan === "PRO" ? quota.limit : null,
    monthly_used: quota.monthlyUsed,
    remaining,
    windowed_allowance: quota.windowedFree,
    allowance_window_hours: quota.burstWindowHours,
    god_limit: godLimitFor(plan, user, cfg),
    god_used: intOrZero(user && user.god_tier_used),
    burst_limit: quota.burstLimit,
    burst_used: burstUsed,
    burst_remaining: quota.burstLimit != null && burstUsed != null ? Math.max(0, quota.burstLimit - burstUsed) : null,
    burst_window_hours: quota.burstWindowHours,
    ledger_accepted_this_month: acceptedMonth,
    proposal,
    proposal_enforced: {
      monthly: quota.monthlyCap >= 0 && ((plan === "FREE" && !(user && hasNumericValue(user.custom_monthly_limit))) || plan === "PRO" || plan === "AGENCY"),
      burst: quota.burstLimit != null,
    },
  };
}

function monthStartIso() {
  return monthUtc() + "-01T00:00:00.000Z";
}

function dayStartIso() {
  return todayUtc() + "T00:00:00.000Z";
}

// Ledger sum for one account and meter since a timestamp. Returns available:false
// when the ledger table does not exist yet on an older deployment.
async function ledgerTotals(env, userId, sinceIso) {
  try {
    const row = await env.DB.prepare(
      "SELECT COALESCE(SUM(quantity), 0) AS total, COUNT(*) AS entries FROM usage_ledger WHERE user_id = ? AND meter = 'accepted_unique_leads' AND event_type <> 'admin_adjustment' AND created_at >= ?"
    ).bind(userId, sinceIso).first();
    return { available: true, total: intOrZero(row && row.total), entries: intOrZero(row && row.entries) };
  } catch (err) {
    return { available: false, total: null, entries: null };
  }
}

// Compare the admission counters with the ledger for the current UTC day and month.
async function usageReconcileFor(env, user, cfg) {
  const plan = normalPlan(user.plan);
  const quota = quotaFor(plan, user, cfg);
  const month = await ledgerTotals(env, user.id, monthStartIso());
  const day = await ledgerTotals(env, user.id, dayStartIso());
  // An audited adjustment resets the drift baseline: after it, the counter is
  // expected to equal the post-adjustment counter plus new metered consumption.
  let baseline = null;
  try {
    const row = await env.DB.prepare(
      "SELECT meta_json, created_at, quantity FROM usage_ledger WHERE user_id = ? AND event_type = 'admin_adjustment' AND created_at >= ? ORDER BY id DESC LIMIT 1"
    ).bind(user.id, monthStartIso()).first();
    if (row) {
      let meta = {};
      try { meta = JSON.parse(row.meta_json || "{}") || {}; } catch (err) { meta = {}; }
      if (meta.baseline && typeof meta.baseline === "object") baseline = { ...meta.baseline, created_at: row.created_at, quantity: row.quantity };
    }
  } catch (err) { baseline = null; }
  let expectedMonth = month.total;
  if (month.available && baseline && Number.isFinite(Number(baseline.counter_monthly)) && Number.isFinite(Number(baseline.ledger_monthly))) {
    expectedMonth = Number(baseline.counter_monthly) + (month.total - Number(baseline.ledger_monthly));
  }
  let expectedDay = day.total;
  if (day.available && baseline && String(baseline.at || baseline.created_at || "") >= dayStartIso() && Number.isFinite(Number(baseline.counter_daily)) && Number.isFinite(Number(baseline.ledger_daily))) {
    expectedDay = Number(baseline.counter_daily) + (day.total - Number(baseline.ledger_daily));
  }
  const monthDelta = month.available ? quota.monthlyUsed - expectedMonth : null;
  const dayDelta = day.available ? quota.dailyUsed - expectedDay : null;
  return {
    user_id: user.id,
    email: user.email,
    plan,
    status: user.status || "active",
    counter_daily: quota.dailyUsed,
    counter_monthly: quota.monthlyUsed,
    ledger_daily: day.total,
    ledger_monthly: month.total,
    expected_daily: expectedDay,
    expected_monthly: expectedMonth,
    adjustment_applied: baseline ? { quantity: baseline.quantity, at: baseline.created_at } : null,
    ledger_available: month.available,
    delta_daily: dayDelta,
    delta_monthly: monthDelta,
    matched: month.available ? (monthDelta === 0 && dayDelta === 0) : null,
    daily_limit: plan === "FREE" ? quota.limit : (plan === "AGENCY" || plan === "OWNER" ? quota.limit : null),
    monthly_limit: quota.monthlyCap >= 0 ? quota.monthlyCap : plan === "PRO" ? quota.limit : null,
    burst_limit: quota.burstLimit,
    god_used: intOrZero(user.god_tier_used),
    god_limit: godLimitFor(plan, user, cfg),
    month: monthUtc(),
  };
}

async function adminProviderSummary(env, cfg) {
  const providers = providerPublicView(env);
  const checks = diagnosticChecks(env, cfg);
  const stats = {};
  for (const p of providers) {
    stats[p.id] = { attempts: 0, ok: 0, errors: 0, empty: 0, skipped: 0, last_attempt_at: null, last_success_at: null, last_error_at: null, last_error: "" };
  }
  try {
    const rows = await env.DB.prepare("SELECT result_json, created_at FROM jobs WHERE job_type = 'discovery' ORDER BY id DESC LIMIT 100").all();
    for (const row of rows.results || []) {
      let result = {};
      try { result = JSON.parse(row.result_json || "{}") || {}; } catch (err) { result = {}; }
      for (const attempt of safeList(result.provider_attempts)) {
        const id = String(attempt.provider || "");
        if (!stats[id]) continue;
        const item = stats[id];
        item.attempts += 1;
        if (!item.last_attempt_at || String(row.created_at) > String(item.last_attempt_at)) item.last_attempt_at = row.created_at;
        if (attempt.status === "ok") {
          item.ok += 1;
          if (!item.last_success_at || String(row.created_at) > String(item.last_success_at)) item.last_success_at = row.created_at;
        } else if (attempt.status === "error") {
          item.errors += 1;
          item.last_error = String(attempt.error || "provider error").slice(0, 200);
          item.last_error_at = row.created_at;
        } else if (attempt.status === "empty") item.empty += 1;
        else if (attempt.status === "skipped") item.skipped += 1;
      }
    }
  } catch (err) {}
  const checkKeys = { serper: "serper", serpapi: "serpapi", duckduckgo: null };
  return providers.map((p) => {
    const checkKey = checkKeys[p.id];
    const check = checkKey ? checks[checkKey] : {
      configured: Boolean(p.free), verified: false, status: p.free ? "free_fallback_not_verified" : "not_configured",
      note: p.free ? "Free fallback is never called by diagnostics. Recent job attempts are shown separately." : "Not configured.",
    };
    return { ...p, verified: Boolean(check.verified), check, recent: stats[p.id] || null };
  });
}

function validatePackInput(pack) {
  const errors = [];
  if (!pack || typeof pack !== "object" || Array.isArray(pack)) return { errors: ["pack must be an object"] };
  const slug = String(pack.slug || "").trim();
  if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(slug)) errors.push("slug must be 2 to 40 lowercase letters, digits, dash or underscore");
  if (!String(pack.name || "").trim()) errors.push("name is required");
  const zones = safeList(pack.zones);
  zones.forEach((zone, index) => {
    if (!zone || typeof zone !== "object" || Array.isArray(zone)) { errors.push("zones[" + index + "] must be an object"); return; }
    if (!String(zone.name || "").trim()) errors.push("zones[" + index + "].name is required");
    if (zone.coords) {
      const match = String(zone.coords).trim().match(/^@?(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?)z)?$/i);
      if (!match || Math.abs(parseFloat(match[1])) > 90 || Math.abs(parseFloat(match[2])) > 180) {
        errors.push("zones[" + index + "].coords must be valid lat,lng bounds");
      }
    }
  });
  const iso = discoveryPackCountry(pack);
  const country = String(pack.country || "").trim();
  if (!country && !iso) errors.push("country name, ISO code or a slug ending in ISO code is required");
  return { errors, coverage_state: zones.length ? "geography_imported" : "registry_only" };
}

async function dncBlocked(env, userId, domain, phone) {
  const { domains, phones } = await dncSets(env, userId);
  const dom = String(domain || "").toLowerCase();
  if (dom && domains.has(dom)) return true;
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return false;
  for (const item of phones) {
    if (String(item || "").replace(/\D/g, "") === digits) return true;
  }
  return false;
}

async function filterDncRows(env, userId, rows) {
  const { domains, phones } = await dncSets(env, userId);
  const digits = new Set();
  for (const phone of phones) {
    const value = String(phone || "").replace(/\D/g, "");
    if (value) digits.add(value);
  }
  const kept = [];
  let excluded = 0;
  for (const row of rows) {
    const dom = normalizedDomain(row.normalized_domain || row.website || "");
    const phone = String(row.phone || "").replace(/\D/g, "");
    if ((dom && domains.has(dom)) || (phone && digits.has(phone))) {
      excluded += 1;
    } else {
      kept.push(row);
    }
  }
  return { rows: kept, excluded };
}

async function registerDevice(env, user, deviceHash, deviceName, cfg) {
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
    if (existing.revoked_at) {
      return { ok: false, error: "This device was revoked. Ask support to reset a device." };
    }
    await env.DB.prepare(
      "UPDATE devices SET last_seen_at = ? WHERE device_hash = ?"
    )
      .bind(nowIso(), deviceHash)
      .run();
    return { ok: true, trial_claimed: intOrZero(existing.trial_claimed) };
  }
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM devices WHERE user_id = ? AND revoked_at IS NULL"
  )
    .bind(user.id)
    .first();
  if (intOrZero(count && count.total) >= deviceLimitFor(user, cfg)) {
    return { ok: false, error: "Device limit reached. Ask support to reset a device." };
  }
  await env.DB.prepare(
    "INSERT INTO devices (device_hash, user_id, device_name, trial_claimed, last_seen_at) VALUES (?, ?, ?, 0, ?)"
  )
    .bind(deviceHash, user.id, String(deviceName || "unknown").slice(0, 60), nowIso())
    .run();
  return { ok: true, trial_claimed: 0 };
}

async function ensureUser(env, payload, cfg) {
  const mail = String(payload.email || "").trim().toLowerCase();
  if (!mail) {
    return { error: "email is required" };
  }
  let user = await findUser(env, mail);
  if (!user) {
    const license = String(payload.license_key || "").trim();
    const referral = String(payload.referral_code || "").trim();
    const ownCode = "RS-REF-" + randomHex(2).toUpperCase();
    const defaultDevices = cfg ? Math.max(1, Math.min(50, intOrZero(cfg.DEFAULT_MAX_DEVICES) || RUNTIME_DEFAULTS.DEFAULT_MAX_DEVICES)) : RUNTIME_DEFAULTS.DEFAULT_MAX_DEVICES;
    await env.DB.prepare(
      "INSERT INTO users (email, name, plan, max_devices, license_key, allowed_countries, referral_code, referred_by, created_at) " +
        "VALUES (?, ?, 'FREE', ?, ?, '', ?, ?, ?)"
    )
      .bind(
        mail,
        String(payload.name || "").slice(0, 80),
        defaultDevices,
        license || null,
        ownCode,
        String(payload.referred_by || referral || "") || null,
        nowIso()
      )
      .run();
    user = await findUser(env, mail);
  }
  return { user };
}

// ---------------------------------------------------------------- sessions

async function handleSession(env, ctx, request) {
  const cfg = await runtimeConfig(env);
  let payload;
  try {
    payload = await request.json();
  } catch (err) {
    return json({ ok: false, error: "invalid json" }, 400);
  }
  const secret = await signingSecretFor(env, request, payload);
  if (!secret) {
    return json({ ok: false, error: "Signing secret is not configured" }, 503);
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

  const { user, error } = await ensureUser(env, payload, cfg);
  if (error) {
    return json({ ok: false, error }, 400);
  }
  if (isAccountBlocked(user)) {
    return json({ ok: false, error: "account inactive or not verified" }, 403);
  }

  const device = await registerDevice(env, user, deviceHash, payload.device_name, cfg);
  if (!device.ok) {
    return json({ ok: false, error: device.error }, 403);
  }

  const plan = normalPlan(user.plan);
  const quota = quotaFor(plan, user, cfg);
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
      unlocked_per_day: plan === "FREE" ? intOrZero(cfg.FREE_DAILY_CAP) : null,
      monthly_cap: plan === "PRO" ? intOrZero(cfg.PRO_MONTHLY_CAP) : null,
      monthly_cap_effective: quota.monthlyCap >= 0 ? quota.monthlyCap : null,
      burst_limit: quota.burstLimit,
      burst_window_hours: quota.burstWindowHours,
      enforcement: "server",
    },
    billing_config: billingConfig(env, plan, cfg),
    providers: (() => { const p = discoveryProviders(env); return { serper: p.serper.configured, serpapi: p.serpapi.configured, duckduckgo: true }; })(),
    devices: {
      bound: deviceLimitFor(user, cfg),
      reset_hint: "Ask support to reset a device slot.",
    },
    latest_version: String(env.LATEST_VERSION || "1.0.0"),
    update_notice: String(cfg.UPDATE_NOTICE || ""),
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
    env.DB.prepare("DELETE FROM sessions WHERE created_at < ? AND nonce NOT LIKE 'revoked_session:%'").bind(
      new Date(Date.now() - 7 * 86400000).toISOString()
    ),
    env.DB.prepare(
      "UPDATE users SET daily_used = ?, daily_reset_at = ?, monthly_used = ?, monthly_reset_at = ? WHERE id = ?"
    ).bind(quota.dailyUsed, todayUtc(), quota.monthlyUsed, monthUtc(), user.id),
  ]);

  return json({ ok: true, payload: signed, signature, latest_version: signed.latest_version });
}

// Manual payment rails. Prices stay in billing_config; these are the send-to
// details an owner fills in per deployment. No secret is exposed here.
// SUPPORT_EMAIL is the public support contact (rentasweep.app@gmail.com).
function paymentMethods(env, cfg) {
  return {
    bkash: { currency: "BDT", label: "bKash Send Money", number: cfgString(env, cfg, "PAY_BKASH_NUMBER", "") },
    nagad: { currency: "BDT", label: "Nagad Send Money", number: cfgString(env, cfg, "PAY_NAGAD_NUMBER", "") },
    usdt: { currency: "USD", label: "USDT", network: cfgString(env, cfg, "PAY_USDT_NETWORK", "TRC20"), address: cfgString(env, cfg, "PAY_USDT_ADDRESS", "") },
    payoneer: { currency: "USD", label: "Payoneer", email: cfgString(env, cfg, "PAY_PAYONEER_EMAIL", "") },
  };
}

// Manual rails in the shape the v2 portal reads: name, copyable account and a
// short note. Empty rails stay empty and say so. The Payoneer rail uses
// PAY_PAYONEER_EMAIL (the current support Gmail), never the old support@ address.
function paymentRails(env, cfg) {
  const m = paymentMethods(env, cfg);
  const contactNote = "Not configured yet.";
  const rail = (name, account, configuredNote, currency, allowEmail) => {
    const raw = String(account || "").trim();
    const value = !allowEmail && raw.includes("@") ? "" : raw;
    return {
      name,
      account: value,
      number: value,
      configured: Boolean(value),
      note: value ? configuredNote : contactNote,
      currency,
      enabled: true,
    };
  };
  return [
    rail("bKash", m.bkash.number, "Send Money, then submit the transaction ID in your upgrade request.", "BDT"),
    rail("Nagad", m.nagad.number, "Send Money, then submit the transaction ID in your upgrade request.", "BDT"),
    rail("USDT", m.usdt.address, "Send on the " + m.usdt.network + " network only.", "USD"),
    rail("Payoneer", m.payoneer.email, "Send the Payoneer payment, then submit the transaction ID in your upgrade request.", "USD", true),
  ];
}

// Curated niche labels for Discovery suggestions. They are a starting list, not
// a claim about search volume or popularity.
const NICHE_SUGGESTIONS = [
  "Dentist", "Dental clinic", "Orthodontist", "Dermatologist", "Skin clinic", "Physiotherapy clinic", "Medical clinic",
  "Veterinary clinic", "Hair salon", "Barber shop", "Nail salon", "Spa", "Massage therapy", "Gym", "Yoga studio",
  "Pilates studio", "Restaurant", "Cafe", "Coffee shop", "Bakery", "Pizza restaurant", "Catering service", "Law firm",
  "Accounting firm", "Real estate agency", "Architecture firm", "Interior design studio", "Marketing agency", "Photographer",
  "Wedding photographer", "Auto repair shop", "Car detailing", "Driving school", "Tutoring center", "Language school",
  "Childcare center", "Plumber", "Electrician", "HVAC service", "Roofing contractor", "Landscaping service",
  "Cleaning service", "Moving company", "Travel agency", "Hotel", "Guest house", "Tailor", "Jewelry store",
  "Furniture store", "Electronics store", "Pet grooming", "Florist", "Event planner", "Insurance broker",
  "Financial advisor", "Tax consultant",
];

const FEATURE_STATES = ["live", "hold", "later", "off"];
const FEATURE_STATE_LABELS = { live: "Live", hold: "Paused", later: "Coming later", off: "Not included" };
const FEATURE_ROLLOUT_KEY = "feature_rollout_json";
const FEATURE_CATALOG = [
  { key: "web_discovery", label: "Web discovery", description: "Find businesses by country, city and niche from Discovery.", tiers: { FREE: "live", PRO: "live", AGENCY: "live" } },
  { key: "cli_handoff", label: "Send plan to CLI", description: "Hand a Discovery plan to the terminal.", tiers: { FREE: "live", PRO: "live", AGENCY: "live" } },
  { key: "audits", label: "Website audits", description: "Friction score, findings and re-audits for each lead.", tiers: { FREE: "live", PRO: "live", AGENCY: "live" } },
  { key: "proof_cards", label: "Proof Cards", description: "Shareable public report for each audited lead.", tiers: { FREE: "live", PRO: "live", AGENCY: "live" } },
  { key: "social_proof", label: "Social source evidence", description: "Round social icons and the 'How we found it' proof in the lead drawer.", tiers: { FREE: "live", PRO: "live", AGENCY: "live" } },
  { key: "cli_sync", label: "CLI workspace sync", description: "Sync batches from the terminal into the workspace.", tiers: { FREE: "live", PRO: "live", AGENCY: "live" } },
  { key: "proof_branding", label: "Proof Card branding", description: "Agency name, contact and booking link on Proof Cards.", tiers: { FREE: "off", PRO: "live", AGENCY: "live" } },
  { key: "export", label: "CSV / JSON export", description: "Export leads with their findings.", tiers: { FREE: "off", PRO: "live", AGENCY: "live" } },
  { key: "scheduled_runs", label: "Scheduled discovery runs", description: "Repeat a Discovery plan automatically.", tiers: { FREE: "off", PRO: "live", AGENCY: "live" } },
  { key: "webhooks", label: "Webhooks", description: "Send new lead events to your own URL.", tiers: { FREE: "off", PRO: "off", AGENCY: "live" } },
  { key: "hunt_owner", label: "Decision maker lookup", description: "Find public decision maker profiles.", tiers: { FREE: "off", PRO: "off", AGENCY: "live" } },
  { key: "branches", label: "Agency branches and members", description: "Branch profiles, team seats and booking links.", tiers: { FREE: "off", PRO: "off", AGENCY: "live" } },
  { key: "lead_filters", label: "Advanced lead filters", description: "Lead requirements for Discovery and lead filters: website gap, minimum rating, minimum review count, WhatsApp verified, reception or landline and email found. Set a plan to Live, Paused, Coming later or Not included here.", tiers: { FREE: "off", PRO: "live", AGENCY: "live" } },
  { key: "lead_sort", label: "Advanced lead sorting", description: "Sort leads by most reviews, highest rating or lowest friction first.", tiers: { FREE: "off", PRO: "live", AGENCY: "live" } },
];
let featureRolloutCache = { db: null, at: 0, value: null };

function defaultFeatureRollout() {
  const out = {};
  for (const f of FEATURE_CATALOG) out[f.key] = { ...f.tiers };
  return out;
}

async function readFeatureRollout(env) {
  const db = env && env.DB;
  const now = Date.now();
  if (featureRolloutCache.db === db && featureRolloutCache.value && now - featureRolloutCache.at < 2000) return featureRolloutCache.value;
  const value = defaultFeatureRollout();
  try {
    const row = db && typeof db.prepare === "function" ? await db.prepare("SELECT value FROM meta WHERE key = ?").bind(FEATURE_ROLLOUT_KEY).first() : null;
    const parsed = row && row.value ? JSON.parse(row.value) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const f of FEATURE_CATALOG) {
        const entry = parsed[f.key];
        if (!entry || typeof entry !== "object") continue;
        for (const plan of ["FREE", "PRO", "AGENCY"]) {
          if (FEATURE_STATES.includes(entry[plan])) value[f.key][plan] = entry[plan];
        }
      }
    }
  } catch (err) {}
  featureRolloutCache = { db, at: now, value };
  return value;
}

function featureTierState(rollout, key, plan) {
  if (plan === "OWNER") return "live";
  const entry = rollout && rollout[key];
  const state = entry && entry[plan];
  return FEATURE_STATES.includes(state) ? state : "off";
}

function featureAllowedFor(user, plan, key, rollout, fallback = false) {
  const overrides = featureOverridesFor(user);
  if (Object.prototype.hasOwnProperty.call(overrides, key) && typeof overrides[key] === "boolean") return overrides[key];
  if (plan === "OWNER") return true;
  if (!rollout || !rollout[key]) return Boolean(fallback);
  const state = featureTierState(rollout, key, plan);
  if (state === "live") return true;
  if (overrides.tester === true && state !== "off") return true;
  return false;
}

function featureStateForUser(user, plan, key, rollout) {
  const overrides = featureOverridesFor(user);
  if (Object.prototype.hasOwnProperty.call(overrides, key) && typeof overrides[key] === "boolean") return overrides[key] ? "live" : "off";
  if (plan === "OWNER") return "live";
  const state = featureTierState(rollout, key, plan);
  if (overrides.tester === true && state !== "off") return "live";
  return state;
}

function planPriceUsd(label, fallback) {
  const match = /(\d+(?:\.\d+)?)/.exec(String(label || ""));
  return match ? Number(match[1]) : fallback;
}

function planAllowanceFor(id, cfg) {
  const c = cfg || RUNTIME_DEFAULTS;
  const money = (n) => Number(n).toLocaleString("en-US");
  if (id === "FREE") {
    const cap = Math.max(0, intOrZero(c.FREE_DAILY_CAP));
    const windowHours = Math.max(1, intOrZero(c.FREE_WINDOW_HOURS) || 24);
    const runsPerDay = Math.max(1, Math.floor(24 / windowHours));
    const perMonth = cap * runsPerDay * 30;
    const unit = windowHours === 24 ? "day" : `${windowHours} hours`;
    return { amount: cap, window_hours: windowHours, per_day: cap * runsPerDay, per_month: perMonth, unlimited: false, text: `${cap} lead${cap === 1 ? "" : "s"} every ${unit === "day" ? "day" : windowHours + " hours"} (about ${money(perMonth)} a month)`, short: windowHours === 24 ? `${cap}/day` : `${cap}/${windowHours}h` };
  }
  if (id === "PRO") {
    const monthly = Math.max(0, intOrZero(c.PRO_MONTHLY_CAP));
    const burst = Math.max(0, intOrZero(c.PRO_BURST_LIMIT));
    const windowHours = Math.max(1, intOrZero(c.BURST_WINDOW_HOURS) || 12);
    const text = burst > 0 ? `Up to ${money(burst)} leads every ${windowHours} hours and ${money(monthly)} a month` : `${money(monthly)} leads a month`;
    return { amount: burst > 0 ? burst : monthly, window_hours: burst > 0 ? windowHours : 0, per_day: null, per_month: monthly, unlimited: false, text, short: burst > 0 ? `${money(burst)}/${windowHours}h + ${money(monthly)}/mo` : `${money(monthly)}/mo` };
  }
  const fair = Math.max(0, intOrZero(c.AGENCY_FAIR_USE_CAP));
  if (fair > 0) return { amount: fair, window_hours: 0, per_day: null, per_month: fair, unlimited: false, text: `${money(fair)} leads a month`, short: `${money(fair)}/mo` };
  return { amount: 0, window_hours: 0, per_day: null, per_month: null, unlimited: true, text: "No lead cap (fair use applies)", short: "No cap" };
}

function planCatalog(cfg, rollout) {
  const c = cfg || RUNTIME_DEFAULTS;
  const roll = rollout || defaultFeatureRollout();
  const featuresFor = (id) => {
    const out = {};
    const states = {};
    for (const f of FEATURE_CATALOG) {
      const state = id === "OWNER" ? "live" : featureTierState(roll, f.key, id);
      out[f.key] = state === "live";
      states[f.key] = state;
    }
    return { out, states };
  };
  const proPrice = String(c.PRICE_PRO || "$29/mo");
  const agencyPrice = String(c.PRICE_AGENCY || "$79/mo");
  const freeFeatures = featuresFor("FREE");
  const proFeatures = featuresFor("PRO");
  const agencyFeatures = featuresFor("AGENCY");
  return [
    {
      id: "FREE",
      name: "Free",
      price: "$0",
      price_usd: 0,
      interval: "forever",
      audience: "Try the full workflow on a small allowance.",
      allowance: planAllowanceFor("FREE", c),
      limits: { daily_cap: (intOrZero(c.FREE_WINDOW_HOURS) || 24) === 24 ? intOrZero(c.FREE_DAILY_CAP) : 0, window_cap: intOrZero(c.FREE_DAILY_CAP), window_hours: Math.max(1, intOrZero(c.FREE_WINDOW_HOURS) || 24), monthly_cap: intOrZero(c.FREE_MONTHLY_CAP), god_cap: 0 },
      features: freeFeatures.out,
      feature_states: freeFeatures.states,
    },
    {
      id: "PRO",
      name: "Pro",
      price: proPrice,
      price_usd: planPriceUsd(proPrice, 29),
      interval: "month",
      audience: "For freelancers who send proof-backed outreach every day.",
      allowance: planAllowanceFor("PRO", c),
      limits: { daily_cap: 0, monthly_cap: intOrZero(c.PRO_MONTHLY_CAP), god_cap: intOrZero(c.PRO_GOD_CAP), burst_cap: intOrZero(c.PRO_BURST_LIMIT), window_hours: Math.max(1, intOrZero(c.BURST_WINDOW_HOURS) || 12) },
      features: proFeatures.out,
      feature_states: proFeatures.states,
    },
    {
      id: "AGENCY",
      name: "Agency",
      price: agencyPrice,
      price_usd: planPriceUsd(agencyPrice, 79),
      interval: "month",
      audience: "For agencies that manage branches, clients and more volume.",
      allowance: planAllowanceFor("AGENCY", c),
      limits: { daily_cap: 0, monthly_cap: intOrZero(c.AGENCY_FAIR_USE_CAP), god_cap: intOrZero(c.AGENCY_GOD_CAP) },
      features: agencyFeatures.out,
      feature_states: agencyFeatures.states,
    },
  ];
}

function billingConfig(env, plan, cfg) {
  return {
    plans: {
      free: "$0 lifetime",
      pro: cfgString(env, cfg, "PRICE_PRO", "$29/mo"),
      agency: cfgString(env, cfg, "PRICE_AGENCY", "$79/mo"),
    },
    gateway: String(env.GATEWAY || "lemonsqueezy"),
    checkout_url: String(env.CHECKOUT_URL || ""),
    payment_instructions: cfgString(env, cfg, "PAYMENT_INSTRUCTIONS", "Pick a payment rail, send the amount for your plan, then submit the transaction ID in the upgrade dialog."),
    payment_methods: paymentMethods(env, cfg),
    plan,
  };
}

// ---------------------------------------------------------------- score gate

async function handleScoreAndFilter(env, ctx, request) {
  let payload;
  try {
    payload = await request.json();
  } catch (err) {
    return json({ ok: false, error: "invalid json" }, 400);
  }
  const signature = String(payload.signature || "").trim();
  const signedBody = payload.payload || {};
  const secret = await signingSecretFor(env, request, signedBody);
  if (!secret || !signature) {
    return json({ ok: false, error: "signature required" }, 401);
  }
  const expected = await hmacHex(secret, canonical(signedBody));
  if (!timingSafeEqual(expected, signature)) {
    return json({ ok: false, error: "signature rejected" }, 401);
  }
  if (!signedTimestampFresh(signedBody.timestamp)) {
    return json({ ok: false, error: "request timestamp outside the 15 minute window" }, 401);
  }
  const signedNonce = String(signedBody.nonce || "").trim();
  if (!signedNonce) return json({ ok: false, error: "request nonce required" }, 401);
  if (!(await consumeSignedNonce(env, "score", signedNonce))) {
    return json({ ok: false, code: "NONCE_REPLAY", error: "nonce replay rejected" }, 401);
  }
  const email = String(signedBody.email || "").trim().toLowerCase();
  const user = email ? await findUser(env, email) : null;
  if (!user || isAccountBlocked(user)) {
    return json({ ok: false, error: "session not found" }, 403);
  }
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const cfg = await runtimeConfig(env);
  const plan = normalPlan(user.plan);
  const quota = quotaFor(plan, user, cfg);
  const allowed = String(user.allowed_countries || "").trim();
  const packs = (await allPacks(env, ctx, allowed)).packs;
  const tierOne = new Set(topTierOneZones(packs, 5).map((zone) => zone.name));
  const godLimit = godLimitFor(plan, user, cfg);
  let godRemaining = godLimit < 0 ? Infinity : Math.max(0, godLimit - intOrZero(user.god_tier_used));

  // Leads come from the signed body, never the unsigned envelope, so a caller
  // cannot swap in different rows after the signature was produced.
  const rows = safeList(signedBody.leads).slice(0, LEAD_BATCH_LIMIT);
  const scored = rows.map((lead) => scoreLead(lead));
  const unlocked = [];
  const locked = [];

  for (const lead of scored) {
    const track = String(lead.track || "Track B");
    const leadIsGod = lead.god === true || lead.tier_label === "GOD-TIER";
    const blockedByPlan = plan === "FREE" && (track === "Track C" || leadIsGod);
    const blockedByZone = plan === "FREE" && lead.zone && !tierOne.has(lead.zone) && track === "Track B" && leadIsGod;
    if (blockedByPlan || blockedByZone || (leadIsGod && godRemaining <= 0)) {
      locked.push(redactLead(lead));
      continue;
    }
    if (leadIsGod) godRemaining -= 1;
    unlocked.push(lead);
  }

  let filterRemaining = quota.remaining;
  if (quota.windowedFree) {
    const windowTotals = await ledgerTotals(env, user.id, new Date(Date.now() - quota.burstWindowHours * 3600000).toISOString());
    const burstRem = windowTotals.available && quota.burstLimit != null ? Math.max(0, quota.burstLimit - windowTotals.total) : quota.remaining;
    const monthRem = quota.monthlyCap >= 0 ? Math.max(0, quota.monthlyCap - quota.monthlyUsed) : -1;
    filterRemaining = monthRem >= 0 ? Math.min(burstRem, monthRem) : burstRem;
  }
  const allowedUnlocked = filterRemaining < 0 ? unlocked.length : Math.min(unlocked.length, filterRemaining);
  const payable = unlocked.slice(0, allowedUnlocked);
  const overflow = unlocked.slice(allowedUnlocked).map((lead) => redactLead(lead));
  // Every payable lead gets a ledger row before the counters move, so monthly and
  // rolling caps see the same usage as the legacy counters. A lead that is already
  // in the ledger (same account, same identity) is returned but not charged again.
  let charged = 0;
  let godCharged = 0;
  for (let index = 0; index < payable.length; index += 1) {
    const lead = payable[index];
    const identity = legacyLeadIdentity(lead);
    const digest = (identity ? await sha256Hex(identity) : signedNonce + ":" + index).slice(0, 32);
    const ledger = await recordUsageEvent(env, {
      userId: user.id,
      branchId: user.branch_id,
      eventType: "lead_accepted",
      meter: "accepted_unique_leads",
      quantity: 1,
      idempotencyKey: "score_accept:" + user.id + ":" + digest,
      meta: { source: "score_and_filter", plan, nonce: signedNonce, lead_index: index },
    });
    if (ledger.available && !ledger.recorded) continue;
    charged += 1;
    if (lead.god === true || lead.tier_label === "GOD-TIER") godCharged += 1;
  }
  if (charged > 0) {
    await bumpUsage(env, user, plan, charged, godCharged);
  }
  return json({
    ok: true,
    plan,
    unlocked: payable,
    locked: locked.concat(overflow),
    counts: {
      unlocked: payable.length,
      charged,
      locked: locked.length + overflow.length,
      daily_remaining: quota.remaining < 0 ? -1 : Math.max(0, quota.remaining - payable.length),
    },
  });
}

// ---------------------------------------------------------------- leads

// Diagnostics separates "configured" (a value or switch exists) from "verified"
// (this request exercised it and it answered). No secret value is returned.
function diagnosticChecks(env, cfg) {
  const providers = discoveryProviders(env);
  const check = (configured, verified, note) => ({
    configured: Boolean(configured),
    verified: Boolean(verified),
    status: !configured ? "not_configured" : verified ? "verified" : "configured_not_verified",
    note,
  });
  return {
    database: check(Boolean(env.DB), true, "D1 binding exists and the diagnostics queries ran."),
    admin_secret: check(String(env.ADMIN_SECRET || "").trim(), true, "This HQ request passed admin authentication."),
    session_secret: check(cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET), false, cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET) ? "Present; not exercised by this diagnostics call." : "Not configured."),
    email: check(Boolean(String(env.RESEND_API_KEY || "").trim() || String(env.BREVO_API_KEY || "").trim()), false, (String(env.RESEND_API_KEY || "").trim() || String(env.BREVO_API_KEY || "").trim()) ? "An email key is configured; diagnostics sends no email." : "No email key is configured."),
    serper: check(providers.serper.configured, false, providers.serper.configured ? "Provider key is configured; diagnostics makes no live provider request." : "Provider key is not configured."),
    serpapi: check(providers.serpapi.configured, false, providers.serpapi.configured ? "Provider key is configured; diagnostics makes no live provider request." : "Provider key is not configured."),
    payments: check(Boolean(cfg.PAYMENTS_ENABLED), false, cfg.PAYMENTS_ENABLED ? "Payments switch is on; controlled by a feature switch, not an external credential." : "Payments switch is off."),
  };
}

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
  const cfg = await runtimeConfig(env);
  let payload;
  try {
    payload = await request.json();
  } catch (err) {
    return json({ ok: false, error: "invalid json" }, 400);
  }
  const secret = await signingSecretFor(env, request, payload);
  if (!cleanSecret(payload.signature || "")) {
    return json({ ok: false, code: "SESSION_MISSING", error: "request signature required" }, 401);
  }
  if (!secret) {
    return json({ ok: false, error: "Signing secret is not configured" }, 503);
  }
  const expected = await hmacHex(secret, canonical(unsignedBody(payload)));
  if (!constantEqual(expected, String(payload.signature || "").trim())) {
    return json({ ok: false, code: "INVALID_CODE", error: "request signature rejected" }, 401);
  }
  // Canonical CLI HMAC: timestamp within 120s and a single-use nonce.
  if (!signedTimestampFresh(payload.timestamp, 120)) {
    return json({ ok: false, code: "SESSION_EXPIRED", error: "timestamp outside the 120 second window" }, 401);
  }
  const nonce = String(payload.nonce || "").trim();
  if (!nonce) return json({ ok: false, code: "SESSION_MISSING", error: "request nonce required" }, 401);
  if (!(await consumeSignedNonce(env, "sync", nonce))) {
    return json({ ok: false, code: "NONCE_REPLAY", error: "nonce replay rejected" }, 401);
  }
  const email = String(payload.email || "").trim().toLowerCase();
  const user = email ? await findUser(env, email) : null;
  if (!user) {
    return json({ ok: false, code: "SESSION_MISSING", error: "session not found" }, 403);
  }
  if (isAccountBlocked(user)) {
    return json({ ok: false, code: "SESSION_MISSING", error: "session not found" }, 403);
  }
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const cliSyncRollout = await readFeatureRollout(env);
  if (!featureAllowedFor(user, normalPlan(user.plan), "cli_sync", cliSyncRollout, true)) {
    return json({ ok: false, code: "FEATURE_DISABLED", message: "CLI sync is disabled for this account." }, 403);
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
  const batchBenchmark = benchmarkLine(uniqueLeads);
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
    const html = String(raw.homepage_html || raw.html || "");
    const channelLinks = extractEngineChannelLinks(html);
    // Only a WhatsApp link that exists in the page HTML is verified. A mobile
    // number promoted to a WhatsApp channel stays unverified.
    const whatsappVerified = Boolean(channelLinks.whatsapp);
    const country = String(raw.country || "").slice(0, 80);
    const preset = channelsForCountry(raw.country_code || country);
    const packMatched = hasPackPreset(raw.country_code || country);
    const order = packMatched ? preset : [];
    const phoneRaw = String(scored.phone || "");
    const phoneInfo = classifyPhone(phoneRaw, raw.country_code || raw.country || "");
    const reception = isMobileType(phoneInfo.type) ? "" : phoneInfo.e164;
    let secondary = "";
    // A reception or toll free line is kept, never discarded. Look for a direct
    // mobile number in the same first party HTML and promote it.
    if (reception) {
      for (const candidate of extractPhoneCandidates(html)) {
        const info = classifyPhone(candidate, phoneInfo.country || raw.country || "");
        if (isMobileType(info.type) && info.e164 !== phoneInfo.e164) {
          secondary = info.e164;
          if (!channelLinks.whatsapp) channelLinks.whatsapp = "https://wa.me/" + info.e164.replace(/\D/g, "");
          break;
        }
      }
    }
    const verified = Object.keys(channelLinks);
    const channels = (packMatched
      ? Array.from(new Set([...verified, ...preset]))
      : rankChannels(channelLinks, [], phoneInfo.type)
    ).slice(0, 8);
    const primary = pickPrimaryChannel(channelLinks, order, phoneInfo.type);
    const audit = auditLead(
      {
        ...scored,
        primary_channel: primary,
        phone: secondary || phoneInfo.e164 || phoneRaw,
        phone_type: phoneInfo.type,
        reception_number: reception,
        secondary_phone: secondary,
        whatsapp_verified: whatsappVerified,
      },
      { html, audited_at: nowIso() }
    );
    const rating = parseFloat(raw.rating || 0) || 0;
    const reviews = intOrZero(raw.reviews || raw.reviews_count);
    const god = (rating >= 4.3 && reviews >= 40 && (String(raw.track || "") === "Track C" || intOrZero(scored.friction_score) >= 70)) || scored.god;
    if (god) godTagged += 1;
    const proofId = "pf_" + placeHash.slice(0, 16);
    const prevScore = prevMap.has(placeHash) ? prevMap.get(placeHash) : null;
    const delta = prevScore === null ? 0 : intOrZero(scored.friction_score) - prevScore;
    const defects = defectList(scored).map((item) => ({ code: item[0], label: item[1] }));
    // Merge the universal audit tags so the proof card and pitch show them too.
    for (const tag of audit.defects) {
      if (!defects.some((d) => d.code === tag.code)) {
        defects.push({ code: tag.code, label: tag.code.replace(/_/g, " ").toLowerCase() });
      }
    }
    staged.push({
      scored, placeHash, domain, country, channels, primary, god, proofId, delta, defects,
      rating, reviews, branchId, raw, phoneInfo, reception, secondary, audit, whatsappVerified,
    });
  }
  for (const item of staged) {
    const { scored, placeHash, domain, country, channels, primary, god, proofId, delta, defects, rating, reviews, branchId: bId, raw, phoneInfo, reception, secondary, audit, whatsappVerified } = item;
    statements.push(
      env.DB.prepare(
        "INSERT INTO leads (user_id, branch_id, place_hash, proof_id, business_name, niche, country, zone, track, is_god_tier, " +
          "website, normalized_domain, phone, primary_channel, channels_json, email, social_url, rating, reviews_count, friction_score, " +
          "defect_flags_json, score_breakdown_json, ttfb_ms, tier, capability_tier, leak_summary, phone_type, reception_number, " +
          "secondary_phone, tech_stack, outreach_url, money_leak_summary, place_id, benchmark_line, status, payload_json, first_seen_at, last_audited_at, score_delta, synced_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT(user_id, place_hash) DO UPDATE SET branch_id = excluded.branch_id, proof_id = excluded.proof_id, " +
          "business_name = excluded.business_name, niche = excluded.niche, country = excluded.country, zone = excluded.zone, track = excluded.track, " +
          "is_god_tier = excluded.is_god_tier, website = excluded.website, normalized_domain = excluded.normalized_domain, phone = excluded.phone, " +
          "primary_channel = excluded.primary_channel, channels_json = excluded.channels_json, email = excluded.email, social_url = excluded.social_url, " +
          "rating = excluded.rating, reviews_count = excluded.reviews_count, friction_score = excluded.friction_score, defect_flags_json = excluded.defect_flags_json, " +
          "score_breakdown_json = excluded.score_breakdown_json, ttfb_ms = excluded.ttfb_ms, tier = excluded.tier, capability_tier = excluded.capability_tier, " +
          "leak_summary = excluded.leak_summary, phone_type = excluded.phone_type, reception_number = excluded.reception_number, " +
          "secondary_phone = excluded.secondary_phone, tech_stack = excluded.tech_stack, outreach_url = excluded.outreach_url, " +
          "money_leak_summary = excluded.money_leak_summary, place_id = excluded.place_id, benchmark_line = excluded.benchmark_line, " +
          "status = excluded.status, payload_json = excluded.payload_json, last_audited_at = excluded.last_audited_at, " +
          "score_delta = excluded.score_delta, synced_at = excluded.synced_at"
      ).bind(
        user.id, bId, placeHash, proofId,
        String(scored.name || scored.business_name || "").slice(0, 160),
        String(raw.niche || "").slice(0, 80), country, String(scored.zone || "").slice(0, 80),
        String(scored.track || ""), god ? 1 : 0,
        String(raw.website || raw.site_url || "").slice(0, 300), domain, String(scored.phone || "").slice(0, 40),
        primary, JSON.stringify(channels), String(scored.email_found || scored.email || "").slice(0, 160),
        String(raw.social_url || "").slice(0, 300), rating, reviews,
        intOrZero(scored.friction_score), JSON.stringify(defects), JSON.stringify({ weights: DEFECT_WEIGHTS, audit_tags: audit.defect_codes, dead_links: audit.dead_links, tech_stack: audit.tech_stack }), intOrZero(raw.ttfb_ms),
        String(scored.tier || ""), String(scored.capability_tier || ""), String(audit.money_leak_summary || scored.leak_summary || ""),
        String(phoneInfo.type || "UNKNOWN"), reception, secondary, audit.tech_stack, audit.outreach_url,
        String(audit.money_leak_summary || ""), String(raw.place_id || raw.place_hash || raw.key || "").slice(0, 200),
        batchBenchmark,
        String(raw.status || "LOCKED").slice(0, 20), JSON.stringify({ ...scored, audit, whatsapp_verified: whatsappVerified, social_profiles: audit.social_profiles || [], niche_findings: audit.niche_findings || [], niche_detected: audit.niche_detected || "", business_profile_url: businessProfileUrl(raw.place_id) }), nowIso(), nowIso(), delta, nowIso()
      )
    );
  }
  // One batch call counts as one query against the per-invocation limit.
  if (statements.length) await env.DB.batch(statements);
  // First live sync after device pairing turns a pending referral into credit.
  if (statements.length) {
    try { await creditReferral(env, user, cfg); } catch (err) {}
  }

  // Outbound webhook for AGENCY accounts, wrapped so it never blocks the reply.
  if (normalPlan(user.plan) === "AGENCY" && featureEnabled(user, "webhooks", true) && String(user.webhook_url || "").trim() && staged.length) {
    const hook = webhookTarget(String(user.webhook_url).trim());
    const body = JSON.stringify({ event: "leads.synced", count: staged.length, god_tier: godTagged, domains: staged.map((s) => s.domain).slice(0, 20) });
    if (hook && ctx && ctx.waitUntil) {
      ctx.waitUntil(fetchWithSsrfGuard(hook, { method: "POST", headers: { "content-type": "application/json" }, body }).catch(() => {}));
    }
  }
  // Non-critical event write, wrapped in waitUntil.
  if (ctx && ctx.waitUntil) {
    ctx.waitUntil(env.DB.prepare("INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (?, 'leads_sync', ?, ?, 'leads.sync', ?, ?)").bind(user.id, "synced " + statements.length, user.email, JSON.stringify({ synced: statements.length, skipped: skippedDnc, god: godTagged }), nowIso()).run().catch(() => {}));
  }
  return json({ ok: true, synced: statements.length, skipped_dnc: skippedDnc, god_tier: godTagged });
}

const SNIPER_CODES = ["WHATSAPP_VERIFIED", "BURNING_AD_SPEND", "RICH_NO_WEBSITE", "DIRECT_MOBILE", "RECEPTION"];
// CRM statuses accepted by the single and bulk endpoints. Demo and Lost are the
// v2 portal labels; Demo Sent and Dropped stay for rows written by older builds.
const PIPELINE_STATUSES = ["New", "Pitched", "Replied", "Demo", "Demo Sent", "Closed", "Lost", "Dropped"];

function flagCodeList(value) {
  let list = value;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch (err) { list = list.split(/[,|]/); }
  }
  if (!Array.isArray(list)) return [];
  return list.map((item) => String(item && typeof item === "object" ? (item.code || item.id || item.tag || item.name || "") : item || "").toUpperCase().trim()).filter(Boolean);
}

// Backend sniper tags for one stored lead. Defect codes written by the audit
// engine are authoritative; the field fallbacks mirror the v2 client so the
// same four codes render before and after a reload.
function sniperTagsFor(row, payload) {
  const out = [];
  function add(code) {
    const c = String(code || "").toUpperCase().trim();
    if (SNIPER_CODES.indexOf(c) > -1 && out.indexOf(c) === -1) out.push(c);
  }
  const rawTags = payload && payload.sniper_tags;
  flagCodeList(rawTags).forEach(add);
  const flagSource = row.defect_flags_json != null ? row.defect_flags_json : (payload && payload.defect_flags);
  const codes = flagCodeList(flagSource);
  codes.forEach(add);
  if (codes.indexOf("BURNING_AD_SPEND") === -1 && String(flagSource || "").toLowerCase().indexOf("wasted_ad_pixel") > -1) add("BURNING_AD_SPEND");
  if (codes.indexOf("RICH_NO_WEBSITE") === -1) {
    const website = String(row.website || (payload && payload.website) || "").trim();
    const rating = Number(row.rating || (payload && payload.rating) || 0);
    const reviews = Number(row.reviews_count || (payload && (payload.reviews_count || payload.reviews)) || 0);
    if (!website && rating >= 4.3 && reviews >= 30) add("RICH_NO_WEBSITE");
  }
  if (codes.indexOf("DIRECT_MOBILE") === -1 && String(row.phone_type || "").toUpperCase() === "MOBILE") add("DIRECT_MOBILE");
  if (codes.indexOf("RECEPTION") === -1 && (row.reception_number || String(row.primary_channel || "").toLowerCase() === "call")) add("RECEPTION");
  if (payload && payload.whatsapp_verified === true) add("WHATSAPP_VERIFIED");
  return out;
}

function followupDueFor(row) {
  if (String(row.pipeline_status || "") !== "Pitched") return false;
  const stamp = Date.parse(String(row.pitched_at || ""));
  return Number.isFinite(stamp) && Date.now() - stamp >= 3 * 86400000;
}

const LEAD_SELECT_COLUMNS =
  "id, branch_id, proof_id, track, tier, capability_tier, business_name, niche, phone, email, zone, country, " +
  "primary_channel, channels_json, website, normalized_domain, social_url, rating, reviews_count, is_god_tier, " +
  "friction_score, defect_flags_json, pipeline_status, deal_value, deal_currency, pitched_at, notes, score_delta, " +
  "leak_summary, status, proof_views, last_viewed_at, phone_type, reception_number, secondary_phone, tech_stack, " +
  "outreach_url, money_leak_summary, hot_view, next_followup_at, followup_step, owner_name, owner_title, " +
  "owner_confidence, owner_profiles_json, place_id, payload_json, tags_json, audit_history_json, synced_at";

const ADVANCED_LEAD_SORTS = ["reviews_desc", "rating_desc", "friction_asc"];

// Advanced lead filters and sorts are plan features. The rollout lives in HQ
// under Features, so the owner decides which plans get them.
async function leadQueryGate(env, url, user, plan) {
  const paid = plan === "PRO" || plan === "AGENCY" || plan === "OWNER";
  const wantsFilters = ["website", "whatsapp", "reception", "has_email", "min_reviews", "min_rating"].some((key) => String(url.searchParams.get(key) || "").trim() !== "");
  const sort = String(url.searchParams.get("sort") || "").trim().toLowerCase();
  const wantsSort = ADVANCED_LEAD_SORTS.includes(sort);
  if (!wantsFilters && !wantsSort) return "";
  const rollout = await readFeatureRollout(env);
  if (wantsFilters && !featureAllowedFor(user, plan, "lead_filters", rollout, paid)) {
    return "Advanced lead filters (website gap, review count, WhatsApp and reception) are not included in your plan.";
  }
  if (wantsSort && !featureAllowedFor(user, plan, "lead_sort", rollout, paid)) {
    return "Advanced lead sorting is not included in your plan.";
  }
  return "";
}

function leadOrderBy(sort) {
  const key = String(sort || "").trim().toLowerCase();
  if (key === "newest") return "synced_at DESC, id DESC";
  if (key === "views_desc") return "proof_views DESC, last_viewed_at DESC, id DESC";
  if (key === "followup") return "CASE WHEN next_followup_at IS NULL THEN 1 ELSE 0 END ASC, next_followup_at ASC, pitched_at ASC, id DESC";
  if (key === "reviews_desc") return "COALESCE(reviews_count, 0) DESC, COALESCE(rating, 0) DESC, friction_score DESC, id DESC";
  if (key === "rating_desc") return "COALESCE(rating, 0) DESC, COALESCE(reviews_count, 0) DESC, friction_score DESC, id DESC";
  if (key === "friction_asc") return "friction_score IS NULL ASC, friction_score ASC, synced_at DESC";
  return "friction_score DESC, synced_at DESC";
}

function leadFilterFor(url, user) {
  const clauses = ["user_id = ?"];
  const binds = [user.id];
  const track = String(url.searchParams.get("track") || "").trim();
  const zone = String(url.searchParams.get("zone") || "").trim();
  const status = String(url.searchParams.get("status") || "").trim();
  const channel = String(url.searchParams.get("channel") || "").trim();
  const hotView = String(url.searchParams.get("hot_view") || "").trim().toLowerCase();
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
    // The v2 portal uses Demo and Lost while older data uses Demo Sent and
    // Dropped. Both spellings select the same rows.
    if (status === "Demo") {
      clauses.push("pipeline_status IN (?, ?)");
      binds.push("Demo", "Demo Sent");
    } else if (status === "Lost") {
      clauses.push("pipeline_status IN (?, ?)");
      binds.push("Lost", "Dropped");
    } else {
      clauses.push("pipeline_status = ?");
      binds.push(status);
    }
  }
  if (channel) {
    clauses.push("primary_channel = ?");
    binds.push(channel);
  }
  if (hotView === "1" || hotView === "true") {
    clauses.push("hot_view = 1");
  }
  const sniper = String(url.searchParams.get("sniper") || "").trim().toUpperCase();
  if (sniper && SNIPER_CODES.includes(sniper)) {
    const flagsLike = "UPPER(COALESCE(defect_flags_json, '')) LIKE ?";
    const payloadLike = "UPPER(COALESCE(payload_json, '')) LIKE ?";
    if (sniper === "BURNING_AD_SPEND") {
      clauses.push("(" + flagsLike + " OR LOWER(COALESCE(defect_flags_json, '')) LIKE ? OR " + payloadLike + ")");
      binds.push("%BURNING_AD_SPEND%", "%wasted_ad_pixel%", "%BURNING_AD_SPEND%");
    } else if (sniper === "RICH_NO_WEBSITE") {
      clauses.push("(((website IS NULL OR TRIM(website) = '') AND rating >= 4.3 AND reviews_count >= 30) OR " + flagsLike + " OR " + payloadLike + ")");
      binds.push("%RICH_NO_WEBSITE%", "%RICH_NO_WEBSITE%");
    } else if (sniper === "DIRECT_MOBILE") {
      clauses.push("(UPPER(COALESCE(phone_type, '')) = 'MOBILE' OR " + flagsLike + " OR " + payloadLike + ")");
      binds.push("%DIRECT_MOBILE%", "%DIRECT_MOBILE%");
    } else if (sniper === "RECEPTION") {
      clauses.push("((reception_number IS NOT NULL AND TRIM(reception_number) <> '') OR LOWER(COALESCE(primary_channel, '')) = 'call' OR " + flagsLike + " OR " + payloadLike + ")");
      binds.push("%RECEPTION%", "%RECEPTION%");
    } else if (sniper === "WHATSAPP_VERIFIED") {
      clauses.push("(COALESCE(json_extract(payload_json, '$.whatsapp_verified'), 0) = 1 OR " + flagsLike + ")");
      binds.push("%WHATSAPP_VERIFIED%");
    }
  }
  // Smart lead filters: website gap, review count, WhatsApp and reception.
  const websiteFilter = String(url.searchParams.get("website") || "").trim().toLowerCase();
  if (websiteFilter === "yes") {
    clauses.push("(website IS NOT NULL AND TRIM(website) <> '' AND LOWER(TRIM(website)) <> 'none')");
  } else if (websiteFilter === "no") {
    clauses.push("(website IS NULL OR TRIM(website) = '' OR LOWER(TRIM(website)) = 'none')");
  }
  const minReviews = intOrZero(url.searchParams.get("min_reviews"));
  if (minReviews > 0) {
    clauses.push("COALESCE(reviews_count, 0) >= ?");
    binds.push(minReviews);
  }
  const minRating = Number(url.searchParams.get("min_rating") || 0);
  if (Number.isFinite(minRating) && minRating > 0) {
    clauses.push("COALESCE(rating, 0) >= ?");
    binds.push(Math.min(5, minRating));
  }
  const emailFilter = String(url.searchParams.get("has_email") || "").trim().toLowerCase();
  if (emailFilter === "yes") {
    clauses.push("(email IS NOT NULL AND TRIM(email) <> '')");
  } else if (emailFilter === "no") {
    clauses.push("(email IS NULL OR TRIM(email) = '')");
  }
  const whatsappFilter = String(url.searchParams.get("whatsapp") || "").trim().toLowerCase();
  if (whatsappFilter === "yes" || whatsappFilter === "no") {
    const waExpr = "(COALESCE(json_extract(payload_json, '$.whatsapp_verified'), 0) = 1 OR UPPER(COALESCE(defect_flags_json, '')) LIKE '%WHATSAPP_VERIFIED%')";
    clauses.push(whatsappFilter === "yes" ? "(" + waExpr + ")" : "NOT (" + waExpr + ")");
  }
  const receptionFilter = String(url.searchParams.get("reception") || "").trim().toLowerCase();
  if (receptionFilter === "yes" || receptionFilter === "no") {
    const recExpr = "((reception_number IS NOT NULL AND TRIM(reception_number) <> '') OR LOWER(COALESCE(primary_channel, '')) = 'call' OR UPPER(COALESCE(defect_flags_json, '')) LIKE '%RECEPTION%')";
    clauses.push(receptionFilter === "yes" ? "(" + recExpr + ")" : "NOT (" + recExpr + ")");
  }
  const followupDue = String(url.searchParams.get("followup_due") || "").trim().toLowerCase();
  if (followupDue === "1" || followupDue === "true") {
    const cutoff = new Date(Date.now() - 3 * 86400000).toISOString().replace(/\.\d{3}Z$/, "Z");
    clauses.push("pipeline_status = 'Pitched' AND pitched_at IS NOT NULL AND pitched_at <= ?");
    binds.push(cutoff);
  }
  if (search) {
    clauses.push("(business_name LIKE ? OR zone LIKE ? OR normalized_domain LIKE ?)");
    binds.push("%" + search + "%", "%" + search + "%", "%" + search + "%");
  }
  // Branch members read only their own branch scope.
  if (intOrZero(user.branch_id) && !isManager(user)) {
    clauses.push("branch_id = ?");
    binds.push(intOrZero(user.branch_id));
  }
  return { clauses, binds };
}

function shapeLeadRows(rows, plan, quota, godLimit) {
  const gods = { count: 0 };
  return (rows || []).map((row) => {
    let payload = {};
    try {
      payload = JSON.parse(row.payload_json || "{}");
    } catch (err) {
      payload = {};
    }
    const lead = { ...payload, ...row };
    const isGod = intOrZero(row.is_god_tier) === 1 || payload.god === true;
    let hide = false;
    if (plan === "FREE" && (String(row.track || "") === "Track C" || isGod)) hide = true;
    if (quota.remaining === 0) hide = true;
    if (isGod) {
      gods.count += 1;
      if (godLimit >= 0 && gods.count > godLimit) hide = true;
    }
    const shaped = hide ? redactLead(lead) : lead;
    shaped.sniper_tags = hide ? [] : sniperTagsFor(row, payload);
    shaped.followup_due = hide ? false : followupDueFor(row);
    let tags = [];
    try {
      const parsedTags = row.tags_json != null ? JSON.parse(row.tags_json || "[]") : (payload.tags || []);
      tags = Array.isArray(parsedTags) ? parsedTags.filter((t) => typeof t === "string" && t.trim()).slice(0, 12) : [];
    } catch (err) { tags = []; }
    let auditHistory = [];
    try {
      const parsedHistory = JSON.parse(row.audit_history_json || "[]");
      auditHistory = Array.isArray(parsedHistory) ? parsedHistory.slice(-10) : [];
    } catch (err) { auditHistory = []; }
    const auditInfo = payload && payload.audit && typeof payload.audit === "object" ? payload.audit : {};
    const whatsappVerified = payload && payload.whatsapp_verified === true;
    const phoneState = whatsappState({
      phoneType: row.phone_type,
      whatsappVerified,
      secondaryPhone: row.secondary_phone,
      receptionNumber: row.reception_number,
    });
    shaped.tags = hide ? [] : tags;
    shaped.whatsapp_verified = hide ? false : whatsappVerified;
    shaped.phone_state = hide ? "UNCLASSIFIED" : phoneState.state;
    shaped.phone_state_label = hide ? "" : phoneState.label;
    shaped.social_profiles = hide ? [] : safeList(payload.social_profiles || auditInfo.social_profiles);
    shaped.social_activity = hide ? null : { state: "not_checked", note: "Public social activity was not checked. This is not a claim of inactivity." };
    shaped.niche_findings = hide ? [] : safeList(payload.niche_findings || auditInfo.niche_findings);
    shaped.audit_findings = hide ? [] : safeList(auditInfo.findings);
    shaped.niche_detected = hide ? "" : (payload.niche_detected || auditInfo.niche_detected || "");
    shaped.rules_version = auditInfo.rules_version || payload.rules_version || AUDIT_RULES_VERSION;
    shaped.audited_at = auditInfo.audited_at || row.last_audited_at || null;
    shaped.audit_history = hide ? [] : auditHistory;
    const profileFromId = businessProfileUrl(row.place_id || (payload && payload.place_id) || shaped.place_id || "");
    const storedProfile = String((payload && payload.business_profile_url) || "").replace(/place_id%3A/gi, "place_id:");
    shaped.business_profile_url = hide ? "" : (profileFromId || storedProfile);
    shaped.god_explanation = godTierExplanation(shaped, intOrZero(shaped.score) || 0);
    return shaped;
  });
}

function isPhoneLikeCsv(text) {
  if (!/^\+[0-9][0-9() .-]*$/.test(text)) return false;
  const digits = text.replace(/\D/g, "");
  return digits.length >= 6 && digits.length <= 20 && text.length <= 32;
}

// Stop spreadsheet formula execution without changing legitimate phone numbers.
function csvSafeText(text) {
  if (!text) return text;
  const first = text.charAt(0);
  if (first === "=" || first === "-" || first === "@" || first === "\t" || first === "\r") return "'" + text;
  if (first === "+" && !isPhoneLikeCsv(text)) return "'" + text;
  return text;
}

function csvCell(value) {
  if (value === null || value === undefined) return "";
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  const safe = csvSafeText(text);
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}

async function handleLeadsList(env, request) {
  const url = new URL(request.url);
  const secret = await signingSecretFor(env, request, url.searchParams);
  // Browser sessions authenticate by HttpOnly cookie; the CLI by signed query.
  let user = await sessionUser(env, request);
  if (!user) {
    const denied = await verifyQuerySignature(url, secret, env);
    if (denied) {
      return json({ ok: false, error: denied }, 401);
    }
    const email = String(url.searchParams.get("email") || "").trim().toLowerCase();
    user = email ? await findUser(env, email) : null;
  }
  if (!user) {
    return json({ ok: false, error: "session not found" }, 403);
  }
  if (isAccountBlocked(user)) {
    return json({ ok: false, error: "session not found" }, 403);
  }
  const cfg = await runtimeConfig(env);
  const plan = previewPlanFor(request, user);
  const leadGate = await leadQueryGate(env, url, user, plan);
  if (leadGate) return json({ ok: false, code: "FEATURE_DISABLED", message: leadGate }, 403);
  const { clauses, binds } = leadFilterFor(url, user);
  const where = clauses.join(" AND ");
  const limit = Math.max(1, Math.min(200, intOrZero(url.searchParams.get("limit")) || 50));
  const offset = Math.max(0, intOrZero(url.searchParams.get("offset")) || 0);
  const countRow = await env.DB.prepare("SELECT COUNT(*) AS total FROM leads WHERE " + where)
    .bind(...binds)
    .first();
  const rows = await env.DB.prepare(
    "SELECT " + LEAD_SELECT_COLUMNS + " FROM leads WHERE " + where + " ORDER BY " + leadOrderBy(url.searchParams.get("sort")) + " LIMIT ? OFFSET ?"
  )
    .bind(...binds, limit, offset)
    .all();
  const quota = quotaFor(plan, user, cfg);
  const godLimit = godLimitFor(plan, user, cfg);
  const leads = shapeLeadRows(rows.results || [], plan, quota, godLimit);
  return json({
    ok: true,
    leads,
    count: leads.length,
    total: intOrZero(countRow && countRow.total),
    monthly_used: quota.monthlyUsed,
  });
}

async function handleLeadGet(env, request, rawId) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const id = intOrZero(rawId);
  if (!id) return json({ ok: false, code: "NOT_FOUND", message: "lead not found" }, 404);
  const row = await env.DB.prepare("SELECT " + LEAD_SELECT_COLUMNS + " FROM leads WHERE id = ? AND user_id = ?").bind(id, user.id).first();
  if (!row) return json({ ok: false, code: "NOT_FOUND", message: "lead not found" }, 404);
  const cfg = await runtimeConfig(env);
  const plan = previewPlanFor(request, user);
  const quota = quotaFor(plan, user, cfg);
  const godLimit = godLimitFor(plan, user, cfg);
  const [lead] = shapeLeadRows([row], plan, quota, godLimit);
  return json({ ok: true, lead });
}

// Re-run the factual website audit for one owned lead. No quota is consumed
// because the lead already belongs to the workspace.
async function handleLeadAudit(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (err) { return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400); }
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const id = intOrZero(payload.id);
  if (!id) return json({ ok: false, code: "INVALID_INPUT", message: "id is required" }, 400);
  const row = await env.DB.prepare("SELECT * FROM leads WHERE id = ? AND user_id = ?").bind(id, user.id).first();
  if (!row) return json({ ok: false, code: "NOT_FOUND", message: "lead not found" }, 404);
  let oldPayload = {};
  try { oldPayload = JSON.parse(row.payload_json || "{}") || {}; } catch (err) { oldPayload = {}; }
  const rawWebsite = String(row.website || "").trim();
  const targetUrl = rawWebsite ? publicUrl(rawWebsite) : "";
  let facts = {
    site_url: targetUrl, fetched: false, http_status: null, ssl_ok: false, mobile_ready: false,
    load_seconds: 0, conversion_path: "none", ad_pixels: [], schema_types: [], missing_ai_schema: true,
  };
  let html = "";
  let auditStatus = "no_website";
  if (rawWebsite) {
    if (!targetUrl) return json({ ok: false, code: "INVALID_INPUT", message: "The stored website URL is not valid." }, 400);
    const check = validatePublicUrl(targetUrl);
    if (check.error) return json({ ok: false, code: "INVALID_INPUT", message: "URL is not allowed" }, 400);
    const live = await auditExternal(targetUrl);
    facts = live.facts || facts;
    html = live.html || "";
    if (String(facts.error || "").startsWith("SSRF_BLOCKED")) return json({ ok: false, code: "INVALID_INPUT", message: "URL is not allowed" }, 400);
    auditStatus = facts.fetched ? "audited" : "unreachable";
  }
  const country = String(row.country || "");
  const phoneRaw = String(row.phone || "");
  const phoneInfo = classifyPhone(phoneRaw, country);
  const phoneType = String(row.phone_type || phoneInfo.type || "UNKNOWN").toUpperCase();
  const preset = channelsForCountry(country);
  const links = facts.channel_links || {};
  const whatsappVerified = Boolean(links.whatsapp);
  const primary = pickPrimaryChannel(links, preset, phoneType);
  const input = {
    ...facts, archetype: detectArchetype(html, row.niche || "", targetUrl), name: row.business_name || normalizedDomain(targetUrl), business_name: row.business_name || "",
    niche: row.niche || "", zone: row.zone || "", country, track: row.track || "Track B",
    primary_channel: primary, phone: phoneRaw, phone_type: phoneType, reception_number: row.reception_number || "",
    secondary_phone: row.secondary_phone || "", rating: row.rating || 0, reviews: row.reviews_count || 0,
    whatsapp_verified: whatsappVerified,
  };
  const scored = scoreLead(input);
  const now = nowIso();
  const audit = auditLead(input, { html, dead_links: facts.dead_links, audited_at: now });
  const defects = defectList(scored).map((item) => ({ code: item[0], label: item[1] }));
  for (const tag of audit.defects || []) {
    if (!defects.some((d) => d.code === tag.code || d.code === tag.code.toLowerCase())) {
      defects.push({ code: tag.code, label: String(tag.code || "").replace(/_/g, " ").toLowerCase() });
    }
  }
  const score = intOrZero(scored.friction_score);
  let history = [];
  try { history = JSON.parse(row.audit_history_json || "[]"); } catch (err) { history = []; }
  if (!Array.isArray(history)) history = [];
  history.push({ at: now, friction_score: score, audit_status: auditStatus, defect_codes: audit.defect_codes || [], rules_version: audit.rules_version || AUDIT_RULES_VERSION });
  history = history.slice(-10);
  const businessUrl = oldPayload.business_profile_url || businessProfileUrl(row.place_id);
  const nextPayload = {
    ...oldPayload, ...scored, audit, manual: oldPayload.manual === true,
    whatsapp_verified: whatsappVerified, social_profiles: audit.social_profiles || [],
    niche_findings: audit.niche_findings || [], niche_detected: audit.niche_detected || "",
    business_profile_url: businessUrl, rules_version: audit.rules_version || AUDIT_RULES_VERSION,
  };
  await env.DB.prepare(
    "UPDATE leads SET friction_score = ?, defect_flags_json = ?, score_breakdown_json = ?, leak_summary = ?, money_leak_summary = ?, tech_stack = ?, outreach_url = ?, last_audited_at = ?, payload_json = ?, audit_history_json = ? WHERE id = ? AND user_id = ?"
  ).bind(
    score, JSON.stringify(defects),
    JSON.stringify({ weights: DEFECT_WEIGHTS, audit_tags: audit.defect_codes || [], dead_links: audit.dead_links || [], tech_stack: audit.tech_stack || "", rules_version: audit.rules_version || AUDIT_RULES_VERSION }),
    String(audit.money_leak_summary || scored.leak_summary || ""), String(audit.money_leak_summary || ""),
    audit.tech_stack || "", audit.outreach_url || "", now, JSON.stringify(nextPayload), JSON.stringify(history), id, user.id
  ).run();
  return json({
    ok: true, id, friction_score: score, audit_status: auditStatus, last_audited_at: now,
    audit: {
      friction_score: score, leak_summary: audit.money_leak_summary || "", defect_codes: audit.defect_codes || [],
      findings: audit.findings || [], niche_findings: audit.niche_findings || [], niche_detected: audit.niche_detected || "",
      social_profiles: audit.social_profiles || [], phone_state: audit.phone_state || "", phone_state_label: audit.phone_state_label || "",
      rules_version: audit.rules_version || AUDIT_RULES_VERSION, audited_at: now,
    },
    audit_history: history,
    rule_note: "This is an automated audit of public HTML. It is not a financial estimate or a complete accessibility or security certification.",
  });
}

async function handleLeadsExport(env, request) {
  const url = new URL(request.url);
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const exportPlan = previewPlanFor(request, user);
  const exportAllowedByPlan = exportPlan === "PRO" || exportPlan === "AGENCY" || exportPlan === "OWNER";
  const exportRollout = await readFeatureRollout(env);
  if (!featureAllowedFor(user, exportPlan, "export", exportRollout, exportAllowedByPlan)) {
    return json({ ok: false, code: "FEATURE_DISABLED", message: "CSV and JSON export is not enabled for this account. Check Plans or ask the owner." }, 403);
  }
  const exportGate = await leadQueryGate(env, url, user, exportPlan);
  if (exportGate) return json({ ok: false, code: "FEATURE_DISABLED", message: exportGate }, 403);
  const format = String(url.searchParams.get("format") || "json").trim().toLowerCase();
  if (!["json", "csv"].includes(format)) {
    return json({ ok: false, code: "INVALID_INPUT", message: "format must be csv or json" }, 400);
  }
  const cfg = await runtimeConfig(env);
  const { clauses, binds } = leadFilterFor(url, user);
  const rows = await env.DB.prepare(
    "SELECT " + LEAD_SELECT_COLUMNS + " FROM leads WHERE " + clauses.join(" AND ") + " ORDER BY " + leadOrderBy(url.searchParams.get("sort")) + " LIMIT 2000"
  )
    .bind(...binds)
    .all();
  const plan = previewPlanFor(request, user);
  const quota = quotaFor(plan, user, cfg);
  const godLimit = godLimitFor(plan, user, cfg);
  const shaped = shapeLeadRows(rows.results || [], plan, quota, godLimit);
  const unlockedAll = shaped.filter((row) => row.locked !== true);
  // DNC is enforced on every egress path, not only on discovery and sync.
  const dncFiltered = await filterDncRows(env, user.id, unlockedAll);
  const unlocked = dncFiltered.rows;
  const dncExcluded = dncFiltered.excluded;
  if (format === "csv") {
    const keys = [];
    for (const row of unlocked) {
      for (const key of Object.keys(row)) {
        if (!keys.includes(key)) keys.push(key);
      }
    }
    const lines = [keys.map(csvCell).join(",")];
    for (const row of unlocked) {
      lines.push(keys.map((key) => csvCell(row[key])).join(","));
    }
    const body = lines.join("\r\n") + "\r\n";
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "cache-control": "no-store",
        "content-disposition": 'attachment; filename="rentasweep-leads.csv"',
      },
    });
  }
  return json({ ok: true, format: "json", count: unlocked.length, dnc_excluded: dncExcluded, leads: unlocked });
}

// ---------------------------------------------------------------- sandbox

const sandboxHits = new Map();
const sandboxCache = new Map();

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

function isBlockedIpv4(a, b, c, d) {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local and cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // multicast and reserved
  return false;
}

function isBlockedIpv6(host) {
  const raw = String(host || "").split("%")[0].toLowerCase();
  if (raw === "::" || raw === "::1") return true;
  if (raw.startsWith("::ffff:")) {
    const tail = raw.slice(7);
    const dotted = tail.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (dotted) {
      return isBlockedIpv4(Number(dotted[1]), Number(dotted[2]), Number(dotted[3]), Number(dotted[4]));
    }
    const parts = tail.split(":");
    if (parts.length === 2) {
      const hi = parseInt(parts[0], 16);
      const lo = parseInt(parts[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        return isBlockedIpv4((hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255);
      }
    }
    return true;
  }
  const first = raw.split(":")[0] || "";
  if (first) {
    const hex = parseInt(first, 16);
    if (Number.isFinite(hex)) {
      if ((hex & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
      if ((hex & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
      if ((hex & 0xff00) === 0xff00) return true; // multicast
    }
  }
  if (raw.startsWith("::")) return true;
  return false;
}

function isBlockedHost(hostname) {
  let host = String(hostname || "").trim().toLowerCase();
  if (!host) return true;
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1" || host === "::" || host === "0.0.0.0") return true;
  if (host === "metadata.google.internal" || host === "metadata" || host === "instance-data") return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const parts = [Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3]), Number(ipv4[4])];
    if (parts.some((n) => n < 0 || n > 255)) return true;
    return isBlockedIpv4(parts[0], parts[1], parts[2], parts[3]);
  }
  if (/^\d+$/.test(host)) return true;
  if (host.includes(":")) return isBlockedIpv6(host);
  return false;
}

function validatePublicUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { error: "SSRF_BLOCKED: invalid protocol" };
    }
    if (parsed.username || parsed.password) {
      return { error: "SSRF_BLOCKED: credentials in URL" };
    }
    if (isBlockedHost(parsed.hostname)) {
      return { error: "SSRF_BLOCKED: blocked host" };
    }
    return { url: parsed.toString(), parsed };
  } catch (err) {
    return { error: "SSRF_BLOCKED: invalid URL" };
  }
}

async function fetchWithSsrfGuard(rawUrl, options = {}, maxRedirects = 3) {
  let target = String(rawUrl || "");
  let opts = { ...(options || {}) };
  let method = String(opts.method || "GET").toUpperCase();
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const check = validatePublicUrl(target);
    if (check.error) throw new Error(check.error);
    const response = await fetch(check.url, { ...opts, method, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    if (hop >= maxRedirects) throw new Error("SSRF_BLOCKED: too many redirects");
    const location = response.headers.get("location");
    if (!location) return response;
    let next = "";
    try {
      next = new URL(location, check.url).toString();
    } catch (err) {
      throw new Error("SSRF_BLOCKED: invalid redirect");
    }
    const nextCheck = validatePublicUrl(next);
    if (nextCheck.error) throw new Error(nextCheck.error);
    target = next;
    if (response.status === 303 || ((response.status === 301 || response.status === 302) && method !== "GET" && method !== "HEAD")) {
      method = "GET";
      opts = { ...opts, body: undefined };
    }
  }
  throw new Error("SSRF_BLOCKED: too many redirects");
}

async function auditExternal(url) {
  const target = publicUrl(url);
  // SSRF shield
  try {
    const parsed = new URL(target);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { facts: { site_url: target, fetched: false, error: "SSRF_BLOCKED: invalid protocol" }, html: "" };
    }
    if (parsed.username || parsed.password) {
      return { facts: { site_url: target, fetched: false, error: "SSRF_BLOCKED: credentials in URL" }, html: "" };
    }
    if (isBlockedHost(parsed.hostname)) {
      return { facts: { site_url: target, fetched: false, error: "SSRF_BLOCKED: blocked host" }, html: "" };
    }
  } catch (err) {
    return { facts: { site_url: target, fetched: false, error: "SSRF_BLOCKED: invalid URL" }, html: "" };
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
  if (!target) return { facts, html: "" };
  const started = Date.now();
  let html = "";
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const response = await fetchWithSsrfGuard(target, {
      headers: { "user-agent": "RentaSweep-FactAudit/7.1" },
      redirect: "follow",
      signal: controller.signal,
      cf: { cacheTtl: 0 },
    });
    clearTimeout(timer);
    const finalUrl = response.url || target;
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
      facts.site_bytes = consumed;
      try {
        await reader.cancel();
      } catch (err) {
        // already closed
      }
    }
    html = head + (tail && !head.endsWith(tail) ? tail : "");
    const low = html.toLowerCase();
    facts.channel_links = extractChannelLinks(html);
    facts.mixed_content = /(?:src|href)=["']http:\/\//i.test(html) && finalUrl.startsWith("https://");
    facts.dead_cta = /href=["']#["']/i.test(html) && !/<form/i.test(html);
    facts.has_localbusiness_jsonld = /"@type"\s*:\s*"(LocalBusiness|Organization|Store|ProfessionalService)"/i.test(html);
    const copyright = html.match(/(?:©|&copy;|copyright)\s*(?:20\d{2})(?:\s*-(20\d{2}))?/i);
    const copyrightYear = copyright ? Math.max(0, ...(String(copyright[0]).match(/20\d{2}/g) || []).map((y) => intOrZero(y))) : 0;
    facts.stale_copyright = copyrightYear > 0 && copyrightYear < 2024;
    facts.fetched = Boolean(html);
    facts.ssl_ok = finalUrl.startsWith("https://");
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
    for (const type of ["LocalBusiness", "Organization", "Store", "FAQPage"]) {
      if (html.includes(type)) types.push(type);
    }
    facts.schema_types = types;
    facts.missing_ai_schema = types.length === 0;
    facts.tech_stack = detectTechStack(html);
    // Verify a few same origin links so the live box reports exact dead URLs.
    const hrefs = [];
    try {
      const baseHost = new URL(finalUrl).host;
      const hrefRe = /href=["']([^"']+)["']/gi;
      let hrefMatch;
      while ((hrefMatch = hrefRe.exec(html)) && hrefs.length < 6) {
        try {
          const link = new URL(hrefMatch[1], finalUrl).toString();
          if (new URL(link).host === baseHost && !hrefs.includes(link)) hrefs.push(link);
        } catch (err) {}
      }
      const dead = [];
      await Promise.all(hrefs.map(async (link) => {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 2500);
          const probe = await fetchWithSsrfGuard(link, { method: "HEAD", signal: ctrl.signal }, 2);
          clearTimeout(timer);
          if (probe.status >= 400) dead.push({ url: link, reason: "http_" + probe.status });
        } catch (err) {
          dead.push({ url: link, reason: "fetch_failed" });
        }
      }));
      facts.dead_links = dead.slice(0, 3);
    } catch (err) {
      facts.dead_links = [];
    }
  } catch (err) {
    facts.error = String(err && err.message ? err.message : err).slice(0, 120);
    facts.load_seconds = Number(((Date.now() - started) / 1000).toFixed(2));
  }
  return { facts, html };
}

async function handleSandbox(env, request) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const url = new URL(request.url);
  let payload = {};
  if (request.method === "POST") {
    try { payload = await request.json(); } catch (err) { payload = {}; }
  }
  const pick = (name, fallback) => {
    const raw = payload && payload[name] != null ? payload[name] : url.searchParams.get(name);
    const value = raw == null ? (fallback || "") : String(raw);
    return value.trim();
  };
  const sanitize = (value, fallback) => {
    const clean = String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    return clean || fallback;
  };
  const target = pick("url", "").slice(0, 500);
  const niche = sanitize(pick("niche", "local services"), "local services");
  const city = sanitize(pick("city", "Dhaka"), "Dhaka");
  const countryHint = sanitize(pick("country", ""), "");
  const phone = pick("phone", "").slice(0, 40);
  const name = sanitize(pick("name", "Scanned website"), "Scanned website");

  if (target) {
    let cacheKey = target.toLowerCase();
    try {
      const parsed = new URL(/^https?:\/\//i.test(target) ? target : "https://" + target);
      cacheKey = (parsed.hostname + parsed.pathname + parsed.search).toLowerCase();
    } catch (err) {}
    const cached = sandboxCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
      return json(cached.body);
    }
    if (!sandboxLimiter(ip)) {
      return json({ ok: false, code: "RATE_LIMITED", error: "rate limited, try again in a minute" }, 429);
    }
    const { facts, html } = await auditExternal(target);
    const preset = channelsForCountry(countryHint);
    const phoneInfo = classifyPhone(phone, countryHint);
    const primary = pickPrimaryChannel(facts.channel_links || {}, preset, phoneInfo.type);
    const lead = scoreLead({
      ...facts,
      name,
      niche,
      zone: city,
      country: countryHint,
      track: "Track B",
      primary_channel: primary,
      phone,
    });
    const audit = auditLead(
      { ...facts, name, niche, zone: city, country: countryHint, track: "Track B", primary_channel: primary, phone, phone_type: phoneInfo.type, whatsapp_verified: Boolean(facts.channel_links && facts.channel_links.whatsapp) },
      { html, dead_links: facts.dead_links, audited_at: nowIso() }
    );
    const body = {
      ok: true,
      live: true,
      sample: false,
      niche,
      city,
      country: countryHint,
      audit: {
        friction_score: lead.friction_score,
        friction_max: 100,
        leak_summary: audit.money_leak_summary,
        leak_count: audit.defects.length,
        defect_codes: audit.defect_codes,
        money_leaks: audit.defects.map((d) => ({ code: d.code, impact: d.impact })),
        capability_tier: lead.capability_tier,
        primary_channel: primary,
        channels: preset,
        phone_type: phoneInfo.type,
        phone_state: audit.phone_state,
        phone_state_label: audit.phone_state_label,
        whatsapp_verified: Boolean(facts.channel_links && facts.channel_links.whatsapp),
        social_profiles: audit.social_profiles || [],
        social_activity: audit.social_activity,
        niche_findings: audit.niche_findings || [],
        niche_detected: audit.niche_detected || "",
        findings: audit.findings || [],
        rules_version: audit.rules_version,
        audited_at: audit.audited_at,
        tech_stack: audit.tech_stack,
        dead_links: audit.dead_links,
        outreach_url: audit.outreach_url,
        facts,
      },
    };
    sandboxCache.set(cacheKey, { at: Date.now(), body });
    return json(body);
  }

  // No URL supplied: return the blind preview cards only, clearly marked as a
  // sample, so the landing page never claims a live audit it did not run.
  const teasers = [
    redactLead({
      track: "Track C",
      zone: city,
      capability_tier: "Multi-Branch Chain",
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

// ---------------------------------------------------------------- discovery jobs (web workflow)
// Server-side discovery uses the approved provider order: Serper (primary paid),
// SerpApi (secondary/fallback), then DuckDuckGo (free fallback). Results are
// normalized, deduplicated, DNC-filtered, and audited through the same
// SSRF-guarded auditExternal/scoreLead path the rest of the Worker uses. Saving a
// candidate to the workspace goes through /api/leads/add-manual so quota, dedupe
// and lead policy stay in one place.

const DISCOVERY_MODES = ["api", "hybrid", "free"];
const DISCOVERY_MIN_LIMIT = 1;
const DISCOVERY_MAX_LIMIT = 10;
const DISCOVERY_DEFAULT_LIMIT = 5;
const DISCOVERY_AUDIT_CONCURRENCY = 3;
const DISCOVERY_PROVIDER_TIMEOUT_MS = 10000;

function discoveryClean(value, max) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function frictionBand(score) {
  const value = intOrZero(score);
  if (value >= 70) return "critical";
  if (value >= 40) return "amber";
  return "green";
}

function discoveryProviders(env, userKeys) {
  const serperKey = String((userKeys && userKeys.serper) || (env && env.SERPER_API_KEY) || "").trim();
  const serpApiKey = String((userKeys && userKeys.serpapi) || (env && env.SERPAPI_API_KEY) || "").trim();
  return {
    serper: { id: "serper", label: "Serper", priority: 1, configured: Boolean(serperKey), key: serperKey, free: false },
    serpapi: { id: "serpapi", label: "SerpApi", priority: 2, configured: Boolean(serpApiKey), key: serpApiKey, free: false },
    duckduckgo: { id: "duckduckgo", label: "DuckDuckGo", priority: 3, configured: true, key: "", free: true },
  };
}

function providerPublicView(env) {
  const all = discoveryProviders(env);
  return [all.serper, all.serpapi, all.duckduckgo].map((p) => ({
    id: p.id,
    label: p.label,
    priority: p.priority,
    configured: p.configured,
    free: p.free,
    key_storage: p.free ? "none" : "server",
  }));
}

async function fetchProvider(url, options = {}, timeoutMs = DISCOVERY_PROVIDER_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function discoveryGl(country) {
  const raw = String(country || "").trim();
  if (/^[a-z]{2}$/i.test(raw)) return raw.toLowerCase();
  const codes = {
    bangladesh: "bd", philippines: "ph", india: "in", pakistan: "pk", "sri lanka": "lk",
    "united states": "us", "united kingdom": "gb", canada: "ca", australia: "au",
    singapore: "sg", malaysia: "my", indonesia: "id", "united arab emirates": "ae",
    "saudi arabia": "sa", thailand: "th", vietnam: "vn", "south africa": "za",
  };
  return codes[raw.toLowerCase()] || "";
}

function normalizeDiscoveryPlace(item, provider) {
  const src = item || {};
  const name = discoveryClean(src.name || src.title, 160);
  if (!name) return null;
  const websiteRaw = discoveryClean(src.website || src.link, 300);
  let website = "";
  if (websiteRaw) {
    try {
      const parsed = new URL(publicUrl(websiteRaw));
      if (parsed.protocol === "http:" || parsed.protocol === "https:") website = parsed.toString();
    } catch (err) {
      website = "";
    }
  }
  return {
    name,
    address: discoveryClean(src.address, 200),
    phone: discoveryClean(src.phone, 40),
    website,
    place_id: discoveryClean(src.place_id || src.placeId, 200),
    category: discoveryClean(src.category, 80),
    rating: Math.max(0, Math.min(5, parseFloat(src.rating) || 0)),
    reviews: Math.max(0, intOrZero(src.reviews || src.ratingCount || src.rating_count)),
    source_provider: provider,
  };
}

async function serperMapsSearch(key, query, limit, gl) {
  const body = { q: query, num: limit };
  if (gl) body.gl = gl;
  const response = await fetchProvider("https://google.serper.dev/maps", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("http_" + response.status);
  const data = await response.json();
  const rows = safeList(data && (data.places || data.localResults));
  return rows
    .map((item) => normalizeDiscoveryPlace({ ...item, name: item && (item.title || item.name), phone: item && (item.phoneNumber || item.phone), website: item && (item.website || item.link), place_id: item && (item.placeId || item.place_id), category: item && (item.category || item.type), reviews: item && (item.ratingCount || item.reviews) }, "serper"))
    .filter(Boolean);
}

async function serpApiMapsSearch(key, query, limit, gl) {
  const params = new URLSearchParams({ engine: "google_maps", type: "search", hl: "en", q: query, api_key: key });
  if (gl) params.set("gl", gl);
  const response = await fetchProvider("https://serpapi.com/search.json?" + params.toString(), { method: "GET" });
  if (!response.ok) throw new Error("http_" + response.status);
  const data = await response.json();
  if (data && data.error && !data.local_results) throw new Error("provider_error");
  const local = data && data.local_results;
  const rows = Array.isArray(local) ? local : safeList(local && local.places);
  return rows
    .map((item) => normalizeDiscoveryPlace({ ...item, name: item && (item.title || item.name), website: item && item.website, place_id: item && (item.place_id || item.data_id), category: item && (item.type || item.category), reviews: item && (item.reviews || item.rating_count) }, "serpapi"))
    .slice(0, limit)
    .filter(Boolean);
}

function decodeDuckDuckGoLink(href) {
  let link = String(href || "").trim();
  if (link.startsWith("//")) link = "https:" + link;
  try {
    const parsed = new URL(link);
    if (/(^|\.)duckduckgo\.com$/i.test(parsed.hostname)) {
      const target = parsed.searchParams.get("uddg");
      if (target) return decodeURIComponent(target);
    }
  } catch (err) {}
  return link;
}

function parseDuckDuckGoResults(html, limit) {
  const text = String(html || "");
  const out = [];
  const linkRe = /<a[^>]+class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = linkRe.exec(text)) && out.length < limit) {
    const link = decodeDuckDuckGoLink(match[1]);
    if (!/^https?:\/\//i.test(link)) continue;
    const name = match[2]
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ")
      .trim();
    const place = normalizeDiscoveryPlace({ name, website: link }, "duckduckgo");
    if (place) out.push(place);
  }
  return out;
}

async function duckDuckGoSearch(query, limit) {
  const response = await fetchProvider("https://html.duckduckgo.com/html/", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": "Mozilla/5.0 (compatible; RentaSweepDiscovery/1.0)",
    },
    body: "q=" + encodeURIComponent(query),
  });
  if (!response.ok) throw new Error("http_" + response.status);
  return parseDuckDuckGoResults(await response.text(), limit);
}

function discoveryProviderError(err) {
  if (err && err.name === "AbortError") return "timeout";
  const message = String((err && err.message) || "");
  if (/^http_\d+$/.test(message)) return message;
  if (message === "provider_error") return "provider_error";
  return "network_error";
}

async function runDiscoveryWaterfall(env, { query, limit, mode, gl, userKeys }) {
  const providers = discoveryProviders(env, userKeys);
  const order = mode === "free"
    ? [providers.duckduckgo]
    : mode === "api"
      ? [providers.serper, providers.serpapi]
      : [providers.serper, providers.serpapi, providers.duckduckgo];
  const attempts = [];
  for (const provider of order) {
    if (!provider.free && !provider.configured) {
      attempts.push({ provider: provider.id, status: "skipped", reason: "not_configured" });
      continue;
    }
    try {
      let places = [];
      if (provider.id === "serper") places = await serperMapsSearch(provider.key, query, limit, gl);
      else if (provider.id === "serpapi") places = await serpApiMapsSearch(provider.key, query, limit, gl);
      else places = await duckDuckGoSearch(query, limit);
      if (places.length) {
        attempts.push({ provider: provider.id, status: "ok", results: places.length });
        return { places: places.slice(0, limit), provider_used: provider.id, attempts };
      }
      attempts.push({ provider: provider.id, status: "empty", results: 0 });
    } catch (err) {
      attempts.push({ provider: provider.id, status: "error", error: discoveryProviderError(err) });
    }
  }
  return { places: [], provider_used: null, attempts };
}

function discoveryDedupeKey(place) {
  if (place.place_id) return "id:" + String(place.place_id).toLowerCase();
  const domain = normalizedDomain(place.website || "");
  if (domain) return "domain:" + domain;
  const phone = String(place.phone || "").replace(/\D/g, "");
  if (phone) return "phone:" + phone;
  return "name:" + String(place.name || "").toLowerCase() + "|" + String(place.address || "").toLowerCase();
}

async function buildDiscoveryCandidate(env, user, place, context, dnc) {
  const website = String(place.website || "").trim();
  const domain = normalizedDomain(website);
  const phoneRaw = String(place.phone || "").trim();
  const country = context.country;
  const phoneInfo = classifyPhone(phoneRaw, country);
  const phoneValue = phoneInfo.e164 || phoneRaw;
  const placeKey = String(place.place_id || website || (place.name + "|" + context.location + "|" + phoneRaw).toLowerCase());
  const placeHash = await sha256Hex(placeKey);
  const proofId = "pf_" + placeHash.slice(0, 16);
  let alreadySaved = false;
  try {
    const existing = await env.DB.prepare("SELECT id FROM leads WHERE user_id = ? AND place_hash = ?").bind(user.id, placeHash).first();
    alreadySaved = Boolean(existing);
  } catch (err) {}
  const preset = channelsForCountry(country);
  let emailAddress = "";
  let auditStatus = "no_website";
  let score = 100;
  let band = "critical";
  let leakSummary = "No website on Maps or in organic search.";
  let defects = [{ code: "no_site", label: "No website on Maps or in organic search" }];
  let primary = pickPrimaryChannel({}, preset, phoneInfo.type);
  let auditExtras = {
    social_profiles: [], niche_findings: [], niche_detected: detectIndustry(context.category), findings: [],
    rules_version: AUDIT_RULES_VERSION, audited_at: null, whatsapp_verified: false,
    phone_state: whatsappState({ phoneType: phoneInfo.type }).state,
    phone_state_label: whatsappState({ phoneType: phoneInfo.type }).label,
  };
  if (website) {
    const check = validatePublicUrl(website);
    if (check.error) {
      auditStatus = "blocked";
      score = null;
      band = null;
      leakSummary = "";
      defects = [];
    } else {
      const live = await auditExternal(website);
      const facts = (live && live.facts) || {};
      if (String(facts.error || "").startsWith("SSRF_BLOCKED")) {
        auditStatus = "blocked";
        score = null;
        band = null;
        leakSummary = "";
        defects = [];
      } else if (!facts.fetched) {
        auditStatus = "unreachable";
        score = null;
        band = null;
        leakSummary = facts.http_status ? "Website answered HTTP " + facts.http_status + " without readable content." : "Website could not be fetched.";
        defects = [];
      } else {
        const links = facts.channel_links || {};
        const emailMatch = String((live && live.html) || "").match(/mailto:([^"'<>\s?]+)/i);
        if (emailMatch && /@/.test(emailMatch[1])) emailAddress = emailMatch[1].trim().slice(0, 200);
        primary = pickPrimaryChannel(links, preset, phoneInfo.type);
        const input = {
          ...facts, name: place.name, business_name: place.name, niche: context.category,
          zone: context.location, country, track: "Track B", primary_channel: primary,
          phone: phoneValue, rating: place.rating, reviews: place.reviews,
        };
        const scored = scoreLead(input);
        const audit = auditLead(input, { html: (live && live.html) || "", dead_links: facts.dead_links, audited_at: nowIso() });
        const candidatePhoneState = whatsappState({ phoneType: phoneInfo.type, whatsappVerified: Boolean(links.whatsapp) });
        auditExtras = {
          social_profiles: audit.social_profiles || [],
          niche_findings: audit.niche_findings || [],
          niche_detected: audit.niche_detected || "",
          findings: audit.findings || [],
          rules_version: audit.rules_version || AUDIT_RULES_VERSION,
          audited_at: audit.audited_at || nowIso(),
          whatsapp_verified: Boolean(links.whatsapp),
          phone_state: candidatePhoneState.state,
          phone_state_label: candidatePhoneState.label,
        };
        score = intOrZero(scored.friction_score);
        band = frictionBand(score);
        leakSummary = String(audit.money_leak_summary || scored.leak_summary || "");
        defects = defectList(scored).map((item) => ({ code: item[0], label: item[1] }));
        const scoredCodeToAudit = {
          no_site: "NO_WEBSITE", insecure_http: "BROKEN_SSL", no_mobile_viewport: "NOT_MOBILE",
          slow_mobile: "SLOW_PAGE", no_conversion_path: "NO_CTA", no_local_schema: "NO_LOCAL_SCHEMA",
        };
        for (const tag of audit.defects || []) {
          if (defects.some((d) => d.code === tag.code || scoredCodeToAudit[d.code] === tag.code)) continue;
          defects.push({ code: tag.code, label: String(tag.label || String(tag.code || "").replace(/_/g, " ").toLowerCase()) });
        }
        auditStatus = "audited";
      }
    }
  }
  return {
    place_id: place.place_id || "",
    place_hash: placeHash,
    proof_id: proofId,
    business_name: place.name,
    category: context.category,
    address: place.address || "",
    location: context.location,
    country,
    phone: phoneValue,
    website,
    normalized_domain: domain,
    email: emailAddress,
    rating: place.rating,
    reviews: place.reviews,
    source_provider: place.source_provider || "",
    audit_status: auditStatus,
    friction_score: score,
    friction_band: band,
    leak_summary: leakSummary,
    defect_codes: defects.map((d) => d.code),
    money_leaks: defects,
    primary_channel: primary,
    business_profile_url: businessProfileUrl(place.place_id),
    social_profiles: auditExtras.social_profiles,
    social_activity: { state: "not_checked", note: "Public social activity was not checked. This is not a claim of inactivity." },
    niche_findings: auditExtras.niche_findings,
    niche_detected: auditExtras.niche_detected,
    findings: auditExtras.findings,
    rules_version: auditExtras.rules_version,
    audited_at: auditExtras.audited_at,
    whatsapp_verified: auditExtras.whatsapp_verified,
    phone_state: auditExtras.phone_state,
    phone_state_label: auditExtras.phone_state_label,
    already_saved: alreadySaved,
  };
}

async function mapDiscoveryLimit(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

function discoveryJobView(row, includeCandidates = true) {
  let payload = {};
  let result = {};
  try { payload = JSON.parse(row.payload_json || "{}") || {}; } catch (err) { payload = {}; }
  try { result = JSON.parse(row.result_json || "{}") || {}; } catch (err) { result = {}; }
  const view = {
    id: row.id,
    job_type: row.job_type,
    status: row.status,
    location: payload.location || "",
    category: payload.category || "",
    country: payload.country || "",
    mode: payload.mode || "hybrid",
    limit: intOrZero(payload.limit) || DISCOVERY_DEFAULT_LIMIT,
    query: payload.query || "",
    provider_used: result.provider_used || null,
    provider_attempts: safeList(result.provider_attempts),
    counts: result.counts || null,
    error_summary: result.error_summary || "",
    plan_version: payload.plan_version || null,
    normalized_plan: payload.normalized_plan || null,
    target_summary: result.target_summary || payload.target_summary || null,
    partitions: safeList(result.partitions),
    warnings: safeList(result.warnings || (payload.normalized_plan && payload.normalized_plan.warnings)),
    checkpoint: result.checkpoint || null,
    failed_units: safeList(result.partitions).filter((p) => p.state === "failed").map((p) => ({ partition_id: p.partition_id, query: p.query, error: p.error || "Unit failed.", retry_count: intOrZero(p.retry_count), provider_attempts: safeList(p.provider_attempts) })),
    queued_units: safeList(result.partitions).filter((p) => p.state === "queued").length,
    can_pause: ["queued", "running", "paused"].includes(String(row.status)) && row.status !== "paused",
    can_resume: row.status === "paused" || row.status === "queued",
    can_cancel: !["completed", "cancelled"].includes(String(row.status)),
    can_retry: ["failed", "partial", "paused"].includes(String(row.status)),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (includeCandidates) view.candidates = safeList(result.candidates);
  return view;
}

// ---------------------------------------------------------------- discovery v1 plan builder

const DISCOVERY_PLAN_VERSION = "1.0";
const DISCOVERY_SEARCH_MODES = ["precise", "balanced", "expanded", "custom"];
const DISCOVERY_TARGET_SCOPES = ["job_total_unique", "per_location", "per_niche", "per_location_niche"];
const DISCOVERY_MAX_PARTITIONS = 12;
const DISCOVERY_FETCH_PER_PARTITION = 10;
const DISCOVERY_MAX_TARGET = 500;
const DISCOVERY_MAX_PLANNED = 1000;
const DISCOVERY_COUNTRY_ALIASES = {
  uk: "GB", "united kingdom": "GB", "great britain": "GB", england: "GB", scotland: "GB", wales: "GB",
  usa: "US", "united states": "US", "united states of america": "US", us: "US",
  uae: "AE", "united arab emirates": "AE", bangladesh: "BD", canada: "CA", australia: "AU",
  india: "IN", pakistan: "PK", "saudi arabia": "SA", qatar: "QA", singapore: "SG",
  germany: "DE", france: "FR", netherlands: "NL", spain: "ES", italy: "IT", ireland: "IE",
  "new zealand": "NZ", "south africa": "ZA", nigeria: "NG", kenya: "KE", malaysia: "MY",
  indonesia: "ID", philippines: "PH", turkey: "TR", mexico: "MX", brazil: "BR", argentina: "AR",
  sweden: "SE", norway: "NO", denmark: "DK", switzerland: "CH", belgium: "BE", austria: "AT",
  poland: "PL", portugal: "PT", greece: "GR", "czech republic": "CZ", romania: "RO",
  ukraine: "UA", israel: "IL", egypt: "EG", morocco: "MA", ghana: "GH", "sri lanka": "LK",
  nepal: "NP", thailand: "TH", vietnam: "VN", japan: "JP", "south korea": "KR", china: "CN",
  "hong kong": "HK", taiwan: "TW",
};

function discoveryCountryCode(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  if (DISCOVERY_COUNTRY_ALIASES[lower]) return DISCOVERY_COUNTRY_ALIASES[lower];
  if (/^[a-z]{2}$/i.test(raw)) {
    const code = raw.toUpperCase();
    if (["XX", "ZZ", "T1", "EU", "UN"].includes(code)) return "";
    return code;
  }
  return "";
}

function discoverySlug(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "item";
}

function discoveryIsV1(payload) {
  return Boolean(
    Array.isArray(payload.countries) || Array.isArray(payload.locations) ||
    Array.isArray(payload.niches) || payload.plan_version != null ||
    payload.search != null || payload.target != null
  );
}

const DISCOVERY_FILTER_WEBSITE = ["any", "yes", "no"];
const DISCOVERY_FILTER_LIMITS = { min_rating: 5, min_reviews: 1000000 };
const DISCOVERY_FILTER_TRI = ["whatsapp", "reception", "email"];

// Optional lead requirements for a discovery plan. Website, rating and review
// limits apply to provider results before dedupe, the target budget and the
// audit. WhatsApp, reception and email are audited facts, so they apply after
// the audit and rejected businesses do not use the target budget.
function normalizeDiscoveryFilters(raw, errors) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = { website: "any", min_rating: 0, min_reviews: 0, whatsapp: "any", reception: "any", email: "any" };
  const website = String(src.website == null || src.website === "" ? "any" : src.website).trim().toLowerCase();
  if (!DISCOVERY_FILTER_WEBSITE.includes(website)) {
    errors.push({ code: "INVALID_FILTER", field: "filters.website", message: "filters.website must be any, yes or no." });
  } else {
    out.website = website;
  }
  for (const key of DISCOVERY_FILTER_TRI) {
    const value = String(src[key] == null || src[key] === "" ? "any" : src[key]).trim().toLowerCase();
    if (!DISCOVERY_FILTER_WEBSITE.includes(value)) {
      errors.push({ code: "INVALID_FILTER", field: "filters." + key, message: "filters." + key + " must be any, yes or no." });
    } else {
      out[key] = value;
    }
  }
  if (src.min_rating != null && src.min_rating !== "") {
    const rating = Number(src.min_rating);
    if (!Number.isFinite(rating) || rating < 0 || rating > DISCOVERY_FILTER_LIMITS.min_rating) {
      errors.push({ code: "INVALID_FILTER", field: "filters.min_rating", message: "filters.min_rating must be a number from 0 to 5." });
    } else {
      out.min_rating = Math.round(rating * 10) / 10;
    }
  }
  if (src.min_reviews != null && src.min_reviews !== "") {
    const reviews = Number(src.min_reviews);
    if (!Number.isFinite(reviews) || reviews < 0 || reviews > DISCOVERY_FILTER_LIMITS.min_reviews || Math.floor(reviews) !== reviews) {
      errors.push({ code: "INVALID_FILTER", field: "filters.min_reviews", message: "filters.min_reviews must be a whole number from 0 to 1000000." });
    } else {
      out.min_reviews = reviews;
    }
  }
  return out;
}

function discoveryFiltersActive(filters) {
  const f = filters || {};
  return Boolean((f.website && f.website !== "any") || Number(f.min_rating || 0) > 0 || intOrZero(f.min_reviews) > 0
    || DISCOVERY_FILTER_TRI.some((key) => f[key] && f[key] !== "any"));
}

function discoveryFilterSummary(filters) {
  const f = filters || {};
  const parts = [];
  if (f.website === "no") parts.push("no website");
  if (f.website === "yes") parts.push("has a website");
  if (Number(f.min_rating || 0) > 0) parts.push("rating " + f.min_rating + "+");
  if (intOrZero(f.min_reviews) > 0) parts.push(intOrZero(f.min_reviews) + "+ reviews");
  if (f.whatsapp === "yes") parts.push("WhatsApp verified");
  if (f.whatsapp === "no") parts.push("no verified WhatsApp");
  if (f.reception === "yes") parts.push("reception or landline");
  if (f.reception === "no") parts.push("no reception or landline");
  if (f.email === "yes") parts.push("email found");
  if (f.email === "no") parts.push("no email found");
  return parts.length ? parts.join(", ") : "none";
}

function discoveryPlacePassesFilters(place, filters) {
  const f = filters || {};
  const website = String((place && place.website) || "").trim();
  const hasWebsite = Boolean(website) && website.toLowerCase() !== "none";
  if (f.website === "yes" && !hasWebsite) return false;
  if (f.website === "no" && hasWebsite) return false;
  if (Number(f.min_rating || 0) > 0 && Number((place && place.rating) || 0) < Number(f.min_rating)) return false;
  if (intOrZero(f.min_reviews) > 0 && Number((place && place.reviews) || 0) < intOrZero(f.min_reviews)) return false;
  return true;
}

function discoveryCandidatePassesFilters(candidate, filters) {
  const f = filters || {};
  const c = candidate || {};
  const codes = Array.isArray(c.defect_codes) ? c.defect_codes : [];
  const verifiedWhatsapp = c.whatsapp_verified === true || c.phone_state === "VERIFIED_WHATSAPP";
  if (f.whatsapp === "yes" && !verifiedWhatsapp) return false;
  if (f.whatsapp === "no" && verifiedWhatsapp) return false;
  const reception = String(c.primary_channel || "").toLowerCase() === "call" || c.phone_state === "RECEPTION_LANDLINE" || codes.includes("RECEPTION");
  if (f.reception === "yes" && !reception) return false;
  if (f.reception === "no" && reception) return false;
  const hasEmail = Boolean(String(c.email || "").trim());
  if (f.email === "yes" && !hasEmail) return false;
  if (f.email === "no" && hasEmail) return false;
  return true;
}

async function discoveryFiltersAllowed(env, user, plan) {
  const rollout = await readFeatureRollout(env);
  const paid = plan === "PRO" || plan === "AGENCY" || plan === "OWNER";
  return featureAllowedFor(user, plan, "lead_filters", rollout, paid);
}

// Shared search knowledge. Discovery plans store their country, place and
// niche terms without any user identity. Every plan read and every suggestion
// request uses the same pool, so the service improves from real searches.
async function recordSearchKnowledge(env, plan) {
  if (!plan) return;
  try {
    const now = nowIso();
    const rows = [];
    for (const code of plan.countries || []) if (code) rows.push(["country", String(code).trim().toLowerCase().slice(0, 40), String(code).trim().toUpperCase().slice(0, 8)]);
    for (const loc of plan.locations || []) {
      const name = String((loc && (loc.raw_input || loc.label)) || "").trim().toLowerCase();
      if (!name || (loc && loc.type === "country")) continue;
      rows.push([loc && loc.type === "city" ? "city" : "place", name.slice(0, 120), String((loc && loc.country_code) || "").toUpperCase().slice(0, 8)]);
    }
    for (const niche of plan.niches || []) {
      const phrase = String((niche && (niche.phrase || niche.name || niche.custom_phrase)) || "").trim().toLowerCase();
      if (phrase) rows.push(["niche", phrase.slice(0, 120), ""]);
    }
    const seen = new Set();
    for (const [kind, value, cc] of rows) {
      const key = kind + "|" + value + "|" + cc;
      if (!value || seen.has(key)) continue;
      seen.add(key);
      try {
        await env.DB.prepare(
          "INSERT INTO search_knowledge (kind, value, country_code, uses, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(kind, value, country_code) DO UPDATE SET uses = uses + 1, updated_at = excluded.updated_at"
        ).bind(kind, value, cc, now, now).run();
      } catch (err) {}
    }
  } catch (err) {}
}

const DISCOVERY_FILTER_LOCK_MESSAGE = "Lead requirements (website, rating, review count, WhatsApp, reception and email) are not included in your plan.";

function normalizeDiscoveryPlan(payload) {
  const errors = [];
  const warnings = [];
  const isV1 = discoveryIsV1(payload);
  let countries = [];
  let rawLocations = [];
  let rawNiches = [];
  let targetValue = 10;
  let scope = "job_total_unique";
  let includeExisting = false;
  let searchMode = "balanced";
  let legacy = null;
  if (!isV1) {
    // Legacy shape (location/category/country/limit/mode) stays accepted so old
    // clients and existing jobs keep working. It normalizes to the same plan.
    const location = discoveryClean(payload.location || payload.city || payload.zone, 120);
    const category = discoveryClean(payload.category || payload.niche, 120);
    const country = discoveryClean(payload.country, 80);
    if (!location || !category) {
      errors.push({ code: "INVALID_INPUT", field: "location", message: "Location and category are required." });
    }
    const countryCode = country ? discoveryCountryCode(country) : "";
    if (country && !countryCode) {
      errors.push({ code: "INVALID_COUNTRY", field: "country", message: "Unknown country: " + country + ". Use a country name or ISO 3166-1 alpha-2 code." });
    }
    const limit = Math.max(DISCOVERY_MIN_LIMIT, Math.min(DISCOVERY_MAX_LIMIT, intOrZero(payload.limit) || DISCOVERY_DEFAULT_LIMIT));
    targetValue = limit;
    searchMode = "custom";
    legacy = { location, category, country, countryCode, limit, rawMode: payload.mode };
    if (location) rawLocations.push({ country_code: countryCode, raw_input: location, name: location, type: "locality" });
    if (category) rawNiches.push({ custom_phrase: category, name: category, source: "custom" });
  } else {
    const rawCountries = Array.isArray(payload.countries)
      ? payload.countries
      : (payload.country != null && payload.country !== "" ? [payload.country] : []);
    for (const item of rawCountries) {
      const label = String(item || "").trim().replace(/^.*?:\s*/, "").slice(0, 80);
      if (!label) continue;
      const code = discoveryCountryCode(label);
      if (!code) {
        errors.push({ code: "INVALID_COUNTRY", field: "countries", message: "Unknown country: " + label + ". Use a country name or ISO 3166-1 alpha-2 code." });
        continue;
      }
      if (!countries.includes(code)) countries.push(code);
    }
    rawLocations = Array.isArray(payload.locations) ? payload.locations : [];
    rawNiches = Array.isArray(payload.niches) ? payload.niches : [];
    const search = payload.search && typeof payload.search === "object" ? payload.search : {};
    const wantedMode = String(search.mode || payload.mode || "balanced").trim().toLowerCase();
    if (!DISCOVERY_SEARCH_MODES.includes(wantedMode)) {
      errors.push({ code: "INVALID_INPUT", field: "search.mode", message: "search.mode must be precise, balanced, expanded or custom." });
    } else {
      searchMode = wantedMode;
    }
    const target = payload.target && typeof payload.target === "object" ? payload.target : {};
    const wantedScope = String(target.scope || "job_total_unique").trim();
    if (!DISCOVERY_TARGET_SCOPES.includes(wantedScope)) {
      errors.push({ code: "TARGET_INVALID", field: "target.scope", message: "target.scope must be job_total_unique, per_location, per_niche or per_location_niche." });
    } else {
      scope = wantedScope;
    }
    const rawValue = target.value != null && target.value !== "" ? target.value : (payload.limit != null && payload.limit !== "" ? payload.limit : 10);
    targetValue = intOrZero(rawValue);
    if (targetValue < 1 || targetValue > DISCOVERY_MAX_TARGET) {
      errors.push({ code: "TARGET_INVALID", field: "target.value", message: "target.value must be a whole number from 1 to " + DISCOVERY_MAX_TARGET + "." });
      targetValue = Math.max(1, Math.min(DISCOVERY_MAX_TARGET, targetValue || 10));
    }
    includeExisting = target.include_existing === true;
    if (!rawNiches.length) {
      errors.push({ code: "NICHE_EMPTY", field: "niches", message: "Choose at least one niche or enter a custom niche phrase." });
    }
  }
  const filters = normalizeDiscoveryFilters(payload.filters, errors);
  if (!rawLocations.length && isV1) {
    // No explicit location: search each selected country as a whole.
    for (const code of countries) rawLocations.push({ country_code: code, raw_input: "", name: code, type: "country" });
  }
  if (!countries.length && isV1) {
    errors.push({ code: "INVALID_COUNTRY", field: "countries", message: "Choose at least one country from the supported list." });
  }
  // Locations
  const locations = [];
  const locationSeen = new Set();
  for (const item of rawLocations) {
    const source = item && typeof item === "object" ? item : { raw_input: item };
    const rawInput = String(source.raw_input || source.name || source.label || "").trim().slice(0, 120);
    const type = ["country", "region", "city", "locality", "district", "postcode"].includes(String(source.type || "").toLowerCase())
      ? String(source.type).toLowerCase()
      : (rawInput ? "locality" : "country");
    if (!rawInput && type !== "country") {
      errors.push({ code: "INVALID_LOCATION", field: "locations", message: "Each location needs a place name or a country-wide entry." });
      continue;
    }
    const explicitCode = discoveryCountryCode(source.country_code || source.country || "");
    const code = explicitCode || (countries.length === 1 ? countries[0] : "");
    if (isV1) {
      if (!code) {
        errors.push({ code: "LOCATION_COUNTRY_REQUIRED", field: "locations", message: "Location \"" + (rawInput || "country") + "\" needs a country when several countries are selected." });
        continue;
      }
      if (countries.length && !countries.includes(code)) {
        errors.push({ code: "LOCATION_COUNTRY_MISMATCH", field: "locations", message: "Location \"" + (rawInput || code) + "\" is not in the selected country list." });
        continue;
      }
    }
    const key = (code || "xx") + ":" + (rawInput || "*" + type).toLowerCase();
    if (locationSeen.has(key)) continue;
    locationSeen.add(key);
    locations.push({
      location_id: String(source.location_id || discoverySlug(rawInput || code || "country")),
      raw_input: rawInput,
      name: rawInput || code,
      label: rawInput || code,
      type,
      country_code: code,
      key,
    });
  }
  if (isV1 && locations.length && countries.length) {
    const missing = countries.filter((code) => !locations.some((loc) => loc.country_code === code));
    if (missing.length) warnings.push({ code: "COUNTRY_NO_LOCATION", message: "No location selected for: " + missing.join(", ") + ". Those countries are not searched." });
  }
  // Niches
  const niches = [];
  const nicheSeen = new Set();
  for (const item of rawNiches) {
    let phrase = "";
    let name = "";
    let taxonomyId = "";
    let source = "custom";
    if (item && typeof item === "object") {
      taxonomyId = String(item.taxonomy_id || "").trim();
      name = String(item.name || "").trim();
      const custom = String(item.custom_phrase || "").trim();
      phrase = custom || name || taxonomyId.replace(/_/g, " ");
      source = custom ? "custom" : taxonomyId ? "taxonomy" : "name";
    } else {
      phrase = String(item || "").trim();
      source = "custom";
    }
    phrase = phrase.slice(0, 120);
    if (!phrase) {
      errors.push({ code: "NICHE_EMPTY", field: "niches", message: "Each niche needs a name or a custom phrase." });
      continue;
    }
    if (!/[A-Za-z]/.test(phrase)) {
      errors.push({ code: "NICHE_INVALID_ALPHA", field: "niches", message: "Niche \"" + phrase + "\" needs letters, for example dentist." });
      continue;
    }
    const key = phrase.toLowerCase();
    if (nicheSeen.has(key)) continue;
    nicheSeen.add(key);
    niches.push({ taxonomy_id: taxonomyId, name: name || phrase, custom_phrase: source === "custom" ? phrase : "", phrase, source });
  }
  if (isV1 && countries.length > 1 && locations.length === 1 && locations[0].type !== "country") {
    warnings.push({ code: "SINGLE_LOCATION_MULTI_COUNTRY", message: "One location cannot be matched to several countries. Add a location per country or leave locations empty for country-wide search." });
  }
  const rawPartitions = [];
  for (const loc of locations) {
    for (const niche of niches) {
      const countryLabel = loc.country_code || "";
      const where = loc.type === "country" ? countryLabel : loc.raw_input + (countryLabel ? ", " + countryLabel : "");
      rawPartitions.push({ loc, niche, query: niche.phrase + " in " + where });
    }
  }
  if (rawPartitions.length > DISCOVERY_MAX_PARTITIONS) {
    errors.push({ code: "PLAN_TOO_LARGE", field: "locations", message: "This plan has " + rawPartitions.length + " location x niche partitions; the limit is " + DISCOVERY_MAX_PARTITIONS + ". Remove locations or niches." });
  }
  const locationsTouched = Array.from(new Set(locations.map((l) => l.key)));
  const nichesTouched = Array.from(new Set(niches.map((n) => n.phrase.toLowerCase())));
  const perLocationCount = () => niches.length;
  const perNicheCount = () => locations.length;
  const partitions = rawPartitions.slice(0, DISCOVERY_MAX_PARTITIONS).map(({ loc, niche, query }, index) => {
    let fetchLimit = Math.min(DISCOVERY_FETCH_PER_PARTITION, targetValue);
    if (scope === "per_location") fetchLimit = Math.min(DISCOVERY_FETCH_PER_PARTITION, Math.max(1, Math.ceil(targetValue / Math.max(1, perLocationCount()))));
    if (scope === "per_niche") fetchLimit = Math.min(DISCOVERY_FETCH_PER_PARTITION, Math.max(1, Math.ceil(targetValue / Math.max(1, perNicheCount()))));
    return {
      partition_id: (loc.country_code || "xx") + ":" + discoverySlug(loc.raw_input || "country") + ":" + discoverySlug(niche.phrase),
      index,
      country_code: loc.country_code,
      location: { location_id: loc.location_id, raw_input: loc.raw_input, name: loc.name, label: loc.label, type: loc.type, country_code: loc.country_code, key: loc.key },
      niche: { taxonomy_id: niche.taxonomy_id, name: niche.name, custom_phrase: niche.custom_phrase, phrase: niche.phrase, source: niche.source, key: niche.phrase.toLowerCase() },
      query,
      fetch_limit: fetchLimit,
      target_alloc: targetValue,
      state: "queued",
    };
  });
  const L = locationsTouched.length;
  const N = nichesTouched.length;
  const maxIntended = scope === "job_total_unique" ? targetValue : scope === "per_location" ? L * targetValue : scope === "per_niche" ? N * targetValue : L * N * targetValue;
  const fetchCeiling = partitions.reduce((sum, part) => sum + part.fetch_limit, 0);
  if (maxIntended > DISCOVERY_MAX_PLANNED) {
    errors.push({ code: "TARGET_TOO_LARGE", field: "target", message: "The target ceiling for this plan is " + maxIntended + " leads; the per-job limit is " + DISCOVERY_MAX_PLANNED + ". Lower the target value or select fewer combinations." });
  }
  if (fetchCeiling < maxIntended) {
    warnings.push({ code: "TARGET_EXCEEDS_FETCH_CEILING", message: "This build fetches at most " + DISCOVERY_FETCH_PER_PARTITION + " provider results per partition (plan fetch ceiling " + fetchCeiling + "). The target of " + maxIntended + " is a ceiling, not a guaranteed volume." });
  }
  if (niches.some((n) => n.source === "custom")) {
    warnings.push({ code: "CUSTOM_NICHE_PHRASE", message: "Custom niche phrases are sent to the search provider as written. They are not mapped to a research taxonomy." });
  }
  if (isV1 && searchMode === "custom") {
    warnings.push({ code: "CUSTOM_SEARCH_MODE", message: "Custom search uses hybrid provider mode unless search.fetch_mode explicitly sets api, hybrid or free." });
  }
  if (isV1 && countries.length && !rawNiches.length) warnings.push({ code: "NICHE_EMPTY", message: "No niche selected." });
  let fetchMode = "hybrid";
  if (payload.search && typeof payload.search === "object" && DISCOVERY_MODES.includes(String(payload.search.fetch_mode || "").toLowerCase())) {
    fetchMode = String(payload.search.fetch_mode).toLowerCase();
  } else if (legacy) {
    fetchMode = legacy.rawMode && DISCOVERY_MODES.includes(String(legacy.rawMode).toLowerCase()) ? String(legacy.rawMode).toLowerCase() : "hybrid";
  } else if (searchMode === "precise") {
    fetchMode = "api";
  } else if (searchMode === "expanded") {
    fetchMode = "free";
  }
  if (legacy && legacy.rawMode && !DISCOVERY_MODES.includes(String(legacy.rawMode).toLowerCase())) {
    errors.push({ code: "INVALID_INPUT", field: "mode", message: "Mode must be api, hybrid or free." });
  }
  const scopeLabel = scope === "job_total_unique" ? "across the whole job" : scope === "per_location" ? "for each location" : scope === "per_niche" ? "for each niche" : "for each location and niche pair";
  const targetSummary = {
    scope,
    value: targetValue,
    include_existing: includeExisting,
    partitions: partitions.length,
    locations: L,
    niches: N,
    max_intended: maxIntended,
    fetch_ceiling: fetchCeiling,
    explanation: "At most " + targetValue + " unique leads " + scopeLabel + ". Duplicates across partitions are removed before the target is applied. Existing saved leads are " + (includeExisting ? "included in the target count." : "not counted toward the target."),
  };
  if (discoveryFiltersActive(filters)) {
    targetSummary.explanation += " Lead filters applied: " + discoveryFilterSummary(filters) + ". Rating and review limits use the provider data when it is present.";
  }
  const plan = {
    plan_version: DISCOVERY_PLAN_VERSION,
    source_shape: isV1 ? "v1" : "legacy",
    search: { mode: searchMode, fetch_mode: fetchMode },
    filters,
    target: { scope, value: targetValue, include_existing: includeExisting },
    countries,
    locations: locations.map((loc) => ({ location_id: loc.location_id, raw_input: loc.raw_input, name: loc.name, label: loc.label, type: loc.type, country_code: loc.country_code })),
    niches,
    partitions,
    dedupe: { key: "place_id, then normalized domain, then phone digits, then name + address", scope: "applied across all partitions before the target ceiling" },
    target_summary: targetSummary,
    warnings,
  };
  return { ok: errors.length === 0, errors, warnings, plan };
}

// Country code for an active pack. Packs use dial codes in country_code, so the
// ISO code comes from a country name, ISO field or a known pack slug token.
function discoveryPackCountry(pack) {
  const p = pack || {};
  const direct = String(p.country_code || p.countryCode || p.iso2 || p.iso_code || "").trim();
  if (/^[a-z]{2}$/i.test(direct)) return direct.toUpperCase();
  for (const value of [p.country, p.country_name, p.name]) {
    const label = String(value || "").trim();
    if (!label) continue;
    const whole = discoveryCountryCode(label);
    if (whole) return whole;
    for (const piece of label.split(/[,\/|()]+/)) {
      const code = discoveryCountryCode(piece.trim());
      if (code) return code;
    }
  }
  const known = new Set(Object.values(DISCOVERY_COUNTRY_ALIASES));
  const tokens = String(p.slug || "").trim().toLowerCase().split("_").filter(Boolean);
  for (const token of [tokens[tokens.length - 1], tokens[0]]) {
    if (token && token.length === 2 && known.has(token.toUpperCase())) return token.toUpperCase();
  }
  return "";
}

// Reject a location that an active country pack lists under another country.
// This catches the reported UK selection with a New York location before any
// provider call. Unknown custom places pass through as written.
function discoveryEditDistance(a, b) {
  const s = String(a || "");
  const t = String(b || "");
  const m = s.length;
  const n = t.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function discoveryNameScore(query, candidate) {
  if (!query || !candidate) return 0;
  if (query === candidate) return 1;
  const max = Math.max(query.length, candidate.length);
  const sim = 1 - discoveryEditDistance(query, candidate) / max;
  if (query.length >= 3 && candidate.startsWith(query)) return Math.max(sim, 0.82);
  if (candidate.length >= 3 && query.startsWith(candidate)) return Math.max(sim, 0.82);
  return sim;
}

async function discoveryPackLocationError(env, ctx, allowed, locations) {
  let packs = [];
  try {
    packs = (await allPacks(env, ctx, allowed || "")).packs || [];
  } catch (err) {
    return null;
  }
  // Real place names per country: pack city, pack name, region and every zone.
  const index = new Map();
  const byCountry = new Map();
  const addName = (code, name) => {
    const display = discoveryClean(name, 80);
    const key = display.toLowerCase();
    if (!display || !key) return;
    if (!index.has(key)) index.set(key, new Set());
    index.get(key).add(code);
    if (!byCountry.has(code)) byCountry.set(code, new Map());
    if (!byCountry.get(code).has(key)) byCountry.get(code).set(key, display);
  };
  for (const pack of packs) {
    const code = discoveryPackCountry(pack);
    if (!code) continue;
    addName(code, pack.city);
    addName(code, pack.name);
    addName(code, pack.country);
    addName(code, pack.region);
    for (const zone of pack.zones || []) {
      const names = [zone && zone.name, zone && zone.label, zone && zone.city].concat(Array.isArray(zone && zone.aliases) ? zone.aliases : []);
      for (const name of names) addName(code, name);
    }
  }
  const entries = [];
  byCountry.forEach((names, code) => {
    names.forEach((display, key) => entries.push({ key, display, cc: code }));
  });
  for (const loc of locations || []) {
    if (!loc || !loc.raw_input || loc.type === "country") continue;
    const raw = String(loc.raw_input).trim();
    const key = raw.toLowerCase();
    const code = String(loc.country_code || "").toUpperCase();
    if (!key) continue;
    const owners = index.get(key);
    if (owners && owners.size) {
      if (!code || owners.has(code)) continue;
      const ownerList = Array.from(owners).sort();
      const suggestions = ownerList.map((cc) => ({ name: raw, country_code: cc, label: raw + ", " + cc, value: raw + ", " + cc }));
      const message = "Location \"" + raw + "\" is listed in the " + ownerList.join(", ") + " country pack, not " + code + ". Did you mean \"" + suggestions[0].label + "\"? Pick the matching country or change the location.";
      return { code: "LOCATION_COUNTRY_MISMATCH", field: "locations", message, query: raw, owners: ownerList, suggestions };
    }
    // A near miss is reported as a suggestion instead of a silent custom place.
    const scored = [];
    for (const entry of entries) {
      const score = discoveryNameScore(key, entry.key);
      if (score >= 0.62) scored.push({ ...entry, score: score + (entry.cc === code ? 0.15 : 0) });
    }
    scored.sort((a, b) => b.score - a.score || a.display.localeCompare(b.display) || a.cc.localeCompare(b.cc));
    const picked = [];
    const seen = new Set();
    for (const item of scored) {
      const id = item.display.toLowerCase() + "|" + item.cc;
      if (seen.has(id)) continue;
      seen.add(id);
      const label = item.display + ", " + item.cc;
      picked.push({ name: item.display, country_code: item.cc, label, value: item.cc === code ? item.display : label });
      if (picked.length >= 3) break;
    }
    if (picked.length) {
      const where = code || "the selected country";
      const message = "Location \"" + raw + "\" was not found in " + where + ". Did you mean \"" + picked[0].label + "\"?";
      return { code: "LOCATION_NOT_FOUND", field: "locations", message, query: raw, country_code: code, suggestions: picked };
    }
  }
  return null;
}

async function handleDiscoveryPlan(env, ctx, request) {
  let payload = {};
  try { payload = await request.json(); } catch (err) { return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ ok: false, code: "INVALID_INPUT", message: "JSON object body is required." }, 400);
  }
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (!rateLimit(ip, "discovery-plan", 30, 60000)) {
    return json({ ok: false, code: "RATE_LIMITED", message: "Too many plan previews. Wait a minute, then retry.", retry_after: 60 }, 429);
  }
  const cfg = await runtimeConfig(env);
  const planName = previewPlanFor(request, user);
  const normalized = normalizeDiscoveryPlan(payload);
  if (normalized.errors.length) {
    return json({ ok: false, code: normalized.errors[0].code, message: normalized.errors[0].message, errors: normalized.errors, warnings: normalized.warnings, preview: true }, 400);
  }
  const packError = await discoveryPackLocationError(env, ctx, String(user.allowed_countries || ""), normalized.plan.locations);
  if (packError) {
    return json({ ok: false, code: packError.code, message: packError.message, errors: [packError], suggestions: packError.suggestions || [], query: packError.query || "", warnings: normalized.warnings, preview: true }, 400);
  }
  if (discoveryFiltersActive(normalized.plan.filters) && !(await discoveryFiltersAllowed(env, user, planName))) {
    return json({ ok: false, code: "FEATURE_DISABLED", message: DISCOVERY_FILTER_LOCK_MESSAGE }, 403);
  }
  await recordSearchKnowledge(env, normalized.plan);
  const warnings = normalized.warnings.slice();
  const usage = await usageSnapshot(env, planName, user, cfg);
  if (usage.remaining === 0) warnings.push({ code: "ENTITLEMENT_LIMIT", message: "Your current lead allowance is used up. You can preview a plan, but saving new leads needs an upgrade or a new allowance period." });
  if (usage.burst_limit != null && usage.burst_remaining === 0) warnings.push({ code: "BURST_LIMIT", message: "The rolling discovery allowance is used up for now. It resets on a rolling " + usage.burst_window_hours + " hour window." });
  const plan = normalized.plan;
  const providers = discoveryProviders(env, await discoveryUserKeys(env, user.id));
  const coverage = {
    provider_mode: plan.search.fetch_mode,
    provider_available: plan.search.fetch_mode === "free" ? true : (providers.serper.configured || providers.serpapi.configured),
    max_partitions: DISCOVERY_MAX_PARTITIONS,
    fetch_per_partition: DISCOVERY_FETCH_PER_PARTITION,
    note: "Each partition queries the provider for the niche phrase in the selected location. No geographic coverage is assumed beyond what the provider returns.",
  };
  return json({
    ok: true,
    preview: true,
    plan,
    plan_version: DISCOVERY_PLAN_VERSION,
    partition_count: plan.partitions.length,
    partitions: plan.partitions,
    target_summary: plan.target_summary,
    coverage_summary: coverage,
    warnings,
    usage,
  });
}

async function handleDiscoveryCreateV1(env, ctx, request, payload) {
  const user = await dncUser(env, request, payload);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (!rateLimit(ip, "discovery-create", 10, 60000)) {
    return json({ ok: false, code: "RATE_LIMITED", message: "Too many discovery runs. Wait a minute, then retry.", retry_after: 60 }, 429);
  }
  const cfg = await runtimeConfig(env);
  const normalized = normalizeDiscoveryPlan(payload);
  if (normalized.errors.length) {
    return json({ ok: false, code: normalized.errors[0].code, message: normalized.errors[0].message, errors: normalized.errors, warnings: normalized.warnings }, 400);
  }
  const packError = await discoveryPackLocationError(env, ctx, String(user.allowed_countries || ""), normalized.plan.locations);
  if (packError) {
    return json({ ok: false, code: packError.code, message: packError.message, errors: [packError], suggestions: packError.suggestions || [], query: packError.query || "", warnings: normalized.warnings }, 400);
  }
  const plan = normalized.plan;
  const filters = plan.filters || normalizeDiscoveryFilters(payload.filters, []);
  if (discoveryFiltersActive(filters) && !(await discoveryFiltersAllowed(env, user, normalPlan(user.plan)))) {
    return json({ ok: false, code: "FEATURE_DISABLED", message: DISCOVERY_FILTER_LOCK_MESSAGE }, 403);
  }
  await recordSearchKnowledge(env, plan);
  const mode = plan.search.fetch_mode;
  const userKeys = await discoveryUserKeys(env, user.id);
  const providers = discoveryProviders(env, userKeys);
  if (mode === "api" && !providers.serper.configured && !providers.serpapi.configured) {
    return json({ ok: false, code: "PROVIDER_NOT_CONFIGURED", message: "No paid discovery provider is configured. Use hybrid/free mode or add a server provider key." }, 503);
  }
  const now = nowIso();
  const jobId = Date.now() * 1000 + secureRandomInt(1000);
  const branchId = intOrZero(user.branch_id) || null;
  const firstLoc = plan.locations[0] || {};
  const firstNiche = plan.niches[0] || {};
  const context = {
    schema_version: "1.0",
    plan_version: DISCOVERY_PLAN_VERSION,
    location: firstLoc.label || "",
    category: firstNiche.phrase || "",
    country: plan.countries[0] || "",
    mode,
    limit: plan.target.value,
    query: plan.partitions[0] ? plan.partitions[0].query : "",
    normalized_plan: plan,
    target_summary: plan.target_summary,
  };
  await env.DB.prepare(
    "INSERT INTO jobs (id, user_id, branch_id, job_type, payload_json, status, result_json, created_at, updated_at) VALUES (?, ?, ?, 'discovery', ?, 'queued', NULL, ?, ?)"
  ).bind(jobId, user.id, branchId, JSON.stringify(context), now, now).run();
  if (payload.queue === true) {
    // Queued mode returns before any provider call. Run, pause, resume, cancel
    // and selective retry are separate endpoints with checkpointed state.
    const queuedResult = {
      provider_used: null, provider_attempts: [], candidates: [], normalized_plan: plan, target_summary: plan.target_summary,
      warnings: plan.warnings || [], partitions: plan.partitions.map((p) => Object.assign({}, p, { state: "queued", found: 0, unique: 0, candidates: 0, error: "", provider_attempts: [] })),
      counts: discoveryEmptyCounts(plan), error_summary: "", checkpoint: { processed_units: 0, total_units: plan.partitions.length, pending_units: plan.partitions.length, retries: 0, updated_at: now },
    };
    await env.DB.prepare("UPDATE jobs SET result_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(queuedResult), now, jobId).run();
    return json({ ok: true, job: discoveryJobView({ id: jobId, user_id: user.id, job_type: "discovery", status: "queued", payload_json: JSON.stringify(context), result_json: JSON.stringify(queuedResult), created_at: now, updated_at: now }) }, 202);
  }
  await env.DB.prepare("UPDATE jobs SET status = 'running', updated_at = ? WHERE id = ?").bind(nowIso(), jobId).run();
  const target = plan.target;
  const candidates = [];
  const partitionResults = [];
  const attemptsAll = [];
  const budgets = new Map();
  const seen = new Set();
  let providerUsed = null;
  let found = 0;
  let dncSkipped = 0;
  let filteredSkipped = 0;
  let failedPartitions = 0;
  let status = "failed";
  let errorSummary = "Discovery failed before it could finish.";
  try {
    const { domains: dncDomains, phones: dncPhones } = await dncSets(env, user.id);
    const dncPhoneDigits = new Set();
    for (const phone of dncPhones) {
      const digits = String(phone || "").replace(/\D/g, "");
      if (digits) dncPhoneDigits.add(digits);
    }
    for (const part of plan.partitions) {
      const pResult = Object.assign({}, part, { state: "queued", found: 0, unique: 0, candidates: 0, error: "", provider_attempts: [] });
      try {
        const search = await runDiscoveryWaterfall(env, { query: part.query, limit: part.fetch_limit, mode, gl: discoveryGl(part.country_code), userKeys });
        const attempts = search.attempts || [];
        pResult.provider_attempts = attempts;
        for (const attempt of attempts) attemptsAll.push(Object.assign({}, attempt, { partition_id: part.partition_id }));
        if (!providerUsed && search.provider_used) providerUsed = search.provider_used;
        const allErrored = attempts.length > 0 && attempts.filter((a) => a.status !== "skipped").every((a) => a.status === "error");
        const places = safeList(search.places);
        pResult.found = places.length;
        if (allErrored) {
          pResult.state = "failed";
          pResult.error = "All discovery providers failed for this partition.";
          failedPartitions += 1;
          partitionResults.push(pResult);
          continue;
        }
        found += places.length;
        const fresh = [];
        for (const place of places) {
          if (!discoveryPlacePassesFilters(place, filters)) {
            filteredSkipped += 1;
            continue;
          }
          const domain = normalizedDomain(place.website || "");
          const digits = String(place.phone || "").replace(/\D/g, "");
          if ((domain && dncDomains.has(domain)) || (digits && dncPhoneDigits.has(digits))) {
            dncSkipped += 1;
            continue;
          }
          const key = discoveryDedupeKey(place);
          if (seen.has(key)) continue;
          seen.add(key);
          fresh.push(place);
        }
        pResult.unique = fresh.length;
        const budgetKey = target.scope === "job_total_unique" ? "job" : target.scope === "per_location" ? "loc:" + part.location.key : target.scope === "per_niche" ? "niche:" + part.niche.key : "pair:" + part.partition_id;
        const used = budgets.get(budgetKey) || 0;
        const take = Math.max(0, Math.min(fresh.length, target.value - used));
        budgets.set(budgetKey, used + take);
        const picked = fresh.slice(0, take);
        const partContext = { location: part.location.label, category: part.niche.phrase, country: part.country_code, mode, limit: part.fetch_limit, query: part.query };
        const auditBudgetKey = budgetKey;
        const audited = await mapDiscoveryLimit(picked, DISCOVERY_AUDIT_CONCURRENCY, async (place) => {
          try {
            return await buildDiscoveryCandidate(env, user, place, partContext, { domains: dncDomains, phones: dncPhoneDigits });
          } catch (err) {
            return {
              place_id: place.place_id || "",
              business_name: place.name || "Unnamed business",
              category: partContext.category,
              address: place.address || "",
              location: partContext.location,
              country: partContext.country,
              phone: place.phone || "",
              website: place.website || "",
              normalized_domain: normalizedDomain(place.website || ""),
              rating: place.rating || 0,
              reviews: place.reviews || 0,
              source_provider: place.source_provider || "",
              audit_status: "unreachable",
              friction_score: null,
              friction_band: null,
              leak_summary: "Candidate audit failed before it could finish.",
              defect_codes: [],
              money_leaks: [],
              primary_channel: "none",
              already_saved: false,
            };
          }
        });
        const kept = audited.filter((item) => discoveryCandidatePassesFilters(item, filters));
        filteredSkipped += audited.length - kept.length;
        budgets.set(auditBudgetKey, used + kept.length);
        for (const item of kept) {
          item.partition_id = part.partition_id;
          item.location = partContext.location;
          item.category = partContext.category;
          candidates.push(item);
        }
        pResult.candidates = kept.length;
        pResult.state = places.length ? "completed" : "empty";
      } catch (err) {
        pResult.state = "failed";
        pResult.error = "Partition failed before it could finish.";
        failedPartitions += 1;
      }
      partitionResults.push(pResult);
    }
    if (failedPartitions === plan.partitions.length) {
      status = "failed";
      errorSummary = "All discovery providers failed. Check the provider configuration and try again.";
    } else if (failedPartitions > 0) {
      status = "partial";
      errorSummary = failedPartitions + " of " + plan.partitions.length + " partitions failed. Completed partitions are included below.";
    } else {
      status = "completed";
      errorSummary = candidates.length ? "" : "No businesses were returned for this plan. Try a wider location, a different niche phrase or another mode.";
    }
  } catch (err) {
    status = "failed";
    errorSummary = "Discovery failed before it could finish.";
  }
  const result = {
    provider_used: providerUsed,
    provider_attempts: attemptsAll,
    candidates,
    partitions: partitionResults,
    normalized_plan: plan,
    target_summary: plan.target_summary,
    warnings: plan.warnings,
    counts: {
      found,
      unique: seen.size,
      accepted: candidates.length,
      dnc_skipped: dncSkipped,
      filtered_skipped: filteredSkipped,
      already_saved: candidates.filter((c) => c.already_saved).length,
      audited: candidates.filter((c) => c.audit_status === "audited").length,
      partitions_total: plan.partitions.length,
      partitions_failed: failedPartitions,
    },
    error_summary: errorSummary,
  };
  await env.DB.prepare("UPDATE jobs SET status = ?, result_json = ?, updated_at = ? WHERE id = ?")
    .bind(status, JSON.stringify(result), nowIso(), jobId).run();
  try {
    await env.DB.prepare(
      "INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (?, 'discovery_job', ?, ?, 'discovery.run', ?, ?)"
    ).bind(user.id, status + ": " + context.query, user.email, JSON.stringify({ job_id: jobId, provider_used: providerUsed, counts: result.counts, plan_version: DISCOVERY_PLAN_VERSION }), nowIso()).run();
  } catch (err) {}
  const row = await env.DB.prepare("SELECT * FROM jobs WHERE id = ? AND user_id = ?").bind(jobId, user.id).first();
  return json({ ok: true, job: discoveryJobView(row || { id: jobId, user_id: user.id, job_type: "discovery", status, payload_json: JSON.stringify(context), result_json: JSON.stringify(result), created_at: now, updated_at: nowIso() }) });
}

const DATAFORSEO_EVALUATION = {
  provider: "DataForSEO",
  phase1_status: "evaluated_not_connected",
  decision: "Not enabled in Phase 1. Serper, SerpApi and the free DuckDuckGo fallback remain the supported provider order.",
  billing_model: "Pay-as-you-go prepaid account balance per API call. No free tier is assumed.",
  api_shape: "HTTP Basic auth with login and password, POST JSON task arrays to the SERP endpoints; results return location and language codes plus a tasks array with items.",
  fit: {
    maps_or_local: "Supports Google Maps style local results through its Maps/SERP endpoints when the task type and location code are selected per country.",
    country_coverage: "Location codes and language codes are configured per task. Country coverage depends on the account and task type, so it must be verified live before any activation.",
    cost_control: "Per-task cost must be bounded by the plan fetch limit and tracked per job before enabling.",
  },
  missing_before_activation: ["Live account credentials", "Verified live request and cost measurement", "Contract and data-processing review", "Owner approval (Part 22)"],
  evaluation_reference: "DataForSEO public API documentation reviewed on 2026-12-23; no live account or key was available in this workspace.",
};

async function handleProvidersStatus(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  const userKeys = (await env.DB.prepare("SELECT provider, key_mask, updated_at FROM user_provider_keys WHERE user_id = ? ORDER BY provider").bind(user.id).all()).results || [];
  const effective = discoveryProviders(env, await discoveryUserKeys(env, user.id));
  return json({
    ok: true,
    key_storage: "server_encrypted",
    user_keys_supported: true,
    byok_providers: ["serper", "serpapi"],
    user_keys: userKeys.map((row) => ({ provider: row.provider, masked: row.key_mask, updated_at: row.updated_at })),
    priority: ["serper", "serpapi", "duckduckgo"],
    modes: DISCOVERY_MODES,
    providers: [effective.serper, effective.serpapi, effective.duckduckgo].map((p) => ({ id: p.id, label: p.label, priority: p.priority, configured: p.configured, free: p.free, key_storage: p.free ? "none" : (userKeys.some((k) => k.provider === p.id) ? "user_byok_encrypted" : "server") })),
    dataforseo_evaluation: DATAFORSEO_EVALUATION,
    note: "Server or encrypted BYOK keys are used in priority order. DataForSEO is evaluated but not connected in Phase 1.",
  });
}

async function handleDiscoveryCreate(env, ctx, request) {
  let payload = {};
  try {
    payload = await request.json();
  } catch (err) {
    return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ ok: false, code: "INVALID_INPUT", message: "JSON object body is required." }, 400);
  }
  if (discoveryIsV1(payload)) return handleDiscoveryCreateV1(env, ctx, request, payload);
  const user = await dncUser(env, request, payload);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (!rateLimit(ip, "discovery-create", 10, 60000)) {
    return json({ ok: false, code: "RATE_LIMITED", message: "Too many discovery runs. Wait a minute, then retry.", retry_after: 60 }, 429);
  }
  const location = discoveryClean(payload.location || payload.city || payload.zone, 120);
  const category = discoveryClean(payload.category || payload.niche, 120);
  const country = discoveryClean(payload.country, 80);
  if (!location || !category) {
    return json({ ok: false, code: "INVALID_INPUT", message: "Location and category are required." }, 400);
  }
  const legacyCountryCode = country ? discoveryCountryCode(country) : "";
  if (location) {
    const packError = await discoveryPackLocationError(env, ctx, String(user.allowed_countries || ""), [{ raw_input: location, type: "locality", country_code: legacyCountryCode }]);
    if (packError) return json({ ok: false, code: packError.code, message: packError.message, errors: [packError], suggestions: packError.suggestions || [], query: packError.query || "" }, 400);
  }
  const rawMode = payload.mode == null || payload.mode === "" ? "hybrid" : String(payload.mode).trim().toLowerCase();
  if (!DISCOVERY_MODES.includes(rawMode)) {
    return json({ ok: false, code: "INVALID_INPUT", message: "Mode must be api, hybrid or free." }, 400);
  }
  const mode = rawMode;
  const legacyFilterErrors = [];
  const legacyFilters = normalizeDiscoveryFilters(payload.filters, legacyFilterErrors);
  if (legacyFilterErrors.length) {
    return json({ ok: false, code: legacyFilterErrors[0].code, message: legacyFilterErrors[0].message }, 400);
  }
  if (discoveryFiltersActive(legacyFilters) && !(await discoveryFiltersAllowed(env, user, normalPlan(user.plan)))) {
    return json({ ok: false, code: "FEATURE_DISABLED", message: DISCOVERY_FILTER_LOCK_MESSAGE }, 403);
  }
  await recordSearchKnowledge(env, { countries: legacyCountryCode ? [legacyCountryCode] : [], locations: [{ raw_input: location, label: location, type: "locality", country_code: legacyCountryCode }], niches: [{ phrase: category }] });
  const limit = Math.max(DISCOVERY_MIN_LIMIT, Math.min(DISCOVERY_MAX_LIMIT, intOrZero(payload.limit) || DISCOVERY_DEFAULT_LIMIT));
  const legacyUserKeys = await discoveryUserKeys(env, user.id);
  const providers = discoveryProviders(env, legacyUserKeys);
  if (mode === "api" && !providers.serper.configured && !providers.serpapi.configured) {
    return json({ ok: false, code: "PROVIDER_NOT_CONFIGURED", message: "No paid discovery provider is configured. Use hybrid/free mode or add a server provider key." }, 503);
  }
  const query = category + " in " + location + (country ? ", " + country : "");
  const context = { location, category, country, mode, limit, query, filters: legacyFilters };
  const now = nowIso();
  const jobId = Date.now() * 1000 + secureRandomInt(1000);
  const branchId = intOrZero(user.branch_id) || null;
  await env.DB.prepare(
    "INSERT INTO jobs (id, user_id, branch_id, job_type, payload_json, status, result_json, created_at, updated_at) VALUES (?, ?, ?, 'discovery', ?, 'queued', NULL, ?, ?)"
  ).bind(jobId, user.id, branchId, JSON.stringify(context), now, now).run();
  await env.DB.prepare("UPDATE jobs SET status = 'running', updated_at = ? WHERE id = ?").bind(nowIso(), jobId).run();
  let status = "failed";
  let result = { provider_used: null, provider_attempts: [], candidates: [], counts: { found: 0, unique: 0, dnc_skipped: 0, already_saved: 0, audited: 0 }, error_summary: "Discovery failed before it could finish." };
  try {
    const search = await runDiscoveryWaterfall(env, { query, limit, mode, gl: discoveryGl(country), userKeys: legacyUserKeys });
    const attempts = search.attempts || [];
    const allErrored = attempts.length > 0 && attempts.filter((a) => a.status !== "skipped").every((a) => a.status === "error");
    if (allErrored) {
      result = {
        provider_used: null,
        provider_attempts: attempts,
        candidates: [],
        counts: { found: 0, unique: 0, dnc_skipped: 0, already_saved: 0, audited: 0 },
        error_summary: "All discovery providers failed. Check the provider configuration and try again.",
      };
      status = "failed";
    } else {
      const { domains: dncDomains, phones: dncPhones } = await dncSets(env, user.id);
      const dncPhoneDigits = new Set();
      for (const phone of dncPhones) {
        const digits = String(phone || "").replace(/\D/g, "");
        if (digits) dncPhoneDigits.add(digits);
      }
      const seen = new Set();
      const unique = [];
      let dncSkipped = 0;
      let filteredSkipped = 0;
      for (const place of safeList(search.places)) {
        if (!discoveryPlacePassesFilters(place, legacyFilters)) {
          filteredSkipped += 1;
          continue;
        }
        const domain = normalizedDomain(place.website || "");
        const digits = String(place.phone || "").replace(/\D/g, "");
        if ((domain && dncDomains.has(domain)) || (digits && dncPhoneDigits.has(digits))) {
          dncSkipped += 1;
          continue;
        }
        const key = discoveryDedupeKey(place);
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(place);
      }
      const capped = unique.slice(0, limit);
      const candidates = await mapDiscoveryLimit(capped, DISCOVERY_AUDIT_CONCURRENCY, async (place) => {
        try {
          return await buildDiscoveryCandidate(env, user, place, context, { domains: dncDomains, phones: dncPhoneDigits });
        } catch (err) {
          // Failure recovery: one bad candidate must not discard the whole job.
          return {
            place_id: place.place_id || "",
            business_name: place.name || "Unnamed business",
            category: context.category,
            address: place.address || "",
            location: context.location,
            country,
            phone: place.phone || "",
            website: place.website || "",
            normalized_domain: normalizedDomain(place.website || ""),
            rating: place.rating || 0,
            reviews: place.reviews || 0,
            source_provider: place.source_provider || "",
            audit_status: "unreachable",
            friction_score: null,
            friction_band: null,
            leak_summary: "Candidate audit failed before it could finish.",
            defect_codes: [],
            money_leaks: [],
            primary_channel: "none",
            already_saved: false,
          };
        }
      });
      const keptCandidates = candidates.filter((item) => discoveryCandidatePassesFilters(item, legacyFilters));
      filteredSkipped += candidates.length - keptCandidates.length;
      result = {
        provider_used: search.provider_used || null,
        provider_attempts: attempts,
        candidates: keptCandidates,
        counts: {
          found: safeList(search.places).length,
          unique: unique.length,
          dnc_skipped: dncSkipped,
          filtered_skipped: filteredSkipped,
          already_saved: keptCandidates.filter((c) => c.already_saved).length,
          audited: keptCandidates.filter((c) => c.audit_status === "audited").length,
        },
        error_summary: safeList(search.places).length ? "" : "No businesses were returned for this query. Try a wider category or location.",
      };
      status = "completed";
    }
  } catch (err) {
    status = "failed";
  }
  await env.DB.prepare("UPDATE jobs SET status = ?, result_json = ?, updated_at = ? WHERE id = ?")
    .bind(status, JSON.stringify(result), nowIso(), jobId).run();
  try {
    await env.DB.prepare(
      "INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (?, 'discovery_job', ?, ?, 'discovery.run', ?, ?)"
    ).bind(user.id, status + ": " + query, user.email, JSON.stringify({ job_id: jobId, provider_used: result.provider_used, counts: result.counts }), nowIso()).run();
  } catch (err) {}
  const row = await env.DB.prepare("SELECT * FROM jobs WHERE id = ? AND user_id = ?").bind(jobId, user.id).first();
  return json({ ok: true, job: discoveryJobView(row || { id: jobId, user_id: user.id, job_type: "discovery", status, payload_json: JSON.stringify(context), result_json: JSON.stringify(result), created_at: now, updated_at: nowIso() }) });
}

async function handleDiscoveryList(env, request) {
  const user = await sessionOrSignedQueryUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const url = new URL(request.url);
  const limit = Math.max(1, Math.min(20, intOrZero(url.searchParams.get("limit")) || 5));
  const rows = await env.DB.prepare(
    "SELECT * FROM jobs WHERE user_id = ? AND job_type = 'discovery' ORDER BY created_at DESC, id DESC LIMIT ?"
  ).bind(user.id, limit).all();
  return json({ ok: true, jobs: (rows.results || []).map((row) => discoveryJobView(row, false)) });
}

async function handleDiscoveryGet(env, request, id) {
  const user = await sessionOrSignedQueryUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const jobId = intOrZero(id);
  const row = jobId > 0
    ? await env.DB.prepare("SELECT * FROM jobs WHERE id = ? AND user_id = ? AND job_type = 'discovery'").bind(jobId, user.id).first()
    : null;
  if (!row) return json({ ok: false, code: "NOT_FOUND", message: "Discovery job not found." }, 404);
  return json({ ok: true, job: discoveryJobView(row) });
}

// ---------------------------------------------------------------- queued discovery lifecycle
// A queued job stores a checkpoint after every partition. Pause, resume, cancel
// and selective retry are explicit state changes on the job row; each worker
// step claims the row, processes bounded units, and writes the checkpoint back.
function discoveryLegacyPlan(context) {
  const location = String(context.location || "");
  const category = String(context.category || "");
  const country = String(context.country || "");
  const code = discoveryCountryCode(country) || "";
  const query = context.query || (category + " in " + location + (country ? ", " + country : ""));
  const part = {
    partition_id: (code || "xx") + ":" + discoverySlug(location || "country") + ":" + discoverySlug(category),
    index: 0, country_code: code, query, fetch_limit: Math.max(DISCOVERY_MIN_LIMIT, Math.min(DISCOVERY_MAX_LIMIT, intOrZero(context.limit) || DISCOVERY_DEFAULT_LIMIT)),
    location: { location_id: discoverySlug(location || country || "country"), raw_input: location, name: location || code, label: location || code, type: "locality", country_code: code, key: (code || "xx") + ":" + String(location || "*").toLowerCase() },
    niche: { name: category, custom_phrase: category, phrase: category, source: "custom", key: category.toLowerCase() },
    state: "queued",
  };
  const value = intOrZero(context.limit) || DISCOVERY_DEFAULT_LIMIT;
  return { plan_version: DISCOVERY_PLAN_VERSION, source_shape: "legacy", search: { mode: "custom", fetch_mode: context.mode || "hybrid" }, filters: normalizeDiscoveryFilters(context.filters, []), target: { scope: "job_total_unique", value, include_existing: false }, countries: code ? [code] : [], locations: [part.location], niches: [part.niche], partitions: [part], warnings: [], target_summary: { scope: "job_total_unique", value, partitions: 1, max_intended: value } };
}

function discoveryEmptyCounts(plan) {
  return { found: 0, unique: 0, accepted: 0, dnc_skipped: 0, filtered_skipped: 0, already_saved: 0, audited: 0, partitions_total: plan.partitions.length, partitions_failed: 0, partitions_completed: 0, partitions_skipped: 0 };
}

async function processDiscoveryJob(env, ctx, user, cfg, jobId, options = {}) {
  const load = () => env.DB.prepare("SELECT * FROM jobs WHERE id = ? AND user_id = ? AND job_type = 'discovery'").bind(jobId, user.id).first();
  let row = await load();
  if (!row) return null;
  let payload = {};
  let result = {};
  try { payload = JSON.parse(row.payload_json || "{}") || {}; } catch (err) { payload = {}; }
  try { result = JSON.parse(row.result_json || "{}") || {}; } catch (err) { result = {}; }
  const plan = payload.normalized_plan || discoveryLegacyPlan(payload);
  if (!Array.isArray(result.partitions) || result.partitions.length !== plan.partitions.length) {
    result = {
      provider_used: null, provider_attempts: [], candidates: [], normalized_plan: plan, target_summary: plan.target_summary,
      warnings: plan.warnings || [], partitions: plan.partitions.map((p) => Object.assign({}, p, { state: "queued", found: 0, unique: 0, candidates: 0, error: "", provider_attempts: [] })),
      counts: discoveryEmptyCounts(plan), error_summary: "", checkpoint: { processed_units: 0, total_units: plan.partitions.length, retries: 0, updated_at: nowIso() },
    };
  }
  // Claim the job atomically so two workers cannot process the same unit.
  const claimFrom = String(options.fromStatus || row.status);
  if (claimFrom !== "running") {
    const claim = await env.DB.prepare("UPDATE jobs SET status = 'running', updated_at = ? WHERE id = ? AND user_id = ? AND status = ?").bind(nowIso(), jobId, user.id, claimFrom).run();
    if (intOrZero(claim.meta && claim.meta.changes) === 0) return load();
  }
  row = await load();
  const retryIds = Array.isArray(options.partitionIds) && options.partitionIds.length ? new Set(options.partitionIds.map(String)) : null;
  if (options.retry) {
    for (const part of result.partitions) {
      const failed = part.state === "failed";
      const selected = !retryIds || retryIds.has(String(part.partition_id));
      if (failed && selected) { part.state = "queued"; part.error = ""; part.provider_attempts = []; part.retry_count = intOrZero(part.retry_count) + 1; }
    }
    result.checkpoint = Object.assign({}, result.checkpoint, { retries: intOrZero(result.checkpoint && result.checkpoint.retries) + 1 });
  }
  const mode = (plan.search && plan.search.fetch_mode) || payload.mode || "hybrid";
  const filters = plan.filters || normalizeDiscoveryFilters(payload.filters, []);
  const userKeys = await discoveryUserKeys(env, user.id);
  const target = plan.target || { scope: "job_total_unique", value: intOrZero(payload.limit) || DISCOVERY_DEFAULT_LIMIT };
  const maxUnits = Math.max(1, intOrZero(options.maxUnits) || 1000);
  let processedThisCall = 0;
  const { domains: dncDomains, phones: dncPhones } = await dncSets(env, user.id);
  const dncPhoneDigits = new Set();
  for (const phone of dncPhones) { const digits = String(phone || "").replace(/\D/g, ""); if (digits) dncPhoneDigits.add(digits); }
  const seen = new Set();
  for (const candidate of safeList(result.candidates)) {
    const key = discoveryDedupeKey({ place_id: candidate.place_id, website: candidate.website, phone: candidate.phone, name: candidate.business_name, address: candidate.address });
    if (key && key !== "name:|") seen.add(key);
  }
  const budgets = new Map();
  for (const part of result.partitions) {
    if (!part.state || part.state === "queued") continue;
    const budgetKey = target.scope === "job_total_unique" ? "job" : target.scope === "per_location" ? "loc:" + ((part.location && part.location.key) || "") : target.scope === "per_niche" ? "niche:" + ((part.niche && part.niche.key) || "") : "pair:" + part.partition_id;
    budgets.set(budgetKey, (budgets.get(budgetKey) || 0) + intOrZero(part.candidates));
  }
  for (const part of result.partitions) {
    if (processedThisCall >= maxUnits) break;
    const current = await load();
    if (!current) break;
    if (current.status !== "running") {
      if (current.status === "cancelled") {
        for (const pending of result.partitions) {
          if (pending.state === "queued") { pending.state = "skipped"; pending.error = "Cancelled by user."; }
        }
        result.error_summary = "Cancelled by user.";
        result.checkpoint = Object.assign({}, result.checkpoint, { updated_at: nowIso() });
        await env.DB.prepare("UPDATE jobs SET result_json = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(JSON.stringify(result), nowIso(), jobId, user.id).run();
      }
      return load();
    }
    if (part.state !== "queued") continue;
    processedThisCall += 1;
    try {
      const search = await runDiscoveryWaterfall(env, { query: part.query, limit: intOrZero(part.fetch_limit) || 10, mode, gl: discoveryGl(part.country_code), userKeys });
      const attempts = search.attempts || [];
      part.provider_attempts = attempts;
      for (const attempt of attempts) result.provider_attempts.push(Object.assign({}, attempt, { partition_id: part.partition_id }));
      if (!result.provider_used && search.provider_used) result.provider_used = search.provider_used;
      const allErrored = attempts.length > 0 && attempts.filter((a) => a.status !== "skipped").every((a) => a.status === "error");
      const places = safeList(search.places);
      part.found = places.length;
      if (allErrored) {
        part.state = "failed";
        part.error = "All discovery providers failed for this partition.";
      } else {
        const fresh = [];
        for (const place of places) {
          if (!discoveryPlacePassesFilters(place, filters)) { result.counts.filtered_skipped = intOrZero(result.counts.filtered_skipped) + 1; continue; }
          const domain = normalizedDomain(place.website || "");
          const digits = String(place.phone || "").replace(/\D/g, "");
          if ((domain && dncDomains.has(domain)) || (digits && dncPhoneDigits.has(digits))) { result.counts.dnc_skipped = intOrZero(result.counts.dnc_skipped) + 1; continue; }
          const key = discoveryDedupeKey(place);
          if (seen.has(key)) continue;
          seen.add(key);
          fresh.push(place);
        }
        part.unique = fresh.length;
        const budgetKey = target.scope === "job_total_unique" ? "job" : target.scope === "per_location" ? "loc:" + ((part.location && part.location.key) || "") : target.scope === "per_niche" ? "niche:" + ((part.niche && part.niche.key) || "") : "pair:" + part.partition_id;
        const used = budgets.get(budgetKey) || 0;
        const take = Math.max(0, Math.min(fresh.length, intOrZero(target.value) - used));
        budgets.set(budgetKey, used + take);
        const partContext = { location: (part.location && part.location.label) || payload.location || "", category: (part.niche && part.niche.phrase) || payload.category || "", country: part.country_code || payload.country || "", mode, limit: part.fetch_limit, query: part.query };
        const auditBudgetKey = budgetKey;
        const audited = await mapDiscoveryLimit(fresh.slice(0, take), DISCOVERY_AUDIT_CONCURRENCY, async (place) => {
          try {
            return await buildDiscoveryCandidate(env, user, place, partContext, { domains: dncDomains, phones: dncPhoneDigits });
          } catch (err) {
            return { place_id: place.place_id || "", business_name: place.name || "Unnamed business", category: partContext.category, address: place.address || "", location: partContext.location, country: partContext.country, phone: place.phone || "", website: place.website || "", normalized_domain: normalizedDomain(place.website || ""), rating: place.rating || 0, reviews: place.reviews || 0, source_provider: place.source_provider || "", audit_status: "unreachable", friction_score: null, friction_band: null, leak_summary: "Candidate audit failed before it could finish.", defect_codes: [], money_leaks: [], primary_channel: "none", already_saved: false };
          }
        });
        const kept = audited.filter((item) => discoveryCandidatePassesFilters(item, filters));
        result.counts.filtered_skipped = intOrZero(result.counts.filtered_skipped) + (audited.length - kept.length);
        budgets.set(auditBudgetKey, used + kept.length);
        for (const item of kept) {
          item.partition_id = part.partition_id;
          item.location = partContext.location;
          item.category = partContext.category;
          result.candidates.push(item);
        }
        part.candidates = kept.length;
        part.state = places.length ? "completed" : "empty";
      }
    } catch (err) {
      part.state = "failed";
      part.error = "Partition failed before it could finish.";
    }
    const counts = discoveryEmptyCounts(plan);
    counts.accepted = result.candidates.length;
    counts.already_saved = result.candidates.filter((c) => c.already_saved).length;
    counts.audited = result.candidates.filter((c) => c.audit_status === "audited").length;
    counts.dnc_skipped = intOrZero(result.counts.dnc_skipped);
    counts.filtered_skipped = intOrZero(result.counts.filtered_skipped);
    for (const p of result.partitions) {
      counts.found += intOrZero(p.found);
      counts.unique += intOrZero(p.unique);
      if (p.state === "failed") counts.partitions_failed += 1;
      else if (p.state === "completed" || p.state === "empty") counts.partitions_completed += 1;
      else if (p.state === "skipped") counts.partitions_skipped += 1;
    }
    result.counts = counts;
    result.checkpoint = { processed_units: result.partitions.filter((p) => ["completed", "empty", "failed", "skipped"].includes(p.state)).length, total_units: result.partitions.length, retries: intOrZero(result.checkpoint && result.checkpoint.retries), updated_at: nowIso() };
    await env.DB.prepare("UPDATE jobs SET result_json = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(JSON.stringify(result), nowIso(), jobId, user.id).run();
  }
  const last = await load();
  if (!last) return null;
  if (last.status === "paused" || last.status === "cancelled") return last;
  const pending = result.partitions.filter((p) => p.state === "queued").length;
  let status = "completed";
  let errorSummary = result.candidates.length ? "" : "No businesses were returned for this plan. Try a wider location, a different niche phrase or another mode.";
  if (pending > 0) {
    // A step limit or pause leaves pending units resumable even if a finished
    // unit failed; the failure stays visible for selective retry.
    status = "paused";
    errorSummary = "Step limit reached. Resume to process the remaining units.";
  } else if (result.counts.partitions_failed === result.partitions.length) {
    status = "failed";
    errorSummary = "All discovery providers failed. Check the provider configuration and retry failed units.";
  } else if (result.counts.partitions_failed > 0) {
    status = "partial";
    errorSummary = result.counts.partitions_failed + " of " + result.partitions.length + " partitions failed. Completed partitions are included below.";
  }
  result.error_summary = errorSummary;
  result.checkpoint = Object.assign({}, result.checkpoint, { pending_units: pending, updated_at: nowIso() });
  await env.DB.prepare("UPDATE jobs SET status = ?, result_json = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(status, JSON.stringify(result), nowIso(), jobId, user.id).run();
  try {
    await env.DB.prepare("INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (?, 'discovery_job', ?, ?, 'discovery.job', ?, ?)").bind(user.id, status + ": " + (payload.query || ""), user.email, JSON.stringify({ job_id: jobId, counts: result.counts, checkpoint: result.checkpoint }), nowIso()).run();
  } catch (err) {}
  return load();
}

async function handleDiscoveryJobAction(env, ctx, request, id, action) {
  let payload = {};
  try { payload = await request.json(); } catch (err) { payload = {}; }
  const user = await dncUser(env, request, payload);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const jobId = intOrZero(id);
  const cfg = await runtimeConfig(env);
  const row = await env.DB.prepare("SELECT * FROM jobs WHERE id = ? AND user_id = ? AND job_type = 'discovery'").bind(jobId, user.id).first();
  if (!row) return json({ ok: false, code: "NOT_FOUND", message: "Discovery job not found." }, 404);
  const update = (status) => env.DB.prepare("UPDATE jobs SET status = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(status, nowIso(), jobId, user.id).run();
  if (action === "pause") {
    if (!["queued", "running", "paused"].includes(row.status)) return json({ ok: false, code: "INVALID_STATE", message: "Only queued or running jobs can be paused." }, 409);
    if (row.status !== "paused") await update("paused");
    return json({ ok: true, job: discoveryJobView(await env.DB.prepare("SELECT * FROM jobs WHERE id = ? AND user_id = ?").bind(jobId, user.id).first()) });
  }
  if (action === "cancel") {
    if (["completed", "cancelled"].includes(row.status)) return json({ ok: false, code: "INVALID_STATE", message: "This job is already finished." }, 409);
    let result = {};
    let cancelPayload = {};
    try { result = JSON.parse(row.result_json || "{}") || {}; } catch (err) { result = {}; }
    try { cancelPayload = JSON.parse(row.payload_json || "{}") || {}; } catch (err) { cancelPayload = {}; }
    if (!Array.isArray(result.partitions) || !result.partitions.length) {
      const cancelPlan = cancelPayload.normalized_plan || discoveryLegacyPlan(cancelPayload);
      result.partitions = safeList(cancelPlan.partitions).map((p) => Object.assign({}, p, { state: "queued", found: 0, unique: 0, candidates: 0, error: "", provider_attempts: [] }));
      result.candidates = safeList(result.candidates);
      result.provider_attempts = safeList(result.provider_attempts);
      result.counts = discoveryEmptyCounts(cancelPlan);
      result.normalized_plan = cancelPlan;
      result.target_summary = cancelPlan.target_summary || cancelPayload.target_summary || null;
      result.warnings = cancelPlan.warnings || [];
    }
    for (const part of safeList(result.partitions)) { if (part.state === "queued") { part.state = "skipped"; part.error = "Cancelled by user."; } }
    const cancelledCounts = discoveryEmptyCounts({ partitions: result.partitions });
    cancelledCounts.skipped = result.partitions.filter((p) => p.state === "skipped").length;
    cancelledCounts.partitions_skipped = cancelledCounts.skipped;
    cancelledCounts.accepted = safeList(result.candidates).length;
    result.counts = Object.assign({}, result.counts || {}, cancelledCounts);
    result.error_summary = "Cancelled by user.";
    result.checkpoint = Object.assign({}, result.checkpoint || {}, { total_units: result.partitions.length, processed_units: result.partitions.filter((p) => p.state !== "queued").length, pending_units: 0, updated_at: nowIso() });
    await env.DB.prepare("UPDATE jobs SET status = 'cancelled', result_json = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(JSON.stringify(result), nowIso(), jobId, user.id).run();
    try { await env.DB.prepare("INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (?, 'discovery_job', ?, ?, 'discovery.cancel', ?, ?)").bind(user.id, "cancelled: " + jobId, user.email, JSON.stringify({ job_id: jobId }), nowIso()).run(); } catch (err) {}
    return json({ ok: true, job: discoveryJobView(await env.DB.prepare("SELECT * FROM jobs WHERE id = ? AND user_id = ?").bind(jobId, user.id).first()) });
  }
  if (action === "retry") {
    if (!["failed", "partial", "paused"].includes(row.status)) return json({ ok: false, code: "INVALID_STATE", message: "Retry is only for failed, partial or paused jobs." }, 409);
    let result = {};
    try { result = JSON.parse(row.result_json || "{}") || {}; } catch (err) { result = {}; }
    const failedIds = safeList(result.partitions).filter((p) => p.state === "failed").map((p) => p.partition_id);
    const requested = Array.isArray(payload.partition_ids) ? payload.partition_ids.map(String) : failedIds;
    const selected = failedIds.filter((pid) => requested.includes(String(pid)));
    const resumePending = row.status === "paused" && safeList(result.partitions).some((p) => p.state === "queued");
    if (!selected.length && !resumePending) return json({ ok: false, code: "NOTHING_TO_RETRY", message: "No failed units match this retry. Paused jobs resume their queued units." }, 409);
    await update("queued");
    const next = await processDiscoveryJob(env, ctx, user, cfg, jobId, { retry: selected.length > 0, partitionIds: selected, fromStatus: "queued", maxUnits: payload.max_units });
    return json({ ok: true, retried: selected, job: discoveryJobView(next) });
  }
  if (action === "resume" || action === "run") {
    if (row.status === "paused" || row.status === "queued") {
      if (action === "resume") await update("queued");
      const next = await processDiscoveryJob(env, ctx, user, cfg, jobId, { fromStatus: "queued", maxUnits: payload.max_units });
      return json({ ok: true, job: discoveryJobView(next) });
    }
    if (row.status === "running") return json({ ok: true, job: discoveryJobView(row) });
    return json({ ok: false, code: "INVALID_STATE", message: "Only queued or paused jobs can be resumed." }, 409);
  }
  return json({ ok: false, code: "INVALID_INPUT", message: "Unknown job action." }, 400);
}

// ---------------------------------------------------------------- geo, saved locations, BYOK

function bytesBase64(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64Bytes(text) {
  const binary = atob(String(text || ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function providerCipherKey(env) {
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET || env.ADMIN_SECRET);
  if (!secret) throw new Error("Provider key encryption secret is not configured");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptProviderKey(env, plaintext) {
  const key = await providerCipherKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(String(plaintext || "")));
  return "v1:" + bytesBase64(iv) + ":" + bytesBase64(encrypted);
}

async function decryptProviderKey(env, cipherText) {
  try {
    const parts = String(cipherText || "").split(":");
    if (parts.length !== 3 || parts[0] !== "v1") return "";
    const key = await providerCipherKey(env);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64Bytes(parts[1]) }, key, base64Bytes(parts[2]));
    return new TextDecoder().decode(plain);
  } catch (err) { return ""; }
}

function maskProviderKey(value) {
  const text = String(value || "");
  if (text.length <= 8) return "****";
  return text.slice(0, 3) + "..." + text.slice(-4);
}

async function discoveryUserKeys(env, userId) {
  const out = { serper: "", serpapi: "" };
  if (!userId) return out;
  try {
    const rows = await env.DB.prepare("SELECT provider, key_cipher FROM user_provider_keys WHERE user_id = ?").bind(userId).all();
    for (const row of rows.results || []) {
      if (row.provider === "serper" || row.provider === "serpapi") out[row.provider] = await decryptProviderKey(env, row.key_cipher);
    }
  } catch (err) {}
  return out;
}

async function handleProviderKeys(env, request, body, action) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  if (action === "list" && request.method === "GET") {
    const rows = (await env.DB.prepare("SELECT provider, key_mask, created_at, updated_at FROM user_provider_keys WHERE user_id = ? ORDER BY provider").bind(user.id).all()).results || [];
    return json({ ok: true, keys: rows.map((row) => ({ provider: row.provider, masked: row.key_mask, created_at: row.created_at, updated_at: row.updated_at })), key_storage: "server_encrypted", note: "Your provider keys are encrypted at rest and used before server keys for your own discovery jobs. Keys are never returned in full." });
  }
  if (action === "save") {
    const provider = String((body && body.provider) || "").trim().toLowerCase();
    const apiKey = String((body && (body.api_key || body.key)) || "").trim();
    if (!["serper", "serpapi"].includes(provider)) return json({ ok: false, code: "INVALID_INPUT", message: "provider must be serper or serpapi." }, 400);
    if (apiKey.length < 12 || apiKey.length > 300 || /\s/.test(apiKey)) return json({ ok: false, code: "INVALID_INPUT", message: "Enter a valid provider API key (12 to 300 characters, no spaces)." }, 400);
    let cipher = "";
    try {
      cipher = await encryptProviderKey(env, apiKey);
    } catch (err) {
      return json({ ok: false, code: "FEATURE_DISABLED", message: "Provider keys are unavailable because encryption is not configured on this server." }, 503);
    }
    const mask = maskProviderKey(apiKey);
    await env.DB.prepare(
      "INSERT INTO user_provider_keys (user_id, provider, key_cipher, key_mask, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, provider) DO UPDATE SET key_cipher = excluded.key_cipher, key_mask = excluded.key_mask, updated_at = excluded.updated_at"
    ).bind(user.id, provider, cipher, mask, nowIso(), nowIso()).run();
    try { await env.DB.prepare("INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (?, 'provider_key', ?, ?, 'providers.key.save', ?, ?)").bind(user.id, "saved BYOK key for " + provider + " " + mask, user.email, JSON.stringify({ provider, masked: mask }), nowIso()).run(); } catch (err) {}
    return json({ ok: true, provider, masked: mask, key_storage: "server_encrypted" });
  }
  if (action === "delete") {
    const provider = String((body && body.provider) || "").trim().toLowerCase();
    if (!["serper", "serpapi"].includes(provider)) return json({ ok: false, code: "INVALID_INPUT", message: "provider must be serper or serpapi." }, 400);
    const result = await env.DB.prepare("DELETE FROM user_provider_keys WHERE user_id = ? AND provider = ?").bind(user.id, provider).run();
    try { await env.DB.prepare("INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (?, 'provider_key', ?, ?, 'providers.key.delete', ?, ?)").bind(user.id, "deleted BYOK key for " + provider, user.email, JSON.stringify({ provider }), nowIso()).run(); } catch (err) {}
    return json({ ok: true, provider, deleted: intOrZero(result.meta && result.meta.changes) });
  }
  return json({ ok: false, code: "INVALID_INPUT", message: "Unknown provider key action." }, 400);
}

function parseCoordPair(value) {
  const raw = String(value || "").trim();
  const match = raw.match(/^@?(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?)z)?$/i);
  if (!match) return null;
  const lat = parseFloat(match[1]);
  const lng = parseFloat(match[2]);
  const radius = match[3] ? parseFloat(match[3]) : 0;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, radius_km: Number.isFinite(radius) ? Math.max(0, Math.min(500, radius)) : 0 };
}

const MICROGRID_STRATEGY = {
  enabled: false,
  status: "documented_not_executed",
  phase: "Phase 1",
  strategy: "Phase 1 searches one saved location, pack zone or explicit coordinate per partition. A microgrid tile is a small bounded cell inside the requested radius. Phase 1 preserves coordinates, bounds and radius so tiles can be derived later, but does not fan out into multiple provider calls per zone.",
  expansion_phase: "Phase 1.1",
  tile_sizing: "Not executed in Phase 1. Any future tile must stay inside the documented coordinate bounds and the 12-partition plan limit.",
};

async function handleGeoResolve(env, ctx, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  let payload = {};
  try { payload = await request.json(); } catch (err) { return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400); }
  const raw = String((payload && (payload.query || payload.place || payload.raw_input)) || "").trim().slice(0, 160);
  const requestedCountry = discoveryCountryCode(payload && (payload.country_code || payload.country));
  if (!raw) return json({ ok: false, code: "INVALID_INPUT", field: "query", message: "Enter a place name or coordinates as lat,lng." }, 400);
  const coords = parseCoordPair(raw);
  if (coords) {
    return json({ ok: true, resolved: true, ambiguous: false, raw_input: raw, bounds: { lat_min: -90, lat_max: 90, lng_min: -180, lng_max: 180, valid: true }, coordinates: coords, candidates: [{ name: raw, label: raw, type: "coordinates", country_code: requestedCountry || "", lat: coords.lat, lng: coords.lng, radius_km: coords.radius_km, coords: coords.lat + "," + coords.lng }], microgrid: MICROGRID_STRATEGY });
  }
  let packs = [];
  try { packs = (await allPacks(env, ctx, String(user.allowed_countries || ""))).packs || []; } catch (err) { packs = []; }
  const needle = raw.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const candidates = [];
  const seen = new Set();
  for (const pack of packs) {
    const code = discoveryPackCountry(pack);
    if (requestedCountry && code && code !== requestedCountry) continue;
    if (needle === String(pack.slug || "").toLowerCase() || needle === String(code || "").toLowerCase() || needle === String(pack.name || "").toLowerCase()) {
      const key = (code || pack.slug) + ":country";
      if (!seen.has(key)) { seen.add(key); candidates.push({ name: pack.name || code, label: pack.name || code, type: "country", country_code: code, pack_slug: pack.slug, source: "country_pack", lat: null, lng: null, coords: "" }); }
    }
    for (const zone of pack.zones || []) {
      const names = [zone.name, zone.label].concat(Array.isArray(zone.aliases) ? zone.aliases : []);
      const match = names.some((name) => String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === needle);
      if (!match) continue;
      const point = parseCoordPair(zone.coords);
      const key = (code || pack.slug) + ":" + String(zone.name || "").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ name: zone.name || raw, label: String(zone.name || raw) + (pack.name ? ", " + pack.name : ""), type: zone.type || "locality", country_code: code, pack_slug: pack.slug, source: "country_pack_zone", lat: point ? point.lat : null, lng: point ? point.lng : null, radius_km: point ? point.radius_km : 0, coords: zone.coords || "" });
    }
  }
  if (requestedCountry) candidates.sort((a, b) => (a.country_code === requestedCountry ? -1 : 0) - (b.country_code === requestedCountry ? -1 : 0));
  const ambiguous = candidates.length > 1 && !requestedCountry;
  const top = candidates[0] || null;
  return json({
    ok: true,
    resolved: Boolean(top && (!ambiguous || top.country_code === requestedCountry)),
    ambiguous,
    raw_input: raw,
    bounds: { lat_min: -90, lat_max: 90, lng_min: -180, lng_max: 180, valid: true },
    candidates,
    selected: !ambiguous ? top : null,
    message: !candidates.length ? "No saved pack zone matches that place. Enter coordinates as lat,lng or choose a country pack zone." : ambiguous ? "This name matches more than one location. Choose a candidate or add the country." : "Location resolved from the active country packs.",
    microgrid: MICROGRID_STRATEGY,
  });
}

async function handleSavedLocations(env, request, action) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  if (action === "list" && request.method === "GET") {
    const rows = (await env.DB.prepare("SELECT id, name, raw_input, country_code, lat, lng, radius_km, source, created_at FROM saved_locations WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100").bind(user.id).all()).results || [];
    return json({ ok: true, locations: rows.map((row) => ({ id: row.id, name: row.name, raw_input: row.raw_input || "", country_code: row.country_code || "", lat: row.lat, lng: row.lng, radius_km: row.radius_km || 0, coords: row.lat != null && row.lng != null ? row.lat + "," + row.lng : "", source: row.source || "manual", created_at: row.created_at })) });
  }
  let body = {};
  try { body = await request.json(); } catch (err) { body = {}; }
  const name = String((body && body.name) || "").trim().slice(0, 120);
  const rawInput = String((body && (body.raw_input || body.place)) || name).trim().slice(0, 160);
  const point = parseCoordPair(body && body.coords) || (body && body.lat != null && body.lng != null ? parseCoordPair(String(body.lat) + "," + String(body.lng)) : null);
  if (action === "add") {
    if (!name) return json({ ok: false, code: "INVALID_INPUT", field: "name", message: "Give this saved location a name." }, 400);
    if ((body && (body.coords || body.lat != null)) && !point) return json({ ok: false, code: "INVALID_INPUT", field: "coords", message: "Coordinates are out of bounds. Use lat,lng with latitude -90 to 90 and longitude -180 to 180." }, 400);
    const code = discoveryCountryCode(body && (body.country_code || body.country));
    const result = await env.DB.prepare("INSERT INTO saved_locations (user_id, name, raw_input, country_code, lat, lng, radius_km, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?)").bind(user.id, name, rawInput || name, code || "", point ? point.lat : null, point ? point.lng : null, point ? point.radius_km : 0, nowIso()).run();
    let id = Number(result.meta && (result.meta.last_row_id || result.meta.lastRowid)) || Number(result.lastInsertRowid) || 0;
    if (!id) {
      const last = await env.DB.prepare("SELECT id FROM saved_locations WHERE user_id = ? ORDER BY id DESC LIMIT 1").bind(user.id).first();
      id = last ? last.id : null;
    }
    return json({ ok: true, location: { id, name, raw_input: rawInput || name, country_code: code || "", lat: point ? point.lat : null, lng: point ? point.lng : null, radius_km: point ? point.radius_km : 0, coords: point ? point.lat + "," + point.lng : "", source: "manual" } });
  }
  if (action === "delete") {
    const id = intOrZero(body && body.id);
    if (!id) return json({ ok: false, code: "INVALID_INPUT", field: "id", message: "Saved location id is required." }, 400);
    const result = await env.DB.prepare("DELETE FROM saved_locations WHERE id = ? AND user_id = ?").bind(id, user.id).run();
    return json({ ok: true, id, deleted: intOrZero(result.meta && result.meta.changes) });
  }
  return json({ ok: false, code: "INVALID_INPUT", message: "Unknown saved location action." }, 400);
}

// ---------------------------------------------------------------- auth (email-bound, zero keys)

function freshLicenseKey() {
  return "RG7-" + randomHex(4).toUpperCase() + "-" + randomHex(4).toUpperCase() + "-" + randomHex(4).toUpperCase();
}

async function provisionUser(env, email, plan, maxDevices, cfg) {
  if (!env || !env.DB || typeof env.DB.prepare !== "function") {
    return { error: "D1 binding DB is not configured" };
  }
  const mail = String(email || "").trim().toLowerCase();
  if (!mail) return { error: "email is required" };
  const normalPlanValue = normalPlan(plan);
  const fallbackDevices = cfg ? (intOrZero(cfg.DEFAULT_MAX_DEVICES) || RUNTIME_DEFAULTS.DEFAULT_MAX_DEVICES) : RUNTIME_DEFAULTS.DEFAULT_MAX_DEVICES;
  const devices = Math.max(1, Math.min(50, intOrZero(maxDevices) || fallbackDevices));
  let user = await findUser(env, mail);
  if (!user) {
    let lastError = null;
    for (let attempt = 0; attempt < 5 && !user; attempt += 1) {
      try {
        await env.DB.prepare(
          "INSERT INTO users (email, name, plan, max_devices, token_version, status, license_key, referral_code, created_at) VALUES (?, '', ?, ?, 1, 'active', ?, ?, ?)"
        ).bind(mail, normalPlanValue, devices, freshLicenseKey(), "RS-REF-" + randomHex(2).toUpperCase(), nowIso()).run();
      } catch (err) {
        lastError = err;
      }
      user = await findUser(env, mail);
    }
    if (!user) {
      return { error: "could not create user: " + String(lastError && lastError.message ? lastError.message : lastError || "unknown") };
    }
  } else {
    await env.DB.prepare(
      "UPDATE users SET plan = ?, max_devices = ?, status = 'active', disabled = 0, trial_ends_at = NULL WHERE id = ?"
    ).bind(normalPlanValue, devices, user.id).run();
    user = await findUser(env, mail);
  }
  // Generate 6-digit OTP and 32 byte hex magic token (64 hex chars).
  const otp = secureSixDigitCode();
  const magicToken = randomHex(32);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const codeHash = await sha256Hex(otp);
  const magicHash = await sha256Hex(magicToken);
  await env.DB.prepare(
    "INSERT INTO auth_tokens (user_id, email, code_hash, magic_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(user.id, mail, codeHash, magicHash, expiresAt, nowIso()).run();
  const origin = String(env.PUBLIC_ORIGIN || "https://rentasweep.re-edge.workers.dev").replace(/\/$/, "");
  const magicUrl = origin + "/verify?magic=" + magicToken + "&email=" + encodeURIComponent(mail);
  return {
    user_id: user.id,
    email: mail,
    plan: normalPlanValue,
    max_devices: devices,
    code: otp,
    otp_code: otp,
    magic_url: magicUrl,
    expires_at: expiresAt,
  };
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
  const consumed = await env.DB.prepare("UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL")
    .bind(nowIso(), row.id)
    .run();
  if (intOrZero(consumed.meta && consumed.meta.changes) !== 1) {
    return { ok: false, code: "INVALID_CODE", error: "code already used" };
  }
  return { ok: true };
}

function setSessionCookie(headers, value) {
  headers.set("set-cookie", value);
}

function cookieValue(request, name) {
  const header = request.headers.get("cookie") || "";
  const parts = header.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(name + "=")) return trimmed.slice(name.length + 1);
  }
  return "";
}

async function sessionCookieFor(secret, user) {
  const tokenVersion = intOrZero(user.token_version) || 1;
  // A random per-session nonce keeps each login cookie distinct, so signing out
  // revokes only that cookie and the next sign-in gets a working cookie.
  const nonce = randomHex(16);
  const signature = await hmacHex(secret, user.id + ":" + tokenVersion + ":" + nonce);
  return "rs_session=" + user.id + "." + nonce + "." + signature + "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000";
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
      else if (row.user_id) user = await applyTrialExpiry(env, await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(row.user_id).first());
    }
  }
  if (!user || isAccountSuspended(user)) {
    return json({ ok: false, code: "SESSION_MISSING", message: "account not found or suspended" }, 403);
  }
  const burn = await burnToken(env, user.id, credential);
  if (!burn.ok) {
    return json({ ok: false, code: burn.code || "INVALID_CODE", message: burn.error }, 401);
  }
  if (isAccountUnverified(user)) {
    await env.DB.prepare("UPDATE users SET status = 'active', disabled = 0 WHERE id = ?").bind(user.id).run();
    user = { ...user, status: "active", disabled: 0 };
  }
  // A configured owner email becomes OWNER after the email is verified. This
  // is the first-entry path for the owner: sign in with the owner email, open
  // /hq, then set a password and an authenticator code in Owner HQ settings.
  user = await promoteOwnerEmail(env, await runtimeConfig(env), user);
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  const cookie = await sessionCookieFor(secret, user);
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const response = new Response(JSON.stringify({ ok: true, email: user.email, plan: normalPlan(user.plan), trial_ends_at: user.trial_ends_at || null }), { status: 200, headers });
  response.headers.set("set-cookie", cookie);
  return response;
}

async function handleAuthLogout(env, request) {
  // Revoke the presented browser session so a copied cookie stops working after
  // sign-out. Uses the existing sessions table (no schema change); rows carry a
  // reserved prefix and expire after the 30 day cookie lifetime.
  const token = cookieValue(request, "rs_session");
  const parts = token.split(".");
  if ((parts.length === 2 || parts.length === 3) && env && env.DB) {
    const id = intOrZero(parts[0]);
    const provided = parts[parts.length - 1];
    if (id && /^[a-f0-9]{64}$/.test(provided)) {
      try {
        const nonce = "revoked_session:" + (await sha256Hex(provided));
        await env.DB.prepare("INSERT OR IGNORE INTO sessions (nonce, user_id, created_at) VALUES (?, ?, ?)").bind(nonce, id, nowIso()).run();
        await env.DB.prepare("DELETE FROM sessions WHERE nonce LIKE 'revoked_session:%' AND created_at < ?").bind(new Date(Date.now() - 31 * 86400000).toISOString()).run();
      } catch (err) {}
    }
  }
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const response = new Response(JSON.stringify({ ok: true }), { status: 200, headers });
  response.headers.append("set-cookie", "rs_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
  response.headers.append("set-cookie", "rs_admin_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0");
  return response;
}

async function dispatchSignInEmail(env, cfg, email, code, magicUrl, origin) {
  const from = String(env.EMAIL_FROM || "noreply@rentasweep.app").trim();
  const subject = "Your RentaSweep sign-in code";
  const body = "Your RentaSweep sign-in code is " + code + ". It expires in 15 minutes.\n\nOr open this magic link: " + magicUrl + "\n";
  const resend = String(env.RESEND_API_KEY || "").trim();
  const brevo = String(env.BREVO_API_KEY || "").trim();
  try {
    if (resend) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + resend },
        body: JSON.stringify({ from, to: [email], subject, text: body }),
      });
      return Boolean(response && response.ok);
    }
    if (brevo) {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "content-type": "application/json", "api-key": brevo },
        body: JSON.stringify({
          sender: { name: "RentaSweep", email: from },
          to: [{ email }],
          subject,
          textContent: body,
        }),
      });
      return Boolean(response && response.ok);
    }
  } catch (err) {
    return false;
  }
  return false;
}

async function sessionOrSignedQueryUser(env, request) {
  // Browser routes use the session cookie. CLI reads may use a signed query
  // with the same HMAC shape as /api/leads and /api/dnc. Both stay user scoped.
  const session = await sessionUser(env, request);
  if (session) return session;
  const url = new URL(request.url);
  if (!String(url.searchParams.get("signature") || "").trim()) return null;
  const secret = await signingSecretFor(env, request, url.searchParams);
  if (!secret) return null;
  const denied = await verifyQuerySignature(url, secret, env);
  if (denied) return null;
  const email = String(url.searchParams.get("email") || "").trim().toLowerCase();
  const user = email ? await findUser(env, email) : null;
  return user && !isAccountBlocked(user) ? user : null;
}

async function handleRequestCode(env, request, cfg) {
  let payload = {};
  try { payload = await request.json(); } catch (err) { payload = {}; }
  const email = String(payload.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ ok: false, code: "INVALID_INPUT", message: "Enter a valid email address." }, 400);
  }
  if (!String(env.RESEND_API_KEY || "").trim() && !String(env.BREVO_API_KEY || "").trim()) {
    return json({ ok: false, code: "EMAIL_NOT_CONFIGURED", message: "Email sign-in is not configured on this deployment." }, 503);
  }
  if (!rateLimit("request-code", email, 3, 15 * 60 * 1000)) {
    return json({ ok: false, code: "RATE_LIMITED", message: "Too many codes requested. Wait 15 minutes, then retry.", retry_after: 900 }, 429);
  }
  const generic = { ok: true, sent: true, message: "If an account exists, a sign-in code was sent." };
  const user = await findUser(env, email);
  if (!user || isAccountSuspended(user)) return json(generic);
  const otp = secureSixDigitCode();
  const magicToken = randomHex(32);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO auth_tokens (user_id, email, code_hash, magic_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(user.id, email, await sha256Hex(otp), await sha256Hex(magicToken), expiresAt, nowIso()).run();
  const origin = String(env.PUBLIC_ORIGIN || new URL(request.url).origin || "https://rentasweep.re-edge.workers.dev").replace(/\/$/, "");
  const magicUrl = origin + "/verify?magic=" + magicToken + "&email=" + encodeURIComponent(email);
  const sent = await dispatchSignInEmail(env, cfg, email, otp, magicUrl, origin);
  if (!sent) {
    // Report the provider failure so the user can retry. No token is logged.
    try {
      await env.DB.prepare("INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (?, 'email_send_failed', ?, ?, 'auth.request_code', ?, ?)")
        .bind(user.id, "sign-in email provider failed", email, JSON.stringify({ provider: String(env.RESEND_API_KEY || "").trim() ? "resend" : "brevo" }), nowIso()).run();
    } catch (err) {}
    return json({ ok: false, code: "EMAIL_SEND_FAILED", message: "The sign-in email could not be sent. Try again shortly." }, 502);
  }
  return json(generic);
}

async function handleAuthSignup(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (err) {
    return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400);
  }
  const cfg = await runtimeConfig(env);
  if (!cfg.PUBLIC_SIGNUP_ENABLED) {
    return json({ ok: false, code: "SIGNUP_DISABLED", message: "Public signup is disabled on this deployment." }, 403);
  }
  const email = String(payload.email || "").trim().toLowerCase();
  const name = String(payload.name || "").trim().slice(0, 80);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ ok: false, code: "INVALID_INPUT", message: "Enter a valid email address." }, 400);
  }
  let user = await findUser(env, email);
  if (user) {
    return json({
      ok: true,
      existing: true,
      email,
      plan: normalPlan(user.plan),
      trial_ends_at: user.trial_ends_at || null,
      message: "Account already exists. Sign in with your 6 digit code or magic link.",
    });
  }
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  if (!secret) return json({ ok: false, error: "SESSION_HMAC_SECRET is not configured" }, 503);
  const providerReady = Boolean(String(env.RESEND_API_KEY || "").trim() || String(env.BREVO_API_KEY || "").trim());
  if (!providerReady || !cfg.EMAIL_AUTH_ENABLED) {
    return json({ ok: false, code: "EMAIL_NOT_CONFIGURED", message: "Account creation needs email verification, but email delivery is not configured on this deployment." }, 503);
  }
  const referralInput = String(payload.referral_code || payload.referred_by || "").trim();
  let referredBy = null;
  if (referralInput) {
    try {
      const referrer = await env.DB.prepare("SELECT referral_code FROM users WHERE referral_code = ? COLLATE NOCASE").bind(referralInput).first();
      if (referrer && referrer.referral_code) referredBy = String(referrer.referral_code);
    } catch (err) {}
  }
  const defaultDevices = Math.max(1, Math.min(50, intOrZero(cfg.DEFAULT_MAX_DEVICES) || RUNTIME_DEFAULTS.DEFAULT_MAX_DEVICES));
  const signupIsOwner = isOwnerEmail(env, cfg, email);
  const trialDays = signupIsOwner ? 0 : Math.max(0, Math.min(TRIAL_MAX_DAYS, intOrZero(cfg.TRIAL_DAYS)));
  const signupPlan = signupIsOwner ? "OWNER" : (trialDays > 0 ? "PRO" : "FREE");
  const signupTrialEndsAt = trialDays > 0 ? trialEndIso(trialDays) : null;
  const signupRole = signupIsOwner ? "owner" : "member";
  for (let attempt = 0; attempt < 5 && !user; attempt += 1) {
    try {
      await env.DB.prepare(
        "INSERT INTO users (email, name, plan, role, max_devices, token_version, status, license_key, referral_code, referred_by, trial_ends_at, created_at) " +
          "VALUES (?, ?, ?, ?, ?, 1, 'pending', ?, ?, ?, ?, ?)"
      ).bind(
        email, name, signupPlan, signupRole, defaultDevices, freshLicenseKey(), "RS-REF-" + randomHex(2).toUpperCase(), referredBy, signupTrialEndsAt, nowIso()
      ).run();
    } catch (err) {}
    user = await findUser(env, email);
  }
  if (!user) return json({ ok: false, error: "INTERNAL_ERROR", detail: "could not create account" }, 500);
  const origin = String(env.PUBLIC_ORIGIN || new URL(request.url).origin || "https://rentasweep.re-edge.workers.dev").replace(/\/$/, "");
  const otp = secureSixDigitCode();
  const magicToken = randomHex(32);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO auth_tokens (user_id, email, code_hash, magic_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(user.id, email, await sha256Hex(otp), await sha256Hex(magicToken), expiresAt, nowIso()).run();
  const magicUrl = origin + "/verify?magic=" + magicToken + "&email=" + encodeURIComponent(email);
  const sent = await dispatchSignInEmail(env, cfg, email, otp, magicUrl, origin);
  if (!sent) {
    return json({ ok: false, code: "EMAIL_SEND_FAILED", message: "The verification email could not be sent. Use the login page to request a new code." }, 502);
  }
  return json({
    ok: true,
    created: true,
    verification_required: true,
    email: user.email,
    name: user.name || "",
    plan: signupPlan,
    trial_days: trialDays,
    trial_ends_at: signupTrialEndsAt,
    redirect: "/verify",
    message: "Check your email for a code or magic link to verify the account.",
  });
}

async function handleAuthMe(env, request) {
  const auth = await sessionUserDetailed(env, request);
  if (!auth.user && auth.code !== "ACCOUNT_SUSPENDED") {
    if (auth.code === "TOKEN_ROTATED") {
      return json({ ok: false, code: "TOKEN_ROTATED", message: "session rotated, please re-authenticate" }, 401);
    }
    return json({ ok: false, code: "SESSION_MISSING", message: "not authenticated" }, 401);
  }
  if (auth.code === "ACCOUNT_SUSPENDED") {
    return json({ ok: false, code: "ACCOUNT_SUSPENDED", message: "Account is suspended." }, 403);
  }
  if (auth.code === "ACCOUNT_PENDING") {
    return json({ ok: false, code: "EMAIL_NOT_VERIFIED", message: "Verify your email to finish creating the account." }, 403);
  }
  const user = auth.user;
  const cfg = await runtimeConfig(env);
  const plan = previewPlanFor(request, user);
  const quota = quotaFor(plan, user, cfg);
  const godLimit = godLimitFor(plan, user, cfg);
  const usage = await usageSnapshot(env, plan, user, cfg);
  const rollout = await readFeatureRollout(env);
  const featureOverrides = featureOverridesFor(user);
  const webhooksEnabled = featureAllowedFor(user, plan, "webhooks", rollout, plan === "AGENCY" || plan === "OWNER");
  const effectiveQuotaLimit = quota.windowedFree && quota.burstLimit != null ? quota.burstLimit : quota.limit;
  const effectiveQuotaUsed = quota.windowedFree && quota.burstLimit != null ? Math.max(0, quota.burstLimit - usage.remaining) : (quota.dailyUsed || quota.monthlyUsed || 0);
  const paidPlans = plan === "PRO" || plan === "AGENCY" || plan === "OWNER";
  const featureMap = {
    export: featureAllowedFor(user, plan, "export", rollout, paidPlans),
    webhooks: webhooksEnabled && (plan === "AGENCY" || plan === "OWNER"),
    hunt_owner: featureAllowedFor(user, plan, "hunt_owner", rollout, plan === "OWNER" || plan === "AGENCY") && (plan === "OWNER" || (plan === "AGENCY" && huntOwnerAgencyEnabled(env, cfg))),
    cli_sync: featureAllowedFor(user, plan, "cli_sync", rollout, true),
    proof_branding: featureAllowedFor(user, plan, "proof_branding", rollout, paidPlans) && paidPlans,
    web_discovery: featureAllowedFor(user, plan, "web_discovery", rollout, true),
    cli_handoff: featureAllowedFor(user, plan, "cli_handoff", rollout, true),
    audits: featureAllowedFor(user, plan, "audits", rollout, true),
    proof_cards: featureAllowedFor(user, plan, "proof_cards", rollout, true),
    social_proof: featureAllowedFor(user, plan, "social_proof", rollout, true),
    scheduled_runs: featureAllowedFor(user, plan, "scheduled_runs", rollout, paidPlans) && paidPlans,
    branches: featureAllowedFor(user, plan, "branches", rollout, plan === "AGENCY" || plan === "OWNER") && (plan === "AGENCY" || plan === "OWNER"),
    lead_filters: featureAllowedFor(user, plan, "lead_filters", rollout, paidPlans),
    lead_sort: featureAllowedFor(user, plan, "lead_sort", rollout, paidPlans),
    referrals: true,
    payments: cfg.PAYMENTS_ENABLED,
  };
  const featureStates = {};
  for (const f of FEATURE_CATALOG) featureStates[f.key] = featureStateForUser(user, plan, f.key, rollout);
  featureMap.webhooks = webhooksEnabled && featureMap.webhooks;
  let devices = [];
  try {
    const rows = await env.DB.prepare("SELECT device_hash, device_hash AS device_id, device_name, last_seen_at FROM devices WHERE user_id = ? AND revoked_at IS NULL").bind(user.id).all();
    devices = (rows && rows.results) || [];
  } catch (e) {}
  let territoryStats = [];
  try {
    const rows = await env.DB.prepare("SELECT country, zone, COUNT(*) AS c FROM leads WHERE user_id = ? GROUP BY country, zone").bind(user.id).all();
    territoryStats = (rows && rows.results) || [];
  } catch (e) {}
  let branchInfo = null;
  if (intOrZero(user.branch_id)) {
    try {
      const branch = await env.DB.prepare("SELECT id, name, region_code, default_channels_json, commission_split_pct FROM branches WHERE id = ?").bind(intOrZero(user.branch_id)).first();
      if (branch) branchInfo = { id: branch.id, name: branch.name, region_code: branch.region_code, default_channels: JSON.parse(branch.default_channels_json || "[]"), commission_split_pct: branch.commission_split_pct };
    } catch (e) {}
  }
  const today = todayUtc();
  let dailyStats = { pitched_today: 0, replied_today: 0, demos_today: 0, followups_due: 0, proof_views_today: 0 };
  let pendingUpgradeCount = 0;
  try {
    const rows = await env.DB.batch([
      env.DB.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND pipeline_status = 'Pitched' AND substr(pitched_at,1,10) = ?").bind(user.id, today),
      env.DB.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND pipeline_status = 'Replied'").bind(user.id),
      env.DB.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND pipeline_status IN ('Demo', 'Demo Sent')").bind(user.id),
      env.DB.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND pipeline_status = 'Pitched' AND next_followup_at IS NOT NULL AND next_followup_at <= ?").bind(user.id, nowIso()),
      env.DB.prepare("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND substr(last_viewed_at,1,10) = ?").bind(user.id, today),
      env.DB.prepare("SELECT COUNT(*) AS c FROM upgrade_requests WHERE user_id = ? AND status = 'PENDING'").bind(user.id),
    ]);
    dailyStats = {
      pitched_today: intOrZero(rows[0].results[0] && rows[0].results[0].c),
      replied_today: intOrZero(rows[1].results[0] && rows[1].results[0].c),
      demos_today: intOrZero(rows[2].results[0] && rows[2].results[0].c),
      followups_due: intOrZero(rows[3].results[0] && rows[3].results[0].c),
      proof_views_today: intOrZero(rows[4].results[0] && rows[4].results[0].c),
    };
    pendingUpgradeCount = intOrZero(rows[5] && rows[5].results[0] && rows[5].results[0].c);
  } catch (e) {}
  const agencyProfile = {
    agency_name: user.agency_name || "",
    agency_contact: user.agency_contact || "",
    booking_url: user.booking_url || "",
    webhook_url: (plan === "AGENCY" || plan === "OWNER") && webhooksEnabled ? (user.webhook_url || "") : "",
  };
  // BE-26: verified per-plan capabilities computed by the Worker, so the
  // frontend never duplicates plan rules.
  const capabilities = {
    plan,
    quotas: {
      limit: effectiveQuotaLimit,
      remaining: usage.remaining,
      daily_used: effectiveQuotaUsed,
      monthly_used: quota.monthlyUsed,
      daily_reset_at: today,
      monthly_reset_at: monthUtc(),
      monthly_limit: usage.monthly_limit,
      burst_limit: usage.burst_limit,
      burst_used: usage.burst_used,
      burst_remaining: usage.burst_remaining,
      burst_window_hours: usage.burst_window_hours,
      enforcement: "server",
    },
    god_tier: { limit: godLimit, used: intOrZero(user.god_tier_used) },
    max_devices: deviceLimitFor(user, cfg),
    branch_management: isManager(user),
    referral_cap: Math.max(0, intOrZero(cfg.REFERRAL_CAP)),
    features: featureMap,
    feature_states: featureStates,
    tester: featureOverrides.tester === true,
  };
  return json({
    ok: true,
    email: user.email,
    plan: plan,
    trial_ends_at: user.trial_ends_at || null,
    role: user.role || "member",
    status: String(user.status || "active"),
    branch_id: intOrZero(user.branch_id) || null,
    branch_info: branchInfo,
    quota_used: effectiveQuotaUsed,
    quota_limit: effectiveQuotaLimit,
    quota_reset_at: plan === "PRO" || quota.windowedFree ? (plan === "PRO" ? monthUtc() : "rolling") : today,
    windowed_allowance: Boolean(quota.windowedFree),
    allowance_window_hours: quota.burstWindowHours,
    god_tier_used: intOrZero(user.god_tier_used),
    god_tier_limit: godLimit,
    daily_stats: dailyStats,
    agency_profile: agencyProfile,
    capabilities,
    devices: devices,
    feature_overrides: featureOverrides,
    payout_hold: intOrZero(user.payout_hold),
    custom_daily_limit: hasNumericValue(user.custom_daily_limit) ? intOrZero(user.custom_daily_limit) : null,
    custom_monthly_limit: hasNumericValue(user.custom_monthly_limit) ? intOrZero(user.custom_monthly_limit) : null,
    custom_god_limit: hasNumericValue(user.custom_god_limit) ? intOrZero(user.custom_god_limit) : null,
    max_devices: deviceLimitFor(user, cfg),
    pending_upgrade_count: pendingUpgradeCount,
    feature_flags: {
      PAYMENTS_ENABLED: cfg.PAYMENTS_ENABLED,
      PUBLIC_SIGNUP_ENABLED: cfg.PUBLIC_SIGNUP_ENABLED,
      EMAIL_AUTH_ENABLED: Boolean(cfg.EMAIL_AUTH_ENABLED),
      HUNT_OWNER_AGENCY_ENABLED: huntOwnerAgencyEnabled(env, cfg),
    },
    preview_tier: plan,
    owner_auth: plan === "OWNER" ? ownerAuthStatus(user) : undefined,
    territory_stats: territoryStats,
    account: { email: user.email, name: user.name || "", plan, role: user.role || "member", status: user.status || "active" },
    quota: {
      plan, limit: effectiveQuotaLimit, remaining: usage.remaining, daily_used: quota.dailyUsed, monthly_used: quota.monthlyUsed,
      monthly_limit: usage.monthly_limit, burst_limit: usage.burst_limit, burst_used: usage.burst_used,
      burst_remaining: usage.burst_remaining, burst_window_hours: usage.burst_window_hours, enforcement: "server",
    },
    usage,
    flags: {
      payments_enabled: cfg.PAYMENTS_ENABLED,
      public_signup_enabled: cfg.PUBLIC_SIGNUP_ENABLED,
      email_auth_enabled: Boolean(cfg.EMAIL_AUTH_ENABLED),
      hunt_owner_agency_enabled: huntOwnerAgencyEnabled(env, cfg),
    },
  });
}

// CLI device code auth
const deviceCodeStore = new Map();

async function handleDeviceStart(env, request) {
  if (!rateLimit(request.headers.get("cf-connecting-ip") || "unknown", "device-start", 10, 60000)) {
    return json({ ok: false, code: "RATE_LIMITED", message: "Too many device pairing starts. Wait a minute, then retry.", retry_after: 60 }, 429);
  }
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const deviceId = String(payload.device_id || "").trim() || randomHex(8);
  // A signed-in browser can start pairing too. That code is approved at once
  // and is claimed from the terminal with `rentasweep pair <code>`.
  const auth = await sessionUserDetailed(env, request).catch(() => ({}));
  const webUser = auth && auth.user && !auth.code ? auth.user : null;
  const userCode = webUser ? "RS-" + randomHex(4).toUpperCase() : secureUserCode();
  const deviceCode = randomHex(16);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const now = nowIso();
  try {
    const deviceName = String(payload.device_name || "").trim().slice(0, 60) || null;
    await env.DB.prepare("INSERT INTO device_codes (device_code, user_code, device_id, device_name, approved_user_id, approved_at, status, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(deviceCode, userCode, deviceId, deviceName, webUser ? webUser.id : null, webUser ? now : null, webUser ? "approved" : "pending", expiresAt, now).run();
  } catch (e) {}
  return json({ ok: true, device_code: webUser ? undefined : deviceCode, user_code: userCode, device_id: deviceId, expires_at: expiresAt, web_started: Boolean(webUser) });
}

// Claim a browser-started pairing code from the CLI. Only a code that the
// signed-in website already approved can be claimed, and only once.
async function handleDeviceClaim(env, request) {
  if (!rateLimit(request.headers.get("cf-connecting-ip") || "unknown", "device-claim", 20, 60000)) {
    return json({ ok: false, code: "RATE_LIMITED", message: "Too many pairing attempts. Wait a minute, then retry.", retry_after: 60 }, 429);
  }
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const userCode = String(payload.user_code || payload.code || "").trim().toUpperCase();
  if (!userCode) return json({ ok: false, code: "INVALID_INPUT", message: "Enter the pairing code shown on the website." }, 400);
  const row = await env.DB.prepare("SELECT * FROM device_codes WHERE user_code = ? AND status = 'approved' AND approved_user_id IS NOT NULL ORDER BY created_at DESC LIMIT 1").bind(userCode).first();
  if (!row) return json({ ok: false, code: "INVALID_CODE", message: "That pairing code is not active. Create a new code on the website and try again." }, 404);
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await env.DB.prepare("DELETE FROM device_codes WHERE device_code = ?").bind(row.device_code).run();
    return json({ ok: false, code: "SESSION_EXPIRED", message: "That pairing code expired. Create a new code on the website and try again." }, 410);
  }
  const deviceId = String(payload.device_id || "").trim() || row.device_id;
  const deviceName = String(payload.device_name || "").trim().slice(0, 60) || row.device_name || "cli";
  // One unique signing secret per pairing. The CLI saves it in its 0600
  // account file and signs every later request with it.
  const deviceSecret = randomHex(32);
  await env.DB.prepare("UPDATE device_codes SET device_id = ?, device_name = ?, device_secret = ?, status = 'claimed' WHERE device_code = ?").bind(deviceId, deviceName, deviceSecret, row.device_code).run();
  return json({ ok: true, device_code: row.device_code, device_id: deviceId, device_secret: deviceSecret, user_code: row.user_code, expires_at: row.expires_at });
}

// Browser-side status for a website-started pairing code.
async function handleDeviceStatus(env, request) {
  const auth = await sessionUserDetailed(env, request);
  if (!auth.user || auth.code) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  const url = new URL(request.url);
  const userCode = String(url.searchParams.get("user_code") || "").trim().toUpperCase();
  if (!userCode) return json({ ok: false, code: "INVALID_INPUT", message: "user_code is required" }, 400);
  const row = await env.DB.prepare("SELECT user_code, approved_user_id, status, expires_at FROM device_codes WHERE user_code = ? ORDER BY created_at DESC LIMIT 1").bind(userCode).first();
  if (!row) return json({ ok: true, status: "paired", paired: true });
  if (row.approved_user_id && row.approved_user_id !== auth.user.id) return json({ ok: false, code: "NOT_FOUND", message: "Pairing code not found." }, 404);
  if (new Date(row.expires_at).getTime() < Date.now()) return json({ ok: true, status: "expired", paired: false, expires_at: row.expires_at });
  return json({ ok: true, status: row.status === "claimed" ? "claimed" : "approved", paired: false, expires_at: row.expires_at });
}

async function handleDeviceApprove(env, request) {
  if (!rateLimit(request.headers.get("cf-connecting-ip") || "unknown", "device-approve", 20, 60000)) {
    return json({ ok: false, code: "RATE_LIMITED", message: "Too many device approvals. Wait a minute, then retry.", retry_after: 60 }, 429);
  }
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const requestUrl = new URL(request.url);
  const auth = await sessionUserDetailed(env, request);
  if (!auth.user || auth.code) {
    const status = auth.code === "ACCOUNT_SUSPENDED" ? 403 : 401;
    return json({ ok: false, code: auth.code || "SESSION_MISSING", message: "sign in to approve a device" }, status);
  }
  const user = auth.user;
  const rawCode = payload.user_code || payload.code || requestUrl.searchParams.get("code") || requestUrl.searchParams.get("user_code") || "";
  const userCode = String(rawCode).trim().toUpperCase();
  const row = userCode ? await env.DB.prepare("SELECT * FROM device_codes WHERE user_code = ?").bind(userCode).first() : null;
  if (!row) return json({ ok: false, code: "INVALID_CODE", message: "invalid device code" }, 404);
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return json({ ok: false, code: "SESSION_EXPIRED", message: "device code expired" }, 410);
  }
  await env.DB.prepare("UPDATE device_codes SET approved_user_id = ?, approved_at = ?, status = 'approved' WHERE device_code = ?").bind(user.id, nowIso(), row.device_code).run();
  return json({ ok: true, approved: true, email: user.email, plan: normalPlan(user.plan), device_code: row.device_code, user_code: row.user_code });
}

async function handleDevicePoll(env, request) {
  // The CLI polls about every 3 seconds while waiting for approval. Give this
  // its own bucket so polling never consumes the auth or pairing budget.
  if (!rateLimit(request.headers.get("cf-connecting-ip") || "unknown", "device-poll", 120, 60000)) {
    return json({ ok: false, code: "RATE_LIMITED", message: "Too many pairing checks. Wait a minute, then retry.", retry_after: 60 }, 429);
  }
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
  const cfg = await runtimeConfig(env);
  const user = await applyTrialExpiry(env, await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(row.approved_user_id).first());
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "user not found" }, 404);
  if (isAccountBlocked(user)) {
    return json({ ok: false, code: "SESSION_MISSING", message: "account not verified or suspended" }, 403);
  }
  const deviceHash = row.device_id;
  const deviceSecret = cleanSecret(row.device_secret) || randomHex(32);
  const existing = await env.DB.prepare("SELECT * FROM devices WHERE device_hash = ?").bind(deviceHash).first();
  if (existing) {
    if (existing.user_id !== user.id) {
      return json({ ok: false, code: "TIER_LOCKED", message: "device belongs to another account" }, 403);
    }
    if (existing.revoked_at) {
      return json({ ok: false, code: "TIER_LOCKED", message: "device was revoked" }, 403);
    }
    await env.DB.prepare("UPDATE devices SET last_seen_at = ?, device_secret = ? WHERE device_hash = ?").bind(nowIso(), deviceSecret, deviceHash).run();
  } else {
    const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM devices WHERE user_id = ? AND revoked_at IS NULL").bind(user.id).first();
    if (intOrZero(count && count.total) >= deviceLimitFor(user, cfg)) {
      return json({ ok: false, code: "TIER_LOCKED", message: "device limit reached" }, 403);
    }
    await env.DB.prepare("INSERT INTO devices (device_hash, user_id, device_name, trial_claimed, last_seen_at, device_secret) VALUES (?, ?, ?, 0, ?, ?)").bind(deviceHash, user.id, String(row.device_name || "cli").slice(0, 60), nowIso(), deviceSecret).run();
  }
  const tokenVersion = intOrZero(user.token_version) || 1;
  const deviceToken = await hmacHex(deviceSecret, user.id + ":" + deviceHash + ":" + tokenVersion);
  await env.DB.prepare("DELETE FROM device_codes WHERE device_code = ?").bind(deviceCode).run();
  return json({ ok: true, status: "approved", device_token: deviceToken, device_secret: deviceSecret, device_id: deviceHash, email: user.email, plan: normalPlan(user.plan) });
}


// ---------------------------------------------------------------- payments

async function notifyDiscord(env, content) {
  const hook = String(env.DISCORD_WEBHOOK || "").trim();
  if (!hook) return false;
  try {
    await fetch(hook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "RentaSweep v7.1", content: String(content).slice(0, 1900) }),
    });
    return true;
  } catch (err) {
    return false;
  }
}

async function handlePaymentSubmit(env, request) {
  const cfg = await runtimeConfig(env);
  if (!cfg.PAYMENTS_ENABLED) {
    return json({ ok: false, code: "FEATURE_DISABLED", error: "Payments are disabled on this deployment." }, 403);
  }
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
  await env.DB.prepare("UPDATE users SET plan = ?, license_key = ?, trial_ends_at = NULL WHERE id = ?")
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

// ---------------------------------------------------------------- scheduled runs and CLI handoff

async function createQueuedDiscoveryJob(env, user, plan) {
  const now = nowIso();
  const jobId = Date.now() * 1000 + secureRandomInt(1000);
  const branchId = intOrZero(user.branch_id) || null;
  const firstLoc = plan.locations[0] || {};
  const firstNiche = plan.niches[0] || {};
  const context = {
    schema_version: "1.0", plan_version: DISCOVERY_PLAN_VERSION,
    location: firstLoc.label || "", category: firstNiche.phrase || "",
    country: plan.countries[0] || "", mode: plan.search.fetch_mode,
    limit: plan.target.value, query: plan.partitions[0] ? plan.partitions[0].query : "",
    normalized_plan: plan, target_summary: plan.target_summary,
  };
  const queuedResult = {
    provider_used: null, provider_attempts: [], candidates: [], normalized_plan: plan, target_summary: plan.target_summary,
    warnings: plan.warnings || [],
    partitions: plan.partitions.map((p) => Object.assign({}, p, { state: "queued", found: 0, unique: 0, candidates: 0, error: "", provider_attempts: [] })),
    counts: discoveryEmptyCounts(plan), error_summary: "",
    checkpoint: { processed_units: 0, total_units: plan.partitions.length, pending_units: plan.partitions.length, retries: 0, updated_at: now },
  };
  await env.DB.prepare(
    "INSERT INTO jobs (id, user_id, branch_id, job_type, payload_json, status, result_json, created_at, updated_at) VALUES (?, ?, ?, 'discovery', ?, 'queued', ?, ?, ?)"
  ).bind(jobId, user.id, branchId, JSON.stringify(context), JSON.stringify(queuedResult), now, now).run();
  return { jobId, context, queuedResult };
}

const SCHEDULE_PLANS = ["PRO", "AGENCY", "OWNER"];

async function lastInsertId(env, result) {
  const direct = intOrZero(result && result.meta && result.meta.last_row_id);
  if (direct) return direct;
  try {
    const row = await env.DB.prepare("SELECT last_insert_rowid() AS id").first();
    return intOrZero(row && row.id);
  } catch (err) {
    return 0;
  }
}

async function handleScheduledJobs(env, request, action, id) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const planName = normalPlan(user.plan);
  const scheduleRollout = await readFeatureRollout(env);
  const eligible = SCHEDULE_PLANS.includes(planName) && featureAllowedFor(user, planName, "scheduled_runs", scheduleRollout, SCHEDULE_PLANS.includes(planName));
  if (action === "list") {
    const rows = (await env.DB.prepare("SELECT * FROM scheduled_jobs WHERE user_id = ? ORDER BY id DESC LIMIT 50").bind(user.id).all()).results || [];
    return json({ ok: true, eligible, plan: planName, schedules: rows.map((row) => ({ id: row.id, name: row.name || "", interval_minutes: row.interval_minutes, status: row.status, next_run_at: row.next_run_at, last_run_at: row.last_run_at, last_job_id: row.last_job_id, last_status: row.last_status || "", last_error: row.last_error || "", runs_count: row.runs_count, created_at: row.created_at })) });
  }
  if (action === "create") {
    if (!eligible) return json({ ok: false, code: "TIER_LOCKED", message: "Scheduled discovery runs are included with Pro, Agency and Owner plans." }, 403);
    let payload = {};
    try { payload = await request.json(); } catch (err) { return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400); }
    const normalized = normalizeDiscoveryPlan(payload.plan && typeof payload.plan === "object" ? payload.plan : payload);
    if (normalized.errors.length) return json({ ok: false, code: normalized.errors[0].code, message: normalized.errors[0].message, errors: normalized.errors }, 400);
    const packError = await discoveryPackLocationError(env, null, String(user.allowed_countries || ""), normalized.plan.locations);
    if (packError) return json({ ok: false, code: packError.code, message: packError.message, errors: [packError] }, 400);
    const interval = Math.max(60, Math.min(43200, intOrZero(payload.interval_minutes) || 1440));
    const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM scheduled_jobs WHERE user_id = ? AND status != 'deleted'").bind(user.id).first();
    const cap = planName === "PRO" ? 3 : 10;
    if (intOrZero(count && count.total) >= cap) return json({ ok: false, code: "LIMIT_REACHED", message: "This plan can keep up to " + cap + " scheduled runs. Delete one first." }, 409);
    const now = nowIso();
    const next = new Date(Date.now() + interval * 60000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const name = String(payload.name || normalized.plan.partitions[0] ? payload.name || normalized.plan.partitions[0].query : "Scheduled discovery").trim().slice(0, 120) || "Scheduled discovery";
    const result = await env.DB.prepare("INSERT INTO scheduled_jobs (user_id, name, plan_json, interval_minutes, status, next_run_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)").bind(user.id, name, JSON.stringify(normalized.plan), interval, next, now, now).run();
    const scheduleId = await lastInsertId(env, result);
    await logAdminEvent(env, "scheduled_job_create", "scheduled run #" + scheduleId + " every " + interval + " min", "scheduled/create", { schedule_id: scheduleId, interval_minutes: interval, partitions: normalized.plan.partitions.length }, user.id, user.email);
    return json({ ok: true, schedule: { id: scheduleId, name, interval_minutes: interval, status: "active", next_run_at: next, plan: normalized.plan } });
  }
  const scheduleId = intOrZero(id);
  const row = scheduleId ? await env.DB.prepare("SELECT * FROM scheduled_jobs WHERE id = ? AND user_id = ?").bind(scheduleId, user.id).first() : null;
  if (!row) return json({ ok: false, code: "NOT_FOUND", message: "Scheduled run not found." }, 404);
  if (action === "pause" || action === "resume") {
    const next = new Date(Date.now() + Math.max(60, intOrZero(row.interval_minutes)) * 60000).toISOString().replace(/\.\d{3}Z$/, "Z");
    await env.DB.prepare("UPDATE scheduled_jobs SET status = ?, next_run_at = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(action === "pause" ? "paused" : "active", next, nowIso(), scheduleId, user.id).run();
    return json({ ok: true, id: scheduleId, status: action === "pause" ? "paused" : "active", next_run_at: next });
  }
  if (action === "delete") {
    await env.DB.prepare("DELETE FROM scheduled_jobs WHERE id = ? AND user_id = ?").bind(scheduleId, user.id).run();
    return json({ ok: true, id: scheduleId, deleted: true });
  }
  if (action === "run-now") {
    if (!eligible) return json({ ok: false, code: "TIER_LOCKED", message: "Scheduled discovery runs are included with Pro, Agency and Owner plans." }, 403);
    let plan;
    try { plan = normalizeDiscoveryPlan(JSON.parse(row.plan_json || "{}")).plan; } catch (err) { return json({ ok: false, code: "INVALID_INPUT", message: "Stored schedule plan is invalid." }, 400); }
    const created = await createQueuedDiscoveryJob(env, user, plan);
    const cfg = await runtimeConfig(env);
    const job = await processDiscoveryJob(env, ctxGlobal, user, cfg, created.jobId, { maxUnits: 1000 });
    const next = new Date(Date.now() + Math.max(60, intOrZero(row.interval_minutes)) * 60000).toISOString().replace(/\.\d{3}Z$/, "Z");
    await env.DB.prepare("UPDATE scheduled_jobs SET last_run_at = ?, last_job_id = ?, last_status = ?, last_error = '', runs_count = runs_count + 1, next_run_at = ?, updated_at = ? WHERE id = ?").bind(nowIso(), created.jobId, job ? job.status : "failed", next, nowIso(), scheduleId).run();
    return json({ ok: true, id: scheduleId, job: discoveryJobView(job, true) });
  }
  return json({ ok: false, code: "INVALID_INPUT", message: "Unknown scheduled action." }, 400);
}

// ctxGlobal is a tiny shim so run-now can reuse the same processing helper
// without a request-scoped waitUntil context.
const ctxGlobal = { waitUntil() {} };

async function runDueScheduledJobs(env, ctx) {
  const due = (await env.DB.prepare("SELECT * FROM scheduled_jobs WHERE status = 'active' AND next_run_at <= ? ORDER BY next_run_at LIMIT 10").bind(nowIso()).all()).results || [];
  const out = [];
  for (const schedule of due) {
    const user = await applyTrialExpiry(env, await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(schedule.user_id).first());
    let status = "skipped";
    let jobId = null;
    let error = "";
    if (!user || isAccountBlocked(user) || !SCHEDULE_PLANS.includes(normalPlan(user.plan))) {
      error = "Account is not eligible for scheduled runs.";
    } else {
      try {
        if (isAccountOnHold(user)) throw new Error("Account is on hold.");
        const normalized = normalizeDiscoveryPlan(JSON.parse(schedule.plan_json || "{}"));
        if (normalized.errors.length || !normalized.plan.partitions.length) throw new Error(normalized.errors[0] ? normalized.errors[0].message : "empty plan");
        const created = await createQueuedDiscoveryJob(env, user, normalized.plan);
        const cfg = await runtimeConfig(env);
        const job = await processDiscoveryJob(env, ctx, user, cfg, created.jobId, { maxUnits: 1000 });
        jobId = created.jobId;
        status = job ? job.status : "failed";
      } catch (err) {
        status = "failed";
        error = String(err && err.message ? err.message : err).slice(0, 200);
      }
    }
    const next = new Date(Date.now() + Math.max(60, intOrZero(schedule.interval_minutes)) * 60000).toISOString().replace(/\.\d{3}Z$/, "Z");
    await env.DB.prepare("UPDATE scheduled_jobs SET last_run_at = ?, last_job_id = ?, last_status = ?, last_error = ?, runs_count = runs_count + 1, next_run_at = ?, updated_at = ? WHERE id = ?")
      .bind(nowIso(), jobId, status, error, next, nowIso(), schedule.id).run();
    out.push({ id: schedule.id, user_id: schedule.user_id, job_id: jobId, status, error });
  }
  return out;
}

// Web-to-CLI handoff: the website creates one server job and a pending handoff.
// The paired CLI fetches the pending handoff with its device receipt, then
// starts the same server job, so web and CLI never create two independent jobs.
async function handleCliHandoffCreate(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  let payload = {};
  try { payload = await request.json(); } catch (err) { return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400); }
  const normalized = normalizeDiscoveryPlan(payload.plan && typeof payload.plan === "object" ? payload.plan : payload);
  if (normalized.errors.length) return json({ ok: false, code: normalized.errors[0].code, message: normalized.errors[0].message, errors: normalized.errors }, 400);
  const packError = await discoveryPackLocationError(env, null, String(user.allowed_countries || ""), normalized.plan.locations);
  if (packError) return json({ ok: false, code: packError.code, message: packError.message, errors: [packError] }, 400);
  const devices = await env.DB.prepare("SELECT COUNT(*) AS total FROM devices WHERE user_id = ? AND revoked_at IS NULL").bind(user.id).first();
  const created = await createQueuedDiscoveryJob(env, user, normalized.plan);
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const result = await env.DB.prepare("INSERT INTO cli_handoffs (user_id, job_id, status, created_at, expires_at) VALUES (?, ?, 'pending', ?, ?)").bind(user.id, created.jobId, nowIso(), expiresAt).run();
  const handoffId = await lastInsertId(env, result);
  const row = await env.DB.prepare("SELECT * FROM jobs WHERE id = ?").bind(created.jobId).first();
  return json({
    ok: true,
    handoff: { id: handoffId, job_id: created.jobId, status: "pending", expires_at: expiresAt, cli_connected: intOrZero(devices && devices.total) > 0 },
    job: discoveryJobView(row),
    command: "rentasweep handoff run",
  }, 202);
}

async function handleCliHandoff(env, request, action, id) {
  const auth = await deviceAuthUser(env, request);
  if (!auth) return json({ ok: false, code: "SESSION_MISSING", message: "A paired device receipt is required." }, 401);
  const user = auth.user;
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  if (action === "pending") {
    const handoff = await env.DB.prepare("SELECT * FROM cli_handoffs WHERE user_id = ? AND status IN ('pending','acknowledged') AND expires_at > ? ORDER BY id ASC LIMIT 1").bind(user.id, nowIso()).first();
    if (!handoff) return json({ ok: true, handoff: null });
    const job = await env.DB.prepare("SELECT * FROM jobs WHERE id = ? AND user_id = ?").bind(handoff.job_id, user.id).first();
    if (!job) return json({ ok: true, handoff: null });
    return json({ ok: true, handoff: { id: handoff.id, job_id: handoff.job_id, status: handoff.status, created_at: handoff.created_at, expires_at: handoff.expires_at }, job: discoveryJobView(job) });
  }
  const handoffId = intOrZero(id);
  const handoff = handoffId ? await env.DB.prepare("SELECT * FROM cli_handoffs WHERE id = ? AND user_id = ?").bind(handoffId, user.id).first() : null;
  if (!handoff) return json({ ok: false, code: "NOT_FOUND", message: "Handoff not found." }, 404);
  if (new Date(handoff.expires_at).getTime() < Date.now()) return json({ ok: false, code: "SESSION_EXPIRED", message: "This handoff has expired. Send the plan to CLI again from the website." }, 410);
  if (action === "ack") {
    if (handoff.status === "pending") {
      await env.DB.prepare("UPDATE cli_handoffs SET status = 'acknowledged', device_hash = ?, acknowledged_at = ? WHERE id = ?").bind(auth.device.device_hash, nowIso(), handoffId).run();
    }
    return json({ ok: true, handoff: { id: handoffId, job_id: handoff.job_id, status: "acknowledged" } });
  }
  if (action === "start") {
    let payload = {};
    try { payload = await request.json(); } catch (err) { payload = {}; }
    const now = nowIso();
    await env.DB.prepare("UPDATE cli_handoffs SET status = 'started', device_hash = ?, acknowledged_at = COALESCE(acknowledged_at, ?), started_at = COALESCE(started_at, ?) WHERE id = ?").bind(auth.device.device_hash, now, now, handoffId).run();
    const cfg = await runtimeConfig(env);
    const job = await processDiscoveryJob(env, ctxGlobal, user, cfg, handoff.job_id, { maxUnits: payload.max_units || 1000 });
    if (!job) return json({ ok: false, code: "NOT_FOUND", message: "The linked discovery job was not found." }, 404);
    return json({ ok: true, handoff: { id: handoffId, job_id: handoff.job_id, status: "started" }, job: discoveryJobView(job, true) });
  }
  return json({ ok: false, code: "INVALID_INPUT", message: "Unknown handoff action." }, 400);
}

// ---------------------------------------------------------------- admin

function adminSigningSecret(env) {
  return String(env.ADMIN_SECRET || "").trim() || cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET) || "";
}

async function adminGuard(env, request) {
  const secret = adminSigningSecret(env);
  if (!secret) return "ADMIN_SECRET is not configured";
  const configured = String(env.ADMIN_SECRET || "").trim();
  const provided = String(request.headers.get("x-admin-secret") || "").trim();
  if (configured && provided && timingSafeEqual(configured, provided)) return "";
  const adminCookie = cookieValue(request, "rs_admin_session");
  if (adminCookie) {
    const parts = adminCookie.split(".");
    if (parts.length === 4) {
      const id = intOrZero(parts[0]);
      const expires = intOrZero(parts[1]);
      const epoch = intOrZero(parts[2]);
      const provided_sig = parts[3];
      if (id && expires > Math.floor(Date.now() / 1000)) {
        const auth = await sessionUserDetailed(env, request);
        const owner = auth.code === "" ? auth.user : null;
        if (owner && owner.id === id && normalPlan(owner.plan) === "OWNER") {
          const version = intOrZero(owner.token_version) || 1;
          const expected = await hmacHex(secret, "admin:" + owner.id + ":" + version + ":" + epoch + ":" + expires);
          if (timingSafeEqual(expected, provided_sig)) {
            // The vault lock marker lives in D1, not in Worker memory, because
            // each request can reach a different isolate. A cookie issued
            // before the last lock is rejected; everything else is valid.
            let lockedAt = 0;
            try {
              const lockRow = await env.DB.prepare("SELECT value FROM meta WHERE key = ?").bind("admin_vault_lock:" + owner.id).first();
              lockedAt = intOrZero(lockRow && lockRow.value);
            } catch (err) { lockedAt = 0; }
            if (!lockedAt || epoch > lockedAt) return "";
            return "admin session is locked";
          }
        }
      }
    }
  }
  return "admin secret rejected";
}

async function handleAdminUnlock(env, request) {
  const ip = String(request.headers.get("cf-connecting-ip") || "unknown");
  const activeLock = adminLockouts.get(ip);
  if (activeLock && activeLock.blockedUntil && activeLock.blockedUntil > Date.now()) {
    return json({ ok: false, code: "ADMIN_LOCKED", error: "too many failed admin attempts", retry_after: Math.ceil((activeLock.blockedUntil - Date.now()) / 1000) }, 429);
  }
  let payload = {};
  try { payload = await request.json(); } catch (err) { payload = {}; }
  const auth = await sessionUserDetailed(env, request);
  if (!auth.user || auth.code) {
    return json({ ok: false, code: auth.code || "SESSION_MISSING", error: "OWNER session required" }, auth.code === "ACCOUNT_SUSPENDED" ? 403 : 401);
  }
  if (normalPlan(auth.user.plan) !== "OWNER") {
    return json({ ok: false, code: "TIER_LOCKED", error: "OWNER session required" }, 403);
  }
  const secret = adminSigningSecret(env);
  if (!secret) return json({ ok: false, code: "ADMIN_NOT_CONFIGURED", error: "ADMIN_SECRET is not configured" }, 503);
  const configured = String(env.ADMIN_SECRET || "").trim();
  const provided = String(payload.secret || payload.admin_secret || "").trim();
  const password = String(payload.password || "").trim();
  const code = String(payload.code || payload.totp || "").trim();
  const authStatus = ownerAuthStatus(auth.user);
  let allowed = false;
  let method = "";
  if (configured && provided && timingSafeEqual(configured, provided)) { allowed = true; method = "admin_secret"; }
  if (!allowed && password && auth.user.owner_password_hash) {
    if (await verifyOwnerPassword(password, auth.user.owner_password_hash)) { allowed = true; method = "password"; }
  }
  if (!allowed && code && authStatus.totp_enabled && auth.user.owner_totp_secret) {
    const plain = await decryptProviderKey(env, auth.user.owner_totp_secret);
    const check = plain ? await verifyTotp(plain, code, auth.user.owner_totp_last_step) : { ok: false };
    if (check.ok) {
      allowed = true;
      method = "totp";
      try { await env.DB.prepare("UPDATE users SET owner_totp_last_step = ? WHERE id = ?").bind(check.step, auth.user.id).run(); } catch (err) {}
    }
  }
  if (!allowed) {
    await recordAdminFailure(env, ip, "unlock");
    const hint = authStatus.configured ? "Owner password or authenticator code rejected." : "Set an owner password and authenticator in HQ, or use the admin secret.";
    return json({ ok: false, code: "ADMIN_SECRET_REJECTED", error: hint }, 403);
  }
  adminLockouts.delete(ip);
  const expires = Math.floor(Date.now() / 1000) + 7200;
  const version = intOrZero(auth.user.token_version) || 1;
  let epoch = Date.now();
  try {
    const lockRow = await env.DB.prepare("SELECT value FROM meta WHERE key = ?").bind("admin_vault_lock:" + auth.user.id).first();
    const lockedAt = intOrZero(lockRow && lockRow.value);
    if (lockedAt >= epoch) epoch = lockedAt + 1;
  } catch (err) {}
  adminVaultEpochs.set(auth.user.id, epoch);
  const signature = await hmacHex(secret, "admin:" + auth.user.id + ":" + version + ":" + epoch + ":" + expires);
  const cookie = "rs_admin_session=" + auth.user.id + "." + expires + "." + epoch + "." + signature + "; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=7200";
  await logAdminEvent(env, "admin_unlock", "owner vault unlocked via " + method, "admin/unlock", { method }, auth.user.id, auth.user.email);
  return json({ ok: true, unlocked: true, expires_in: 7200, method }, 200, { "set-cookie": cookie });
}

async function handleOwnerAuthStatus(env, request) {
  const auth = await sessionUserDetailed(env, request);
  if (!auth.user || auth.code) return json({ ok: false, code: auth.code || "SESSION_MISSING", message: "OWNER session required" }, 401);
  if (normalPlan(auth.user.plan) !== "OWNER") return json({ ok: false, code: "TIER_LOCKED", message: "OWNER session required" }, 403);
  return json({ ok: true, owner_auth: ownerAuthStatus(auth.user), owner_emails_active: isOwnerEmail(env, await runtimeConfig(env), auth.user.email) });
}

async function handleOwnerAuthSetup(env, request) {
  const auth = await sessionUserDetailed(env, request);
  if (!auth.user || auth.code) return json({ ok: false, code: auth.code || "SESSION_MISSING", message: "OWNER session required" }, 401);
  if (normalPlan(auth.user.plan) !== "OWNER") return json({ ok: false, code: "TIER_LOCKED", message: "OWNER session required" }, 403);
  let payload = {};
  try { payload = await request.json(); } catch (err) { return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400); }
  const updates = [];
  const values = [];
  let generatedSecret = "";
  let otpauthUrl = "";
  if (Object.prototype.hasOwnProperty.call(payload, "password")) {
    const password = String(payload.password || "");
    if (password.length < 10 || password.length > 200) {
      return json({ ok: false, code: "INVALID_INPUT", message: "Owner password must be 10 to 200 characters." }, 400);
    }
    updates.push("owner_password_hash = ?");
    values.push(await hashOwnerPassword(password));
  }
  if (payload.generate_totp === true || Object.prototype.hasOwnProperty.call(payload, "totp_secret")) {
    let secretB32 = String(payload.totp_secret || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
    if (!secretB32) secretB32 = base32Encode(crypto.getRandomValues(new Uint8Array(20)));
    if (secretB32.length < 16) return json({ ok: false, code: "INVALID_INPUT", message: "The authenticator secret is too short." }, 400);
    let cipher = "";
    try { cipher = await encryptProviderKey(env, secretB32); }
    catch (err) { return json({ ok: false, code: "FEATURE_DISABLED", message: "Owner authenticator storage needs SESSION_HMAC_SECRET on this server." }, 503); }
    updates.push("owner_totp_secret = ?", "owner_totp_enabled = 1", "owner_totp_last_step = NULL");
    values.push(cipher);
    generatedSecret = secretB32;
    otpauthUrl = "otpauth://totp/RentaSweep:" + encodeURIComponent(auth.user.email) + "?secret=" + secretB32 + "&issuer=RentaSweep&algorithm=SHA1&digits=6&period=30";
  }
  if (payload.disable_totp === true) {
    updates.push("owner_totp_enabled = 0", "owner_totp_secret = NULL", "owner_totp_last_step = NULL");
  }
  if (!updates.length) return json({ ok: false, code: "INVALID_INPUT", message: "Send a password or ask to generate an authenticator secret." }, 400);
  updates.push("owner_auth_updated_at = ?");
  values.push(nowIso());
  await env.DB.prepare("UPDATE users SET " + updates.join(", ") + " WHERE id = ?").bind(...values, auth.user.id).run();
  await logAdminEvent(env, "owner_auth_setup", "owner auth updated for " + auth.user.email, "owner/auth/setup", { password: Object.prototype.hasOwnProperty.call(payload, "password"), totp: Boolean(generatedSecret) }, auth.user.id, auth.user.email);
  const fresh = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(auth.user.id).first();
  return json({ ok: true, owner_auth: ownerAuthStatus(fresh), totp_secret: generatedSecret || undefined, otpauth_url: otpauthUrl || undefined });
}

async function handleAuthOwnerLogin(env, request) {
  const ip = String(request.headers.get("cf-connecting-ip") || "unknown");
  if (!rateLimit(ip, "owner-login", 10, 60000)) {
    return json({ ok: false, code: "RATE_LIMITED", message: "Too many owner sign-in attempts. Wait a minute, then retry.", retry_after: 60 }, 429);
  }
  let payload = {};
  try { payload = await request.json(); } catch (err) { return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400); }
  const email = String(payload.email || "").trim().toLowerCase();
  const password = String(payload.password || "").trim();
  const code = String(payload.code || payload.totp || "").trim();
  if (!email || (!password && !code)) return json({ ok: false, code: "INVALID_INPUT", message: "Enter your owner email and password or authenticator code." }, 400);
  const user = await findUser(env, email);
  const genericError = () => json({ ok: false, code: "SESSION_MISSING", message: "Owner sign-in failed." }, 403);
  if (!user || normalPlan(user.plan) !== "OWNER" || isAccountSuspended(user)) return genericError();
  const status = ownerAuthStatus(user);
  if (!status.configured) return json({ ok: false, code: "CONFIG_REQUIRED", message: "Owner sign-in is not set up yet. Sign in with the owner email first, then set a password and authenticator in HQ." }, 409);
  let ok = false;
  if (password && user.owner_password_hash) ok = await verifyOwnerPassword(password, user.owner_password_hash);
  if (!ok && code && status.totp_enabled && user.owner_totp_secret) {
    const plain = await decryptProviderKey(env, user.owner_totp_secret);
    const check = plain ? await verifyTotp(plain, code, user.owner_totp_last_step) : { ok: false };
    if (check.ok) {
      ok = true;
      try { await env.DB.prepare("UPDATE users SET owner_totp_last_step = ? WHERE id = ?").bind(check.step, user.id).run(); } catch (err) {}
    }
  }
  if (!ok) {
    await recordAdminFailure(env, ip, "owner-login");
    return genericError();
  }
  adminLockouts.delete(ip);
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  const cookie = await sessionCookieFor(secret, user);
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const response = new Response(JSON.stringify({ ok: true, email: user.email, plan: normalPlan(user.plan), trial_ends_at: user.trial_ends_at || null }), { status: 200, headers });
  response.headers.set("set-cookie", cookie);
  return response;
}

async function handleAdminLock(env, request) {
  let ownerId = 0;
  const auth = await sessionUserDetailed(env, request);
  if (auth.code === "" && auth.user) ownerId = intOrZero(auth.user.id);
  if (!ownerId) {
    const adminCookie = cookieValue(request, "rs_admin_session");
    if (adminCookie) ownerId = intOrZero(adminCookie.split(".")[0]);
  }
  if (ownerId) {
    adminVaultEpochs.set(ownerId, Date.now());
    try {
      await env.DB.prepare(
        "INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
      ).bind("admin_vault_lock:" + ownerId, String(Date.now()), nowIso()).run();
    } catch (err) {}
  }
  return json({ ok: true, locked: true }, 200, { "set-cookie": "rs_admin_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0" });
}

async function recordAdminFailure(env, ip, action) {
  const now = Date.now();
  const entry = adminLockouts.get(ip) || { failures: 0, blockedUntil: 0, lockouts: 0 };
  entry.failures += 1;
  if (entry.failures >= 5) {
    entry.lockouts += 1;
    const duration = 15 * 60 * 1000 * Math.pow(2, Math.min(entry.lockouts - 1, 4));
    entry.blockedUntil = now + duration;
    entry.failures = 0;
  }
  adminLockouts.set(ip, entry);
  try {
    await env.DB.prepare(
      "INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (NULL, 'admin_auth_failed', ?, ?, ?, ?, ?)"
    ).bind(
      "failed admin secret",
      String(ip || "unknown").slice(0, 120),
      String(action || "admin").slice(0, 120),
      JSON.stringify({ blocked_until: entry.blockedUntil || null, lockouts: entry.lockouts }),
      nowIso()
    ).run();
  } catch (err) {}
  return entry;
}

const TAXONOMY_STATUSES = ["draft", "review", "test", "approved", "active", "deprecated", "retired"];
const TAXONOMY_TRANSITIONS = {
  draft: ["review", "retired"], review: ["test", "draft", "retired"], test: ["approved", "review", "retired"],
  approved: ["active", "draft", "retired"], active: ["deprecated"], deprecated: ["active", "retired"], retired: ["draft"],
};

async function ensureTaxonomySeed(env) {
  const now = nowIso();
  for (const [id, label] of Object.entries(INDUSTRY_LABELS)) {
    const exists = await env.DB.prepare("SELECT id FROM taxonomy_items WHERE item_key = ?").bind(id).first();
    if (exists) continue;
    const keywords = safeList(INDUSTRY_KEYWORDS[id]);
    try {
      await env.DB.prepare("INSERT OR IGNORE INTO taxonomy_items (item_key, label, keywords_json, status, version, approved_version, updated_by, updated_at, created_at) VALUES (?, ?, ?, 'active', 1, 1, 'seed', ?, ?)").bind(id, label, JSON.stringify(keywords), now, now).run();
      await env.DB.prepare("INSERT INTO taxonomy_revisions (item_key, version, status, snapshot_json, action, actor, note, created_at) VALUES (?, 1, 'active', ?, 'seed', 'system', 'Initial active taxonomy from the audit rule registry.', ?)").bind(id, JSON.stringify({ item_key: id, label, keywords, status: "active", version: 1, approved_version: 1 }), now).run();
    } catch (err) {}
  }
}

async function taxonomyAdminView(env) {
  await ensureTaxonomySeed(env);
  const rows = (await env.DB.prepare("SELECT * FROM taxonomy_items ORDER BY item_key").all()).results || [];
  return rows.map((row) => {
    let keywords = [];
    try { keywords = safeList(JSON.parse(row.keywords_json || "[]")); } catch (err) { keywords = []; }
    const activeRules = AUDIT_RULE_REGISTRY.filter((r) => r.niche === row.item_key);
    return { item_key: row.item_key, label: row.label, keywords, status: row.status, version: intOrZero(row.version), approved_version: row.approved_version == null ? null : intOrZero(row.approved_version), active_rule_count: activeRules.length, active_rules: activeRules.map((r) => ({ id: r.id, name: r.name })), updated_by: row.updated_by || "", updated_at: row.updated_at, next_states: TAXONOMY_TRANSITIONS[row.status] || [] };
  });
}

async function handleTaxonomyLifecycle(env, request, payload, action, ip) {
  await ensureTaxonomySeed(env);
  if (action === "taxonomy/history" && request.method === "GET") {
    const url = new URL(request.url);
    const key = String(url.searchParams.get("item_key") || "").trim();
    if (!key) return json({ ok: false, code: "INVALID_INPUT", field: "item_key", message: "item_key is required." }, 400);
    const rows = (await env.DB.prepare("SELECT id, item_key, version, status, action, actor, note, created_at, snapshot_json FROM taxonomy_revisions WHERE item_key = ? ORDER BY version DESC, id DESC LIMIT 50").bind(key).all()).results || [];
    return json({ ok: true, item_key: key, revisions: rows.map((row) => { let snapshot = {}; try { snapshot = JSON.parse(row.snapshot_json || "{}"); } catch (err) { snapshot = {}; } return { id: row.id, version: row.version, status: row.status, action: row.action, actor: row.actor, note: row.note, created_at: row.created_at, snapshot }; }) });
  }
  if (action === "taxonomy/transition" && request.method === "POST") {
    const key = String(payload.item_key || "").trim();
    const nextStatus = String(payload.status || "").trim().toLowerCase();
    const note = String(payload.note || "").trim().slice(0, 300);
    const row = await env.DB.prepare("SELECT * FROM taxonomy_items WHERE item_key = ?").bind(key).first();
    if (!row) return json({ ok: false, code: "NOT_FOUND", message: "Taxonomy item not found." }, 404);
    if (!TAXONOMY_STATUSES.includes(nextStatus)) return json({ ok: false, code: "INVALID_INPUT", field: "status", message: "Unknown taxonomy status." }, 400);
    const allowed = TAXONOMY_TRANSITIONS[row.status] || [];
    if (!allowed.includes(nextStatus)) return json({ ok: false, code: "INVALID_TRANSITION", message: "Cannot move from " + row.status + " to " + nextStatus + ". Allowed: " + (allowed.join(", ") || "none") + "." }, 409);
    if (nextStatus === "active") {
      const preview = await taxonomyImpact(env, row);
      if (preview.blocking.length) return json({ ok: false, code: "IMPACT_BLOCKED", message: "Activation is blocked by the impact preview.", impact: preview }, 409);
    }
    let keywords = [];
    try { keywords = safeList(JSON.parse(row.keywords_json || "[]")); } catch (err) { keywords = []; }
    const version = intOrZero(row.version) + 1;
    const approvedVersion = nextStatus === "active" ? version : row.approved_version;
    const now = nowIso();
    await env.DB.prepare("UPDATE taxonomy_items SET status = ?, version = ?, approved_version = ?, updated_by = ?, updated_at = ? WHERE item_key = ?").bind(nextStatus, version, approvedVersion, "admin:" + ip, now, key).run();
    const snapshot = { item_key: key, label: row.label, keywords, status: nextStatus, version, approved_version: approvedVersion };
    await env.DB.prepare("INSERT INTO taxonomy_revisions (item_key, version, status, snapshot_json, action, actor, note, created_at) VALUES (?, ?, ?, ?, 'transition', ?, ?, ?)").bind(key, version, nextStatus, JSON.stringify(snapshot), "admin:" + ip, note, now).run();
    await logAdminEvent(env, "admin_taxonomy_transition", key + ": " + row.status + " -> " + nextStatus, "taxonomy/transition", { item_key: key, from: row.status, to: nextStatus, version, result: "ok" }, null, "admin:" + ip);
    return json({ ok: true, item_key: key, from: row.status, to: nextStatus, version, impact: await taxonomyImpact(env, { ...row, status: nextStatus }) });
  }
  if (action === "taxonomy/impact" && request.method === "GET") {
    const url = new URL(request.url);
    const key = String(url.searchParams.get("item_key") || "").trim();
    const row = await env.DB.prepare("SELECT * FROM taxonomy_items WHERE item_key = ?").bind(key).first();
    if (!row) return json({ ok: false, code: "NOT_FOUND", message: "Taxonomy item not found." }, 404);
    return json({ ok: true, item_key: key, impact: await taxonomyImpact(env, row) });
  }
  if (action === "taxonomy/rollback" && request.method === "POST") {
    const revisionId = intOrZero(payload.revision_id);
    const revision = await env.DB.prepare("SELECT * FROM taxonomy_revisions WHERE id = ?").bind(revisionId).first();
    if (!revision) return json({ ok: false, code: "NOT_FOUND", message: "Revision not found." }, 404);
    const row = await env.DB.prepare("SELECT * FROM taxonomy_items WHERE item_key = ?").bind(revision.item_key).first();
    if (!row) return json({ ok: false, code: "NOT_FOUND", message: "Taxonomy item not found." }, 404);
    let snapshot = {};
    try { snapshot = JSON.parse(revision.snapshot_json || "{}"); } catch (err) { snapshot = {}; }
    const version = intOrZero(row.version) + 1;
    const now = nowIso();
    await env.DB.prepare("UPDATE taxonomy_items SET label = ?, keywords_json = ?, status = ?, version = ?, approved_version = ?, updated_by = ?, updated_at = ? WHERE item_key = ?").bind(String(snapshot.label || row.label), JSON.stringify(safeList(snapshot.keywords)), String(snapshot.status || "draft"), version, snapshot.approved_version == null ? row.approved_version : intOrZero(snapshot.approved_version), "admin:" + ip, now, revision.item_key).run();
    const restored = { item_key: revision.item_key, label: snapshot.label || row.label, keywords: safeList(snapshot.keywords), status: snapshot.status || "draft", version, approved_version: snapshot.approved_version == null ? row.approved_version : intOrZero(snapshot.approved_version), restored_from: revision.version };
    await env.DB.prepare("INSERT INTO taxonomy_revisions (item_key, version, status, snapshot_json, action, actor, note, created_at) VALUES (?, ?, ?, ?, 'rollback', ?, ?, ?)").bind(revision.item_key, version, restored.status, JSON.stringify(restored), "admin:" + ip, String(payload.note || "").slice(0, 300), now).run();
    await logAdminEvent(env, "admin_taxonomy_rollback", revision.item_key + " restored from v" + revision.version, "taxonomy/rollback", { item_key: revision.item_key, from_revision: revision.version, version, result: "ok" }, null, "admin:" + ip);
    return json({ ok: true, item_key: revision.item_key, version, restored_from: revision.version });
  }
  return null;
}

async function taxonomyImpact(env, row) {
  const keywords = safeList(JSON.parse((row && row.keywords_json) || "[]"));
  const activeRules = AUDIT_RULE_REGISTRY.filter((r) => r.niche === (row && row.item_key));
  const blocking = [];
  if (!String((row && row.label) || "").trim()) blocking.push("A label is required before activation.");
  if (!activeRules.length) blocking.push("No audit rules are linked to this taxonomy item, so activating it would publish an empty industry.");
  let matchingLeads = 0;
  try {
    const sample = keywords.slice(0, 5).map((k) => "%" + String(k).toLowerCase() + "%");
    if (sample.length) {
      const clause = sample.map(() => "LOWER(COALESCE(niche,'')) LIKE ?").join(" OR ");
      const result = await env.DB.prepare("SELECT COUNT(*) AS total FROM leads WHERE " + clause).bind(...sample).first();
      matchingLeads = intOrZero(result && result.total);
    }
  } catch (err) {}
  return { item_key: row && row.item_key, current_status: row && row.status, linked_rules: activeRules.length, keywords: keywords.length, matching_saved_leads: matchingLeads, blocking, note: "Impact preview is read-only. It counts linked audit rules, keywords and saved leads that mention a keyword. No lead is changed by a status transition." };
}

async function handleAdmin(env, request, action) {
  const url = new URL(request.url);
  const ip = String(request.headers.get("cf-connecting-ip") || "unknown");
  const activeLock = adminLockouts.get(ip);
  if (activeLock && activeLock.blockedUntil && activeLock.blockedUntil > Date.now()) {
    return json({
      ok: false,
      code: "ADMIN_LOCKED",
      error: "too many failed admin attempts",
      retry_after: Math.ceil((activeLock.blockedUntil - Date.now()) / 1000),
    }, 429);
  }
  const denied = await adminGuard(env, request);
  if (denied) {
    // Only a supplied credential that fails counts toward the lockout. A plain
    // signed-out page load is a normal 401 and must not lock anyone out.
    const hasCredential = Boolean(String(request.headers.get("x-admin-secret") || "").trim() || cookieValue(request, "rs_admin_session"));
    if (hasCredential && denied === "admin secret rejected") await recordAdminFailure(env, ip, action);
    const code = !hasCredential ? "SESSION_MISSING" : denied === "admin session is locked" ? "ADMIN_SESSION_LOCKED" : "ADMIN_SECRET_REJECTED";
    return json({ ok: false, code, error: denied }, 403);
  }
  if (adminLockouts.has(ip)) adminLockouts.delete(ip);
  const cfg = await runtimeConfig(env);
  let payload = {};
  if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method)) {
    try {
      payload = await request.json();
    } catch (err) {
      payload = {};
    }
  }
  const param = (key) => String(payload && payload[key] != null ? payload[key] : (url.searchParams.get(key) || "")).trim();
  if (["taxonomy/history", "taxonomy/transition", "taxonomy/impact", "taxonomy/rollback"].includes(action)) {
    const handled = await handleTaxonomyLifecycle(env, request, payload, action, ip);
    if (handled) return handled;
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
    let jobCounts = [];
    let failedJobs = [];
    try {
      const jobRows = await env.DB.prepare("SELECT status, COUNT(*) AS total FROM jobs GROUP BY status").all();
      jobCounts = jobRows.results || [];
      const failedRows = await env.DB.prepare("SELECT id, job_type, status, payload_json, result_json, created_at, updated_at FROM jobs WHERE status = 'failed' ORDER BY id DESC LIMIT 5").all();
      failedJobs = (failedRows.results || []).map((row) => {
        let result = {}; let jobPayload = {};
        try { result = JSON.parse(row.result_json || "{}") || {}; } catch (err) { result = {}; }
        try { jobPayload = JSON.parse(row.payload_json || "{}") || {}; } catch (err) { jobPayload = {}; }
        return { id: row.id, job_type: row.job_type, status: row.status, query: jobPayload.query || "", error_summary: result.error_summary || "", provider_attempts: result.provider_attempts || [], created_at: row.created_at, updated_at: row.updated_at };
      });
    } catch (err) { jobCounts = []; failedJobs = []; }
    return json({
      ok: true,
      users: intOrZero(stats[0].results[0] && stats[0].results[0].total),
      plans: stats[1].results || [],
      leads: intOrZero(stats[2].results[0] && stats[2].results[0].total),
      pending_payments: intOrZero(stats[3].results[0] && stats[3].results[0].total),
      devices: intOrZero(stats[4].results[0] && stats[4].results[0].total),
      packs: intOrZero(stats[5].results[0] && stats[5].results[0].total),
      queue: pending.results || [],
      jobs: jobCounts,
      failed_jobs: failedJobs,
      providers: providerPublicView(env),
      rules_version: AUDIT_RULES_VERSION,
    });
  }
  if (action === "jobs" && request.method === "GET") {
    const limit = Math.max(1, Math.min(100, intOrZero(url.searchParams.get("limit")) || 50));
    const statusFilter = String(url.searchParams.get("status") || "").trim().toLowerCase();
    const userId = intOrZero(url.searchParams.get("user_id"));
    const clauses = ["1 = 1"];
    const binds = [];
    if (statusFilter) { clauses.push("status = ?"); binds.push(statusFilter); }
    if (userId) { clauses.push("user_id = ?"); binds.push(userId); }
    const rows = await env.DB.prepare("SELECT id, user_id, branch_id, job_type, status, payload_json, result_json, created_at, updated_at FROM jobs WHERE " + clauses.join(" AND ") + " ORDER BY id DESC LIMIT ?").bind(...binds, limit + 1).all();
    const all = rows.results || [];
    const jobs = all.slice(0, limit).map((row) => {
      let payload = {}; let result = {};
      try { payload = JSON.parse(row.payload_json || "{}") || {}; } catch (err) { payload = {}; }
      try { result = JSON.parse(row.result_json || "{}") || {}; } catch (err) { result = {}; }
      return {
        id: row.id, user_id: row.user_id, branch_id: row.branch_id, job_type: row.job_type, status: row.status,
        query: payload.query || "", location: payload.location || "", category: payload.category || "", country: payload.country || "", mode: payload.mode || "",
        provider_used: result.provider_used || null, provider_attempts: result.provider_attempts || [], counts: result.counts || null,
        plan_version: payload.plan_version || null, target_summary: result.target_summary || payload.target_summary || null,
        partitions: Array.isArray(result.partitions) ? result.partitions.map((p) => ({ partition_id: p.partition_id, query: p.query, state: p.state, found: p.found, candidates: p.candidates, error: p.error || "" })) : [],
        error_summary: result.error_summary || "", created_at: row.created_at, updated_at: row.updated_at,
      };
    });
    return json({ ok: true, jobs, has_more: all.length > limit });
  }
  if (action === "jobs/detail" && request.method === "GET") {
    const id = intOrZero(param("id"));
    if (!id) return json({ ok: false, code: "INVALID_INPUT", error: "id is required" }, 400);
    const row = await env.DB.prepare("SELECT * FROM jobs WHERE id = ?").bind(id).first();
    if (!row) return json({ ok: false, code: "NOT_FOUND", error: "job not found" }, 404);
    let payload = {}; let result = {};
    try { payload = JSON.parse(row.payload_json || "{}") || {}; } catch (err) { payload = {}; }
    try { result = JSON.parse(row.result_json || "{}") || {}; } catch (err) { result = {}; }
    const candidates = Array.isArray(result.candidates) ? result.candidates.map((c) => ({ business_name: c.business_name, website: c.website, phone: c.phone, audit_status: c.audit_status, friction_score: c.friction_score, defect_codes: c.defect_codes || [], source_provider: c.source_provider || "" })) : [];
    return json({ ok: true, job: { id: row.id, user_id: row.user_id, branch_id: row.branch_id, job_type: row.job_type, status: row.status, payload, provider_used: result.provider_used || null, provider_attempts: result.provider_attempts || [], counts: result.counts || null, partitions: result.partitions || [], target_summary: result.target_summary || payload.target_summary || null, warnings: result.warnings || [], error_summary: result.error_summary || "", candidates, created_at: row.created_at, updated_at: row.updated_at } });
  }
  if (action === "rules" && request.method === "GET") {
    return json({
      ok: true,
      version: AUDIT_RULES_VERSION,
      industries: Object.entries(INDUSTRY_LABELS).map(([id, label]) => ({ id, label })),
      rules: AUDIT_RULE_REGISTRY.map((rule) => ({
        ...rule,
        version: AUDIT_RULES_VERSION,
        applies_to: rule.family === "niche" ? (INDUSTRY_LABELS[rule.niche] || rule.niche) : "all websites",
        evidence_required: rule.evidence,
        status: "active",
      })),
      editable: false,
      edit_mode: "read_only_fallback",
      assessment: {
        status: "fallback_permitted_by_vt_6_9",
        containment: "Rule definitions are executable audit logic shipped in the Worker bundle. A safe database-backed editor needs a validated rule DSL, test sandbox, staged rollout and rollback for every rule, which cannot be completed safely in the remaining Phase 1 window.",
        fallback_delivered: ["Read-only rule registry with rule cards", "Search and family filters", "Evidence, remediation and confidence shown per rule", "Version stamp on every rule", "Taxonomy lifecycle handles safe category state without editing executable rules"],
        limitation: "Owners cannot edit, enable, disable or add audit rules from HQ in Phase 1. Rule changes need a reviewed code change and deploy.",
        next_step: "Rule editing remains a documented limitation. It is not relabelled as Phase 1.1 expansion; the fallback in Part 6.9 is used.",
      },
      lifecycle: { editable: false, states: ["active"], note: "Read-only fallback permitted by Part 6.9. Rule changes ship with a version bump and regression tests." },
      note: "Rules are versioned in code so every deployment uses the same audit definition. Read-only HQ view is the documented Part 6.9 fallback; editing rules from HQ is not enabled in this build.",
    });
  }
  if (action === "diagnostics" && request.method === "GET") {
    const effective = await runtimeConfig(env);
    let jobCounts = [];
    let latestFailure = null;
    let userCount = 0;
    let leadCount = 0;
    try {
      jobCounts = (await env.DB.prepare("SELECT status, COUNT(*) AS total FROM jobs GROUP BY status").all()).results || [];
      latestFailure = await env.DB.prepare("SELECT id, payload_json, result_json, updated_at FROM jobs WHERE status = 'failed' ORDER BY id DESC LIMIT 1").first();
      const u = await env.DB.prepare("SELECT COUNT(*) AS total FROM users").first();
      const l = await env.DB.prepare("SELECT COUNT(*) AS total FROM leads").first();
      userCount = intOrZero(u && u.total);
      leadCount = intOrZero(l && l.total);
    } catch (err) {}
    let failureSummary = null;
    if (latestFailure) {
      let result = {}; let payload = {};
      try { result = JSON.parse(latestFailure.result_json || "{}") || {}; } catch (err) { result = {}; }
      try { payload = JSON.parse(latestFailure.payload_json || "{}") || {}; } catch (err) { payload = {}; }
      failureSummary = { id: latestFailure.id, query: payload.query || "", error_summary: result.error_summary || "", provider_attempts: result.provider_attempts || [], updated_at: latestFailure.updated_at };
    }
    return json({
      ok: true,
      version: String(env.LATEST_VERSION || ""),
      runtime: {
        maintenance_mode: effective.MAINTENANCE_MODE,
        public_signup_enabled: effective.PUBLIC_SIGNUP_ENABLED,
        payments_enabled: effective.PAYMENTS_ENABLED,
        email_auth_enabled: Boolean(effective.EMAIL_AUTH_ENABLED),
        hunt_owner_agency_enabled: huntOwnerAgencyEnabled(env, effective),
      },
      secrets_present: {
        session_secret: Boolean(cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET)),
        admin_secret: Boolean(String(env.ADMIN_SECRET || "").trim()),
        resend: Boolean(String(env.RESEND_API_KEY || "").trim()),
        brevo: Boolean(String(env.BREVO_API_KEY || "").trim()),
        serper: Boolean(String(env.SERPER_API_KEY || "").trim()),
        serpapi: Boolean(String(env.SERPAPI_KEY || env.SERPAPI_API_KEY || "").trim()),
      },
      providers: providerPublicView(env),
      rules_version: AUDIT_RULES_VERSION,
      users: userCount,
      leads: leadCount,
      jobs: jobCounts,
      latest_failure: failureSummary,
      checks: diagnosticChecks(env, effective),
      note: "Secret values are never returned. Only presence is shown. 'configured' means a value exists; 'verified' means this request exercised it and it answered.",
    });
  }
  if (action === "reports" && request.method === "GET") {
    const out = { ok: true, generated_at: nowIso() };
    try {
      out.plans = (await env.DB.prepare("SELECT plan, COUNT(*) AS total FROM users GROUP BY plan").all()).results || [];
      out.accounts = (await env.DB.prepare("SELECT status, COUNT(*) AS total FROM users GROUP BY status").all()).results || [];
      out.leads_by_band = (await env.DB.prepare("SELECT CASE WHEN friction_score >= 70 THEN 'critical' WHEN friction_score >= 40 THEN 'amber' ELSE 'green' END AS band, COUNT(*) AS total FROM leads GROUP BY band").all()).results || [];
      out.jobs = (await env.DB.prepare("SELECT status, COUNT(*) AS total FROM jobs GROUP BY status").all()).results || [];
      out.payments = (await env.DB.prepare("SELECT status, COUNT(*) AS total FROM payments GROUP BY status").all()).results || [];
      out.upgrade_requests = (await env.DB.prepare("SELECT status, COUNT(*) AS total FROM upgrade_requests GROUP BY status").all()).results || [];
      out.provider_usage = (await env.DB.prepare("SELECT COALESCE(json_extract(result_json, '$.provider_used'), 'none') AS provider, COUNT(*) AS total FROM jobs WHERE job_type = 'discovery' GROUP BY provider").all()).results || [];
    } catch (err) {
      out.note = "Some report tables are not available in this database yet.";
    }
    out.note = "Counts come from the database. They are not revenue estimates or growth forecasts.";
    return json(out);
  }
  if (action === "features" && request.method === "GET") {
    const rollout = await readFeatureRollout(env);
    return json({ ok: true, features: FEATURE_CATALOG.map((f) => ({ key: f.key, label: f.label, description: f.description })), rollout, states: FEATURE_STATES, labels: FEATURE_STATE_LABELS });
  }
  if (action === "features/update" && request.method === "POST") {
    const incoming = payload && payload.features && typeof payload.features === "object" && !Array.isArray(payload.features) ? payload.features : payload;
    if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return json({ ok: false, code: "INVALID_INPUT", error: "features object is required" }, 400);
    const current = await readFeatureRollout(env);
    const next = JSON.parse(JSON.stringify(current));
    const changed = [];
    for (const f of FEATURE_CATALOG) {
      const entry = incoming[f.key];
      if (!entry || typeof entry !== "object") continue;
      for (const planKey of ["FREE", "PRO", "AGENCY"]) {
        if (!Object.prototype.hasOwnProperty.call(entry, planKey)) continue;
        if (!FEATURE_STATES.includes(entry[planKey])) {
          return json({ ok: false, code: "INVALID_INPUT", error: f.key + "." + planKey + " must be live, hold, later or off" }, 400);
        }
        next[f.key][planKey] = entry[planKey];
        changed.push(f.key + "." + planKey);
      }
    }
    if (!changed.length) return json({ ok: false, code: "INVALID_INPUT", error: "no feature states supplied" }, 400);
    await env.DB.prepare(
      "INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
    ).bind(FEATURE_ROLLOUT_KEY, JSON.stringify(next), nowIso()).run();
    featureRolloutCache = { db: null, at: 0, value: null };
    await logAdminEvent(env, "admin_features", "updated feature rollout", "features/update", { changed }, null, "admin:" + ip);
    return json({ ok: true, rollout: next, changed });
  }
  if (action === "config") {
    if (request.method === "GET") {
      const overrides = await readRuntimeOverrides(env);
      const effective = await runtimeConfig(env);
      const schema = RUNTIME_ALL_KEYS.map((key) => {
        const meta = RUNTIME_KEY_META[key] || {};
        const type = RUNTIME_BOOL_KEYS.includes(key) ? "boolean" : RUNTIME_INT_KEYS.includes(key) ? "integer" : "string";
        return {
          key,
          type,
          default: RUNTIME_DEFAULTS[key],
          allowed: type === "boolean" ? [true, false] : type === "integer" ? RUNTIME_INT_LIMITS[key] : "string up to 500 characters",
          category: meta.category || "Other",
          label: meta.label || key,
          description: meta.label || key,
          requires_redeploy: Boolean(meta.requires_redeploy),
          safe_in_staging: meta.safe_in_staging !== false,
          owner_approval: Boolean(meta.owner_approval),
        };
      });
      return json({
        ok: true, overrides, config: effective, schema,
        note: "Runtime settings apply on the next request after save. Deployment secrets and environment variables are not editable here and require redeploy or a secret update.",
      });
    }
    if (request.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);
    const incoming = payload && payload.config && typeof payload.config === "object" && !Array.isArray(payload.config) ? payload.config : payload;
    if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
      return json({ ok: false, code: "INVALID_INPUT", error: "config object is required" }, 400);
    }
    const current = await readRuntimeOverrides(env);
    const next = { ...current };
    const changed = [];
    for (const [key, raw] of Object.entries(incoming)) {
      if (!Object.prototype.hasOwnProperty.call(RUNTIME_DEFAULTS, key)) {
        return json({ ok: false, code: "INVALID_INPUT", error: "unknown config key: " + key }, 400);
      }
      const coerced = coerceRuntimeValue(key, raw);
      if (!coerced.ok) {
        if (coerced.reason === "range" && RUNTIME_INT_LIMITS[key]) {
          return json({ ok: false, code: "INVALID_INPUT", error: "invalid value for " + key + ": must be from " + RUNTIME_INT_LIMITS[key][0] + " to " + RUNTIME_INT_LIMITS[key][1] }, 400);
        }
        return json({ ok: false, code: "INVALID_INPUT", error: "invalid value type for " + key }, 400);
      }
      next[key] = coerced.value;
      changed.push(key);
    }
    if (!changed.length) {
      return json({ ok: false, code: "INVALID_INPUT", error: "no config keys supplied" }, 400);
    }
    await env.DB.prepare(
      "INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
    ).bind(RUNTIME_KEY, JSON.stringify(next), nowIso()).run();
    invalidateRuntimeConfig(env.DB);
    const effective = await runtimeConfig(env);
    await logAdminEvent(env, "admin_config", "updated runtime config", "config.update", { keys: changed }, null, "admin:" + ip);
    return json({ ok: true, overrides: next, config: effective, changed });
  }
  if (action === "users" && request.method === "GET") {
    const cursor = intOrZero(url.searchParams.get("cursor"));
    const limit = Math.max(1, Math.min(100, intOrZero(url.searchParams.get("limit")) || 30));
    const q = String(url.searchParams.get("q") || "").trim();
    const planFilter = String(url.searchParams.get("plan") || "").trim().toUpperCase();
    const statusFilter = String(url.searchParams.get("status") || "").trim().toLowerCase();
    const clauses = ["1 = 1"];
    const binds = [];
    if (cursor > 0) {
      clauses.push("u.id < ?");
      binds.push(cursor);
    }
    if (q) {
      clauses.push("(u.email LIKE ? OR u.license_key LIKE ?)");
      binds.push("%" + q + "%", "%" + q + "%");
    }
    if (planFilter) {
      if (!PLANS.includes(planFilter)) return json({ ok: false, code: "INVALID_INPUT", error: "invalid plan filter" }, 400);
      clauses.push("u.plan = ?");
      binds.push(planFilter);
    }
    if (statusFilter) {
      if (!["active", "hold", "suspended"].includes(statusFilter)) {
        return json({ ok: false, code: "INVALID_INPUT", error: "invalid status filter" }, 400);
      }
      clauses.push("u.status = ?");
      binds.push(statusFilter);
    }
    const rows = await env.DB.prepare(
      "SELECT u.*, (SELECT COUNT(*) FROM leads l WHERE l.user_id = u.id) AS leads_count, " +
        "(SELECT COUNT(*) FROM devices d WHERE d.user_id = u.id AND d.revoked_at IS NULL) AS devices_count " +
        "FROM users u WHERE " + clauses.join(" AND ") + " ORDER BY u.id DESC LIMIT ?"
    ).bind(...binds, limit + 1).all();
    const all = rows.results || [];
    const hasMore = all.length > limit;
    const users = all.slice(0, limit);
    return json({
      ok: true,
      users,
      next_cursor: hasMore && users.length ? users[users.length - 1].id : null,
      has_more: hasMore,
    });
  }
  if (action === "users/detail") {
    const id = intOrZero(param("id"));
    const email = param("email").toLowerCase();
    let user = null;
    if (id) user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
    else if (email) user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
    if (!user) return json({ ok: false, code: "NOT_FOUND", error: "user not found" }, 404);
    const devices = (await env.DB.prepare("SELECT * FROM devices WHERE user_id = ? AND revoked_at IS NULL ORDER BY last_seen_at DESC").bind(user.id).all()).results || [];
    const upgradeRequests = (await env.DB.prepare("SELECT * FROM upgrade_requests WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 20").bind(user.id).all()).results || [];
    const payments = (await env.DB.prepare("SELECT * FROM payments WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 20").bind(user.id).all()).results || [];
    const refCount = await env.DB.prepare("SELECT COUNT(*) AS total FROM referrals WHERE referrer_user_id = ?").bind(user.id).first();
    return json({
      ok: true,
      user,
      devices,
      upgrade_requests: upgradeRequests,
      payments,
      referrals_count: intOrZero(refCount && refCount.total),
    });
  }
  if (action === "users/update" && request.method === "POST") {
    const targetId = intOrZero(payload.id);
    const targetEmail = String(payload.email || "").trim().toLowerCase();
    let target = null;
    if (targetId) target = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(targetId).first();
    else if (targetEmail) target = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(targetEmail).first();
    if (!target) return json({ ok: false, code: "NOT_FOUND", error: "user not found" }, 404);
    const updates = [];
    const values = [];
    const changed = [];
    const setCol = (col, value) => { updates.push(col + " = ?"); values.push(value); changed.push(col); };
    const has = (key) => Object.prototype.hasOwnProperty.call(payload, key);
    if (has("plan")) {
      const value = String(payload.plan || "").trim().toUpperCase();
      if (!PLANS.includes(value)) return json({ ok: false, code: "INVALID_INPUT", error: "plan must be FREE, PRO, AGENCY or OWNER" }, 400);
      setCol("plan", value);
      updates.push("trial_ends_at = NULL");
      changed.push("trial_ends_at");
    }
    if (has("role")) {
      const value = String(payload.role || "").trim().slice(0, 40);
      if (!value) return json({ ok: false, code: "INVALID_INPUT", error: "role cannot be empty" }, 400);
      setCol("role", value);
    }
    if (has("status")) {
      const value = String(payload.status || "").trim().toLowerCase();
      if (!["active", "hold", "suspended"].includes(value)) {
        return json({ ok: false, code: "INVALID_INPUT", error: "status must be active, hold or suspended" }, 400);
      }
      setCol("status", value);
      if (value === "suspended") {
        updates.push("disabled = 1");
        updates.push("token_version = token_version + 1");
        changed.push("disabled", "token_version");
      } else {
        updates.push("disabled = 0");
        changed.push("disabled");
      }
    }
    if (has("max_devices")) {
      const value = intOrZero(payload.max_devices);
      if (!Number.isFinite(Number(payload.max_devices)) || value < 1 || value > 50) {
        return json({ ok: false, code: "INVALID_INPUT", error: "max_devices must be between 1 and 50" }, 400);
      }
      setCol("max_devices", value);
    }
    for (const key of ["custom_daily_limit", "custom_monthly_limit", "custom_god_limit"]) {
      if (!has(key)) continue;
      const value = nullableInt(payload[key]);
      if (value === undefined) return json({ ok: false, code: "INVALID_INPUT", error: key + " must be an integer or null" }, 400);
      setCol(key, value);
    }
    if (has("bonus_unlocks")) {
      const value = nullableInt(payload.bonus_unlocks);
      if (value === undefined || value === null || value < 0) return json({ ok: false, code: "INVALID_INPUT", error: "bonus_unlocks must be a non-negative integer" }, 400);
      setCol("bonus_unlocks", value);
    }
    if (has("god_bonus")) {
      const value = nullableInt(payload.god_bonus);
      if (value === undefined || value === null || value < 0) return json({ ok: false, code: "INVALID_INPUT", error: "god_bonus must be a non-negative integer" }, 400);
      setCol("god_bonus", value);
    }
    if (has("payout_hold")) {
      const value = intOrZero(payload.payout_hold);
      if (![0, 1].includes(value)) return json({ ok: false, code: "INVALID_INPUT", error: "payout_hold must be 0 or 1" }, 400);
      setCol("payout_hold", value);
    }
    if (has("commission_pct")) {
      const raw = payload.commission_pct;
      if (raw === null || raw === "") setCol("commission_pct", null);
      else {
        const value = Number(raw);
        if (!Number.isFinite(value)) return json({ ok: false, code: "INVALID_INPUT", error: "commission_pct must be a number or null" }, 400);
        setCol("commission_pct", value);
      }
    }
    if (has("feature_overrides")) {
      const incoming = payload.feature_overrides;
      if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
        return json({ ok: false, code: "INVALID_INPUT", error: "feature_overrides must be an object" }, 400);
      }
      const next = { ...featureOverridesFor(target) };
      for (const [key, value] of Object.entries(incoming)) {
        if (!FEATURE_OVERRIDE_KEYS.includes(key)) {
          return json({ ok: false, code: "INVALID_INPUT", error: "unknown feature override: " + key }, 400);
        }
        if (value === null) {
          delete next[key];
          continue;
        }
        if (typeof value !== "boolean") {
          return json({ ok: false, code: "INVALID_INPUT", error: "feature override " + key + " must be boolean or null" }, 400);
        }
        next[key] = value;
      }
      setCol("feature_overrides_json", JSON.stringify(next));
    }
    if (has("admin_notes")) setCol("admin_notes", String(payload.admin_notes == null ? "" : payload.admin_notes).slice(0, 2000));
    if (!updates.length) return json({ ok: false, code: "INVALID_INPUT", error: "no user fields supplied" }, 400);
    await env.DB.prepare("UPDATE users SET " + updates.join(", ") + " WHERE id = ?").bind(...values, target.id).run();
    const updated = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(target.id).first();
    await logAdminEvent(env, "admin_users_update", "updated " + target.email, "users/update", { changed, fields: changed }, target.id, "admin:" + ip);
    return json({ ok: true, user: updated, changed, email: updated.email, status: updated.status });
  }
  if (action === "users/unsuspend" && request.method === "POST") {
    const targetId = intOrZero(payload.id);
    const targetEmail = param("email").toLowerCase();
    let target = null;
    if (targetId) target = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(targetId).first();
    else if (targetEmail) target = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(targetEmail).first();
    if (!target) return json({ ok: false, code: "NOT_FOUND", error: "user not found" }, 404);
    await env.DB.prepare("UPDATE users SET status = 'active', disabled = 0 WHERE id = ?").bind(target.id).run();
    await logAdminEvent(env, "admin_users_unsuspend", "unsuspended " + target.email, "users/unsuspend", {}, target.id, "admin:" + ip);
    return json({ ok: true, email: target.email, status: "active" });
  }
  if (action === "branches/update" && request.method === "POST") {
    const branchId = intOrZero(payload.branch_id);
    const branch = branchId ? await env.DB.prepare("SELECT * FROM branches WHERE id = ?").bind(branchId).first() : null;
    if (!branch) return json({ ok: false, code: "NOT_FOUND", error: "branch not found" }, 404);
    const updates = [];
    const values = [];
    const changed = [];
    const setCol = (col, value) => { updates.push(col + " = ?"); values.push(value); changed.push(col); };
    if (Object.prototype.hasOwnProperty.call(payload, "status")) {
      const value = String(payload.status || "").trim().toLowerCase();
      if (!["active", "paused", "suspended"].includes(value)) {
        return json({ ok: false, code: "INVALID_INPUT", error: "status must be active, paused or suspended" }, 400);
      }
      setCol("status", value);
    }
    if (Object.prototype.hasOwnProperty.call(payload, "commission_split_pct")) {
      const value = Number(payload.commission_split_pct);
      if (!Number.isFinite(value)) return json({ ok: false, code: "INVALID_INPUT", error: "commission_split_pct must be a number" }, 400);
      setCol("commission_split_pct", Math.max(0, Math.min(100, value)));
    }
    if (Object.prototype.hasOwnProperty.call(payload, "monthly_lead_cap")) {
      const value = intOrZero(payload.monthly_lead_cap);
      if (!Number.isFinite(Number(payload.monthly_lead_cap)) || value < 0) {
        return json({ ok: false, code: "INVALID_INPUT", error: "monthly_lead_cap must be a non-negative integer" }, 400);
      }
      setCol("monthly_lead_cap", value);
    }
    if (Object.prototype.hasOwnProperty.call(payload, "branding_name")) setCol("branding_name", String(payload.branding_name == null ? "" : payload.branding_name).slice(0, 80));
    if (Object.prototype.hasOwnProperty.call(payload, "booking_url")) setCol("booking_url", String(payload.booking_url == null ? "" : payload.booking_url).slice(0, 300));
    if (!updates.length) return json({ ok: false, code: "INVALID_INPUT", error: "no branch fields supplied" }, 400);
    await env.DB.prepare("UPDATE branches SET " + updates.join(", ") + " WHERE id = ?").bind(...values, branch.id).run();
    const updated = await env.DB.prepare("SELECT * FROM branches WHERE id = ?").bind(branch.id).first();
    await logAdminEvent(env, "admin_branches_update", "updated branch " + branch.id, "branches/update", { branch_id: branch.id, changed }, null, "admin:" + ip);
    return json({ ok: true, branch: updated, changed });
  }
  if (action === "events" && request.method === "GET") {
    const cursor = intOrZero(url.searchParams.get("cursor"));
    const limit = Math.max(1, Math.min(200, intOrZero(url.searchParams.get("limit")) || 50));
    const kind = String(url.searchParams.get("kind") || "").trim();
    const clauses = ["1 = 1"];
    const binds = [];
    if (cursor > 0) {
      clauses.push("id < ?");
      binds.push(cursor);
    }
    if (kind) {
      clauses.push("kind = ?");
      binds.push(kind);
    }
    const rows = await env.DB.prepare(
      "SELECT id, user_id, kind, detail, actor, action, meta_json, created_at FROM events WHERE " +
        clauses.join(" AND ") + " ORDER BY id DESC LIMIT ?"
    ).bind(...binds, limit + 1).all();
    const all = rows.results || [];
    const hasMore = all.length > limit;
    const events = all.slice(0, limit);
    return json({
      ok: true,
      events,
      next_cursor: hasMore && events.length ? events[events.length - 1].id : null,
      has_more: hasMore,
    });
  }
  if (action === "packs" && request.method === "GET") {
    const rows = await env.DB.prepare(
      "SELECT slug, name, currency, dial_code, pack_json, updated_at, COALESCE(status,'active') AS status, archived_at, archived_by, archive_reason FROM country_packs ORDER BY slug"
    ).all();
    const packs = (rows.results || []).map((row) => {
      let zones = [];
      let doc = {};
      try { doc = JSON.parse(row.pack_json || "{}") || {}; zones = safeList(doc.zones); } catch (err) { doc = {}; zones = []; }
      return {
        slug: row.slug,
        name: row.name || "",
        currency: row.currency || "",
        dial_code: row.dial_code || "",
        zone_count: zones.length,
        zones_count: zones.length,
        iso: discoveryPackCountry(doc),
        coverage_state: zones.length ? (safeList(doc.zones).every((z) => parseCoordPair(z && z.coords)) ? "geography_imported" : "geography_partial") : "registry_only",
        provenance: packProvenanceView(doc, row).provenance,
        coverage: packProvenanceView(doc, row).coverage,
        validation: packProvenanceView(doc, row).validation,
        updated_at: row.updated_at || "",
        status: row.status || "active",
        archived_at: row.archived_at || "",
        archived_by: row.archived_by || "",
        archive_reason: row.archive_reason || "",
      };
    });
    return json({
      ok: true,
      packs,
      active: packs.filter((p) => p.status === "active").length,
      drafts: packs.filter((p) => p.status === "draft").length,
      archived: packs.filter((p) => p.status === "archived").length,
      note: "Uploaded packs stay in draft and are not served to workspaces until an owner activates them. Coverage states describe stored zone data only, not provider testing or QA.",
    });
  }
  if (action === "packs/impact" && request.method === "GET") {
    const slug = String(param("slug") || "").trim();
    if (!slug) return json({ ok: false, code: "INVALID_INPUT", error: "slug is required" }, 400);
    const pack = await env.DB.prepare("SELECT slug, name, COALESCE(status,'active') AS status FROM country_packs WHERE slug = ?").bind(slug).first();
    if (!pack) return json({ ok: false, code: "NOT_FOUND", error: "pack not found" }, 404);
    const users = (await env.DB.prepare("SELECT allowed_countries FROM users").all()).results || [];
    let allowedUsers = 0;
    let allCountriesUsers = 0;
    for (const u of users) {
      const list = String(u.allowed_countries || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!list.length) allCountriesUsers += 1;
      else if (list.includes(slug)) allowedUsers += 1;
    }
    let recentJobs = 0;
    try {
      const since = new Date(Date.now() - 30 * 86400000).toISOString();
      const row = await env.DB.prepare("SELECT COUNT(*) AS total FROM jobs WHERE job_type = 'discovery' AND created_at >= ? AND (payload_json LIKE ? OR payload_json LIKE ?)").bind(since, "%\"country\":\"" + slug + "\"%", "%" + slug + "%").first();
      recentJobs = intOrZero(row && row.total);
    } catch (err) {}
    return json({
      ok: true,
      slug,
      name: pack.name || slug,
      status: pack.status || "active",
      impact: {
        users_with_pack_allowed: allowedUsers,
        users_with_all_countries: allCountriesUsers,
        discovery_jobs_last_30d_mentioning_slug: recentJobs,
        note: pack.status === "archived" ? "This pack is already archived and is not served to workspaces." : "Archiving removes the pack from workspace sync and CLI unlock lists. Users who are limited to this country alone keep access to other allowed packs, if any; no lead rows are deleted.",
      },
    });
  }
  if (action === "packs/archive" && request.method === "POST") {
    const slug = String(payload.slug || "").trim();
    const reason = String(payload.reason || "").trim().slice(0, 300);
    if (!slug) return json({ ok: false, code: "INVALID_INPUT", error: "slug is required" }, 400);
    if (!reason) return json({ ok: false, code: "INVALID_INPUT", error: "A short reason is required to archive a country pack." }, 400);
    const pack = await env.DB.prepare("SELECT slug, COALESCE(status,'active') AS status FROM country_packs WHERE slug = ?").bind(slug).first();
    if (!pack) return json({ ok: false, code: "NOT_FOUND", error: "pack not found" }, 404);
    if (pack.status === "archived") return json({ ok: false, code: "INVALID_INPUT", error: "pack is already archived" }, 409);
    await env.DB.prepare("UPDATE country_packs SET status = 'archived', archived_at = ?, archived_by = ?, archive_reason = ? WHERE slug = ?")
      .bind(nowIso(), "admin:" + ip, reason, slug).run();
    await cacheDelete(new Request("https://rentasweep.internal/packs/all", { method: "GET" }));
    await logAdminEvent(env, "admin_packs_archive", "archived pack " + slug + ": " + reason, "packs/archive", { slug, reason }, null, "admin:" + ip);
    return json({ ok: true, slug, status: "archived", archived_at: nowIso(), reason, reversible: true });
  }
  if (action === "packs/restore" && request.method === "POST") {
    const slug = String(payload.slug || "").trim();
    if (!slug) return json({ ok: false, code: "INVALID_INPUT", error: "slug is required" }, 400);
    const pack = await env.DB.prepare("SELECT slug, COALESCE(status,'active') AS status FROM country_packs WHERE slug = ?").bind(slug).first();
    if (!pack) return json({ ok: false, code: "NOT_FOUND", error: "pack not found" }, 404);
    await env.DB.prepare("UPDATE country_packs SET status = 'active', archived_at = NULL, archived_by = NULL, archive_reason = '' WHERE slug = ?").bind(slug).run();
    await cacheDelete(new Request("https://rentasweep.internal/packs/all", { method: "GET" }));
    await logAdminEvent(env, "admin_packs_restore", "restored pack " + slug, "packs/restore", { slug }, null, "admin:" + ip);
    return json({ ok: true, slug, status: "active" });
  }
  if (action === "packs/delete" && request.method === "POST") {
    const slug = String(payload.slug || "").trim();
    if (!slug) return json({ ok: false, code: "INVALID_INPUT", error: "slug is required" }, 400);
    // Irreversible delete now needs an explicit typed confirmation. Normal
    // operations should use packs/archive, which keeps the row and audit trail.
    if (String(payload.confirm_slug || "") !== slug) {
      return json({ ok: false, code: "CONFIRM_REQUIRED", error: "Permanent delete needs confirm_slug equal to the pack slug. Use archive for a reversible removal." }, 400);
    }
    const result = await env.DB.prepare("DELETE FROM country_packs WHERE slug = ?").bind(slug).run();
    await cacheDelete(new Request("https://rentasweep.internal/packs/all", { method: "GET" }));
    await logAdminEvent(env, "admin_packs_delete", "permanently deleted pack " + slug, "packs/delete", { slug }, null, "admin:" + ip);
    return json({ ok: true, slug, deleted: intOrZero(result.meta && result.meta.changes) });
  }
  if (action === "users/cancel-plan" && request.method === "POST") {
    const targetId = intOrZero(payload.id);
    const targetEmail = String(payload.email || "").trim().toLowerCase();
    const target = targetId
      ? await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(targetId).first()
      : targetEmail ? await findUser(env, targetEmail) : null;
    if (!target) return json({ ok: false, code: "NOT_FOUND", error: "user not found" }, 404);
    if (normalPlan(target.plan) === "OWNER") return json({ ok: false, code: "OWNER_PROTECTED", error: "The owner account plan cannot be changed from here." }, 403);
    await env.DB.prepare("UPDATE users SET plan = 'FREE', trial_ends_at = NULL WHERE id = ?").bind(target.id).run();
    await logAdminEvent(env, "admin_users_cancel_plan", "moved " + target.email + " to FREE", "users/cancel-plan", { from: normalPlan(target.plan) }, target.id, "admin:" + ip);
    await notifyDiscord(env, "Plan cancelled from HQ: " + target.email + " -> FREE");
    return json({ ok: true, id: target.id, email: target.email, plan: "FREE" });
  }
  if (action === "users/provision-test-accounts" && request.method === "POST") {
    let ownerRow = null;
    try { ownerRow = await env.DB.prepare("SELECT email FROM users WHERE plan = 'OWNER' ORDER BY id LIMIT 1").first(); } catch (err) {}
    const targetEmail = String(payload.email || (ownerRow && ownerRow.email) || "owner@rentasweep.app").trim().toLowerCase();
    const local = targetEmail.split("@")[0] || "owner";
    const domain = (targetEmail.split("@")[1] || "rentasweep.test").replace(/[^a-z0-9.-]/gi, "") || "rentasweep.test";
    const accounts = [];
    for (const [planId, label] of [["FREE", "free"], ["PRO", "pro"], ["AGENCY", "agency"]]) {
      const email = label + "+" + local + "@" + domain;
      const result = await provisionUser(env, email, planId, 0, cfg);
      if (result.error) { accounts.push({ email, plan: planId, error: result.error }); continue; }
      accounts.push({ email, plan: planId, role: planId === "FREE" ? "tester" : "tester", user_id: result.user_id, otp_code: result.otp_code, magic_url: result.magic_url });
      await logAdminEvent(env, "admin_test_account", "provisioned test account " + email + " on " + planId, "users/provision-test-accounts", { plan: planId }, result.user_id, "admin:" + ip);
    }
    return json({ ok: true, accounts, note: "Use each one-time code or magic link once. Change the password after first sign-in." });
  }
  if (action === "scheduled/run-due" && request.method === "POST") {
    const ran = await runDueScheduledJobs(env, ctxGlobal);
    await logAdminEvent(env, "admin_scheduled_run_due", "processed " + ran.length + " due scheduled runs", "scheduled/run-due", { count: ran.length }, null, "admin:" + ip);
    return json({ ok: true, processed: ran });
  }
  if (action === "users/provision") {
    const email = String(payload.email || "").trim().toLowerCase();
    const plan = normalPlan(payload.plan || "FREE");
    const maxDevices = payload.max_devices != null && payload.max_devices !== "" ? intOrZero(payload.max_devices) : 0;
    if (!email) return json({ ok: false, error: "email is required" }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, code: "INVALID_INPUT", message: "Enter a valid email address." }, 400);
    const result = await provisionUser(env, email, plan, maxDevices, cfg);
    if (result.error) return json({ ok: false, error: result.error }, 400);
    await logAdminEvent(env, "admin_users_provision", "provisioned " + email, "users/provision", { plan }, result.user_id, "admin:" + ip);
    return json({ ok: true, ...result });
  }
  if (action === "upgrade-requests") {
    const all = ["all", "1", "true"].includes(String(url.searchParams.get("status") || "").toLowerCase()) || url.searchParams.get("all") === "1";
    const rows = await env.DB.prepare("SELECT ur.id, ur.plan, ur.requested_plan, ur.contact_handle, ur.note, ur.transaction_id, ur.method, ur.status, ur.created_at, u.email FROM upgrade_requests ur LEFT JOIN users u ON u.id = ur.user_id " + (all ? "" : "WHERE ur.status = 'PENDING' ") + "ORDER BY ur.created_at DESC LIMIT 100").all();
    return json({ ok: true, requests: rows.results || [] });
  }
  if (action === "payments" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT p.id, p.provider, p.trx_id, p.amount, p.plan_requested, p.status, p.created_at, p.user_id, u.email FROM payments p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC LIMIT 100").all();
    return json({ ok: true, payments: rows.results || [] });
  }
  if (action === "upgrade-requests/approve") {
    const id = intOrZero(payload.id);
    const req = await env.DB.prepare("SELECT * FROM upgrade_requests WHERE id = ?").bind(id).first();
    if (!req) return json({ ok: false, error: "request not found" }, 404);
    const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(req.user_id).first();
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    const note = String(payload.admin_note || "").slice(0, 500);
    await env.DB.prepare("UPDATE users SET plan = ?, trial_ends_at = NULL WHERE id = ?").bind(normalPlan(req.requested_plan || req.plan), user.id).run();
    await env.DB.prepare("UPDATE upgrade_requests SET status = 'APPROVED', reviewed_at = ?, admin_note = ? WHERE id = ?").bind(nowIso(), note, id).run();
    if (req.transaction_id) {
      await env.DB.prepare("UPDATE payments SET status = 'APPROVED', reviewed_at = ?, note = ? WHERE user_id = ? AND transaction_id = ? AND status = 'PENDING'").bind(nowIso(), note, user.id, String(req.transaction_id)).run();
    }
    await logAdminEvent(env, "admin_upgrade_approve", "approved upgrade " + id, "upgrade-requests/approve", { id, admin_note: note }, user.id, "admin:" + ip);
    return json({ ok: true, email: user.email, plan: normalPlan(req.requested_plan || req.plan), admin_note: note });
  }
  if (action === "upgrade-requests/reject") {
    const id = intOrZero(payload.id);
    const note = String(payload.admin_note || "").slice(0, 500);
    await env.DB.prepare("UPDATE upgrade_requests SET status = 'REJECTED', reviewed_at = ?, admin_note = ? WHERE id = ?").bind(nowIso(), note, id).run();
    await logAdminEvent(env, "admin_upgrade_reject", "rejected upgrade " + id, "upgrade-requests/reject", { id, admin_note: note }, null, "admin:" + ip);
    return json({ ok: true, id, status: "REJECTED", admin_note: note });
  }
  if (action === "users/rotate-sessions") {
    const email = String(payload.email || "").trim().toLowerCase();
    const user = email ? await findUser(env, email) : null;
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    await env.DB.prepare("UPDATE users SET token_version = token_version + 1 WHERE id = ?").bind(user.id).run();
    await logAdminEvent(env, "admin_users_rotate", "rotated sessions for " + email, "users/rotate-sessions", { result: "ok" }, user.id, "admin:" + ip);
    return json({ ok: true, email });
  }
  if (action === "users/suspend") {
    const email = String(payload.email || "").trim().toLowerCase();
    const user = email ? await findUser(env, email) : null;
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    await env.DB.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").bind(user.id).run();
    await logAdminEvent(env, "admin_users_suspend", "suspended " + email, "users/suspend", { result: "ok" }, user.id, "admin:" + ip);
    return json({ ok: true, email, status: "suspended" });
  }
  if (action === "users/kick-device") {
    const deviceHash = String(payload.device_hash || "").trim();
    if (!deviceHash) return json({ ok: false, error: "device_hash required" }, 400);
    await env.DB.prepare("DELETE FROM devices WHERE device_hash = ?").bind(deviceHash).run();
    await logAdminEvent(env, "admin_devices_kick", "removed device binding", "users/kick-device", { device_hash: deviceHash.slice(0, 12) + "...", result: "ok" }, null, "admin:" + ip);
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
    const note = String(payload.admin_note || "").slice(0, 500);
    await env.DB.prepare(
      "UPDATE payments SET status = 'APPROVED', reviewed_at = ?, note = ? WHERE id = ?"
    )
      .bind(nowIso(), note, id)
      .run();
    if (payment.transaction_id) {
      await env.DB.prepare("UPDATE upgrade_requests SET status = 'APPROVED', reviewed_at = ?, admin_note = ? WHERE user_id = ? AND transaction_id = ? AND status = 'PENDING'").bind(nowIso(), note, user.id, String(payment.transaction_id)).run();
    }
    await notifyDiscord(env, "Manual payment approved: " + user.email + " -> " + plan);
    await logAdminEvent(env, "admin_payment_approve", "approved payment " + id, "payments/approve", { id, plan, admin_note: note }, user.id, "admin:" + ip);
    return json({ ok: true, plan, license_key: key, email: user.email, admin_note: note });
  }
  if (action === "payments/reject") {
    const id = intOrZero(payload.id);
    const note = String(payload.admin_note || "").slice(0, 500);
    await env.DB.prepare(
      "UPDATE payments SET status = 'REJECTED', reviewed_at = ?, note = ? WHERE id = ?"
    )
      .bind(nowIso(), note, id)
      .run();
    await logAdminEvent(env, "admin_payment_reject", "rejected payment " + id, "payments/reject", { id, admin_note: note }, null, "admin:" + ip);
    return json({ ok: true, id, status: "REJECTED", admin_note: note });
  }
  if (action === "keys/mint") {
    const email = String(payload.email || "").trim().toLowerCase();
    const user = email ? await findUser(env, email) : null;
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    const plan = normalPlan(payload.plan || "PRO");
    const key = await mintLicense(env, user, plan);
    await logAdminEvent(env, "admin_keys_mint", "minted key for " + email + " plan " + plan, "keys/mint", { plan, result: "ok" }, user.id, "admin:" + ip);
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
    await logAdminEvent(env, "admin_keys_revoke", "revoked key for " + email, "keys/revoke", { result: "ok" }, user.id, "admin:" + ip);
    return json({ ok: true, email, plan: "FREE" });
  }
  if (action === "devices/reset") {
    const email = String(payload.email || "").trim().toLowerCase();
    const user = email ? await findUser(env, email) : null;
    if (!user) return json({ ok: false, error: "user not found" }, 404);
    const result = await env.DB.prepare("DELETE FROM devices WHERE user_id = ?")
      .bind(user.id)
      .run();
    const removed = intOrZero(result.meta && result.meta.changes);
    await logAdminEvent(env, "admin_devices_reset", "reset devices for " + email, "devices/reset", { removed, result: "ok" }, user.id, "admin:" + ip);
    return json({ ok: true, removed });
  }
  if (action === "packs") {
    if (request.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);
    const packs = safeList(payload.packs);
    if (!packs.length) {
      return json({ ok: false, error: "packs array is required" }, 400);
    }
    const invalid = [];
    let zones = 0;
    const statements = [];
    for (const pack of packs) {
      const check = validatePackInput(pack);
      if (check.errors.length) {
        invalid.push({ slug: String((pack && pack.slug) || ""), errors: check.errors });
        continue;
      }
      const slug = String(pack.slug).trim();
      zones += safeList(pack.zones).length;
      statements.push(
        env.DB.prepare(
          "INSERT INTO country_packs (slug, name, currency, dial_code, pack_json, updated_at, status, archived_at, archived_by, archive_reason) VALUES (?, ?, ?, ?, ?, ?, 'draft', NULL, NULL, '')" +
            " ON CONFLICT(slug) DO UPDATE SET name = excluded.name, currency = excluded.currency, " +
            "dial_code = excluded.dial_code, pack_json = excluded.pack_json, updated_at = excluded.updated_at, status = 'draft', archived_at = NULL, archived_by = NULL, archive_reason = ''"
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
    if (invalid.length) {
      return json({ ok: false, code: "INVALID_INPUT", error: "Pack validation failed. Nothing was saved.", details: invalid }, 400);
    }
    if (!statements.length) {
      return json({ ok: false, code: "INVALID_INPUT", error: "no pack had a slug" }, 400);
    }
    await env.DB.batch(statements);
    await cacheDelete(new Request("https://rentasweep.internal/packs/all", { method: "GET" }));
    await logAdminEvent(env, "admin_packs_upload", "uploaded packs as drafts", "packs", { packs: statements.length, zones, status: "draft" }, null, "admin:" + ip);
    return json({ ok: true, packs: statements.length, zones, status: "draft", message: "Packs are saved as drafts. Review the impact, then activate each pack." });
  }
  if (action === "packs/activate" && request.method === "POST") {
    const slug = String(payload.slug || "").trim();
    if (!slug) return json({ ok: false, code: "INVALID_INPUT", error: "slug is required" }, 400);
    const pack = await env.DB.prepare("SELECT slug, pack_json, COALESCE(status,'active') AS status FROM country_packs WHERE slug = ?").bind(slug).first();
    if (!pack) return json({ ok: false, code: "NOT_FOUND", error: "pack not found" }, 404);
    let doc = {};
    try { doc = JSON.parse(pack.pack_json || "{}") || {}; } catch (err) { doc = {}; }
    const check = validatePackInput(doc);
    if (check.errors.length) return json({ ok: false, code: "INVALID_INPUT", error: "Pack failed validation and cannot be activated.", details: check.errors }, 400);
    await env.DB.prepare("UPDATE country_packs SET status = 'active', archived_at = NULL, archived_by = NULL, archive_reason = '' WHERE slug = ?").bind(slug).run();
    await cacheDelete(new Request("https://rentasweep.internal/packs/all", { method: "GET" }));
    await logAdminEvent(env, "admin_packs_activate", "activated pack " + slug, "packs/activate", { slug, previous_status: pack.status || "active", zones: safeList(doc.zones).length }, null, "admin:" + ip);
    return json({ ok: true, slug, status: "active" });
  }
  if ((action === "usage" || action === "usage/reconcile") && request.method === "GET") {
    const targetId = intOrZero(param("user_id"));
    const targetEmail = param("email").toLowerCase();
    let rows = [];
    if (targetId || targetEmail) {
      const user = targetId
        ? await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(targetId).first()
        : await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(targetEmail).first();
      if (!user) return json({ ok: false, code: "NOT_FOUND", error: "user not found" }, 404);
      rows = [await usageReconcileFor(env, user, cfg)];
    } else {
      const q = param("q").toLowerCase();
      const limit = Math.max(1, Math.min(500, intOrZero(url.searchParams.get("limit")) || 200));
      const users = q
        ? (await env.DB.prepare("SELECT * FROM users WHERE email LIKE ? ORDER BY id DESC LIMIT ?").bind("%" + q + "%", limit).all()).results || []
        : (await env.DB.prepare("SELECT * FROM users ORDER BY id DESC LIMIT ?").bind(limit).all()).results || [];
      for (const user of users) rows.push(await usageReconcileFor(env, user, cfg));
      if (param("mismatch") === "1") rows = rows.filter((r) => r.matched === false);
    }
    const ledgerAvailable = rows.some((r) => r.ledger_available) || rows.length === 0;
    const totals = rows.reduce((acc, r) => {
      acc.counter_monthly += r.counter_monthly;
      acc.ledger_monthly += r.ledger_monthly || 0;
      acc.counter_daily += r.counter_daily;
      acc.ledger_daily += r.ledger_daily || 0;
      if (r.matched === false) acc.mismatch += 1;
      if (r.matched === true) acc.matched += 1;
      return acc;
    }, { counter_monthly: 0, ledger_monthly: 0, counter_daily: 0, ledger_daily: 0, mismatch: 0, matched: 0 });
    return json({
      ok: true, month: monthUtc(), day: todayUtc(), ledger_available: ledgerAvailable, totals, users: rows,
      note: "users.daily_used and users.monthly_used are the admission counters. usage_ledger is the audit and reconciliation record. A mismatch means historical rows predate ledger writes or a direct database edit happened. Use usage/adjust with a reason to correct a drift.",
    });
  }
  if (action === "usage/adjust" && request.method === "POST") {
    const targetId = intOrZero(payload.user_id);
    const targetEmail = String(payload.email || "").trim().toLowerCase();
    const reason = String(payload.reason || "").trim().slice(0, 300);
    const quantity = Number(payload.quantity);
    if (!Number.isFinite(quantity) || Math.floor(quantity) !== quantity || quantity === 0 || Math.abs(quantity) > 1000000) {
      return json({ ok: false, code: "INVALID_INPUT", error: "quantity must be a non-zero whole number between -1000000 and 1000000" }, 400);
    }
    if (reason.length < 3) return json({ ok: false, code: "INVALID_INPUT", error: "reason is required, at least 3 characters" }, 400);
    const target = targetId
      ? await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(targetId).first()
      : targetEmail ? await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(targetEmail).first() : null;
    if (!target) return json({ ok: false, code: "NOT_FOUND", error: "user not found" }, 404);
    const requestId = String(payload.request_id || "").trim().slice(0, 120);
    const digest = (await sha256Hex(requestId || (Date.now() + ":" + randomHex(8)))).slice(0, 32);
    const idemKey = "admin_adjust:" + target.id + ":" + digest;
    const meta = { source: "admin_adjustment", reason, actor: "admin:" + ip, request_id: requestId || null };
    const before = quotaFor(normalPlan(target.plan), target, cfg);
    let inserted = false;
    try {
      const res = await env.DB.prepare(
        "INSERT OR IGNORE INTO usage_ledger (user_id, branch_id, event_type, meter, quantity, lead_id, job_id, idempotency_key, meta_json, created_at) VALUES (?, ?, 'admin_adjustment', 'accepted_unique_leads', ?, NULL, NULL, ?, ?, ?)"
      ).bind(target.id, target.branch_id || null, quantity, idemKey, JSON.stringify(meta), nowIso()).run();
      inserted = intOrZero(res.meta && res.meta.changes) > 0;
    } catch (err) {
      return json({ ok: false, code: "LEDGER_UNAVAILABLE", error: "usage_ledger is not available on this database" }, 503);
    }
    if (inserted) {
      const today = todayUtc();
      const month = monthUtc();
      await env.DB.prepare(
        "UPDATE users SET " +
          "daily_used = MAX(0, CASE WHEN substr(COALESCE(daily_reset_at,''),1,10) = ? THEN daily_used + ? ELSE ? END), daily_reset_at = ?, " +
          "monthly_used = MAX(0, CASE WHEN substr(COALESCE(monthly_reset_at,''),1,7) = ? THEN monthly_used + ? ELSE ? END), monthly_reset_at = ? " +
          "WHERE id = ?"
      ).bind(today, quantity, Math.max(0, quantity), today, month, quantity, quantity, month, target.id).run();
    }
    const fresh = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(target.id).first();
    const after = quotaFor(normalPlan(fresh.plan), fresh, cfg);
    if (inserted) {
      const monthNow = await ledgerTotals(env, target.id, monthStartIso());
      const dayNow = await ledgerTotals(env, target.id, dayStartIso());
      meta.baseline = { counter_daily: after.dailyUsed, counter_monthly: after.monthlyUsed, ledger_daily: dayNow.total, ledger_monthly: monthNow.total, at: nowIso() };
      try { await env.DB.prepare("UPDATE usage_ledger SET meta_json = ? WHERE idempotency_key = ?").bind(JSON.stringify(meta), idemKey).run(); } catch (err) {}
    }
    const reconciliation = await usageReconcileFor(env, fresh, cfg);
    if (inserted) {
      await logAdminEvent(env, "admin_usage_adjust", "adjusted usage for " + target.email + " by " + quantity + ": " + reason, "usage/adjust", {
        quantity, reason, idempotency_key: idemKey, request_id: requestId || null,
        before: { daily_used: before.dailyUsed, monthly_used: before.monthlyUsed },
        after: { daily_used: after.dailyUsed, monthly_used: after.monthlyUsed }, result: "ok",
      }, target.id, "admin:" + ip);
    }
    return json({ ok: true, duplicate: !inserted, user_id: target.id, email: target.email, quantity, reason, reconciliation, changed: { daily_before: before.dailyUsed, daily_after: after.dailyUsed, monthly_before: before.monthlyUsed, monthly_after: after.monthlyUsed } });
  }
  if (action === "devices" && request.method === "GET") {
    const limit = Math.max(1, Math.min(200, intOrZero(url.searchParams.get("limit")) || 100));
    const q = param("q").toLowerCase();
    const statusFilter = param("status").toLowerCase();
    const clauses = ["1 = 1"];
    const binds = [];
    if (q) { clauses.push("(u.email LIKE ? OR d.device_name LIKE ? OR d.device_hash LIKE ?)"); binds.push("%" + q + "%", "%" + q + "%", "%" + q + "%"); }
    if (statusFilter === "revoked") clauses.push("d.revoked_at IS NOT NULL");
    else if (statusFilter === "active") clauses.push("d.revoked_at IS NULL");
    const rows = await env.DB.prepare(
      "SELECT d.device_hash, d.device_id, d.device_name, d.user_id, d.trial_claimed, d.last_seen_at, d.revoked_at, u.email, u.plan, u.status AS account_status FROM devices d LEFT JOIN users u ON u.id = d.user_id WHERE " + clauses.join(" AND ") + " ORDER BY d.last_seen_at DESC LIMIT ?"
    ).bind(...binds, limit).all();
    let pendingCodes = 0;
    let revokedSessions = 0;
    try { pendingCodes = intOrZero((await env.DB.prepare("SELECT COUNT(*) AS total FROM device_codes WHERE status = 'pending' AND expires_at > ?").bind(nowIso()).first()).total); } catch (err) {}
    try { revokedSessions = intOrZero((await env.DB.prepare("SELECT COUNT(*) AS total FROM sessions WHERE nonce LIKE 'revoked_session:%'").first()).total); } catch (err) {}
    return json({
      ok: true, devices: rows.results || [],
      counts: {
        active: intOrZero((await env.DB.prepare("SELECT COUNT(*) AS total FROM devices WHERE revoked_at IS NULL").first()).total),
        revoked: intOrZero((await env.DB.prepare("SELECT COUNT(*) AS total FROM devices WHERE revoked_at IS NOT NULL").first()).total),
        pending_device_codes: pendingCodes,
        revoked_session_markers: revokedSessions,
      },
      note: "Kick revokes the device and its CLI session. It does not delete leads or usage. Device hashes are shown only in the authenticated owner console.",
    });
  }
  if (action === "providers" && request.method === "GET") {
    const providers = await adminProviderSummary(env, cfg);
    return json({
      ok: true, providers, checks: diagnosticChecks(env, cfg),
      note: "Configured means a credential or free fallback exists. Verified requires a real successful provider request; diagnostics never spends provider credits. Recent counts come from stored discovery job attempts.",
    });
  }
  if (action === "taxonomy" && request.method === "GET") {
    const industries = Object.entries(INDUSTRY_LABELS).map(([id, label]) => ({
      id, label,
      niche_rules: AUDIT_RULE_REGISTRY.filter((r) => r.niche === id).map((r) => ({ id: r.id, name: r.name })),
      keywords: safeList(INDUSTRY_KEYWORDS[id]),
    }));
    const items = await taxonomyAdminView(env);
    return json({
      ok: true, version: AUDIT_RULES_VERSION, industries, items,
      generic_rules: AUDIT_RULE_REGISTRY.filter((r) => r.family === "generic").length,
      lifecycle: "managed",
      statuses: TAXONOMY_STATUSES, transitions: TAXONOMY_TRANSITIONS,
      note: "Taxonomy items move through draft, review, test, approved, active, deprecated and retired with impact preview, versioning and rollback. Only active items are published to workspaces. Extensive taxonomy expansion remains Phase 1.1.",
    });
  }
  if (action === "billing" && request.method === "GET") {
    const limit = Math.max(1, Math.min(200, intOrZero(url.searchParams.get("limit")) || 100));
    const payments = (await env.DB.prepare(
      "SELECT p.id, p.user_id, p.provider, p.trx_id, p.amount, p.plan_requested, p.status, p.created_at, p.reviewed_at, p.note, u.email FROM payments p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT ?"
    ).bind(limit).all()).results || [];
    const requests = (await env.DB.prepare(
      "SELECT r.id, r.user_id, r.plan, r.requested_plan, r.contact_handle, r.transaction_id, r.method, r.status, r.admin_note, r.created_at, r.reviewed_at, COALESCE(u.email, r.email) AS email FROM upgrade_requests r LEFT JOIN users u ON u.id = r.user_id ORDER BY r.id DESC LIMIT ?"
    ).bind(limit).all()).results || [];
    return json({
      ok: true,
      prices: { PRO: String(cfg.PRICE_PRO || ""), AGENCY: String(cfg.PRICE_AGENCY || "") },
      payments_enabled: Boolean(cfg.PAYMENTS_ENABLED),
      payment_rails: paymentRails(env, cfg),
      gateway: String(env.GATEWAY || "lemonsqueezy"),
      checkout_url_configured: Boolean(String(env.CHECKOUT_URL || "").trim()),
      payments, requests,
      note: "No live billing test is performed here. Triage handles pending approvals and rejections. Prices are labels from runtime config.",
    });
  }
  if (action === "security" && request.method === "GET") {
    const limit = Math.max(1, Math.min(200, intOrZero(url.searchParams.get("limit")) || 100));
    const kind = param("kind");
    const where = kind ? "kind = ?" : "(kind LIKE 'admin%' OR kind IN ('email_send_failed'))";
    const binds = kind ? [kind] : [];
    const rows = await env.DB.prepare(
      "SELECT id, user_id, kind, detail, actor, action, meta_json, created_at FROM events WHERE " + where + " ORDER BY id DESC LIMIT ?"
    ).bind(...binds, limit).all();
    const since = new Date(Date.now() - 24 * 3600000).toISOString();
    const failedAdmin = await env.DB.prepare("SELECT COUNT(*) AS total FROM events WHERE kind = 'admin_auth_failed' AND created_at >= ?").bind(since).first();
    const adminActions = await env.DB.prepare("SELECT COUNT(*) AS total FROM events WHERE kind LIKE 'admin%' AND created_at >= ?").bind(since).first();
    const suspended = await env.DB.prepare("SELECT COUNT(*) AS total FROM users WHERE status = 'suspended'").first();
    const activeDevices = await env.DB.prepare("SELECT COUNT(*) AS total FROM devices WHERE revoked_at IS NULL").first();
    const revokedDevices = await env.DB.prepare("SELECT COUNT(*) AS total FROM devices WHERE revoked_at IS NOT NULL").first();
    return json({
      ok: true, events: rows.results || [],
      stats: {
        failed_admin_last_24h: intOrZero(failedAdmin && failedAdmin.total),
        admin_events_last_24h: intOrZero(adminActions && adminActions.total),
        suspended_users: intOrZero(suspended && suspended.total),
        active_devices: intOrZero(activeDevices && activeDevices.total),
        revoked_devices: intOrZero(revokedDevices && revokedDevices.total),
      },
      note: "Audit records come from the events table. This tab is read-only; it does not delete or edit audit rows.",
    });
  }
  if (action === "data-ops/summary" && request.method === "GET") {
    const tables = ["users", "leads", "dnc_list", "jobs", "devices", "auth_tokens", "device_codes", "events", "usage_ledger", "payments", "upgrade_requests", "referrals", "sessions", "saved_locations", "user_provider_keys", "country_packs"];
    const counts = {};
    for (const table of tables) {
      try { counts[table] = intOrZero((await env.DB.prepare("SELECT COUNT(*) AS total FROM " + table).first()).total); } catch (err) { counts[table] = null; }
    }
    let expiredTokens = 0;
    let expiredCodes = 0;
    let oldRevokedSessions = 0;
    try { expiredTokens = intOrZero((await env.DB.prepare("SELECT COUNT(*) AS total FROM auth_tokens WHERE expires_at < ? OR used_at IS NOT NULL").bind(nowIso()).first()).total); } catch (err) {}
    try { expiredCodes = intOrZero((await env.DB.prepare("SELECT COUNT(*) AS total FROM device_codes WHERE expires_at < ?").bind(nowIso()).first()).total); } catch (err) {}
    try { oldRevokedSessions = intOrZero((await env.DB.prepare("SELECT COUNT(*) AS total FROM sessions WHERE nonce LIKE 'revoked_session:%' AND created_at < ?").bind(new Date(Date.now() - 31 * 86400000).toISOString()).first()).total); } catch (err) {}
    return json({
      ok: true, counts,
      cleanup: { expired_auth_tokens: expiredTokens, expired_device_codes: expiredCodes, expired_revoked_sessions: oldRevokedSessions },
      retention: {
        auth_tokens: "Expired or used sign-in tokens are removed by purge-expired; a used token cannot be replayed.",
        sessions: "Signing nonces are pruned after 7 days; logout revocation markers after 31 days.",
        usage_ledger: "Kept for usage reconciliation and audit.",
        events: "Kept for the security and admin audit trail; no automatic expiry.",
      },
      note: "Deletion from D1 is immediate. Cloudflare backups or point-in-time recovery copies are outside Worker control. Follow the backup retention runbook before confirming complete deletion.",
    });
  }
  if (action === "data-ops/purge-expired" && request.method === "POST") {
    const now = nowIso();
    const old = new Date(Date.now() - 31 * 86400000).toISOString();
    const results = await env.DB.batch([
      env.DB.prepare("DELETE FROM auth_tokens WHERE expires_at < ? OR used_at IS NOT NULL").bind(now),
      env.DB.prepare("DELETE FROM device_codes WHERE expires_at < ?").bind(now),
      env.DB.prepare("DELETE FROM sessions WHERE nonce LIKE 'revoked_session:%' AND created_at < ?").bind(old),
      env.DB.prepare("DELETE FROM sessions WHERE nonce NOT LIKE 'revoked_session:%' AND created_at < ?").bind(new Date(Date.now() - 7 * 86400000).toISOString()),
    ]);
    const removed = {
      auth_tokens: intOrZero(results[0].meta && results[0].meta.changes),
      device_codes: intOrZero(results[1].meta && results[1].meta.changes),
      revoked_sessions: intOrZero(results[2].meta && results[2].meta.changes),
      old_nonces: intOrZero(results[3].meta && results[3].meta.changes),
    };
    await logAdminEvent(env, "admin_data_ops_purge", "purged expired auth and session rows", "data-ops/purge-expired", { removed, result: "ok" }, null, "admin:" + ip);
    return json({ ok: true, removed });
  }
  if (action === "data-ops/export-user" && request.method === "POST") {
    const email = String(payload.email || "").trim().toLowerCase();
    if (!email) return json({ ok: false, code: "INVALID_INPUT", error: "email is required" }, 400);
    const user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
    if (!user) return json({ ok: false, code: "NOT_FOUND", error: "user not found" }, 404);
    const safeUser = { ...user };
    delete safeUser.api_key_hash;
    const collect = async (table, column = "user_id") => {
      try { return (await env.DB.prepare("SELECT * FROM " + table + " WHERE " + column + " = ?").bind(user.id).all()).results || []; } catch (err) { return []; }
    };
    const devices = (await collect("devices")).map((d) => ({
      id: d.id ? d.id : undefined, device_hash: d.device_hash ? String(d.device_hash).slice(0, 12) + "..." : "", device_id: d.device_id || "",
      device_name: d.device_name || "", trial_claimed: d.trial_claimed, last_seen_at: d.last_seen_at, revoked_at: d.revoked_at, user_id: d.user_id,
    }));
    const providerKeys = (await collect("user_provider_keys")).map((k) => ({
      id: k.id, provider: k.provider, key_mask: k.key_mask, created_at: k.created_at, updated_at: k.updated_at,
    }));
    const bundle = {
      exported_at: nowIso(), user: safeUser,
      leads: await collect("leads"), dnc_list: await collect("dnc_list"), jobs: await collect("jobs"), devices,
      saved_locations: await collect("saved_locations"), provider_keys: providerKeys,
      usage_ledger: await collect("usage_ledger"), payments: await collect("payments"), upgrade_requests: await collect("upgrade_requests"),
      referrals: { as_referrer: await collect("referrals", "referrer_user_id"), as_referred: await collect("referrals", "referred_user_id") },
      events: await collect("events"),
    };
    await logAdminEvent(env, "admin_data_ops_export", "exported data for " + email, "data-ops/export-user", {
      email, tables: Object.keys(bundle).filter((k) => Array.isArray(bundle[k])).map((k) => k + ":" + bundle[k].length), result: "ok",
    }, user.id, "admin:" + ip);
    return json({ ok: true, bundle, note: "Covers active D1 rows for this account. It does not include Cloudflare backup copies, provider-side records or data sent to customer-configured webhooks." });
  }
  if (action === "data-ops/delete-user" && request.method === "POST") {
    const email = String(payload.email || "").trim().toLowerCase();
    const confirm = String(payload.confirm_email || "").trim().toLowerCase();
    const reason = String(payload.reason || "").trim().slice(0, 300);
    if (!email) return json({ ok: false, code: "INVALID_INPUT", error: "email is required" }, 400);
    if (confirm !== email) return json({ ok: false, code: "CONFIRM_REQUIRED", error: "confirm_email must match the account email exactly" }, 400);
    if (reason.length < 3) return json({ ok: false, code: "INVALID_INPUT", error: "reason is required, at least 3 characters" }, 400);
    const user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
    if (!user) return json({ ok: false, code: "NOT_FOUND", error: "user not found" }, 404);
    if (normalPlan(user.plan) === "OWNER") return json({ ok: false, code: "OWNER_PROTECTED", error: "OWNER accounts cannot be deleted from HQ. Use a direct database procedure with a backup." }, 403);
    const branchMembers = await env.DB.prepare("SELECT COUNT(*) AS total FROM users WHERE branch_id IN (SELECT id FROM branches WHERE owner_user_id = ?) AND id <> ?").bind(user.id, user.id).first();
    if (intOrZero(branchMembers && branchMembers.total) > 0) return json({ ok: false, code: "BRANCH_HAS_MEMBERS", error: "This user owns a branch with other members. Reassign or remove the members first." }, 409);
    const tables = ["leads", "dnc_list", "jobs", "usage_ledger", "devices", "auth_tokens", "payments", "upgrade_requests", "events", "sessions", "saved_locations", "user_provider_keys"];
    const statements = tables.map((table) => env.DB.prepare("DELETE FROM " + table + " WHERE user_id = ?").bind(user.id));
    statements.push(env.DB.prepare("DELETE FROM referrals WHERE referrer_user_id = ? OR referred_user_id = ?").bind(user.id, user.id));
    statements.push(env.DB.prepare("DELETE FROM device_codes WHERE user_id = ? OR approved_user_id = ?").bind(user.id, user.id));
    statements.push(env.DB.prepare("DELETE FROM branches WHERE owner_user_id = ?").bind(user.id));
    statements.push(env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id));
    const results = await env.DB.batch(statements);
    const removed = {};
    tables.forEach((table, index) => { removed[table] = intOrZero(results[index].meta && results[index].meta.changes); });
    removed.referrals = intOrZero(results[tables.length].meta && results[tables.length].meta.changes);
    removed.device_codes = intOrZero(results[tables.length + 1].meta && results[tables.length + 1].meta.changes);
    removed.branches = intOrZero(results[tables.length + 2].meta && results[tables.length + 2].meta.changes);
    removed.users = intOrZero(results[tables.length + 3].meta && results[tables.length + 3].meta.changes);
    await logAdminEvent(env, "admin_data_ops_delete_user", "deleted account data for " + email + ": " + reason, "data-ops/delete-user", {
      email, reason, removed, result: "ok", scope: "active D1 rows; backups and provider copies not covered",
    }, null, "admin:" + ip);
    return json({ ok: true, email, removed, note: "Active D1 rows are deleted. Cloudflare backups, provider-side copies and customer-configured webhook deliveries are not deleted by this action. Record the request and complete the backup retention step in the data operations runbook." });
  }
  if (action === "broadcast") {
    const sent = await notifyDiscord(env, String(payload.message || ""));
    return json({ ok: sent, notified: sent });
  }
  if (action === "devices/kick") {
    const deviceHash = String(payload.device_hash || payload.device_id || "").trim();
    if (!deviceHash) return json({ ok: false, code: "INVALID_INPUT", message: "device_hash or device_id required" }, 400);
    const result = await env.DB.prepare("UPDATE devices SET revoked_at = ? WHERE device_hash = ? OR device_id = ?").bind(nowIso(), deviceHash, deviceHash).run();
    const revoked = intOrZero(result.meta && result.meta.changes);
    await logAdminEvent(env, "admin_devices_kick", "revoked device", "devices/kick", { device_hash: deviceHash.slice(0, 12) + "...", revoked, result: "ok" }, null, "admin:" + ip);
    return json({ ok: true, revoked });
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
    const note = String(payload.admin_note || "").slice(0, 500);
    if (decision === "APPROVED") {
      const plan = normalPlan(req.requested_plan || req.plan || "PRO");
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET plan = ?, trial_ends_at = NULL WHERE id = ?").bind(plan, req.user_id),
        env.DB.prepare("UPDATE upgrade_requests SET status = 'APPROVED', reviewed_at = ?, admin_note = ? WHERE id = ?").bind(nowIso(), note, id),
      ]);
      await logAdminEvent(env, "admin_upgrades_resolve", "approved upgrade " + id, "upgrades/resolve", { id, plan, admin_note: note }, req.user_id, "admin:" + ip);
      return json({ ok: true, id, status: "APPROVED", plan, admin_note: note });
    }
    await env.DB.prepare("UPDATE upgrade_requests SET status = 'REJECTED', reviewed_at = ?, admin_note = ? WHERE id = ?").bind(nowIso(), note, id).run();
    await logAdminEvent(env, "admin_upgrades_resolve", "rejected upgrade " + id, "upgrades/resolve", { id, admin_note: note }, req.user_id, "admin:" + ip);
    return json({ ok: true, id, status: "REJECTED", admin_note: note });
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
  const base = String(env.DOWNLOAD_BASE || "https://github.com/RENTAGONE/rentasweep/archive/refs/heads/main.tar.gz").replace(/\/$/, "");
  return installerShAsset.split("__DOWNLOAD_BASE__").join(base);
}

function installerPs1(env) {
  const base = String(env.DOWNLOAD_BASE || "https://github.com/RENTAGONE/rentasweep/archive/refs/heads/main.tar.gz").replace(/\/$/, "");
  return installerPs1Asset.split("__DOWNLOAD_BASE__").join(base);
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

async function sessionUserDetailed(env, request) {
  const token = cookieValue(request, "rs_session");
  if (!token) return { code: "SESSION_MISSING", user: null };
  const parts = token.split(".");
  if (parts.length !== 2 && parts.length !== 3) return { code: "SESSION_MISSING", user: null };
  const id = intOrZero(parts[0]);
  const nonce = parts.length === 3 ? parts[1] : "";
  const provided = parts[parts.length - 1];
  if (!id || !provided || (nonce && !/^[a-f0-9]{32}$/.test(nonce))) return { code: "SESSION_MISSING", user: null };
  let user = null;
  try {
    user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
  } catch (err) {
    user = null;
  }
  if (!user) return { code: "SESSION_MISSING", user: null };
  const secret = cleanSecret(env.SESSION_HMAC_SECRET || env.HMAC_SECRET);
  if (!secret) return { code: "SESSION_MISSING", user: null };
  const tokenVersion = intOrZero(user.token_version) || 1;
  const signedMessage = nonce ? user.id + ":" + tokenVersion + ":" + nonce : user.id + ":" + tokenVersion;
  const expected = await hmacHex(secret, signedMessage);
  if (!timingSafeEqual(expected, provided)) return { code: "TOKEN_ROTATED", user: null };
  try {
    const revoked = await env.DB.prepare("SELECT nonce FROM sessions WHERE nonce = ?").bind("revoked_session:" + (await sha256Hex(provided))).first();
    if (revoked) return { code: "TOKEN_ROTATED", user: null };
  } catch (err) {}
  user = await applyTrialExpiry(env, user);
  if (isAccountSuspended(user)) return { code: "ACCOUNT_SUSPENDED", user };
  if (isAccountUnverified(user)) return { code: "ACCOUNT_PENDING", user };
  return { code: "", user };
}

async function sessionUser(env, request) {
  const detail = await sessionUserDetailed(env, request);
  return detail.code === "" ? detail.user : null;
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
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, code: "INVALID_INPUT", message: "Enter a valid email address." }, 400);
  if (!["branch_lead", "rep"].includes(role)) return json({ ok: false, code: "INVALID_INPUT", message: "role must be branch_lead or rep" }, 400);
  // BE-20: an invitation never touches an existing account. No role, branch or
  // status change, no reactivation of a suspended account, and no credential is
  // returned to the inviter.
  const existing = await findUser(env, email);
  if (existing) {
    return json({ ok: false, code: "ACCOUNT_EXISTS", message: "An account already exists for this email. Ask them to sign in instead." }, 409);
  }
  const cfg = await runtimeConfig(env);
  if (!emailProviderConfigured(env)) {
    return json({ ok: false, code: "EMAIL_NOT_CONFIGURED", message: "Invitations need an email provider on this deployment." }, 503);
  }
  const createdAt = nowIso();
  try {
    await env.DB.prepare(
      "INSERT INTO users (email, name, plan, role, branch_id, max_devices, token_version, status, created_at) VALUES (?, '', 'FREE', ?, ?, 2, 1, 'active', ?)"
    ).bind(email, role, branchId, createdAt).run();
  } catch (err) {
    return json({ ok: false, code: "ACCOUNT_EXISTS", message: "An account already exists for this email. Ask them to sign in instead." }, 409);
  }
  const member = await findUser(env, email);
  const otp = secureSixDigitCode();
  const magicToken = randomHex(32);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const codeHash = await sha256Hex(otp);
  await env.DB.prepare(
    "INSERT INTO auth_tokens (user_id, email, code_hash, magic_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(member.id, email, codeHash, await sha256Hex(magicToken), expiresAt, createdAt).run();
  const origin = String(env.PUBLIC_ORIGIN || new URL(request.url).origin || "https://rentasweep.re-edge.workers.dev").replace(/\/$/, "");
  // BE-21: the magic link goes to the route that processes magic tokens.
  const magicUrl = origin + "/verify?magic=" + magicToken + "&email=" + encodeURIComponent(email);
  const sent = await dispatchSignInEmail(env, cfg, email, otp, magicUrl, origin);
  if (!sent) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM auth_tokens WHERE user_id = ? AND code_hash = ?").bind(member.id, codeHash),
      env.DB.prepare("DELETE FROM users WHERE id = ?").bind(member.id),
    ]);
    return json({ ok: false, code: "EMAIL_SEND_FAILED", message: "Invitation email could not be sent." }, 502);
  }
  // The credential goes only to the invitee's inbox, never in this response.
  return json({ ok: true, invited: true, email, role, branch_id: branchId, email_sent: true, expires_at: expiresAt });
}

async function handleBranchSummary(env, request) {
  const adminDenied = await adminGuard(env, request);
  const adminOk = adminDenied === "";
  const user = await sessionUser(env, request);
  if (!user && !adminOk) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (user && !isManager(user)) return json({ ok: false, code: "TIER_LOCKED", message: "summary requires OWNER or AGENCY" }, 403);
  const allBranches = adminOk || (user && normalPlan(user.plan) === "OWNER");
  const scope = allBranches ? "" : " AND owner_user_id = ?";
  const binds = allBranches ? [] : [user.id];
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

// DNC accepts a browser session or the CLI device HMAC, on GET and on POST.
// A signed query works for reads, a signed body works for writes.
async function dncUser(env, request, body) {
  const session = await sessionUser(env, request);
  if (session) return session;
  if (body && String(body.signature || "").trim()) {
    const secret = await signingSecretFor(env, request, body);
    if (!secret) return null;
    const expected = await hmacHex(secret, canonical(unsignedBody(body)));
    if (!constantEqual(expected, String(body.signature || "").trim())) return null;
    if (!signedTimestampFresh(body.timestamp)) return null;
    const nonce = String(body.nonce || "").trim();
    if (!nonce || !(await consumeSignedNonce(env, "dnc", nonce))) return null;
    const email = String(body.email || "").trim().toLowerCase();
    const signedUser = email ? await findUser(env, email) : null;
    return signedUser && !isAccountBlocked(signedUser) ? signedUser : null;
  }
  const url = new URL(request.url);
  if (String(url.searchParams.get("signature") || "").trim()) {
    const secret = await signingSecretFor(env, request, url.searchParams);
    if (!secret) return null;
    const denied = await verifyQuerySignature(url, secret, env);
    if (denied) return null;
    const email = String(url.searchParams.get("email") || "").trim().toLowerCase();
    const signedUser = email ? await findUser(env, email) : null;
    return signedUser && !isAccountBlocked(signedUser) ? signedUser : null;
  }
  return null;
}

async function handleDncAdd(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const user = await dncUser(env, request, payload);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const domain = normalizedDomain(payload.domain || payload.website || "");
  const phone = String(payload.phone || "").replace(/\D/g, "");
  if (!domain && !phone) return json({ ok: false, code: "INVALID_INPUT", message: "domain or phone is required" }, 400);
  const branchId = payload.branch_id != null ? intOrZero(payload.branch_id) : (intOrZero(user.branch_id) || null);
  // One user cannot add the same domain or phone twice (BE-25 dedupe).
  const dup = await env.DB.prepare(
    "SELECT id FROM dnc_list WHERE user_id = ? AND ((? <> '' AND normalized_domain = ?) OR (? <> '' AND phone = ?)) LIMIT 1"
  ).bind(user.id, domain, domain, phone, phone).first();
  if (dup) return json({ ok: true, duplicate: true, id: dup.id, domain, phone });
  await env.DB.prepare(
    "INSERT INTO dnc_list (user_id, branch_id, normalized_domain, phone, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(user.id, branchId, domain, phone, String(payload.reason || "").slice(0, 200), nowIso()).run();
  return json({ ok: true, domain, phone });
}

async function handleDncList(env, request) {
  const user = await dncUser(env, request, null);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  const rows = await env.DB.prepare("SELECT id, normalized_domain, phone, reason, created_at FROM dnc_list WHERE user_id = ? ORDER BY created_at DESC LIMIT 200").bind(user.id).all();
  return json({ ok: true, entries: rows.results || [] });
}

async function handleDncDelete(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (e) {
    return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400);
  }
  const user = await dncUser(env, request, payload);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const ids = safeList(payload.ids).map((id) => intOrZero(id)).filter((id) => id > 0).slice(0, 100);
  if (!ids.length) return json({ ok: false, code: "INVALID_INPUT", message: "ids is required" }, 400);
  const placeholders = ids.map(() => "?").join(",");
  const result = await env.DB.prepare("DELETE FROM dnc_list WHERE user_id = ? AND id IN (" + placeholders + ")").bind(user.id, ...ids).run();
  return json({ ok: true, deleted: intOrZero(result.meta && result.meta.changes) });
}

// ---------------------------------------------------------------- bulk + pitch

async function handleLeadsBulk(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  const ids = safeList(payload.ids).map((id) => intOrZero(id)).filter((id) => id > 0);
  const status = String(payload.status || "").trim();
  if (status && !PIPELINE_STATUSES.includes(status)) {
    return json({ ok: false, code: "INVALID_INPUT", message: "invalid status" }, 400);
  }
  // BE-23: schedule follow-ups exactly like POST /api/leads/status and report
  // the real number of rows changed, not the number of ids sent.
  const advance = String(payload.advance_followup || "") === "true" || payload.advance_followup === true;
  const stamp = nowIso();
  const step = status !== "Pitched" ? 0 : advance ? 2 : 1;
  const followupAt = status !== "Pitched"
    ? null
    : new Date(Date.now() + (advance ? 5 : 2) * 86400000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const updateStatements = [];
  if (status) {
    for (const id of ids.slice(0, 100)) {
      updateStatements.push(
        env.DB.prepare(
          "UPDATE leads SET pipeline_status = ?, " +
            "pitched_at = CASE WHEN ? = 'Pitched' THEN ? ELSE pitched_at END, " +
            "next_followup_at = ?, followup_step = ? WHERE id = ? AND user_id = ?"
        ).bind(status, status, stamp, followupAt, step, id, user.id)
      );
    }
  }
  let updated = 0;
  if (updateStatements.length) {
    const results = await env.DB.batch(updateStatements);
    for (const result of results || []) updated += intOrZero(result.meta && result.meta.changes);
  }
  const suppress = safeList(payload.suppress);
  const suppressStatements = [];
  const existingDnc = await dncSets(env, user.id);
  for (const entry of suppress.slice(0, 100)) {
    const domain = normalizedDomain(entry && (entry.domain || entry.website) || "");
    const phone = String((entry && entry.phone) || "").replace(/\D/g, "");
    if (!domain && !phone) continue;
    if ((domain && existingDnc.domains.has(domain)) || (phone && existingDnc.phones.has(phone))) continue;
    if (domain) existingDnc.domains.add(domain);
    if (phone) existingDnc.phones.add(phone);
    suppressStatements.push(
      env.DB.prepare("INSERT INTO dnc_list (user_id, branch_id, normalized_domain, phone, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(user.id, intOrZero(user.branch_id) || null, domain, phone, "bulk", nowIso())
    );
  }
  let suppressed = 0;
  if (suppressStatements.length) {
    const results = await env.DB.batch(suppressStatements);
    for (const result of results || []) suppressed += intOrZero(result.meta && result.meta.changes);
  }
  return json({
    ok: true,
    updated,
    requested: ids.length,
    suppressed,
    status,
    pitched_at: status === "Pitched" ? stamp : null,
    next_followup_at: followupAt,
    followup_step: step,
    followup_due: false,
  });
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
  if (plan === "FREE") {
    return json({ ok: false, code: "TIER_LOCKED", message: "agency profile requires PRO, AGENCY or OWNER" }, 403);
  }
  const webhooksEnabled = featureEnabled(user, "webhooks", true);
  // BE-24: an explicit field, even an empty string, replaces the stored value
  // so the frontend can clear agency profile fields.
  const pickField = (key, current, max) => {
    if (Object.prototype.hasOwnProperty.call(payload, key) && payload[key] !== undefined && payload[key] !== null) {
      return String(payload[key]).trim().slice(0, max);
    }
    return String(current || "").slice(0, max);
  };
  const agencyName = pickField("agency_name", user.agency_name, 80);
  const agencyContact = pickField("agency_contact", user.agency_contact, 120);
  const bookingUrl = pickField("booking_url", user.booking_url, 300);
  let webhookUrl = webhooksEnabled ? String(user.webhook_url || "") : "";
  let apiKey = "";
  if (plan === "AGENCY" || plan === "OWNER") {
    if (payload.webhook_url !== undefined && !webhooksEnabled) {
      return json({ ok: false, code: "FEATURE_DISABLED", message: "Webhooks are disabled for this account." }, 403);
    }
    if (payload.webhook_url !== undefined) {
      const rawHook = String(payload.webhook_url || "").trim();
      if (rawHook) {
        const safe = webhookTarget(rawHook);
        if (!safe) {
          return json({ ok: false, code: "INVALID_INPUT", message: "webhook_url must be a safe http or https URL" }, 400);
        }
        webhookUrl = safe.slice(0, 300);
      } else {
        webhookUrl = "";
      }
    }
    if (payload.rotate_api_key) {
      apiKey = "rk_" + randomHex(16);
      await env.DB.prepare("UPDATE users SET api_key_hash = ? WHERE id = ?").bind(await sha256Hex(apiKey), user.id).run();
    }
  } else if (payload.rotate_api_key) {
    return json({ ok: false, code: "TIER_LOCKED", message: "API key rotation requires AGENCY or OWNER" }, 403);
  } else if (payload.webhook_url !== undefined) {
    if (String(payload.webhook_url || "").trim()) {
      return json({ ok: false, code: "TIER_LOCKED", message: "webhooks require AGENCY or OWNER" }, 403);
    }
    webhookUrl = "";
  }
  await env.DB.prepare("UPDATE users SET agency_name = ?, agency_contact = ?, booking_url = ?, webhook_url = ? WHERE id = ?")
    .bind(agencyName, agencyContact, bookingUrl, webhookUrl, user.id).run();
  return json({ ok: true, agency_name: agencyName, agency_contact: agencyContact, booking_url: bookingUrl, webhook_url: webhookUrl, api_key: apiKey || undefined });
}

// ---------------------------------------------------------------- proof card

const PROOF_THEME_CSS = ".brandbar-right{display:flex;align-items:center;gap:10px}.themetog{display:inline-flex;flex:none;align-items:center;justify-content:center;height:28px;padding:0 10px;border-radius:999px;border:1px solid #E7DFE5;background:rgba(255,255,255,.88);color:#4A4346;font:600 12px/1 'Inter',system-ui,sans-serif;cursor:pointer;backdrop-filter:blur(8px)}.themetog:hover{border-color:#DA779F;color:#B4527C}[data-theme='dark'] body{background:#0B0D12;background-image:radial-gradient(900px 420px at 85% -10%,rgba(218,119,159,.16),transparent 60%),radial-gradient(700px 380px at -10% 30%,rgba(139,164,184,.09),transparent 60%);color:#F3F0F6}[data-theme='dark'] .sheet{background:#12141B;border-color:#242835;box-shadow:0 1px 2px rgba(0,0,0,.4),0 30px 70px rgba(0,0,0,.45)}[data-theme='dark'] .hero{border-bottom-color:#20242F}[data-theme='dark'] .brandmark{color:#F3F0F6}[data-theme='dark'] .brieftag,[data-theme='dark'] .bizmeta,[data-theme='dark'] .k,[data-theme='dark'] .eyebrow,[data-theme='dark'] .footnote,[data-theme='dark'] .prepared{color:#9A93A3}[data-theme='dark'] .biz{color:#F6F3F9}[data-theme='dark'] .tag{background:#1A1E28;border-color:#2A2F3D;color:#B9B3C1}[data-theme='dark'] .tag-ice{background:#161D2A;border-color:#243247;color:#9DB8D4}[data-theme='dark'] .scorecard{background:linear-gradient(135deg,#1A1620,#141720);border-color:#2A2531}[data-theme='dark'] .gauge{background:conic-gradient(#E4789F calc(var(--v)*1%),#262A36 0)}[data-theme='dark'] .gauge-in{background:#12141B;box-shadow:inset 0 0 0 1px #2A2F3D;color:#F3F0F6}[data-theme='dark'] .gauge-in span,[data-theme='dark'] .scorenote{color:#A29BAA}[data-theme='dark'] .verdict{color:#F6F3F9}[data-theme='dark'] .leaklist li{background:#171A22;border-color:#242835;color:#E1DCE6}[data-theme='dark'] .leak{color:#C9C3D1}[data-theme='dark'] .bench{background:#1B1620;border-left-color:#E4789F;color:#D9C9D1}[data-theme='dark'] .notice{background:#2A1618;border-color:#4A2529;color:#F2A8A8}[data-theme='dark'] .cardfoot{background:#0F1117;border-top-color:#20242F}[data-theme='dark'] .viral{color:#F3F0F6}[data-theme='dark'] .removal a{color:#E4789F}[data-theme='dark'] .cta-dark{background:linear-gradient(135deg,#F3F0F6,#D8D2E0);color:#12141B;box-shadow:0 10px 24px rgba(0,0,0,.35)}[data-theme='dark'] .missing{background:#12141B;border-color:#242835;color:#F3F0F6}[data-theme='dark'] .missing a{color:#E4789F}[data-theme='dark'] .missing input{background:#171A22;border-color:#2A2F3D;color:#F3F0F6}[data-theme='dark'] .themetog{background:rgba(18,20,27,.86);border-color:#2A2F3D;color:#CFC9D7}[data-theme='dark'] .themetog:hover{border-color:#DA779F;color:#F0A0BE}";
const PROOF_CSS = "*,*::before,*::after{box-sizing:border-box}html,body{margin:0;padding:0}body{background:#F4F1EE;background-image:radial-gradient(900px 420px at 85% -10%,rgba(226,84,128,.14),transparent 60%),radial-gradient(700px 380px at -10% 30%,rgba(59,130,246,.07),transparent 60%);background-attachment:fixed;color:#141317;font:400 15px/1.6 'Inter',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;-webkit-font-smoothing:antialiased}.wrap{max-width:760px;margin:0 auto;padding:28px 18px 40px}.sheet{background:#fff;border:1px solid #ECE5E1;border-radius:22px;overflow:hidden;box-shadow:0 1px 2px rgba(9,9,11,.04),0 24px 60px rgba(70,30,45,.12)}.sheet::before{content:'';display:block;height:5px;background:linear-gradient(90deg,#E25480,#F19AB4 60%,#F6D5DF)}.hero{padding:26px 32px 28px;border-bottom:1px solid #F0EAE7}.brandbar{display:flex;align-items:center;justify-content:space-between;gap:12px}.brandmark{display:inline-flex;align-items:center;gap:10px;color:#141317;text-decoration:none;font:700 16px/1 'Space Grotesk',system-ui,sans-serif;letter-spacing:-.02em}.mark{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,#E25480,#B9355F);color:#fff;font:700 15px/1 'Space Grotesk',system-ui,sans-serif;box-shadow:0 4px 12px rgba(226,84,128,.35)}.brieftag{font:600 10px/1.4 'JetBrains Mono',ui-monospace,'SFMono-Regular',Menlo,Consolas,monospace;letter-spacing:.12em;text-transform:uppercase;color:#8A7F84;text-align:right}.biz{margin:22px 0 0;font:700 32px/1.1 'Space Grotesk',system-ui,sans-serif;letter-spacing:-.035em;color:#141317;overflow-wrap:anywhere}.bizmeta{margin:8px 0 0;font:500 12px/1.4 'JetBrains Mono',ui-monospace,'SFMono-Regular',Menlo,Consolas,monospace;color:#8A7F84;overflow-wrap:anywhere}.chips{display:flex;flex-wrap:wrap;gap:7px;margin-top:16px}.tag{display:inline-flex;align-items:center;padding:5px 11px;border-radius:999px;background:#F6F2F0;border:1px solid #EAE1DD;font-size:12px;font-weight:500;color:#5E5559;line-height:1.2}.tag-ice{background:#F3F6FC;border-color:#DCE5F5;color:#3E5680}.scorecard{display:flex;align-items:center;gap:22px;margin-top:22px;padding:20px 22px;background:linear-gradient(135deg,#FDF7F9,#FAF6F4);border:1px solid #F0E2E6;border-radius:16px}.gauge{--v:0;flex:none;width:108px;height:108px;border-radius:50%;background:conic-gradient(#E25480 calc(var(--v)*1%),#F1E4E8 0);display:flex;align-items:center;justify-content:center}.gauge-in{width:82px;height:82px;border-radius:50%;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;box-shadow:inset 0 0 0 1px #F2E6EA}.gauge-in strong{font:700 32px/1 'Space Grotesk',system-ui,sans-serif;letter-spacing:-.04em;font-variant-numeric:tabular-nums}.gauge-in span{font:500 11px/1 'JetBrains Mono',ui-monospace,monospace;color:#8A7F84;margin-top:3px}.scoreinfo{display:flex;flex-direction:column;gap:5px;min-width:0}.eyebrow{font:600 10px/1.3 'JetBrains Mono',ui-monospace,'SFMono-Regular',Menlo,Consolas,monospace;letter-spacing:.12em;text-transform:uppercase;color:#A08690}.verdict{font:700 22px/1.2 'Space Grotesk',system-ui,sans-serif;letter-spacing:-.02em}.scorenote{font-size:12.5px;color:#7C7276;line-height:1.45}.body{padding:26px 32px 30px}.k{margin:0 0 14px;font:700 12px/1 'JetBrains Mono',ui-monospace,'SFMono-Regular',Menlo,Consolas,monospace;letter-spacing:.14em;text-transform:uppercase;color:#8A7F84}.leaklist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}.leaklist li{display:flex;gap:14px;align-items:flex-start;padding:14px 16px;background:#FAF8F7;border:1px solid #EFE9E6;border-radius:13px;font-size:14.5px;line-height:1.55;color:#2A2528}.leaknum{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9px;background:linear-gradient(135deg,#E25480,#B9355F);color:#fff;font:700 11px/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.02em}.leak{margin:12px 0 0;font-size:14.5px;line-height:1.6;color:#4A4346}.bench{margin:16px 0 0;padding:11px 16px;border-left:3px solid #E25480;background:#FBF4F6;border-radius:0 10px 10px 0;font-size:13.5px;color:#5E4E54;line-height:1.55}.notice{margin:16px 0 0;padding:11px 14px;border-radius:10px;background:#FEF2F2;border:1px solid #FAD8D8;color:#9B2C2C;font-size:13.5px}.prepared{margin:22px 0 0;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#8A7F84;font-weight:600}.ctarow{margin-top:22px}.cta{display:flex;align-items:center;justify-content:center;width:100%;padding:16px 20px;border-radius:13px;background:linear-gradient(135deg,#E25480,#C23D6B);color:#fff;font:600 15.5px/1 'Inter',system-ui,sans-serif;text-decoration:none;box-shadow:0 10px 24px rgba(226,84,128,.3);transition:transform .12s,box-shadow .12s}.cta:hover{transform:translateY(-1px);box-shadow:0 14px 30px rgba(226,84,128,.36)}.cta-dark{background:linear-gradient(135deg,#2A2327,#141317);box-shadow:0 10px 24px rgba(20,19,23,.22)}.cardfoot{padding:18px 32px 22px;border-top:1px solid #F0EAE7;background:#FCFBFA}.footer{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px}.viral{display:inline-flex;align-items:center;gap:8px;font-size:12.5px;font-weight:600;color:#141317;text-decoration:none}.viral .mark{width:20px;height:20px;border-radius:6px;font-size:11px;box-shadow:none}.footnote{margin:0;font-size:11.5px;line-height:1.55;color:#93888C}.removal .footnote{max-width:60ch}.removal a{color:#B9355F;font-weight:600;text-decoration:underline;text-underline-offset:2px}.missing{max-width:440px;margin:70px auto;padding:36px 30px;background:#fff;border:1px solid #ECE5E1;border-radius:20px;box-shadow:0 20px 50px rgba(70,30,45,.1);text-align:center;color:#141317;font:400 15px/1.6 'Inter',system-ui,sans-serif}.missing .mark{margin:0 auto 14px}.missing p{margin:0 0 10px}.missing a{color:#B9355F;font-weight:600}.missing input{width:100%;padding:11px 12px;border:1px solid #DDD3D0;border-radius:10px;font:inherit}.missing .btn{display:inline-flex;align-items:center;justify-content:center;padding:12px 16px;border:0;border-radius:11px;background:linear-gradient(135deg,#E25480,#C23D6B);color:#fff;font:600 14px/1 'Inter',system-ui,sans-serif;cursor:pointer}@media (max-width:560px){.wrap{padding:14px 10px 28px}.sheet{border-radius:18px}.hero{padding:20px 20px 22px}.biz{font-size:26px}.scorecard{padding:16px;gap:16px;flex-wrap:wrap}.gauge{width:92px;height:92px}.gauge-in{width:70px;height:70px}.gauge-in strong{font-size:26px}.body{padding:22px 20px 24px}.cardfoot{padding:16px 20px 20px}.cta{padding:15px 16px}}@media print{body{background:#fff;background-image:none}.wrap{padding:0;max-width:none}.sheet{border:0;box-shadow:none;border-radius:0}.cta{box-shadow:none}}";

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
  const origin = String(request.headers.get("origin") || "").replace(/\/$/, "");
  const userAgent = String(request.headers.get("user-agent") || "");
  // Owner only preview. Every other plan cannot change the card gating.
  let planOverride = "";
  const wanted = String(request.headers.get("x-preview-tier") || "").trim().toUpperCase();
  if (wanted && PLANS.includes(wanted)) {
    const viewer = await sessionUser(env, request);
    if (viewer && normalPlan(viewer.plan) === "OWNER") planOverride = wanted;
  }
  // View telemetry is fire and forget: increment off the response path, ignore
  // bot and HEAD traffic, and never let a write failure break the card.
  if (request.method === "GET" && !BOT_USER_AGENT.test(userAgent) && ctx && ctx.waitUntil) {
    ctx.waitUntil((async () => {
      try {
        await env.DB.prepare("UPDATE leads SET proof_views = COALESCE(proof_views, 0) + 1, last_viewed_at = ?, hot_view = 1 WHERE proof_id = ?").bind(nowIso(), proofId).run();
      } catch (err) {
        return;
      }
      try {
        const row = await env.DB.prepare("SELECT user_id, business_name FROM leads WHERE proof_id = ?").bind(proofId).first();
        if (!row) return;
        const owner = await env.DB.prepare("SELECT plan, webhook_url FROM users WHERE id = ?").bind(row.user_id).first();
        const plan = planOverride || normalPlan(owner && owner.plan);
        if ((plan === "AGENCY" || plan === "OWNER") && owner && String(owner.webhook_url || "").trim()) {
          fireWebhook(ctx, owner.webhook_url, { event: "proof.viewed", proof_id: proofId, business_name: row.business_name || "", hot_view: true, at: nowIso() });
        }
      } catch (err) {}
    })());
  }
  // Proof Cards are read straight from D1 and never edge-cached, so a deleted,
  // revoked or suspended card cannot stay visible from a stale cache entry.
  let lead = await env.DB.prepare("SELECT * FROM leads WHERE proof_id = ?").bind(proofId).first();
  const demoEnabled = String(env.DEMO_PROOF_CARD_ENABLED || "").trim().toLowerCase() === "true";
  const demoProof = !lead && demoEnabled && proofId === "seedpf78014";
  if (demoProof) {
    // Built in sample so a fresh D1 database still serves the demo proof card.
    lead = {
      user_id: 0,
      proof_id: "seedpf78014",
      business_name: "Apex Commercial HVAC",
      niche: "Multi-Location HVAC & Cooling",
      zone: "Austin, TX",
      country: "United States",
      friction_score: 84,
      primary_channel: "call",
      tech_stack: "WordPress, jQuery",
      defect_flags_json: JSON.stringify([{ code: "NO_CTA" }, { code: "HEAVY_PAGE" }, { code: "NO_LOCAL_SCHEMA" }]),
      money_leak_summary: "",
      benchmark_line: "Sample audit brief. Fix the three defects above to lower the score.",
    };
  }
  if (!lead) {
    const missingHtml = "<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><script>try{document.documentElement.setAttribute('data-theme',localStorage.getItem('rs_theme')==='light'?'light':'dark')}catch(e){}</script><title>Report not found - " + escapeHtml(brand) + "</title><style>" + PROOF_CSS + PROOF_THEME_CSS + "</style></head><body><div class='missing'><span class='mark'>R</span><p>This audit report is not available on " + escapeHtml(brand) + ".</p><p><a href='/'>Go to " + escapeHtml(brand) + "</a></p></div></body></html>";
    return new Response(missingHtml, { status: 404, headers: htmlSecurityHeaders({ "cache-control": "no-store", "x-app-brand": brand }) });
  }
  const removedAt = lead.proof_removed_at || "";
  const expiresAt = lead.proof_expires_at || "";
  const expired = Boolean(expiresAt) && new Date(expiresAt).getTime() < Date.now();
  if (removedAt || expired) {
    const reason = removedAt ? "This report was removed at the request of the business or the account owner." : "This report link has expired.";
    const goneHtml = "<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><script>try{document.documentElement.setAttribute('data-theme',localStorage.getItem('rs_theme')==='light'?'light':'dark')}catch(e){}</script><title>Report unavailable - " + escapeHtml(brand) + "</title><style>" + PROOF_CSS + PROOF_THEME_CSS + "</style></head><body><div class='missing'><span class='mark'>R</span><p>" + escapeHtml(reason) + "</p><p><a href='/'>Go to " + escapeHtml(brand) + "</a></p></div></body></html>";
    return new Response(goneHtml, { status: 410, headers: htmlSecurityHeaders({ "cache-control": "no-store", "x-app-brand": brand }) });
  }
  const owner = demoProof
    ? { plan: "AGENCY", agency_name: "Apex Growth Studio", booking_url: "https://cal.com/apex-hvac/audit", status: "active", feature_overrides_json: "{}" }
    : await env.DB.prepare("SELECT plan, agency_name, booking_url, status, email, feature_overrides_json FROM users WHERE id = ?").bind(lead.user_id).first();
  const plan = planOverride || normalPlan(owner && owner.plan);
  const proofRollout = await readFeatureRollout(env);
  const paid = (plan === "PRO" || plan === "AGENCY" || plan === "OWNER") && featureAllowedFor(owner, plan, "proof_branding", proofRollout, true);
  const suspended = String((owner && owner.status) || "active") !== "active";
  let flags = [];
  try { flags = JSON.parse(lead.defect_flags_json || "[]"); } catch (e) { flags = []; }
  const codes = flags.map((f) => String((f && f.code) || f || "")).filter(Boolean);
  const impacts = codes.map((c) => MONEY_LEAK_TEXT[c]).filter(Boolean).slice(0, 4);
  const moneyLeak = String(lead.money_leak_summary || "").trim() || impacts.join(" ") || "No verifiable conversion problem found in the audited page.";
  const benchmark = paid ? String(lead.benchmark_line || "").trim() : "";
  const booking = /^https?:\/\//i.test(String((owner && owner.booking_url) || "")) ? String(owner.booking_url) : "";
  const score = Math.max(0, Math.min(100, intOrZero(lead.friction_score)));
  const verdict = score >= 70 ? "High friction" : score >= 40 ? "Some friction" : "Low friction";
  const primaryChannel = String(lead.primary_channel || "").trim();
  const techStack = String(lead.tech_stack || "").trim();
  const chipItems = [];
  if (primaryChannel && primaryChannel !== "none") {
    chipItems.push("<span class='tag tag-ice'>Primary channel: " + escapeHtml(primaryChannel) + "</span>");
  }
  techStack.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 4).forEach((t) => {
    chipItems.push("<span class='tag tag-ice'>" + escapeHtml(t) + "</span>");
  });
  flags.slice(0, 6).forEach((f) => {
    const label = String((f && (f.label || f.code)) || f || "").trim();
    if (label) chipItems.push("<span class='tag'>" + escapeHtml(label) + "</span>");
  });
  const leakItems = impacts.length
    ? "<ul class='leaklist'>" + impacts.map((x, i) => "<li><span class='leaknum'>" + String(i + 1).padStart(2, "0") + "</span><span>" + escapeHtml(x) + "</span></li>").join("") + "</ul>"
    : "";
  const leakPara = !impacts.length || (String(lead.money_leak_summary || "").trim() && moneyLeak !== impacts.join(" "))
    ? "<p class='leak'>" + escapeHtml(moneyLeak) + "</p>"
    : "";
  const prepared = paid && owner && owner.agency_name
    ? "<p class='prepared'>Prepared by " + escapeHtml(owner.agency_name) + "</p>"
    : "";
  const cta = paid
    ? (booking ? "<div class='ctarow'><a class='cta' href='" + escapeHtml(booking) + "'>Book a call</a></div>" : "")
    : "<div class='ctarow'><a class='cta cta-dark' href='/'>Audit your own website</a></div>";
  const viral = paid
    ? ""
    : "<div class='footer'><a class='viral' href='/'><span class='mark'>R</span>Audited with " + escapeHtml(brand) + "</a><span class='footnote'>Public proof card</span></div>";
  const notice = suspended ? "<p class='notice'>This report is unavailable while the account is suspended.</p>" : "";
  const removeHref = "/p/" + encodeURIComponent(proofId) + "/remove";
  const removal = "<div class='removal'><p class='footnote'>This report uses public website data. Business owner or privacy request? <a href='" + removeHref + "'>Request removal of this report</a>.</p></div>";
  const metaLine = [lead.niche, lead.zone, lead.country].map((v) => String(v || "").trim()).filter(Boolean).join(" | ");
  const html = "<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><meta name='color-scheme' content='dark light'><script>(function(){try{var t=localStorage.getItem('rs_theme')==='light'?'light':'dark';document.documentElement.setAttribute('data-theme',t);}catch(e){}})();function rsFlip(){var r=document.documentElement,n=r.getAttribute('data-theme')==='light'?'dark':'light';r.setAttribute('data-theme',n);try{localStorage.setItem('rs_theme',n);localStorage.setItem('rs_theme_base',n)}catch(e){}}</script><title>" + escapeHtml(lead.business_name || "Audit") + " - " + escapeHtml(brand) + " Proof</title><link rel='preconnect' href='https://fonts.googleapis.com'><link rel='stylesheet' href='https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600;700&family=Space+Grotesk:wght@600;700&display=swap'><style>" + PROOF_CSS + PROOF_THEME_CSS + "</style></head><body>" +
    "<div class='wrap'><main class='sheet'>" +
    "<header class='hero'>" +
    "<div class='brandbar'><a class='brandmark' href='/'><span class='mark'>R</span><span>" + escapeHtml(brand) + "</span></a><div class='brandbar-right'><div class='brieftag'>Website audit<br>brief</div><button type='button' class='themetog' id='themetog' onclick='rsFlip()' aria-label='Switch light or dark theme'>Theme</button></div></div>" +
    "<h1 class='biz'>" + escapeHtml(lead.business_name || "Business") + "</h1>" +
    (metaLine ? "<p class='bizmeta'>" + escapeHtml(metaLine) + "</p>" : "") +
    (chipItems.length ? "<div class='chips'>" + chipItems.join("") + "</div>" : "") +
    "<div class='scorecard'><div class='gauge' style='--v:" + score + "'><div class='gauge-in'><strong>" + score + "</strong><span>/ 100</span></div></div><div class='scoreinfo'><span class='eyebrow'>Friction score</span><strong class='verdict'>" + verdict + "</strong><span class='scorenote'>Lower is better. Based on a public page audit.</span></div></div>" +
    "</header>" +
    "<section class='body'><h2 class='k'>What this costs</h2>" + leakItems + leakPara +
    (benchmark ? "<p class='bench'>" + escapeHtml(benchmark) + "</p>" : "") +
    notice + prepared + cta +
    "</section>" +
    "<footer class='cardfoot'>" + viral + removal + "</footer>" +
    "</main></div></body></html>";
  return new Response(html, { status: suspended ? 403 : 200, headers: htmlSecurityHeaders({ "cache-control": "no-store", "x-app-brand": brand, "x-preview-tier": plan }) });
}

// Public removal page and request handler. Any visitor with the card link, or
// the business in the card, can ask for the card to be taken down. Removal is
// immediate in D1 and is recorded as an event for the owner audit trail.
async function handleProofRemovePage(env, request, proofId) {
  const brand = brandName(env);
  const lead = await env.DB.prepare("SELECT business_name, proof_id, proof_removed_at FROM leads WHERE proof_id = ?").bind(proofId).first();
  const business = lead && lead.business_name ? escapeHtml(lead.business_name) : "this business";
  const already = lead && lead.proof_removed_at;
  const body = already
    ? "<p>This report has already been removed.</p><p><a href='/'>Go to " + escapeHtml(brand) + "</a></p>"
    : "<p>Remove the public report for <strong>" + business + "</strong> from " + escapeHtml(brand) + "?</p><form method='post' action='/api/proof/remove' style='display:grid;gap:10px;max-width:360px'><input type='hidden' name='proof_id' value='" + escapeHtml(proofId) + "'><label for='reason'>Reason (optional)</label><input class='input' id='reason' name='reason' maxlength='200' placeholder='Example: business owner request'><button class='btn btn-primary' type='submit'>Remove this report</button></form><p style='font-size:12px;opacity:.75'>Removal takes effect immediately. A new audit can be created again later if needed.</p>";
  const html = "<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Remove report - " + escapeHtml(brand) + "</title><style>" + PROOF_CSS + "</style></head><body><div class='missing'><span class='mark'>R</span>" + body + "</div></body></html>";
  return new Response(html, { status: lead ? 200 : 404, headers: htmlSecurityHeaders({ "cache-control": "no-store", "x-app-brand": brand }) });
}

async function handleProofRemove(env, request) {
  const ip = String(request.headers.get("cf-connecting-ip") || "unknown");
  if (!rateLimit(ip, "proof-remove", 10, 60000)) {
    return json({ ok: false, code: "RATE_LIMITED", message: "Too many removal requests. Wait a minute, then retry." }, 429);
  }
  let proofId = "";
  let reason = "";
  let wantsJson = false;
  const contentType = String(request.headers.get("content-type") || "").toLowerCase();
  try {
    if (contentType.includes("application/json")) {
      const payload = await request.json();
      proofId = String(payload.proof_id || payload.proofId || "").trim();
      reason = String(payload.reason || "").trim().slice(0, 200);
      wantsJson = true;
    } else {
      const form = await request.formData();
      proofId = String(form.get("proof_id") || "").trim();
      reason = String(form.get("reason") || "").trim().slice(0, 200);
    }
  } catch (err) {
    return json({ ok: false, code: "INVALID_INPUT", message: "invalid request" }, 400);
  }
  if (!proofId) return json({ ok: false, code: "INVALID_INPUT", message: "proof_id is required" }, 400);
  const lead = await env.DB.prepare("SELECT id, user_id, business_name, proof_removed_at FROM leads WHERE proof_id = ?").bind(proofId).first();
  if (!lead) return json({ ok: false, code: "NOT_FOUND", message: "Report not found." }, 404);
  if (!lead.proof_removed_at) {
    await env.DB.prepare("UPDATE leads SET proof_removed_at = ? WHERE proof_id = ? AND proof_removed_at IS NULL").bind(nowIso(), proofId).run();
    try {
      await env.DB.prepare("INSERT INTO events (user_id, kind, detail, actor, action, meta_json, created_at) VALUES (?, 'proof_removed', ?, ?, 'proof.remove', ?, ?)")
        .bind(lead.user_id || null, "report removed: " + proofId + (reason ? " - " + reason : ""), "public", JSON.stringify({ proof_id: proofId, reason }), nowIso()).run();
    } catch (err) {}
  }
  if (wantsJson) return json({ ok: true, proof_id: proofId, removed: true });
  const brand = brandName(env);
  const html = "<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Report removed - " + escapeHtml(brand) + "</title><style>" + PROOF_CSS + "</style></head><body><div class='missing'><span class='mark'>R</span><p>This report has been removed.</p><p><a href='/'>Go to " + escapeHtml(brand) + "</a></p></div></body></html>";
  return new Response(html, { status: 200, headers: htmlSecurityHeaders({ "cache-control": "no-store", "x-app-brand": brand }) });
}

// ---------------------------------------------------------------- upgrades

async function handleUpgradeRequest(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "sign in to request an upgrade" }, 401);
  const plan = normalPlan(payload.plan || payload.requested_plan || "PRO");
  const method = String(payload.method || "").trim().toLowerCase().slice(0, 20);
  const transactionId = String(payload.transaction_id || payload.trx_id || "").trim().slice(0, 120);
  const cfg = await runtimeConfig(env);
  if (!cfg.PAYMENTS_ENABLED) {
    return json({ ok: false, code: "FEATURE_DISABLED", message: "Payments are disabled on this deployment." }, 403);
  }
  const methods = paymentMethods(env, cfg);
  if (transactionId) {
    const duplicate = await env.DB.prepare(
      "SELECT id FROM payments WHERE provider = ? AND trx_id = ?"
    ).bind(method || "manual", transactionId).first();
    if (duplicate) {
      return json({ ok: false, code: "DUPLICATE_TRX", message: "this TRX ID is already submitted" }, 409);
    }
  }
  await env.DB.prepare(
    "INSERT INTO upgrade_requests (user_id, email, plan, requested_plan, contact_handle, note, transaction_id, method, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)"
  ).bind(user.id, user.email, plan, plan, String(payload.contact_handle || "").slice(0, 120), String(payload.note || "").slice(0, 500), transactionId, method, nowIso()).run();
  if (transactionId) {
    try {
      await env.DB.prepare(
        "INSERT INTO payments (user_id, provider, trx_id, amount, plan_requested, status, created_at) VALUES (?, ?, ?, ?, ?, 'PENDING', ?)"
      ).bind(user.id, method || "manual", transactionId, String(payload.amount || "").slice(0, 40), plan, nowIso()).run();
    } catch (err) {
      // Payment already recorded for this TRX: the upgrade request row still stands.
    }
  }
  return json({ ok: true, status: "PENDING", transaction_id: transactionId, method, methods, user_id: user.id });
}

// ---------------------------------------------------------------- v7.2 growth

function webhookTarget(url) {
  try {
    const parsed = new URL(String(url || "").trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    if (parsed.username || parsed.password) return "";
    if (isBlockedHost(parsed.hostname)) return "";
    return parsed.toString();
  } catch (err) {
    return "";
  }
}

function fireWebhook(ctx, url, payload) {
  const target = webhookTarget(url);
  if (!target || !ctx || !ctx.waitUntil) return false;
  ctx.waitUntil(
    fetchWithSsrfGuard(target, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {})
  );
  return true;
}

// A referral pays out once, after the new user paired a device and completed a
// first live sync. The cap is five credited referrals per account.
async function creditReferral(env, user, cfg) {
  if (!user || intOrZero(user.referral_credited) === 1) return false;
  const code = String(user.referred_by || "").trim();
  if (!code) return false;
  const referrer = await env.DB.prepare("SELECT * FROM users WHERE referral_code = ?").bind(code).first();
  if (!referrer || referrer.id === user.id) return false;
  const cap = Math.max(0, cfg ? intOrZero(cfg.REFERRAL_CAP) : RUNTIME_DEFAULTS.REFERRAL_CAP);
  const bonus = Math.max(0, cfg ? intOrZero(cfg.REFERRAL_BONUS_UNLOCKS) : RUNTIME_DEFAULTS.REFERRAL_BONUS_UNLOCKS);
  if (intOrZero(referrer.referrals_count) >= cap) return false;
  let devices = 0;
  try {
    const row = await env.DB.prepare("SELECT COUNT(*) AS total FROM devices WHERE user_id = ?").bind(user.id).first();
    devices = intOrZero(row && row.total);
  } catch (err) {
    devices = 0;
  }
  if (devices < 1) return false;
  const god = normalPlan(referrer.plan) === "OWNER";
  try {
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET referral_credited = 1 WHERE id = ?").bind(user.id),
      env.DB.prepare(
        god
          ? "UPDATE users SET referrals_count = referrals_count + 1, god_bonus = god_bonus + 3 WHERE id = ?"
          : "UPDATE users SET referrals_count = referrals_count + 1, bonus_unlocks = bonus_unlocks + ? WHERE id = ?"
      ).bind(...(god ? [referrer.id] : [bonus, referrer.id])),
      env.DB.prepare(
        "INSERT OR IGNORE INTO referrals (referrer_user_id, referred_user_id, credit_kind, credit_amount, created_at) VALUES (?, ?, ?, ?, ?)"
      ).bind(referrer.id, user.id, god ? "god_unlocks" : "unlocks", god ? 3 : bonus, nowIso()),
    ]);
  } catch (err) {
    return false;
  }
  return true;
}

async function fetchPageHtml(url) {
  const target = publicUrl(url);
  try {
    const parsed = new URL(target);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    if (isBlockedHost(parsed.hostname)) return "";
  } catch (err) {
    return "";
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const response = await fetchWithSsrfGuard(target, {
      headers: { "user-agent": "RentaSweep-OwnerHunt/7.2" },
      redirect: "follow",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) return "";
    const buffer = await response.arrayBuffer();
    return new TextDecoder("utf-8").decode(buffer.slice(0, 180000));
  } catch (err) {
    return "";
  }
}

async function handleHuntOwner(env, ctx, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  const cfg = await runtimeConfig(env);
  const plan = previewPlanFor(request, user);
  const huntRollout = await readFeatureRollout(env);
  if (!featureAllowedFor(user, plan, "hunt_owner", huntRollout, true)) {
    return json({ ok: false, code: "FEATURE_DISABLED", message: "Owner hunter is disabled for this account." }, 403);
  }
  const allowed = plan === "OWNER" || (plan === "AGENCY" && huntOwnerAgencyEnabled(env, cfg));
  if (!allowed) return json({ ok: false, code: "TIER_LOCKED", message: "owner hunter is OWNER only" }, 403);
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  let lead = null;
  const leadId = intOrZero(payload.lead_id || payload.id);
  if (leadId) {
    lead = await env.DB.prepare("SELECT * FROM leads WHERE id = ? AND user_id = ?").bind(leadId, user.id).first();
  }
  const site = String(payload.url || (lead && lead.website) || "").trim();
  if (!site) return json({ ok: false, code: "INVALID_INPUT", message: "url or lead_id with a website is required" }, 400);
  const base = publicUrl(site);
  let html = "";
  const seen = new Set();
  for (const path of ["", "/about", "/team", "/leadership"]) {
    let page;
    try { page = new URL(path, base).toString(); } catch (err) { continue; }
    if (seen.has(page)) continue;
    seen.add(page);
    html += await fetchPageHtml(page);
  }
  const found = extractOwnerCandidates(html);
  const profiles = [];
  const serpKey = String(env.SERPER_API_KEY || "").trim();
  if (serpKey && found.length) {
    for (const candidate of found.slice(0, 3)) {
      const query = '"' + candidate.name + '" ' + candidate.title;
      try {
        const response = await fetch("https://google.serper.dev/search", {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": serpKey },
          body: JSON.stringify({ q: query, num: 5 }),
        });
        const data = await response.json();
        for (const item of safeList(data && data.organic).slice(0, 5)) {
          const link = String((item && item.link) || "");
          if (!/linkedin\.com|facebook\.com|instagram\.com/i.test(link)) continue;
          profiles.push({ name: candidate.name, title: candidate.title, url: link, confidence: "HIGH" });
        }
      } catch (err) {}
    }
  }
  for (const candidate of found) {
    if (profiles.length >= 12) break;
    if (profiles.some((p) => p.name === candidate.name && p.title === candidate.title)) continue;
    profiles.push({ name: candidate.name, title: candidate.title, url: "", confidence: "MEDIUM" });
  }
  if (!profiles.length) {
    return json({ ok: true, candidates: [], serp: Boolean(serpKey), message: "No leadership name found in about, team, leadership or footer text." });
  }
  if (lead) {
    const top = profiles[0];
    try {
      await env.DB.prepare(
        "UPDATE leads SET owner_name = ?, owner_title = ?, owner_confidence = ?, owner_profiles_json = ? WHERE id = ? AND user_id = ?"
      ).bind(top.name, top.title, top.confidence, JSON.stringify(profiles.slice(0, 8)), lead.id, user.id).run();
    } catch (err) {}
  }
  return json({ ok: true, candidates: profiles.slice(0, 12), serp: Boolean(serpKey) });
}

async function handlePushWebhook(env, ctx, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  const plan = previewPlanFor(request, user);
  const webhookRollout = await readFeatureRollout(env);
  if (!featureAllowedFor(user, plan, "webhooks", webhookRollout, plan === "AGENCY" || plan === "OWNER")) {
    return json({ ok: false, code: "FEATURE_DISABLED", message: "Webhooks are disabled for this account." }, 403);
  }
  if (plan !== "AGENCY" && plan !== "OWNER") {
    return json({ ok: false, code: "TIER_LOCKED", message: "webhook push requires AGENCY or OWNER" }, 403);
  }
  let payload = {};
  try { payload = await request.json(); } catch (e) { payload = {}; }
  const ids = safeList(payload.ids).map((id) => intOrZero(id)).filter((id) => id > 0).slice(0, 50);
  const target = String(payload.url || user.webhook_url || "").trim();
  if (!ids.length) return json({ ok: false, code: "INVALID_INPUT", message: "ids array is required" }, 400);
  if (!webhookTarget(target)) return json({ ok: false, code: "INVALID_INPUT", message: "a safe http or https webhook_url is required" }, 400);
  const placeholders = ids.map(() => "?").join(",");
  const rows = await env.DB.prepare(
    "SELECT id, business_name, phone, email, website, normalized_domain, zone, country, friction_score, primary_channel, outreach_url, money_leak_summary FROM leads WHERE user_id = ? AND id IN (" + placeholders + ")"
  ).bind(user.id, ...ids).all();
  if (!(rows.results || []).length) return json({ ok: false, code: "NOT_FOUND", message: "no matching leads" }, 404);
  // Never push a suppressed lead to an external CRM or webhook.
  const dncFiltered = await filterDncRows(env, user.id, rows.results || []);
  const skippedDnc = dncFiltered.excluded;
  const leads = dncFiltered.rows.map((row) => ({
    business_name: row.business_name,
    phone: row.phone,
    email: row.email,
    website: row.website,
    zone: row.zone,
    country: row.country,
    friction_score: row.friction_score,
    primary_channel: row.primary_channel,
    outreach_url: row.outreach_url,
    money_leak_summary: row.money_leak_summary,
  }));
  if (!leads.length) return json({ ok: true, pushed: 0, skipped_dnc: skippedDnc, message: "All selected leads are on your Do Not Contact list, so nothing was sent." });
  const sent = fireWebhook(ctx, target, { event: "leads.pushed", count: leads.length, skipped_dnc: skippedDnc, leads });
  return json({ ok: sent, pushed: leads.length, skipped_dnc: skippedDnc });
}

async function handleReferrals(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  let credits = [];
  try {
    const rows = await env.DB.prepare(
      "SELECT referred_user_id, credit_kind, credit_amount, created_at FROM referrals WHERE referrer_user_id = ? ORDER BY created_at DESC LIMIT 20"
    ).bind(user.id).all();
    credits = rows.results || [];
  } catch (err) {
    credits = [];
  }
  const cfg = await runtimeConfig(env);
  return json({
    ok: true,
    code: String(user.referral_code || ""),
    count: intOrZero(user.referrals_count),
    cap: Math.max(0, intOrZero(cfg.REFERRAL_CAP)),
    credited: intOrZero(user.referrals_count) > 0,
    credits,
  });
}

// ---------------------------------------------------------------- user tools

async function handleLeadsAddManual(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (err) {
    return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400);
  }
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (isAccountOnHold(user)) return accountOnHoldResponse();
  const cfg = await runtimeConfig(env);
  const plan = previewPlanFor(request, user);
  const quota = quotaFor(plan, user, cfg);
  const rawUrl = String(payload.url || "").trim().slice(0, 500);
  const targetUrl = rawUrl ? publicUrl(rawUrl) : "";
  const businessName = String(payload.business_name || payload.name || "").trim().slice(0, 160) || (targetUrl ? normalizedDomain(targetUrl) : "");
  if (!targetUrl && !businessName) {
    return json({ ok: false, code: "INVALID_INPUT", message: "url or business_name is required" }, 400);
  }
  const city = String(payload.city || payload.zone || "").trim().slice(0, 80);
  const country = String(payload.country || "").trim().slice(0, 80);
  const niche = String(payload.niche || "").trim().slice(0, 80);
  const phone = String(payload.phone || "").trim().slice(0, 40);
  const manualEmail = String(payload.email || "").trim().slice(0, 160);
  // BE-22: deduplicate before checking quota. An update of an existing lead is
  // not a new unlock and must not consume quota or the GOD-TIER allowance.
  const placeKey = String(payload.place_id || targetUrl || (businessName + "|" + city + "|" + phone).toLowerCase());
  const placeHash = await sha256Hex(placeKey);
  const existingLead = await env.DB.prepare("SELECT id FROM leads WHERE user_id = ? AND place_hash = ?").bind(user.id, placeHash).first();
  const isNewLead = !existingLead;
  const manualDomain = normalizedDomain(targetUrl);
  const suppressed = await dncBlocked(env, user.id, manualDomain || normalizedDomain(businessName), phone);
  if (isNewLead && suppressed) {
    return json({ ok: false, code: "DNC_SUPPRESSED", message: "This business is on your Do Not Contact list. Remove the DNC entry on Tools before adding it." }, 409);
  }
  const usageBefore = await usageSnapshot(env, plan, user, cfg);
  if (isNewLead && quota.remaining === 0) {
    return json({ ok: false, code: "QUOTA_EXCEEDED", message: "Your quota is used up. Upgrade to unlock more leads." }, 403);
  }
  if (isNewLead && usageBefore.burst_limit != null && usageBefore.burst_remaining === 0) {
    return json({ ok: false, code: "BURST_LIMIT", message: "You reached the rolling discovery limit for now. Wait for the " + usageBefore.burst_window_hours + " hour window to roll, or upgrade for a higher allowance.", retry_after: usageBefore.burst_window_hours * 3600 }, 429);
  }
  let facts = {
    site_url: "", fetched: false, http_status: null, ssl_ok: false, mobile_ready: false,
    load_seconds: 0, conversion_path: "none", ad_pixels: [], schema_types: [], missing_ai_schema: true,
  };
  let html = "";
  if (targetUrl) {
    const live = await auditExternal(targetUrl);
    facts = live.facts || facts;
    html = live.html || "";
    if (String(facts.error || "").startsWith("SSRF_BLOCKED")) {
      return json({ ok: false, code: "INVALID_INPUT", message: "URL is not allowed" }, 400);
    }
  }
  const preset = channelsForCountry(country);
  const phoneInfo = classifyPhone(phone, country);
  const phoneValue = phoneInfo.e164 || phone;
  const links = facts.channel_links || {};
  const whatsappVerified = Boolean(links.whatsapp);
  const primary = pickPrimaryChannel(links, preset, phoneInfo.type);
  const verified = Object.keys(links);
  const channels = Array.from(new Set([...verified, ...preset])).slice(0, 8);
  const reception = isMobileType(phoneInfo.type) ? "" : phoneInfo.e164;
  const secondary = String(payload.secondary_phone || "").trim().slice(0, 40);
  const liveArchetype = detectArchetype(html, niche, targetUrl || businessName);
  const scored = scoreLead({
    ...facts, name: businessName, business_name: businessName, niche, zone: city, country,
    track: "Track B", primary_channel: primary, phone: phoneValue, archetype: liveArchetype,
  });
  const audit = auditLead(
    { ...facts, name: businessName, niche, zone: city, country, track: "Track B", primary_channel: primary, phone: phoneValue, phone_type: phoneInfo.type, reception_number: reception, secondary_phone: secondary, whatsapp_verified: whatsappVerified, archetype: liveArchetype },
    { html, dead_links: facts.dead_links, audited_at: nowIso() }
  );
  const leadIsGod = scored.god === true || scored.tier_label === "GOD-TIER";
  if (leadIsGod && isNewLead) {
    const godLimit = godLimitFor(plan, user, cfg);
    if (godLimit >= 0 && intOrZero(user.god_tier_used) >= godLimit) {
      return json({ ok: false, code: "GOD_TIER_LIMIT", message: "GOD-TIER limit reached." }, 403);
    }
  }
  const proofId = "pf_" + placeHash.slice(0, 16);
  const defects = defectList(scored).map((item) => ({ code: item[0], label: item[1] }));
  for (const tag of audit.defects || []) {
    if (!defects.some((d) => d.code === tag.code)) {
      defects.push({ code: tag.code, label: String(tag.code || "").replace(/_/g, " ").toLowerCase() });
    }
  }
  const branchId = intOrZero(user.branch_id) || null;
  const now = nowIso();
  const domain = normalizedDomain(targetUrl || facts.site_url || "");
  const rating = parseFloat(facts.rating || payload.rating || 0) || 0;
  const reviews = intOrZero(payload.reviews || payload.reviews_count || facts.reviews_count);
  const columns = [
    "user_id", "branch_id", "place_hash", "proof_id", "business_name", "niche", "country", "zone", "track",
    "is_god_tier", "website", "normalized_domain", "phone", "primary_channel", "channels_json", "email", "rating",
    "reviews_count", "friction_score", "defect_flags_json", "score_breakdown_json", "ttfb_ms", "tier", "capability_tier",
    "leak_summary", "phone_type", "reception_number", "secondary_phone", "tech_stack", "outreach_url", "money_leak_summary",
    "place_id", "status", "payload_json", "first_seen_at", "last_audited_at", "score_delta", "synced_at",
  ];
  const values = [
    user.id, branchId, placeHash, proofId, businessName, niche, country, city, "Track B",
    leadIsGod ? 1 : 0, String(facts.site_url || targetUrl || "").slice(0, 300), domain, String(phoneValue || "").slice(0, 40),
    primary, JSON.stringify(channels), manualEmail, rating, reviews, intOrZero(scored.friction_score),
    JSON.stringify(defects), JSON.stringify({ weights: DEFECT_WEIGHTS, audit_tags: audit.defect_codes || [], dead_links: audit.dead_links || [], tech_stack: audit.tech_stack || "" }),
    intOrZero(facts.ttfb_ms), String(payload.tier || scored.tier || ""), String(scored.capability_tier || ""),
    String(audit.money_leak_summary || scored.leak_summary || ""), String(phoneInfo.type || "UNKNOWN"), reception, secondary,
    audit.tech_stack || "", audit.outreach_url || "", String(audit.money_leak_summary || ""), String(payload.place_id || placeHash).slice(0, 200),
    "LOCKED", JSON.stringify({ ...scored, audit, manual: true, whatsapp_verified: whatsappVerified, social_profiles: audit.social_profiles || [], niche_findings: audit.niche_findings || [], niche_detected: audit.niche_detected || "", business_profile_url: businessProfileUrl(payload.place_id) }), now, now, 0, now,
  ];
  const updateColumns = columns.slice(1).map((col) => col + " = excluded." + col).join(", ");
  await env.DB.prepare(
    "INSERT INTO leads (" + columns.join(", ") + ") VALUES (" + columns.map(() => "?").join(", ") + ") " +
      "ON CONFLICT(user_id, place_hash) DO UPDATE SET " + updateColumns
  ).bind(...values).run();
  // Bill only first acceptance of a unique lead. The ledger idempotency key and
  // the guarded atomic update make retries and parallel requests safe.
  let charged = false;
  let usageAfter = usageBefore;
  if (isNewLead) {
    const idemKey = "lead_accept:" + user.id + ":" + placeHash;
    let ledgerClaimed = false;
    const claim = await recordUsageEvent(env, {
      userId: user.id, branchId, eventType: "lead_accepted", leadId: null, idempotencyKey: idemKey,
      meta: { source: "add_manual", website: String(targetUrl || "").slice(0, 200), place_hash: placeHash, god: leadIsGod },
    });
    ledgerClaimed = claim.recorded;
    const bump = await bumpUsageGuarded(env, plan, user, cfg, 1, leadIsGod ? 1 : 0);
    if (!bump.ok && ledgerClaimed) {
      try { await env.DB.prepare("DELETE FROM usage_ledger WHERE idempotency_key = ?").bind(idemKey).run(); } catch (err) {}
    }
    if (!bump.ok && claim.available) {
      await env.DB.prepare("DELETE FROM leads WHERE user_id = ? AND place_hash = ?").bind(user.id, placeHash).run();
      const freshUser = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
      const godLimitNow = godLimitFor(plan, freshUser || user, cfg);
      const code = leadIsGod && godLimitNow >= 0 && intOrZero((freshUser || user).god_tier_used) >= godLimitNow ? "GOD_TIER_LIMIT" : "QUOTA_EXCEEDED";
      return json({ ok: false, code, message: code === "GOD_TIER_LIMIT" ? "GOD-TIER limit reached as this lead was saved." : "Your quota was used by another request just now. Retry or upgrade to unlock more leads." }, 403);
    }
    if (!bump.ok && !claim.available) {
      // Very old schema without the ledger: fall back to the atomic unguarded bump.
      await bumpUsage(env, user, plan, 1, leadIsGod ? 1 : 0);
    }
    charged = ledgerClaimed || bump.ok;
    const freshUser = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
    usageAfter = await usageSnapshot(env, plan, freshUser || user, cfg);
  }
  const row = await env.DB.prepare("SELECT " + LEAD_SELECT_COLUMNS + " FROM leads WHERE user_id = ? AND place_hash = ?")
    .bind(user.id, placeHash)
    .first();
  if (isNewLead && charged && row && row.id) {
    try { await env.DB.prepare("UPDATE usage_ledger SET lead_id = ? WHERE idempotency_key = ?").bind(row.id, "lead_accept:" + user.id + ":" + placeHash).run(); } catch (err) {}
  }
  return json({
    ok: true,
    created: isNewLead,
    duplicate: !isNewLead,
    lead: row,
    id: row ? row.id : null,
    proof_id: proofId,
    friction_score: intOrZero(scored.friction_score),
    audit: {
      friction_score: intOrZero(scored.friction_score),
      leak_summary: audit.money_leak_summary || scored.leak_summary || "",
      defect_codes: audit.defect_codes || [],
      money_leaks: (audit.defects || []).map((d) => ({ code: d.code, impact: d.impact })),
    },
    quota: { plan, remaining: usageAfter.remaining, daily_used: usageAfter.daily_used, monthly_used: usageAfter.monthly_used },
    usage: usageAfter,
    charged,
  });
}

async function handleLeadsDelete(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (err) {
    return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400);
  }
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  if (!Array.isArray(payload.ids)) {
    return json({ ok: false, code: "INVALID_INPUT", message: "ids array is required" }, 400);
  }
  if (payload.ids.length > 100) {
    return json({ ok: false, code: "INVALID_INPUT", message: "ids supports at most 100 items" }, 400);
  }
  const ids = Array.from(new Set(payload.ids.map((id) => intOrZero(id)).filter((id) => id > 0)));
  if (!ids.length) return json({ ok: true, deleted: 0 });
  const statements = ids.map((id) => env.DB.prepare("DELETE FROM leads WHERE id = ? AND user_id = ?").bind(id, user.id));
  const results = await env.DB.batch(statements);
  let deleted = 0;
  for (const result of results || []) deleted += intOrZero(result.meta && result.meta.changes);
  return json({ ok: true, deleted });
}

async function handleUpgradesMine(env, request) {
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  const upgradeRequests = (await env.DB.prepare(
    "SELECT * FROM upgrade_requests WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100"
  ).bind(user.id).all()).results || [];
  const payments = (await env.DB.prepare(
    "SELECT * FROM payments WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100"
  ).bind(user.id).all()).results || [];
  return json({ ok: true, upgrade_requests: upgradeRequests, payments });
}

async function handleDeviceRevoke(env, request) {
  if (!rateLimit(request.headers.get("cf-connecting-ip") || "unknown", "device-revoke", 20, 60000)) {
    return json({ ok: false, code: "RATE_LIMITED", message: "Too many device changes. Wait a minute, then retry.", retry_after: 60 }, 429);
  }
  let payload = {};
  try { payload = await request.json(); } catch (err) {
    return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400);
  }
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  const deviceHash = String(payload.device_hash || payload.device_id || "").trim();
  if (!deviceHash) return json({ ok: false, code: "INVALID_INPUT", message: "device_hash is required" }, 400);
  const result = await env.DB.prepare(
    "UPDATE devices SET revoked_at = ? WHERE user_id = ? AND (device_hash = ? OR device_id = ?) AND revoked_at IS NULL"
  ).bind(nowIso(), user.id, deviceHash, deviceHash).run();
  return json({ ok: true, revoked: intOrZero(result.meta && result.meta.changes) });
}

async function handleAuthProfile(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (err) {
    return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400);
  }
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  const name = String(payload.name || "").trim().slice(0, 80);
  if (!name) return json({ ok: false, code: "INVALID_INPUT", message: "name is required" }, 400);
  await env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, user.id).run();
  return json({ ok: true, email: user.email, name });
}

async function handleTestWebhook(env, request) {
  let payload = {};
  try { payload = await request.json(); } catch (err) {
    return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400);
  }
  const user = await sessionUser(env, request);
  if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
  const plan = previewPlanFor(request, user);
  const webhookTestRollout = await readFeatureRollout(env);
  if (!featureAllowedFor(user, plan, "webhooks", webhookTestRollout, plan === "AGENCY" || plan === "OWNER")) {
    return json({ ok: false, code: "FEATURE_DISABLED", message: "Webhooks are disabled for this account." }, 403);
  }
  if (plan !== "AGENCY" && plan !== "OWNER") {
    return json({ ok: false, code: "TIER_LOCKED", message: "webhook test requires AGENCY or OWNER" }, 403);
  }
  const target = webhookTarget(String(payload.url || user.webhook_url || "").trim());
  if (!target) return json({ ok: false, code: "INVALID_INPUT", message: "a safe http or https webhook_url is required" }, 400);
  const ping = { event: "webhook.test", timestamp: nowIso() };
  try {
    const response = await fetchWithSsrfGuard(target, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(ping),
    });
    return json({ ok: true, sent: true, status: response.status, ping });
  } catch (err) {
    const message = String(err && err.message ? err.message : err);
    if (message.startsWith("SSRF_BLOCKED")) {
      return json({ ok: false, code: "INVALID_INPUT", message: "blocked webhook host" }, 400);
    }
    return json({ ok: false, code: "WEBHOOK_FAILED", message: "webhook ping failed" }, 502);
  }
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

import { hqHtml, notFoundHtml, staticAssets } from "./html_assets.js";
import { installerSh as installerShAsset, installerPs1 as installerPs1Asset } from "./installer_assets.js";
import {
  AUDIT_RULE_REGISTRY,
  AUDIT_RULES_VERSION,
  INDUSTRY_KEYWORDS,
  INDUSTRY_LABELS,
  assessSocialActivity,
  auditLead,
  detectArchetype,
  findingApplicability,
  benchmarkLine,
  brokenLinks,
  buildOutreachUrl,
  businessProfileUrl,
  classifyPhone,
  detectIndustry,
  detectTechStack,
  extractChannelLinks as extractEngineChannelLinks,
  extractOwnerCandidates,
  extractPhoneCandidates,
  extractSocialProfiles,
  hasPackPreset,
  isMobileType,
  pickPrimaryChannel,
  rankChannels,
  MONEY_LEAK_TEXT,
  whatsappState,
} from "./audit_engine.js";

async function enforceCsrf(env, request, path) {
  if (!["POST", "PATCH", "PUT", "DELETE"].includes(request.method)) return null;
  const cookie = request.headers.get("cookie") || "";
  if (!/(?:^|;\s*)rs_session=/.test(cookie)) return null;
  const secret = String(env.ADMIN_SECRET || "").trim();
  const adminHeader = String(request.headers.get("x-admin-secret") || "").trim();
  if (secret && adminHeader && timingSafeEqual(secret, adminHeader)) return null;
  const url = new URL(request.url);
  const signedRoutes = ["/api/leads/sync", "/api/ingest", "/api/leads/sync", "/api/dnc", "/api/session", "/api/score-and-filter"];
  if (signedRoutes.includes(path)) {
    if (String(url.searchParams.get("signature") || "").trim()) return null;
    try {
      const copy = request.clone();
      const body = await copy.json();
      if (body && String(body.signature || "").trim()) return null;
    } catch (err) {}
  }
  const allowed = new Set();
  try { allowed.add(new URL(request.url).origin); } catch (err) {}
  if (env.PUBLIC_ORIGIN) {
    try { allowed.add(new URL(String(env.PUBLIC_ORIGIN)).origin); } catch (err) {}
  }
  const reject = () => json({ ok: false, code: "CSRF_REJECTED", message: "Cross-site request rejected." }, 403);
  const originHeader = String(request.headers.get("origin") || "").trim();
  const refererHeader = String(request.headers.get("referer") || "").trim();
  let source = "";
  if (originHeader) {
    try { source = new URL(originHeader).origin; } catch (err) { return reject(); }
  } else if (refererHeader) {
    try { source = new URL(refererHeader).origin; } catch (err) { return reject(); }
  }
  if (!source || !allowed.has(source)) return reject();
  if (originHeader && refererHeader) {
    try {
      if (!allowed.has(new URL(refererHeader).origin)) return reject();
    } catch (err) {
      return reject();
    }
  }
  return null;
}

async function applyApiBodyLimit(request, path) {
  if (!["POST", "PATCH", "PUT", "DELETE"].includes(request.method)) return { request };
  const maxBytes = path === "/api/admin/packs" ? 5 * 1024 * 1024 : 256 * 1024;
  const declared = parseInt(request.headers.get("content-length") || "", 10);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { response: json({ ok: false, code: "PAYLOAD_TOO_LARGE", message: "Request body too large." }, 413) };
  }
  let buffer = new ArrayBuffer(0);
  try {
    buffer = await request.arrayBuffer();
  } catch (err) {
    buffer = new ArrayBuffer(0);
  }
  if (buffer.byteLength > maxBytes) {
    return { response: json({ ok: false, code: "PAYLOAD_TOO_LARGE", message: "Request body too large." }, 413) };
  }
  const init = { method: request.method, headers: request.headers };
  if (buffer.byteLength > 0) init.body = buffer;
  return { request: new Request(request.url, init) };
}

async function handleApi(env, ctx, request) {
  const url = new URL(request.url);
  const path = url.pathname;
  const cfg = await runtimeConfig(env);
  if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method) && !path.startsWith("/api/admin") && cfg.MAINTENANCE_MODE) {
    return json({ ok: false, code: "MAINTENANCE_MODE", message: "Service is under maintenance. Try again shortly." }, 503);
  }
  const csrfBlocked = await enforceCsrf(env, request, path);
  if (csrfBlocked) return csrfBlocked;

  if (request.method === "GET" && path === "/api/health") {
    return json({ ok: true, service: "rentasweep", version: String(env.LATEST_VERSION || "1.1.0"), sandbox: "ok" });
  }
  if (request.method === "GET" && path === "/api/cli/version") {
    return json({ ok: true, build: CLI_BUILD_ID, version: String(env.LATEST_VERSION || "1.0.0"), url: "/cli/rentasweep-client.tar.gz", sha256: CLI_BUNDLE_SHA256 });
  }
  if (request.method === "GET" && path === "/api/config") {
    const proPrice = String(cfg.PRICE_PRO || "$29/mo");
    const agencyPrice = String(cfg.PRICE_AGENCY || "$79/mo");
    const flags = {
      PAYMENTS_ENABLED: cfg.PAYMENTS_ENABLED,
      PUBLIC_SIGNUP_ENABLED: cfg.PUBLIC_SIGNUP_ENABLED,
      EMAIL_AUTH_ENABLED: Boolean(cfg.EMAIL_AUTH_ENABLED),
      HUNT_OWNER_AGENCY_ENABLED: huntOwnerAgencyEnabled(env, cfg),
    };
    const configRollout = await readFeatureRollout(env);
    return json({
      ok: true,
      brand: brandName(env),
      latest_version: String(env.LATEST_VERSION || "1.1.0"),
      support_email: String(cfg.SUPPORT_EMAIL || ""),
      payment_instructions: String(cfg.PAYMENT_INSTRUCTIONS || "Pick a payment rail, send the amount for your plan, then submit the transaction ID in the upgrade dialog."),
      socials: {
        ig: validSocialUrl(cfg.SOCIAL_IG_URL),
        x: validSocialUrl(cfg.SOCIAL_X_URL),
        tt: validSocialUrl(cfg.SOCIAL_TT_URL),
        yt: validSocialUrl(cfg.SOCIAL_YT_URL),
      },
      payment_methods: paymentMethods(env, cfg),
      payment_rails: paymentRails(env, cfg),
      checkout_url: String(env.CHECKOUT_URL || ""),
      payments_enabled: cfg.PAYMENTS_ENABLED,
      email_auth_enabled: flags.EMAIL_AUTH_ENABLED,
      maintenance_mode: cfg.MAINTENANCE_MODE,
      update_notice: String(cfg.UPDATE_NOTICE || ""),
      // The v2 portal reads uppercase plan keys through RS.priceOf(). Lowercase
      // keys stay for older clients and billing config parity.
      prices: { FREE: "$0", PRO: proPrice, AGENCY: agencyPrice, pro: proPrice, agency: agencyPrice },
      plans: planCatalog(cfg, configRollout),
      features: FEATURE_CATALOG.map((f) => ({ key: f.key, label: f.label, description: f.description, tiers: configRollout[f.key] })),
      feature_labels: FEATURE_STATE_LABELS,
      feature_flags: flags,
      flags: {
        payments_enabled: flags.PAYMENTS_ENABLED,
        public_signup_enabled: flags.PUBLIC_SIGNUP_ENABLED,
        email_auth_enabled: flags.EMAIL_AUTH_ENABLED,
        hunt_owner_agency_enabled: flags.HUNT_OWNER_AGENCY_ENABLED,
      },
    });
  }
  if (request.method === "GET" && path === "/api/suggest") {
    const kind = String(url.searchParams.get("kind") || "niche").toLowerCase();
    const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
    const cc = String(url.searchParams.get("country") || "").trim().toUpperCase();
    if (kind === "niche") {
      await ensureTaxonomySeed(env);
      const rows = (await env.DB.prepare("SELECT item_key, label FROM taxonomy_items WHERE COALESCE(status,'active') = 'active' ORDER BY label").all()).results || [];
      let known = [];
      try {
        known = (await env.DB.prepare("SELECT value, uses FROM search_knowledge WHERE kind = 'niche' ORDER BY uses DESC, updated_at DESC LIMIT 300").all()).results || [];
      } catch (err) { known = []; }
      const uses = new Map();
      for (const row of known) uses.set(String(row.value || "").toLowerCase(), intOrZero(row.uses));
      const pool = [...known.map((row) => String(row.value || "")), ...NICHE_SUGGESTIONS, ...rows.map((row) => String(row.label || ""))];
      for (const row of rows) {
        for (const kw of safeList(INDUSTRY_KEYWORDS[row.item_key] || [])) if (String(kw).length >= 5) pool.push(String(kw));
      }
      const seen = new Set();
      const unique = pool.filter((x) => { const k = x.trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; });
      const matched = unique.filter((x) => !q || x.toLowerCase().includes(q));
      matched.sort((a, b) => Number(!a.toLowerCase().startsWith(q)) - Number(!b.toLowerCase().startsWith(q)) || (uses.get(b.toLowerCase()) || 0) - (uses.get(a.toLowerCase()) || 0) || a.localeCompare(b));
      return json({ ok: true, kind, suggestions: matched.slice(0, 12).map((x) => ({ value: x, label: x })) });
    }
    if (kind === "place" || kind === "city" || kind === "area") {
      const cityOnly = kind === "city";
      const packs = (await env.DB.prepare("SELECT slug, name, pack_json FROM country_packs WHERE COALESCE(status,'active') NOT IN ('archived','draft')").all()).results || [];
      let known = [];
      try {
        known = (await env.DB.prepare("SELECT kind, value, country_code, uses FROM search_knowledge WHERE kind IN ('place','city','country') ORDER BY uses DESC, updated_at DESC LIMIT 300").all()).results || [];
      } catch (err) { known = []; }
      const pool = [];
      const addPool = (name, code, uses, type, city, aliases) => {
        const clean = String(name || "").trim();
        if (!clean) return;
        const cityName = String(city || "").trim();
        const hay = [clean, cityName, String(aliases || "")].join(" ").toLowerCase();
        pool.push({ name: clean, city: cityName, code: code || "", uses: uses || 0, type, hay });
      };
      for (const row of known) {
        const code = String(row.country_code || "").toUpperCase();
        if (cc && code !== cc) continue;
        const rowKind = String(row.kind || "").toLowerCase();
        const name = String(row.value || "").trim();
        if (!name) continue;
        const type = rowKind === "city" ? "city" : "area";
        if (cityOnly && type !== "city") continue;
        if (rowKind === "country") continue;
        addPool(name, code.length === 2 ? code : "", intOrZero(row.uses) + 1000, type, "", "");
      }
      for (const row of packs) {
        let pack = {};
        try { pack = JSON.parse(row.pack_json || "{}") || {}; } catch (err) { pack = {}; }
        const slugTokens = String(row.slug || "").toLowerCase().split("_");
        const slugCode = String(slugTokens[slugTokens.length - 1] || "").toUpperCase();
        const firstCode = String(slugTokens[0] || "").toUpperCase();
        const packCode = /^[A-Za-z]{2}$/.test(String(pack.country_code || "")) ? String(pack.country_code).toUpperCase() : "";
        const code = /^[A-Z]{2}$/.test(slugCode) ? slugCode : /^[A-Z]{2}$/.test(firstCode) ? firstCode : packCode;
        if (cc && code !== cc) continue;
        const packCity = String(pack.city || "").trim();
        addPool(packCity, code, 0, "city", "", String(pack.region || ""));
        const seenCities = new Set(packCity ? [packCity.toLowerCase()] : []);
        for (const zone of (pack.zones || [])) {
          const name = String((zone && zone.name) || "").trim();
          const zoneCity = String((zone && zone.city) || packCity || "").trim();
          const aliases = [zone && zone.label, zone && zone.region, zone && zone.district_type, pack.name, pack.country].filter(Boolean).join(" ");
          if (zoneCity && !seenCities.has(zoneCity.toLowerCase())) {
            seenCities.add(zoneCity.toLowerCase());
            addPool(zoneCity, code, 0, "city", "", String(pack.name || ""));
          }
          if (!name) continue;
          if (!cityOnly) addPool(name, code, 0, "area", zoneCity, aliases);
        }
      }
      const matched = pool.filter((x) => !q || x.hay.includes(q));
      const rank = (x) => {
        const low = x.name.toLowerCase();
        if (low === q) return 0;
        if (low.startsWith(q)) return 1;
        return 2;
      };
      matched.sort((a, b) => rank(a) - rank(b) || (b.uses || 0) - (a.uses || 0) || a.name.localeCompare(b.name) || a.type.localeCompare(b.type));
      const seen = new Set();
      const suggestions = [];
      for (const x of matched) {
        const extra = x.type === "city" ? " (city)" : x.city && x.city.toLowerCase() !== x.name.toLowerCase() ? " (" + x.city + ")" : "";
        const label = (cc ? x.name : x.name + (x.code ? ", " + x.code : "")) + extra;
        const value = cc || !x.code ? x.name : x.name + ", " + x.code;
        const key = (value + "|" + x.type).toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        suggestions.push({ value, label, country: x.code, country_code: x.code, type: x.type });
        if (suggestions.length >= 20) break;
      }
      return json({ ok: true, kind: cityOnly ? "city" : "place", suggestions });
    }
    return json({ ok: true, kind, suggestions: [] });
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
    if (action === "session") {
      return handleSession(env, ctx, new Request(request.url, { method: "POST", body: JSON.stringify(body), headers: request.headers }));
    }
    if (action === "billing") {
      return json({ ok: true, billing_config: billingConfig(env, "FREE", cfg) });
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
      const legacyIp = String(request.headers.get("cf-connecting-ip") || "unknown");
      if (!rateLimit(legacyIp, "legacy-consume", 30, 60000)) {
        return json({ ok: false, code: "RATE_LIMITED", error: "too many legacy quota calls, wait a minute", retry_after: 60 }, 429);
      }
      const legacySignature = String(body.signature || "").trim();
      if (legacySignature) {
        const legacySecret = await signingSecretFor(env, request, body);
        if (!legacySecret) return json({ ok: false, error: "Signing secret is not configured" }, 503);
        const expected = await hmacHex(legacySecret, canonical(unsignedBody(body)));
        if (!constantEqual(expected, legacySignature)) return json({ ok: false, error: "signature rejected" }, 401);
        if (!signedTimestampFresh(body.timestamp)) return json({ ok: false, error: "request timestamp outside the 15 minute window" }, 401);
      } else if (String(env.ENFORCE_LEGACY_CONSUME_SIGNATURE || "").trim().toLowerCase() === "true") {
        return json({ ok: false, code: "SIGNATURE_REQUIRED", error: "signed consume_quota request required" }, 401);
      }
      const user = await findUser(env, body.email, body.license_key);
      if (!user) return json({ ok: false, error: "user not found" }, 404);
      const plan = normalPlan(user.plan);
      const requested = Math.max(0, intOrZero(body.leads_used));
      const reportId = String(body.request_id || body.nonce || "").trim().slice(0, 120);
      const reportHash = reportId ? (await sha256Hex(reportId)).slice(0, 32) : (Date.now() + ":" + randomHex(8).slice(0, 10));
      let billable = requested;
      if (requested > 0) {
        const ledger = await recordUsageEvent(env, {
          userId: user.id,
          branchId: user.branch_id,
          eventType: "lead_accepted",
          meter: "accepted_unique_leads",
          quantity: requested,
          idempotencyKey: "legacy_consume:" + user.id + ":" + reportHash,
          meta: { source: "legacy_consume_quota", device_id: String(body.device_id || "").slice(0, 80) },
        });
        if (ledger.available && !ledger.recorded) billable = 0;
      }
      let usage;
      if (billable > 0) {
        const legacyGod = Math.max(0, intOrZero(body.god_count));
        const bump = await bumpUsageGuarded(env, plan, user, cfg, billable, legacyGod);
        if (!bump.ok) {
          // Admission failed: release this request's idempotency claim so a
          // retry after an upgrade or refund can be charged normally.
          try { await env.DB.prepare("DELETE FROM usage_ledger WHERE idempotency_key = ?").bind("legacy_consume:" + user.id + ":" + reportHash).run(); } catch (err) {}
          const godLimitNow = godLimitFor(plan, user, cfg);
          const code = legacyGod > 0 && godLimitNow >= 0 && intOrZero(user.god_tier_used) >= godLimitNow ? "GOD_TIER_LIMIT" : "QUOTA_EXCEEDED";
          return json({ ok: false, code, message: code === "GOD_TIER_LIMIT" ? "GOD-TIER limit reached as this request was charged." : "Your lead allowance is used up. Nothing was charged." }, 403);
        }
        usage = { daily_used: bump.quota.dailyUsed, monthly_used: bump.quota.monthlyUsed };
      } else {
        usage = { daily_used: quotaFor(plan, user, cfg).dailyUsed, monthly_used: quotaFor(plan, user, cfg).monthlyUsed };
      }
      const freshLegacy = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
      const quota = quotaFor(plan, freshLegacy || { ...user, ...usage }, cfg);
      return json({
        ok: true,
        leads_used: usage.daily_used,
        monthly_used: usage.monthly_used,
        authority: "shared_quota_v1",
        charged: billable,
        sweeps_today: 0,
        bound_devices: deviceLimitFor(user, cfg),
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
  if (request.method === "POST" && path === "/api/ingest") {
    // Alias kept for CLI builds that call the ingest route by its short name.
    try {
      return await handleLeadsSync(env, ctx, request);
    } catch (e) {
      return json({ ok: false, code: "INTERNAL", message: "lead sync failed, retry shortly" }, 500);
    }
  }
  if (request.method === "POST" && path === "/api/leads/hunt-owner") {
    return handleHuntOwner(env, ctx, request);
  }
  if (request.method === "POST" && path === "/api/leads/push-webhook") {
    return handlePushWebhook(env, ctx, request);
  }
  if (request.method === "POST" && path === "/api/leads/test-webhook") {
    return handleTestWebhook(env, request);
  }
  if (request.method === "POST" && path === "/api/leads/add-manual") {
    return handleLeadsAddManual(env, request);
  }
  if (request.method === "POST" && path === "/api/leads/delete") {
    return handleLeadsDelete(env, request);
  }
  if (request.method === "GET" && path === "/api/leads/export") {
    return handleLeadsExport(env, request);
  }
  if (request.method === "GET" && path === "/api/referrals") {
    return handleReferrals(env, request);
  }
  if (request.method === "POST" && path === "/api/leads/bulk") {
    return handleLeadsBulk(env, request);
  }
  if (request.method === "POST" && path === "/api/leads/pitch") {
    return handleLeadsPitch(env, request);
  }
  if (request.method === "GET" && /^\/api\/leads\/\d+$/.test(path)) {
    return handleLeadGet(env, request, path.split("/").pop());
  }
  if (request.method === "POST" && path === "/api/leads/audit") {
    return handleLeadAudit(env, request);
  }
  if (request.method === "GET" && path === "/api/audit-rules") {
    return json({
      ok: true,
      version: AUDIT_RULES_VERSION,
      industries: Object.entries(INDUSTRY_LABELS).map(([id, label]) => ({ id, label })),
      rules: AUDIT_RULE_REGISTRY,
    });
  }
  if (request.method === "GET" && path === "/api/leads") {
    return handleLeadsList(env, request);
  }
  if (request.method === "GET" && path === "/api/upgrades/mine") {
    return handleUpgradesMine(env, request);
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
  if (request.method === "POST" && path === "/api/dnc/delete") {
    return handleDncDelete(env, request);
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
    const user = await sessionUser(env, request);
    if (!user) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
    const placeHash = String(payload.place_hash || "").trim();
    const proofId = String(payload.proof_id || "").trim();
    const status = String(payload.status || "").trim();
    // Only fields present in the request body are changed. Omitting note or
    // deal_value keeps the stored value instead of erasing it.
    const hasNote = Object.prototype.hasOwnProperty.call(payload, "note");
    const hasDealValue = Object.prototype.hasOwnProperty.call(payload, "deal_value");
    const hasDealCurrency = Object.prototype.hasOwnProperty.call(payload, "deal_currency");
    if (!PIPELINE_STATUSES.includes(status)) return json({ ok: false, code: "INVALID_INPUT", error: "invalid status" }, 400);
    const conditions = ["user_id = ?"];
    const binds = [user.id];
    if (placeHash) { conditions.push("place_hash = ?"); binds.push(placeHash); }
    else if (proofId) { conditions.push("proof_id = ?"); binds.push(proofId); }
    else if (payload.id) { conditions.push("id = ?"); binds.push(intOrZero(payload.id)); }
    else return json({ ok: false, code: "INVALID_INPUT", error: "place_hash, proof_id or id required" }, 400);
    const where = conditions.join(" AND ");
    const existing = await env.DB.prepare("SELECT pitched_at, notes, deal_value, deal_currency, tags_json FROM leads WHERE " + where).bind(...binds).first();
    const hasTags = Object.prototype.hasOwnProperty.call(payload, "tags");
    let tags = [];
    try { tags = JSON.parse((existing && existing.tags_json) || "[]"); } catch (err) { tags = []; }
    if (!Array.isArray(tags)) tags = [];
    if (hasTags) {
      const incomingTags = Array.isArray(payload.tags) ? payload.tags : [];
      const clean = [];
      for (const rawTag of incomingTags.slice(0, 12)) {
        const value = String(rawTag || "").trim().slice(0, 24);
        if (value && !clean.includes(value)) clean.push(value);
      }
      tags = clean;
    }
    const note = hasNote ? String(payload.note || "").trim().slice(0, 500) : String((existing && existing.notes) || "");
    const dealValue = hasDealValue ? (parseFloat(payload.deal_value) || 0) : (parseFloat(existing && existing.deal_value) || 0);
    const dealCurrency = hasDealCurrency ? String(payload.deal_currency || "").slice(0, 8) : String((existing && existing.deal_currency) || "");
    const clearsFollowup = status !== "Pitched";
    // Auto schedule a Day 2 follow up on pitch. A second call advances to Day 5.
    const advance = String(payload.advance_followup || "") === "true" || payload.advance_followup === true;
    const step = status !== "Pitched" ? 0 : advance ? 2 : 1;
    const stamp = nowIso();
    const pitchedAt = status === "Pitched" ? stamp : ((existing && existing.pitched_at) || null);
    const followupAt = status !== "Pitched"
      ? null
      : new Date(Date.now() + (advance ? 5 : 2) * 86400000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const setClauses = [
      "pipeline_status = ?",
      "pitched_at = CASE WHEN ? = 'Pitched' THEN ? ELSE pitched_at END",
      "next_followup_at = ?",
      "followup_step = ?",
    ];
    const setBinds = [status, status, stamp, followupAt, step];
    if (hasNote) { setClauses.push("notes = ?"); setBinds.push(note); }
    if (hasDealValue) { setClauses.push("deal_value = ?"); setBinds.push(dealValue); }
    if (hasDealCurrency) { setClauses.push("deal_currency = ?"); setBinds.push(dealCurrency); }
    if (hasTags) { setClauses.push("tags_json = ?"); setBinds.push(JSON.stringify(tags)); }
    await env.DB.prepare(
      "UPDATE leads SET " + setClauses.join(", ") + " WHERE " + where
    ).bind(...setBinds, ...binds).run();
    return json({
      ok: true,
      status,
      note,
      deal_value: dealValue,
      deal_currency: dealCurrency,
      followup_cleared: clearsFollowup,
      // The v2 follow-up badge counts from pitched_at once 3 days pass.
      pitched_at: pitchedAt,
      followup_due: false,
      next_followup_at: followupAt,
      followup_step: step,
      tags,
    });
  }
  if (request.method === "POST" && (path === "/api/discovery/plan" || path === "/api/discovery/jobs")) {
    const discoveryUser = await sessionUser(env, request);
    if (discoveryUser) {
      const discoveryPlan = previewPlanFor(request, discoveryUser);
      const discoveryRollout = await readFeatureRollout(env);
      if (!featureAllowedFor(discoveryUser, discoveryPlan, "web_discovery", discoveryRollout, true)) {
        return json({ ok: false, code: "FEATURE_DISABLED", message: "Web discovery is not enabled for this account right now." }, 403);
      }
    }
    return path === "/api/discovery/plan" ? handleDiscoveryPlan(env, ctx, request) : handleDiscoveryCreate(env, ctx, request);
  }
  if (request.method === "GET" && path === "/api/usage") {
    const usageUser = await sessionUser(env, request);
    if (!usageUser) return json({ ok: false, code: "SESSION_MISSING", message: "authentication required" }, 401);
    const usageCfg = await runtimeConfig(env);
    const usagePlan = previewPlanFor(request, usageUser);
    return json({ ok: true, usage: await usageSnapshot(env, usagePlan, usageUser, usageCfg) });
  }
  if (request.method === "GET" && path === "/api/discovery/jobs") {
    return handleDiscoveryList(env, request);
  }
  if (request.method === "GET" && /^\/api\/discovery\/jobs\/\d+$/.test(path)) {
    return handleDiscoveryGet(env, request, path.split("/").pop());
  }
  if (request.method === "POST" && /^\/api\/discovery\/jobs\/\d+\/(run|pause|resume|cancel|retry)$/.test(path)) {
    const id = path.split("/").slice(-2, -1)[0];
    const action = path.split("/").pop();
    return handleDiscoveryJobAction(env, ctx, request, id, action);
  }
  if (request.method === "GET" && path === "/api/providers") {
    return handleProvidersStatus(env, request);
  }
  if (request.method === "GET" && path === "/api/providers/keys") {
    return handleProviderKeys(env, request, null, "list");
  }
  if (request.method === "POST" && path === "/api/providers/keys") {
    let keyBody = {};
    try { keyBody = await request.json(); } catch (err) { return json({ ok: false, code: "INVALID_INPUT", message: "invalid json" }, 400); }
    return handleProviderKeys(env, request, keyBody, "save");
  }
  if (request.method === "POST" && path === "/api/providers/keys/delete") {
    let keyBody = {};
    try { keyBody = await request.json(); } catch (err) { keyBody = {}; }
    return handleProviderKeys(env, request, keyBody, "delete");
  }
  if (request.method === "POST" && path === "/api/geo/resolve") {
    return handleGeoResolve(env, ctx, request);
  }
  if (request.method === "GET" && path === "/api/saved-locations") {
    return handleSavedLocations(env, request, "list");
  }
  if (request.method === "POST" && path === "/api/saved-locations") {
    return handleSavedLocations(env, request, "add");
  }
  if (request.method === "POST" && path === "/api/saved-locations/delete") {
    return handleSavedLocations(env, request, "delete");
  }
  if ((request.method === "GET" || request.method === "POST") && path === "/api/sandbox") {
    return handleSandbox(env, request);
  }
  // Auth routes
  if (request.method === "POST" && path === "/api/auth/request-code") {
    return handleRequestCode(env, request, cfg);
  }
  if (request.method === "POST" && path === "/api/auth/signup") {
    return handleAuthSignup(env, request);
  }
  if (request.method === "POST" && path === "/api/auth/verify") {
    return handleAuthVerify(env, request);
  }
  if (request.method === "POST" && path === "/api/auth/logout") {
    return handleAuthLogout(env, request);
  }
  if (request.method === "GET" && path === "/api/auth/me") {
    return handleAuthMe(env, request);
  }
  if (request.method === "GET" && path === "/api/scheduled-jobs") {
    return handleScheduledJobs(env, request, "list", 0);
  }
  if (request.method === "POST" && path === "/api/scheduled-jobs") {
    return handleScheduledJobs(env, request, "create", 0);
  }
  if (request.method === "POST" && /^\/api\/scheduled-jobs\/\d+\/(pause|resume|delete|run-now)$/.test(path)) {
    const parts = path.split("/");
    return handleScheduledJobs(env, request, parts[4], parts[3]);
  }
  if (request.method === "POST" && path === "/api/cli/handoff") {
    const handoffUser = await sessionUser(env, request);
    if (handoffUser) {
      const handoffPlan = previewPlanFor(request, handoffUser);
      const handoffRollout = await readFeatureRollout(env);
      if (!featureAllowedFor(handoffUser, handoffPlan, "cli_handoff", handoffRollout, true)) {
        return json({ ok: false, code: "FEATURE_DISABLED", message: "Send to CLI is not enabled for this account right now." }, 403);
      }
    }
    return handleCliHandoffCreate(env, request);
  }
  if (request.method === "GET" && path === "/api/cli/providers") {
    const device = await deviceAuthUser(env, request);
    if (!device) return json({ ok: false, code: "SESSION_MISSING", message: "A paired device receipt is required." }, 401);
    const p = discoveryProviders(env);
    return json({ ok: true, email: device.user.email, plan: normalPlan(device.user.plan), providers: { serper: p.serper.configured, serpapi: p.serpapi.configured, duckduckgo: true } });
  }
  if (request.method === "GET" && path === "/api/cli/handoff/pending") {
    return handleCliHandoff(env, request, "pending", 0);
  }
  if (request.method === "POST" && /^\/api\/cli\/handoff\/\d+\/(ack|start)$/.test(path)) {
    const parts = path.split("/");
    return handleCliHandoff(env, request, parts[5], parts[4]);
  }
  if (request.method === "POST" && path === "/api/auth/device/start") {
    return handleDeviceStart(env, request);
  }
  if (request.method === "POST" && path === "/api/auth/device/approve") {
    return handleDeviceApprove(env, request);
  }
  if (request.method === "POST" && (path === "/api/auth/device/claim" || path === "/api/device/pair")) {
    return handleDeviceClaim(env, request);
  }
  if (request.method === "GET" && path === "/api/auth/device/status") {
    return handleDeviceStatus(env, request);
  }
  if (request.method === "POST" && path === "/api/auth/device/poll") {
    return handleDevicePoll(env, request);
  }
  if (request.method === "POST" && path === "/api/auth/device/revoke") {
    return handleDeviceRevoke(env, request);
  }
  if (request.method === "POST" && path === "/api/auth/profile") {
    return handleAuthProfile(env, request);
  }
  if (request.method === "POST" && path === "/api/auth/owner-login") {
    return handleAuthOwnerLogin(env, request);
  }
  if (request.method === "GET" && path === "/api/owner/auth/status") {
    return handleOwnerAuthStatus(env, request);
  }
  if (request.method === "POST" && path === "/api/owner/auth/setup") {
    return handleOwnerAuthSetup(env, request);
  }
  if (request.method === "POST" && path === "/api/proof/remove") {
    return handleProofRemove(env, request);
  }
  if (request.method === "POST" && path === "/api/payments/submit") {
    return handlePaymentSubmit(env, request);
  }
  if (request.method === "POST" && path === "/api/webhooks/lemonsqueezy") {
    return handleLemonWebhook(env, request);
  }
  if (request.method === "POST" && path === "/api/admin/unlock") {
    return handleAdminUnlock(env, request);
  }
  if (request.method === "POST" && path === "/api/admin/lock") {
    return handleAdminLock(env, request);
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
  timingSafeEqual,
  featureEnabled,
  godLimitFor,
  deviceLimitFor,
  isBlockedHost,
  sessionCookieFor,
  csvCell,
  csvSafeText,
  auditExternal,
  normalizeDiscoveryPlan,
  usageSnapshot,
  filterDncRows,
  diagnosticChecks,
};

// Isolate-level memoized schema promise. It runs once per cold start and per
// DB binding, and resets to null on failure so the next request retries.
let schemaReadyPromise = null;
let schemaReadyDb = null;

const SCHEMA_STATEMENTS = [
  "CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT, plan TEXT NOT NULL DEFAULT 'FREE', role TEXT NOT NULL DEFAULT 'member', branch_id INTEGER, max_devices INTEGER NOT NULL DEFAULT 2, token_version INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'active', agency_name TEXT DEFAULT '', agency_contact TEXT DEFAULT '', booking_url TEXT DEFAULT '', api_key_hash TEXT, webhook_url TEXT DEFAULT '', license_key TEXT UNIQUE, allowed_countries TEXT DEFAULT '', daily_used INTEGER NOT NULL DEFAULT 0, daily_reset_at TEXT, monthly_used INTEGER NOT NULL DEFAULT 0, monthly_reset_at TEXT, god_tier_used INTEGER NOT NULL DEFAULT 0, referral_code TEXT UNIQUE, referred_by TEXT, referral_credited INTEGER NOT NULL DEFAULT 0, referrals_count INTEGER NOT NULL DEFAULT 0, bonus_unlocks INTEGER NOT NULL DEFAULT 0, god_bonus INTEGER NOT NULL DEFAULT 0, disabled INTEGER NOT NULL DEFAULT 0, custom_daily_limit INTEGER, custom_monthly_limit INTEGER, custom_god_limit INTEGER, feature_overrides_json TEXT DEFAULT '{}', payout_hold INTEGER NOT NULL DEFAULT 0, commission_pct REAL, admin_notes TEXT DEFAULT '', owner_password_hash TEXT, owner_totp_secret TEXT, owner_totp_enabled INTEGER NOT NULL DEFAULT 0, owner_totp_last_step INTEGER, owner_auth_updated_at TEXT, trial_ends_at TEXT, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS branches (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_user_id INTEGER NOT NULL, name TEXT NOT NULL, region_code TEXT DEFAULT '', default_channels_json TEXT DEFAULT '[]', monthly_lead_cap INTEGER NOT NULL DEFAULT 0, branding_name TEXT DEFAULT '', branding_contact TEXT DEFAULT '', booking_url TEXT DEFAULT '', commission_split_pct REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS devices (id INTEGER PRIMARY KEY AUTOINCREMENT, device_hash TEXT UNIQUE, device_id TEXT, user_id INTEGER NOT NULL, device_name TEXT, trial_claimed INTEGER NOT NULL DEFAULT 0, last_seen_at TEXT NOT NULL, device_secret TEXT, revoked_at TEXT)",
  "CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, branch_id INTEGER, place_hash TEXT NOT NULL, proof_id TEXT, business_name TEXT, niche TEXT, country TEXT, zone TEXT, track TEXT, is_god_tier INTEGER NOT NULL DEFAULT 0, website TEXT, normalized_domain TEXT, phone TEXT, primary_channel TEXT DEFAULT 'none', channels_json TEXT DEFAULT '[]', email TEXT, social_url TEXT, rating REAL DEFAULT 0, reviews_count INTEGER DEFAULT 0, friction_score INTEGER DEFAULT 0, defect_flags_json TEXT DEFAULT '[]', score_breakdown_json TEXT DEFAULT '{}', ttfb_ms INTEGER DEFAULT 0, pipeline_status TEXT DEFAULT 'New', deal_value REAL DEFAULT 0, deal_currency TEXT DEFAULT '', pitched_at TEXT, notes TEXT, first_seen_at TEXT, last_audited_at TEXT, score_delta INTEGER DEFAULT 0, tier TEXT, capability_tier TEXT, leak_summary TEXT, status TEXT DEFAULT 'LOCKED', payload_json TEXT, proof_views INTEGER NOT NULL DEFAULT 0, last_viewed_at TEXT, phone_type TEXT DEFAULT 'UNKNOWN', reception_number TEXT, secondary_phone TEXT, tech_stack TEXT DEFAULT '', outreach_url TEXT DEFAULT '', money_leak_summary TEXT DEFAULT '', benchmark_line TEXT DEFAULT '', place_id TEXT, hot_view INTEGER NOT NULL DEFAULT 0, next_followup_at TEXT, followup_step INTEGER NOT NULL DEFAULT 0, owner_name TEXT, owner_title TEXT, owner_confidence TEXT, owner_profiles_json TEXT DEFAULT '[]', tags_json TEXT DEFAULT '[]', audit_history_json TEXT DEFAULT '[]', proof_removed_at TEXT, proof_expires_at TEXT, synced_at TEXT NOT NULL, UNIQUE (user_id, place_hash))",
  "CREATE TABLE IF NOT EXISTS dnc_list (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, branch_id INTEGER, normalized_domain TEXT, phone TEXT, reason TEXT, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, branch_id INTEGER, job_type TEXT NOT NULL, payload_json TEXT, status TEXT NOT NULL DEFAULT 'queued', result_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS country_packs (slug TEXT PRIMARY KEY, name TEXT, currency TEXT, dial_code TEXT, pack_json TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, provider TEXT NOT NULL, trx_id TEXT NOT NULL, amount TEXT, plan_requested TEXT, status TEXT NOT NULL DEFAULT 'PENDING', created_at TEXT NOT NULL, reviewed_at TEXT, note TEXT)",
  "CREATE TABLE IF NOT EXISTS sessions (nonce TEXT PRIMARY KEY, user_id INTEGER, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, kind TEXT, detail TEXT, actor TEXT, action TEXT, meta_json TEXT, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT)",
  "CREATE TABLE IF NOT EXISTS auth_tokens (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, email TEXT, code_hash TEXT NOT NULL, magic_hash TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS device_codes (device_code TEXT PRIMARY KEY, code TEXT, user_code TEXT NOT NULL, device_id TEXT NOT NULL, device_name TEXT, user_id INTEGER, approved_user_id INTEGER, approved_at TEXT, device_secret TEXT, status TEXT NOT NULL DEFAULT 'pending', expires_at TEXT NOT NULL, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS upgrade_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, email TEXT, plan TEXT NOT NULL, requested_plan TEXT, contact_handle TEXT, note TEXT, transaction_id TEXT, method TEXT, status TEXT NOT NULL DEFAULT 'PENDING', admin_note TEXT DEFAULT '', created_at TEXT NOT NULL, reviewed_at TEXT)",
  "CREATE INDEX IF NOT EXISTS idx_leads_scope_domain ON leads(user_id, branch_id, normalized_domain)",
  "CREATE INDEX IF NOT EXISTS idx_leads_pipeline ON leads(user_id, branch_id, pipeline_status, pitched_at)",
  "CREATE INDEX IF NOT EXISTS idx_leads_territory ON leads(user_id, branch_id, country, zone)",
  "CREATE INDEX IF NOT EXISTS idx_leads_proof ON leads(proof_id)",
  "CREATE INDEX IF NOT EXISTS idx_leads_branch ON leads(branch_id)",
  "CREATE INDEX IF NOT EXISTS idx_dnc_scope ON dnc_list(user_id, branch_id, normalized_domain, phone)",
  "CREATE INDEX IF NOT EXISTS idx_branches_owner ON branches(owner_user_id, status)",
  "CREATE INDEX IF NOT EXISTS idx_branches_status ON branches(status)",
  "CREATE INDEX IF NOT EXISTS idx_users_branch ON users(branch_id)",
  "CREATE TABLE IF NOT EXISTS referrals (id INTEGER PRIMARY KEY AUTOINCREMENT, referrer_user_id INTEGER NOT NULL, referred_user_id INTEGER NOT NULL UNIQUE, credit_kind TEXT NOT NULL DEFAULT 'unlocks', credit_amount INTEGER NOT NULL DEFAULT 50, created_at TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_user_id, created_at)",
  "CREATE TABLE IF NOT EXISTS usage_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, branch_id INTEGER, event_type TEXT NOT NULL, meter TEXT NOT NULL DEFAULT 'accepted_unique_leads', quantity INTEGER NOT NULL DEFAULT 1, lead_id INTEGER, job_id INTEGER, idempotency_key TEXT, meta_json TEXT DEFAULT '{}', created_at TEXT NOT NULL)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_ledger_idem ON usage_ledger(idempotency_key)",
  "CREATE INDEX IF NOT EXISTS idx_usage_ledger_user_time ON usage_ledger(user_id, meter, created_at)",
  "CREATE TABLE IF NOT EXISTS saved_locations (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL, raw_input TEXT DEFAULT '', country_code TEXT DEFAULT '', lat REAL, lng REAL, radius_km REAL DEFAULT 0, source TEXT DEFAULT 'manual', created_at TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_saved_locations_user ON saved_locations(user_id, created_at)",
  "CREATE TABLE IF NOT EXISTS user_provider_keys (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, provider TEXT NOT NULL, key_cipher TEXT NOT NULL, key_mask TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (user_id, provider))",
  "CREATE TABLE IF NOT EXISTS taxonomy_items (id INTEGER PRIMARY KEY AUTOINCREMENT, item_key TEXT NOT NULL UNIQUE, label TEXT NOT NULL, keywords_json TEXT DEFAULT '[]', status TEXT NOT NULL DEFAULT 'approved', version INTEGER NOT NULL DEFAULT 1, approved_version INTEGER, updated_by TEXT DEFAULT '', updated_at TEXT NOT NULL, created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS taxonomy_revisions (id INTEGER PRIMARY KEY AUTOINCREMENT, item_key TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL, snapshot_json TEXT NOT NULL, action TEXT NOT NULL, actor TEXT DEFAULT '', note TEXT DEFAULT '', created_at TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_taxonomy_revisions_key ON taxonomy_revisions(item_key, version DESC)",
  "CREATE TABLE IF NOT EXISTS scheduled_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT, plan_json TEXT NOT NULL, interval_minutes INTEGER NOT NULL DEFAULT 1440, status TEXT NOT NULL DEFAULT 'active', next_run_at TEXT NOT NULL, last_run_at TEXT, last_job_id INTEGER, last_status TEXT DEFAULT '', last_error TEXT DEFAULT '', runs_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_due ON scheduled_jobs(status, next_run_at)",
  "CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_user ON scheduled_jobs(user_id, created_at)",
  "CREATE TABLE IF NOT EXISTS cli_handoffs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, job_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', device_hash TEXT, created_at TEXT NOT NULL, acknowledged_at TEXT, started_at TEXT, expires_at TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_cli_handoffs_user ON cli_handoffs(user_id, status, created_at)",
  "CREATE TABLE IF NOT EXISTS search_knowledge (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, value TEXT NOT NULL, country_code TEXT NOT NULL DEFAULT '', uses INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(kind, value, country_code))",
  "CREATE INDEX IF NOT EXISTS idx_search_knowledge_kind ON search_knowledge(kind, uses DESC)",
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
  "ALTER TABLE devices ADD COLUMN device_secret TEXT",
  "ALTER TABLE device_codes ADD COLUMN device_secret TEXT",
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
  "ALTER TABLE users ADD COLUMN referral_credited INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN referrals_count INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN bonus_unlocks INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN god_bonus INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE upgrade_requests ADD COLUMN transaction_id TEXT",
  "ALTER TABLE upgrade_requests ADD COLUMN method TEXT",
  "ALTER TABLE leads ADD COLUMN phone_type TEXT DEFAULT 'UNKNOWN'",
  "ALTER TABLE leads ADD COLUMN reception_number TEXT",
  "ALTER TABLE leads ADD COLUMN secondary_phone TEXT",
  "ALTER TABLE leads ADD COLUMN tech_stack TEXT DEFAULT ''",
  "ALTER TABLE leads ADD COLUMN outreach_url TEXT DEFAULT ''",
  "ALTER TABLE leads ADD COLUMN money_leak_summary TEXT DEFAULT ''",
  "ALTER TABLE leads ADD COLUMN benchmark_line TEXT DEFAULT ''",
  "ALTER TABLE leads ADD COLUMN place_id TEXT",
  "ALTER TABLE leads ADD COLUMN hot_view INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE leads ADD COLUMN next_followup_at TEXT",
  "ALTER TABLE leads ADD COLUMN followup_step INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE leads ADD COLUMN owner_name TEXT",
  "ALTER TABLE leads ADD COLUMN owner_title TEXT",
  "ALTER TABLE leads ADD COLUMN owner_confidence TEXT",
  "ALTER TABLE leads ADD COLUMN owner_profiles_json TEXT DEFAULT '[]'",
  "ALTER TABLE users ADD COLUMN max_devices INTEGER NOT NULL DEFAULT 2",
  "ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'",
  "ALTER TABLE users ADD COLUMN daily_used INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN daily_reset_at TEXT",
  "ALTER TABLE users ADD COLUMN monthly_used INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN monthly_reset_at TEXT",
  "ALTER TABLE users ADD COLUMN allowed_countries TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN custom_daily_limit INTEGER",
  "ALTER TABLE users ADD COLUMN custom_monthly_limit INTEGER",
  "ALTER TABLE users ADD COLUMN custom_god_limit INTEGER",
  "ALTER TABLE users ADD COLUMN feature_overrides_json TEXT DEFAULT '{}'",
  "ALTER TABLE users ADD COLUMN trial_ends_at TEXT",
  "ALTER TABLE users ADD COLUMN payout_hold INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN commission_pct REAL",
  "ALTER TABLE users ADD COLUMN admin_notes TEXT DEFAULT ''",
  "ALTER TABLE upgrade_requests ADD COLUMN admin_note TEXT DEFAULT ''",
  "ALTER TABLE leads ADD COLUMN status TEXT DEFAULT 'LOCKED'",
  "ALTER TABLE leads ADD COLUMN payload_json TEXT",
  "ALTER TABLE leads ADD COLUMN tags_json TEXT DEFAULT '[]'",
  "ALTER TABLE leads ADD COLUMN audit_history_json TEXT DEFAULT '[]'",
  "ALTER TABLE leads ADD COLUMN pipeline_status TEXT DEFAULT 'New'",
  "ALTER TABLE leads ADD COLUMN notes TEXT",
  "ALTER TABLE country_packs ADD COLUMN status TEXT NOT NULL DEFAULT 'active'",
  "ALTER TABLE country_packs ADD COLUMN archived_at TEXT",
  "ALTER TABLE country_packs ADD COLUMN archived_by TEXT",
  "ALTER TABLE country_packs ADD COLUMN archive_reason TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN owner_password_hash TEXT",
  "ALTER TABLE users ADD COLUMN owner_totp_secret TEXT",
  "ALTER TABLE users ADD COLUMN owner_totp_enabled INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN owner_totp_last_step INTEGER",
  "ALTER TABLE users ADD COLUMN owner_auth_updated_at TEXT",
  "ALTER TABLE users ADD COLUMN trial_ends_at TEXT",
  "ALTER TABLE leads ADD COLUMN proof_removed_at TEXT",
  "ALTER TABLE leads ADD COLUMN proof_expires_at TEXT",
];

async function ensureSchema(env) {
  const db = env && env.DB;
  if (!db || typeof db.prepare !== "function") return;
  if (schemaReadyDb === db && schemaReadyPromise) return schemaReadyPromise;
  schemaReadyDb = db;
  schemaReadyPromise = (async () => {
    const statements = SCHEMA_STATEMENTS.map((sql) => db.prepare(sql));
    try {
      if (typeof db.batch === "function") await db.batch(statements);
      else for (const statement of statements) await statement.run();
    } catch (err) {
      for (const sql of SCHEMA_STATEMENTS) {
        try { await db.prepare(sql).run(); } catch (inner) {}
      }
    }
    // Read the current column list once per table, then ALTER only what is missing.
    const columns = {};
    for (const sql of SCHEMA_ALTERS) {
      const match = sql.match(/^ALTER TABLE\s+(\w+)\s+ADD COLUMN\s+(\w+)/i);
      if (!match) continue;
      const table = match[1];
      const column = match[2];
      if (!columns[table]) {
        columns[table] = new Set();
        try {
          const info = await db.prepare("PRAGMA table_info(" + table + ")").all();
          for (const row of (info && info.results) || []) columns[table].add(String(row.name));
        } catch (err) {}
      }
      if (columns[table].has(column)) continue;
      try {
        await db.prepare(sql).run();
        columns[table].add(column);
      } catch (err) {
        // Duplicate column from a concurrent isolate: expected and safe.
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
      "CREATE INDEX IF NOT EXISTS idx_leads_user_status_friction ON leads(user_id, status, friction_score DESC)",
      "CREATE INDEX IF NOT EXISTS idx_leads_branch_place ON leads(branch_id, place_id)",
      "CREATE INDEX IF NOT EXISTS idx_leads_followup ON leads(user_id, pipeline_status, next_followup_at)",
      "CREATE INDEX IF NOT EXISTS idx_leads_hot ON leads(user_id, hot_view)",
      "CREATE INDEX IF NOT EXISTS idx_leads_proof_lookup ON leads(proof_id)",
    ];
    const indexStatements = SCHEMA_INDEXES.map((sql) => db.prepare(sql));
    try {
      if (typeof db.batch === "function") await db.batch(indexStatements);
      else for (const statement of indexStatements) await statement.run();
    } catch (err) {
      for (const sql of SCHEMA_INDEXES) {
        try { await db.prepare(sql).run(); } catch (inner) {}
      }
    }
  })().catch((err) => {
    schemaReadyPromise = null;
    schemaReadyDb = null;
    throw err;
  });
  return schemaReadyPromise;
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await handleFetch(request, env, ctx);
    } catch (err) {
      console.error("[worker:unhandled]", err && err.stack ? err.stack : err);
      return json({ ok: false, error: "INTERNAL_ERROR" }, 500);
    }
  },
  async scheduled(event, env, ctx) {
    try {
      await ensureSchema(env);
      await runDueScheduledJobs(env, ctx);
    } catch (err) {
      console.error("[worker:scheduled]", err && err.stack ? err.stack : err);
    }
  },
};

async function handleFetch(request, env, ctx) {
    await ensureSchema(env);
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return corsResponse(env, request);
    }

    if ((request.method === "GET" || request.method === "HEAD") && (path === "/hq" || path === "/hq.html" || path === "/admin" || path === "/admin.html")) {
      const vault = await sessionUserDetailed(env, request);
      if (!vault.user || vault.code || normalPlan(vault.user.plan) !== "OWNER") {
        const brand = brandName(env);
        const cloaked = notFoundHtml.split("RentaSweep by RENTAGONE").join(escapeHtml(brand)).split("RentaSweep").join(escapeHtml(brand));
        return new Response(cloaked, { status: 404, headers: htmlSecurityHeaders({ "cache-control": "no-store" }) });
      }
      if (path === "/admin" || path === "/admin.html") {
        return Response.redirect(new URL("/hq", url).toString(), 301);
      }
    }

    if (request.method === "GET" && /^\/p\/[^/]+\/remove$/.test(path)) {
      return handleProofRemovePage(env, request, decodeURIComponent(path.slice(3, -7)));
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
      const origin = String(env.PUBLIC_ORIGIN || "https://rentasweep-cloud.rentagone-social.workers.dev").replace(/\/$/, "");
      const brand = brandName(env);
      const body = "# " + brand + " robots\nUser-agent: *\nAllow: /\nDisallow: /hq\nDisallow: /workspace\nDisallow: /api/\n\nSitemap: " + origin + "/sitemap.xml\n";
      return new Response(body, { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-app-brand": brand } });
    }
    if (path === "/sitemap.xml") {
      const origin = String(env.PUBLIC_ORIGIN || "https://rentasweep-cloud.rentagone-social.workers.dev").replace(/\/$/, "");
      const brand = brandName(env);
      const body =
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        "<!-- " + escapeHtml(brand) + " sitemap -->\n" +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        "  <url><loc>" + origin + "/</loc></url>\n" +
        "  <url><loc>" + origin + "/product</loc></url>\n" +
        "  <url><loc>" + origin + "/how-it-works</loc></url>\n" +
        "  <url><loc>" + origin + "/pricing</loc></url>\n" +
        "  <url><loc>" + origin + "/docs</loc></url>\n" +
        "  <url><loc>" + origin + "/changelog</loc></url>\n" +
        "  <url><loc>" + origin + "/status</loc></url>\n" +
        "  <url><loc>" + origin + "/privacy</loc></url>\n" +
        "  <url><loc>" + origin + "/terms</loc></url>\n" +
        "  <url><loc>" + origin + "/refund</loc></url>\n" +
        "  <url><loc>" + origin + "/cookies</loc></url>\n" +
        "</urlset>\n";
      return new Response(body, { status: 200, headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "no-store", "x-app-brand": brand } });
    }

    // Offline fallback is self-contained so it works from the service worker
    // cache even when no hashed app asset is cached.
    if ((request.method === "GET" || request.method === "HEAD") && path === "/offline" && staticAssets && staticAssets["/offline.html"]) {
      return new Response(request.method === "HEAD" ? null : staticAssets["/offline.html"].body, { status: 200, headers: htmlSecurityHeaders({ "cache-control": "no-store" }) });
    }

    // Legacy v7.1 CLI builds post session actions (status, consume_quota) to the
    // backend root. Route that POST to the API dispatcher instead of static assets.
    if (request.method === "POST" && path === "/") {
      return handleApi(env, ctx, request);
    }

    if (path.startsWith("/api/")) {
      const ip = request.headers.get("cf-connecting-ip") || "unknown";
      const rateLimitedPaths = ["/api/admin/", "/api/auth/", "/api/sandbox", "/api/payments/submit"];
      // Device pairing has its own buckets inside the handlers: the CLI polls
      // every few seconds and must not consume the general /api/auth/ budget.
      const isDeviceAuthPath = path.startsWith("/api/auth/device/");
      if (!isDeviceAuthPath && rateLimitedPaths.some((p) => path.startsWith(p) || path === p)) {
        // Session reads are polled by every workspace load. Keep a separate
        // 60/min bucket so normal reloads do not lock the user out.
        const isMeRead = request.method === "GET" && path === "/api/auth/me";
        const bucket = isMeRead ? "auth-me" : path.split("/").slice(0, 4).join("/");
        if (!rateLimit(ip, bucket, isMeRead ? 60 : 10, 60000)) {
          const headers = new Headers(corsHeaders(env, request));
          headers.set("content-type", "application/json; charset=utf-8");
          return new Response(JSON.stringify({ ok: false, code: "RATE_LIMITED", message: "too many requests", retry_after: 60 }), { status: 429, headers });
        }
      }
      const limited = await applyApiBodyLimit(request, path);
      const response = limited.response || await handleApi(env, ctx, limited.request);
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

    // Canonical React public site: real routes at the site root. /workspace/device
    // keeps the CLI pairing deep link and uses the same React device screen.
    const wantsPublicShell = request.method === "GET" && env.ASSETS &&
      (PUBLIC_APP_ROUTES.has(path) || path === "/workspace/device");
    if (wantsPublicShell) {
      const page = await env.ASSETS.fetch(new Request(new URL("/index.html", url), { method: "GET" }));
      if (page.status === 200) {
        const origin = String(env.PUBLIC_ORIGIN || url.origin).replace(/\/$/, "");
        const body = injectPageMeta(await page.text(), path, origin, brandName(env));
        return new Response(body, { status: 200, headers: htmlSecurityHeaders({ "cache-control": "no-cache" }) });
      }
    }
    // Canonical React workspace shell for /workspace and /workspace/*.
    if (request.method === "GET" && env.ASSETS && (path === "/workspace" || path.startsWith("/workspace/"))) {
      const shell = await env.ASSETS.fetch(new Request(new URL("/workspace/index.html", url), { method: "GET" }));
      if (shell.status === 200) {
        return new Response(await shell.text(), { status: 200, headers: htmlSecurityHeaders({ "cache-control": "no-store" }) });
      }
    }
    // Owner console is the only non-React page still served by the Worker.
    if (path === "/hq" || path === "/hq.html") {
      return new Response(hqHtml, { status: 200, headers: htmlSecurityHeaders({ "cache-control": "no-store" }) });
    }
    if (request.method === "GET" && staticAssets && Object.prototype.hasOwnProperty.call(staticAssets, path)) {
      const asset = staticAssets[path];
      let body = asset.body;
      if (asset.encoding === "base64") {
        const binary = atob(asset.body);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        body = bytes;
      }
      return new Response(body, { status: 200, headers: { "content-type": asset.type, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }
    // Static assets via ASSETS binding.
    if (env.ASSETS) {
      const asset = await env.ASSETS.fetch(new Request(new URL(path, url), request));
      if (asset.status !== 404) {
        const headers = new Headers(asset.headers);
        const contentType = String(headers.get("content-type") || "");
        headers.set("x-content-type-options", "nosniff");
        if (isHashedAssetPath(path)) {
          headers.set("cache-control", "public, max-age=31536000, immutable");
        } else if (contentType.includes("text/html")) {
          headers.set("content-security-policy", HTML_CSP);
          headers.set("x-frame-options", "DENY");
          headers.set("referrer-policy", "no-referrer");
          headers.set("cache-control", "no-cache");
        }
        return new Response(asset.body, { status: asset.status, headers });
      }
      // Custom 404 for unmapped routes, rebranded from APP_BRAND_NAME at runtime.
      const brand = brandName(env);
      const branded404 = notFoundHtml.split("RentaSweep by RENTAGONE").join(escapeHtml(brand)).split("RentaSweep").join(escapeHtml(brand));
      return new Response(branded404, { status: 404, headers: htmlSecurityHeaders({ "cache-control": "no-store", "x-app-brand": brand }) });
    }
    const brand = brandName(env);
    const fallback404 = notFoundHtml.split("RentaSweep by RENTAGONE").join(escapeHtml(brand)).split("RentaSweep").join(escapeHtml(brand));
    return new Response(fallback404, { status: 404, headers: htmlSecurityHeaders({ "cache-control": "no-store", "x-app-brand": brand }) });
}
