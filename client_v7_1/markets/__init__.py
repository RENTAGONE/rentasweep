"""Country pack registry with strict geo-lock, phone validation and address guards.

Packs are data driven: the bundled ``country_packs.json`` holds 20 markets and
400 zones. An external pack file with the same schema can override or extend the
bundled data at runtime. Lookup order:

1. ``markets/country_packs.json`` (bundled)
2. ``markets/country_packs.local.json`` (optional local override)
3. ``country_packs.json`` in the working folder (optional override)

Only pure Python modules are required. No web server, no ports.
"""

import json
import os
import re
import sys

# PyInstaller onefile builds unpack bundled data under sys._MEIPASS. In a
# source checkout the same lookup uses the markets folder beside this file.
_PACK_DIR = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
PACK_FILE = os.path.join(_PACK_DIR, "country_packs.json")
LOCAL_PACK_FILE = os.path.join(_PACK_DIR, "country_packs.local.json")
EXTERNAL_PACK_FILE = "country_packs.json"

DEFAULT_MARKET = "dhaka_bd"

_RUNTIME_PACKS = {}


def bundle_root():
    """Return the folder that holds markets and country packs for this run."""
    return getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))

# Country calling code to phone rule. National significant number (NSN) excludes
# the country code and the national trunk zero.
PHONE_SLUG_ALIASES = {
    "dhaka_bd": "bd",
    "ph_manila": "ph",
    "uk_gb": "uk",
    "us_general": "us",
    "ca_general": "ca",
    "au_general": "au",
    "ae_dubai": "ae",
    "sa_riyadh": "sa",
    "sg_singapore": "sg",
    "de_germany": "de",
    "nl_netherlands": "nl",
    "ie_ireland": "ie",
    "nz_newzealand": "nz",
    "ch_switzerland": "ch",
    "fr_france": "fr",
    "es_spain": "es",
    "it_italy": "it",
    "za_southafrica": "za",
    "my_malaysia": "my",
    "qa_qatar": "qa",
}

# v7.1 mobile detection. A national significant number is treated as a mobile
# only when the pattern for that country proves it. US and CA cannot be proven
# from the digits alone because of number portability, so they return "unknown"
# and the lead is routed to tel: instead of a guessed WhatsApp link.
MOBILE_NSN = {
    "bd": r"^1[3-9]\d{8}$",
    "ph": r"^9\d{9}$",
    "uk": r"^7\d{9}$",
    "au": r"^4\d{8}$",
    "ae": r"^5\d{8}$",
    "sa": r"^5\d{8}$",
    "sg": r"^[89]\d{7}$",
    "de": r"^1[5-7]\d{8,9}$",
    "nl": r"^6\d{8}$",
    "ie": r"^8[5-9]\d{7}$",
    "nz": r"^2\d{7,9}$",
    "ch": r"^7[5-9]\d{7}$",
    "fr": r"^[67]\d{8}$",
    "es": r"^[67]\d{8}$",
    "it": r"^3\d{8,9}$",
    "za": r"^[67]\d{8}$",
    "my": r"^1\d{8,9}$",
    "qa": r"^[3567]\d{7}$",
}

MOBILE_UNDETERMINED = ("us", "ca")


def is_mobile_nsn(nsn, slug=""):
    """Return True, False, or None (unknown) for a national significant number."""
    slug = PHONE_SLUG_ALIASES.get(str(slug or ""), str(slug or ""))
    if slug in MOBILE_UNDETERMINED:
        return None
    pattern = MOBILE_NSN.get(slug)
    if not pattern:
        return None
    return bool(re.match(pattern, str(nsn or "")))


