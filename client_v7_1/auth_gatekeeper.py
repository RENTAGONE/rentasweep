"""Automatic 7-day trial, plan flags, license activation and remote account safety.

The client provisions TRIAL_7D locally on first run and mirrors the registration
to the owner backend when a backend URL is configured. The backend can ban an
account (active false), extend a trial, upgrade a plan or send feature flags.

Trial limits: 7 days, 25 locked leads, 2 sweeps per day, one Tier-1 zone,
hybrid mode, 3 pages, CSV and Google Sheet export. Hitting any paid feature or
limit opens the local paywall. The paywall never contacts the owner.
"""

import datetime
import hashlib
import hmac
import json
import os
import platform
import secrets
import sys
import threading
import time
from urllib.parse import quote_plus

import requests

try:
    from config import atomic_write_json
except Exception:  # pragma: no cover - config always ships beside this module
    atomic_write_json = None

TRIAL_DAYS = 7
TRIAL_LEADS = 25
TRIAL_SWEEPS = 2

TRIAL_PLAN = "TRIAL_7D"
STARTER = "STARTER"
PRO = "PRO_MONTHLY"
AGENCY = "AGENCY"
AGENCY_LEGACY = "AGENCY_ALL"
VIP = "VIP_GIFT"
OWNER = "OWNER"

PLAN_ORDER = (TRIAL_PLAN, STARTER, PRO, AGENCY, VIP, OWNER)

SESSION_MEMORY = {
    "unlocked_packs": {},
    "session": None,
    "device_id": "",
    "nonces": set(),
    "last_error": "",
    "billing": None,
    "source": "",
    "latest_version": "",
    "update_notice": "",
}

PLACEHOLDER_SECRETS = (
    "",
    "change-me",
    "changeme",
    "placeholder",
    "secret",
    "hmac_secret",
    "your-secret",
    "your_hmac_secret",
    "hmac-secret",
    "replace-me",
    "replace_me",
    "none",
    "null",
)

PLAN_NAMES = {
    TRIAL_PLAN: "7-DAY TRIAL",
    STARTER: "STARTER",
    PRO: "PRO MONTHLY",
    AGENCY: "AGENCY ALL-COUNTRIES",
    AGENCY_LEGACY: "AGENCY ALL-COUNTRIES",
    VIP: "VIP GIFT",
    OWNER: "OWNER MASTER",
}

PLAN_PRICES = {
    STARTER: "$19/mo",
    PRO: "$39/mo",
    AGENCY: "$79/mo",
    VIP: "Gift access",
    OWNER: "Owner access",
}

FEATURE_LABELS = {
    "multi_zone": "Multi-Zone Batching",
    "deep_scroll": "5-Point Micro-Grid Scroll",
    "saturation_blitz": "9-Point Saturation Grid",
    "multi_country": "Multi-Country Switcher",
    "discord_cards": "Discord URL Cards",
    "custom_place": "Dynamic Custom Place",
    "recheck_skipped": "Recheck Skipped Clinics",
    "unlimited_sweeps": "Unlimited Sweeps",
    "api_mode": "API Waterfall Mode",
    "free_mode": "100 Percent Free Mode",
    "hybrid_mode": "Hybrid Mode",
    "google_sheets": "Google Sheets Sync",
    "csv_export": "CSV Export",
    "node2_wave": "Node 2 Wave Exporter",
    "crm": "Full CRM",
    "track_c": "Track C Off-Maps Discovery",
    "fact_sheets": "Raw factual fact sheet export",
    "html_report": "HTML Leak Report Card",
    "xlsx_export": "Native XLSX Export",
    "white_label": "White-Label Agency Mode",
    "cron_auto": "Scheduled Hands-Free Sweeps",
}

BASE_FEATURES = {"hybrid_mode", "google_sheets", "csv_export"}
STARTER_FEATURES = BASE_FEATURES | {
    "multi_zone",
    "api_mode",
    "free_mode",
    "recheck_skipped",
    "track_c",
    "html_report",
    "xlsx_export",
}
PRO_FEATURES = STARTER_FEATURES | {
    "deep_scroll",
    "discord_cards",
    "unlimited_sweeps",
    "crm",
    "fact_sheets",
    "cron_auto",
}
AGENCY_FEATURES = PRO_FEATURES | {
    "saturation_blitz",
    "multi_country",
    "custom_place",
    "node2_wave",
    "white_label",
}
ALL_FEATURES = AGENCY_FEATURES | set(FEATURE_LABELS)

PLAN_FEATURES = {
    TRIAL_PLAN: set(BASE_FEATURES),
    STARTER: set(STARTER_FEATURES),
    PRO: set(PRO_FEATURES),
    AGENCY: set(AGENCY_FEATURES),
    AGENCY_LEGACY: set(AGENCY_FEATURES),
    VIP: set(PRO_FEATURES),
    OWNER: set(ALL_FEATURES),
}

NO_OWNER_PING = "paywall is local only"


def _now():
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)


def _iso(moment):
    return moment.isoformat()


def _parse_iso(value):
    text = str(value or "").strip()
    if not text:
        return None
    try:
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        parsed = datetime.datetime.fromisoformat(text)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=datetime.timezone.utc)
        return parsed
    except ValueError:
        return None


def account_path(config=None):
    name = "rentagone_account.json"
    if config is not None:
        name = str(config.get("account_file") or name)
    return name


