"""Two-level taxonomy: Macro Website Models and Niches, plus noise filters.

Models describe the website architecture and offer tier. Niches describe the
search vertical. Keeping them apart lets one model serve many niches and keeps
Google Sheet tabs consistent, for example: model 1: niche: aesthetic
"""

MODELS = {
    "aura-medical-flagship": {
        "name": "Model 1: Medical & Clinical",
        "short": "Model 1",
        "number": "1",
        "offer": "Aura Medical Flagship",
        "niches": {
            "aesthetic": {
                "label": "Aesthetic & Skin",
                "queries": ["dermatologist", "skin care clinic", "laser clinic", "aesthetic clinic"],
            },
            "dental": {
                "label": "Dental",
                "queries": ["dental clinic", "orthodontist", "dental implant center"],
            },
            "ivf": {
                "label": "Fertility & IVF",
                "queries": ["fertility clinic", "IVF center"],
            },
            "hair_transplant": {
                "label": "Hair Transplant",
                "queries": ["hair transplant clinic"],
            },
            "physio": {
                "label": "Physiotherapy",
                "queries": ["physiotherapy center"],
            },
        },
    },
    "obsidian-arch-flagship": {
        "name": "Model 2: Turnkey Design-Build",
        "short": "Model 2",
        "number": "2",
        "offer": "Obsidian Arch Flagship",
        "niches": {
            "residential_interior": {
                "label": "Residential Interior",
                "queries": ["interior design firm", "luxury residential interior designer"],
            },
            "corporate_fitout": {
                "label": "Corporate Fitout",
                "queries": ["commercial office interior design", "corporate fitout contractor"],
            },
            "modular_kitchen": {
                "label": "Modular Kitchen",
                "queries": ["modular kitchen studio", "bespoke cabinetry"],
            },
        },
    },
    "statutory-ledger-flagship": {
        "name": "Model 3: Statutory & Ledger",
        "short": "Model 3",
        "number": "3",
        "offer": "Statutory Ledger Flagship",
        "niches": {
            "rmg_garments": {
                "label": "RMG & Garments",
                "queries": ["garments buying house", "apparel manufacturer"],
            },
            "law_chamber": {
                "label": "Law Chamber",
                "queries": ["law firm", "corporate advocate chamber"],
            },
        },
    },
    "jv-land-portal": {
        "name": "Model 4: JV Land Portal",
        "short": "Model 4",
        "number": "4",
        "offer": "JV Land Portal",
        "niches": {
            "real_estate_jv": {
                "label": "Real Estate & JV Land",
                "queries": ["real estate developer", "land development company"],
            },
        },
    },
}

# Legacy slugs and pre-v3 labels resolve to the current model records.
MODEL_ALIASES = {
    "real-estate-jv": "jv-land-portal",
    "legacy": "aura-medical-flagship",
    "model 1": "aura-medical-flagship",
    "model 2": "obsidian-arch-flagship",
    "model 3": "statutory-ledger-flagship",
    "model 4": "jv-land-portal",
}

NEGATIVE_KEYWORDS = [
    "hospital",
    "diagnostic",
    "pharmacy",
    "medical college",
    "parlour",
    "parlor",
    "salon",
]

POSITIVE_OVERRIDES = [
    "aesthetic",
    "laser",
    "dermatology",
    "dental",
    "implant",
    "ortho",
    "ivf",
    "fertility",
    "physio",
]


def resolve_model(model_slug):
    """Return the canonical model slug for a slug, alias or 'model N' label."""
    if not model_slug:
        return None
    text = str(model_slug).strip()
    if text in MODELS:
        return text
    low = text.lower()
    if low in MODEL_ALIASES:
        return MODEL_ALIASES[low]
    for slug, model in MODELS.items():
        if low == model["name"].lower() or low == model["short"].lower():
            return slug
    return None


def model_slugs():
    return list(MODELS.keys())


def get_model(model_slug):
    return MODELS.get(resolve_model(model_slug))


def model_name(model_slug):
    model = get_model(model_slug)
    return model["name"] if model else str(model_slug)


def model_number(model_slug):
    text = str(model_slug or "").strip().lower()
    if text.startswith("model "):
        tail = text.split("model ", 1)[1].strip()
        if tail[:1].isdigit():
            return tail.split(":")[0].strip()
    model = get_model(model_slug)
    if model and model.get("number"):
        return str(model["number"])
    return text.split("-")[-1]


def get_niche(model_slug, niche_slug):
    model = get_model(model_slug)
    if not model:
        return None
    return model["niches"].get(str(niche_slug).strip())


def niche_label(model_slug, niche_slug):
    niche = get_niche(model_slug, niche_slug)
    if niche:
        return niche["label"]
    return str(niche_slug).replace("_", " ").title()


def tab_name(model_slug, niche_slug, custom_model=None, custom_niche=None):
    """Google Sheet tab name, for example: model 1: niche: aesthetic"""
    if custom_model or custom_niche:
        left = str(custom_model or model_number(model_slug)).strip().lower()
        if left.startswith("model "):
            left = left.split("model ", 1)[1].strip()
        right = str(custom_niche or niche_slug).strip().lower()
        return "model " + left + ": niche: " + right
    return "model " + model_number(model_slug) + ": niche: " + str(niche_slug).lower()


def csv_name(model_slug, niche_slug, custom_model=None, custom_niche=None):
    """Sanitized CSV filename, for example: model_1_niche_aesthetic.csv"""
    if custom_model or custom_niche:
        left = safe_token(custom_model or model_number(model_slug))
        right = safe_token(custom_niche or niche_slug)
        return "model_" + left + "_niche_" + right + ".csv"
    return "model_" + model_number(model_slug) + "_niche_" + safe_token(niche_slug) + ".csv"


def safe_token(text):
    cleaned = []
    for char in str(text).strip().lower():
        if char.isalnum():
            cleaned.append(char)
        elif char in (" ", "-", "_", "/", "&"):
            cleaned.append("_")
    token = "".join(cleaned).strip("_")
    while "__" in token:
        token = token.replace("__", "_")
    return token or "custom"


def niche_queries(model_slug, niche_slug):
    niche = get_niche(model_slug, niche_slug)
    if not niche:
        return []
    return list(niche["queries"])


def all_pairs(model_slug=None):
    """Yield (model_slug, niche_slug) pairs, optionally filtered to one model."""
    canonical = resolve_model(model_slug) if model_slug else None
    models = [canonical] if canonical else list(MODELS.keys())
    for slug in models:
        model = MODELS.get(slug)
        if not model:
            continue
        for niche in model["niches"]:
            yield slug, niche


def is_noise(title):
    """Reject hospitals, labs, pharmacies, beauty parlors unless niche qualified."""
    low = (title or "").lower()
    if any(word in low for word in POSITIVE_OVERRIDES):
        return False
    return any(word in low for word in NEGATIVE_KEYWORDS)


def parse_niche_choice(model_slug, value):
    """Resolve a 1-based niche index or slug to a niche slug."""
    canonical = resolve_model(model_slug)
    if not canonical:
        return None
    niches = list(MODELS[canonical]["niches"].keys())
    value = str(value).strip()
    if value.isdigit():
        index = int(value)
        if 1 <= index <= len(niches):
            return niches[index - 1]
    if value in niches:
        return value
    return None