PHONE_RULES = {
    "bd": {"cc": "880", "pattern": r"^1[3-9]\d{8}$", "lengths": (10,), "kind": "mobile"},
    "ph": {"cc": "63", "pattern": r"^9\d{9}$", "lengths": (10,), "kind": "mobile"},
    "uk": {"cc": "44", "pattern": r"^[1-8]\d{9}$", "lengths": (10,), "kind": "mixed"},
    "us": {"cc": "1", "pattern": r"^[2-9]\d{2}[2-9]\d{6}$", "lengths": (10,), "kind": "mixed"},
    "ca": {"cc": "1", "pattern": r"^[2-9]\d{2}[2-9]\d{6}$", "lengths": (10,), "kind": "mixed"},
    "au": {"cc": "61", "pattern": r"^(?:4\d{8}|[2378]\d{8})$", "lengths": (9,), "kind": "mixed"},
    "ae": {"cc": "971", "pattern": r"^(?:5\d{8}|[2-9]\d{7,8})$", "lengths": (8, 9), "kind": "mixed"},
    "sa": {"cc": "966", "pattern": r"^(?:5\d{8}|1\d{8})$", "lengths": (9,), "kind": "mixed"},
    "sg": {"cc": "65", "pattern": r"^[3689]\d{7}$", "lengths": (8,), "kind": "mixed"},
    "de": {"cc": "49", "pattern": r"^[1-9]\d{5,10}$", "lengths": (6, 7, 8, 9, 10, 11), "kind": "mixed"},
    "nl": {"cc": "31", "pattern": r"^[1-9]\d{8}$", "lengths": (9,), "kind": "mixed"},
    "ie": {"cc": "353", "pattern": r"^[1-9]\d{7,8}$", "lengths": (8, 9), "kind": "mixed"},
    "nz": {"cc": "64", "pattern": r"^(?:2\d{7,9}|[3-9]\d{7,8})$", "lengths": (8, 9, 10), "kind": "mixed"},
    "ch": {"cc": "41", "pattern": r"^[2-9]\d{8}$", "lengths": (9,), "kind": "mixed"},
    "fr": {"cc": "33", "pattern": r"^[1-9]\d{8}$", "lengths": (9,), "kind": "mixed"},
    "es": {"cc": "34", "pattern": r"^[6-9]\d{8}$", "lengths": (9,), "kind": "mixed"},
    "it": {"cc": "39", "pattern": r"^(?:3\d{8,9}|[1-9]\d{8,9})$", "lengths": (9, 10), "kind": "mixed"},
    "za": {"cc": "27", "pattern": r"^[1-8]\d{8}$", "lengths": (9,), "kind": "mixed"},
    "my": {"cc": "60", "pattern": r"^(?:1\d{8,9}|[3-9]\d{7,8})$", "lengths": (9, 10), "kind": "mixed"},
    "qa": {"cc": "974", "pattern": r"^[3-7]\d{7}$", "lengths": (8,), "kind": "mixed"},
}

COUNTRY_CODES = {
    "+1": "us", "+7": "ru", "+20": "eg", "+27": "za", "+30": "gr", "+31": "nl",
    "+32": "be", "+33": "fr", "+34": "es", "+36": "hu", "+39": "it", "+40": "ro",
    "+41": "ch", "+43": "at", "+44": "uk", "+45": "dk", "+46": "se", "+47": "no",
    "+48": "pl", "+49": "de", "+51": "pe", "+52": "mx", "+54": "ar", "+55": "br",
    "+56": "cl", "+57": "co", "+60": "my", "+61": "au", "+62": "id", "+63": "ph",
    "+64": "nz", "+65": "sg", "+66": "th", "+81": "jp", "+82": "kr", "+84": "vn",
    "+86": "cn", "+90": "tr", "+91": "in", "+92": "pk", "+94": "lk", "+95": "mm",
    "+971": "ae", "+966": "sa", "+880": "bd", "+977": "np", "+974": "qa",
}

FOREIGN_COUNTRY_MARKERS = {
    "india": "+91",
    "pakistan": "+92",
    "nepal": "+977",
    "sri lanka": "+94",
    "bangladesh": "+880",
    "united states": "+1",
    "usa": "+1",
    "canada": "+1",
    "united kingdom": "+44",
    "england": "+44",
    "scotland": "+44",
    "wales": "+44",
    "australia": "+61",
    "philippines": "+63",
    "singapore": "+65",
    "germany": "+49",
    "netherlands": "+31",
    "ireland": "+353",
    "saudi arabia": "+966",
    "united arab emirates": "+971",
    "uae": "+971",
    "qatar": "+974",
    "kuwait": "+965",
    "oman": "+968",
    "bahrain": "+973",
    "malaysia": "+60",
    "indonesia": "+62",
    "china": "+86",
    "japan": "+81",
    "new zealand": "+64",
    "switzerland": "+41",
    "france": "+33",
    "spain": "+34",
    "italy": "+39",
    "south africa": "+27",
    "malaysia": "+60",
    "qatar": "+974",
}