def load_account(config=None):
    path = account_path(config)
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or not data.get("plan"):
        return None
    return data


def save_account(account, config=None):
    path = account_path(config)
    payload = dict(account)
    payload["updated_at"] = _iso(_now())
    if atomic_write_json is not None:
        atomic_write_json(path, payload)
    else:
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=2)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return path


def login(config=None, ui=None):
    """Device-code auth flow: start, display code, poll until approved."""
    config = config or {}
    url = str(config.get("backend_url") or "").strip().rstrip("/")
    if not url:
        if ui:
            ui.say("Set the backend URL first (Settings or Quick Setup).", "red")
        return None
    device = device_id()
    os_info = platform.system() + " " + platform.machine()
    start_payload = {"device_id": device, "os_info": os_info}
    try:
        response = requests.post(url + "/api/auth/device/start", json=start_payload, timeout=10)
        data = response.json() if response.ok else {}
    except Exception as err:
        if ui:
            ui.say("Device start failed: " + str(err), "red")
        return None
    if not data.get("ok"):
        if ui:
            ui.say("Device start rejected: " + str(data.get("error") or data.get("message") or "unknown"), "red")
        return None
    user_code = data.get("user_code")
    device_code = data.get("device_code")
    approval_url = url + "/device?code=" + str(user_code)
    if ui:
        ui.banner("Device approval required")
        ui.say("Code: " + str(user_code), "bold")
        ui.say("Open: " + approval_url)
        ui.say("Approve in your browser, then this CLI will continue.")
    else:
        print("Code: " + str(user_code))
        print("Open: " + approval_url)
    # Poll
    deadline = time.time() + 15 * 60
    while time.time() < deadline:
        time.sleep(3)
        try:
            poll_resp = requests.post(url + "/api/auth/device/poll", json={"device_code": device_code}, timeout=10)
            poll_data = poll_resp.json() if poll_resp.ok else {}
        except Exception:
            continue
        status = poll_data.get("status")
        if status == "pending":
            continue
        if status == "approved":
            account = {
                "email": str(poll_data.get("email") or "").strip(),
                "plan": str(poll_data.get("plan") or "FREE").strip(),
                "device_id": device,
                "device_token": str(poll_data.get("device_token") or "").strip(),
                "backend_url": url,
                "active": True,
                "source": "device_auth",
            }
            config["backend_url"] = url
            config["device_id"] = device
            config.save() if hasattr(config, "save") else None
            save_account(account, config)
            if ui:
                ui.say("Approved. Logged in as " + account["email"] + " (" + account["plan"] + ").", "green")
            return account
        # error
        if ui:
            ui.say("Poll failed: " + str(poll_data.get("message") or poll_data.get("error") or "unknown"), "red")
        return None
    if ui:
        ui.say("Device approval timed out.", "red")
    return None


def register(email, name, market, config=None, backfill_days=0, today=None):
    """Create a local trial account. No manual approval is required."""
    now = today or _now()
    days = int(config.get("trial_days") if config is not None else TRIAL_DAYS) or TRIAL_DAYS
    days = max(1, days)
    start = now - datetime.timedelta(days=max(0, int(backfill_days or 0)))
    account = {
        "version": 7,
        "email": str(email or "").strip(),
        "referral_code": "RG" + hashlib.sha256((str(email or "") + _iso(now)).encode("utf-8")).hexdigest()[:8].upper(),
        "name": str(name or "").strip() or "Operator",
        "country": str(market or "dhaka_bd").strip(),
        "plan": TRIAL_PLAN,
        "active": True,
        "trial_started": _iso(start),
        "trial_ends": _iso(start + datetime.timedelta(days=days)),
        "license_key": "",
        "feature_flags": {},
        "sweeps": {"date": now.date().isoformat(), "count": 0},
        "source": "local trial",
        "referred_by": str((config or {}).get("referred_by") or "").strip().upper(),
        "device_id": device_id(),
        "bound_devices": [device_id()],
        "created_at": _iso(now),
        "updated_at": _iso(now),
    }
    save_account(account, config)
    return account


def is_trial(account):
    return bool(account) and str(account.get("plan")) == TRIAL_PLAN


def plan_name(account):
    if not account:
        return "NO PLAN"
    return PLAN_NAMES.get(str(account.get("plan")), str(account.get("plan")))


def plan_features(account):
    if not account:
        return set()
    plan = str(account.get("plan") or TRIAL_PLAN)
    features = set(PLAN_FEATURES.get(plan, BASE_FEATURES))
    overrides = account.get("feature_flags") or {}
    if isinstance(overrides, dict):
        for name, value in overrides.items():
            if value:
                features.add(str(name))
            else:
                features.discard(str(name))
    return features


def feature_allowed(account, feature):
    if not account or not account.get("active", True):
        return False
    return str(feature) in plan_features(account)


def feature_reason(feature):
    return "Pro Feature: " + FEATURE_LABELS.get(str(feature), str(feature).replace("_", " ").title())


def gate_feature(account, feature):
    """Return (allowed, reason). The reason is paywall ready."""
    if not account or not account.get("active", True):
        return False, "Account Suspended: Contact support"
    if feature_allowed(account, feature):
        return True, ""
    return False, feature_reason(feature)


