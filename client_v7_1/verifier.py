"""Verification waterfall: Maps -> Facebook -> Website -> Track A/B.

Track A: confirmed no site at all.
Track B: a real opportunity with a social or free-subdomain page, an unlinked
Facebook page or a broken/expired website worth a whale pitch.
Any lead with a healthy live website is discarded.
"""

from urllib.parse import urlparse

import requests

SOCIAL_HOSTS = (
    "facebook.com",
    "fb.com",
    "m.facebook.com",
    "instagram.com",
    "linktr.ee",
    "wa.me",
    "whatsapp.com",
    "tiktok.com",
    "youtube.com",
    "linkedin.com",
    "twitter.com",
    "x.com",
    "pinterest.com",
)

FREE_SUBDOMAIN_HOSTS = (
    "business.site",
    "blogspot.com",
    "wixsite.com",
    "wordpress.com",
    "weebly.com",
    "carrd.co",
    "square.site",
    "webnode.page",
)

DIRECTORY_HOSTS = (
    "google.com",
    "google.com.bd",
    "goo.gl",
    "g.page",
    "business.google.com",
    "maps.google.com",
    "yelp.com",
    "tripadvisor.com",
    "bdtradeinfo.com",
    "yellowpages.com",
    "mapquest.com",
    "foodpanda.com.bd",
    "daraz.com.bd",
    "booking.com",
    "expedia.com",
    "wikipedia.org",
)

PARKED_MARKERS = (
    "domain is for sale",
    "buy this domain",
    "this domain may be for sale",
    "domain for sale",
    "parked free",
    "hugedomains",
    "sedo.com",
    "website is under construction",
    "under construction",
    "coming soon",
    "account suspended",
    "site temporarily unavailable",
)

MAX_SNIFF_BYTES = 16384

USER_AGENT = (
    "Mozilla/5.0 (Linux; Android 13; Termux) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36"
)


def ensure_scheme(url):
    url = str(url or "").strip()
    if not url:
        return ""
    if not url.lower().startswith(("http://", "https://")):
        url = "https://" + url
    return url


def host_of(url):
    try:
        host = urlparse(ensure_scheme(url)).netloc.lower()
    except ValueError:
        return ""
    if host.startswith("www."):
        host = host[4:]
    return host.split(":")[0]


def _host_matches(host, domains):
    return any(host == domain or host.endswith("." + domain) for domain in domains)


def is_social(url):
    host = host_of(url)
    if not host:
        return False
    return _host_matches(host, SOCIAL_HOSTS)


def is_free_subdomain(url):
    host = host_of(url)
    if not host:
        return False
    return _host_matches(host, FREE_SUBDOMAIN_HOSTS)


def is_directory(url):
    host = host_of(url)
    if not host:
        return False
    return _host_matches(host, DIRECTORY_HOSTS)


def is_expired_host(url):
    return is_free_subdomain(url)


def is_facebook(url):
    host = host_of(url)
    if not host:
        return False
    return host == "facebook.com" or host.endswith(".facebook.com") or host == "fb.com"


def messenger_link(url):
    """Derive an m.me chat link from a Facebook page URL, keeping an m.me input."""
    url = str(url or "").strip()
    if not url:
        return ""
    host = host_of(url)
    if host == "m.me":
        return ensure_scheme(url)
    if not is_facebook(url):
        return ""
    try:
        path = urlparse(ensure_scheme(url)).path.strip("/")
    except ValueError:
        return ""
    if not path:
        return ""
    first = path.split("/")[0]
    if not first or first.lower() in ("pages", "profile.php", "people", "groups", "watch"):
        return ""
    return "https://m.me/" + first


def sniff_parked(response):
    """Detect a parking or placeholder page on an HTTP 200 response."""
    try:
        content_type = str(response.headers.get("Content-Type", "")).lower()
        if content_type and "html" not in content_type and "text" not in content_type:
            return ""
        content = getattr(response, "content", b"") or b""
        body = content[:MAX_SNIFF_BYTES].decode("utf-8", errors="ignore").lower()
    except Exception:
        return ""
    for marker in PARKED_MARKERS:
        if marker in body:
            return marker
    return ""