GENERIC_ZONE_WORDS = {
    "city", "centre", "center", "downtown", "south", "north", "east", "west",
    "central", "upper", "lower", "new", "old", "the", "and", "road", "street",
    "market", "park", "bay", "hill", "hills", "point", "area", "district",
    "quarter", "square", "mile", "village", "heights", "gardens", "beach",
}

BENGALI_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")


def _load_pack_data(path):
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return []
    if isinstance(data, dict):
        packs = data.get("packs") or data.get("markets") or []
    elif isinstance(data, list):
        packs = data
    else:
        packs = []
    return [pack for pack in packs if isinstance(pack, dict) and pack.get("slug")]


def install_runtime_packs(packs):
    """Install server session packs in RAM only. Never write them to disk."""
    global _RUNTIME_PACKS
    clean = {}
    for pack in packs or []:
        if not isinstance(pack, dict) or not pack.get("slug"):
            continue
        slug = str(pack.get("slug")).strip()
        clean[slug] = dict(pack)
    _RUNTIME_PACKS = clean
    _CACHE["key"] = None
    _CACHE["markets"] = {}
    return len(clean)


def runtime_packs():
    return dict(_RUNTIME_PACKS)


def clear_runtime_packs():
    return install_runtime_packs({})


def _merged_packs():
    merged = {}
    order = []
    seen_files = set()
    for slug, pack in _RUNTIME_PACKS.items():
        merged[slug] = pack
        order.append(slug)
    for path in (PACK_FILE, LOCAL_PACK_FILE, os.path.join(os.getcwd(), EXTERNAL_PACK_FILE)):
        resolved = os.path.abspath(path)
        if resolved in seen_files or not os.path.exists(resolved):
            continue
        seen_files.add(resolved)
        for pack in _load_pack_data(resolved):
            slug = str(pack.get("slug")).strip()
            if slug not in merged:
                order.append(slug)
            merged[slug] = pack
    return [merged[slug] for slug in order]


def _coerce_zone(raw, number, defaults=None):
    defaults = defaults or {}
    if isinstance(raw, str):
        raw = {"name": raw.strip()}
    if not isinstance(raw, dict):
        return None
    name = str(raw.get("name") or "").strip()
    if not name:
        return None
    return {
        "number": int(raw.get("number") or number),
        "name": name,
        "city": str(raw.get("city") or "").strip(),
        "coords": str(raw.get("coords") or "").strip(),
        "tier": str(raw.get("tier") or "Tier-2").strip() or "Tier-2",
        "parent_market": str(raw.get("parent_market") or defaults.get("parent_market") or "").strip(),
        "district_type": str(raw.get("district_type") or defaults.get("district_type") or "district").strip(),
        "coverage_priority": int(raw.get("coverage_priority") or defaults.get("coverage_priority") or 50),
        "search_radius_km": float(raw.get("search_radius_km") or defaults.get("search_radius_km") or 2.0),
        "overlap_group": str(raw.get("overlap_group") or defaults.get("overlap_group") or "").strip(),
        "market_opportunity": float(raw.get("market_opportunity") or defaults.get("market_opportunity") or 0.6),
        "website_opportunity": float(raw.get("website_opportunity") or defaults.get("website_opportunity") or 0.5),
        "expansion_ready": bool(raw.get("expansion_ready", defaults.get("expansion_ready", True))),
        "website_opportunity_yield": float(raw.get("website_opportunity_yield") or 0.0),
    }


