"""Track C: off-Maps Facebook and Instagram business discovery and enrichment.

v7.1 changes:
  * Positive queries only. Chained negative URL operators and a mandatory "+880"
    quote are gone: DuckDuckGo treated them as a near-empty query and local
    pages that write 01712 345678 were never matched.
  * Local mobile prefixes per country drive the phone token instead.
  * Post, video, photo, group, event, /p/ and /reel/ URLs are filtered locally
    in Python, so no operator is spent on them.
  * Recent activity (2025 or 2026) is required before a page is accepted.
  * Each niche search term runs once. There is no "<term> Center" duplicate
    generator, so a sweep never burns two API credits on the same intent.
"""

import re
from urllib.parse import urlparse

EXCLUDED_PATHS = (
    "/posts/", "/videos/", "/photos/", "/groups/", "/events/",
    "/p/", "/reel/", "/reels/", "/stories/", "/watch/", "/hashtag/",
)

RECENT_YEARS = ("2025", "2026")

# Local mobile prefixes. These are the leading digits people actually print on
# a Facebook page in each market, not the international dial code.
MOBILE_PREFIXES = {
    "BD": ("017", "018", "019", "016", "015", "013", "014"),
    "PH": ("0917", "0918", "0919", "0920", "0921", "0927", "0999"),
    "US": ("212", "310", "415", "646", "702", "305", "312"),
    "CA": ("416", "604", "514", "647", "780", "902"),
    "GB": ("07", "077", "078", "079"),
    "AE": ("050", "052", "055", "056"),
    "SA": ("050", "053", "055", "056"),
    "SG": ("8", "9"),
    "DE": ("015", "016", "017"),
    "NL": ("06",),
    "IE": ("083", "085", "086", "087", "089"),
    "AU": ("04",),
    "NZ": ("02",),
    "CH": ("07",),
    "FR": ("06", "07"),
    "ES": ("6", "7"),
    "IT": ("3",),
    "ZA": ("06", "07", "08"),
    "MY": ("01",),
    "QA": ("3", "5", "6", "7"),
}

METRIC_RE = re.compile(
    r"([\d][\d,.]*)\s*([KM])?\s*(followers?|likes?|views?|comments?)", re.IGNORECASE
)
PHONE_RE = re.compile(r"(?:\+|00)?\d[\d\s().-]{7,18}\d")
YEAR_RE = re.compile(r"\b(20\d{2})\b")


def _number(raw, suffix=""):
    text = str(raw or "").replace(",", "")
    try:
        value = float(text)
    except ValueError:
        return 0
    suffix = str(suffix or "").upper()
    if suffix == "K":
        value *= 1000
    elif suffix == "M":
        value *= 1000000
    return int(round(value))


def parse_metrics(text):
    """Parse followers, likes, views and comments with K and M multipliers."""
    data = {"followers": 0, "views": 0, "comments": 0}
    for match in METRIC_RE.finditer(str(text or "")):
        value = _number(match.group(1), match.group(2) or "")
        kind = match.group(3).lower()
        if kind.startswith("follower"):
            data["followers"] = max(data["followers"], value)
        elif kind.startswith("like"):
            data["followers"] = max(data["followers"], value)
        elif kind.startswith("view"):
            data["views"] = max(data["views"], value)
        elif kind.startswith("comment"):
            data["comments"] = max(data["comments"], value)
    return data


def social_url(raw):
    """Return a clean page URL, or empty for a post, reel, group or event."""
    text = str(raw or "").strip()
    if not text:
        return ""
    if text.startswith("//"):
        text = "https:" + text
    if not text.lower().startswith(("http://", "https://")):
        text = "https://" + text
    low = text.lower()
    if "facebook.com" not in low and "instagram.com" not in low:
        return ""
    path = urlparse(text).path.lower()
    if any(marker in path for marker in EXCLUDED_PATHS):
        return ""
    return text


def is_recent(text):
    """True when the snippet mentions 2025 or 2026, so dead pages are skipped."""
    years = {match.group(1) for match in YEAR_RE.finditer(str(text or ""))}
    return any(year in RECENT_YEARS for year in years)


