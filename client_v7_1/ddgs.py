"""Built-in pure-Python DuckDuckGo search and local listing parser, v7.1.

No Rust wheels, no native packages: requests, optional beautifulsoup4 and the
standard library only.

Queries the DuckDuckGo HTML endpoint, then the Lite endpoint as a fallback.
Retries with backoff, honors Retry-After on 429, and turns DNS failures into a
clear DDGSError so a sweep can skip one query instead of crashing.

v7.1 adds local directory parsing. Free mode now reads phone, address and
rating blocks out of directory and Maps style listings, and retries a
directory-focused query built from the local country pack when a plain query
returns nothing. That is why found > 0 in free mode without a paid key.
"""

import re
import time
from html import unescape
from urllib.parse import parse_qs, quote_plus, unquote, urlparse

import requests

HTML_URL = "https://html.duckduckgo.com/html/"
LITE_URL = "https://lite.duckduckgo.com/lite/"
BING_URL = "https://www.bing.com/search"
USER_AGENT = (
    "Mozilla/5.0 (Linux; Android 13; Termux) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36"
)
DESKTOP_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)
RATE_LIMIT_MESSAGE = (
    "Free search rate-limited (HTTP 202). Pass --serp-key or copy a configured command from /workspace."
)
MAX_RESULTS = 50

# Directory hosts that publish a phone and an address for each business.
DIRECTORY_HOSTS = (
    "yellowpages.com",
    "bdtradeinfo.com",
    "bikroy.com",
    "cylex",
    "hotfrog",
    "yelp.",
    "tripadvisor.",
    "maps.google.",
    "google.com/maps",
    "foursquare.com",
    "yellowpages.com.bd",
    "pgpb.com.bd",
    "olx.com.bd",
    "clickbd.com",
    "opendi",
    "findopen",
)

PHONE_BLOCK_RE = re.compile(
    r"(?:\+\d{1,3}[\s-]?)?(?:\(?\d{2,4}\)?[\s-]?){2,5}\d{3,4}"
)
RATING_RE = re.compile(r"(\d(?:\.\d)?)\s*(?:/5|stars?|rating)", re.IGNORECASE)
REVIEWS_RE = re.compile(r"\(?([\d,]{1,7})\)?\s*(?:reviews?|ratings?)", re.IGNORECASE)
ADDRESS_WORD_RE = re.compile(
    r"\b(?:road|rd|street|st|avenue|ave|lane|block|sector|floor|house|plot|market|bazar|bazaar)\b",
    re.IGNORECASE,
)
POSTCODE_RE = re.compile(r"\b\d{4,6}\b")


class DDGSError(Exception):
    """Raised when DuckDuckGo cannot be reached or returns no parsable page."""


class DDGSRateLimitError(DDGSError):
    """Raised when every free provider returns a challenge page or no results."""


def _soup(html):
    try:
        from bs4 import BeautifulSoup

        return BeautifulSoup(html, "html.parser")
    except Exception:
        return None


def clean_link(href):
    """Unwrap DuckDuckGo redirect links and strip tracking parameters."""
    href = unescape(str(href or "").strip())
    if not href:
        return ""
    if href.startswith("//"):
        href = "https:" + href
    try:
        parsed = urlparse(href)
    except ValueError:
        return ""
    if "duckduckgo.com" in parsed.netloc and parsed.path.startswith("/l/"):
        query = parse_qs(parsed.query)
        target = query.get("uddg")
        if target:
            return unquote(target[0])
    return href


def _title_from_link(anchor):
    text = anchor.get_text(" ", strip=True) if hasattr(anchor, "get_text") else str(anchor)
    return re.sub(r"\s+", " ", unescape(text or "")).strip()


def parse_html(html):
    soup = _soup(html)
    results = []
    if soup is not None:
        for node in soup.select("div.result, div.web-result"):
            link_node = node.select_one("a.result__a")
            if not link_node:
                continue
            link = clean_link(link_node.get("href"))
            if not link.startswith(("http://", "https://")):
                continue
            snippet_node = node.select_one(".result__snippet")
            results.append(
                {
                    "title": _title_from_link(link_node),
                    "href": link,
                    "body": snippet_node.get_text(" ", strip=True) if snippet_node else "",
                }
            )
        if results:
            return results
    pattern = re.compile(
        r'<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>(.*?)</a>',
        re.IGNORECASE | re.DOTALL,
    )
    for href, title in pattern.findall(html or ""):
        link = clean_link(href)
        if link.startswith(("http://", "https://")):
            results.append(
                {
                    "title": re.sub(r"<[^>]+>", "", unescape(title)).strip(),
                    "href": link,
                    "body": "",
                }
            )
    return results