class Market:
    """One country pack with zones, phone rules and geo validation."""

    def __init__(self, data):
        slug = str(data.get("slug") or DEFAULT_MARKET).strip()
        self.MARKET = {
            "slug": slug,
            "name": str(data.get("name") or slug).strip(),
            "gl": str(data.get("gl") or slug[:2]).strip().lower(),
            "city": str(data.get("city") or "").strip(),
            "region": str(data.get("region") or "").strip(),
            "country": str(data.get("country") or "").strip(),
            "country_code": str(data.get("country_code") or "").strip(),
            "currency": str(data.get("currency") or "").strip(),
            "timezone": str(data.get("timezone") or "").strip(),
            "center": str(data.get("center") or "").strip(),
            "maps_zoom": str(data.get("maps_zoom") or "11z").strip(),
            "organic_suffix": str(data.get("organic_suffix") or data.get("city") or "").strip(),
            "language": str(data.get("language") or "en").strip(),
            "parent_market": str(data.get("parent_market") or data.get("country") or "").strip(),
            "district_type": str(data.get("district_type") or "market").strip(),
            "coverage_priority": int(data.get("coverage_priority") or 1),
            "search_radius_km": float(data.get("search_radius_km") or 5.0),
            "overlap_group": str(data.get("overlap_group") or slug).strip(),
            "market_opportunity": float(data.get("market_opportunity") or 0.65),
            "website_opportunity": float(data.get("website_opportunity") or 0.6),
            "expansion_ready": bool(data.get("expansion_ready", True)),
        }
        self.PHONE = PHONE_RULES.get(PHONE_SLUG_ALIASES.get(slug, slug)) or self._fallback_phone_rule()
        raw_zones = data.get("zones") or data.get("pockets") or []
        self.POCKETS = [
            zone
            for index, raw in enumerate(raw_zones, start=1)
            for zone in [_coerce_zone(raw, index, self.MARKET)]
            if zone
        ]

    def _fallback_phone_rule(self):
        cc = re.sub(r"\D", "", str(self.MARKET.get("country_code") or ""))
        return {"cc": cc, "pattern": r"^\d{6,12}$", "lengths": tuple(range(6, 13)), "kind": "mixed"}

    # ---- zones -----------------------------------------------------
    def pockets(self):
        return [dict(item) for item in self.POCKETS]

    def pockets_for_city(self, city):
        target = str(city or "").strip().lower()
        return [dict(item) for item in self.POCKETS if str(item.get("city") or "").lower() == target]

    def tier1_pockets(self):
        return [dict(item) for item in self.POCKETS if str(item["tier"]).lower().startswith("tier-1")]

    def top_tier1_pockets(self, count=3):
        ranked = sorted(
            self.tier1_pockets(),
            key=lambda item: (int(item.get("coverage_priority") or 50), -int(item.get("number") or 0)),
        )
        return ranked[: max(1, int(count))]

    def select_pockets(self, numbers):
        wanted = {int(number) for number in numbers}
        return [dict(item) for item in self.POCKETS if item["number"] in wanted]

    def zone_by_name(self, name):
        target = str(name or "").strip().lower()
        for zone in self.POCKETS:
            if zone["name"].lower() == target:
                return dict(zone)
        return None

    def cities(self):
        cities = []
        for zone in self.POCKETS:
            city = str(zone.get("city") or "").strip()
            if city and city.lower() not in [item.lower() for item in cities]:
                cities.append(city)
        return cities or [self.MARKET["city"]]

    # ---- phone validation -----------------------------------------
    def _country_codes(self):
        codes = {self.PHONE["cc"]}
        for code, slug in COUNTRY_CODES.items():
            if slug == self.MARKET["slug"]:
                codes.add(code.lstrip("+"))
        return codes

    def phone_country_ok(self, raw):
        """Reject explicit foreign calling codes before any normalization."""
        text = str(raw or "").strip()
        if not text:
            return True, ""
        lower = text.lower()
        if lower.startswith("+") or lower.startswith("00"):
            digits = re.sub(r"\D", "", text)
            if lower.startswith("00"):
                digits = digits[2:]
            for code in sorted(COUNTRY_CODES, key=len, reverse=True):
                bare = code.lstrip("+")
                if digits.startswith(bare):
                    if bare not in self._country_codes():
                        return False, "foreign phone country code " + code
                    return True, ""
        return True, ""

    def normalize_phone(self, raw):
        """Return ok, phone, wa_number and reason for the active country."""
        result = {"ok": False, "phone": "", "wa_number": "", "reason": ""}
        text = str(raw or "").strip()
        if self.MARKET["slug"] == "dhaka_bd":
            text = text.translate(BENGALI_DIGITS)
        if not text:
            result["reason"] = "no phone listed"
            return result

        country_ok, country_reason = self.phone_country_ok(text)
        if not country_ok:
            result["reason"] = country_reason
            return result

        digits = re.sub(r"\D", "", text)
        if not digits:
            result["reason"] = "no digits in phone"
            return result

        cc = self.PHONE["cc"]
        explicit_intl = text.startswith("+") or text.startswith("00")
        if text.startswith("00"):
            digits = digits[2:]
        if explicit_intl:
            if digits.startswith(cc):
                nsn = digits[len(cc):]
            else:
                result["reason"] = "phone does not carry " + self.MARKET["country_code"]
                return result
        else:
            nsn = digits
            if nsn.startswith("0"):
                nsn = nsn[1:]
            elif nsn.startswith(cc) and len(nsn) > max(self.PHONE["lengths"]):
                nsn = nsn[len(cc):]
            if nsn.startswith("0"):
                nsn = nsn[1:]

        nsn = nsn.lstrip("0")
        if len(nsn) not in self.PHONE["lengths"] or not re.match(self.PHONE["pattern"], nsn):
            result["reason"] = "not a valid " + self.MARKET["country"] + " number for this zone"
            return result

        result["ok"] = True
        result["phone"] = self.format_phone(nsn)
        slug = PHONE_SLUG_ALIASES.get(self.MARKET["slug"], self.MARKET["slug"])
        mobile = is_mobile_nsn(nsn, slug)
        result["is_mobile"] = mobile
        # WhatsApp only works on a mobile line. Landlines get a tel: route.
        result["wa_number"] = (cc + nsn) if mobile else ""
        result["tel_number"] = cc + nsn
        result["reason"] = "valid number" if mobile is not False else "valid landline"
        return result

    def format_phone(self, nsn):
        slug = PHONE_SLUG_ALIASES.get(self.MARKET["slug"], self.MARKET["slug"])
        if slug == "bd":
            return "+880 " + nsn[0:4] + "-" + nsn[4:10]
        if slug == "ph":
            return "+63 " + nsn[0:3] + "-" + nsn[3:6] + "-" + nsn[6:10]
        if slug in ("us", "ca"):
            return "+1 (" + nsn[0:3] + ") " + nsn[3:6] + "-" + nsn[6:10]
        if slug == "uk":
            if nsn.startswith("7"):
                return "+44 " + nsn[0:4] + " " + nsn[4:10]
            if nsn.startswith("20"):
                return "+44 20 " + nsn[2:6] + " " + nsn[6:10]
            return "+44 " + nsn[0:4] + " " + nsn[4:10]
        if slug == "au":
            if nsn.startswith("4"):
                return "+61 " + nsn[0:3] + " " + nsn[3:6] + " " + nsn[6:9]
            return "+61 " + nsn[0:1] + " " + nsn[1:5] + " " + nsn[5:9]
        if slug == "ae":
            return "+971 " + nsn[0:2] + " " + nsn[2:5] + " " + nsn[5:9]
        if slug == "sa":
            return "+966 " + nsn[0:2] + " " + nsn[2:5] + " " + nsn[5:9]
        if slug == "sg":
            return "+65 " + nsn[0:4] + " " + nsn[4:8]
        if slug == "nl":
            return "+31 " + nsn[0:1] + " " + nsn[1:5] + " " + nsn[5:9]
        if slug == "ie":
            return "+353 " + nsn[0:2] + " " + nsn[2:5] + " " + nsn[5:9]
        if slug == "nz":
            return "+64 " + nsn[0:2] + " " + nsn[2:5] + " " + nsn[5:]
        if slug == "ch":
            return "+41 " + nsn[0:2] + " " + nsn[2:5] + " " + nsn[5:9]
        if slug == "fr":
            return "+33 " + nsn[0:1] + " " + nsn[1:3] + " " + nsn[3:6] + " " + nsn[6:9]
        if slug == "es":
            return "+34 " + nsn[0:3] + " " + nsn[3:6] + " " + nsn[6:9]
        if slug == "it":
            return "+39 " + nsn[0:3] + " " + nsn[3:6] + " " + nsn[6:]
        if slug == "za":
            return "+27 " + nsn[0:2] + " " + nsn[2:5] + " " + nsn[5:9]
        if slug == "my":
            return "+60 " + nsn[0:2] + " " + nsn[2:5] + " " + nsn[5:]
        if slug == "qa":
            return "+974 " + nsn[0:4] + " " + nsn[4:8]
        return self.MARKET["country_code"] + " " + nsn

    def wa_link(self, wa_number):
        return "https://wa.me/" + str(wa_number) if wa_number else ""

    # ---- address geo-lock -----------------------------------------
    def address_country_ok(self, address):
        text = str(address or "").strip().lower()
        if not text:
            return True, ""
        target_country = self.MARKET["country"].lower()
        target_cc = self.MARKET["country_code"]
        for marker, code in FOREIGN_COUNTRY_MARKERS.items():
            if marker == target_country:
                continue
            if re.search(r"\b" + re.escape(marker) + r"\b", text):
                if code != target_cc:
                    return False, "foreign address country: " + marker
        return True, ""

    def _locality_tokens(self):
        tokens = set()
        tokens.add(self.MARKET["city"].lower())
        tokens.add(self.MARKET["country"].lower())
        tokens.add(self.MARKET["region"].lower())
        for city in self.cities():
            tokens.add(str(city).lower())
        for zone in self.POCKETS:
            for word in re.split(r"[^a-z0-9]+", zone["name"].lower()):
                if len(word) >= 4 and word not in GENERIC_ZONE_WORDS:
                    tokens.add(word)
        tokens.discard("")
        return tokens

    def address_local_ok(self, address, zone_name=""):
        text = str(address or "").strip().lower()
        if not text:
            return True, ""
        if zone_name:
            for word in re.split(r"[^a-z0-9]+", str(zone_name).lower()):
                if len(word) >= 4 and word not in GENERIC_ZONE_WORDS and word in text:
                    return True, ""
        for token in self._locality_tokens():
            if token and token in text:
                return True, ""
        return False, "address has no " + self.MARKET["city"] + " or " + self.MARKET["country"] + " keyword"

    def validate_place(self, place, zone_name=""):
        """Full geo guard: phone country code then address locality, before normalization."""
        phone_ok, phone_reason = self.phone_country_ok(place.get("phone"))
        if not phone_ok:
            return {"ok": False, "reason": phone_reason}
        country_ok, country_reason = self.address_country_ok(place.get("address"))
        if not country_ok:
            return {"ok": False, "reason": country_reason}
        local_ok, local_reason = self.address_local_ok(place.get("address"), zone_name)
        if not local_ok:
            return {"ok": False, "reason": local_reason}
        return {"ok": True, "reason": "geo locked"}


