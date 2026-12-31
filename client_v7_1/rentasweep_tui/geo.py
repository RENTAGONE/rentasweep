"""Country pack lookup and the custom area geocoder.

The geocoder is offline and keyless, in the order the handoff fixes:
  1. coordinates  2. custom_places.json  3. pack zones  4. city centers  5. none
"""

import json
import os
import re
import sys
from pathlib import Path

COORD_RE = re.compile(
    r"^\s*@?(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?)z)?\s*$", re.I)
MARKET_FALLBACK = "dhaka_bd"

# Search radius to Maps zoom, nearest match wins.
_RADIUS_ZOOM = ((1, 16), (3, 15), (5, 14), (10, 13), (20, 12), (50, 11))


def parse_coords(text):
    """Return (lat, lng, zoom_text or None) for a coordinate string, else None."""
    match = COORD_RE.match(str(text or ""))
    if not match:
        return None
    lat, lng = float(match.group(1)), float(match.group(2))
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None
    zoom = (match.group(3) + "z") if match.group(3) else None
    return lat, lng, zoom


def zoom_for_radius(radius_km):
    try:
        radius = float(radius_km)
    except (TypeError, ValueError):
        radius = 5.0
    best = min(_RADIUS_ZOOM, key=lambda pair: abs(pair[0] - radius))
    return "%dz" % best[1]


def coords_text(lat, lng, zoom=None):
    return "@%s,%s,%s" % (_trim(lat), _trim(lng), zoom or "15z")


def _trim(num):
    text = ("%.6f" % float(num)).rstrip("0").rstrip(".")
    return text or "0"


def pack_iso(pack):
    """ISO alpha-2 from the pack fields first, then from the slug: uk_gb gives GB, us_general gives US."""
    for key in ("iso", "iso2", "iso_code", "country_iso"):
        value = str(pack.get(key) or "").strip().upper()
        if len(value) == 2 and value.isalpha():
            return value
    tokens = str(pack.get("slug", "")).lower().split("_")
    if tokens and len(tokens[-1]) == 2:
        return tokens[-1].upper()
    if tokens and len(tokens[0]) == 2:
        return tokens[0].upper()
    return ""


def pack_label(pack):
    return str(pack.get("name") or pack.get("country") or pack.get("slug") or "Pack")


def sorted_packs(packs):
    return sorted((p for p in packs if isinstance(p, dict) and p.get("slug")),
                  key=lambda p: (p.get("coverage_priority") if isinstance(p.get("coverage_priority"), (int, float)) else 999))


def find_pack(packs, query):
    """Match a pack by slug, ISO alpha-2, name or country name, then dial code."""
    q = str(query or "").strip().lower()
    if not q:
        return None
    for pack in packs:
        if str(pack.get("slug", "")).lower() == q:
            return pack
    for pack in packs:
        if pack_iso(pack).lower() == q:
            return pack
    for pack in packs:
        names = {str(pack.get("name", "")).lower(), str(pack.get("country", "")).lower(),
                 str(pack.get("city", "")).lower()}
        if q in names:
            return pack
    if len(q) == 2:
        # A two letter query is an ISO code. Do not substring match it inside
        # names such as Germany, because MA would wrongly pick that pack.
        return None
    for pack in packs:
        if q and (q in str(pack.get("name", "")).lower() or q in str(pack.get("country", "")).lower()):
            return pack
    for pack in packs:
        if q.lstrip("+") == str(pack.get("country_code", "")).lstrip("+") and q.lstrip("+").isdigit():
            return pack
    return None


def find_zone(pack, query):
    """A pack zone by 1-based number or by name, exact first then contained."""
    q = str(query or "").strip().lower()
    zones = pack.get("zones") or []
    if q.isdigit():
        for zone in zones:
            if int(zone.get("number", 0) or 0) == int(q):
                return zone
    for zone in zones:
        if str(zone.get("name", "")).lower() == q:
            return zone
    for zone in zones:
        if q and q in str(zone.get("name", "")).lower():
            return zone
    return None


