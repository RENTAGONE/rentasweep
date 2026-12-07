"""Local Alpha comparison and exact defect to agency deliverable mapping."""

OFFERS = {
    "no_site": "First Blood site: one page proof site, WhatsApp booking and Maps embed",
    "track_c": "Social to site funnel: Linktree replacement, booking page, Maps profile and review proof",
    "ssl": "Trust repair: HTTPS migration, redirect map and security badge",
    "mobile": "Mobile rebuild: responsive layout, viewport fix and thumb-first booking",
    "slow": "Speed rescue: compressed images, cached assets and a 2.5 second mobile budget",
    "no_conversion": "Conversion path: sticky WhatsApp, call button, form and booking route",
    "booking": "Booking system: online appointment flow with reminders and no-show recovery",
    "whatsapp": "WhatsApp intake: pre-filled chat, quick replies and lead capture sheet",
    "schema": "AI search schema: LocalBusiness, MedicalClinic and FAQ structured data",
    "pixels": "Ad spend rescue: pixel audit, landing page match and conversion tracking",
    "free_subdomain": "Domain upgrade: owned domain, branded email and migration",
    "parked": "Recovery site: fresh hosted site, owned domain and redirects",
    "http_status": "Uptime recovery: hosting fix, error monitoring and backup page",
}

DEFECT_LABELS = {
    "ssl": "no valid SSL",
    "mobile": "no mobile viewport",
    "slow": "slow mobile response",
    "no_conversion": "no form, booking, call or WhatsApp path",
    "booking": "no online booking",
    "whatsapp": "no WhatsApp button",
    "schema": "missing LocalBusiness schema",
    "pixels": "paid pixels without a conversion path",
    "free_subdomain": "free DIY subdomain",
    "parked": "parked domain",
    "http_status": "4xx or 5xx response",
}


def _reviews(lead):
    try:
        return int(lead.get("reviews") or 0)
    except (TypeError, ValueError):
        return 0


def local_alpha(leads, zone, exclude_name=""):
    """Return the highest-reviewed healthy competitor in the same district."""
    candidates = []
    excluded = str(exclude_name or "").strip().lower()
    for lead in leads or []:
        if str(lead.get("zone") or "") != str(zone or ""):
            continue
        if excluded and str(lead.get("name") or "").strip().lower() == excluded:
            continue
        if not lead.get("site_url"):
            continue
        health = int(lead.get("site_health_score") or 0)
        if health and health < 80:
            continue
        defects = lead.get("defects") or []
        if isinstance(defects, str):
            defects = [item for item in defects.split(",") if item.strip()]
        if defects:
            continue
        candidates.append(lead)
    if not candidates:
        return {}
    best = max(candidates, key=lambda item: (_reviews(item), int(item.get("score") or 0)))
    return {
        "name": best.get("name") or "",
        "reviews": _reviews(best),
        "rating": best.get("rating") or 0,
        "site_health_score": int(best.get("site_health_score") or 0),
        "zone": best.get("zone") or "",
    }


def recommended_offer(lead):
    """Map the exact audit defects to a sellable agency deliverable."""
    if lead.get("track") == "Track C" or lead.get("off_maps"):
        return OFFERS["track_c"]
    if not lead.get("site_url"):
        return OFFERS["no_site"]
    defects = lead.get("defects") or []
    if isinstance(defects, str):
        defects = [item.strip() for item in defects.split(",") if item.strip()]
    if lead.get("free_subdomain"):
        defects.append("free_subdomain")
    if lead.get("parked"):
        defects.append("parked")
    if lead.get("http") and int(lead.get("http") or 0) >= 400:
        defects.append("http_status")
    if lead.get("ssl_ok") in (0, False):
        defects.append("ssl")
    if lead.get("mobile_ready") in (0, False):
        defects.append("mobile")
    try:
        if float(lead.get("site_load_seconds") or 0) > 3.5:
            defects.append("slow")
    except (TypeError, ValueError):
        pass
    if lead.get("site_url") and not lead.get("has_booking_widget"):
        defects.append("booking")
    if lead.get("site_url") and not lead.get("has_whatsapp_widget"):
        defects.append("whatsapp")
    if lead.get("missing_ai_schema") in (1, True):
        defects.append("schema")
    if lead.get("ad_pixels"):
        defects.append("pixels")
    if not lead.get("conversion_path") or lead.get("conversion_path") == "none":
        defects.append("no_conversion")
    wanted = ["track_c", "free_subdomain", "parked", "http_status", "ssl", "slow", "no_conversion", "booking", "whatsapp", "schema", "pixels", "mobile"]
    chosen = [OFFERS[name] for name in wanted if name in defects and name in OFFERS]
    if not chosen:
        return "Conversion sprint: proof page, analytics and a measured booking path"
    return chosen[0] + ". Bundle: " + "; ".join(chosen[1:3]) if len(chosen) > 1 else chosen[0]


def defect_labels(lead):
    defects = lead.get("defects") or []
    if isinstance(defects, str):
        defects = [item.strip() for item in defects.split(",") if item.strip()]
    labels = [DEFECT_LABELS.get(item, str(item).replace("_", " ")) for item in defects]
    return labels or ["no clear defect"]


def apply_offer(lead, all_leads=None):
    result = dict(lead)
    alpha = local_alpha(all_leads or [], result.get("zone"), result.get("name") or "")
    result["local_alpha"] = alpha
    result["recommended_offer"] = recommended_offer(result)
    result["defect_labels"] = defect_labels(result)
    return result
