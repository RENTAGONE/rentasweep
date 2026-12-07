"""Metro Manila, Philippines market: pre-wired for Stage 2 expansion."""

MARKET = {
    "slug": "manila_ph",
    "name": "Metro Manila, Philippines",
    "city": "Metro Manila",
    "region": "National Capital Region",
    "country": "Philippines",
    "country_code": "+63",
    "currency": "PHP",
    "timezone": "Asia/Manila",
    "center": "14.5995,120.9842",
    "maps_zoom": "11z",
    "organic_suffix": "Metro Manila",
    "language": "en",
}

POCKETS = [
    {
        "number": 1,
        "name": "Makati CBD",
        "coords": "@14.5547,121.0244,15z",
        "tier": "Tier-1",
    },
    {
        "number": 2,
        "name": "BGC Taguig",
        "coords": "@14.5176,121.0509,15z",
        "tier": "Tier-1",
    },
    {
        "number": 3,
        "name": "Ortigas Center",
        "coords": "@14.5861,121.0610,15z",
        "tier": "Tier-1",
    },
    {
        "number": 4,
        "name": "Quezon City North",
        "coords": "@14.6760,121.0437,14.5z",
        "tier": "Tier-1",
    },
    {
        "number": 5,
        "name": "Alabang Muntinlupa",
        "coords": "@14.4184,121.0408,14.5z",
        "tier": "Tier-1",
    },
    {
        "number": 6,
        "name": "Manila Ermita & Malate",
        "coords": "@14.5764,120.9836,15z",
        "tier": "Tier-2",
    },
    {
        "number": 7,
        "name": "Pasig & Kapitolyo",
        "coords": "@14.5764,121.0851,15z",
        "tier": "Tier-2",
    },
    {
        "number": 8,
        "name": "Paranaque & Las Pinas",
        "coords": "@14.4793,121.0198,14.5z",
        "tier": "Tier-2",
    },
]

LANDLINE_PREFIXES = ("02",)


def pockets():
    return [dict(item) for item in POCKETS]


def tier1_pockets():
    return [dict(item) for item in POCKETS if item["tier"] == "Tier-1"]


def select_pockets(numbers):
    wanted = {int(number) for number in numbers}
    return [dict(item) for item in POCKETS if item["number"] in wanted]


def find_mobile(digits):
    """Scan a digit blob for the first PH mobile window starting with 9."""
    for index in range(0, max(0, len(digits) - 9)):
        window = digits[index : index + 10]
        if window[0] == "9":
            return window, index
    return "", -1


def normalize_phone(raw):
    """Return a dict with ok, phone, wa_number and reason for a PH mobile number."""
    result = {"ok": False, "phone": "", "wa_number": "", "reason": ""}
    text = str(raw or "").strip()
    if not text:
        result["reason"] = "no phone listed"
        return result

    digits = "".join(ch for ch in text if ch.isdigit())
    if not digits:
        result["reason"] = "no digits in phone"
        return result

    local, _ = find_mobile(digits)
    if not local:
        bare = digits[4:] if digits.startswith("0063") else digits[2:] if digits.startswith("63") else digits
        if bare.startswith("02") or digits.startswith("02"):
            result["reason"] = "landline number rejected"
        else:
            result["reason"] = "not a 10-digit PH mobile starting with 9"
        return result

    result["ok"] = True
    result["phone"] = "+63 " + local[0:3] + "-" + local[3:6] + "-" + local[6:10]
    result["wa_number"] = "63" + local
    result["reason"] = "valid mobile"
    return result


def wa_link(wa_number):
    return "https://wa.me/" + str(wa_number) if wa_number else ""
