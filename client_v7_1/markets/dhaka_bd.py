"""Dhaka, Bangladesh market: 12 coordinate pockets and BD mobile validation."""

MARKET = {
    "slug": "dhaka_bd",
    "name": "Dhaka, Bangladesh",
    "city": "Dhaka",
    "region": "Dhaka Division",
    "country": "Bangladesh",
    "country_code": "+880",
    "currency": "BDT",
    "timezone": "Asia/Dhaka",
    "center": "23.8103,90.4125",
    "maps_zoom": "12z",
    "organic_suffix": "Dhaka",
    "language": "en",
}

POCKETS = [
    {
        "number": 1,
        "name": "Banani & Gulshan-2",
        "coords": "@23.7937,90.4075,14.8z",
        "tier": "Tier-1",
    },
    {
        "number": 2,
        "name": "Gulshan-1 & Niketon",
        "coords": "@23.7806,90.4160,15z",
        "tier": "Tier-1",
    },
    {
        "number": 3,
        "name": "Baridhara & Bashundhara R/A",
        "coords": "@23.8140,90.4320,14.5z",
        "tier": "Tier-1",
    },
    {
        "number": 4,
        "name": "Dhanmondi South (Rd 1-8)",
        "coords": "@23.7410,90.3760,15.2z",
        "tier": "Tier-1",
    },
    {
        "number": 5,
        "name": "Dhanmondi North & Satmasjid Rd",
        "coords": "@23.7495,90.3725,15z",
        "tier": "Tier-1",
    },
    {
        "number": 6,
        "name": "Panthapath, Green Rd & Kalabagan",
        "coords": "@23.7516,90.3850,15.2z",
        "tier": "Tier-2",
    },
    {
        "number": 7,
        "name": "Uttara South (Sec 1-7)",
        "coords": "@23.8645,90.3985,14.8z",
        "tier": "Tier-1",
    },
    {
        "number": 8,
        "name": "Uttara North (Sec 9-14)",
        "coords": "@23.8745,90.3925,14.8z",
        "tier": "Tier-1",
    },
    {
        "number": 9,
        "name": "Mirpur-10, 11 & Mirpur DOHS",
        "coords": "@23.8150,90.3675,14.5z",
        "tier": "Tier-2",
    },
    {
        "number": 10,
        "name": "Mohammadpur & Lalmatia",
        "coords": "@23.7625,90.3645,15z",
        "tier": "Tier-2",
    },
    {
        "number": 11,
        "name": "Banasree, Rampura & Aftabnagar",
        "coords": "@23.7630,90.4260,14.8z",
        "tier": "Tier-2",
    },
    {
        "number": 12,
        "name": "Moghbazar, Bailey Rd & Shantinagar",
        "coords": "@23.7460,90.4080,14.8z",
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


BENGALI_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")


def find_mobile(digits):
    """Scan a digit blob for the first valid BD mobile window.

    Listings often contain a landline, a hotline and a mobile in one cell, so
    scanning beats trusting the first digits. Country code prefixes are skipped
    naturally because the window starts at the mobile 1.
    """
    for index in range(0, max(0, len(digits) - 9)):
        window = digits[index : index + 10]
        if window[0] == "1" and window[1] in "3456789":
            return window, index
    return "", -1


def normalize_phone(raw):
    """Return a dict with ok, phone, wa_number and reason for a BD mobile number."""
    result = {"ok": False, "phone": "", "wa_number": "", "reason": ""}
    text = str(raw or "").strip().translate(BENGALI_DIGITS)
    if not text:
        result["reason"] = "no phone listed"
        return result

    digits = "".join(ch for ch in text if ch.isdigit())
    if not digits:
        result["reason"] = "no digits in phone"
        return result

    local, _ = find_mobile(digits)
    if not local:
        bare = digits[5:] if digits.startswith("00880") else digits[3:] if digits.startswith("880") else digits
        if bare.startswith("02") or digits.startswith("02"):
            result["reason"] = "landline number rejected"
        else:
            result["reason"] = "not a 10-digit BD mobile starting with 1"
        return result

    result["ok"] = True
    result["phone"] = "+880 " + local[0:4] + "-" + local[4:10]
    result["wa_number"] = "880" + local
    result["reason"] = "valid mobile"
    return result


def wa_link(wa_number):
    return "https://wa.me/" + str(wa_number) if wa_number else ""
