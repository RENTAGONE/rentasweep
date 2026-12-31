"""Device pairing and the signed session round trip."""

import platform
import socket
import time
import urllib.parse

from . import canonical as canon
from .net import ApiError

POLL_INTERVAL = 3.0
MAX_POLLS = 300
RE_PAIR_CODES = {"SESSION_MISSING", "SESSION_EXPIRED", "TOKEN_ROTATED"}


def os_info():
    return ("%s %s" % (platform.system() or "Unknown", platform.machine() or "")).strip()


def approval_url(base_url, user_code):
    return "%s/device?code=%s" % (base_url.rstrip("/"), urllib.parse.quote(user_code))


def device_name():
    host = (socket.gethostname() or "device").strip()[:40]
    return ("RentaSweep CLI on " + host)[:60]


def start_pairing(api, device_id):
    data = api.post("/api/auth/device/start", {
        "device_id": device_id,
        "os_info": os_info(),
        "device_name": device_name(),
    })
    for key in ("device_code", "user_code"):
        if not data.get(key):
            raise ApiError("INTERNAL", "pairing response is missing " + key, 200, None, data)
    return data


def claim_pairing(api, user_code, device_id):
    """Claim a code created while signed in on the website (/cli page)."""
    data = api.post("/api/auth/device/claim", {
        "user_code": str(user_code or "").strip().upper(),
        "device_id": device_id,
        "os_info": os_info(),
        "device_name": device_name(),
    })
    for key in ("device_code", "user_code"):
        if not data.get(key):
            raise ApiError("INTERNAL", "claim response is missing " + key, 200, None, data)
    return data


def device_request(api, method, path, device_id, device_token, body=None, timeout=30):
    """Call a CLI route authenticated by the paired device receipt."""
    return api.request(method, path, body=body, headers={"x-device-id": str(device_id or ""), "x-device-token": str(device_token or "")}, timeout=timeout)


def poll_pairing(api, device_code, interval=POLL_INTERVAL, max_polls=MAX_POLLS, sleep=time.sleep, on_tick=None):
    """Poll until approved. Returns the approved response. Raises ApiError on a hard failure."""
    for count in range(1, max_polls + 1):
        data = api.post("/api/auth/device/poll", {"device_code": device_code})
        status = str(data.get("status", "")).lower()
        if status == "approved":
            if not data.get("device_token"):
                raise ApiError("INTERNAL", "approval arrived without a device token", 200, None, data)
            if not data.get("device_secret"):
                raise ApiError("INTERNAL", "approval arrived without a device signing secret", 200, None, data)
            return data
        if on_tick:
            on_tick(count, max_polls)
        sleep(interval)
    raise ApiError("SESSION_EXPIRED", "pairing code expired before it was approved", 410)


def session_envelope(email, device_id, secret, name="Operator", device_name="cli",
                     requested_country="", license_key="", nonce=None, timestamp=None):
    body = {
        "email": email,
        "name": name,
        "license_key": license_key,
        "device_id": device_id,
        "device_name": device_name,
        "nonce": nonce or canon.new_nonce(),
        "timestamp": timestamp or canon.iso_now(),
        "requested_country": requested_country,
    }
    body["signature"] = canon.sign_body(body, secret)
    return body


def fetch_session(api, email, device_id, secret, requested_country=""):
    """POST /api/session. Verifies the response signature before trusting the payload."""
    resp = api.post("/api/session", session_envelope(email, device_id, secret, requested_country=requested_country))
    payload = resp.get("payload")
    if not isinstance(payload, dict):
        raise ApiError("INTERNAL", "session response has no payload", 200, None, resp)
    if not canon.verify(canon.sign_payload(payload, secret), resp.get("signature", "")):
        raise ApiError("INVALID_CODE", "session signature did not match. Pair this device again with rentasweep login.", 401, None, resp)
    return payload, resp.get("latest_version")


def summarize(payload):
    """Pull the fields the UI shows from a session payload."""
    account = payload.get("account") or {}
    quota = payload.get("quota") or {}
    return {
        "email": account.get("email", ""),
        "name": account.get("name", ""),
        "plan": str(quota.get("plan") or account.get("plan") or "").upper(),
        "limit": quota.get("limit"),
        "remaining": quota.get("remaining"),
        "daily_used": quota.get("daily_used"),
        "monthly_used": quota.get("monthly_used"),
        "monthly_cap_effective": quota.get("monthly_cap_effective"),
        "burst_limit": quota.get("burst_limit"),
        "burst_window_hours": quota.get("burst_window_hours"),
        "packs": [p for p in (payload.get("unlocked_packs") or []) if isinstance(p, dict)],
    }