def parse_bing(html):
    soup = _soup(html)
    results = []
    if soup is not None:
        for node in soup.select("li.b_algo"):
            link_node = node.select_one("h2 a") or node.select_one("a")
            if not link_node:
                continue
            link = clean_link(link_node.get("href"))
            if not link.startswith(("http://", "https://")):
                continue
            snippet_node = node.select_one(".b_caption p") or node.select_one("p")
            results.append(
                {
                    "title": _title_from_link(link_node),
                    "href": link,
                    "body": snippet_node.get_text(" ", strip=True) if snippet_node else "",
                }
            )
        if results:
            return results
    for block in re.findall(r'<li[^>]+class="[^"]*b_algo[^"]*"[^>]*>.*?</li>', html or "", re.IGNORECASE | re.DOTALL):
        match = re.search(r'<h2[^>]*>.*?<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', block, re.IGNORECASE | re.DOTALL)
        if not match:
            continue
        link = clean_link(match.group(1))
        if not link.startswith(("http://", "https://")):
            continue
        body_match = re.search(r'<p[^>]*>(.*?)</p>', block, re.IGNORECASE | re.DOTALL)
        results.append(
            {
                "title": re.sub(r"<[^>]+>", "", unescape(match.group(2))).strip(),
                "href": link,
                "body": re.sub(r"<[^>]+>", "", unescape(body_match.group(1))).strip() if body_match else "",
            }
        )
    return results


def parse_lite(html):
    soup = _soup(html)
    results = []
    if soup is not None:
        links = soup.select("a.result-link")
        snippets = soup.select("td.result-snippet")
        for index, anchor in enumerate(links):
            link = clean_link(anchor.get("href"))
            if not link.startswith(("http://", "https://")):
                continue
            body = snippets[index].get_text(" ", strip=True) if index < len(snippets) else ""
            results.append({"title": _title_from_link(anchor), "href": link, "body": body})
        if results:
            return results
    pattern = re.compile(
        r'<a[^>]+class="[^"]*result-link[^"]*"[^>]+href="([^"]+)"[^>]*>(.*?)</a>',
        re.IGNORECASE | re.DOTALL,
    )
    for href, title in pattern.findall(html or ""):
        link = clean_link(href)
        if link.startswith(("http://", "https://")):
            results.append(
                {
                    "title": re.sub(r"<[^>]+>", "", unescape(title)).strip(),
                    "href": link,
                    "body": "",
                }
            )
    return results


# ---- local listing extraction ---------------------------------------

def is_directory(url):
    low = str(url or "").lower()
    return any(marker in low for marker in DIRECTORY_HOSTS)


def _address_from(body):
    """Return the comma separated segment that reads like a street address.

    Directory snippets look like "Name, Plot 5 Road 11 Gulshan, Dhaka 1212".
    The segment carrying a street word or a postal code is the address, which
    avoids pulling a phone number into the address field.
    """
    for part in re.split(r"[,|]", str(body or "")):
        segment = re.sub(r"\s+", " ", part).strip(" .-")
        if not segment or PHONE_BLOCK_RE.fullmatch(segment):
            continue
        if ADDRESS_WORD_RE.search(segment) or POSTCODE_RE.search(segment):
            return segment[:200]
    return ""


def extract_listing(text, title="", url=""):
    """Parse one listing block into name, phone, address, rating and reviews.

    Returns None when the block has neither a phone nor a street address,
    because a listing without contact data cannot be audited.
    """
    body = re.sub(r"\s+", " ", unescape(str(text or ""))).strip()
    if not body:
        return None
    phone_match = PHONE_BLOCK_RE.search(body)
    phone = phone_match.group(0).strip() if phone_match else ""
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) < 7:
        phone = ""
    address = _address_from(body)
    if not phone and not address:
        return None
    rating_match = RATING_RE.search(body)
    reviews_match = REVIEWS_RE.search(body)
    name = re.sub(r"\s+", " ", str(title or "")).strip()
    if not name:
        name = body.split(",")[0][:80]
    rating = 0.0
    if rating_match:
        try:
            rating = round(float(rating_match.group(1)), 1)
        except ValueError:
            rating = 0.0
    reviews = 0
    if reviews_match:
        try:
            reviews = int(reviews_match.group(1).replace(",", ""))
        except ValueError:
            reviews = 0
    return {
        "name": name[:120],
        "phone": phone,
        "address": address[:200],
        "rating": rating,
        "reviews": reviews,
        "website": "" if not url or is_directory(url) else url,
        "listing_url": url,
        "snippet": body[:400],
        "source": "local_listing",
    }