def days_left(account, today=None):
    if not account:
        return 0
    ends = _parse_iso(account.get("trial_ends"))
    if ends is None:
        return 0
    now = today or _now()
    seconds = (ends - now).total_seconds()
    if seconds <= 0:
        return 0
    return int((seconds + 86399) // 86400)


def sweeps_today(account, today=None):
    if not account:
        return 0
    now = today or _now()
    stamp = now.date().isoformat()
    sweeps = account.get("sweeps") or {}
    if str(sweeps.get("date") or "") != stamp:
        return 0
    try:
        return int(sweeps.get("count") or 0)
    except (TypeError, ValueError):
        return 0


def record_sweep(account, config=None, today=None):
    now = today or _now()
    stamp = now.date().isoformat()
    sweeps = dict(account.get("sweeps") or {})
    if str(sweeps.get("date") or "") != stamp:
        sweeps = {"date": stamp, "count": 0}
    sweeps["count"] = int(sweeps.get("count") or 0) + 1
    account["sweeps"] = sweeps
    account["updated_at"] = _iso(now)
    save_account(account, config)
    return sweeps["count"]


def trial_limits(config=None):
    if config is None:
        return TRIAL_DAYS, TRIAL_LEADS, TRIAL_SWEEPS
    return (
        int(config.get("trial_days") or TRIAL_DAYS),
        int(config.get("trial_leads") or TRIAL_LEADS),
        int(config.get("trial_sweeps_per_day") or TRIAL_SWEEPS),
    )


def trial_status(account, locked_leads, config=None, today=None):
    """Return {allowed, reason, days_left, leads, limit, sweeps, sweeps_limit}."""
    _days, lead_limit, sweep_limit = trial_limits(config)
    now = today or _now()
    status = {
        "allowed": True,
        "reason": "",
        "days_left": days_left(account, now),
        "leads": int(locked_leads or 0),
        "limit": lead_limit,
        "sweeps": sweeps_today(account, now),
        "sweeps_limit": sweep_limit,
    }
    if not account:
        status["allowed"] = False
        status["reason"] = "No Account: Register A Trial"
        return status
    if not account.get("active", True):
        status["allowed"] = False
        status["reason"] = "Account Suspended: Contact support"
        return status
    if not is_trial(account):
        status["allowed"] = True
        status["days_left"] = 0
        status["leads"] = 999999
        status["limit"] = 999999
        status["sweeps_limit"] = 999999
        return status
    if status["days_left"] <= 0:
        status["allowed"] = False
        status["reason"] = "Trial Expired: 7-Day Window Ended"
        return status
    if status["leads"] >= lead_limit:
        status["allowed"] = False
        status["reason"] = (
            "Trial Limit Reached: " + str(status["leads"]) + "/" + str(lead_limit) + " Leads Locked"
        )
        return status
    if status["sweeps"] >= sweep_limit:
        status["allowed"] = False
        status["reason"] = "Trial Sweep Limit: " + str(sweep_limit) + " Sweeps Per Day"
        return status
    return status


def plan_badge(account, locked_leads, config=None):
    name = plan_name(account)
    if not account:
        return "Plan: NO ACCOUNT"
    if is_trial(account):
        _days, lead_limit, _sweeps = trial_limits(config)
        return (
            "Plan: " + name + " [" + str(int(locked_leads or 0)) + "/" + str(lead_limit)
            + " Leads | " + str(days_left(account)) + "d Left]"
        )
    return "Plan: " + name


def _license_plan(key, config=None):
    text = str(key or "").strip().upper()
    if not text.startswith("RG-"):
        return None
    owner_key = str((config or {}).get("owner_master_key") or "").strip()
    if owner_key and str(key).strip() == owner_key:
        return OWNER
    if "OWNER" in text:
        return OWNER
    if "AGENCY" in text or "ALLCOUNTRIES" in text:
        return AGENCY
    if "VIP" in text:
        return VIP
    if "PRO" in text:
        return PRO
    if "STARTER" in text:
        return STARTER
    return None


def activate_license(key, config=None, account=None):
    """Unlock a plan locally from a license key. Returns (ok, plan, message)."""
    plan = _license_plan(key, config)
    if not plan:
        return False, "", "That key is not a RENTAGONE license. Check the key and try again."
    account = account or load_account(config) or register("", "Operator", "dhaka_bd", config)
    account["plan"] = plan
    account["license_key"] = str(key).strip()
    account["active"] = True
    account["activated_at"] = _iso(_now())
    save_account(account, config)
    _post_backend_async(config, {"action": "activate", "email": account.get("email"), "license_key": account["license_key"]})
    return True, plan, "Unlocked " + plan_name(account) + "."


def apply_remote_account(account, remote):
    """Apply owner backend fields: active, plan, trial_ends, feature_flags."""
    if not isinstance(remote, dict):
        return account
    changed = False
    if "active" in remote:
        account["active"] = bool(remote.get("active"))
        changed = True
    plan = str(remote.get("plan") or "").strip().upper()
    if plan in PLAN_NAMES:
        account["plan"] = plan
        changed = True
    if remote.get("trial_ends"):
        account["trial_ends"] = str(remote.get("trial_ends"))
        changed = True
    if remote.get("trial_started"):
        account["trial_started"] = str(remote.get("trial_started"))
        changed = True
    flags = remote.get("feature_flags")
    if isinstance(flags, dict):
        account["feature_flags"] = {str(k): bool(v) for k, v in flags.items()}
        changed = True
    if remote.get("note"):
        account["remote_note"] = str(remote.get("note"))
    if changed:
        account["source"] = "owner backend"
        account["remote_checked_at"] = _iso(_now())
    return account


def _backend_request(config, payload=None, method="GET", timeout=4):
    config = config or {}
    url = str(config.get("backend_url") or "").strip()
    if not url:
        return None
    try:
        if method == "POST":
            response = requests.post(url, json=payload or {}, timeout=timeout)
        else:
            query = []
            for key, value in (payload or {}).items():
                if value is not None:
                    query.append(quote_plus(str(key)) + "=" + quote_plus(str(value)))
            separator = "&" if "?" in url else "?"
            target = url + (separator + "&".join(query) if query else "")
            response = requests.get(target, timeout=timeout)
        if not 200 <= response.status_code < 300:
            return None
        data = response.json()
        return data if isinstance(data, dict) else None
    except (requests.RequestException, ValueError):
        return None


def _clean_secret(secret):
    text = str(secret or "").strip()
    if text.lower() in PLACEHOLDER_SECRETS:
        return ""
    return text


def canonical_json(payload):
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sign_payload(payload, secret):
    key = _clean_secret(secret)
    if not key:
        raise ValueError("HMAC secret is empty or a placeholder")
    return hmac.new(key.encode("utf-8"), canonical_json(payload).encode("utf-8"), hashlib.sha256).hexdigest()


def verify_session_signature(payload, signature, secret):
    """Constant-time HMAC check. Empty and placeholder secrets always fail."""
    key = _clean_secret(secret)
    provided = str(signature or "").strip()
    if not key or not provided:
        return False
    expected = sign_payload(payload, key)
    return hmac.compare_digest(expected, provided)


def device_id():
    """SHA256 hardware and OS fingerprint used for the 2-device lock."""
    if SESSION_MEMORY.get("device_id"):
        return SESSION_MEMORY["device_id"]
    try:
        import uuid

        node = str(uuid.getnode())
    except Exception:
        node = ""
    seed = "|".join(
        (
            platform.system(),
            platform.machine(),
            platform.processor(),
            platform.node(),
            node,
        )
    )
    value = hashlib.sha256(seed.encode("utf-8")).hexdigest()
    SESSION_MEMORY["device_id"] = value
    return value


def session_request_payload(account, config=None, requested_country=""):
    """Build a signed session request.

    v7.1 signs the request as well as verifying the response. Without this, an
    attacker who guessed a customer email could POST the endpoint and receive
    that customer's unlocked packs, because the response signature only proves
    the server identity and never the caller.
    """
    config = config or {}
    body = {
        "action": "session",
        "email": str((account or {}).get("email") or ""),
        "license_key": str((account or {}).get("license_key") or ""),
        "device_id": device_id(),
        "timestamp": _iso(_now()),
        "nonce": secrets.token_hex(16),
        "requested_country": str(requested_country or (account or {}).get("country") or ""),
    }
    secret = _clean_secret(
        config.get("session_hmac_secret") or os.environ.get("RENTAGONE_HMAC_SECRET")
    )
    if secret:
        body["signature"] = sign_payload(body, secret)
    return body


def _post_backend_json(config, payload, timeout=6):
    url = str((config or {}).get("backend_url") or "").strip()
    if not url:
        return None, "no backend url"
    try:
        response = requests.post(url, json=payload, timeout=timeout)
    except requests.RequestException as err:
        return None, "network: " + str(err)[:120]
    if not 200 <= response.status_code < 300:
        return None, "HTTP " + str(response.status_code)
    try:
        data = response.json()
    except ValueError:
        return None, "invalid json"
    return (data if isinstance(data, dict) else None), ""


def install_session_packs(packs):
    """Keep unlocked packs in RAM only and install their zones for this process."""
    clean = {}
    for pack in packs or []:
        if isinstance(pack, dict) and pack.get("slug"):
            clean[str(pack["slug"])] = dict(pack)
    SESSION_MEMORY["unlocked_packs"] = clean
    try:
        from markets import install_runtime_packs

        install_runtime_packs(clean.values())
    except Exception:
        pass
    return sorted(clean.keys())


def _bundle_root():
    """Folder that holds bundled data for this run, including frozen builds."""
    return getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))


