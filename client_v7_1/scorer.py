"""0-100 lead scoring, conversion gap boosts and GOD-TIER tags, v7.1.

v7.1 removes every revenue estimate. v7.0 turned reviews and ratings into a
monthly loss figure through invented basket values, which could not survive a
sales call. The score now measures verifiable conversion friction only, and
the leak text is a factual defect summary from friction.py.
"""

from urllib.parse import quote

import friction

from providers.base import to_float, to_int

GOD_RATING = 4.8
GOD_REVIEWS = 40
GOD_TIER1_REVIEWS = 25

OFFER_TIER_A = "Track A: First Blood (25k-30k BDT)"
OFFER_TIER_B = "Track B: Flagship (85k-135k BDT)"




def clamp(value, low=0.0, high=1.0):
    return max(low, min(high, value))


def offer_tier(track):
    return OFFER_TIER_A if track == "Track A" else OFFER_TIER_B


def breakdown(rating, reviews, tier="Tier-2", track="Track B", audit=None):
    rating = to_float(rating)
    reviews = to_int(reviews)
    audit = audit or {}
    parts = {
        "base": 10.0,
        "rating": round(clamp((rating - 4.5) / 0.5) * 25.0, 1),
        "reviews": round(clamp(reviews / 80.0) * 25.0, 1),
        "tier": 20.0 if str(tier).lower().startswith("tier-1") else 8.0,
        "track": 20.0 if track == "Track A" else (14.0 if track == "Track B" else 12.0),
    }
    if track == "Track C":
        followers = to_int(audit.get("followers"))
        views = to_int(audit.get("views"))
        if followers >= 1000 or views >= 5000:
            parts["social_traction"] = 28.0
        if audit.get("off_maps"):
            parts["off_maps_gap"] = 12.0
    pixels = audit.get("ad_pixels") or []
    if pixels:
        parts["ads"] = 12.0
    if audit.get("site_url") and audit.get("ssl_ok") is False:
        parts["ssl_gap"] = 10.0
    if audit.get("site_url") and not audit.get("has_booking_widget"):
        parts["booking_gap"] = 8.0
    if audit.get("site_url") and not audit.get("has_whatsapp_widget"):
        parts["whatsapp_gap"] = 6.0
    return parts


def score_lead(rating, reviews, tier="Tier-2", track="Track B", audit=None):
    total = sum(breakdown(rating, reviews, tier, track, audit).values())
    return int(round(clamp(total, 0.0, 100.0)))


def is_god_tier(rating, reviews, tier="Tier-2", track="Track B", score=None, audit=None):
    rating = to_float(rating)
    reviews = to_int(reviews)
    audit = audit or {}
    if track == "Track C" and (
        to_int(audit.get("followers")) >= 1000 or to_int(audit.get("views")) >= 5000
    ):
        return True
    if score is not None and int(score) >= 90 and (
        audit.get("ad_pixels") or not audit.get("site_url")
    ):
        return True
    if rating >= GOD_RATING and reviews >= GOD_REVIEWS:
        return True
    if str(tier).lower().startswith("tier-1") and reviews >= GOD_TIER1_REVIEWS and track == "Track A":
        return True
    return False


def track_rank(track):
    if track == "Track A":
        return 0
    if track == "Track C":
        return 2
    return 1


def lead_sort_key(lead):
    return (
        0 if lead.get("god") else 1,
        track_rank(lead.get("track")),
        -int(lead.get("score") or 0),
        -int(lead.get("reviews") or 0),
    )


def _market_currency(market):  # noqa: C901 - kept small on purpose
    if market is None:
        return "BDT"
    meta = getattr(market, "MARKET", market if isinstance(market, dict) else {}) or {}
    code = str(meta.get("currency") or "USD").upper()
    return code if code in CURRENCY_RATES else "USD"


def format_money(amount, currency="BDT"):
    """Plain money formatting used by owner tooling. No revenue estimate uses it."""
    code = str(currency or "BDT").upper()
    rounded = int(round(float(amount or 0) / 100.0) * 100)
    return code + " " + format(rounded, ",")


def friction_percent(lead):
    """Return the factual 0 to 100 conversion friction percentage."""
    return friction.friction_score(lead)


