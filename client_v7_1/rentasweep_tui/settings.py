"""Configuration, account file and secret handling.

Resolution order is always: flag, environment, config file, default.
A paired device keeps its own signing secret in the 0600 account file.
The shared HMAC secret stays as an optional fallback for older setups.
"""

import json
import os
import secrets
import stat
import tempfile
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_API_URL = "https://rentasweep.re-edge.workers.dev"
PLACEHOLDER_SECRETS = {"change-me", "placeholder", "secret", "your_hmac_secret"}
URL_ENV_ORDER = ("RENTASWEEP_API_URL", "RENTAGONE_API_URL")
SECRET_ENV_ORDER = ("RENTASWEEP_HMAC_SECRET", "RENTAGONE_HMAC_SECRET")
DEFAULT_ACCOUNT_NAME = "rentagone_account.json"
DEFAULT_CONFIG_NAME = "serp_config.json"
DEFAULT_CONFIG = {
    "min_rating": 3.8,
    "min_reviews": 3,
    "page_limit": 20,
    "pages_per_query": 3,
    "target_quota": 25,
}


def utc_stamp():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def read_json(path):
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def atomic_write_json(path, data, mode=0o600):
    """Temp file, flush, fsync, rename. The file ends up with the given mode."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(data, handle, indent=2, ensure_ascii=False)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        try:
            os.chmod(tmp, mode)
        except OSError:
            pass
        os.replace(tmp, str(path))
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def config_path(env=None, cwd=None, script_dir=None):
    env = os.environ if env is None else env
    if env.get("RENTASWEEP_CONFIG"):
        return Path(env["RENTASWEEP_CONFIG"]).expanduser()
    cwd = Path(cwd or os.getcwd())
    for base in (cwd, Path(script_dir)) if script_dir else (cwd,):
        candidate = base / DEFAULT_CONFIG_NAME
        if candidate.exists():
            return candidate
    return cwd / DEFAULT_CONFIG_NAME


def load_config(path):
    merged = dict(DEFAULT_CONFIG)
    merged.update(read_json(path))
    return merged


def account_path(flag=None, env=None, config=None, cwd=None):
    env = os.environ if env is None else env
    config = config or {}
    for value in (flag, env.get("RENTASWEEP_ACCOUNT_FILE"), config.get("account_file")):
        if value:
            return Path(str(value)).expanduser()
    return Path(cwd or os.getcwd()) / DEFAULT_ACCOUNT_NAME


def valid_url(value):
    text = str(value or "").strip().rstrip("/")
    return text if text.startswith(("http://", "https://")) and len(text) > 8 else ""


def resolve_base_url(flag=None, env=None, config=None, account=None):
    env = os.environ if env is None else env
    candidates = [flag] + [env.get(name) for name in URL_ENV_ORDER]
    candidates.append((config or {}).get("backend_url"))
    candidates.append((account or {}).get("backend_url"))
    for value in candidates:
        if value:
            url = valid_url(value)
            if url:
                return url
            raise ValueError("API URL must start with http:// or https://")
    return DEFAULT_API_URL


def clean_secret(value):
    text = str(value or "").strip()
    if not text or text.lower() in PLACEHOLDER_SECRETS:
        return ""
    return text


def resolve_secret(flag=None, env=None, config=None):
    env = os.environ if env is None else env
    for value in [flag] + [env.get(n) for n in SECRET_ENV_ORDER] + [(config or {}).get("session_hmac_secret")]:
        text = clean_secret(value)
        if text:
            return text
    return ""


def load_account(path):
    """Return the account dict, or None when the file is missing, broken or has no plan."""
    data = read_json(path)
    if not data or not data.get("plan") or data.get("active") is False:
        return None
    return data


def save_account(path, email, plan, device_id, device_token, backend_url, device_secret=""):
    data = {
        "email": email,
        "plan": plan,
        "device_id": device_id,
        "device_token": device_token,
        "device_secret": device_secret,
        "backend_url": backend_url,
        "active": True,
        "source": "device_auth",
        "updated_at": utc_stamp(),
    }
    atomic_write_json(path, data, 0o600)
    return data


def account_secret(account):
    """The per-device signing secret issued at pairing, or an empty string."""
    return clean_secret((account or {}).get("device_secret"))


def new_device_id():
    return secrets.token_hex(16)


def ensure_device_id(cfg_path, account=None):
    """Stable per install id. Stored in the config file so logout does not change it."""
    existing = read_json(cfg_path)
    for value in (existing.get("device_id"), (account or {}).get("device_id")):
        if value and len(str(value)) == 32:
            return str(value)
    device_id = new_device_id()
    existing["device_id"] = device_id
    existing.setdefault("schema_version", 8)
    atomic_write_json(cfg_path, existing, 0o600)
    return device_id


def save_secret_to_config(cfg_path, secret):
    existing = read_json(cfg_path)
    existing["session_hmac_secret"] = secret
    existing.setdefault("schema_version", 8)
    atomic_write_json(cfg_path, existing, 0o600)


def file_mode_ok(path):
    """True when the file is 0600. Windows has no such mode, so it reports None."""
    if os.name == "nt":
        return None
    try:
        return stat.S_IMODE(os.stat(path).st_mode) == 0o600
    except OSError:
        return False