def owner_console_present():
    return os.path.exists(os.path.join(_bundle_root(), "owner_console.py"))


def owner_local_packs_allowed():
    return str(SESSION_MEMORY.get("session", {}).get("plan") or "") == OWNER and owner_console_present()


def request_session(account, config=None, requested_country=""):
    """Fetch tier-filtered zones and verify the HMAC signed response."""
    config = config or {}
    payload = session_request_payload(account, config, requested_country)
    data, error = _post_backend_json(config, payload)
    if not data:
        SESSION_MEMORY["last_error"] = error or "empty session response"
        return {"ok": False, "error": SESSION_MEMORY["last_error"], "packs": []}
    secret = _clean_secret(
        config.get("session_hmac_secret") or os.environ.get("RENTAGONE_HMAC_SECRET")
    )
    signature = data.get("signature") or data.get("hmac")
    signed = data.get("payload") if isinstance(data.get("payload"), dict) else data
    if not secret:
        SESSION_MEMORY["last_error"] = "session HMAC secret missing or placeholder"
        return {"ok": False, "error": SESSION_MEMORY["last_error"], "packs": []}
    if not verify_session_signature(signed, signature, secret):
        SESSION_MEMORY["last_error"] = "session HMAC signature rejected"
        return {"ok": False, "error": SESSION_MEMORY["last_error"], "packs": []}
    nonce = str(signed.get("nonce") or payload["nonce"])
    if not payload.get("signature"):
        SESSION_MEMORY["last_error"] = "session request was not signed"
        return {"ok": False, "error": SESSION_MEMORY["last_error"], "packs": []}
    if nonce in SESSION_MEMORY["nonces"]:
        SESSION_MEMORY["last_error"] = "session nonce replay rejected"
        return {"ok": False, "error": SESSION_MEMORY["last_error"], "packs": []}
    stamp = _parse_iso(signed.get("timestamp") or payload["timestamp"])
    if stamp is None or abs((_now() - stamp).total_seconds()) > 900:
        SESSION_MEMORY["last_error"] = "session timestamp outside 15 minute window"
        return {"ok": False, "error": SESSION_MEMORY["last_error"], "packs": []}
    SESSION_MEMORY["nonces"].add(nonce)
    packs = signed.get("unlocked_packs") or signed.get("packs") or []
    keys = install_session_packs(packs)
    remote_account = signed.get("account") if isinstance(signed.get("account"), dict) else {}
    SESSION_MEMORY["session"] = {
        "plan": str(remote_account.get("plan") or (account or {}).get("plan") or TRIAL_PLAN),
        "country": str(signed.get("requested_country") or requested_country or ""),
        "timestamp": signed.get("timestamp") or payload["timestamp"],
        "nonce": nonce,
        "device_id": payload["device_id"],
        "packs": keys,
        "source": "remote_hmac",
    }
    SESSION_MEMORY["last_error"] = ""
    SESSION_MEMORY["billing"] = signed.get("billing_config") or SESSION_MEMORY.get("billing")
    SESSION_MEMORY["latest_version"] = str(
        signed.get("latest_version") or data.get("latest_version") or ""
    ).strip()
    SESSION_MEMORY["update_notice"] = str(
        signed.get("update_notice") or data.get("update_notice") or ""
    ).strip()
    if isinstance(remote_account, dict):
        account = apply_remote_account(account or {}, remote_account)
    return {
        "ok": True,
        "packs": keys,
        "account": account,
        "billing": SESSION_MEMORY.get("billing"),
        "latest_version": SESSION_MEMORY["latest_version"],
        "update_notice": SESSION_MEMORY["update_notice"],
        "source": "remote_hmac",
    }


