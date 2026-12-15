/**
 * RentaSweep universal audit engine v7.2.
 *
 * Pure functions only. No bindings, no network, no storage. The Worker calls
 * these for the ingest pipeline, the live sandbox and the proof card so one
 * audit definition serves CLI scans and browser verification.
 *
 * All logic here is niche agnostic and country agnostic. Country data comes in
 * as an ISO code or a pack dial code; anything unknown uses the global order.
 */

import { parsePhoneNumberFromString } from "libphonenumber-js/max";

export const PHONE_TYPES = ["MOBILE", "FIXED_LINE", "TOLL_FREE", "VOIP", "UNKNOWN"];

// Global fallback, used when no country pack matches. Direct mobile first.
export const GLOBAL_CHANNEL_ORDER = [
  "whatsapp",
  "sms",
  "messenger",
  "instagram",
  "email",
  "call",
];

// Dial code to ISO alpha-2 for the 20 preset packs.
export const DIAL_TO_ISO = {
  "+44": "GB", "+1": "US", "+61": "AU", "+971": "AE", "+966": "SA", "+65": "SG",
  "+49": "DE", "+31": "NL", "+353": "IE", "+880": "BD", "+63": "PH", "+64": "NZ",
  "+41": "CH", "+33": "FR", "+34": "ES", "+39": "IT", "+27": "ZA", "+60": "MY",
  "+974": "QA",
};

export function isoFromDialOrSlug(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^\+\d{1,4}$/.test(raw)) return DIAL_TO_ISO[raw] || "";
  if (/^[A-Za-z]{2}$/.test(raw)) return raw.toUpperCase();
  const slug = raw.toLowerCase();
  if (DIAL_TO_ISO["+" + raw.replace(/\D/g, "")]) return DIAL_TO_ISO["+" + raw.replace(/\D/g, "")];
  const tail = slug.split("_").pop() || "";
  if (/^[a-z]{2}$/.test(tail)) return tail.toUpperCase();
  return "";
}

function cleanPhoneInput(raw) {
  return String(raw || "").replace(/[^\d+]/g, "").trim();
}

/**
 * Classify one number for any country. Returns UNKNOWN when the library cannot
 * prove the number is valid. A wrong classification is worse than none.
 */
export function classifyPhone(raw, countryHint) {
  const input = cleanPhoneInput(raw);
  if (!input) return { e164: "", type: "UNKNOWN", country: "" };
  let parsed = null;
  const iso = isoFromDialOrSlug(countryHint);
  try {
    parsed = parsePhoneNumberFromString(input, iso || undefined);
    if (!parsed && !input.startsWith("+")) {
      parsed = parsePhoneNumberFromString("+" + input);
    }
  } catch (err) {
    parsed = null;
  }
  if (!parsed || !parsed.isValid || !parsed.isValid()) {
    return { e164: "", type: "UNKNOWN", country: iso || "" };
  }
  const rawType = String(parsed.getType() || "");
  let type = "UNKNOWN";
  if (rawType === "MOBILE" || rawType === "FIXED_LINE_OR_MOBILE") type = "MOBILE";
  else if (rawType === "FIXED_LINE") type = "FIXED_LINE";
  else if (rawType === "TOLL_FREE" || rawType === "SHARED_COST") type = "TOLL_FREE";
  else if (rawType === "VOIP") type = "VOIP";
  return { e164: parsed.number, type, country: parsed.country || iso || "" };
}

export function isMobileType(type) {
  return String(type || "").toUpperCase() === "MOBILE";
}

