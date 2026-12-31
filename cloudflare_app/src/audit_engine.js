/**
 * RentaSweep universal audit engine v9.0.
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

/** Version of the audit rule registry. Bump on any rule change. */
export const AUDIT_RULES_VERSION = "9.0.0";

// ------------------------------------------------------------------ rule registry
// Every finding the audit engine can emit is declared here with a stable rule
// ID, severity, confidence, evidence requirement and remediation guidance.
// Generic rules apply to every website. Niche rules apply only when the lead's
// niche maps to a supported industry family.
export const AUDIT_RULE_REGISTRY = [
  { id: "NO_WEBSITE", name: "No website", family: "generic", niche: "all", severity: "high", confidence: "verified", evidence: "No website URL on the listing or in the lead record.", remediation: "Publish a simple site with services, location, hours and a contact path.", code: "NO_WEBSITE" },
  { id: "NO_HTTPS", name: "No HTTPS", family: "generic", niche: "all", severity: "high", confidence: "verified", evidence: "The supplied website URL uses http instead of https.", remediation: "Install a TLS certificate and redirect all http traffic to https.", code: "NO_HTTPS" },
  { id: "BROKEN_SSL", name: "Certificate problem", family: "generic", niche: "all", severity: "high", confidence: "medium", evidence: "The fetch reported a TLS/SSL failure or an http-only site.", remediation: "Renew or fix the TLS certificate and test the chain on a phone.", code: "BROKEN_SSL" },
  { id: "BROKEN_LINK", name: "Broken or dead links", family: "generic", niche: "all", severity: "medium", confidence: "medium", evidence: "A sampled same-origin link returned an error, a 404-style path or a placeholder href.", remediation: "Fix or remove the dead links found in the evidence list.", code: "BROKEN_LINK" },
  { id: "NO_CTA", name: "No clear call to action", family: "generic", niche: "all", severity: "high", confidence: "heuristic", evidence: "No form, tel:, mailto:, booking widget or contact call to action was found in the page HTML.", remediation: "Add a visible primary action above the fold: call, form, booking or message.", code: "NO_CTA" },
  { id: "NO_LOCAL_SCHEMA", name: "No local business structured data", family: "generic", niche: "all", severity: "medium", confidence: "heuristic", evidence: "No LocalBusiness, Organization, Store or Service JSON-LD type was found.", remediation: "Add JSON-LD structured data with name, address, phone, hours and services.", code: "NO_LOCAL_SCHEMA" },
  { id: "HEAVY_PAGE", name: "Heavy page", family: "generic", niche: "all", severity: "medium", confidence: "verified", evidence: "The page body was larger than 3 MB.", remediation: "Compress and resize images, and move large assets off the critical path.", code: "HEAVY_PAGE" },
  { id: "NOT_MOBILE", name: "No mobile viewport", family: "generic", niche: "all", severity: "high", confidence: "verified", evidence: "The HTML has no viewport meta tag. This is a layout signal, not a usability test.", remediation: "Add a responsive viewport meta tag and test the main pages on a phone.", code: "NOT_MOBILE" },
  { id: "SLOW_PAGE", name: "Slow response", family: "generic", niche: "all", severity: "medium", confidence: "medium", evidence: "The measured load time was over 3.5 seconds.", remediation: "Reduce server response time, cache assets and compress the page.", code: "SLOW_PAGE" },
  { id: "BURNING_AD_SPEND", name: "Ads without a conversion path", family: "generic", niche: "all", severity: "high", confidence: "heuristic", evidence: "Ad or analytics pixels were found while no form or click-to-contact path was present.", remediation: "Send ad traffic to a page with a clear form, call button or booking path.", code: "BURNING_AD_SPEND" },
  { id: "DIRECT_MOBILE", name: "Direct mobile number available", family: "generic", niche: "all", severity: "info", confidence: "medium", evidence: "The phone number classified as mobile or a second mobile number was found.", remediation: "Use the direct mobile route; verify WhatsApp before using a WhatsApp link.", code: "DIRECT_MOBILE" },
  { id: "RECEPTION", name: "Reception or landline number", family: "generic", niche: "all", severity: "info", confidence: "medium", evidence: "The listed number classified as fixed line or toll free, or a reception number was found.", remediation: "Ask reception for the owner or the decision maker.", code: "RECEPTION" },
  { id: "RICH_NO_WEBSITE", name: "Strong reviews without a real website", family: "generic", niche: "all", severity: "high", confidence: "medium", evidence: "Rating 4.3 or higher, 30 or more reviews, and no website or only a free subdomain.", remediation: "Build a simple owned website that turns the existing reputation into enquiries.", code: "RICH_NO_WEBSITE" },
  // Niche families. These are evaluated only when the niche text matches the family.
  { id: "HC_APPOINTMENT_ACCESS", name: "Appointment access", family: "niche", niche: "healthcare", severity: "medium", confidence: "heuristic", evidence: "No booking widget or appointment/book/schedule wording was found.", remediation: "Add a visible appointment or booking path near the top of the page." },
  { id: "HC_PRACTITIONER_PROFILES", name: "Practitioner profiles", family: "niche", niche: "healthcare", severity: "low", confidence: "heuristic", evidence: "No doctor, practitioner, specialist or team section wording was found.", remediation: "Add short practitioner profiles with role and specialty." },
  { id: "FOOD_MENU", name: "Menu visibility", family: "niche", niche: "restaurants", severity: "medium", confidence: "heuristic", evidence: "No menu wording or menu page link was found.", remediation: "Publish the menu as readable text or a fast page and link it in the header." },
  { id: "FOOD_ORDERING", name: "Ordering path", family: "niche", niche: "restaurants", severity: "medium", confidence: "heuristic", evidence: "No online ordering, delivery or takeaway wording was found.", remediation: "Add an ordering or reservation path, or state clearly how to order." },
  { id: "FOOD_HOURS", name: "Opening hours", family: "niche", niche: "restaurants", severity: "low", confidence: "heuristic", evidence: "No opening-hours wording was found in the page HTML.", remediation: "Show opening hours in text and in structured data." },
  { id: "RE_LISTINGS", name: "Property listings", family: "niche", niche: "real_estate", severity: "medium", confidence: "heuristic", evidence: "No listing, property, for-sale or for-rent wording was found.", remediation: "Show current listings with clear photos, price and location." },
  { id: "RE_INQUIRY", name: "Property inquiry path", family: "niche", niche: "real_estate", severity: "medium", confidence: "heuristic", evidence: "No form, contact, enquiry or viewing-request path was found.", remediation: "Add an inquiry form or viewing request on every listing." },
  { id: "RE_AGENT_PROFILES", name: "Agent profiles", family: "niche", niche: "real_estate", severity: "low", confidence: "heuristic", evidence: "No agent, advisor or team profile wording was found.", remediation: "Add agent profiles with contact details and credentials." },
  { id: "EC_CHECKOUT_PATH", name: "Cart and checkout path", family: "niche", niche: "ecommerce", severity: "high", confidence: "heuristic", evidence: "No cart, checkout, add-to-cart or buy-now wording was found.", remediation: "Make the product-to-checkout path obvious and test it on a phone." },
  { id: "EC_POLICY_PAGES", name: "Shipping and returns information", family: "niche", niche: "ecommerce", severity: "medium", confidence: "heuristic", evidence: "No shipping, returns, refund or policy wording was found.", remediation: "Publish shipping, returns and refund policy pages and link them in the footer." },
  { id: "EC_PRODUCT_INFO", name: "Product information", family: "niche", niche: "ecommerce", severity: "low", confidence: "heuristic", evidence: "No product, price or stock wording was found on the audited page.", remediation: "Show price, stock and key product details on each product page." },
  { id: "HOSP_BOOKING_PATH", name: "Booking path", family: "niche", niche: "hospitality", severity: "high", confidence: "heuristic", evidence: "No booking, reservation or availability wording was found.", remediation: "Add a clear booking or reservation action with dates and rates." },
  { id: "HOSP_ROOM_INFO", name: "Room and rate information", family: "niche", niche: "hospitality", severity: "medium", confidence: "heuristic", evidence: "No rooms, suites, accommodation or rates wording was found.", remediation: "Add room types with photos and rate information." },
  { id: "HOSP_AMENITIES", name: "Amenities information", family: "niche", niche: "hospitality", severity: "low", confidence: "heuristic", evidence: "No amenities wording such as wifi, breakfast, pool or parking was found.", remediation: "List the amenities guests care about on the main page." },
  { id: "PRO_SERVICES", name: "Services clarity", family: "niche", niche: "professional_services", severity: "medium", confidence: "heuristic", evidence: "No services, practice areas, solutions or expertise wording was found.", remediation: "Describe services and who they are for in plain language." },
  { id: "PRO_CREDENTIALS", name: "Credentials and trust signals", family: "niche", niche: "professional_services", severity: "medium", confidence: "heuristic", evidence: "No credentials, licence, certification or award wording was found.", remediation: "Show relevant licences, certifications and professional memberships." },
  { id: "PRO_TEAM", name: "Team visibility", family: "niche", niche: "professional_services", severity: "low", confidence: "heuristic", evidence: "No team, partner, advisor or about-us wording was found.", remediation: "Add a short team section with names, roles and contact details." },
];

