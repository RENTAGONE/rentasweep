"""Small stdlib HTTP client with the Worker error contract."""

import json
import ssl
import urllib.error
import urllib.parse
import urllib.request

from . import __version__

USER_AGENT = "RentaSweep-CLI/%s" % __version__


class ApiError(Exception):
    """A handled API failure. code is data.code or data.error, else HTTP_<status>."""

    def __init__(self, code, message="", status=0, retry_after=None, data=None):
        super().__init__(message or code)
        self.code = str(code or "UNKNOWN")
        self.message = message or ""
        self.status = int(status or 0)
        self.retry_after = retry_after
        self.data = data or {}

    def __str__(self):
        text = self.code
        if self.message and self.message != self.code:
            text += ": " + self.message
        return text


def _default_transport(method, url, headers, data, timeout):
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            return resp.status, dict(resp.headers.items()), resp.read()
    except urllib.error.HTTPError as err:
        return err.code, dict(err.headers.items()) if err.headers else {}, err.read()


class Api:
    """JSON client. transport can be replaced in tests."""

    def __init__(self, base_url, timeout=20.0, transport=None, on_brand=None):
        self.base_url = (base_url or "").rstrip("/")
        self.timeout = timeout
        self.transport = transport or _default_transport
        self.on_brand = on_brand
        self.last_ms = None

    def url(self, path, query=None):
        text = self.base_url + "/" + path.lstrip("/")
        if query:
            clean = {k: str(v) for k, v in query.items() if v is not None and v != ""}
            if clean:
                text += "?" + urllib.parse.urlencode(clean)
        return text

    def request(self, method, path, body=None, query=None, headers=None, timeout=None):
        import time
        send_headers = {"Accept": "application/json", "User-Agent": USER_AGENT}
        if headers:
            send_headers.update({str(k): str(v) for k, v in headers.items()})
        data = None
        if body is not None:
            data = json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
            send_headers["Content-Type"] = "application/json"
        started = time.perf_counter()
        try:
            status, resp_headers, raw = self.transport(method, self.url(path, query), send_headers, data, timeout or self.timeout)
        except (urllib.error.URLError, OSError, ssl.SSLError) as err:
            raise ApiError("NETWORK", "could not reach the server (%s)" % getattr(err, "reason", err))
        self.last_ms = int((time.perf_counter() - started) * 1000)
        lowered = {str(k).lower(): v for k, v in (resp_headers or {}).items()}
        if self.on_brand and lowered.get("x-app-brand"):
            self.on_brand(lowered["x-app-brand"])
        try:
            parsed = json.loads(raw.decode("utf-8")) if raw else {}
        except (ValueError, UnicodeDecodeError):
            parsed = None
        if not isinstance(parsed, dict):
            if 200 <= status < 300:
                parsed = {}
            else:
                parsed = {"ok": False, "code": "HTTP_%d" % status}
        if not (200 <= status < 300) or parsed.get("ok") is False:
            code = parsed.get("code") or parsed.get("error") or ("HTTP_%d" % status)
            message = parsed.get("message") or (parsed.get("error") if parsed.get("code") else "") or ""
            retry = parsed.get("retry_after")
            if retry is None and lowered.get("retry-after"):
                retry = lowered["retry-after"]
            try:
                retry = float(retry) if retry is not None else None
            except (TypeError, ValueError):
                retry = None
            raise ApiError(code if isinstance(code, str) else "UNKNOWN", message, status, retry, parsed)
        return parsed

    def get(self, path, query=None):
        return self.request("GET", path, query=query)

    def post(self, path, body=None):
        return self.request("POST", path, body=body if body is not None else {})
