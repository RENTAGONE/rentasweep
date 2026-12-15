"""Configuration loader and backward-compatible migrator for the RENTAGONE engine.

Reads the legacy ``serp_config.json`` created by the old web build and keeps every
useful value: API keys, webhook URLs, thresholds and Discord settings. Unknown
legacy keys are preserved so no operator data is lost. Unsupported legacy
messaging keys are dropped.
"""

import json
import os
import shutil
import time

DEFAULT_SHEET_WEBHOOK = ""

# Brand name shared by the cloud Worker and the CLI. Set APP_BRAND_NAME in the
# environment (or the Worker vars) to rebrand without touching code.
BRAND_NAME = (os.environ.get("APP_BRAND_NAME") or "RentaSweep").strip() or "RentaSweep"

CONFIG_FILE = "serp_config.json"
SEEN_FILE = "seen_places.json"
LEGACY_LEADS_FILE = "all_locked_leads.json"

DEFAULTS = {
    "market": "dhaka_bd",
    "min_rating": 3.8,
    "min_reviews": 3,
    "page_limit": 20,
    "pages_per_query": 3,
    "target_quota": 25,
    "max_credits_per_sweep": 0,
    "pages_min_results": 15,
    "mode": "hybrid",
    "scan_depth": "standard",
    "account_file": "rentagone_account.json",
    "backend_url": "",
    "checkout_url": "",
    "session_hmac_secret": "",
    "billing_config": {},
    "device_id": "",
    "trial_days": 7,
    "trial_leads": 25,
    "trial_sweeps_per_day": 2,
    "owner_master_key": "",
    "last_export_client": "",
    "serper_keys": [],
    "serpapi_keys": [],
    "dead_keys": [],
    "discord_webhook": "",
    "discord_enabled": False,
    "sheet_webhook": DEFAULT_SHEET_WEBHOOK,
    "sheet_enabled": False,
    "target_sheet_url": "",
    "crm_webhook": "",
    "gemini_key": "",
    "groq_key": "",
    "white_label_name": "",
    "latest_version": "7.1.2",
    "update_notice": "",
    "outreach_pitches": {},
    "cron_interval_hours": 24,
    "cron_max_zones": 3,
    "request_timeout": 20,
    "site_timeout": 6,
    "request_delay": 0.5,
    "discord_min_interval": 1.0,
    "sniff_parked": True,
    "resume_sweeps": True,
    "log_max_bytes": 2000000,
    "backup_keep": 5,
    "schema_version": 8,
}

ENGINE_MODES = ("api", "hybrid", "free")
SCAN_DEPTHS = ("standard", "deep_scroll", "saturation_blitz")

KEY_FIELDS = (
    "serper_keys",
    "serpapi_keys",
    "serper_api_keys",
    "serpapi_api_keys",
    "serper",
    "serpapi",
    "keys",
    "api_keys",
    "search_keys",
    "key_pool",
)

SCALAR_ALIASES = {
    "min_rating": ("min_rating", "rating_floor", "minRating"),
    "min_reviews": ("min_reviews", "review_floor", "minReviews"),
    "page_limit": ("page_limit", "limit", "result_limit"),
    "discord_webhook": ("discord_webhook", "discord_url", "discord"),
    "discord_enabled": ("discord_enabled", "discord_on"),
    "sheet_webhook": ("sheet_webhook", "sheet_url", "apps_script_url", "google_sheet_webhook"),
    "target_sheet_url": ("target_sheet_url", "master_sheet_url"),
    "crm_webhook": ("crm_webhook", "crm_url", "automation_webhook"),
    "gemini_key": ("gemini_key", "byok_gemini"),
    "groq_key": ("groq_key", "byok_groq"),
    "sheet_enabled": ("sheet_enabled", "sheet_on", "sync_enabled"),
    "market": ("market", "market_slug"),
    "mode": ("mode", "engine_mode"),
    "pages_per_query": ("pages_per_query", "pages", "max_pages"),
    "target_quota": ("target_quota", "quota", "lead_quota"),
    "max_credits_per_sweep": ("max_credits_per_sweep", "credit_cap", "max_credits"),
    "scan_depth": ("scan_depth", "depth", "grid"),
    "backend_url": ("backend_url", "backend", "relay_url"),
    "checkout_url": ("checkout_url", "checkout", "payment_link"),
}