export const INDUSTRY_KEYWORDS = {
  healthcare: ["dent", "clinic", "doctor", "medical", "health", "hospital", "physio", "chiro", "dermatolog", "orthodont", "optom", "pharmac", "therap", "veterinar", "surgeon", "pediatr", "cardio"],
  restaurants: ["restaurant", "cafe", "café", "coffee", "bakery", "bistro", "pub", "pizzeria", "pizza", "catering", "kitchen", "grill", "diner", "food", "tea house", "juice", "burger", "sushi"],
  real_estate: ["real estate", "realty", "property", "properties", "realtor", "estate agent", "broker", "apartment", "homes"],
  ecommerce: ["e-commerce", "ecommerce", "online shop", "online store", "shopify", "boutique shop", "boutique store", "boutique clothing", "retail", "store"],
  hospitality: ["hotel", "resort", "hostel", "guest house", "guesthouse", "lodge", "inn", "bed and breakfast", "bnb", "motel", "villa"],
  professional_services: ["law", "lawyer", "attorney", "legal", "accounting", "accountant", "consult", "architect", "financial", "insurance", "tax", "audit firm", "agency"],
};

export const INDUSTRY_LABELS = {
  healthcare: "Healthcare and clinics",
  restaurants: "Restaurants and food",
  real_estate: "Real estate",
  ecommerce: "E-commerce",
  hospitality: "Hospitality",
  professional_services: "Professional services",
};

