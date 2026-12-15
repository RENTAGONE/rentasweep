"""Canonical JSON and HMAC-SHA256 signing, byte for byte compatible with the Worker.

The Worker canonicalizes with JavaScript semantics:
  undefined becomes null, no whitespace, object keys sorted by UTF-16 code units,
  numbers rendered the way JSON.stringify renders them.
"""

import hashlib
import hmac
import json
import math
import re
import secrets
from datetime import datetime, timezone

_EXP = re.compile(r"e([+-])0*(\d+)$")


def _number(value):
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if math.isnan(value) or math.isinf(value):
        return "null"
    if value == int(value) and abs(value) < 1e21:
        return str(int(value))
    text = repr(float(value))
    # Python writes 1e-07, JavaScript writes 1e-7.
    return _EXP.sub(lambda m: "e%s%s" % (m.group(1), m.group(2)), text)


def _string(value):
    return json.dumps(value, ensure_ascii=False)


def canonical(value):
    """Return the canonical JSON text for value."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return _number(value)
    if isinstance(value, str):
        return _string(value)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonical(v) for v in value) + "]"
    if isinstance(value, dict):
        keys = sorted((str(k) for k in value.keys()), key=lambda k: k.encode("utf-16-be"))
        lookup = {str(k): v for k, v in value.items()}
        return "{" + ",".join(_string(k) + ":" + canonical(lookup[k]) for k in keys) + "}"
    return _string(str(value))


def sign_body(body, secret):
    """HMAC over the body minus its top level signature key, lowercase hex."""
    copy = dict(body)
    copy.pop("signature", None)
    return hmac.new(secret.encode("utf-8"), canonical(copy).encode("utf-8"), hashlib.sha256).hexdigest()


def sign_query(params, secret):
    """HMAC over every query parameter except signature, all values as strings."""
    out = {k: str(v) for k, v in params.items() if k != "signature"}
    return hmac.new(secret.encode("utf-8"), canonical(out).encode("utf-8"), hashlib.sha256).hexdigest()


def sign_payload(payload, secret):
    """HMAC over an arbitrary payload, used to verify a signed session response."""
    return hmac.new(secret.encode("utf-8"), canonical(payload).encode("utf-8"), hashlib.sha256).hexdigest()


def verify(expected, actual):
    return hmac.compare_digest(str(expected).lower(), str(actual).lower())


def new_nonce():
    """24 lowercase hex characters, fresh for every attempt."""
    return secrets.token_hex(12)


def iso_now(now=None):
    """UTC timestamp with a Z suffix, accepted by Date.parse on the Worker."""
    moment = now or datetime.now(timezone.utc)
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