def _gap_phrase(lead):
    parts = []
    if not lead.get("site_url"):
        return ""
    if lead.get("ssl_ok") in (False, 0):
        parts.append("HTTP-only")
    if lead.get("ad_pixels"):
        pixels = lead.get("ad_pixels")
        if not isinstance(pixels, (list, tuple)):
            pixels = [str(pixels)]
        parts.append("active " + ", ".join(str(item) for item in pixels))
    if lead.get("cms_platform"):
        parts.append(str(lead.get("cms_platform")))
    gaps = []
    if not lead.get("has_booking_widget"):
        gaps.append("no online booking")
    if not lead.get("has_whatsapp_widget"):
        gaps.append("no WhatsApp button")
    if lead.get("missing_ai_schema"):
        gaps.append("no LocalBusiness schema")
    head = " ".join(parts)
    if head and gaps:
        return head + " site with " + ", ".join(gaps) + "."
    if head:
        return head + " site with an unclaimed conversion path."
    if gaps:
        return "Live site with " + ", ".join(gaps) + "."
    return ""


def build_sales_hook(lead):
    name = str(lead.get("name") or "This business")
    if not lead.get("site_url"):
        if lead.get("track") == "Track C":
            followers = int(lead.get("followers") or 0)
            views = int(lead.get("views") or 0)
            traction = str(followers) + " social followers and " + str(views) + " short video views"
            return (
                name + " has " + traction + " but no website and no Maps listing. "
                "Every social enquiry currently leaks away with no booking path and no map proof."
            )
        hook = (
            str(lead.get("rating") or 0) + " stars (" + str(lead.get("reviews") or 0)
            + " reviews) with no website"
        )
        if lead.get("fb_url"):
            hook += " - Facebook page only"
        return hook + ". " + name + " is invisible to high-intent searches."
    gap = _gap_phrase(lead)
    if gap:
        return gap + " " + name + " is losing ready-to-book patients."
    return (
        name + " has a live site but no measurable booking or ad conversion path."
    )


def build_prefilled_pitch(lead, hook=None):
    hook = str(hook or lead.get("sales_hook") or build_sales_hook(lead))
    name = str(lead.get("name") or "your clinic")
    zone = str(lead.get("zone") or "your district")
    opener = (
        "Hi " + name + " team, I checked " + zone + " and noticed " + hook
        + " I can send a free one page demo built for " + name + ". Would that be useful?"
    )
    digits = "".join(ch for ch in str(lead.get("wa_number") or lead.get("phone") or "") if ch.isdigit())
    return {
        "opener": opener,
        "url": ("https://wa.me/" + digits + "?text=" + quote(opener)) if digits else "",
    }


def classify(lead, market=None):
    """Return a lead copy with v7 score, GOD tag, leak and sales hooks."""
    result = dict(lead)
    audit = {
        "site_url": result.get("site_url"),
        "ssl_ok": result.get("ssl_ok"),
        "has_booking_widget": result.get("has_booking_widget"),
        "has_whatsapp_widget": result.get("has_whatsapp_widget"),
        "ad_pixels": result.get("ad_pixels") or [],
        "missing_ai_schema": result.get("missing_ai_schema", True),
        "followers": result.get("followers") or 0,
        "views": result.get("views") or 0,
        "off_maps": bool(result.get("off_maps")),
    }
    score = score_lead(
        result.get("rating"),
        result.get("reviews"),
        result.get("tier"),
        result.get("track"),
        audit,
    )
    result["score"] = score
    result["god"] = bool(
        is_god_tier(
            result.get("rating"),
            result.get("reviews"),
            result.get("tier"),
            result.get("track"),
            score=score,
            audit=audit,
        )
    )
    result["offer_tier"] = offer_tier(result.get("track"))
    result["tag"] = "GOD-TIER" if result["god"] else ("HOT" if score >= 70 else "WARM")
    result["currency"] = _market_currency(market)
    block = friction.audit_block(result)
    result.update(block)
    # Factual defect summary replaces the v7.0 revenue estimate.
    result["leak_summary"] = block["leak_summary"]
    result["friction_text"] = (
        str(block["friction_score"]) + "/100 conversion friction, "
        + str(block["leak_count"]) + " verified defects"
    )
    result["est_monthly_leak"] = 0
    result["est_monthly_leak_text"] = "not estimated (factual audit only)"
    hook = build_sales_hook(result)
    hook += " " + result["friction_text"] + "."
    result["sales_hook"] = hook
    pitch = build_prefilled_pitch(result, hook)
    result["prefilled_wa_pitch"] = pitch["url"]
    result["pitch_opener"] = pitch["opener"]
    return result