def zone_place(pack, zone):
    return {
        "name": zone.get("name", ""),
        "coords": zone.get("coords", ""),
        "market": pack.get("slug", ""),
        "zone": zone,
        "city": zone.get("city") or pack.get("city", ""),
        "tier": zone.get("tier", "Tier-1"),
        "country": pack.get("country") or pack.get("name", ""),
        "country_code": pack.get("country_code", ""),
        "iso": pack_iso(pack),
        "radius_km": zone.get("search_radius_km") or pack.get("search_radius_km") or 5,
        "source": "country_packs",
    }


def _center_coords(pack):
    center = str(pack.get("center", "")).strip()
    parsed = parse_coords(center)
    if not parsed:
        return ""
    return coords_text(parsed[0], parsed[1], pack.get("maps_zoom") or "12z")


def bundle_root():
    """Folder that holds bundled markets and country packs, also when frozen."""
    return Path(getattr(sys, "_MEIPASS", os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))


def custom_places_path(env=None):
    env = os.environ if env is None else env
    if env.get("RENTASWEEP_CUSTOM_PLACES"):
        return Path(env["RENTASWEEP_CUSTOM_PLACES"]).expanduser()
    return bundle_root() / "markets" / "custom_places.json"


def load_custom_places(path):
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        places = data.get("places", []) if isinstance(data, dict) else []
        return [p for p in places if isinstance(p, dict) and p.get("name")]
    except (OSError, ValueError):
        return []


def save_custom_place(path, entry):
    """Append or replace a saved place so the geocoder finds it next time."""
    from .settings import atomic_write_json
    places = load_custom_places(path)
    places = [p for p in places if str(p.get("name", "")).lower() != str(entry.get("name", "")).lower()]
    places.append(entry)
    atomic_write_json(path, {"places": places}, 0o644)


def _words(text):
    return [w for w in re.split(r"[^a-z0-9]+", str(text).lower()) if len(w) >= 3]


def geocode_custom(text, packs, custom_places=None):
    """Resolve free text to a place dict, or None when explicit coordinates are needed."""
    query = str(text or "").strip()
    if not query:
        return None

    parsed = parse_coords(query)
    if parsed:
        coords = coords_text(parsed[0], parsed[1], parsed[2])
        # Keep the actual coordinate text as the place name so repeat commands
        # and the READY summary show the real area, not a generic label.
        label = coords
        zone = {"number": 0, "name": label, "city": "", "coords": coords, "tier": "Tier-1"}
        return {"name": label, "raw_input": query, "coords": coords, "market": MARKET_FALLBACK, "zone": zone,
                "city": "", "tier": "Tier-1", "country": "", "country_code": "", "iso": "",
                "radius_km": 5, "source": "coordinates"}

    lowered = query.lower()
    for entry in custom_places or []:
        if str(entry.get("name", "")).lower() == lowered:
            coords = str(entry.get("coords", ""))
            zone = {"number": 0, "name": entry.get("zone") or entry.get("name"), "city": entry.get("city", ""),
                    "coords": coords, "tier": entry.get("tier", "Tier-1")}
            return {"name": entry["name"], "coords": coords, "market": entry.get("market") or MARKET_FALLBACK,
                    "zone": zone, "city": entry.get("city", ""), "tier": entry.get("tier", "Tier-1"),
                    "country": entry.get("country", ""), "country_code": entry.get("country_code", ""),
                    "iso": str(entry.get("iso", "")).upper(), "radius_km": entry.get("radius_km") or 5,
                    "source": "custom_places.json"}

    # An exact city name resolves to the city, not to the first neighborhood in it.
    for pack in packs:
        city = str(pack.get("city", "")).strip()
        if city and city.lower() == lowered:
            coords = _center_coords(pack)
            if coords:
                zone = {"number": 0, "name": city, "city": city, "coords": coords, "tier": "Tier-2"}
                place = zone_place(pack, zone)
                place["name"] = city
                place["source"] = "city center"
                return place
    for pack in packs:
        for zone in pack.get("zones") or []:
            city = str(zone.get("city") or "").strip()
            if city and city.lower() == lowered:
                coords = str(zone.get("coords") or "") or _center_coords(pack)
                if coords:
                    synthetic = {"number": 0, "name": city, "city": city, "coords": coords, "tier": "Tier-2"}
                    place = zone_place(pack, synthetic)
                    place["name"] = city
                    place["source"] = "city center"
                    return place

    words = _words(query)
    best, best_score = None, 0
    for pack in packs:
        country_text = (str(pack.get("country", "")) + " " + str(pack.get("name", ""))).lower()
        for zone in pack.get("zones") or []:
            name_l = str(zone.get("name", "")).lower()
            city_l = (str(zone.get("city") or pack.get("city", "")) + " " + country_text).lower()
            score = 0
            for word in words:
                if word in name_l:
                    score += 3
                elif word in city_l:
                    score += 1
            if name_l and name_l in lowered:
                score += 5
            if score > best_score:
                best, best_score = (pack, zone), score
    if best:
        place = zone_place(*best)
        place["name"] = best[1].get("name", "")
        return place

    for pack in packs:
        city = str(pack.get("city", "")).strip()
        coords = _center_coords(pack)
        if city and coords and city.lower() in lowered:
            zone = {"number": 0, "name": city + " center", "city": city, "coords": coords, "tier": "Tier-2"}
            place = zone_place(pack, zone)
            place["source"] = "city center"
            return place
    return None


