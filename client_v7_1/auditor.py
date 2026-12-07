"""Zero-credit deep website, booking and ad-pixel auditor.

One homepage GET per lead, capped at 64 KB. No API credits are spent. The
result is a flat dictionary that is cheap to store and easy to serialize into
Google Sheets.
"""

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

import requests

USER_AGENT = (
    "Mozilla/5.0 (Linux; Android 13; Termux) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36"
)
MAX_BYTES = 65536
TIMEOUT = 8
MODERN_SITE_SKIP = True
FREE_SUBDOMAIN_MARKERS = (
    "wixsite.com", "blogspot.com", "wordpress.com", "weebly.com",
    "godaddysites.com", "linktr.ee", ".webflow.io",
)
MODERN_STACK_MARKERS = (
    "__next_data__", "_next/static", "data-reactroot", "data-wf-site",
    "astro-island", "__nuxt__", "tailwind", "wp-block",
)
PARKED_MARKERS = (
    "domain is for sale", "buy this domain", "parked domain", "this domain has expired",
    "website coming soon", "account suspended",
)

BOOKING_MARKERS = (
    "calendly",
    "fresha",
    "cliniko",
    "doctify",
    "janeapp",
    "setmore",
    "acuityscheduling",
    "booksy",
    "treatwell",
    "/book-appointment",
)

WHATSAPP_MARKERS = (
    "wa.me/",
    "api.whatsapp.com",
    "whatsapp-widget",
    "elfsight",
)

CMS_MARKERS = (
    ("WordPress", ("wp-content", "wp-includes", "wordpress")),
    ("Wix", ("wix.com", "wixstatic", "parastorage")),
    ("Squarespace", ("squarespace", "static1.squarespace")),
    ("GoDaddy Builder", ("godaddy", "websitebuilder", "wsimg.com")),
    ("Weebly", ("weebly",)),
    ("Shopify", ("shopify", "cdn.shopify")),
    ("Blogspot", ("blogspot", "blogger")),
    ("Linktree", ("linktr.ee", "linktree")),
)

SCHEMA_TYPES = ("LocalBusiness", "MedicalClinic", "Dentist", "FAQPage")


def ensure_scheme(url):
    text = str(url or "").strip()
    if not text:
        return ""
    if not text.lower().startswith(("http://", "https://")):
        text = "https://" + text
    return text


def _base_audit(site_url, ssl_ok, ssl_reason):
    return {
        "site_url": site_url,
        "fetched": False,
        "http": None,
        "ssl_ok": bool(ssl_ok),
        "ssl_reason": ssl_reason,
        "mobile_ready": False,
        "cms_platform": "Custom HTML" if site_url else "No Website",
        "has_booking_widget": False,
        "has_whatsapp_widget": False,
        "ad_pixels": [],
        "schema_types": [],
        "missing_ai_schema": True,
        "html": "",
        "load_seconds": 0.0,
        "site_health_score": 0,
        "conversion_path": "none",
        "is_modern": False,
        "defects": ["no website"] if not site_url else [],
        "healthy_skip": False,
        "free_subdomain": False,
        "parked": False,
    }


def _detect_cms(low, html):
    for name, markers in CMS_MARKERS:
        if any(marker in low for marker in markers):
            return name
    if "generator" in low and "wordpress" in low:
        return "WordPress"
    return "Custom HTML" if html else "No Website"


def _schema_types(html):
    found = set()
    for match in re.finditer(
        r"<script[^>]+type=[\"']application/ld\+json[\"'][^>]*>(.*?)</script>",
        html,
        re.IGNORECASE | re.DOTALL,
    ):
        raw = match.group(1).strip()
        try:
            data = json.loads(raw)
        except ValueError:
            for name in SCHEMA_TYPES:
                if name.lower() in raw.lower():
                    found.add(name)
            continue
        stack = data if isinstance(data, list) else [data]
        while stack:
            item = stack.pop()
            if isinstance(item, dict):
                kind = item.get("@type")
                if isinstance(kind, list):
                    for name in kind:
                        if str(name) in SCHEMA_TYPES:
                            found.add(str(name))
                elif str(kind) in SCHEMA_TYPES:
                    found.add(str(kind))
                graph = item.get("@graph")
                if isinstance(graph, list):
                    stack.extend(graph)
                for value in item.values():
                    if isinstance(value, dict):
                        stack.append(value)
            elif isinstance(item, list):
                stack.extend(item)
    return sorted(found)