def parse_listings(html, base_url=""):
    """Parse repeated business blocks out of a directory or Maps style page."""
    results = []
    soup = _soup(html)
    if soup is not None:
        for node in soup.select(
            "[class*=listing], [class*=result], [class*=business], [class*=company], li"
        ):
            text = node.get_text(" ", strip=True)
            if not text or len(text) < 20:
                continue
            heading = node.find(["h1", "h2", "h3", "h4", "a"])
            title = heading.get_text(" ", strip=True) if heading else ""
            link = ""
            if heading is not None and getattr(heading, "get", None):
                link = str(heading.get("href") or "")
            listing = extract_listing(text, title=title, url=link or base_url)
            if listing:
                results.append(listing)
        if results:
            return results
    # Plain text fallback: split on blank lines and parse each block.
    for block in re.split(r"\n{2,}", str(html or "")):
        listing = extract_listing(re.sub(r"<[^>]+>", " ", block), url=base_url)
        if listing:
            results.append(listing)
    return results


def local_results(items, base_url=""):
    """Turn organic results into auditable local listings.

    A snippet with a phone or a street address becomes a lead candidate even
    when the page itself is a directory, which is the free-mode fallback.
    """
    found = []
    for item in items or []:
        body = str(item.get("body") or item.get("snippet") or "")
        title = str(item.get("title") or "")
        url = str(item.get("href") or item.get("link") or base_url or "")
        listing = extract_listing(title + " " + body, title=title, url=url)
        if listing:
            found.append(listing)
    return found


def directory_query(term, zone, country=""):
    """Fallback query that targets directory pages carrying phone and address."""
    parts = [str(term or "").strip(), str(zone or "").strip(), str(country or "").strip()]
    base = " ".join(part for part in parts if part)
    return (base + " phone number address reviews").strip()


def local_pack_fallback(market, term="", zone=""):
    """Build directory queries from the local country pack, no network reads.

    Used when a plain organic query returns nothing: the pack supplies the
    city, the country and the zone, so the retry is still a real web query.
    """
    meta = getattr(market, "MARKET", market if isinstance(market, dict) else {}) or {}
    country = str(meta.get("country") or meta.get("city") or "")
    city = str(meta.get("city") or "")
    queries = []
    for candidate in (zone, city, country):
        query = directory_query(term, candidate, country)
        if query and query not in queries:
            queries.append(query)
    return queries


def _headers(provider="duckduckgo"):
    if provider == "lite":
        return {
            "User-Agent": DESKTOP_USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            "Referer": "https://lite.duckduckgo.com/",
            "Origin": "https://lite.duckduckgo.com",
        }
    if provider == "bing":
        return {
            "User-Agent": DESKTOP_USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            "Referer": "https://www.bing.com/",
            "Upgrade-Insecure-Requests": "1",
        }
    return {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": "https://duckduckgo.com/",
    }


def _retry_delay(attempt, response=None):
    if response is not None and response.status_code == 429:
        try:
            return min(max(float(response.headers.get("Retry-After") or 2.0), 1.0), 10.0)
        except (TypeError, ValueError):
            return 2.0
    return 1.5 * (attempt + 1)


