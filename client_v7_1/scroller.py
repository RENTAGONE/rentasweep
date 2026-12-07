"""Scroll-around micro-grid scanner.

Three scan depths turn one zone pin into a small set of Google Maps pins:

standard:         center pin only
deep_scroll:      5 point compass grid (center, NE, NW, SE, SW)
saturation_blitz: 9 point 3x3 bounding box grid

Pins are plain coordinate strings so providers can pass them straight through.
Place ids are deduplicated across every pin before website verification.
"""

import re
import unicodedata

SCAN_DEPTHS = ("standard", "deep_scroll", "saturation_blitz")

DEPTH_LABELS = {
    "standard": "Standard (center pin)",
    "deep_scroll": "Deep Scroll (5-point compass grid)",
    "saturation_blitz": "Saturation Blitz (9-point grid)",
}

DEPTH_MIN_PLAN = {
    "standard": "TRIAL_7D",
    "deep_scroll": "STARTER",
    "saturation_blitz": "PRO_MONTHLY",
}

# Approximate pin offsets in degrees. Around 0.008 degrees is roughly 800 m to
# 900 m north and south, which is one dense commercial block in most cities.
DEEP_OFFSET = 0.008
BLITZ_OFFSET = 0.012

COORD_RE = re.compile(r"(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)")


def parse_coords(coords):
    """Return (lat, lng, zoom) from '@23.79,90.40,15z' or '23.79,90.40'."""
    text = str(coords or "").strip()
    match = COORD_RE.search(text)
    if not match:
        return None, None, ""
    zoom_match = re.search(r"(\d+(?:\.\d+)?)z", text)
    return float(match.group(1)), float(match.group(2)), (zoom_match.group(1) + "z" if zoom_match else "")


def format_coords(lat, lng, zoom=""):
    return "@" + ("%.6f" % lat) + "," + ("%.6f" % lng) + "," + (zoom or "15z")


def build_pins(coords, depth="standard"):
    """Return a list of {label, coords} pins for the requested depth."""
    depth = str(depth or "standard").strip().lower()
    if depth not in SCAN_DEPTHS:
        depth = "standard"
    lat, lng, zoom = parse_coords(coords)
    if lat is None:
        return [{"label": "Center", "coords": str(coords or "")}]

    if depth == "standard":
        return [{"label": "Center", "coords": format_coords(lat, lng, zoom)}]

    if depth == "deep_scroll":
        delta = DEEP_OFFSET
        offsets = [
            ("Center", 0.0, 0.0),
            ("NE", delta, delta),
            ("NW", delta, -delta),
            ("SE", -delta, delta),
            ("SW", -delta, -delta),
        ]
    else:
        delta = BLITZ_OFFSET
        offsets = []
        for row, lat_step in enumerate((delta, 0.0, -delta)):
            for col, lng_step in enumerate((-delta, 0.0, delta)):
                labels = [["NW", "N", "NE"], ["W", "Center", "E"], ["SW", "S", "SE"]]
                offsets.append((labels[row][col], lat_step, lng_step))

    pins = []
    for label, lat_step, lng_step in offsets:
        pins.append(
            {
                "label": label,
                "coords": format_coords(lat + lat_step, lng + lng_step, zoom),
            }
        )
    return pins


def dedupe_places(places):
    """Deduplicate a place list by place_id, falling back to name and address."""
    unique = []
    seen = set()
    for place in places or []:
        place_id = str(place.get("place_id") or "").strip()
        if place_id:
            key = "pid:" + place_id
        else:
            key = "name:" + str(place.get("name") or "").strip().lower() + "|" + str(
                place.get("address") or ""
            ).strip().lower()
        if key in seen:
            continue
        seen.add(key)
        unique.append(place)
    return unique


def pin_count(depth):
    return {"standard": 1, "deep_scroll": 5, "saturation_blitz": 9}.get(str(depth), 1)


def normalize_text(value):
    text = unicodedata.normalize("NFKD", str(value or ""))
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def normalized_phone(value):
    return "".join(ch for ch in str(value or "") if ch.isdigit())[-10:]


def street_prefix(address):
    text = normalize_text(address)
    words = [word for word in text.split() if word not in ("floor", "suite", "shop", "house")]
    if words and words[0].isdigit():
        words = words[1:]
    return " ".join(words[:2])


def dedupe_overlap(places, overlap_group=""):
    """3-signal dedupe: place_id, phone, then name plus street prefix.

    Signals only collapse places inside the same overlap_group so two adjacent
    districts can keep genuinely different branches of the same brand.
    """
    unique = []
    seen = set()
    for place in places or []:
        if not isinstance(place, dict):
            continue
        group = str(place.get("overlap_group") or overlap_group or "").strip().lower()
        place_id = str(place.get("place_id") or "").strip()
        phone = normalized_phone(place.get("phone"))
        name_street = normalize_text(place.get("name")) + "|" + street_prefix(place.get("address"))
        keys = []
        if place_id:
            keys.append("pid:" + group + ":" + place_id)
        if phone:
            keys.append("phone:" + group + ":" + phone)
        if name_street.strip("|"):
            keys.append("name:" + group + ":" + name_street)
        if any(key in seen for key in keys):
            continue
        for key in keys:
            seen.add(key)
        unique.append(place)
    return unique