def update_banner(config=None, current_version="1.0.0"):
    """Return a short remote update notice when the backend advertises a newer build."""
    config = config or {}
    latest = str(
        SESSION_MEMORY.get("latest_version") or config.get("latest_version") or current_version
    ).strip()

    def parts(value):
        result = []
        for chunk in str(value).split("."):
            digits = "".join(ch for ch in chunk if ch.isdigit())
            result.append(int(digits or 0))
        return result

    notice = str(
        SESSION_MEMORY.get("update_notice") or config.get("update_notice") or ""
    ).strip()
    if parts(latest) > parts(current_version):
        return "Update available: v" + latest + (" | " + notice if notice else "")
    return ""


def load_owner_packs():
    """Owner-only local pack loader. Buyer builds never ship full coordinates."""
    path = os.path.join(_bundle_root(), "markets", "country_packs.json")
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return {"ok": False, "error": "local country packs unavailable", "packs": []}
    packs = data.get("packs") if isinstance(data, dict) else []
    keys = install_session_packs(packs or [])
    SESSION_MEMORY["session"] = {
        "plan": OWNER,
        "source": "owner_local",
        "packs": keys,
        "nonce": "local-owner",
        "timestamp": _iso(_now()),
    }
    return {"ok": True, "packs": keys, "source": "owner_local", "account": None}


def ensure_session(account, config=None, requested_country=""):
    """Session on boot and every sweep. Fails closed when a backend is configured."""
    config = config or {}
    url = str(config.get("backend_url") or "").strip()
    if not url:
        if account and str(account.get("plan")) == OWNER and owner_console_present():
            return load_owner_packs()
        SESSION_MEMORY["source"] = "local_development"
        return {"ok": True, "packs": [], "source": "local_development", "account": account}
    result = request_session(account, config, requested_country)
    if result.get("ok"):
        return result
    if account and str(account.get("plan")) == OWNER and owner_console_present():
        fallback = load_owner_packs()
        fallback["warning"] = result.get("error")
        return fallback
    return result