def suggest_places(text, packs, limit=3):
    """Closest zone or city names for a typed place that did not match. Returns [(label, place)]."""
    from difflib import SequenceMatcher
    q = str(text or "").strip().lower()
    if not q:
        return []
    scored = []
    for pack in packs:
        label_base = pack_label(pack)
        entries = [(str(zone.get("name", "")), zone, str(zone.get("city") or "")) for zone in pack.get("zones") or []]
        city = str(pack.get("city", "")).strip()
        if city and not any(city.lower() == name.lower() for name, _, _ in entries):
            center = _center_coords(pack)
            if center:
                entries.append((city, {"number": 0, "name": city + " center", "city": city, "coords": center, "tier": "Tier-2"}, ""))
        for name, zone, zone_city in entries:
            if not name:
                continue
            low = name.lower()
            ratio = SequenceMatcher(None, q, low).ratio()
            if low.startswith(q) or (len(q) >= 3 and q in low):
                ratio = max(ratio, 0.8)
            if zone_city and (q == zone_city.lower() or (len(q) >= 3 and q in zone_city.lower())):
                ratio = max(ratio, 0.85)
            if ratio >= 0.6:
                scored.append((ratio, name, pack, zone))
    scored.sort(key=lambda item: (-item[0], item[1]))
    out, seen = [], set()
    for _ratio, name, pack, zone in scored:
        key = (name.lower(), str(pack.get("slug") or pack_iso(pack)))
        if key in seen:
            continue
        seen.add(key)
        place = zone_place(pack, zone)
        place["name"] = name
        out.append(("%s | %s" % (name, label_base), place))
        if len(out) >= limit:
            break
    return out


def area_place(pack, name, coords=None, radius_km=5, city=""):
    """A custom area inside a country pack. Uses pack or nearby zone coords when none are given."""
    clean = str(name or "").strip()
    if not clean:
        return None
    coord_text = str(coords or "").strip()
    if coord_text and not parse_coords(coord_text):
        return None
    if not coord_text:
        for zone in pack.get("zones") or []:
            if clean.lower() in str(zone.get("name", "")).lower() or clean.lower() in str(zone.get("city", "")).lower():
                coord_text = str(zone.get("coords") or "")
                break
    if not coord_text:
        coord_text = _center_coords(pack)
    if not coord_text:
        return None
    city_name = str(city or pack.get("city") or "").strip()
    zone = {"number": 0, "name": clean, "city": city_name, "coords": coord_text, "tier": "Custom"}
    place = zone_place(pack, zone)
    place["name"] = clean
    place["coords"] = coord_text
    place["source"] = "custom area"
    place["radius_km"] = radius_km
    return place


def custom_entry(name, lat, lng, iso, radius_km=5, city=""):
    """A place built from explicit user coordinates."""
    coords = coords_text(lat, lng, zoom_for_radius(radius_km))
    zone = {"number": 0, "name": name, "city": city, "coords": coords, "tier": "Tier-1"}
    return {"name": name, "coords": coords, "market": MARKET_FALLBACK, "zone": zone, "city": city,
            "tier": "Tier-1", "country": "", "country_code": "", "iso": str(iso or "").upper(),
            "radius_km": radius_km, "source": "user coordinates"}
