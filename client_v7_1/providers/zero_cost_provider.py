"""Zero-cost provider: DuckDuckGo (ddgs) plus mobile HTML contact extraction.

Runs natively on Android ARM64 Termux because it needs no C compiler:
ddgs, beautifulsoup4 and requests are all pure Python wheels.

The text search function is injectable so the offline suite can exercise the
parser and pagination without network access.
"""

import re

import requests

from providers.base import (
    ProviderUnavailable,
    SearchProvider,
    empty_place,
    market_context,
)

USER_AGENT = (
    "Mozilla/5.0 (Linux; Android 13; Termux) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36"
)

PHONE_RE = re.compile(r"(?:\+\d{1,3}[\s\-]?)?(?:\d[\s\-]?){7,14}\d")
BD_MOBILE_RE = re.compile(r"(?:\+?88)?0?1[3-9]\d{2}[\s\-]?\d{6}")
PH_MOBILE_RE = re.compile(r"(?:\+?63)?0?9\d{2}[\s\-]?\d{3}[\s\-]?\d{4}")
FB_RE = re.compile(r"https?://(?:www\.)?(?:facebook\.com|fb\.com)/[A-Za-z0-9._\-/]+")
WA_RE = re.compile(r"https?://wa\.me/\d{6,15}")
TEL_RE = re.compile(r"tel:([+0-9\s\-()]{6,20})")

SKIP_HOSTS = (
    "google.com",
    "facebook.com",
    "instagram.com",
    "youtube.com",
    "tripadvisor.com",
    "yelp.com",
    "wikipedia.org",
    "linkedin.com",
)


def _has_ddgs():
    try:
        import ddgs  # noqa: F401

        return True
    except Exception:
        return False


def _bs4():
    try:
        from bs4 import BeautifulSoup

        return BeautifulSoup
    except Exception:
        return None


def extract_contacts(html, base_url=""):
    """Parse a business page for phones, Facebook, WhatsApp and a title."""
    data = {"title": "", "phone": "", "facebook": "", "wa_link": "", "text": ""}
    html = str(html or "")
    Soup = _bs4()
    if Soup is not None:
        soup = Soup(html, "html.parser")
        if soup.title and soup.title.string:
            data["title"] = soup.title.string.strip()
        text = soup.get_text(" ", strip=True)
        data["text"] = text[:4000]
        for link in soup.find_all("a", href=True):
            href = str(link["href"]).strip()
            if not data["facebook"] and ("facebook.com" in href or "fb.com" in href):
                data["facebook"] = href
            if not data["wa_link"] and "wa.me/" in href:
                data["wa_link"] = href
            if not data["phone"] and href.lower().startswith("tel:"):
                data["phone"] = href[4:].strip()
    else:
        data["text"] = html[:4000]

    blob = data["text"] + " " + html
    if not data["phone"]:
        match = BD_MOBILE_RE.search(blob) or PH_MOBILE_RE.search(blob) or PHONE_RE.search(blob)
        if match:
            data["phone"] = match.group(0)
    if not data["facebook"]:
        match = FB_RE.search(html)
        if match:
            data["facebook"] = match.group(0)
    if not data["wa_link"]:
        match = WA_RE.search(html)
        if match:
            data["wa_link"] = match.group(0)
    return data


class ZeroCostProvider(SearchProvider):
    name = "zero_cost"
    priority = 90
    label = "Zero-cost (DuckDuckGo + HTML)"
    credit_prefix = "zero_cost"

    def __init__(self, api_key="", on_dead=None, min_interval=0.0, on_call=None, text_search=None):
        super().__init__(api_key, on_dead=on_dead, min_interval=min_interval, on_call=on_call)
        self._text_search = text_search

    @property
    def configured(self):
        return bool(self._text_search) or _has_ddgs()

    # ---- search backends -------------------------------------------
    def _text(self, query, max_results):
        if self._text_search:
            return self._text_search(query, max_results) or []
        try:
            from ddgs import DDGS, DDGSError
        except Exception as err:
            raise ProviderUnavailable(
                "built-in ddgs.py is missing, reinstall the engine folder"
            ) from err
        try:
            return list(DDGS().text(query, max_results=max_results) or [])
        except DDGSError as err:
            raise ProviderUnavailable("zero-cost search failed: " + str(err)[:140]) from err
        except Exception as err:  # noqa: BLE001 - network layer must not crash a sweep
            raise ProviderUnavailable("zero-cost search failed: " + str(err)[:140]) from err

    def fetch_page(self, url, timeout=6):
        response = requests.get(
            url,
            timeout=timeout,
            allow_redirects=True,
            headers={"User-Agent": USER_AGENT},
        )
        return response.text[:65536]

    def search_organic(self, query, limit=10, page=1, market=None, zone=None):
        max_results = max(1, int(limit)) * max(1, int(page or 1))
        self.record_call("organic")
        raw = self._text(market_context(query, market, zone), max_results)
        results = []
        for item in raw:
            link = str(item.get("href") or item.get("link") or "").strip()
            if not link:
                continue
            results.append(
                {
                    "title": str(item.get("title") or "").strip(),
                    "link": link,
                    "snippet": str(item.get("body") or item.get("snippet") or "").strip(),
                }
            )
        start = (max(1, int(page or 1)) - 1) * int(limit)
        return results[start : start + int(limit)]

    def search_maps(self, query, coords=None, limit=20, page=1, market=None, zone=None):
        """Dork the local web and harvest business names, phones and pages."""
        self.record_call("maps")
        dork = market_context(query, market, zone)
        max_results = max(1, int(limit)) * max(1, int(page or 1))
        raw = self._text(dork, max_results)
        places = []
        seen = set()
        for item in raw:
            title = str(item.get("title") or "").strip()
            if not title:
                continue
            link = str(item.get("href") or item.get("link") or "").strip()
            body = str(item.get("body") or item.get("snippet") or "").strip()
            host = ""
            if "://" in link:
                host = link.split("://", 1)[1].split("/", 1)[0].lower()
            if any(skip in host for skip in SKIP_HOSTS):
                continue
            name = title.split("|")[0].split(" - ")[0].strip()
            if not name or name.lower() in seen:
                continue
            seen.add(name.lower())
            phone_match = (
                BD_MOBILE_RE.search(title + " " + body)
                or PH_MOBILE_RE.search(title + " " + body)
                or PHONE_RE.search(title + " " + body)
            )
            value = None
            body_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:stars?|rating)", body)
            if body_match:
                try:
                    value = float(body_match.group(1))
                except ValueError:
                    value = None
            reviews_match = re.search(r"(\d+)\s*reviews?", body)
            place = empty_place()
            place["name"] = name
            place["address"] = body[:180]
            place["rating"] = value or 0.0
            place["reviews"] = int(reviews_match.group(1)) if reviews_match else 0
            place["phone"] = phone_match.group(0) if phone_match else ""
            place["website"] = "" if any(skip in host for skip in SKIP_HOSTS) else link
            place["category"] = "local"
            place["raw"] = {"source": "ddgs", "link": link, "snippet": body}
            places.append(place)
        start = (max(1, int(page or 1)) - 1) * int(limit)
        return places[start : start + int(limit)]