export function detectIndustry(nicheText) {
  const text = String(nicheText || "").toLowerCase();
  if (!text) return "";
  for (const [industry, words] of Object.entries(INDUSTRY_KEYWORDS)) {
    if (words.some((word) => text.includes(word))) return industry;
  }
  return "";
}

export function rulesForNiche(nicheText) {
  const industry = detectIndustry(nicheText);
  return AUDIT_RULE_REGISTRY.filter((rule) => rule.family === "generic" || (industry && rule.niche === industry));
}

// Each niche rule passes when the expected element is present. A missing
// element produces a finding with the rule's copy as remediation guidance.
const NICHE_TESTS = {
  HC_APPOINTMENT_ACCESS: (low) => /(calendly|fresha|cliniko|setmore|booksy|doctolib|zocdoc|appointment|book (now|online|an appointment)|schedule (an? )?(appointment|visit)|request (an? )?appointment)/i.test(low),
  HC_PRACTITIONER_PROFILES: (low) => /(our (doctors|team|specialists|staff|practitioners)|dr\.?\s+[a-z]|meet (our|the) (doctors|team|specialists)|practitioner|our specialists|consultant)/i.test(low),
  FOOD_MENU: (low) => /(menu|menus|dinner|lunch)/i.test(low),
  FOOD_ORDERING: (low) => /(order (online|now|food)|online order|delivery|takeaway|take-out|takeout|uber eats|doordash|grubhub|zomato|swiggy|foodpanda|glovo|deliveroo|reserve (a table|now))/i.test(low),
  FOOD_HOURS: (low) => /(opening hours|business hours|open (daily|monday|mon|every day)|hours|mon\s*[--]\s*(fri|sun|sat)|monday)/i.test(low),
  RE_LISTINGS: (low) => /(listings?|properties|for sale|for rent|featured homes|search homes)/i.test(low),
  RE_INQUIRY: (low) => /(<form|contact|enquir|inquir|viewing|schedule (a )?visit)/i.test(low),
  RE_AGENT_PROFILES: (low) => /(our agents?|meet (our|the) team|agents?|advisor|adviser|realtor|our team)/i.test(low),
  EC_CHECKOUT_PATH: (low) => /(add to cart|cart|checkout|buy now|order now|shop now)/i.test(low),
  EC_POLICY_PAGES: (low) => /(shipping|return policy|returns|refund|privacy policy|terms of (service|sale))/i.test(low),
  EC_PRODUCT_INFO: (low) => /(product|price|in stock|sku|[$€£¥]\s?\d)/i.test(low),
  HOSP_BOOKING_PATH: (low) => /(book (now|a room|your stay)|reserve|reservation|availability|check-?in|booking)/i.test(low),
  HOSP_ROOM_INFO: (low) => /(rooms?|suites?|accommodation|stay|rates)/i.test(low),
  HOSP_AMENITIES: (low) => /(amenities|wi-?fi|pool|spa|breakfast|parking|gym)/i.test(low),
  PRO_SERVICES: (low) => /(services|practice areas|what we do|solutions|expertise)/i.test(low),
  PRO_CREDENTIALS: (low) => /(credentials|certified|licensed|accredited|years of experience|awards?|memberships?)/i.test(low),
  PRO_TEAM: (low) => /(our team|attorneys|lawyers|partners|consultants|advisors|advisers|meet us|about us)/i.test(low),
};

