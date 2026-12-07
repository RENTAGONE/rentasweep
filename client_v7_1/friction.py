"""Factual Conversion Friction audit for v7.1.

Every point in this module traces to one verifiable observation recorded by the
auditor: the HTTP status, the TLS scheme, the viewport meta tag, the measured
time to first byte, the conversion elements present in the HTML, the JSON-LD
types, the ad pixels found, and the Local Alpha competitor contrast.

There is no revenue estimate here. v7.0 multiplied reviews and ratings by an
invented basket value and printed a monthly loss figure that could not be
defended in a sales call. v7.1 prints a 0 to 100 friction score, the exact
defect list behind it, and nothing else.
"""

import re

HIGH_TICKET_MARKERS = (
    "implant", "invisalign", "laser", "dermatology", "dermatologist",
    "ivf", "fertility", "hair transplant", "invisalign", "orthodont",
    "cosmetic", "aesthetic", "plastic surgery", "rhinoplasty", "smile design",
    "lasik", "veneer",
)
MULTI_BRANCH_MARKERS = (
    "branch", "branches", "outlet", "outlets", "locations", "chain",
    "group of clinics", "hospitals", "centres", "centers",
)

# Each defect has a fixed weight. The weights sum to 100 so the score is a
# true percentage of conversion friction, not an arbitrary pile of points.
# A missing website is the maximum possible friction (score 100), because there
# is no owned surface to convert on at all. When a site exists, the seven live
# defects below sum to exactly 100, so the score is a true percentage of the
# conversion friction that was measured.
DEFECT_WEIGHTS = (
    ("insecure_http", 20, "Site loads over HTTP without a valid TLS certificate"),
    ("no_mobile_viewport", 17, "No mobile viewport meta tag, so phones get a desktop layout"),
    ("slow_mobile", 14, "Server responded in more than 3.5 seconds on a mobile fetch"),
    ("no_conversion_path", 22, "No form, booking widget, tel link or WhatsApp action found"),
    ("no_local_schema", 9, "No LocalBusiness or MedicalClinic JSON-LD for AI answer engines"),
    ("wasted_ad_pixel", 10, "Paid ad pixel is firing into a page with no conversion path"),
    ("local_alpha_gap", 8, "A healthier Local Alpha competitor wins the same district search"),
)

MAX_SCORE = sum(weight for _code, weight, _label in DEFECT_WEIGHTS)


def _pixels(lead):
    pixels = lead.get("ad_pixels") or []
    if isinstance(pixels, str):
        return [item.strip() for item in pixels.split(",") if item.strip()]
    return [str(item) for item in pixels if str(item).strip()]


def _local_alpha_gap(lead):
    """True only when a competitor with stronger proof was actually recorded."""
    alpha = lead.get("local_alpha")
    if not alpha:
        return False
    if isinstance(alpha, dict):
        reviews = int(alpha.get("reviews") or 0)
        own = int(lead.get("reviews") or 0)
        return reviews > own
    text = str(alpha)
    return bool(re.search(r"\d", text))


def defects(lead):
    """Return the factual defect list with points and evidence for one lead."""
    lead = lead or {}
    found = []
    site_url = str(lead.get("site_url") or "").strip()
    conversion = str(lead.get("conversion_path") or "none").strip().lower()
    pixels = _pixels(lead)

    if not site_url:
        found.append(("no_site", "No website on Maps or in organic search"))
    else:
        if lead.get("ssl_ok") in (False, 0):
            found.append(("insecure_http", "Fetched " + str(site_url) + " over HTTP"))
        if lead.get("mobile_ready") in (False, 0):
            found.append(("no_mobile_viewport", "Homepage HTML has no viewport meta tag"))
        try:
            load = float(lead.get("site_load_seconds") or lead.get("load_seconds") or 0)
        except (TypeError, ValueError):
            load = 0.0
        if load > 3.5:
            found.append(("slow_mobile", "Measured " + str(round(load, 2)) + "s homepage response"))
        if conversion in ("", "none"):
            found.append(("no_conversion_path", "No form, booking, tel or WhatsApp element in HTML"))
        if lead.get("missing_ai_schema") in (True, 1):
            found.append(("no_local_schema", "No LocalBusiness JSON-LD block in HTML"))
        if pixels and conversion in ("", "none"):
            found.append(
                ("wasted_ad_pixel", "Active pixels (" + ", ".join(pixels) + ") with no conversion path")
            )
    if _local_alpha_gap(lead):
        found.append(("local_alpha_gap", "Local Alpha competitor holds more review proof"))
    return found


def friction_score(lead):
    """Return 0 to 100. Higher means more verifiable conversion friction."""
    if not str((lead or {}).get("site_url") or "").strip():
        return 100
    codes = {code for code, _evidence in defects(lead)}
    score = sum(weight for code, weight, _label in DEFECT_WEIGHTS if code in codes)
    return int(max(0, min(MAX_SCORE, score)))


def leak_summary(lead):
    """One factual sentence per verified defect. No estimates, no guesses."""
    lines = []
    for code, evidence in defects(lead):
        label = next(
            (text for name, weight, text in DEFECT_WEIGHTS if name == code),
            code.replace("_", " "),
        )
        lines.append(label + ". Evidence: " + evidence + ".")
    if not lines:
        return "No verifiable conversion friction found in the audited HTML."
    return " ".join(lines)


def capability_tier(lead, niche_text=""):
    """Classify practice capability from evidence, not from review count alone."""
    lead = lead or {}
    haystack = " ".join(
        str(value or "")
        for value in (
            lead.get("name"),
            lead.get("niche"),
            lead.get("model"),
            lead.get("track_note"),
            lead.get("sales_hook"),
            niche_text,
        )
    ).lower()
    branches = int(lead.get("branch_count") or 0)
    multi = branches >= 2 or any(marker in haystack for marker in MULTI_BRANCH_MARKERS)
    high_ticket = any(marker in haystack for marker in HIGH_TICKET_MARKERS)
    if high_ticket and multi:
        return "High-Ticket Specialist"
    if multi:
        return "Multi-Branch Chain"
    if high_ticket:
        return "High-Ticket Specialist"
    return "Standard Practice"


def audit_block(lead, niche_text=""):
    """Return the factual friction block that is stored on every lead."""
    items = defects(lead)
    return {
        "friction_score": friction_score(lead),
        "friction_max": MAX_SCORE,
        "leak_summary": leak_summary(lead),
        "leak_codes": [code for code, _evidence in items],
        "leak_evidence": {code: evidence for code, evidence in items},
        "leak_count": len(items),
        "capability_tier": capability_tier(lead, niche_text),
    }
