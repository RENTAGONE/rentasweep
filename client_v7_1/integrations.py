"""Discord rich webhook alerts and Google Apps Script sheet sync."""

import datetime
import json
import time
from urllib.parse import quote_plus

import requests

import models_niches

DISCORD_GOLD = 16098851
DISCORD_EMERALD = 1096065
DISCORD_RED = 15680580
WEBHOOK_USERNAME = "RENTAGONE Engine"

SHEET_COLUMNS = [
    "Name",
    "Model",
    "Niche",
    "Zone",
    "Tier",
    "Track",
    "Offer_Tier",
    "Score",
    "Rating",
    "Reviews",
    "Phone",
    "WA_Link",
    "FB_URL",
    "Messenger_Link",
    "Proof",
    "Address",
    "Place_ID",
    "Status",
    "Locked_At",
    "Sales_Hook",
    "Ad_Pixels",
    "CMS_Platform",
    "Email_Found",
    "Prefilled_WA_Pitch",
    "Friction_Score",
    "Capability_Tier",
    "Leak_Summary",
    "Missing_AI_Schema",
    "Off_Maps",
    "Followers",
    "Views",
    "Site_Health",
    "Local_Alpha",
    "Recommended_Offer",
    "Pitch_Variant",
]

_LAST_SEND = 0.0


def _clip(value, limit=1024):
    text = str(value if value is not None else "").strip()
    if len(text) > limit:
        return text[: limit - 3] + "..."
    return text


def _iso_now():
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()


def _post_json(url, payload, timeout=10):
    return requests.post(url, json=payload, timeout=timeout)


def display_model(slug):
    return models_niches.model_name(slug) if slug else ""


def display_niche(model, niche):
    if not niche:
        return ""
    return models_niches.niche_label(model, niche)


def tab_for_lead(lead):
    model = lead.get("model") or "model 1"
    niche = lead.get("niche") or "aesthetic"
    return models_niches.tab_name(model, niche)


def lead_to_object(lead):
    """Keyed JSON object for Apps Script. Every key is always present."""
    locked_at = lead.get("created_at") or lead.get("locked_at") or ""
    name = lead.get("name") or ""
    proof = lead.get("proof") or ""
    place_id = lead.get("place_id") or ""
    pixels = lead.get("ad_pixels") or []
    if isinstance(pixels, str):
        pixels = [item.strip() for item in pixels.split(",") if item.strip()]
    return {
        "name": name,
        "clinicName": name,
        "zone": lead.get("zone") or "",
        "track": lead.get("track") or "",
        "phone": lead.get("phone") or "",
        "rating": lead.get("rating") or 0,
        "reviews": lead.get("reviews") or 0,
        "proof": proof,
        "verificationProof": proof,
        "address": lead.get("address") or "",
        "placeId": place_id,
        "place_id": place_id,
        "model": display_model(lead.get("model")),
        "niche": display_niche(lead.get("model"), lead.get("niche")),
        "tier": lead.get("tier") or "",
        "offer_tier": lead.get("offer_tier") or "",
        "score": lead.get("score") or 0,
        "wa_link": lead.get("wa_link") or "",
        "fb_url": lead.get("fb_url") or "",
        "messenger_link": lead.get("messenger_link") or "",
        "status": lead.get("status") or "LOCKED",
        "locked_at": locked_at,
        "sales_hook": lead.get("sales_hook") or "",
        "ad_pixels": ", ".join(str(item) for item in pixels),
        "cms_platform": lead.get("cms_platform") or "",
        "email_found": lead.get("email_found") or "",
        "prefilled_wa_pitch": lead.get("prefilled_wa_pitch") or "",
        "friction_score": lead.get("friction_score") or 0,
        "capability_tier": lead.get("capability_tier") or "",
        "leak_summary": lead.get("leak_summary") or "",
        "leak_count": lead.get("leak_count") or 0,
        "missing_ai_schema": True if lead.get("missing_ai_schema") is None else bool(lead.get("missing_ai_schema")),
        "off_maps": bool(lead.get("off_maps")),
        "followers": lead.get("followers") or 0,
        "views": lead.get("views") or 0,
        "site_health_score": lead.get("site_health_score") or 0,
        "local_alpha": lead.get("local_alpha") if isinstance(lead.get("local_alpha"), str) else str(lead.get("local_alpha") or ""),
        "recommended_offer": lead.get("recommended_offer") or "",
        "pitch_variant": lead.get("pitch_variant") or "",
        "sheet_synced": bool(lead.get("sheet_synced") or lead.get("synced")),
        "discord_sent": bool(lead.get("discord_sent")),
    }


