"""Offline custom place geocoding for Dynamic Custom Place searches.

Accepts a free text place such as "Gulshan 2, Dhaka" or "Harley Street London"
plus optional coordinates. No network, no API key. Optional user places live in
``custom_places.json`` in the working folder and can carry an explicit coords
string.
"""

import json
import os
import re

from markets import all_markets, get_market, reload_markets
from scroller import parse_coords

CUSTOM_FILE = "custom_places.json"


def _score(text, zone, city, country):
    words = [word for word in re.split(r"[^a-z0-9]+", text.lower()) if len(word) >= 3]
    if not words:
        return 0
    zone_text = zone.lower()
    haystack = " " + zone_text + " " + city.lower() + " " + country.lower() + " "
    score = 0
    for word in words:
        if word in haystack:
            score += 3 if word in zone_text else 1
    if zone_text and zone_text in text.lower():
        score += 5
    return score


def load_custom_places(path=CUSTOM_FILE):
    if not os.path.exists(path):
        return []
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return []
    if isinstance(data, dict):
        data = data.get("places") or []
    return [item for item in data if isinstance(item, dict) and item.get("name")]


def geocode_custom_place(text, path=CUSTOM_FILE):
    """Return a market, zone, coords and gl for a custom place, or None."""
    raw = str(text or "").strip()
    if not raw:
        return None

    lat, lng, zoom = parse_coords(raw)
    if lat is not None and re.fullmatch(r"\s*@?-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?(?:\s*,\s*\d+(?:\.\d+)?z)?\s*", raw):
        return {
            "name": "Custom coordinates",
            "coords": raw if raw.startswith("@") else "@" + raw,
            "market": get_market("dhaka_bd"),
            "zone": {
                "number": 0,
                "name": "Custom coordinates",
                "city": "",
                "coords": raw if raw.startswith("@") else "@" + raw,
                "tier": "Tier-1",
            },
            "gl": get_market("dhaka_bd").MARKET["gl"],
            "source": "coordinates",
        }

    for item in load_custom_places(path):
        if str(item.get("name") or "").strip().lower() == raw.lower():
            market = get_market(item.get("market") or "dhaka_bd")
            coords = str(item.get("coords") or market.MARKET.get("center") or "")
            if coords and not coords.startswith("@"):
                coords = "@" + coords
            return {
                "name": item["name"],
                "coords": coords,
                "market": market,
                "zone": {
                    "number": 0,
                    "name": item.get("zone") or item["name"],
                    "city": item.get("city") or market.MARKET["city"],
                    "coords": coords,
                    "tier": item.get("tier") or "Tier-1",
                },
                "gl": market.MARKET["gl"],
                "source": "custom_places.json",
            }

    best = None
    for slug, market in all_markets().items():
        for zone in market.pockets():
            score = _score(raw, zone["name"], zone.get("city") or market.MARKET["city"], market.MARKET["country"])
            if score <= 0:
                continue
            candidate = (score, slug, zone)
            if best is None or candidate[0] > best[0]:
                best = candidate

    if best:
        _score_value, slug, zone = best
        market = get_market(slug)
        return {
            "name": zone["name"],
            "coords": zone["coords"],
            "market": market,
            "zone": zone,
            "gl": market.MARKET["gl"],
            "source": "country_packs",
        }

    for slug, market in all_markets().items():
        for city in market.cities():
            if city and city.lower() in raw.lower():
                coords = market.MARKET.get("center") or ""
                if coords and not coords.startswith("@"):
                    coords = "@" + coords + "," + market.MARKET.get("maps_zoom", "11z")
                return {
                    "name": city,
                    "coords": coords,
                    "market": market,
                    "zone": {
                        "number": 0,
                        "name": city,
                        "city": city,
                        "coords": coords,
                        "tier": "Tier-2",
                    },
                    "gl": market.MARKET["gl"],
                    "source": "city center",
                }
    return None


def add_custom_place(name, coords, market_slug="dhaka_bd", city="", tier="Tier-1", path=CUSTOM_FILE):
    reload_markets()
    entries = load_custom_places(path)
    entry = {
        "name": str(name or "").strip(),
        "coords": str(coords or "").strip(),
        "market": str(market_slug or "dhaka_bd").strip(),
        "city": str(city or "").strip(),
        "tier": str(tier or "Tier-1").strip(),
    }
    if not entry["name"] or not entry["coords"]:
        return False
    merged = [item for item in entries if str(item.get("name", "")).strip().lower() != entry["name"].lower()]
    merged.append(entry)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"places": merged}, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    return True