def consume_quota(account, config=None, leads_used=0, sweeps_today_count=0):
    """Server-side quota consumption after every sweep, so deleting files cannot reset."""
    config = config or {}
    url = str(config.get("backend_url") or "").strip()
    if not url:
        return {"ok": True, "source": "local", "leads_used": int(leads_used), "sweeps_today": int(sweeps_today_count)}
    payload = {
        "action": "consume_quota",
        "email": str((account or {}).get("email") or ""),
        "license_key": str((account or {}).get("license_key") or ""),
        "device_id": device_id(),
        "timestamp": _iso(_now()),
        "request_id": secrets.token_hex(12),
        "leads_used": int(leads_used),
        "sweeps_today": int(sweeps_today_count),
    }
    # Sign when an HMAC secret is available. Older deployments ignore the extra
    # field; updated deployments verify it and can require it.
    secret = _clean_secret(config.get("session_hmac_secret") or os.environ.get("RENTAGONE_HMAC_SECRET") or os.environ.get("RENTASWEEP_HMAC_SECRET"))
    if secret:
        try:
            payload["signature"] = sign_payload(payload, secret)
        except ValueError:
            pass
    data, error = _post_backend_json(config, payload, timeout=6)
    if not data:
        return {"ok": False, "error": error, "source": "remote"}
    remote = data.get("account") if isinstance(data.get("account"), dict) else data
    if account is not None and isinstance(remote, dict):
        apply_remote_account(account, remote)
        account["quota_checked_at"] = _iso(_now())
        save_account(account, config)
    SESSION_MEMORY["last_quota"] = {
        "leads_used": data.get("leads_used"),
        "sweeps_today": data.get("sweeps_today"),
        "bound_devices": data.get("bound_devices"),
    }
    return {
        "ok": bool(data.get("ok", True)),
        "leads_used": data.get("leads_used", leads_used),
        "sweeps_today": data.get("sweeps_today", sweeps_today_count),
        "bound_devices": data.get("bound_devices"),
        "source": "remote",
    }


def submit_payment(account, config=None, trx_id="", plan="", amount="", sender=""):
    """Send a TRX proof only after an explicit user action in the paywall."""
    config = config or {}
    url = str(config.get("backend_url") or "").strip()
    if not url:
        return {"ok": False, "error": "backend URL not set"}
    payload = {
        "action": "submit_payment",
        "email": str((account or {}).get("email") or ""),
        "device_id": device_id(),
        "trx_id": str(trx_id or "").strip()[:120],
        "plan": str(plan or "").strip(),
        "amount": str(amount or "").strip()[:40],
        "sender": str(sender or "").strip()[:80],
        "timestamp": _iso(_now()),
        "nonce": secrets.token_hex(12),
    }
    data, error = _post_backend_json(config, payload, timeout=8)
    if not data:
        return {"ok": False, "error": error}
    return data


def fetch_billing_config(config):
    """Read dynamic prices, checkout and payment instructions from the backend."""
    data = _backend_request(config, {"action": "billing"}, method="GET", timeout=4)
    if not data:
        return SESSION_MEMORY.get("billing") or {}
    billing = data.get("billing_config") if isinstance(data.get("billing_config"), dict) else data
    if isinstance(billing, dict):
        SESSION_MEMORY["billing"] = billing
    return billing if isinstance(billing, dict) else {}


def billing_values(config=None):
    config = config or {}
    billing = (
        config.get("billing_config")
        if isinstance(config.get("billing_config"), dict)
        else (SESSION_MEMORY.get("billing") or {})
    )
    plans = billing.get("plans") if isinstance(billing.get("plans"), dict) else {}
    starter = str(plans.get("starter") or plans.get("STARTER") or "$19/mo")
    pro = str(plans.get("pro") or plans.get("PRO_MONTHLY") or "$39/mo")
    agency = str(plans.get("agency") or plans.get("AGENCY") or "$79/mo")
    checkout = str(billing.get("checkout_url") or config.get("checkout_url") or "Set your checkout link in Settings")
    instructions = str(
        billing.get("payment_instructions")
        or "Send USDT TRX and submit the TRX ID below. Activation is manual."
    )
    return {
        "starter": starter,
        "pro": pro,
        "agency": agency,
        "checkout": checkout,
        "instructions": instructions,
        "billing": billing,
    }


def _post_backend_async(config, payload):
    url = str((config or {}).get("backend_url") or "").strip()
    if not url:
        return None

    def worker():
        try:
            requests.post(url, json=payload, timeout=5)
        except requests.RequestException:
            pass

    thread = threading.Thread(target=worker, name="rentagone-backend", daemon=True)
    thread.start()
    return thread


def sync_registration(account, config=None):
    payload = {
        "action": "register",
        "email": account.get("email"),
        "name": account.get("name"),
        "country": account.get("country"),
        "plan": account.get("plan"),
        "trial_ends": account.get("trial_ends"),
        "created_at": account.get("created_at"),
        "device_id": device_id(),
        "referral_code": account.get("referral_code"),
        "referred_by": account.get("referred_by") or "",
        "timestamp": _iso(_now()),
        "nonce": secrets.token_hex(12),
        "version": 7,
    }
    return _post_backend_async(config, payload)


def refresh_from_backend(config, account):
    """Best effort boot check. Never blocks a sweep for more than 4 seconds."""
    if not config or not account:
        return account
    if not str(config.get("backend_url") or "").strip():
        return account
    data = _backend_request(
        config,
        {"action": "status", "email": account.get("email"), "license": account.get("license_key")},
    )
    if not data:
        account["remote_checked_at"] = _iso(_now())
        account["remote_state"] = "unreachable"
        return account
    remote = data.get("account") if isinstance(data.get("account"), dict) else data
    account = apply_remote_account(account, remote)
    account["remote_state"] = "ok"
    save_account(account, config)
    return account


