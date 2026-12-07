"""SerpApi provider: Google Maps and Google organic search."""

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

SEARCH_URL = "https://serpapi.com/search.json"


class SerpApiProvider(SearchProvider):
    name = "serpapi"
    priority = 20
    label = "SerpApi"
    credit_prefix = "serpapi"

    def _get(self, params, timeout=30):
        payload = dict(params)
        payload["api_key"] = self.api_key
        response = None
        for attempt in range(2):
            self.pace()
            try:
                response = requests.get(SEARCH_URL, params=payload, timeout=timeout)
            except requests.RequestException as err:
                if attempt == 0:
                    time.sleep(1.5)
                    continue
                raise ProviderError("network error: " + str(err)) from err
            if response.status_code >= 500 and attempt == 0:
                time.sleep(1.5)
                continue
            break
        if response is None:
            raise ProviderError("network error: no response")
        status = response.status_code
        if status >= 400:
            text = (response.text or "")[:300].lower()
            if status == 429 or "run out of searches" in text or "quota" in text:
                raise QuotaError("HTTP " + str(status) + " quota or rate limit")
            if "invalid api key" in text or status in (400, 401, 403):
                raise AuthError("HTTP " + str(status) + " key rejected")
            raise ProviderError("HTTP " + str(status))
        try:
            data = response.json()
        except ValueError as err:
            raise AuthError("invalid JSON response") from err
        if not isinstance(data, dict):
            raise AuthError("unexpected payload")
        error = str(data.get("error") or "").lower()
        if error:
            if "run out" in error or "quota" in error or "exceeded" in error:
                raise QuotaError(error[:160])
            if "invalid" in error or "api key" in error:
                raise AuthError(error[:160])
            raise ProviderError(error[:160])
        return data

    def _fetch(self, params):
        try:
            return self._get(params)
        except (QuotaError, AuthError) as err:
            self.mark_dead(str(err))
            raise

    def search_maps(self, query, coords=None, limit=20, page=1, market=None, zone=None):
        params = {
            "engine": "google_maps",
            "q": market_context(query, market, zone),
            "type": "search",
            "hl": "en",
            "start": (max(1, int(page or 1)) - 1) * 20,
        }
        gl = market_gl(market)
        if gl:
            params["gl"] = gl
        if coords:
            params["ll"] = str(coords).lstrip("@")
        data = self._fetch(params)
        self.record_call("maps")
        local = data.get("local_results") or []
        if isinstance(local, dict):
            local = local.get("places") or []
        results = []
        for item in local:
            if not isinstance(item, dict):
                continue
            place = empty_place()
            place["name"] = (item.get("title") or item.get("name") or "").strip()
            place["address"] = (item.get("address") or "").strip()
            place["rating"] = to_float(item.get("rating"))
            place["reviews"] = to_int(item.get("reviews") or item.get("rating_count"))
            place["phone"] = (item.get("phone") or "").strip()
            place["website"] = (item.get("website") or "").strip()
            place["place_id"] = (item.get("place_id") or item.get("data_id") or "").strip()
            place["category"] = (item.get("type") or item.get("category") or "").strip()
            gps = item.get("gps_coordinates") or {}
            if isinstance(gps, dict):
                place["lat"] = to_float(gps.get("latitude"), None)
                place["lng"] = to_float(gps.get("longitude"), None)
            if place["place_id"]:
                place["maps_url"] = "https://www.google.com/maps/place/?q=place_id:" + place["place_id"]
            place["raw"] = item
            if place["name"]:
                results.append(place)
            if len(results) >= limit:
                break
        return results

    def search_organic(self, query, limit=10, page=1, market=None, zone=None):
        params = {
            "engine": "google",
            "q": market_context(query, market, zone),
            "num": limit,
            "hl": "en",
            "start": (max(1, int(page or 1)) - 1) * 10,
        }
        gl = market_gl(market)
        if gl:
            params["gl"] = gl
        data = self._fetch(params)
        self.record_call("organic")
        organic = data.get("organic_results") or []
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