def is_inactive(metrics):
    return (
        int(metrics.get("followers") or 0) < 50
        and int(metrics.get("views") or 0) == 0
        and int(metrics.get("comments") or 0) == 0
    )


def high_traction(metrics):
    return int(metrics.get("followers") or 0) >= 1000 or int(metrics.get("views") or 0) >= 5000


def clean_name(title):
    text = str(title or "").split("|")[0].split(" - ")[0]
    for marker in ("Facebook", "Instagram", "(@", "on Instagram"):
        text = text.replace(marker, "")
    return re.sub(r"\s+", " ", text).strip(" .-:")[:120]


def parse_result(item):
    """Normalize one organic result into a social traction candidate."""
    if not isinstance(item, dict):
        return None
    url = social_url(item.get("link") or item.get("url") or "")
    if not url:
        return None
    title = str(item.get("title") or "")
    snippet = str(item.get("snippet") or item.get("description") or "")
    if not is_recent(title + " " + snippet):
        return None
    metrics = parse_metrics(title + " " + snippet)
    if is_inactive(metrics):
        return None
    phone_match = PHONE_RE.search(snippet)
    result = {
        "name": clean_name(title) or urlparse(url).path.strip("/").replace("-", " ").title(),
        "fb_url": url if "facebook.com" in url.lower() else "",
        "instagram_url": url if "instagram.com" in url.lower() else "",
        "social_url": url,
        "followers": metrics["followers"],
        "views": metrics["views"],
        "comments": metrics["comments"],
        "high_traction": high_traction(metrics),
        "phone_raw": phone_match.group(0) if phone_match else "",
        "snippet": snippet,
        "off_maps": True,
        "track": "Track C",
    }
    return result


def mobile_prefixes(market):
    """Return the local mobile prefixes for the market country code."""
    market_meta = getattr(market, "MARKET", market if isinstance(market, dict) else {}) or {}
    code = str(market_meta.get("country_code") or "").replace("+", "")
    aliases = {
        "880": "BD", "63": "PH", "1": "US", "44": "GB", "971": "AE", "966": "SA",
        "65": "SG", "49": "DE", "31": "NL", "353": "IE", "61": "AU", "64": "NZ",
        "41": "CH", "33": "FR", "34": "ES", "39": "IT", "27": "ZA", "60": "MY",
        "974": "QA",
    }
    iso = aliases.get(code, "")
    if market_meta.get("slug") in ("ca_general",):
        iso = "CA"
    if market_meta.get("slug") in ("us_general",):
        iso = "US"
    return list(MOBILE_PREFIXES.get(iso, ()))


def search_term(niche):
    """One clean niche term. Never appends a second ' Center' suffix."""
    term = re.sub(r"\s+", " ", str(niche or "").strip())
    return term


def build_queries(market, niches=("clinic", "dentist"), zones=None):
    """Positive localized social queries with a local mobile prefix token.

    Each niche runs once per zone with up to three prefix variants. There are
    no negative URL operators and no mandatory dial-code quote, so DuckDuckGo
    returns real pages instead of an empty result set.
    """
    market_meta = getattr(market, "MARKET", market if isinstance(market, dict) else {}) or {}
    country = str(market_meta.get("country") or market_meta.get("city") or "")
    dial = str(market_meta.get("country_code") or "")
    zones = list(
        zones or [zone.get("name") for zone in (market.pockets() if hasattr(market, "pockets") else [])]
    )
    prefixes = mobile_prefixes(market)[:3] or ([dial] if dial else [])
    queries = []
    seen = set()
    for zone in zones[:3] or [""]:
        for niche in niches:
            term = search_term(niche)
            if not term:
                continue
            for prefix in prefixes:
                parts = []
                if str(zone).strip():
                    parts.append('"' + str(zone).strip() + '"')
                parts.append('"' + term + '"')
                if prefix:
                    parts.append('"' + str(prefix) + '"')
                if country:
                    parts.append(country)
                for host in ("facebook.com", "instagram.com"):
                    query = "site:" + host + " " + " ".join(parts)
                    if query not in seen:
                        seen.add(query)
                        queries.append(query)
    return queries