def _verdict_for(response, sniff, timeout, head_status=None):
    status = response.status_code
    if 200 <= status < 400 and sniff:
        marker = sniff_parked(response)
        if marker:
            return {"healthy": False, "reason": "parked or placeholder page: " + marker, "http": status}
    if 200 <= status < 400:
        return {"healthy": True, "reason": "HTTP " + str(status), "http": status}
    if 400 <= status < 500:
        return {"healthy": False, "reason": "HTTP " + str(status) + " dead page", "http": status}
    return {"healthy": False, "reason": "HTTP " + str(status) + " server error", "http": status}


def check_site(url, timeout=6, sniff=True):
    """HEAD first, then GET for the body or when HEAD fails. Returns a health dict."""
    url = ensure_scheme(url)
    if not url:
        return {"healthy": False, "reason": "no url", "http": None}
    if is_expired_host(url):
        return {"healthy": False, "reason": "expired free subdomain host", "http": None}

    head_status = None
    try:
        head = requests.head(
            url,
            timeout=timeout,
            allow_redirects=True,
            headers={"User-Agent": USER_AGENT},
        )
        head_status = head.status_code
        if 200 <= head_status < 400 and not sniff:
            return {"healthy": True, "reason": "HTTP " + str(head_status), "http": head_status}
        if 200 <= head_status < 400 and sniff:
            pass  # need the body, fall through to GET
    except requests.RequestException:
        head_status = None

    try:
        response = requests.get(
            url,
            timeout=timeout,
            allow_redirects=True,
            headers={"User-Agent": USER_AGENT},
            stream=True,
        )
    except requests.exceptions.SSLError:
        return {"healthy": False, "reason": "SSL certificate failure", "http": head_status}
    except requests.exceptions.Timeout:
        return {"healthy": False, "reason": "timeout after " + str(timeout) + "s", "http": head_status}
    except requests.exceptions.ConnectionError:
        return {"healthy": False, "reason": "connection failed or DNS dead", "http": head_status}
    except requests.RequestException as err:
        return {"healthy": False, "reason": "request error: " + str(err)[:80], "http": head_status}

    try:
        return _verdict_for(response, sniff, timeout, head_status=head_status)
    finally:
        try:
            response.close()
        except Exception:
            pass


def find_real_domain(results):
    """First organic result that is a real business domain, not social or directory."""
    for item in results or []:
        link = item.get("link") if isinstance(item, dict) else ""
        host = host_of(link)
        if not host or "." not in host:
            continue
        if is_social(link) or is_free_subdomain(link) or is_directory(link):
            continue
        return link
    return None


def find_facebook(results):
    for item in results or []:
        link = item.get("link") if isinstance(item, dict) else ""
        host = host_of(link)
        if host and (host == "facebook.com" or host.endswith(".facebook.com") or host == "fb.com"):
            return link
        if host == "m.me":
            return link
    return None


def normalize_phone(raw, market):
    return market.normalize_phone(raw)


def is_mobile(phone_result):
    """True only when the market proved the number is a mobile line."""
    return (phone_result or {}).get("is_mobile") is True


def digits_only(value):
    return "".join(ch for ch in str(value or "") if ch.isdigit())


def contact_routes(lead, market=None):
    """Return factual contact routes for one lead.

    A wa.me link is produced only when the lead carries explicit WhatsApp
    evidence (whatsapp_verified is True) and a usable number. A mobile number
    alone is a direct mobile with WhatsApp unverified: it gets a tel: link and
    an explicit state, never a guessed WhatsApp link.
    """
    lead = lead or {}
    phone_result = None
    raw_phone = lead.get("phone") or ""
    if market is not None and raw_phone and "is_mobile" not in lead:
        try:
            phone_result = market.normalize_phone(raw_phone)
        except Exception:
            phone_result = None
    mobile = lead.get("is_mobile")
    if mobile is None and phone_result is not None:
        mobile = phone_result.get("is_mobile")
    wa_number = str(lead.get("wa_number") or "")
    if phone_result is not None:
        wa_number = phone_result.get("wa_number") or wa_number
    digits = digits_only(phone_result.get("tel_number") if phone_result else raw_phone)
    verified = bool(lead.get("whatsapp_verified") is True and wa_number)
    wa_link = "https://wa.me/" + wa_number if verified else ""
    if not verified:
        wa_number = ""
    phone_state = (
        "VERIFIED_WHATSAPP" if verified
        else "DIRECT_MOBILE_UNVERIFIED" if mobile is True
        else "RECEPTION_LANDLINE" if mobile is False
        else "UNCLASSIFIED"
    )
    routes = {
        "is_mobile": mobile,
        "whatsapp_verified": verified,
        "phone_state": phone_state,
        "wa_number": wa_number,
        "wa_link": wa_link,
        "tel_link": ("tel:+" + digits) if digits else "",
        "messenger_link": messenger_link(lead.get("fb_url") or ""),
        "instagram_dm": (
            "https://ig.me/m/" + str(lead.get("instagram_url") or "").rstrip("/").split("/")[-1]
            if lead.get("instagram_url")
            else ""
        ),
    }
    return routes


