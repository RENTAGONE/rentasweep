"""Serper.dev provider: Google Maps and organic search."""

import time

import requests

from providers.base import (
    AuthError,
    ProviderError,
    QuotaError,
    SearchProvider,
    empty_place,
    market_context,
    market_gl,
    to_float,
    to_int,
)

MAPS_URL = "https://google.serper.dev/maps"
ORGANIC_URL = "https://google.serper.dev/search"


def _raise_for_status(response):
    status = response.status_code
    if status in (400, 401, 403, 429):
        text = (response.text or "")[:300].lower()
        if status == 429 or "quota" in text or "credit" in text or "limit" in text:
            raise QuotaError("HTTP " + str(status) + " quota or rate limit")
        if status == 400 and "q" in text and "required" in text:
            raise ProviderError("HTTP 400 bad query")
        raise AuthError("HTTP " + str(status) + " key rejected")
    if status >= 500:
        raise ProviderError("HTTP " + str(status) + " provider unavailable")
    if status != 200:
        raise ProviderError("HTTP " + str(status))


def _json(response):
    try:
        return response.json()
    except ValueError as err:
        raise AuthError("invalid JSON response") from err


class SerperProvider(SearchProvider):
    name = "serper"
    priority = 10
    label = "Serper.dev"
    credit_prefix = "serper"

    def _headers(self):
        return {"X-API-KEY": self.api_key, "Content-Type": "application/json"}

    def _post(self, url, payload, timeout=20):
        last_error = None
        for attempt in range(2):
            self.pace()
            try:
                response = requests.post(url, json=payload, headers=self._headers(), timeout=timeout)
            except requests.RequestException as err:
                last_error = err
                if attempt == 0:
                    time.sleep(1.5)
                    continue
                raise ProviderError("network error: " + str(err)) from err
            if response.status_code >= 500 and attempt == 0:
                time.sleep(1.5)
                continue
            return response
        raise ProviderError("network error: " + str(last_error))

    def search_maps(self, query, coords=None, limit=20, page=1, market=None, zone=None):
        payload = {
            "q": market_context(query, market, zone),
            "num": limit,
            "page": max(1, int(page or 1)),
        }
        gl = market_gl(market)
        if gl:
            payload["gl"] = gl
        if coords:
            payload["ll"] = str(coords).lstrip("@")
        response = self._post(MAPS_URL, payload)
        self.record_call("maps")
        try:
            _raise_for_status(response)
            data = _json(response)
        except (QuotaError, AuthError) as err:
            self.mark_dead(str(err))
            raise
        if not isinstance(data, dict):
            raise AuthError("unexpected maps payload")
        places = data.get("places") or data.get("localResults") or []
        results = []
        for item in places:
            if not isinstance(item, dict):
                continue
            place = empty_place()
            place["name"] = (item.get("title") or item.get("name") or "").strip()
            place["address"] = (item.get("address") or "").strip()
            place["rating"] = to_float(item.get("rating"))
            place["reviews"] = to_int(item.get("ratingCount") or item.get("reviews"))
            place["phone"] = (item.get("phoneNumber") or item.get("phone") or "").strip()
            place["website"] = (item.get("website") or item.get("link") or "").strip()
            place["place_id"] = (item.get("placeId") or item.get("place_id") or "").strip()
            place["category"] = (item.get("category") or item.get("type") or "").strip()
            place["lat"] = to_float(item.get("latitude"), None)
            place["lng"] = to_float(item.get("longitude"), None)
            if place["place_id"]:
                place["maps_url"] = "https://www.google.com/maps/place/?q=place_id:" + place["place_id"]
            place["raw"] = item
            if place["name"]:
                results.append(place)
        return results

    def search_organic(self, query, limit=10, page=1, market=None, zone=None):
        payload = {
            "q": market_context(query, market, zone),
            "num": limit,
            "page": max(1, int(page or 1)),
        }
        gl = market_gl(market)
        if gl:
            payload["gl"] = gl
        response = self._post(ORGANIC_URL, payload)
        self.record_call("organic")
        try:
            _raise_for_status(response)
            data = _json(response)
        except (QuotaError, AuthError) as err:
            self.mark_dead(str(err))
            raise
        if not isinstance(data, dict):
            raise AuthError("unexpected organic payload")
        organic = data.get("organic") or []
        results = []
        for item in organic:
            if not isinstance(item, dict):
                continue
            link = item.get("link") or ""
            if not link:
                continue
            results.append(
                {
                    "title": (item.get("title") or "").strip(),
                    "link": link.strip(),
                    "snippet": (item.get("snippet") or "").strip(),
                }
            )
        return results
