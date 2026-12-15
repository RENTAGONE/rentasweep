"""Website audit facts for lead rows. Never raises, never contacts private addresses."""

import ipaddress
import re
import socket
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request

from . import __version__

MAX_BYTES = 3_500_000
HTML_CAP = 120_000

_VIEWPORT = re.compile(r"<meta[^>]+name=[\"']viewport[\"']", re.I)
_LDJSON = re.compile(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", re.I | re.S)
_FORM = re.compile(r"<form[\s>]", re.I)
_TEL = re.compile(r"href=[\"']tel:", re.I)
_WA = re.compile(r"(wa\.me/|api\.whatsapp\.com/)", re.I)
_BOOKING = re.compile(r"(calendly\.com|booksy\.com|setmore\.com|acuityscheduling\.com|simplybook|/book(ing)?\b|appointment)", re.I)
_PIXELS = (
    ("Meta Pixel", re.compile(r"(fbq\(|connect\.facebook\.net)", re.I)),
    ("Google Ads", re.compile(r"(googleadservices\.com|AW-\d{6,})", re.I)),
    ("Google Tag", re.compile(r"(googletagmanager\.com|gtag\()", re.I)),
    ("TikTok Pixel", re.compile(r"(analytics\.tiktok\.com|ttq\.)", re.I)),
    ("Snap Pixel", re.compile(r"(sc-static\.net|snaptr\()", re.I)),
    ("LinkedIn Insight", re.compile(r"(snap\.licdn\.com|_linkedin_partner_id)", re.I)),
)


def normalize_url(raw):
    text = str(raw or "").strip()
    if not text:
        return ""
    if not re.match(r"^[a-z][a-z0-9+.\-]*://", text, re.I):
        text = "https://" + text
    parsed = urllib.parse.urlparse(text)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        return ""
    return text


def public_host(host):
    """False for private, loopback, link local, reserved or unresolvable hosts."""
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        return False
    for info in infos:
        try:
            addr = ipaddress.ip_address(info[4][0].split("%")[0])
        except ValueError:
            return False
        if addr.is_private or addr.is_loopback or addr.is_link_local or addr.is_reserved or addr.is_multicast:
            return False
    return bool(infos)


def analyze_html(html, final_url):
    """Pure function: turn HTML into the audit fields the Worker reads."""
    path = []
    if _FORM.search(html):
        path.append("form")
    if _TEL.search(html):
        path.append("tel")
    if _BOOKING.search(html):
        path.append("booking")
    if _WA.search(html):
        path.append("whatsapp")
    pixels = [name for name, rx in _PIXELS if rx.search(html)]
    schema_ok = any("localbusiness" in block.lower() for block in _LDJSON.findall(html))
    return {
        "conversion_path": ",".join(path) if path else "none",
        "mobile_ready": bool(_VIEWPORT.search(html)),
        "ad_pixels": pixels,
        "missing_ai_schema": not schema_ok,
        "ssl_ok": str(final_url).lower().startswith("https://"),
    }


def audit_site(url, timeout=8.0, fetch=None):
    """Fetch the homepage and return audit facts, or {} when it cannot be audited."""
    url = normalize_url(url)
    if not url:
        return {}
    host = urllib.parse.urlparse(url).hostname
    if fetch is None and not public_host(host):
        return {}
    fetcher = fetch or _fetch
    try:
        raw, final_url, ttfb_ms, load_s, verified = fetcher(url, timeout)
    except Exception:
        return {}
    html = raw.decode("utf-8", errors="replace")
    facts = analyze_html(html, final_url)
    if not verified:
        facts["ssl_ok"] = False
    facts.update({
        "ttfb_ms": int(ttfb_ms),
        "site_load_seconds": round(load_s, 2),
        "site_bytes": len(raw),
        "homepage_html": html[:HTML_CAP],
        "website": url,
    })
    return facts


def _fetch(url, timeout):
    headers = {"User-Agent": "Mozilla/5.0 (compatible; RentaSweep/%s)" % __version__, "Accept": "text/html,*/*;q=0.5"}
    verified = True
    started = time.perf_counter()
    try:
        resp = urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=timeout,
                                      context=ssl.create_default_context())
    except urllib.error.URLError as err:
        if not isinstance(getattr(err, "reason", None), ssl.SSLError):
            raise
        verified = False
        started = time.perf_counter()
        resp = urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=timeout,
                                      context=ssl._create_unverified_context())
    ttfb_ms = (time.perf_counter() - started) * 1000.0
    with resp:
        final_url = resp.geturl()
        raw = resp.read(MAX_BYTES + 1)
    return raw, final_url, ttfb_ms, time.perf_counter() - started, verified