COUNTRY_CHANNELS = {
    "PH": ["messenger", "viber", "whatsapp", "call", "email"],
    "BD": ["whatsapp", "messenger", "call", "email"],
    "IN": ["whatsapp", "messenger", "call", "email"],
    "AE": ["whatsapp", "messenger", "call", "email"],
    "GB": ["whatsapp", "messenger", "call", "email"],
    "SG": ["whatsapp", "messenger", "call", "email"],
    "BR": ["whatsapp", "messenger", "call", "email"],
    "US": ["sms", "email", "call", "messenger"],
    "CA": ["sms", "email", "call", "messenger"],
    "AU": ["sms", "email", "call", "messenger"],
    "JP": ["line", "email", "call"],
    "TH": ["line", "email", "call"],
    "TW": ["line", "email", "call"],
    "VN": ["zalo", "messenger", "call"],
}

COUNTRY_NAMES = {
    "philippines": "PH", "bangladesh": "BD", "india": "IN",
    "united arab emirates": "AE", "uae": "AE", "united kingdom": "GB",
    "singapore": "SG", "brazil": "BR", "united states": "US", "usa": "US",
    "canada": "CA", "australia": "AU", "japan": "JP", "thailand": "TH",
    "taiwan": "TW", "vietnam": "VN",
}


def channels_for_country(country):
    """Country priority list, tolerant of a two-letter code or a full name."""
    raw = str(country or "").strip()
    code = raw.upper()
    if len(code) > 2:
        code = COUNTRY_NAMES.get(raw.lower(), code[:2])
    return list(COUNTRY_CHANNELS.get(code, ["whatsapp", "email", "call"]))


def primary_channel(lead, market=None, country=None):
    """Pick the best reachable channel country-first, never assuming WhatsApp.

    A Dhaka landline cannot be on WhatsApp, so it falls back to call. A PH
    mobile can take Viber, and a Facebook page exposes Messenger. The returned
    list contains only channels that a real link or number proves reachable.
    """
    lead = lead or {}
    routes = contact_routes(lead, market)
    resolved = country or lead.get("country") or ""
    preset = channels_for_country(resolved)
    available = []
    if routes.get("wa_link"):
        available.append("whatsapp")
    if routes.get("messenger_link"):
        available.append("messenger")
    if routes.get("instagram_dm"):
        available.append("instagram")
    if routes.get("tel_link") or len(digits_only(lead.get("phone"))) >= 6:
        available.append("call")
    if routes.get("is_mobile") is True and "viber" in preset:
        available.append("viber")
    if lead.get("email_found") or lead.get("email"):
        available.append("email")
    if lead.get("line_link"):
        available.append("line")
    if lead.get("zalo_link"):
        available.append("zalo")
    ordered = [channel for channel in preset if channel in available]
    ordered += [channel for channel in available if channel not in preset]
    if not ordered:
        ordered = preset
    return {"primary_channel": ordered[0], "channels": ordered}


def _verdict(
    accepted,
    track="",
    track_note="",
    proof="",
    fb_url="",
    site_url="",
    reason="",
    messenger="",
):
    return {
        "accepted": accepted,
        "track": track,
        "track_note": track_note,
        "proof": proof,
        "fb_url": fb_url,
        "messenger_link": messenger or messenger_link(fb_url),
        "site_url": site_url,
        "reason": reason,
    }


