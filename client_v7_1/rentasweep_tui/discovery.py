"""Business discovery behind a small provider interface.

Two modes run inside the TUI:
  * Free Mode uses the existing client_v7_1/ddgs.py DuckDuckGo parser.
  * SerpApi Mode uses the user's own key and the normalized query terms from
    client_v7_1/discovery.py, so one intent spends one credit.

A provider has search(niche, coords, limit, place=None) and yields dicts with:
  place_id, business_name, phone, website, rating, reviews, address
"""

import hashlib
import importlib
import os
import re
import sys
from pathlib import Path

from .net import Api, ApiError

TERM_SPLIT = re.compile(r"[,;|]+")
FREE_RATE_LIMIT_MESSAGE = (
    "Free search rate-limited (HTTP 202). Pass --serp-key or copy a configured command from /workspace."
)
LEGACY_DIR = Path(getattr(sys, "_MEIPASS", os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))


def _legacy(name):
    """Import a v1.0.0 module from client_v7_1, adding it to sys.path once."""
    try:
        return importlib.import_module(name)
    except ImportError:
        parent = str(LEGACY_DIR)
        if parent not in sys.path:
            sys.path.insert(0, parent)
        return importlib.import_module(name)


def normalized_terms(niche):
    """Split free text into clean terms, then deduplicate through discovery.py."""
    raw = [term.strip() for term in TERM_SPLIT.split(str(niche or ""))]
    terms = [term for term in raw if term] or [str(niche or "").strip()]
    try:
        legacy = _legacy("discovery")
        return legacy.unique_terms(terms) or [terms[0]]
    except ImportError:
        seen, clean = set(), []
        for term in terms:
            low = term.lower()
            if term and low not in seen:
                seen.add(low)
                clean.append(term)
        return clean


def maps_query(term, place=None):
    """One normalized Maps query with the place as the location context."""
    place = place or {}
    zone = str(place.get("name") or "").strip()
    country = str(place.get("country") or place.get("iso") or "").strip()
    try:
        return _legacy("discovery").maps_query(term, zone, country)
    except ImportError:
        return " ".join(part for part in ('"%s"' % zone if zone else "", term, country) if part)


def custom_place_coords(place):
    """Fall back to markets/custom_places.json when a place has no coordinates."""
    place = place or {}
    if place.get("coords"):
        return str(place["coords"])
    name = str(place.get("name") or "").strip().lower()
    if not name:
        return ""
    try:
        from . import geo
        for entry in geo.load_custom_places(geo.custom_places_path()):
            if str(entry.get("name") or "").strip().lower() == name:
                return str(entry.get("coords") or "")
    except (OSError, ValueError):
        return ""
    return ""


class SerpApiProvider:
    """Google Maps results through SerpApi. The key is supplied by the user per run."""

    name = "serpapi"

    def __init__(self, api_key, min_rating=3.8, min_reviews=3, pages=3, api=None):
        if not api_key:
            raise ValueError("a SERP key is required")
        self.api_key = api_key
        self.min_rating = float(min_rating)
        self.min_reviews = int(min_reviews)
        self.pages = max(1, int(pages))
        self.api = api or Api("https://serpapi.com", timeout=25)
        self.queries = 0

    def search(self, niche, coords, limit, place=None):
        yielded = 0
        ll = custom_place_coords(place) or coords
        for term in normalized_terms(niche):
            query_text = maps_query(term, place)
            for page in range(self.pages):
                query = {"engine": "google_maps", "type": "search", "q": query_text.replace(" & ", " "),
                         "hl": "en", "api_key": self.api_key}
                if page:
                    query["start"] = page * 20
                data = self.api.get("/search.json", query)
                self.queries += 1
                if data.get("error") and not data.get("local_results"):
                    raise ApiError("INVALID_INPUT", "SERP provider said: " + str(data["error"])[:120])
                results = data.get("local_results") or []
                if not results:
                    break
                for item in results:
                    business = self.normalize(item)
                    if business and self.accepts(business):
                        yield business
                        yielded += 1
                        if yielded >= limit * 3:
                            return

    def accepts(self, business):
        return (business.get("reviews") or 0) >= self.min_reviews and (business.get("rating") or 0) >= self.min_rating

    @staticmethod
    def normalize(item):
        if not isinstance(item, dict):
            return None
        place_id = item.get("place_id") or item.get("data_id") or ""
        name = item.get("title") or ""
        if not (place_id or name):
            return None
        return {
            "place_id": str(place_id),
            "business_name": str(name),
            "phone": str(item.get("phone") or ""),
            "website": str(item.get("website") or ""),
            "rating": item.get("rating"),
            "reviews": item.get("reviews") or item.get("user_ratings_total") or 0,
            "address": str(item.get("address") or ""),
        }


class FreeProvider:
    """Free Mode: DuckDuckGo local listings from client_v7_1/ddgs.py."""

    name = "ddgs"

    def __init__(self, timeout=15, max_results=10):
        self.timeout = timeout
        self.max_results = max(1, int(max_results))
        self.queries = 0

    def search(self, niche, coords, limit, place=None):
        try:
            ddgs = _legacy("ddgs")
        except ImportError as err:
            raise ApiError("INVALID_INPUT", "Free Mode needs the requests package: " + str(err))
        client = ddgs.DDGS(timeout=self.timeout)
        zone = str((place or {}).get("name") or "")
        market = place or {}
        for term in normalized_terms(niche):
            query = maps_query(term, place) or term
            try:
                listings = client.local(query, max_results=self.max_results, market=market, zone=zone)
            except ddgs.DDGSError as err:
                rate_error = getattr(ddgs, "DDGSRateLimitError", None)
                if rate_error is not None and isinstance(err, rate_error):
                    raise ApiError("RATE_LIMITED", FREE_RATE_LIMIT_MESSAGE)
                raise ApiError("NETWORK", "DuckDuckGo said: " + str(err)[:120])
            self.queries += 1
            yielded = 0
            for listing in listings or []:
                business = self.normalize(listing)
                if business:
                    yield business
                    yielded += 1
                    if limit and yielded >= limit * 3:
                        return

    @staticmethod
    def normalize(listing):
        if not isinstance(listing, dict):
            return None
        name = str(listing.get("name") or "").strip()
        if not name:
            return None
        link = str(listing.get("listing_url") or listing.get("website") or "")
        seed = (name + "|" + link).encode("utf-8")
        return {
            "place_id": "ddg_" + hashlib.sha1(seed).hexdigest()[:16],
            "business_name": name,
            "phone": str(listing.get("phone") or ""),
            "website": str(listing.get("website") or ""),
            "rating": listing.get("rating"),
            "reviews": listing.get("reviews") or 0,
            "address": str(listing.get("address") or ""),
        }