function nicheFindingsFor(industry, low, html) {
  if (!industry || !html) return [];
  const out = [];
  for (const rule of AUDIT_RULE_REGISTRY) {
    if (rule.family !== "niche" || rule.niche !== industry) continue;
    const test = NICHE_TESTS[rule.id];
    if (!test || test(low, html)) continue;
    out.push({
      rule_id: rule.id,
      name: rule.name,
      family: "niche",
      niche: industry,
      severity: rule.severity,
      confidence: rule.confidence,
      evidence: rule.evidence,
      remediation: rule.remediation,
      version: AUDIT_RULES_VERSION,
      status: "fail",
      applicability: "applicable",
      method: "keyword_presence_check",
      evidence_items: [{ type: "html_signal", observed: "None of the expected wording or markup for this niche rule was found in the fetched HTML.", method: "keyword_presence_check" }],
      limitations: ["Keyword presence is a heuristic. Missing wording does not prove the feature is absent."],
    });
  }
  return out;
}

// ------------------------------------------------------------------ site archetype
// Not every website is a local shop. A SaaS pricing page should not be scored on
// local-business schema, and an online store should not be scored on local schema.
export const SITE_ARCHETYPES = [
  "local_service", "saas", "ecommerce", "marketplace_directory",
  "publisher_blog", "portfolio", "government_nonprofit", "informational", "booking", "unknown",
];
const LOCAL_ARCHETYPES = new Set(["local_service", "unknown", "booking"]);

