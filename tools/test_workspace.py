#!/usr/bin/env python3
"""End-to-end self-cleaning verification for RentaSweep v7.1.2.

Runs against the live deployment and local fixtures. Exits 0 on success.
Usage:
    RENTASWEEP_BASE=https://host ADMIN_SECRET=... python tools/test_workspace.py
"""
import hashlib
import hmac
import json
import os
import sys
import time
import urllib.error
import urllib.request

BASE = os.environ.get("RENTASWEEP_BASE", "https://rentasweep-cloud.rentagone-social.workers.dev")
ADMIN_SECRET = os.environ.get("ADMIN_SECRET", os.environ.get("RENTASWEEP_ADMIN_SECRET", ""))
HMAC_SECRET = os.environ.get("RENTASWEEP_HMAC_SECRET", "rentasweep-hmac-secret-v7-1-2")


def req(path, method="GET", body=None, headers=None):
    url = BASE + path
    data = None
    if body is not None:
        data = json.dumps(body).encode()
    h = {"content-type": "application/json", "user-agent": "Mozilla/5.0"}
    if headers:
        h.update(headers)
    r = urllib.request.Request(url, data=data, headers=h, method=method)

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


def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sign(body):
    payload = {k: v for k, v in body.items() if k != "signature"}
    sig = hmac.new(HMAC_SECRET.encode(), canonical(payload).encode(), hashlib.sha256).hexdigest()
    return {**body, "signature": sig}


def cookie_from(headers):
    for k, v in headers.items():
        if k.lower() == "set-cookie":
            return v.split(";")[0]
    return ""