LEGACY_DROP_MARKERS = ("legacy_broadcast", "legacy_channel")


class Config(dict):
    """Small dict wrapper with atomic persistence."""

    def __init__(self, data=None, path=None):
        super().__init__(data or {})
        self.path = path or CONFIG_FILE

    def get(self, key, default=None):
        return super().get(key, default)

    def set(self, key, value):
        self[key] = value
        self.save()

    def save(self, path=None):
        target = path or self.path
        atomic_write_json(target, dict(self))
        try:
            os.chmod(target, 0o600)
        except OSError:
            pass
        return target


def classify_key(key):
    """Return 'serpapi', 'serper' or None based on key length."""
    key = (key or "").strip()
    if len(key) >= 55:
        return "serpapi"
    if 25 <= len(key) < 55:
        return "serper"
    return None


def split_keys(raw):
    """Split a bulk paste on whitespace, commas or newlines."""
    if raw is None:
        return []
    if isinstance(raw, (list, tuple, set)):
        chunks = []
        for item in raw:
            if isinstance(item, str):
                chunks.extend(item.replace(",", " ").replace("\n", " ").split())
        return [c.strip() for c in chunks if c.strip()]
    return [c for c in str(raw).replace(",", " ").replace("\n", " ").split() if c.strip()]


def _keys_from(raw, field):
    value = raw.get(field)
    keys = []
    if isinstance(value, dict):
        value = list(value.values())
    for key in split_keys(value):
        keys.append(key)
    return keys


def _is_legacy_messaging_field(name):
    low = str(name).lower()
    return any(marker in low for marker in LEGACY_DROP_MARKERS)


def _backup_corrupt(path):
    if os.path.exists(path):
        stamp = time.strftime("%Y%m%d_%H%M%S")
        try:
            shutil.copy2(path, path + ".corrupt." + stamp)
        except OSError:
            pass