// First party links, checked in priority order.
const LINK_PATTERNS = [
  ["whatsapp", /https?:\/\/(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\/[^"'<>\s]*/i],
  ["messenger", /https?:\/\/(?:m\.me|messenger\.com)\/[^"'<>\s]*/i],
  ["viber", /viber:\/\/[^"'<>\s]*/i],
  ["line", /https?:\/\/line\.me\/[^"'<>\s]*/i],
  ["zalo", /https?:\/\/zalo\.me\/[^"'<>\s]*/i],
  ["instagram", /https?:\/\/(?:www\.)?instagram\.com\/[^"'<>\s]*/i],
  ["facebook", /https?:\/\/(?:www\.)?facebook\.com\/[^"'<>\s]*/i],
  ["email", /mailto:[^"'<>\s]+/i],
  ["sms", /sms:[^"'<>\s]+/i],
  ["call", /tel:[^"'<>\s]+/i],
];

export function extractChannelLinks(html) {
  const found = {};
  const source = String(html || "");
  for (const [channel, pattern] of LINK_PATTERNS) {
    const match = source.match(pattern);
    if (match) found[channel] = match[0];
  }
  return found;
}

export function extractPhoneCandidates(html, limit = 12) {
  const source = String(html || "");
  const out = [];
  const seen = new Set();
  const pattern = /(?:\+\d{1,3}[\s().-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,4}[\s.-]?\d{3,4}/g;
  let match;
  while ((match = pattern.exec(source)) && out.length < limit) {
    const digits = match[0].replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 16) continue;
    if (seen.has(digits)) continue;
    seen.add(digits);
    out.push(match[0].trim());
  }
  return out;
}

/**
 * Order channels for the market. A verified link always beats a preset hint.
 * A MOBILE number promotes WhatsApp and SMS above everything else.
 */
const PACK_CODES = new Set(["PH", "BD", "IN", "AE", "GB", "SG", "BR", "US", "CA", "AU", "JP", "TH", "TW", "VN"]);

export function hasPackPreset(country) {
  const raw = String(country || "").trim();
  if (!raw) return false;
  let code = raw.toUpperCase();
  if (code.length > 2) code = (isoFromDialOrSlug(raw) || code.slice(0, 2)).toUpperCase();
  return PACK_CODES.has(code);
}

export function rankChannels(verified, preset, phoneType) {
  const hasPreset = Array.isArray(preset) && preset.length > 0;
  const base = hasPreset ? preset.slice() : GLOBAL_CHANNEL_ORDER.slice();
  const ordered = [];
  const push = (channel) => {
    if (channel && !ordered.includes(channel)) ordered.push(channel);
  };
  // A matched pack order wins. The mobile promotion is the global fallback.
  if (!hasPreset && isMobileType(phoneType)) {
    push("whatsapp");
    push("sms");
  }
  for (const channel of base) push(channel);
  for (const channel of GLOBAL_CHANNEL_ORDER) push(channel);
  for (const channel of Object.keys(verified || {})) push(channel);
  return ordered;
}

export function pickPrimaryChannel(verified, preset, phoneType) {
  const order = rankChannels(verified, preset, phoneType);
  if (!order.length) return "email";
  const reached = Object.keys(verified || {});
  if (reached.length) {
    for (const channel of order) if (reached.includes(channel)) return channel;
    return reached[0];
  }
  if (isMobileType(phoneType) && !order.includes("whatsapp")) return "whatsapp";
  return order[0] || "email";
}

// Plain English money leak, one sentence per code. No hype, no invented money.
export const MONEY_LEAK_TEXT = {
  NO_WEBSITE: "People who search this business cannot open a website, so they call a competitor instead.",
  NO_HTTPS: "Browsers mark the site as not secure, and many visitors leave before the page loads.",
  BROKEN_SSL: "The certificate is broken or expired, so visitors see a security warning.",
  BROKEN_LINK: "Buttons and links on the page lead nowhere, so interested visitors cannot take the next step.",
  NO_CTA: "The page has no clear call, form or booking button above the fold, so visitors leave without contacting the business.",
  NO_LOCAL_SCHEMA: "Search engines cannot confirm the address, hours and services, so the business shows up less often in local results.",
  HEAVY_PAGE: "The page is over 3 MB, so it loads slowly on mobile data and visitors drop off.",
  NOT_MOBILE: "The page is not built for mobile screens, where most local searches happen.",
  BURNING_AD_SPEND: "The business pays for ads but the landing page has no working conversion path, so paid clicks are wasted.",
  RICH_NO_WEBSITE: "The business has strong reviews but no real website, so its reputation does not turn into direct enquiries.",
  DIRECT_MOBILE: "A direct mobile number is available, so the owner can be reached without the front desk.",
  RECEPTION: "The listed number is a reception or toll free line, so the decision maker is one step away.",
  SLOW_PAGE: "The measured response is slow, so visitors wait and leave before the page appears.",
  WASTED_AD_PIXEL: "Tracking pixels are active, but there is no conversion path for the traffic they measure.",
};

const TITLE_PATTERN = "Owner|Founder|Co-Founder|CEO|Managing Partner|Director|Principal|President";
const NAME_PATTERN = "[A-Z][a-z]+(?:\\s+[A-Z][a-z]+){1,3}";

export const OWNER_TITLES = ["Owner", "Founder", "Co-Founder", "CEO", "Managing Partner", "Director", "Principal", "President"];

const OTHER_TITLES = ["Director", "Principal", "President", "CEO", "Owner", "Founder", "Co-Founder", "Managing Partner"];
const TITLE_RE = new RegExp("(" + TITLE_PATTERN + ")", "i");
const NAME_RE = new RegExp(NAME_PATTERN, "g");

/**
 * Extract leadership names next to a universal title from about, team,
 * leadership or footer text. Returns at most 12 candidates.
 */
export function extractOwnerCandidates(html) {
  const text = String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ");
  const out = [];
  const seen = new Set();
  const add = (name, title) => {
    const clean = String(name || "").replace(/\s+/g, " ").trim();
    if (!clean || clean.length > 60) return;
    if (seen.has(clean.toLowerCase())) return;
    seen.add(clean.toLowerCase());
    out.push({ name: clean, title });
  };
  for (const title of OTHER_TITLES) {
    const forward = new RegExp(NAME_PATTERN + "\\s*(?:,|-|is|our)?\\s*" + title.replace("-", "\\-"), "gi");
    let match;
    while ((match = forward.exec(text)) && out.length < 12) {
      add(match[0].replace(new RegExp(title + ".*$", "i"), "").replace(/[,\-]\s*$/, ""), title);
    }
    const backward = new RegExp(title.replace("-", "\\-") + "\\s*(?:,|-|:)?\\s*(" + NAME_PATTERN + ")", "gi");
    while ((match = backward.exec(text)) && out.length < 12) add(match[1], title);
  }
  return out.slice(0, 12);
}

export function detectTechStack(html) {
  const low = String(html || "").toLowerCase();
  if (low.includes("cdn.shopify.com") || low.includes("shopify.theme")) return "Shopify";
  if (low.includes("static.wixstatic.com") || low.includes("wix.com") || low.includes("wixsite")) return "Wix";
  if (low.includes("squarespace.com") || low.includes("static1.squarespace")) return "Squarespace";
  if (low.includes("wp-content") || low.includes("wp-json") || low.includes("wordpress")) return "WordPress";
  return "Custom";
}

export function isFreeSubdomain(url) {
  const low = String(url || "").toLowerCase();
  return ["wixsite", "blogspot", "linktr.ee", "facebook.com", "business.site", "wordpress.com"]
    .some((marker) => low.includes(marker));
}

export function detectAdSpend(html) {
  const low = String(html || "").toLowerCase();
  const signals = [];
  if (/aw-\d{6,}/i.test(low) || low.includes("googlesyndication") || low.includes("googleadservices")) signals.push("Google Ads");
  if (low.includes("fbq(") || low.includes("connect.facebook.net")) signals.push("Meta Pixel");
  if (low.includes("analytics.tiktok.com") || low.includes("ttq.load")) signals.push("TikTok Pixel");
  return signals;
}

export function brokenLinks(html, baseUrl) {
  const source = String(html || "");
  const out = [];
  const seen = new Set();
  const re = /href=["']([^"']+)["']/gi;
  let match;
  let host = "";
  try {
    host = baseUrl ? new URL(baseUrl).host : "";
  } catch (err) {
    host = "";
  }
  while ((match = re.exec(source)) && out.length < 3) {
    const href = String(match[1] || "").trim();
    if (!href) continue;
    if (href === "#" || /^javascript:/i.test(href) || href === "/" || href.startsWith("#")) {
      if (seen.has(href)) continue;
      seen.add(href);
      out.push({ url: baseUrl || href, reason: "dead_href" });
      continue;
    }
    if (!/^https?:\/\//i.test(href)) continue;
    let parsed;
    try {
      parsed = new URL(href);
    } catch (err) {
      continue;
    }
    if (host && parsed.host !== host) continue;
    if (seen.has(parsed.toString())) continue;
    seen.add(parsed.toString());
    if (out.length < 3 && /\/(404|missing|undefined|null)(\/|$)/i.test(parsed.pathname)) {
      out.push({ url: parsed.toString(), reason: "suspect_path" });
    }
  }
  return out;
}

/**
 * Build the defect list, tech stack, outreach link and plain English summary
 * for one lead. `facts` may carry html, site_bytes, dead_links and audit_time.
 */
export function auditLead(lead, facts = {}) {
  const item = { ...(lead || {}) };
  const html = String(facts.html || item.homepage_html || item.html || "");
  const siteUrl = String(item.website || item.site_url || "").trim();
  const defects = [];
  const add = (code) => {
    if (!defects.some((d) => d.code === code)) {
      defects.push({ code, label: code.replace(/_/g, " ").toLowerCase(), impact: MONEY_LEAK_TEXT[code] || "This defect costs the business enquiries." });
    }
  };
  const low = html.toLowerCase();
  const dead = facts.dead_links || brokenLinks(html, siteUrl);

  if (!siteUrl) add("NO_WEBSITE");
  if (siteUrl && /^http:\/\//i.test(siteUrl)) add("NO_HTTPS");
  if (item.ssl_ok === false || item.ssl_ok === 0) add("BROKEN_SSL");
  if (dead.length) add("BROKEN_LINK");
  if (siteUrl && html) {
    const hasForm = low.includes("<form");
    const hasClickToContact = /(?:wa\.me|tel:|mailto:|calendly|fresha|setmore|booksy|book now|contact us)/i.test(html);
    if (!hasForm && !hasClickToContact) add("NO_CTA");
    const schema = /"@type"\s*:\s*"(LocalBusiness|Organization|Store|[A-Za-z]*Service)"/i.test(html);
    if (!schema) add("NO_LOCAL_SCHEMA");
    const bytes = Number(facts.site_bytes || item.site_bytes || item.page_bytes || 0) || 0;
    if (bytes > 3 * 1024 * 1024) add("HEAVY_PAGE");
    if (/<meta[^>]+name=["']viewport["']/i.test(html) === false) add("NOT_MOBILE");
    if (Number(item.site_load_seconds || item.load_seconds || 0) > 3.5) add("SLOW_PAGE");
    if (detectAdSpend(html).length) add("BURNING_AD_SPEND");
  }
  const phoneType = String(item.phone_type || "").toUpperCase();
  if (phoneType === "MOBILE" || String(item.secondary_phone || "").trim()) add("DIRECT_MOBILE");
  if (String(item.reception_number || "").trim() || phoneType === "FIXED_LINE" || phoneType === "TOLL_FREE") add("RECEPTION");
  const rating = parseFloat(item.rating || 0) || 0;
  const reviews = parseInt(item.reviews || item.reviews_count || 0, 10) || 0;
  if (rating >= 4.3 && reviews >= 30 && (!siteUrl || isFreeSubdomain(siteUrl))) add("RICH_NO_WEBSITE");

  const tech = siteUrl ? detectTechStack(html) : "None";
  const leaks = defects
    .map((d) => MONEY_LEAK_TEXT[d.code])
    .filter(Boolean)
    .slice(0, 4);
  const summary = leaks.length ? leaks.join(" ") : "No verifiable conversion problem found in the audited page.";
  return {
    defects,
    defect_codes: defects.map((d) => d.code),
    money_leak_summary: summary,
    tech_stack: tech,
    dead_links: dead.slice(0, 3),
    detect: detectAdSpend(html),
    outreach_url: buildOutreachUrl({
      channel: item.primary_channel,
      phone: item.phone,
      email: item.email || item.email_found,
      defect: defects[0] ? defects[0].code : "",
      business: item.business_name || item.name,
    }),
  };
}

export function buildOutreachUrl({ channel, phone, email, defect, business }) {
  const digits = String(phone || "").replace(/\D/g, "");
  const note = encodeURIComponent(
    "Hi " + (business || "there") + ", I noticed " + (MONEY_LEAK_TEXT[defect] || "a fixable problem on your site") + " Can I send the short fix list?"
  );
  const target = String(channel || "").toLowerCase();
  if ((target === "whatsapp" || target === "sms") && digits.length >= 8) {
    if (target === "whatsapp") return "https://wa.me/" + digits + "?text=" + note;
    return "sms:+" + digits + "?&body=" + note;
  }
  if (target === "email" && email) return "mailto:" + email + "?subject=" + encodeURIComponent("Quick website audit") + "&body=" + note;
  if (digits.length >= 8) return "tel:+" + digits;
  if (email) return "mailto:" + email;
  return "";
}

/**
 * Local benchmark line from the same scan batch. No competitor is named.
 */
export function benchmarkLine(batch) {
  const rows = Array.isArray(batch) ? batch : [];
  if (rows.length < 2) return "";
  const ratings = rows.map((r) => parseFloat(r.rating || 0) || 0).filter((v) => v > 0);
  const reviews = rows.map((r) => parseInt(r.reviews || r.reviews_count || 0, 10) || 0);
  const mobile = rows.filter((r) => r.mobile_ready === true || r.mobile_ready === 1).length;
  if (!ratings.length) return "";
  const avgRating = ratings.reduce((a, b) => a + b, 0) / ratings.length;
  const avgReviews = reviews.reduce((a, b) => a + b, 0) / rows.length;
  const mobilePct = Math.round((mobile / rows.length) * 100);
  return "Local benchmark: " + avgRating.toFixed(1) + " average rating, " +
    Math.round(avgReviews) + " average reviews, " + mobilePct + " percent mobile ready.";
}

export const _internal = { cleanPhoneInput, NAME_RE, TITLE_RE };