class DDGS:
    """Minimal DuckDuckGo client with HTML and Lite fallbacks."""

    def __init__(self, timeout=15, proxy=None, verify=True):
        self.timeout = timeout
        self.proxy = proxy
        self.verify = verify

    def _session(self):
        session = requests.Session()
        session.headers.update(_headers())
        if self.proxy:
            session.proxies.update({"http": self.proxy, "https": self.proxy})
        return session

    def _get(self, session, url, params=None, data=None):
        last_error = ""
        for attempt in range(3):
            response = None
            try:
                if data is not None:
                    response = session.post(url, data=data, timeout=self.timeout, verify=self.verify)
                else:
                    response = session.get(url, params=params, timeout=self.timeout, verify=self.verify)
            except requests.exceptions.SSLError as err:
                last_error = "SSL error: " + str(err)[:120]
                break
            except requests.exceptions.ConnectionError as err:
                last_error = "DNS or network error: " + str(err)[:120]
                if attempt < 2:
                    time.sleep(_retry_delay(attempt))
                    continue
                break
            except requests.exceptions.Timeout:
                last_error = "timeout after " + str(self.timeout) + "s"
                if attempt < 2:
                    time.sleep(_retry_delay(attempt))
                    continue
                break
            except requests.RequestException as err:
                last_error = "request error: " + str(err)[:120]
                break

            if response is not None and response.status_code == 200 and response.text.strip():
                return response
            if response is not None and response.status_code == 202:
                last_error = "HTTP 202 challenge page"
                break
            if response is not None and response.status_code == 429:
                last_error = "HTTP 429 rate limited"
                if attempt < 2:
                    time.sleep(_retry_delay(attempt, response))
                    continue
                break
            if response is not None and 500 <= response.status_code < 600:
                last_error = "HTTP " + str(response.status_code)
                if attempt < 2:
                    time.sleep(_retry_delay(attempt))
                    continue
                break
            if response is not None:
                last_error = "HTTP " + str(response.status_code) + " empty response"
                if attempt < 2:
                    time.sleep(_retry_delay(attempt))
                    continue
                break
        raise DDGSError(last_error or "DuckDuckGo request failed")

    def text(self, query, max_results=10, region="", safesearch="moderate", timelimit=""):
        query = str(query or "").strip()
        if not query:
            return []
        try:
            limit = max(1, min(MAX_RESULTS, int(max_results or 10)))
        except (TypeError, ValueError):
            limit = 10

        form = {"q": query, "kl": region or "wt-wt"}
        if safesearch and safesearch != "moderate":
            form["kp"] = "1" if str(safesearch).lower() in ("on", "strict") else "-1"
        if timelimit:
            form["df"] = timelimit

        session = self._session()
        results = []
        try:
            session.headers.update(_headers("duckduckgo"))
            response = self._get(session, HTML_URL, data=form)
            results = parse_html(response.text)
        except DDGSError:
            results = []

        if not results:
            try:
                session.headers.update(_headers("lite"))
                lite_form = {"q": query, "kl": region or "wt-wt"}
                if safesearch and safesearch != "moderate":
                    lite_form["kp"] = "1" if str(safesearch).lower() in ("on", "strict") else "-1"
                if timelimit:
                    lite_form["df"] = timelimit
                response = self._get(session, LITE_URL, data=lite_form)
                results = parse_lite(response.text)
            except DDGSError:
                results = []

        if not results:
            try:
                session.headers.update(_headers("bing"))
                bing_params = {"q": query, "count": str(min(limit, 30))}
                response = self._get(session, BING_URL, params=bing_params)
                results = parse_bing(response.text)
            except DDGSError:
                results = []

        try:
            session.close()
        except Exception:
            pass

        unique = []
        seen = set()
        for item in results:
            link = str(item.get("href") or "").strip()
            if not link or link in seen:
                continue
            seen.add(link)
            unique.append(
                {
                    "title": str(item.get("title") or "").strip(),
                    "href": link,
                    "body": re.sub(r"\s+", " ", str(item.get("body") or "")).strip(),
                }
            )
            if len(unique) >= limit:
                break
        if not unique:
            raise DDGSRateLimitError(RATE_LIMIT_MESSAGE)
        return unique

    def text_search(self, query, max_results=10):
        return self.text(query, max_results=max_results)

    def local(self, query, max_results=10, market=None, zone=""):
        """Search and return auditable listings, with a local pack retry.

        The retry runs only when the first pass produced no phone or address,
        so a paid or unknown market still gets one clean query per intent.
        """
        items = self.text(query, max_results=max_results)
        listings = local_results(items)
        if listings:
            return listings
        if market is None:
            return []
        for retry in local_pack_fallback(market, term=query, zone=zone):
            try:
                more = self.text(retry, max_results=max_results)
            except DDGSError:
                continue
            listings = local_results(more)
            if listings:
                return listings
        return []

    def local_search(self, query, max_results=10, market=None, zone=""):
        return self.local(query, max_results=max_results, market=market, zone=zone)


def text(query, max_results=10):
    """Module level shortcut used by tests and simple scripts."""
    return DDGS().text(query, max_results=max_results)


def local(query, max_results=10, market=None, zone=""):
    """Module level shortcut for the free-mode local listing search."""
    return DDGS().local(query, max_results=max_results, market=market, zone=zone)