_CACHE = {"key": None, "markets": {}}


def _build_markets():
    packs = _merged_packs()
    cache_key = tuple((pack.get("slug"), len(pack.get("zones") or [])) for pack in packs)
    if _CACHE["key"] == cache_key and _CACHE["markets"]:
        return _CACHE["markets"]
    markets = {}
    for pack in packs:
        market = Market(pack)
        markets[market.MARKET["slug"]] = market
    if not markets:
        markets[DEFAULT_MARKET] = Market(
            {
                "slug": DEFAULT_MARKET,
                "name": "Dhaka, Bangladesh",
                "gl": "bd",
                "city": "Dhaka",
                "country": "Bangladesh",
                "country_code": "+880",
                "center": "",
                "zones": [],
            }
        )
    _CACHE["key"] = cache_key
    _CACHE["markets"] = markets
    return markets


def all_markets():
    return dict(_build_markets())


def get_market(slug):
    markets = _build_markets()
    return markets.get(str(slug or "").strip()) or markets.get(DEFAULT_MARKET) or next(iter(markets.values()))


def market_choices():
    return [(slug, market.MARKET["name"]) for slug, market in _build_markets().items()]


def reload_markets():
    _CACHE["key"] = None
    _CACHE["markets"] = {}
    return all_markets()