def paywall_text(reason, account=None, config=None):
    """Dynamic local paywall: text only, no network, no owner ping."""
    values = billing_values(config)
    lines = [
        "PRO UPGRADE REQUIRED",
        "Reason locked: " + str(reason or "Trial Limit Reached"),
        "",
        "Starter " + values["starter"] + " | Pro Monthly " + values["pro"]
        + " | Agency All-Countries " + values["agency"],
        "",
        "Starter: 1 country, multi-zone, standard depth, CSV and Google Sheets",
        "Pro Monthly: 5-point Deep Scroll, hybrid, API and free, Discord, full CRM",
                    "Agency All-Countries: all 20 countries, 9-point Saturation Blitz, white-label mode",
        "",
        "Checkout: " + values["checkout"],
        "Payment: " + values["instructions"],
        "[K] Enter License Key | [P] Submit Payment / TRX ID | [0] Back",
    ]
    return lines


def top_trial_pockets(market, count=3):
    ranked = sorted(
        market.tier1_pockets(),
        key=lambda item: (int(item.get("coverage_priority") or 50), -int(item.get("number") or 0)),
    )
    return ranked[: max(1, int(count))]


def summary_rows(account, locked_leads, config=None):
    _days, lead_limit, sweep_limit = trial_limits(config)
    return [
        ["Plan", plan_name(account)],
        ["Email", (account or {}).get("email") or "not set"],
        ["Country", (account or {}).get("country") or "not set"],
        ["Leads locked", str(int(locked_leads or 0)) + " / " + str(lead_limit if is_trial(account) else "unlimited")],
        ["Days left", str(days_left(account)) if is_trial(account) else "unlimited"],
        ["Sweeps today", str(sweeps_today(account)) + " / " + str(sweep_limit if is_trial(account) else "unlimited")],
        ["Active", "yes" if (account or {}).get("active", True) else "NO - suspended"],
        ["Remote", (account or {}).get("remote_state") or "local only"],
    ]


def ensure_account(ui, config, market_slug="dhaka_bd", interactive=None):
    """Load or create the account. First run prompts for email, name, country."""
    account = load_account(config)
    if account:
        return account
    if interactive is None:
        interactive = False
    email = ""
    name = ""
    country = market_slug
    license_key = ""
    referred_by = ""
    if interactive:
        ui.say("")
        ui.say("First run: your 7-day trial starts automatically. No approval needed.", "bold")
        ui.say("Press Enter to skip any field. You can enter a license key instead.", "dim")
        email = ui.ask("Email", "")
        name = ui.ask("Name or handle", "")
        license_key = ui.ask("Existing license key (optional)", "")
        referred_by = ui.ask("Referral code (optional)", "").strip().upper()
        if not license_key:
            country = ui.ask("Target country slug (for example dhaka_bd or uk_gb)", market_slug)
        if referred_by and config is not None:
            config["referred_by"] = referred_by
    try:
        from markets import all_markets

        if str(country) not in all_markets():
            country = market_slug
    except Exception:
        country = market_slug
    if config is not None:
        config["market"] = str(country)
        config.save()
    if license_key:
        account = register(email, name, country, config)
        ok, _plan, message = activate_license(license_key, config, account)
        if interactive:
            ui.say(message, "green" if ok else "yellow")
        return account
    account = register(email, name, country, config)
    sync_registration(account, config)
    if interactive:
        ui.say("Trial active until " + str(account.get("trial_ends"))[:10] + ".", "green")
        ui.pause()
    return account


# ---- Cloud Worker sync (v7.1) ---------------------------------------

def _signed_body(account, config, extra):
    """Build {payload, signature} for a Worker call that verifies HMAC."""
    secret = _clean_secret(
        config.get("session_hmac_secret") or os.environ.get("RENTAGONE_HMAC_SECRET")
    )
    body = {
        "email": str((account or {}).get("email") or ""),
        "plan": str(SESSION_MEMORY.get("session", {}).get("plan") or (account or {}).get("plan") or "FREE"),
        "device_id": device_id(),
        "timestamp": _iso(_now()),
        "nonce": secrets.token_hex(12),
    }
    body.update(extra or {})
    if not secret:
        return None, "session HMAC secret missing or placeholder"
    return {"payload": body, "signature": sign_payload(body, secret)}, ""


def score_and_filter(account, config, leads):
    """Ask the Worker to score and redact leads for this plan.

    Returns the server's unlocked and locked buckets. The server decides what a
    FREE plan may see, so a patched client cannot unlock Track C or GOD-TIER
    rows by editing local code.
    """
    config = config or {}
    if not str(config.get("backend_url") or "").strip():
        return {"ok": False, "error": "backend URL not set", "unlocked": [], "locked": []}
    body, error = _signed_body(account, config, {"leads": list(leads or [])})
    if error:
        return {"ok": False, "error": error, "unlocked": [], "locked": []}
    url = str(config.get("backend_url") or "").rstrip("/") + "/api/score-and-filter"
    try:
        response = requests.post(url, json=body, timeout=20)
    except requests.RequestException as err:
        return {"ok": False, "error": "network: " + str(err)[:120], "unlocked": [], "locked": []}
    try:
        data = response.json()
    except ValueError:
        return {"ok": False, "error": "invalid json", "unlocked": [], "locked": []}
    if not response.ok or not data.get("ok"):
        return {"ok": False, "error": data.get("error") or "rejected", "unlocked": [], "locked": []}
    SESSION_MEMORY["last_cloud_counts"] = data.get("counts") or {}
    return {
        "ok": True,
        "plan": data.get("plan"),
        "unlocked": data.get("unlocked") or [],
        "locked": data.get("locked") or [],
        "counts": data.get("counts") or {},
    }