export function detectArchetype(html, nicheText, siteUrl) {
  const lowHtml = String(html || "").toLowerCase();
  const text = String(nicheText || "").toLowerCase() + " " + String(siteUrl || "").toLowerCase();
  const signals = [];
  const add = (signal) => { if (!signals.includes(signal)) signals.push(signal); };
  if (/\b(saas|software as a service|b2b software|api platform|developer platform)\b/.test(text)) add("niche_or_url_saas");
  if (/(free trial|start free|book a demo|request a demo|api reference|developer docs|integrations|pricing plans)/i.test(lowHtml)) add("html_saas_offer");
  if (/(pricing|plans)/i.test(lowHtml) && /(per (user|seat|month)|\/mo\b|monthly billing|annual billing)/i.test(lowHtml)) add("html_saas_pricing");
  const localMarkup = /("@type"\s*:\s*"(localbusiness|dentist|restaurant|store|hotel|medicalbusiness|autorepair|plumber|electrician|attorney|realestateagent)"|postaladdress|openinghours)/i.test(lowHtml);
  const localWording = /\b(near me|opening hours|our location|visit us|walk-?ins?)\b/i.test(lowHtml);
  const nicheLocal = Boolean(detectIndustry(nicheText));
  if (localMarkup || localWording || nicheLocal) add("local_service_cue");
  if (/(add to cart|checkout|shopify|woocommerce)/i.test(lowHtml)) add("html_ecommerce_cart");
  if (/(directory|marketplace|compare listings|browse listings|find a (pro|business|provider))/i.test(lowHtml)) add("html_directory_cue");
  if (/(<article|latest posts|subscribe to our newsletter)/i.test(lowHtml)) add("html_publisher_cue");
  let type = "unknown";
  if (signals.includes("html_ecommerce_cart")) type = "ecommerce";
  else if (signals.includes("html_directory_cue")) type = "marketplace_directory";
  else if (signals.includes("html_publisher_cue")) type = "publisher_blog";
  else if ((signals.includes("niche_or_url_saas") || signals.includes("html_saas_offer") || signals.includes("html_saas_pricing")) && !signals.includes("local_service_cue")) type = "saas";
  else if (signals.includes("local_service_cue")) type = "local_service";
  const confidence = type === "unknown" ? "low" : (localMarkup || signals.length >= 2) ? "medium" : "low";
  return {
    type,
    confidence,
    signals,
    rule: "Archetype is inferred from HTML markers and niche text. It is a heuristic, not a site classification service.",
  };
}

// Returns applicable, applicable_with_review or not_applicable for a defect code.
export function findingApplicability(code, archetypeType) {
  const type = String(archetypeType || "unknown");
  if (code === "NO_LOCAL_SCHEMA" || code === "RICH_NO_WEBSITE") {
    return LOCAL_ARCHETYPES.has(type) ? "applicable" : "not_applicable";
  }
  if (code === "BURNING_AD_SPEND") return type === "saas" || type === "publisher_blog" ? "applicable_with_review" : "applicable";
  return "applicable";
}

function observedFor(code) {
  switch (code) {
    case "NO_WEBSITE": return "No website URL is stored on the lead.";
    case "NO_HTTPS": return "The stored website URL uses http instead of https.";
    case "BROKEN_SSL": return "The fetch reported ssl_ok false or an http-only site.";
    case "BROKEN_LINK": return "A sampled href is a dead anchor or a suspect path.";
    case "NO_CTA": return "No <form>, tel:, mailto:, booking widget or contact call to action was found in the fetched HTML.";
    case "NO_LOCAL_SCHEMA": return "No LocalBusiness, Organization, Store or Service JSON-LD type was found in the fetched HTML.";
    case "HEAVY_PAGE": return "The fetched page body is larger than 3 MB.";
    case "NOT_MOBILE": return "No viewport meta tag was found in the fetched HTML.";
    case "SLOW_PAGE": return "The measured load time is over 3.5 seconds.";
    case "BURNING_AD_SPEND": return "Ad or analytics pixel markers were found and no form or click-to-contact path was found.";
    case "RICH_NO_WEBSITE": return "Rating is 4.3 or higher with 30 or more reviews and no owned website.";
    case "DIRECT_MOBILE": return "The phone number classified as mobile or a secondary mobile number is stored.";
    case "RECEPTION": return "The phone number classified as fixed line or toll free, or a reception number is stored.";
    default: return "The rule condition matched the collected facts.";
  }
}

