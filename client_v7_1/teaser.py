"""Blind teaser renderer for locked leads, v7.1.

A FREE session may see full contact data on the leads it unlocked. Everything
else is redacted on the server, and this module is the client side of that
contract: it renders whatever the server sent, and when the server only sent a
teaser it prints the teaser. It never reconstructs a hidden name, phone or
email from a hash, and it never guesses one from a partial string.

Teaser shape returned by POST /api/score-and-filter:
    {
      "locked": true,
      "teaser": "[LOCKED GOD-TIER] dental in Banani | 10K+ Followers | 3 Verified Conversion Leaks",
      "zone": "Banani",
      "country": "Bangladesh",
      "track": "Track C",
      "tier": "Tier-2",
      "capability_tier": "High-Ticket Specialist",
      "friction_score": 74,
      "leak_count": 3,
      "follower_bucket": "10K+ Followers"
    }
"""

LOCKED_FIELDS = (
    "business_name", "name", "phone", "email", "email_found", "address",
    "website", "site_url", "fb_url", "instagram_url", "wa_number", "wa_link",
    "maps_url", "place_id",
)

LOCKED_PLACEHOLDER = "[LOCKED]"


def follower_bucket(count):
    """Bucket a follower count so a locked row cannot be reverse searched."""
    try:
        value = int(count or 0)
    except (TypeError, ValueError):
        value = 0
    if value >= 1000000:
        return str(value // 1000000) + "M+ Followers"
    if value >= 10000:
        return str(value // 1000) + "K+ Followers"
    if value >= 1000:
        return str(value // 1000) + "K+ Followers"
    if value > 0:
        return "Under 1K Followers"
    return "Follower count hidden"


def teaser_line(lead):
    """Build the exact blind teaser string used by the server and the CLI."""
    tag = "GOD-TIER" if lead.get("god") or lead.get("tier") == "GOD-TIER" else "TRACK C"
    category = str(
        lead.get("high_ticket_category")
        or lead.get("capability_tier")
        or lead.get("niche")
        or "practice"
    ).strip()
    zone = str(lead.get("zone") or "unknown zone").strip()
    bucket = str(lead.get("follower_bucket") or follower_bucket(lead.get("followers"))).strip()
    leaks = int(lead.get("leak_count") or 0)
    return (
        "[LOCKED " + tag + "] " + category + " in " + zone + " | " + bucket
        + " | " + str(leaks)
        + (" Verified Conversion Leak" if leaks == 1 else " Verified Conversion Leaks")
    )


def is_locked(lead):
    return bool((lead or {}).get("locked"))


def redact(lead):
    """Return a copy with every identifying field removed. Server side helper.

    The Worker applies the same rule in SQL and JavaScript. This function is
    the reference implementation used by the offline redaction tests.
    """
    clean = dict(lead or {})
    for field in LOCKED_FIELDS:
        clean[field] = ""
    clean["locked"] = True
    clean["teaser"] = teaser_line(clean)
    clean["follower_bucket"] = follower_bucket(clean.get("followers"))
    clean.pop("followers", None)
    clean.pop("views", None)
    return clean


def card_lines(lead):
    """Return printable lines for one lead, locked or unlocked."""
    lead = lead or {}
    if is_locked(lead):
        return [
            str(lead.get("teaser") or teaser_line(lead)),
            "Zone: " + str(lead.get("zone") or ""),
            "Friction: " + str(lead.get("friction_score") or 0) + "/100",
            "Upgrade to PRO to unlock the business name and contact routes.",
        ]
    return [
        str(lead.get("name") or "Unnamed business"),
        "Zone: " + str(lead.get("zone") or "") + " | Track: " + str(lead.get("track") or ""),
        "Phone: " + str(lead.get("phone") or "not listed"),
        "WhatsApp: " + str(lead.get("wa_link") or "not verified - use the call link"),
        "Friction: " + str(lead.get("friction_score") or 0) + "/100 ("
        + str(lead.get("leak_count") or 0) + " verified defects)",
    ]


def table_rows(leads):
    """Rows for the 46-column CLI table. Locked rows stay blind."""
    rows = []
    for lead in leads or []:
        lead = lead or {}
        if is_locked(lead):
            rows.append(
                [
                    str(lead.get("teaser") or teaser_line(lead))[:60],
                    str(lead.get("zone") or ""),
                    "LOCKED",
                    str(lead.get("friction_score") or 0),
                ]
            )
        else:
            rows.append(
                [
                    str(lead.get("name") or "")[:28],
                    str(lead.get("zone") or ""),
                    str(lead.get("track") or ""),
                    str(lead.get("friction_score") or 0),
                ]
            )
    return rows


def sync_payload(lead):
    """Return the lead as a sync payload. Locked leads never leave the client."""
    if is_locked(lead):
        return None
    payload = dict(lead or {})
    payload.pop("locked", None)
    payload.pop("teaser", None)
    return payload