def cloud_sync(account, config, leads):
    """Batch upsert leads into Cloudflare D1 through the Worker."""
    config = config or {}
    base = str(config.get("backend_url") or "").rstrip("/")
    if not base:
        return {"ok": False, "error": "backend URL not set"}
    secret = _clean_secret(
        config.get("session_hmac_secret") or os.environ.get("RENTAGONE_HMAC_SECRET")
    )
    payload = {
        "email": str((account or {}).get("email") or ""),
        "leads": list(leads or [])[:100],
        "timestamp": _iso(_now()),
        "nonce": secrets.token_hex(12),
    }
    if not secret:
        return {"ok": False, "error": "session HMAC secret missing or placeholder"}
    payload["signature"] = sign_payload(payload, secret)
    try:
        response = requests.post(base + "/api/leads/sync", json=payload, timeout=30)
        data = response.json()
    except (requests.RequestException, ValueError) as err:
        return {"ok": False, "error": str(err)[:120]}
    if not response.ok or not data.get("ok"):
        return {"ok": False, "error": data.get("error") or "sync rejected"}
    return {"ok": True, "synced": int(data.get("synced") or 0)}


def cloud_dnc_list(account, config):
    """GET /api/dnc with a signed query for the current account."""
    config = config or {}
    base = str(config.get("backend_url") or "").rstrip("/")
    email = str((account or {}).get("email") or "")
    if not base or not email:
        return {"ok": False, "error": "backend URL or email missing", "entries": []}
    secret = _clean_secret(
        config.get("session_hmac_secret") or os.environ.get("RENTAGONE_HMAC_SECRET")
    )
    if not secret:
        return {"ok": False, "error": "session HMAC secret missing or placeholder", "entries": []}
    params = {
        "email": email,
        "timestamp": _iso(_now()),
        "nonce": secrets.token_hex(12),
    }
    params["signature"] = sign_payload(params, secret)
    try:
        response = requests.get(base + "/api/dnc", params=params, timeout=20)
        data = response.json()
    except (requests.RequestException, ValueError) as err:
        return {"ok": False, "error": str(err)[:120], "entries": []}
    if not response.ok or not data.get("ok"):
        return {"ok": False, "error": data.get("error") or "rejected", "entries": []}
    return {"ok": True, "entries": data.get("entries") or []}


def cloud_dnc_add(account, config, domain="", phone="", reason="cli"):
    """POST /api/dnc with a signed body. Domain, phone or both are required."""
    config = config or {}
    base = str(config.get("backend_url") or "").rstrip("/")
    email = str((account or {}).get("email") or "")
    if not base or not email:
        return {"ok": False, "error": "backend URL or email missing"}
    secret = _clean_secret(
        config.get("session_hmac_secret") or os.environ.get("RENTAGONE_HMAC_SECRET")
    )
    if not secret:
        return {"ok": False, "error": "session HMAC secret missing or placeholder"}
    body = {
        "email": email,
        "domain": str(domain or "").strip(),
        "phone": str(phone or "").strip(),
        "reason": str(reason or "cli").strip(),
        "timestamp": _iso(_now()),
        "nonce": secrets.token_hex(12),
    }
    if not body["domain"] and not body["phone"]:
        return {"ok": False, "error": "domain or phone is required"}
    body["signature"] = sign_payload(body, secret)
    try:
        response = requests.post(base + "/api/dnc", json=body, timeout=20)
        data = response.json()
    except (requests.RequestException, ValueError) as err:
        return {"ok": False, "error": str(err)[:120]}
    if not response.ok or not data.get("ok"):
        return {"ok": False, "error": data.get("error") or "rejected"}
    return {"ok": True, "domain": data.get("domain") or "", "phone": data.get("phone") or ""}


def cloud_leads(account, config, limit=200):
    """Read back the cloud CRM rows for the web portal parity check."""
    config = config or {}
    base = str(config.get("backend_url") or "").rstrip("/")
    email = str((account or {}).get("email") or "")
    if not base or not email:
        return {"ok": False, "error": "backend URL or email missing", "leads": []}
    secret = _clean_secret(
        config.get("session_hmac_secret") or os.environ.get("RENTAGONE_HMAC_SECRET")
    )
    if not secret:
        return {"ok": False, "error": "session HMAC secret missing or placeholder", "leads": []}
    params = {
        "email": email,
        "limit": str(int(limit)),
        "timestamp": _iso(_now()),
        "nonce": secrets.token_hex(12),
    }
    params["signature"] = sign_payload(params, secret)
    try:
        response = requests.get(base + "/api/leads", params=params, timeout=20)
        data = response.json()
    except (requests.RequestException, ValueError) as err:
        return {"ok": False, "error": str(err)[:120], "leads": []}
    if not response.ok or not data.get("ok"):
        return {"ok": False, "error": data.get("error") or "rejected", "leads": []}
    return {"ok": True, "leads": data.get("leads") or []}