def lead_to_row(lead):
    return [
        lead.get("name") or "",
        display_model(lead.get("model")),
        display_niche(lead.get("model"), lead.get("niche")),
        lead.get("zone") or "",
        lead.get("tier") or "",
        lead.get("track") or "",
        lead.get("offer_tier") or "",
        lead.get("score") or 0,
        lead.get("rating") or 0,
        lead.get("reviews") or 0,
        lead.get("phone") or "",
        lead.get("wa_link") or "",
        lead.get("fb_url") or "",
        lead.get("messenger_link") or "",
        lead.get("proof") or "",
        lead.get("address") or "",
        lead.get("place_id") or "",
        lead.get("status") or "LOCKED",
        lead.get("created_at") or "",
    ]


def build_sheet_payload(tab, leads, target_sheet_url=""):
    """Rows are keyed JSON objects so Apps Script never writes undefined."""
    return {
        "tab": tab,
        "columns": SHEET_COLUMNS,
        "target_sheet_url": str(target_sheet_url or ""),
        "rows": [lead_to_object(lead) for lead in leads],
    }


def push_crm(config, leads, timeout=15, log=None):
    """POST one batch to Make, n8n, Zapier, Airtable or a custom CRM webhook."""
    url = str((config or {}).get("crm_webhook") or "").strip()
    if not url or not leads:
        return {"ok": False, "error": "crm webhook not set"}
    payload = {"source": "RentaSweep", "version": "1.0.0", "rows": [lead_to_object(lead) for lead in leads]}
    try:
        response = requests.post(url, json=payload, timeout=timeout)
        if 200 <= response.status_code < 300:
            return {"ok": True, "status": response.status_code}
        return {"ok": False, "error": "HTTP " + str(response.status_code)}
    except requests.RequestException as err:
        return {"ok": False, "error": str(err)[:160]}


def push_sheet(config, tab, leads, timeout=20, log=None):
    """POST one tab. Retries twice on network failure. Returns (ok, status, message)."""
    url = (config.get("sheet_webhook") or "").strip()
    if not url:
        return False, 0, "sheet webhook not set"
    if not config.get("sheet_enabled", True):
        return False, 0, "sheet sync disabled"
    payload = build_sheet_payload(tab, leads, config.get("target_sheet_url") or "")
    last_error = "unknown error"
    for attempt in range(3):
        try:
            response = _post_json(url, payload, timeout=timeout)
        except requests.RequestException as err:
            last_error = "network: " + str(err)[:160]
            if log:
                log.log("Sheet push attempt " + str(attempt + 1) + " failed: " + last_error, "WARN")
            if attempt < 2:
                time.sleep(1.5)
                continue
            return False, 0, last_error
        status = response.status_code
        body = (response.text or "")[:200]
        if 200 <= status < 300:
            return True, status, body
        last_error = "HTTP " + str(status) + ": " + body
        if 400 <= status < 500:
            return False, status, last_error
        if attempt < 2:
            time.sleep(1.5)
    return False, 0, last_error


def retry_discord_cards(config, store, log=None, limit=20):
    """Resume GOD cards that failed on an interrupted mobile connection."""
    if not sent_ok(config):
        return {"sent": 0, "failed": 0}
    rows = store.conn.execute(
        "SELECT * FROM leads WHERE god = 1 AND COALESCE(discord_sent, 0) = 0 "
        "ORDER BY COALESCE(score, 0) DESC LIMIT ?",
        (int(limit),),
    )
    sent = 0
    failed = 0
    for row in rows:
        lead = dict(row)
        ok, _status, _message = notify_god(config, lead, log=log)
        if ok:
            store.mark_discord_sent([lead["key"]])
            sent += 1
        else:
            failed += 1
    return {"sent": sent, "failed": failed}