def iso_now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def main():
    ts = int(time.time())
    qa_free = f"qa_{ts}@rentagone.test"
    qa_owner = f"qa_owner_{ts}@rentagone.test"

    # 1. Route checks
    for path in ["/", "/workspace", "/hq", "/robots.txt", "/sitemap.xml", "/og-card.svg", "/install.sh", "/install.ps1"]:
        code, body, _ = req(path)
        check(f"GET {path} returns 200", code == 200, str(code))

    code, _, _ = req("/app.html")
    check("/app.html redirects 301", code in (301, 308), str(code))
    code, _, _ = req("/admin.html")
    check("/admin.html redirects 301", code in (301, 308), str(code))
    code, _, _ = req("/does-not-exist")
    check("/does-not-exist returns 404", code == 404, str(code))

    code, body, _ = req("/robots.txt")
    check("robots.txt disallows /hq", "Disallow: /hq" in body)
    check("robots.txt disallows /workspace", "Disallow: /workspace" in body)
    check("robots.txt disallows /api/", "Disallow: /api/" in body)
    check("robots.txt references sitemap", "Sitemap:" in body)

    code, body, _ = req("/sitemap.xml")
    check("sitemap.xml valid", "<urlset" in body and "<loc>" in body)

    code, body, _ = req("/")
    check("index.html has title", "<title>" in body)
    check("index.html has meta description", 'name="description"' in body)
    check("index.html has canonical", 'rel="canonical"' in body)
    check("index.html has og:image", 'property="og:image"' in body)
    check("index.html has RENTAGONE creator", "RENTAGONE" in body)

    for path in ["/", "/workspace", "/hq"]:
        code, body, _ = req(path)
        check(f"{path} no em-dash", "\u2014" not in body)
        check(f"{path} no en-dash", "\u2013" not in body)

    # 2. SSRF and sandbox scoring
    code, body, _ = req("/api/sandbox?url=http://127.0.0.1/")
    check("SSRF blocks 127.0.0.1", "SSRF_BLOCKED" in body or code >= 400, body[:100])
    code, body, _ = req("/api/sandbox?url=http://169.254.169.254/latest/meta-data/")
    check("SSRF blocks metadata", "SSRF_BLOCKED" in body or code >= 400, body[:100])
    code, body, _ = req("/api/sandbox?url=https://example.com&country=PH")
    check("sandbox returns 200", code == 200, str(code))
    data = json.loads(body)
    if "audit" in data:
        check("friction score 0-100", 0 <= data["audit"].get("friction_score", -1) <= 100)
        check("sandbox routes PH channels", data["audit"].get("channels", [None])[0] == "messenger", str(data["audit"].get("channels")))

    code, body, _ = req("/api/health")
    check("health endpoint", code == 200)
    check("version is 7.1.2", json.loads(body).get("version") == "7.1.2")

    # 3. Zero-key auth: provision, OTP single use, cookie, me
    code, body, _ = req("/api/admin/users/provision", "POST",
                        {"email": qa_free, "plan": "FREE", "max_devices": 2},
                        headers={"x-admin-secret": ADMIN_SECRET})
    check("provision user", code == 200, body[:200])
    prov = json.loads(body)
    otp_code = prov.get("otp_code")
    check("provision returns OTP", otp_code is not None and len(str(otp_code)) == 6, str(otp_code))
    check("provision returns magic_url", prov.get("magic_url") is not None)

    code, body, headers = req("/api/auth/verify", "POST", {"email": qa_free, "code": otp_code})
    check("OTP verify first use", code == 200, body[:200])
    session_cookie = cookie_from(headers)
    check("HttpOnly cookie set", "HttpOnly" in str(headers.get("Set-Cookie", headers.get("set-cookie", ""))))

    code, body, _ = req("/api/auth/verify", "POST", {"email": qa_free, "code": otp_code})
    check("OTP second use fails", code != 200, str(code))

    code, body, _ = req(f"/api/auth/me?email={qa_free}", headers={"Cookie": session_cookie})
    check("auth me", code == 200, body[:200])
    me = json.loads(body)
    check("auth me reports feature flags", "feature_flags" in me)
    check("auth me reports god tier limit", me.get("god_tier_limit") == 0, str(me.get("god_tier_limit")))

    # 4. Device code flow
    code, body, _ = req("/api/auth/device/start", "POST", {"device_id": f"qa-device-{ts}"})
    check("device start", code == 200, body[:200])
    dc = json.loads(body)
    device_code = dc.get("device_code")
    user_code = dc.get("user_code")
    check("device code returned", device_code is not None)
    check("user code is RS-prefixed", str(user_code).startswith("RS-"), str(user_code))

    code, body, _ = req("/api/auth/device/approve", "POST",
                        {"user_code": user_code, "email": qa_free}, headers={"Cookie": session_cookie})
    check("device approve", code == 200, body[:200])

    code, body, _ = req("/api/auth/device/poll", "POST", {"device_code": device_code})
    check("device poll approved", code == 200, body[:200])
    check("device token returned", "device_token" in json.loads(body))

    # 5. Multi-branch: provision OWNER, mint branch, mint member, summary
    code, body, _ = req("/api/admin/users/provision", "POST",
                        {"email": qa_owner, "plan": "OWNER", "max_devices": 5},
                        headers={"x-admin-secret": ADMIN_SECRET})
    check("owner provision", code == 200, body[:200])
    owner_otp = json.loads(body).get("otp_code")
    code, body, headers = req("/api/auth/verify", "POST", {"email": qa_owner, "code": owner_otp})
    check("owner verify", code == 200, body[:200])
    owner_cookie = cookie_from(headers)
    oq = f"?email={qa_owner}"

    code, body, _ = req("/api/branches/mint" + oq, "POST",
                        {"name": "QA PH Branch", "region_code": "PH", "commission_split_pct": 20},
                        headers={"Cookie": owner_cookie})
    check("branch mint", code == 200, body[:200])
    branch = json.loads(body)
    branch_id = branch.get("branch_id")
    check("branch id returned", branch_id is not None, str(branch_id))
    check("branch PH channels", branch.get("branch", {}).get("default_channels", [None])[0] == "messenger")

    member_email = f"qa_rep_{ts}@rentagone.test"
    code, body, _ = req("/api/branches/members" + oq, "POST",
                        {"branch_id": branch_id, "email": member_email, "role": "rep"},
                        headers={"Cookie": owner_cookie})
    check("branch member mint", code == 200, body[:200])
    member = json.loads(body)
    member_otp = member.get("otp_code")
    check("member OTP returned", member_otp is not None and len(str(member_otp)) == 6)
    code, body, headers = req("/api/auth/verify", "POST", {"email": member_email, "code": member_otp})
    check("member verify", code == 200, body[:200])
    member_cookie = cookie_from(headers)
    mq = f"?email={member_email}"

    code, body, _ = req("/api/branches/summary" + oq, headers={"Cookie": owner_cookie})
    check("branch summary", code == 200, body[:200])
    check("branch summary lists minted branch", any(b.get("branch_id") == branch_id for b in json.loads(body).get("branches", [])))

    # 6. DNC + batched sync + multi-channel routing + god-tier tagging
    code, body, _ = req("/api/dnc" + mq, "POST", {"domain": "qa-dnc.example", "reason": "qa"},
                        headers={"Cookie": member_cookie})
    check("DNC add", code == 200, body[:200])

    place_id = f"ChIJqa{ts}"
    sync_body = sign({
        "email": member_email,
        "timestamp": iso_now(),
        "nonce": f"nonce-{ts}-1",
        "leads": [
            {"place_id": f"ChIJdnc{ts}", "name": "DNCTarget", "website": "https://qa-dnc.example", "phone": "+639170000001"},
            {"place_id": place_id, "name": "QA Smile Clinic", "website": "https://qa-smile.example",
             "phone": "+639170000002", "country": "Philippines", "track": "Track C",
             "rating": 4.6, "reviews": 55, "followers": 4000, "views": 12000},
        ],
    })
    code, body, _ = req("/api/leads/sync", "POST", sync_body)
    check("lead sync accepted", code == 200, body[:200])
    sync_data = json.loads(body)
    check("DNC domain skipped", sync_data.get("skipped_dnc") == 1, json.dumps(sync_data))
    check("god-tier auto-tagged", sync_data.get("god_tier") >= 1, json.dumps(sync_data))

    # Replay of the same nonce must be rejected.
    replay_ts = int(time.time())
    replay = sign({"email": member_email, "timestamp": iso_now(), "nonce": f"nonce-{replay_ts}-replay",
                   "leads": [{"place_id": f"ChIJr{replay_ts}", "name": "Replay", "website": "https://qa-replay.example"}]})
    first = req("/api/leads/sync", "POST", replay)
    check("first nonce use accepted", first[0] == 200, str(first[0]))
    second = req("/api/leads/sync", "POST", replay)
    check("nonce replay rejected", second[0] == 401, str(second[0]))

    # 7. Pitch, bulk, proof card
    code, body, _ = req("/api/leads/pitch" + mq, "POST",
                        {"business_name": "QA Smile Clinic", "zone": "Manila", "primary_channel": "messenger",
                         "defect_flags": [{"label": "No mobile viewport"}], "language": "taglish"},
                        headers={"Cookie": member_cookie})
    check("pitch compiles", code == 200 and len(json.loads(body).get("initial_pitch", "")) > 10, body[:120])

    code, body, _ = req("/api/leads/bulk" + mq, "POST",
                        {"ids": [99999999], "status": "Pitched"}, headers={"Cookie": member_cookie})
    check("bulk endpoint", code == 200, body[:120])

    proof_id = "pf_" + hashlib.sha256(place_id.encode()).hexdigest()[:16]
    code, body, _ = req("/p/" + proof_id)
    check("proof card serves", code in (200, 403), str(code))
    if code == 200:
        check("proof card has html", "<html" in body)

    # 8. Upgrade request then QA cleanup
    code, body, _ = req("/api/upgrades/request", "POST", {"email": qa_owner, "plan": "AGENCY"})
    check("upgrade request stored", code == 200, body[:120])

    code, body, _ = req("/api/admin/qa/cleanup", "POST", {},
                        headers={"x-admin-secret": ADMIN_SECRET})
    check("qa cleanup", code == 200, body[:120])

    print("\nAll checks passed.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception as e:
        print(f"ERROR: {e}")
        sys.exit(1)