def verify_lead(place, market, organic_fn, site_timeout=6, check=None, city=None, sniff=True, zone=None):
    """Run the full waterfall for one Maps place.

    organic_fn(query) returns a list of {title, link, snippet}. check is injectable
    so the offline suite can test every branch without network access. The geo
    guard runs first so foreign phones and addresses never reach normalization.
    """
    if check is None:
        def checker(url, timeout=6):
            return check_site(url, timeout=timeout, sniff=sniff)
    else:
        checker = check
    name = str(place.get("name") or "").strip()
    website = str(place.get("website") or "").strip()
    city = city or market.MARKET.get("city") or ""
    query = '"' + name + '" ' + city

    if not name:
        return _verdict(False, reason="no business name")

    guard = getattr(market, "validate_place", None)
    if callable(guard):
        verdict = guard(place, zone or "")
        if not verdict.get("ok"):
            return _verdict(False, reason="geo guard: " + str(verdict.get("reason") or "rejected"))

    # Case 1: Maps lists a social page or a free subdomain instead of a domain.
    if website and (is_social(website) or is_free_subdomain(website)):
        organic = organic_fn(query) or []
        real = find_real_domain(organic)
        if real:
            health = checker(real, timeout=site_timeout)
            if health["healthy"]:
                return _verdict(
                    True,
                    track="Track B",
                    track_note="Track B (Live Site Conversion Audit)",
                    proof="Maps lists a social or free page, but organic search found a live domain "
                    + host_of(real) + "; conversion audit will decide if it needs work.",
                    site_url=real,
                )
            return _verdict(
                True,
                track="Track B",
                track_note="Track B (Broken Site Whale)",
                proof="Maps lists a social or free page, but organic search found a dead domain "
                + host_of(real)
                + ": "
                + health["reason"],
                fb_url=website if is_facebook(website) else "",
                site_url=real,
            )
        return _verdict(
            True,
            track="Track B",
            track_note="Track B (Social / Free-Subdomain Only)",
            proof="Maps website is a social or free page ("
            + host_of(website)
            + "); organic search for "
            + query
            + " returned no real home domain.",
            fb_url=website if is_facebook(website) else "",
            site_url=website if is_free_subdomain(website) else "",
        )

    # Case 2: Maps lists a real domain. A healthy site means they already have one.
    if website:
        health = checker(website, timeout=site_timeout)
        if health["healthy"]:
            return _verdict(
                True,
                track="Track B",
                track_note="Track B (Live Site Conversion Audit)",
                proof="Listed site " + host_of(website) + " is live; conversion audit will decide if it needs work.",
                site_url=website,
            )
        return _verdict(
            True,
            track="Track B",
            track_note="Track B (Broken Site Whale)",
            proof="Listed site " + host_of(website) + " is dead: " + health["reason"],
            site_url=website,
        )

    # Case 3: No website on Maps. Confirm with one organic query.
    organic = organic_fn(query) or []
    real = find_real_domain(organic)
    if real:
        health = checker(real, timeout=site_timeout)
        if health["healthy"]:
            return _verdict(
                True,
                track="Track B",
                track_note="Track B (Live Site Conversion Audit)",
                proof="No website on Maps, but organic search found a live domain "
                + host_of(real) + "; conversion audit will decide if it needs work.",
                site_url=real,
            )
        return _verdict(
            True,
            track="Track B",
            track_note="Track B (Broken Site Whale)",
            proof="No website on Maps, but organic search found a dead domain "
            + host_of(real)
            + ": "
            + health["reason"],
            site_url=real,
        )

    facebook = find_facebook(organic)
    if facebook:
        return _verdict(
            True,
            track="Track B",
            track_note="Track B (Unlinked FB Page)",
            proof="No website on Maps; organic search found a Facebook page but no home domain.",
            fb_url=facebook,
        )

    return _verdict(
        True,
        track="Track A",
        track_note="Track A (Confirmed No Site)",
        proof="No website on Maps and organic search for "
        + query
        + " returned no domain and no Facebook page.",
    )


def tag_multi_branch(leads):
    """Tag every lead sharing a normalized mobile as a multi-branch whale."""
    groups = {}
    for lead in leads:
        digits = "".join(ch for ch in str(lead.get("phone") or "") if ch.isdigit())
        if digits:
            groups.setdefault(digits[-10:], []).append(lead)
    tagged = []
    for _digits, members in groups.items():
        if len(members) < 2:
            continue
        for lead in members:
            note = str(lead.get("track_note") or "").strip()
            if "[MULTI-BRANCH WHALE]" in note:
                tagged.append(lead)
                continue
            lead["track_note"] = (note + " [MULTI-BRANCH WHALE]").strip()
            tagged.append(lead)
    return tagged
