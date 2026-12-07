"""Plug-and-play search provider interface and the failover waterfall.

A provider returns plain dicts with a stable shape so Stage 2 scrapers can be
dropped into providers/ without touching core logic:

    {
        "name": str, "address": str, "rating": float, "reviews": int,
        "phone": str, "website": str, "place_id": str, "category": str,
        "lat": float, "lng": float, "maps_url": str, "raw": dict
    }
"""

import time


class ProviderError(Exception):
    """Generic provider failure that should not kill the key."""


class QuotaError(ProviderError):
    """Key is out of credits or rate limited and must be marked dead."""


class AuthError(ProviderError):
    """Key is invalid, rejected or returned unreadable JSON and must be marked dead."""


class ProviderUnavailable(ProviderError):
    """Provider is not configured or intentionally disabled."""


class AllProvidersFailed(ProviderError):
    def __init__(self, errors):
        self.errors = list(errors)
        joined = "; ".join(str(err) for err in self.errors) or "no providers configured"
        super().__init__(joined)


def empty_place():
    return {
        "name": "",
        "address": "",
        "rating": 0.0,
        "reviews": 0,
        "phone": "",
        "website": "",
        "place_id": "",
        "category": "",
        "lat": None,
        "lng": None,
        "maps_url": "",
        "raw": {},
    }


def to_float(value, default=0.0):
    try:
        if isinstance(value, str):
            value = value.replace(",", "").strip()
        return float(value)
    except (TypeError, ValueError):
        return default


def to_int(value, default=0):
    try:
        if isinstance(value, str):
            value = value.replace(",", "").strip()
        return int(float(value))
    except (TypeError, ValueError):
        return default


def market_context(query, market=None, zone=None):
    """Append the zone parent city and country so foreign leads cannot leak in."""
    text = str(query or "").strip()
    if market is None:
        return text
    meta = getattr(market, "MARKET", {}) or {}
    city = str(meta.get("city") or "").strip()
    country = str(meta.get("country") or "").strip()
    zone_text = str(zone or "").strip()
    if zone_text and zone_text.lower() not in text.lower():
        text = text + " " + zone_text
    if not zone_text and city and city.lower() not in text.lower():
        text = text + " " + city
    if country and country.lower() not in text.lower():
        text = text + " " + country
    return text.strip()


def market_gl(market=None):
    return str((getattr(market, "MARKET", {}) or {}).get("gl") or "").strip().lower()


class SearchProvider:
    """Base class. Subclasses implement search_maps and search_organic."""

    name = "base"
    priority = 100
    label = "Base provider"
    credit_prefix = "base"

    def __init__(self, api_key="", on_dead=None, min_interval=0.0, on_call=None):
        self.api_key = (api_key or "").strip()
        self.on_dead = on_dead
        self.on_call = on_call
        self.min_interval = max(0.0, float(min_interval or 0))
        self._last_request = 0.0

    def record_call(self, method):
        """Count one billed request in the lifetime credit ledger."""
        if not self.on_call:
            return
        if self.credit_prefix == "zero_cost":
            self.on_call("zero_cost_calls")
        else:
            self.on_call(self.credit_prefix + "_" + str(method) + "_calls")

    def pace(self):
        if self.min_interval <= 0:
            return
        wait = self.min_interval - (time.monotonic() - self._last_request)
        if wait > 0:
            time.sleep(wait)
        self._last_request = time.monotonic()

    @property
    def configured(self):
        return bool(self.api_key)

    def mark_dead(self, reason):
        if getattr(self, "_dead_marked", False):
            return
        self._dead_marked = True
        if self.on_dead:
            self.on_dead(self.name, self.api_key, reason)

    def search_maps(self, query, coords=None, limit=20, page=1, market=None, zone=None):
        raise NotImplementedError

    def search_organic(self, query, limit=10, page=1, market=None, zone=None):
        raise NotImplementedError

    def __repr__(self):
        return "<" + self.name + " key=" + (self.api_key[:6] + "..." if self.api_key else "none") + ">"


class Waterfall:
    """Try providers in priority order, burning dead keys and failing over at once."""

    def __init__(self, providers, logger=None):
        self.providers = [provider for provider in providers if provider is not None]
        self.logger = logger
        self.dead = []
        self.burned = set()

    def _log(self, message, level="WARN"):
        if self.logger:
            self.logger.log(message, level)

    def active(self):
        return [
            provider
            for provider in self.providers
            if provider.configured and id(provider) not in self.burned
        ]

    def _run(self, method, *args, **kwargs):
        errors = []
        for provider in self.active():
            try:
                result = getattr(provider, method)(*args, **kwargs)
                if result is None:
                    result = []
                return result
            except (QuotaError, AuthError) as err:
                self.burned.add(id(provider))
                provider.mark_dead(str(err))
                self.dead.append((provider.name, str(err)))
                self._log(provider.name + " key burned: " + str(err), "WARN")
                errors.append(provider.name + ": " + str(err))
            except ProviderError as err:
                self._log(provider.name + " failed: " + str(err), "WARN")
                errors.append(provider.name + ": " + str(err))
            except Exception as err:  # noqa: BLE001 - network layer must never crash a sweep
                self._log(provider.name + " crashed: " + str(err), "ERROR")
                errors.append(provider.name + ": " + str(err))
        raise AllProvidersFailed(errors)

    def search_maps(self, query, coords=None, limit=20, page=1, market=None, zone=None):
        return self._run(
            "search_maps", query, coords=coords, limit=limit, page=page, market=market, zone=zone
        )

    def search_organic(self, query, limit=10, page=1, market=None, zone=None):
        return self._run("search_organic", query, limit=limit, page=page, market=market, zone=zone)