def sync_pending(config, store, log=None, limit=200):
    """Push every unsynced row grouped by its Sheet tab, marking successes."""
    discord = retry_discord_cards(config, store, log=log)
    pending = store.pending(limit=limit)
    if not pending:
        return {
            "pushed": 0,
            "tabs": 0,
            "failed": 0,
            "message": "no pending rows",
            "discord": discord,
            "crm": {"ok": False, "error": "no pending rows"},
        }
    crm = push_crm(config, pending, log=log) if config.get("crm_webhook") else {"ok": False, "error": "not set"}
    grouped = {}
    for lead in pending:
        grouped.setdefault(tab_for_lead(lead), []).append(lead)
    pushed = 0
    failed = 0
    messages = []
    for tab, leads in grouped.items():
        ok, status, message = push_sheet(config, tab, leads, log=log)
        if ok:
            store.mark_synced([lead["key"] for lead in leads])
            pushed += len(leads)
        else:
            failed += len(leads)
            messages.append(tab + " -> " + message)
    result = {
        "pushed": pushed,
        "tabs": len(grouped),
        "failed": failed,
        "message": "; ".join(messages) if messages else "synced",
        "discord": discord,
        "crm": crm,
    }
    if log:
        log.log(
            "Sheet sync: " + str(pushed) + " pushed, " + str(failed) + " pending",
            "INFO" if not failed else "WARN",
        )
    return result


# ---- Discord --------------------------------------------------------
def sent_ok(config):
    return bool(config.get("discord_enabled")) and bool((config.get("discord_webhook") or "").strip())


def action_rows(links):
    """Build one Discord action row of URL buttons (style 5)."""
    buttons = []
    for label, url in links:
        url = str(url or "").strip()
        if not url.startswith(("http://", "https://")):
            continue
        buttons.append(
            {
                "type": 2,
                "style": 5,
                "label": _clip(label, 80),
                "url": url[:512],
            }
        )
        if len(buttons) >= 5:
            break
    return [{"type": 1, "components": buttons}] if buttons else []


def _discord_post(webhook, payload, timeout=10, min_interval=0.0):
    global _LAST_SEND
    wait = float(min_interval or 0) - (time.monotonic() - _LAST_SEND)
    if wait > 0:
        time.sleep(wait)
    try:
        response = _post_json(webhook, payload, timeout=timeout)
    except requests.RequestException as err:
        _LAST_SEND = time.monotonic()
        return False, 0, "network: " + str(err)[:160]
    _LAST_SEND = time.monotonic()

    if response.status_code == 429:
        retry_after = 1.0
        try:
            data = response.json()
            retry_after = float(data.get("retry_after") or 1.0)
        except (ValueError, TypeError):
            pass
        time.sleep(min(max(retry_after, 0.5), 10.0))
        try:
            response = _post_json(webhook, payload, timeout=timeout)
        except requests.RequestException as err:
            return False, 0, "network after 429: " + str(err)[:160]
        _LAST_SEND = time.monotonic()
    elif 500 <= response.status_code < 600:
        time.sleep(2.0)
        try:
            response = _post_json(webhook, payload, timeout=timeout)
        except requests.RequestException as err:
            return False, 0, "network after 5xx: " + str(err)[:160]
        _LAST_SEND = time.monotonic()

    ok = 200 <= response.status_code < 300
    return ok, response.status_code, (response.text or "")[:200]


def send_embed(config, embed, log=None, components=None):
    if not sent_ok(config):
        return False, 0, "Discord disabled or webhook missing"
    embed = dict(embed)
    embed.setdefault("timestamp", _iso_now())
    payload = {
        "username": WEBHOOK_USERNAME,
        "embeds": [embed],
        "allowed_mentions": {"parse": []},
    }
    if components:
        payload["components"] = components
    ok, status, message = _discord_post(
        config["discord_webhook"],
        payload,
        min_interval=float(config.get("discord_min_interval") or 0),
    )
    if log:
        log.log(
            "Discord " + str(embed.get("title", "alert")) + ": " + ("sent" if ok else message),
            "INFO" if ok else "WARN",
        )
    return ok, status, message