def load_raw(path=CONFIG_FILE):
    if not os.path.exists(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (ValueError, OSError):
        _backup_corrupt(path)
        return {}
    return data if isinstance(data, dict) else {}


def build_config(path=CONFIG_FILE):
    raw = load_raw(path)
    cfg = Config(dict(DEFAULTS), path=path)
    legacy_extra = {}

    for name, value in raw.items():
        if _is_legacy_messaging_field(name):
            continue
        if name in KEY_FIELDS:
            continue
        matched = False
        for target, aliases in SCALAR_ALIASES.items():
            if name in aliases:
                cfg[target] = value
                matched = True
                break
        if not matched and name in DEFAULTS:
            cfg[name] = value
            matched = True
        if not matched:
            legacy_extra[name] = value

    if legacy_extra:
        cfg["legacy_extra"] = legacy_extra

    detected = {"serper": [], "serpapi": []}
    for field in KEY_FIELDS:
        for key in _keys_from(raw, field):
            kind = classify_key(key)
            if kind:
                detected[kind].append(key)

    existing = {"serper": cfg.get("serper_keys") or [], "serpapi": cfg.get("serpapi_keys") or []}
    for kind in ("serper", "serpapi"):
        seen = []
        for key in list(existing[kind]) + detected[kind]:
            if key not in seen:
                seen.append(key)
        cfg[kind + "_keys"] = seen

    dead = raw.get("dead_keys") or []
    if isinstance(dead, dict):
        dead = list(dead.keys())
    cfg["dead_keys"] = split_keys(dead)

    for numeric in ("min_rating", "min_reviews"):
        try:
            cfg[numeric] = float(cfg[numeric]) if numeric == "min_rating" else int(cfg[numeric])
        except (TypeError, ValueError):
            cfg[numeric] = DEFAULTS[numeric]

    try:
        cfg["page_limit"] = int(cfg.get("page_limit") or DEFAULTS["page_limit"])
    except (TypeError, ValueError):
        cfg["page_limit"] = DEFAULTS["page_limit"]

    for field, low, high in (
        ("pages_per_query", 1, 5),
        ("target_quota", 0, 10000),
        ("max_credits_per_sweep", 0, 1000000),
        ("pages_min_results", 1, 100),
        ("trial_days", 1, 365),
        ("trial_leads", 1, 100000),
        ("trial_sweeps_per_day", 1, 100),
    ):
        try:
            cfg[field] = max(low, min(high, int(cfg.get(field) if cfg.get(field) is not None else DEFAULTS[field])))
        except (TypeError, ValueError):
            cfg[field] = DEFAULTS[field]

    mode = str(cfg.get("mode") or "hybrid").strip().lower()
    cfg["mode"] = mode if mode in ENGINE_MODES else "hybrid"

    depth = str(cfg.get("scan_depth") or "standard").strip().lower()
    cfg["scan_depth"] = depth if depth in SCAN_DEPTHS else "standard"

    cfg["schema_version"] = 8

    if str(cfg.get("discord_webhook") or "").strip() in ("saved webhook is hidden", "None"):
        cfg["discord_webhook"] = ""
    return cfg


def load_config(path=CONFIG_FILE, save=True):
    cfg = build_config(path)
    if save:
        cfg.save(path)
    return cfg


def mask_secret(value):
    value = (value or "").strip()
    if not value:
        return "not set"
    if len(value) <= 12:
        return value[:3] + "..." + value[-2:]
    return value[:24] + "..." + value[-6:]


def atomic_write_text(path, text, encoding="utf-8"):
    """Write temp -> flush -> fsync -> os.replace so Android kills never corrupt data."""
    folder = os.path.dirname(os.path.abspath(path)) or "."
    os.makedirs(folder, exist_ok=True)
    tmp = os.path.join(folder, ".tmp_" + os.path.basename(path))
    with open(tmp, "w", encoding=encoding) as fh:
        fh.write(text)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)
    try:
        dir_fd = os.open(folder, os.O_RDONLY)
        try:
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)
    except OSError:
        pass
    return path


def atomic_write_json(path, data):
    return atomic_write_text(path, json.dumps(data, indent=2, ensure_ascii=False) + "\n")


def load_seen_places(path=SEEN_FILE):
    """Return a set of place keys from the legacy seen_places.json file."""
    if not os.path.exists(path):
        return set()
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (ValueError, OSError):
        return set()
    seen = set()

    def absorb(item):
        if isinstance(item, str) and item.strip():
            seen.add(item.strip())
        elif isinstance(item, dict):
            pid = item.get("place_id") or item.get("id")
            if pid:
                seen.add(str(pid))

    if isinstance(data, dict):
        for key, value in data.items():
            if key in ("seen", "places", "ids") and isinstance(value, list):
                for item in value:
                    absorb(item)
                continue
            if len(str(key)) > 3:
                seen.add(str(key))
            if isinstance(value, str) and len(value) > 5:
                seen.add(value)
            else:
                absorb(value)
    elif isinstance(data, list):
        for item in data:
            absorb(item)
    return seen


def load_legacy_leads(path=LEGACY_LEADS_FILE):
    """Return a list of lead dicts from the legacy all_locked_leads.json file."""
    if not os.path.exists(path):
        return []
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (ValueError, OSError):
        return []
    if isinstance(data, dict):
        for name in ("leads", "locked", "items", "data"):
            if isinstance(data.get(name), list):
                data = data[name]
                break
        else:
            data = [value for value in data.values() if isinstance(value, dict)]
    if not isinstance(data, list):
        return []
    return [item for item in data if isinstance(item, dict)]
