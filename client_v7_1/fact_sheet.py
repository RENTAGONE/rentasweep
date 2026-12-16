"""Raw Fact Sheet export for v7.1.

One clean JSON file per lead, named fact_sheet_<slug>.json. It contains only
observations that were collected during the audit: identifiers, contact data,
the measured site facts, the verified defect list and the friction score.

It deliberately contains no sales pitch, no AI generated copy and no invented
revenue figure, so a buyer can hand it to a client as evidence.
"""

import json
import os
import re

import config
import friction

FACT_SHEET_VERSION = "1.0.0"

FACT_FIELDS = (
    "name", "track", "tier", "zone", "country", "address", "phone", "wa_number",
    "email_found", "site_url", "fb_url", "instagram_url", "maps_url", "place_id",
    "cms_platform", "ssl_ok", "http_status", "mobile_ready", "site_load_seconds",
    "conversion_path", "has_booking_widget", "has_whatsapp_widget",
    "schema_types", "ad_pixels", "rating", "reviews", "followers", "views",
    "comments", "off_maps", "site_health_score", "source", "synced_at",
)


def safe_slug(value):
    text = re.sub(r"[^a-z0-9]+", "_", str(value or "").lower()).strip("_")
    return text[:60] or "lead"


def _jsonable(value):
    if isinstance(value, (list, tuple)):
        return [_jsonable(item) for item in value]
    if isinstance(value, dict):
        return {str(key): _jsonable(item) for key, item in value.items()}
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return str(value)


def build_fact_sheet(lead, niche_text=""):
    """Return the exact JSON ready dictionary for one lead."""
    lead = lead or {}
    facts = {field: _jsonable(lead.get(field)) for field in FACT_FIELDS if field in lead}
    block = friction.audit_block(lead, niche_text)
    sheet = {
        "fact_sheet_version": FACT_SHEET_VERSION,
        "generated_by": config.BRAND_NAME,
        "business": {
            "name": str(lead.get("name") or ""),
            "zone": str(lead.get("zone") or ""),
            "country": str(lead.get("country") or ""),
            "address": str(lead.get("address") or ""),
            "place_id": str(lead.get("place_id") or ""),
        },
        "contact": {
            "phone": str(lead.get("phone") or ""),
            "whatsapp": str(lead.get("wa_number") or ""),
            "whatsapp_link": str(lead.get("wa_link") or ""),
            "email": str(lead.get("email_found") or ""),
            "facebook": str(lead.get("fb_url") or ""),
            "instagram": str(lead.get("instagram_url") or ""),
            "maps": str(lead.get("maps_url") or ""),
        },
        "verified_facts": facts,
        "conversion_friction": {
            "friction_score": block["friction_score"],
            "friction_max": block["friction_max"],
            "leak_count": block["leak_count"],
            "defect_codes": block["leak_codes"],
            "defect_evidence": block["leak_evidence"],
            "summary": block["leak_summary"],
        },
        "capability_tier": block["capability_tier"],
        "audit_method": (
            "One homepage GET capped at 64 KB, TLS scheme check, viewport meta, "
            "measured response time, conversion element scan, JSON-LD type scan, "
            "ad pixel scan. Nothing is estimated."
        ),
    }
    return sheet


def fact_sheet_json(lead, niche_text=""):
    return json.dumps(build_fact_sheet(lead, niche_text), indent=2, ensure_ascii=False) + "\n"


def fact_sheet_name(lead):
    return "fact_sheet_" + safe_slug(lead.get("name")) + ".json"


def write_fact_sheet(lead, folder=".", niche_text=""):
    folder = folder or "."
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, fact_sheet_name(lead))
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(fact_sheet_json(lead, niche_text))
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)
    return path