def maps_listed(name, zone, maps_fn=None):
    """Cross-check a social page against Maps. No callback means unverified, not listed."""
    if not maps_fn:
        return False
    try:
        results = maps_fn(str(name) + " " + str(zone)) or []
    except Exception:
        return False
    wanted = re.sub(r"[^a-z0-9]+", "", str(name).lower())
    for item in results:
        found = re.sub(r"[^a-z0-9]+", "", str(item.get("name") or "").lower())
        if wanted and (wanted in found or found in wanted):
            return True
    return False


def discover(market, organic_fn, niches=("clinic", "dentist"), zones=None, maps_fn=None):
    """Discover off-Maps social businesses through API or free organic search."""
    found = []
    seen = set()
    zone_list = list(zones or [market.MARKET.get("city") or ""])
    for query in build_queries(market, niches=niches, zones=zone_list):
        zone_name = next((zone for zone in zone_list if str(zone) and str(zone) in query), "")
        try:
            results = organic_fn(query) or []
        except Exception:
            continue
        for item in results:
            candidate = parse_result(item)
            if not candidate or candidate["social_url"] in seen:
                continue
            candidate["zone"] = zone_name
            if maps_listed(candidate["name"], zone_name, maps_fn):
                continue
            seen.add(candidate["social_url"])
            found.append(candidate)
    return found


def merge_or_create(existing, candidate, market):
    """Merge social URLs into a Maps lead, or create an off-Maps Track C lead."""
    wanted = re.sub(r"[^a-z0-9]+", "", str(candidate.get("name") or "").lower())
    for lead in existing or []:
        found = re.sub(r"[^a-z0-9]+", "", str(lead.get("name") or "").lower())
        if wanted and found and (wanted in found or found in wanted):
            merged = dict(lead)
            if candidate.get("fb_url"):
                merged["fb_url"] = candidate["fb_url"]
            if candidate.get("instagram_url"):
                merged["instagram_url"] = candidate["instagram_url"]
            merged["followers"] = max(int(merged.get("followers") or 0), int(candidate.get("followers") or 0))
            merged["views"] = max(int(merged.get("views") or 0), int(candidate.get("views") or 0))
            merged["comments"] = max(int(merged.get("comments") or 0), int(candidate.get("comments") or 0))
            merged["track_note"] = "Maps lead with verified social traction"
            return merged, False
    phone = (
        market.normalize_phone(candidate.get("phone_raw") or "")
        if market and hasattr(market, "normalize_phone")
        else {"ok": False}
    )
    lead = {
        "place_id": "",
        "name": candidate.get("name") or "",
        "zone": (candidate.get("zone") or (market.MARKET.get("city") if market else "") or ""),
        "tier": "Tier-2",
        "track": "Track C",
        "track_note": "Off-Maps social business. No Google Maps listing found.",
        "off_maps": True,
        "site_url": "",
        "fb_url": candidate.get("fb_url") or "",
        "instagram_url": candidate.get("instagram_url") or "",
        "followers": int(candidate.get("followers") or 0),
        "views": int(candidate.get("views") or 0),
        "comments": int(candidate.get("comments") or 0),
        "rating": 0,
        "reviews": 0,
        "phone": phone.get("phone") or "",
        "wa_number": phone.get("wa_number") or "",
        "wa_link": market.wa_link(phone.get("wa_number") or "") if market else "",
        "proof": "Off-Maps social discovery: " + str(candidate.get("social_url") or ""),
        "address": "",
        "maps_url": "",
        "status": "LOCKED",
        "source": "track_c",
        "cms_platform": "Social only",
        "ssl_ok": False,
        "has_booking_widget": False,
        "has_whatsapp_widget": False,
        "ad_pixels": [],
        "schema_types": [],
        "missing_ai_schema": True,
        "site_health_score": 0,
        "conversion_path": "none",
        "defects": ["no_site", "off_maps", "no_conversion"],
    }
    lead["sales_hook"] = (
        str(lead["followers"]) + " social followers and " + str(lead["views"])
        + " short video views with no Google Maps listing. "
        + lead["name"] + " has no booking path, so social enquiries have nowhere to land."
    )
    lead["recommended_offer"] = "Social to site funnel: one page booking site, Maps profile and review proof"
    return lead, True