def audit_site(url, timeout=TIMEOUT, max_bytes=MAX_BYTES):
    """Fetch and audit one homepage. Returns a flat audit dictionary."""
    site_url = ensure_scheme(url)
    if not site_url:
        return _base_audit("", False, "No Website")
    parsed = urlparse(site_url)
    is_https = parsed.scheme.lower() == "https"
    audit = _base_audit(site_url, is_https, "HTTPS" if is_https else "No SSL")
    host = (parsed.hostname or "").lower()
    audit["free_subdomain"] = any(marker in host for marker in FREE_SUBDOMAIN_MARKERS)
    started = time.perf_counter()

    try:
        response = requests.get(
            site_url,
            timeout=max(1, min(8, int(timeout or TIMEOUT))),
            allow_redirects=True,
            headers={"User-Agent": USER_AGENT, "Accept": "text/html,*/*"},
            stream=True,
        )
    except requests.exceptions.SSLError:
        audit["ssl_ok"] = False
        audit["ssl_reason"] = "No SSL"
        audit["http"] = None
        audit["load_seconds"] = round(time.perf_counter() - started, 2)
        audit["defects"] = ["broken SSL", "http only"]
        return audit
    except requests.RequestException as err:
        audit["ssl_reason"] = "request failed: " + str(err)[:80]
        audit["http"] = None
        audit["load_seconds"] = round(time.perf_counter() - started, 2)
        audit["defects"] = ["request failed"]
        return audit

    audit["http"] = response.status_code
    audit["load_seconds"] = round(time.perf_counter() - started, 2)
    if response.url.startswith("https://"):
        audit["ssl_ok"] = True
        audit["ssl_reason"] = "HTTPS"
    elif response.url.startswith("http://"):
        audit["ssl_ok"] = False
        audit["ssl_reason"] = "No SSL"

    chunks = []
    size = 0
    try:
        for chunk in response.iter_content(chunk_size=8192):
            if not chunk:
                continue
            size += len(chunk)
            if size >= max_bytes:
                chunks.append(chunk[: max(0, max_bytes - (size - len(chunk)))])
                break
            chunks.append(chunk)
    except requests.RequestException as err:
        audit["ssl_reason"] = "body read failed: " + str(err)[:80]
    finally:
        try:
            response.close()
        except Exception:
            pass

    raw = b"".join(chunks)
    html = raw.decode("utf-8", errors="ignore")
    audit["html"] = html[:max_bytes]
    audit["fetched"] = bool(html)
    low = html.lower()

    audit["mobile_ready"] = bool(re.search(r"<meta[^>]+name=[\"']viewport[\"']", html, re.IGNORECASE))
    audit["cms_platform"] = _detect_cms(low, html)
    audit["has_booking_widget"] = any(marker in low for marker in BOOKING_MARKERS)
    audit["has_whatsapp_widget"] = any(marker in low for marker in WHATSAPP_MARKERS)

    pixels = []
    if "fbq(" in low or "connect.facebook.net" in low:
        pixels.append("Meta Pixel")
    if "gtag(" in low or "googletagmanager.com" in low:
        pixels.append("Google Tag")
    if "analytics.tiktok.com" in low:
        pixels.append("TikTok Pixel")
    audit["ad_pixels"] = pixels

    has_form = "<form" in low
    has_tel = "tel:" in low
    has_route = bool(re.search(r"/(?:book|booking|appointment|consultation|contact)(?:[/\"'?]|$)", low))
    has_whatsapp = audit["has_whatsapp_widget"]
    conversion = []
    if has_form:
        conversion.append("form")
    if has_tel:
        conversion.append("tel")
    if audit["has_booking_widget"] or has_route:
        conversion.append("booking")
    if has_whatsapp:
        conversion.append("whatsapp")
    audit["conversion_path"] = ",".join(conversion) if conversion else "none"
    audit["is_modern"] = any(marker in low for marker in MODERN_STACK_MARKERS)
    audit["parked"] = any(marker in low for marker in PARKED_MARKERS)

    types = _schema_types(html)
    audit["schema_types"] = types
    audit["missing_ai_schema"] = not bool(types)

    defects = []
    if not audit["ssl_ok"]:
        defects.append("ssl")
    if not (200 <= int(audit["http"] or 0) < 400):
        defects.append("http_status")
    if audit["free_subdomain"]:
        defects.append("free_subdomain")
    if not audit["mobile_ready"]:
        defects.append("mobile")
    if audit["load_seconds"] > 3.5:
        defects.append("slow")
    if audit["conversion_path"] == "none":
        defects.append("no_conversion")
    if audit["missing_ai_schema"]:
        defects.append("schema")
    if audit["ad_pixels"] and (audit["load_seconds"] > 3.5 or audit["conversion_path"] == "none"):
        defects.append("wasted_ad_spend")
    if audit["parked"]:
        defects.append("parked")
    audit["defects"] = defects

    score = 0
    score += 20 if audit["ssl_ok"] else 0
    score += 10 if 200 <= int(audit["http"] or 0) < 400 else 0
    score += 15 if audit["mobile_ready"] else 0
    score += 15 if audit["load_seconds"] <= 2.5 else 0
    score += 10 if audit["is_modern"] else 0
    score += 20 if audit["conversion_path"] != "none" else 0
    score += 10 if types else 0
    audit["site_health_score"] = int(score)
    audit["healthy_skip"] = bool(
        MODERN_SITE_SKIP
        and not defects
        and score >= 80
        and audit["mobile_ready"]
        and audit["conversion_path"] != "none"
        and audit["load_seconds"] <= 2.5
    )
    return audit


def audit_many(urls, max_workers=6, timeout=TIMEOUT):
    """Audit websites concurrently with the six-thread mobile-safe pool."""
    items = list(urls or [])
    if not items:
        return []
    results = [None] * len(items)

    def one(index, url):
        try:
            return index, audit_site(url, timeout=timeout)
        except Exception:
            return index, audit_site("")

    with ThreadPoolExecutor(max_workers=max(1, min(6, int(max_workers or 6)))) as pool:
        futures = [pool.submit(one, index, url) for index, url in enumerate(items)]
        for future in futures:
            index, result = future.result()
            results[index] = result
    return results


def pixel_text(audit_or_lead):
    pixels = audit_or_lead.get("ad_pixels") if isinstance(audit_or_lead, dict) else []
    if isinstance(pixels, str):
        return pixels
    return ", ".join(pixels or []) or "none"