// ------------------------------------------------------------------ social presence
// Extract publicly linked business social profiles from audited HTML only.
// This never logs in, never bypasses access controls and never claims that a
// profile is inactive. Activity checks are a separate, disabled-by-default step.
const SOCIAL_PATTERNS = [
  ["facebook", /https?:\/\/(?:www\.|m\.)?facebook\.com\/(?!sharer|share\.php|dialog|plugins|login|tr\?)[A-Za-z0-9_.\-\/]+/i],
  ["instagram", /https?:\/\/(?:www\.)?instagram\.com\/(?!accounts|p\/|explore|direct|developer)[A-Za-z0-9_.]+\/?/i],
  ["linkedin", /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:company|in|school)\/[A-Za-z0-9_%\-.]+/i],
  ["x", /https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(?!intent|share|home|search|i\/)[A-Za-z0-9_]{2,30}\/?/i],
  ["youtube", /https?:\/\/(?:www\.)?youtube\.com\/(?:@|c\/|channel\/|user\/)[A-Za-z0-9_\-\/]+/i],
  ["tiktok", /https?:\/\/(?:www\.)?tiktok\.com\/@[A-Za-z0-9_.]+/i],
];

export function extractSocialProfiles(html, options = {}) {
  const source = String(html || "");
  const observedAt = String(options.observedAt || new Date().toISOString());
  const out = [];
  for (const [platform, pattern] of SOCIAL_PATTERNS) {
    const match = source.match(pattern);
    if (!match) continue;
    const url = String(match[0] || "").replace(/["'<>\s]+$/g, "");
    if (!url) continue;
    out.push({
      platform,
      url: url.slice(0, 300),
      source: "website_html",
      verification: "public_link_found",
      state: "linked_from_website",
      observed_at: observedAt,
      activity: { state: "not_checked", note: "Public activity was not checked. This is not a claim of inactivity." },
    });
  }
  return out;
}

export function assessSocialActivity(profiles, providerResult) {
  // Extension point: a permitted provider can return { platform, state,
  // last_activity_at, lookback_days } per profile. Without a result every
  // profile stays not_checked. Never infer inactivity from a failed fetch.
  const list = Array.isArray(profiles) ? profiles : [];
  const results = providerResult && typeof providerResult === "object" ? providerResult : {};
  return list.map((profile) => {
    const observed = results[profile.platform];
    if (!observed || !observed.state) {
      return { ...profile, activity: { state: "not_checked", note: "Public activity was not checked. This is not a claim of inactivity." } };
    }
    return {
      ...profile,
      activity: {
        state: observed.state,
        last_activity_at: observed.last_activity_at || null,
        lookback_days: observed.lookback_days || null,
        observed_at: observed.observed_at || null,
        note: observed.note || "",
      },
    };
  });
}

// ------------------------------------------------------------------ phone states
// Four conservative states. A mobile number alone does not prove WhatsApp.
export const PHONE_STATES = {
  VERIFIED_WHATSAPP: "Verified WhatsApp-capable contact",
  DIRECT_MOBILE_UNVERIFIED: "Direct mobile - WhatsApp unverified",
  RECEPTION_LANDLINE: "Reception or landline",
  UNCLASSIFIED: "Unclassified or uncertain",
};

export function whatsappState(input = {}) {
  const type = String(input.phoneType || "").toUpperCase();
  if (input.whatsappVerified === true) return { state: "VERIFIED_WHATSAPP", label: PHONE_STATES.VERIFIED_WHATSAPP };
  if (type === "MOBILE" || String(input.secondaryPhone || "").trim()) {
    return { state: "DIRECT_MOBILE_UNVERIFIED", label: PHONE_STATES.DIRECT_MOBILE_UNVERIFIED };
  }
  if (type === "FIXED_LINE" || type === "TOLL_FREE" || String(input.receptionNumber || "").trim()) {
    return { state: "RECEPTION_LANDLINE", label: PHONE_STATES.RECEPTION_LANDLINE };
  }
  return { state: "UNCLASSIFIED", label: PHONE_STATES.UNCLASSIFIED };
}

// Business listing/profile URL from a source place ID. Returns "" when no ID exists.
export function businessProfileUrl(placeId) {
  const id = String(placeId || "").trim();
  if (!id) return "";
  return "https://www.google.com/maps/place/?q=place_id:" + encodeURIComponent(id).replace(/%3A/gi, ":");
}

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
  NOT_MOBILE: "The page has no mobile viewport tag, so it is not built for mobile screens where many local searches happen. This is a layout signal, not a usability test.",
  BURNING_AD_SPEND: "Ad or analytics pixels were found on the page while no form or click-to-contact path was found. Pixel presence alone does not prove paid spend.",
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
  const auditedAt = String(facts.audited_at || item.audited_at || new Date().toISOString());
  const archetype = item.archetype && item.archetype.type ? item.archetype : detectArchetype(html, item.niche || item.category || "", siteUrl);
  const defects = [];
  const add = (code) => {
    if (defects.some((d) => d.code === code)) return;
    const applicability = findingApplicability(code, archetype.type);
    // A rule that does not apply to this site archetype is not a defect and is
    // not scored. It is excluded from defects, money leaks and the friction list.
    if (applicability === "not_applicable") return;
    const rule = AUDIT_RULE_REGISTRY.find((r) => r.code === code) || {};
    defects.push({
      code,
      label: code.replace(/_/g, " ").toLowerCase(),
      impact: MONEY_LEAK_TEXT[code] || "This defect costs the business enquiries.",
      status: "fail",
      applicability,
      severity: rule.severity || "medium",
      confidence: rule.confidence || "medium",
      method: code === "NO_HTTPS" || code === "NO_WEBSITE" || code === "BROKEN_SSL" ? "url_and_fetch_check" : "bounded_html_check",
      evidence_items: [{ type: code === "DIRECT_MOBILE" || code === "RECEPTION" ? "phone_classification" : "html_signal", observed: observedFor(code), method: "checked_on_single_page", checked_at: auditedAt }],
      limitations: ["Single-page, bounded HTML check. Script-rendered content and pages other than the fetched URL are not covered."],
    });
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
  const industry = detectIndustry(item.niche);
  const nicheFindings = nicheFindingsFor(industry, low, html);
  const socialProfiles = siteUrl && html ? extractSocialProfiles(html, { observedAt: auditedAt }) : [];
  const genericFindings = defects.map((d) => {
    const rule = AUDIT_RULE_REGISTRY.find((r) => r.code === d.code) || {};
    return {
      rule_id: d.code,
      name: rule.name || String(d.code || "").replace(/_/g, " ").toLowerCase(),
      family: "generic",
      niche: "all",
      severity: rule.severity || "medium",
      confidence: rule.confidence || "medium",
      evidence: rule.evidence || String(d.impact || ""),
      remediation: rule.remediation || "Review the finding and fix the page.",
      version: AUDIT_RULES_VERSION,
      status: "fail",
      applicability: d.applicability || "applicable",
      method: d.method || "bounded_html_check",
      evidence_items: d.evidence_items || [],
      limitations: d.limitations || [],
    };
  });
  const phoneState = whatsappState({
    phoneType: item.phone_type,
    whatsappVerified: item.whatsapp_verified === true,
    secondaryPhone: item.secondary_phone,
    receptionNumber: item.reception_number,
  });
  return {
    defects,
    defect_codes: defects.map((d) => d.code),
    money_leak_summary: summary,
    findings: [...genericFindings, ...nicheFindings],
    niche_findings: nicheFindings,
    niche_detected: industry,
    archetype,
    audit_coverage: {
      pages_checked: siteUrl && html ? 1 : 0,
      method: siteUrl && html ? "single_page_bounded_html" : (siteUrl ? "fetch_only" : "listing_only"),
      limitations: [
        "One fetched page per audit. JavaScript-rendered content, logged-in views and extra pages are not tested.",
        "Keyword and markup checks are heuristics, not a usability or accessibility certification.",
        "Findings are suppressed when the inferred site archetype makes the rule not applicable.",
      ],
    },
    confidence: "heuristic",
    niche_label: INDUSTRY_LABELS[industry] || "",
    social_profiles: socialProfiles,
    social_activity: { state: "not_checked", note: "Public social activity is not checked by default. No inactivity claim is made." },
    phone_state: phoneState.state,
    phone_state_label: phoneState.label,
    rules_version: AUDIT_RULES_VERSION,
    audited_at: auditedAt,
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