def maps_link(lead):
    return lead.get("maps_url") or (
        "https://www.google.com/maps/search/?api=1&query="
        + quote_plus(str(lead.get("name") or "") + " " + str(lead.get("zone") or ""))
    )


def god_buttons(lead):
    links = []
    if lead.get("wa_link"):
        links.append(("Open WhatsApp", lead.get("wa_link")))
    elif lead.get("tel_link") or lead.get("phone"):
        links.append(("Call", lead.get("tel_link") or ("tel:" + digits_only(lead.get("phone")))))
    links.append(("Google Maps", maps_link(lead)))
    if lead.get("fb_url"):
        links.append(("Facebook Page", lead.get("fb_url")))
    return action_rows(links)


def god_tier_embed(lead):
    phone = lead.get("phone") or "not normalized"
    wa = lead.get("wa_link") or ""
    score = lead.get("score", 0)
    fields = [
        {"name": "Clinic", "value": _clip(lead.get("name")) or "unknown", "inline": False},
        {
            "name": "Model / Niche",
            "value": _clip(
                display_model(lead.get("model")) + " / " + display_niche(lead.get("model"), lead.get("niche"))
            ),
            "inline": True,
        },
        {"name": "Zone", "value": _clip(lead.get("zone")) or "unknown", "inline": True},
        {"name": "Tier", "value": _clip(lead.get("tier")) or "unknown", "inline": True},
        {"name": "Score", "value": _clip(str(score) + "/100"), "inline": True},
        {
            "name": "Rating / Reviews",
            "value": _clip(str(lead.get("rating")) + " stars, " + str(lead.get("reviews")) + " reviews"),
            "inline": True,
        },
        {"name": "Track", "value": _clip(lead.get("track_note") or lead.get("track")), "inline": True},
        {"name": "Phone", "value": _clip(phone), "inline": True},
        {
            "name": "WhatsApp (verified)",
            "value": _clip("[Open chat](" + wa + ")") if wa else ("not verified - call instead" if phone else "not available"),
            "inline": True,
        },
        {"name": "Facebook", "value": _clip(lead.get("fb_url")) or "none found", "inline": True},
        {"name": "Address", "value": _clip(lead.get("address")) or "not listed", "inline": False},
        {"name": "Proof", "value": _clip(lead.get("proof")) or "none", "inline": False},
    ]
    return {
        "author": {"name": "RentaSweep by RENTAGONE"},
        "title": "GOD-TIER LOCKED: " + _clip(lead.get("name"), 200),
        "color": DISCORD_GOLD,
        "description": "Verified hot lead. Proof is attached below. Strike while it is fresh.",
        "fields": fields,
        "footer": {"text": "RENTAGONE Engine | score " + str(score) + "/100 | " + str(lead.get("track") or "")},
    }


def run_completed_embed(stats):
    fields = [
        {"name": "Leads locked", "value": str(stats.get("kept", 0)), "inline": True},
        {"name": "GOD-TIER", "value": str(stats.get("god", 0)), "inline": True},
        {"name": "Track A", "value": str(stats.get("track_a", 0)), "inline": True},
        {"name": "Track B", "value": str(stats.get("track_b", 0)), "inline": True},
        {"name": "Zones swept", "value": str(stats.get("zones", 0)), "inline": True},
        {"name": "Queries", "value": str(stats.get("queries", 0)), "inline": True},
        {"name": "Average score", "value": str(stats.get("avg_score", 0)), "inline": True},
        {"name": "Top zone", "value": _clip(stats.get("top_zone") or "n/a", 200), "inline": True},
        {"name": "Duration", "value": str(stats.get("duration", "0s")), "inline": True},
        {"name": "Sheet synced", "value": str(stats.get("synced", 0)), "inline": True},
        {"name": "Keys burned", "value": str(stats.get("keys_burned", 0)), "inline": True},
        {"name": "Provider failures", "value": str(stats.get("provider_errors", 0)), "inline": True},
        {"name": "Serper credits used", "value": str(stats.get("serper_calls", 0)), "inline": True},
        {"name": "SerpApi credits used", "value": str(stats.get("serpapi_calls", 0)), "inline": True},
        {"name": "Zero-Cost calls", "value": str(stats.get("zero_cost_calls", 0)), "inline": True},
        {"name": "Engine mode", "value": str(stats.get("mode", "api")), "inline": True},
    ]
    interrupted = bool(stats.get("interrupted"))
    description = ("Sweep stopped early for " if interrupted else "Sweep finished for ") + str(
        stats.get("market", "Dhaka")
    )
    if stats.get("resumed_from"):
        description += ". Resumed from query " + str(int(stats.get("resumed_from")) + 1)
    return {
        "title": "Run Interrupted" if interrupted else "Run Completed",
        "color": DISCORD_RED if interrupted else DISCORD_EMERALD,
        "description": description,
        "fields": fields,
        "footer": {"text": "RENTAGONE Engine"},
    }


