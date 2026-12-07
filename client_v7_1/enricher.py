"""Zero-credit contact harvester and pre-filled WhatsApp pitch builder."""

import re
from urllib.parse import quote

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
INSTAGRAM_RE = re.compile(r"https?://(?:www\.)?instagram\.com/[A-Za-z0-9._\-/]+", re.IGNORECASE)
TIKTOK_RE = re.compile(r"https?://(?:www\.)?tiktok\.com/@[A-Za-z0-9._\-/]+", re.IGNORECASE)

BLOCKED_EMAIL_BITS = (
    "@sentry",
    "@wixpress",
    "@example",
    "@domain",
    "@email.com",
    "@yourdomain",
    "@sentry.io",
    "@godaddy",
)
IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".css", ".js")

ETIQUETTE = {
    "dhaka_bd": "Assalamu alaikum",
    "ae_dubai": "Marhaba",
    "sa_riyadh": "Marhaba",
    "de_germany": "Guten Tag",
    "nl_netherlands": "Goedendag",
    "ie_ireland": "Hello",
    "uk_gb": "Hello",
    "us_general": "Hi",
    "ca_general": "Hi",
    "au_general": "Hi",
    "sg_singapore": "Hello",
    "ph_manila": "Hello",
}


def _valid_email(value):
    email = str(value or "").strip().strip(".,;:()[]<>").lower()
    if not email or email.count("@") != 1:
        return ""
    local, domain = email.split("@", 1)
    if not local or "." not in domain:
        return ""
    if any(bit in email for bit in BLOCKED_EMAIL_BITS):
        return ""
    if email.endswith(IMAGE_EXTENSIONS):
        return ""
    if len(domain.split(".")[-1]) < 2:
        return ""
    if domain.endswith((".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg")):
        return ""
    return email


def extract_emails(html, limit=5):
    found = []
    text = str(html or "")
    for match in re.finditer(r"mailto:([^\"'?>\s]+)", text, re.IGNORECASE):
        email = _valid_email(match.group(1))
        if email and email not in found:
            found.append(email)
    for match in EMAIL_RE.finditer(text):
        email = _valid_email(match.group(0))
        if email and email not in found:
            found.append(email)
        if len(found) >= limit:
            break
    return found[:limit]


def extract_socials(html):
    text = str(html or "")
    instagram = ""
    tiktok = ""
    match = INSTAGRAM_RE.search(text)
    if match:
        instagram = match.group(0).rstrip("/\"'")
    match = TIKTOK_RE.search(text)
    if match:
        tiktok = match.group(0).rstrip("/\"'")
    return {"instagram_url": instagram, "tiktok_url": tiktok}


def build_hook(lead, audit=None, market=None):
    audit = audit or {}
    name = str(lead.get("name") or "This business")
    rating = lead.get("rating") or 0
    reviews = lead.get("reviews") or 0
    leak = lead.get("est_monthly_leak_text") or ""
    if not lead.get("site_url"):
        hook = str(rating) + " stars (" + str(reviews) + " reviews) with no website"
        if lead.get("fb_url"):
            hook += " - Facebook page only"
        hook += ". " + name + " is invisible to high-intent local searches."
        if leak:
            hook += " Estimated " + leak + "/mo revenue leak."
        return hook

    bits = []
    if audit.get("ssl_ok") in (False, 0):
        bits.append("HTTP-only")
    if audit.get("ad_pixels"):
        pixels = audit.get("ad_pixels")
        if not isinstance(pixels, (list, tuple)):
            pixels = [str(pixels)]
        bits.append("active " + " and ".join(str(item) for item in pixels))
    cms = str(audit.get("cms_platform") or "custom")
    bits.append(cms)
    head = " ".join(bits).strip()
    gaps = []
    if not audit.get("has_booking_widget"):
        gaps.append("no online booking")
    if not audit.get("has_whatsapp_widget"):
        gaps.append("no WhatsApp button")
    if audit.get("missing_ai_schema"):
        gaps.append("no LocalBusiness schema")
    if gaps:
        hook = head + " site with " + ", ".join(gaps) + "."
    else:
        hook = head + " site with an unclaimed booking path."
    hook += " " + name + " is leaking ready-to-book patients."
    if leak:
        hook += " Estimated " + leak + "/mo revenue leak."
    return hook


def build_pitch(lead, hook, market=None):
    slug = ""
    if market is not None:
        slug = str(getattr(market, "MARKET", {}).get("slug") or "")
    greeting = ETIQUETTE.get(slug, "Hello")
    name = str(lead.get("name") or "your clinic")
    zone = str(lead.get("zone") or "your district")
    opener = (
        greeting + " " + name + " team. I checked " + zone + " and found this: "
        + hook + " I can send a free one page demo built for " + name
        + " on WhatsApp. Would that be useful?"
    )
    digits = "".join(
        ch for ch in str(lead.get("wa_number") or lead.get("phone") or "") if ch.isdigit()
    )
    url = "https://wa.me/" + digits + "?text=" + quote(opener) if digits else ""
    return {"opener": opener, "url": url}


def enrich_lead(lead, audit=None, market=None):
    """Add emails, socials, a diagnostic hook and a pre-filled WhatsApp URL."""
    audit = audit or {}
    html = audit.get("html") or ""
    emails = extract_emails(html)
    socials = extract_socials(html)
    result = dict(lead)
    result["email_found"] = emails[0] if emails else ""
    result["emails"] = emails
    result["instagram_url"] = socials["instagram_url"]
    result["tiktok_url"] = socials["tiktok_url"]
    hook = build_hook(result, audit, market)
    result["sales_hook"] = hook
    pitch = build_pitch(result, hook, market)
    result["prefilled_wa_pitch"] = pitch["url"]
    result["pitch_opener"] = pitch["opener"]
    return result
