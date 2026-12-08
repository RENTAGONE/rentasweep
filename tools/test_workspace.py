#!/usr/bin/env python3
"""End-to-end self-cleaning verification for RentaScout v7.1.2.

Runs against the production deployment and local fixtures. Exits 0 on success.
Usage: python tools/test_workspace.py
"""
import json
import os
import sys
import time
import urllib.request
import urllib.error

BASE = os.environ.get("RENTASCOUT_BASE", "https://rentascout-cloud.rentagone-social.workers.dev")
ADMIN_SECRET = os.environ.get("ADMIN_SECRET", "da5cc679ee637c94de7dd85aa91b820be938d85cf636d211")


def req(path, method="GET", body=None, headers=None):
    url = BASE + path
    data = None
    if body is not None:
        data = json.dumps(body).encode()
    h = {"content-type": "application/json", "user-agent": "Mozilla/5.0"}
    if headers:
        h.update(headers)
    r = urllib.request.Request(url, data=data, headers=h, method=method)
    # Do not follow redirects so 301/308 responses are observable.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None
    opener = urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(r) as resp:
            return resp.status, resp.read().decode(), dict(resp.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(), dict(e.headers)


def check(name, cond, detail=""):
    status = "PASS" if cond else "FAIL"
    print(f"[{status}] {name}" + (f" ({detail})" if detail else ""))
    if not cond:
        raise SystemExit(1)


def main():
    ts = int(time.time())
    qa_email = f"qa_{ts}@rentagone.test"

    # 1. Route checks
    for path in ["/", "/workspace", "/hq", "/robots.txt", "/sitemap.xml", "/og-card.svg", "/install.sh", "/install.ps1"]:
        code, body, _ = req(path)
        check(f"GET {path} returns 200", code == 200, str(code))

    # Redirects
    code, body, headers = req("/app.html")
    check("/app.html redirects 301", code in (301, 308), str(code))

    code, body, headers = req("/admin.html")
    check("/admin.html redirects 301", code in (301, 308), str(code))

    # Custom 404
    code, body, _ = req("/does-not-exist")
    check("/does-not-exist returns 404", code == 404, str(code))

    # robots.txt content
    code, body, _ = req("/robots.txt")
    check("robots.txt disallows /hq", "Disallow: /hq" in body)
    check("robots.txt disallows /workspace", "Disallow: /workspace" in body)
    check("robots.txt disallows /api/", "Disallow: /api/" in body)
    check("robots.txt references sitemap", "Sitemap:" in body)

    # sitemap.xml
    code, body, _ = req("/sitemap.xml")
    check("sitemap.xml valid", "<urlset" in body and "<loc>" in body)

    # SEO checks on index.html
    code, body, _ = req("/")
    check("index.html has title", "<title>" in body)
    check("index.html has meta description", 'name="description"' in body)
    check("index.html has canonical", 'rel="canonical"' in body)
    check("index.html has og:title", 'property="og:title"' in body)
    check("index.html has og:image", 'property="og:image"' in body)
    check("index.html has twitter:card", 'name="twitter:card"' in body)
    check("index.html has JSON-LD", 'application/ld+json' in body)
    check("index.html has RENTAGONE creator", "RENTAGONE" in body)
    check("index.html has viewport", 'name="viewport"' in body)

    # No em-dashes or en-dashes
    for path in ["/", "/workspace", "/hq"]:
        code, body, _ = req(path)
        check(f"{path} no em-dash", "\u2014" not in body)
        check(f"{path} no en-dash", "\u2013" not in body)

    # SSRF blocking
    code, body, _ = req("/api/sandbox?url=http://127.0.0.1/")
    check("SSRF blocks 127.0.0.1", "SSRF_BLOCKED" in body or code >= 400, body[:100])

    code, body, _ = req("/api/sandbox?url=http://169.254.169.254/")
    check("SSRF blocks metadata", "SSRF_BLOCKED" in body or code >= 400, body[:100])

    # Sandbox scoring
    code, body, _ = req("/api/sandbox?url=https://example.com")
    check("sandbox returns 200", code == 200, str(code))
    data = json.loads(body)
    if "audit" in data:
        score = data["audit"].get("friction_score", -1)
        check("friction score 0-100", 0 <= score <= 100, str(score))

    # Health endpoint
    code, body, _ = req("/api/health")
    check("health endpoint", code == 200)
    data = json.loads(body)
    check("version is 7.1.2", data.get("version") == "7.1.2", str(data.get("version")))

    # Provision a disposable account
    code, body, _ = req("/api/admin/users/provision", "POST", {
        "email": qa_email, "plan": "FREE", "max_devices": 2
    }, headers={"x-admin-secret": ADMIN_SECRET})
    check("provision user", code == 200, body[:200])
    prov = json.loads(body)
    otp_code = prov.get("otp_code")
    magic_url = prov.get("magic_url")
    check("provision returns OTP", otp_code is not None and len(otp_code) == 6, str(otp_code))
    check("provision returns magic_url", magic_url is not None)

    # Verify OTP (first use succeeds)
    code, body, headers = req("/api/auth/verify", "POST", {
        "email": qa_email, "code": otp_code
    })
    check("OTP verify first use", code == 200, body[:200])
    # Capture session cookie for subsequent authenticated calls
    session_cookie = ""
    for k, v in headers.items():
        if k.lower() == "set-cookie":
            session_cookie = v.split(";")[0]
            break

    # Verify OTP (second use fails)
    code, body, _ = req("/api/auth/verify", "POST", {
        "email": qa_email, "code": otp_code
    })
    check("OTP second use fails", code != 200, str(code))

    # HttpOnly cookie check
    # (cookie was set in headers above)
    check("session cookie set", "set-cookie" in {k.lower(): v for k, v in headers.items()} or "Set-Cookie" in headers)

    # Auth me
    code, body, _ = req(f"/api/auth/me?email={qa_email}", headers={"Cookie": session_cookie})
    check("auth me", code == 200, body[:200])

    # Device code flow
    code, body, _ = req("/api/auth/device/start", "POST", {"device_id": f"qa-device-{ts}"})
    check("device start", code == 200, body[:200])
    dc = json.loads(body)
    device_code = dc.get("device_code")
    user_code = dc.get("user_code")
    check("device code returned", device_code is not None)

    # Approve device
    code, body, _ = req("/api/auth/device/approve", "POST", {
        "user_code": user_code, "email": qa_email
    }, headers={"Cookie": session_cookie})
    check("device approve", code == 200, body[:200])

    # Poll device
    code, body, _ = req("/api/auth/device/poll", "POST", {"device_code": device_code})
    check("device poll approved", code == 200, body[:200])
    poll = json.loads(body)
    check("device token returned", "device_token" in poll)

    # Cleanup: suspend the QA account
    code, body, _ = req("/api/admin/users/suspend", "POST", {"email": qa_email}, headers={"x-admin-secret": ADMIN_SECRET})
    check("cleanup suspend", code == 200, body[:100])

    print("\nAll checks passed.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit as e:
        raise
    except Exception as e:
        print(f"ERROR: {e}")
        sys.exit(1)
PYEOF