def wave_buttons(leads):
    links = []
    for index, lead in enumerate(leads[:5], start=1):
        if lead.get("wa_link"):
            links.append((str(index) + ". " + str(lead.get("name") or "Lead"), lead["wa_link"]))
    return action_rows(links)


def wave_embed(leads):
    fields = []
    for index, lead in enumerate(leads[:5], start=1):
        value = (
            str(lead.get("zone") or "unknown")
            + " | score "
            + str(lead.get("score") or 0)
            + " | "
            + str(lead.get("phone") or "no mobile")
            + " | "
            + str(lead.get("track_note") or lead.get("track") or "")
        )
        fields.append(
            {
                "name": str(index) + ". " + _clip(lead.get("name"), 200),
                "value": _clip(value),
                "inline": False,
            }
        )
    return {
        "title": "Node 2 Wave Ready: " + str(len(leads)) + " leads",
        "color": DISCORD_EMERALD,
        "description": "Fresh wave queued. Message in order, then mark each lead PITCHED in the CRM.",
        "fields": fields,
        "footer": {"text": "RENTAGONE Engine | wave packet saved to node2_wave.txt"},
    }


def keys_exhausted_embed(detail=""):
    return {
        "title": "API Keys Exhausted",
        "color": DISCORD_RED,
        "description": _clip(detail) or "Every provider key is dead or out of credits.",
        "fields": [
            {
                "name": "Fix",
                "value": "Open Settings, add fresh keys, then use Revive dead keys if the old pool is still valid.",
                "inline": False,
            }
        ],
        "footer": {"text": "RENTAGONE Engine"},
    }


def notify_god(config, lead, log=None):
    return send_embed(config, god_tier_embed(lead), log=log, components=god_buttons(lead))


def notify_run(config, stats, log=None):
    return send_embed(config, run_completed_embed(stats), log=log)


def notify_wave(config, leads, log=None):
    return send_embed(config, wave_embed(leads), log=log, components=wave_buttons(leads))


def notify_keys(config, detail="", log=None):
    return send_embed(config, keys_exhausted_embed(detail), log=log)


def test_discord(config, log=None):
    """Send a diagnostic proof embed. Returns (ok, status, message)."""
    live = len(config.get("serper_keys") or []) + len(config.get("serpapi_keys") or [])
    embed = {
        "title": "Discord Webhook Connected",
        "color": DISCORD_EMERALD,
        "description": "RENTAGONE Termux engine can reach this channel. Alerts are armed.",
        "fields": [
            {"name": "Market", "value": str(config.get("market") or "dhaka_bd"), "inline": True},
            {"name": "Live keys", "value": str(live), "inline": True},
            {"name": "Dead keys", "value": str(len(config.get("dead_keys") or [])), "inline": True},
            {
                "name": "Sheet sync",
                "value": "ON" if config.get("sheet_enabled") and config.get("sheet_webhook") else "OFF",
                "inline": True,
            },
            {"name": "Quality floor", "value": str(config.get("min_rating")) + " stars, " + str(config.get("min_reviews")) + " reviews", "inline": True},
        ],
        "footer": {"text": "RENTAGONE Engine | test alert"},
    }
    return send_embed(config, embed, log=log)
