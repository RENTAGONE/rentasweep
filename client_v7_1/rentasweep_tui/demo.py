"""Offline stand ins used by --demo and by the unit tests. Nothing here touches the network.

DemoApi verifies the same HMAC signatures, replay window and nonce rules the Worker documents,
so the real signing code is exercised end to end. Scores use the documented defect weights.
"""

import hashlib
import json
import random
import secrets
import time
from datetime import datetime, timezone

from . import canonical as canon
from .net import ApiError

DEMO_SECRET = "demo-hmac-secret-0000"
DEMO_EMAIL = "demo@rentasweep.local"
DEFECT_WEIGHTS = {"insecure_http": 20, "no_mobile_viewport": 17, "slow_mobile": 14, "no_conversion_path": 22,
                  "no_local_schema": 9, "wasted_ad_pixel": 10, "local_alpha_gap": 8}
CHANNELS = {"PH": ["messenger", "viber", "whatsapp", "call", "email"],
            "BD": ["whatsapp", "messenger", "call", "email"], "IN": ["whatsapp", "messenger", "call", "email"],
            "AE": ["whatsapp", "messenger", "call", "email"], "GB": ["whatsapp", "messenger", "call", "email"],
            "SG": ["whatsapp", "messenger", "call", "email"], "BR": ["whatsapp", "messenger", "call", "email"],
            "US": ["sms", "email", "call", "messenger"], "CA": ["sms", "email", "call", "messenger"],
            "AU": ["sms", "email", "call", "messenger"], "JP": ["line", "email", "call"],
            "TH": ["line", "email", "call"], "TW": ["line", "email", "call"], "VN": ["zalo", "messenger", "call"]}
DIAL_ISO = {"+44": "GB", "+1": "US", "+61": "AU", "+971": "AE", "+65": "SG", "+880": "BD", "+63": "PH", "+91": "IN"}

_PACKS = [
    ("uk_gb", "United Kingdom", "+44", "London", 51.5072, -0.1276, "uk"),
    ("us_general", "United States", "+1", "New York", 40.7128, -74.0060, "us"),
    ("ca_general", "Canada", "+1", "Toronto", 43.6532, -79.3832, "ca"),
    ("au_general", "Australia", "+61", "Sydney", -33.8688, 151.2093, "au"),
    ("ae_dubai", "United Arab Emirates", "+971", "Dubai", 25.2048, 55.2708, "ae"),
    ("sa_riyadh", "Saudi Arabia", "+966", "Riyadh", 24.7136, 46.6753, "sa"),
    ("sg_singapore", "Singapore", "+65", "Singapore", 1.3521, 103.8198, "sg"),
    ("de_germany", "Germany", "+49", "Munich", 48.1351, 11.5820, "de"),
    ("nl_netherlands", "Netherlands", "+31", "Amsterdam", 52.3676, 4.9041, "nl"),
    ("ie_ireland", "Ireland", "+353", "Dublin", 53.3498, -6.2603, "ie"),
    ("dhaka_bd", "Bangladesh", "+880", "Dhaka", 23.8103, 90.4125, "bd"),
    ("ph_manila", "Philippines", "+63", "Metro Manila", 14.5995, 120.9842, "ph"),
    ("nz_newzealand", "New Zealand", "+64", "Auckland", -36.8485, 174.7633, "nz"),
    ("ch_switzerland", "Switzerland", "+41", "Zurich", 47.3769, 8.5417, "ch"),
    ("fr_france", "France", "+33", "Paris", 48.8566, 2.3522, "fr"),
    ("es_spain", "Spain", "+34", "Madrid", 40.4168, -3.7038, "es"),
    ("it_italy", "Italy", "+39", "Milan", 45.4642, 9.1900, "it"),
    ("za_southafrica", "South Africa", "+27", "Johannesburg", -26.2041, 28.0473, "za"),
    ("my_malaysia", "Malaysia", "+60", "Kuala Lumpur", 3.1390, 101.6869, "my"),
    ("qa_qatar", "Qatar", "+974", "Doha", 25.2854, 51.5310, "qa"),
]
_UK_ZONES = ["Harley Street", "Canary Wharf", "Soho", "Kensington", "Shoreditch", "Camden", "Mayfair", "Greenwich"]
_SUFFIX = ["Central", "North", "South", "East", "West", "Old Town", "Harbour", "Midtown"]


def demo_packs():
    """20 preset packs with demo zone names. Real packs arrive from the signed session."""
    packs = []
    for prio, (slug, name, dial, city, lat, lng, gl) in enumerate(_PACKS, 1):
        names = _UK_ZONES if slug == "uk_gb" else ["%s %s" % (city, s) for s in _SUFFIX]
        zones = []
        for i, zname in enumerate(names, 1):
            dlat, dlng = ((i * 37) % 11 - 5) * 0.011, ((i * 53) % 13 - 6) * 0.011
            zones.append({"number": i, "name": zname, "city": city,
                          "coords": "@%.4f,%.4f,15z" % (lat + dlat, lng + dlng),
                          "tier": "Tier-1" if i <= 4 else "Tier-2", "search_radius_km": 3 if i <= 4 else 5})
        packs.append({"slug": slug, "name": name, "gl": gl, "city": city, "country": name, "country_code": dial,
                      "center": "%s,%s" % (lat, lng), "maps_zoom": "11z", "coverage_priority": prio, "zones": zones})
    return packs


_ADJ = ["Acme", "Prime", "Summit", "Harbor", "Bright", "Ironwood", "Northside", "Royal", "Metro", "Evergreen",
        "Pioneer", "Blue Ridge", "Crown", "Lakeside", "Oakhill", "Falcon", "Granite", "Sterling", "Riverbend", "Atlas"]


class DemoProvider:
    name = "demo"

    def __init__(self, delay=0.12):
        self.delay = delay

    def search(self, niche, coords, limit, place=None):
        rng = random.Random("%s|%s" % (niche.lower(), coords))
        label = niche.strip().title() or "Services"
        pool = []
        order = list(range(len(_ADJ)))
        rng.shuffle(order)
        tails = ["", " Co", " Pros", " Group", " and Sons"]
        for i in range(max(limit, 5) + 6):
            name = "%s %s%s" % (_ADJ[order[i % len(order)]], label, tails[(i // len(order)) % len(tails)])
            has_site = rng.random() > 0.14
            slug = "".join(c for c in name.lower() if c.isalnum())
            pool.append({
                "place_id": "demo_%s_%d" % (hashlib.sha1((slug + coords).encode()).hexdigest()[:10], i),
                "business_name": name,
                "phone": "+%s%s" % (rng.choice(["447700", "639170", "88017", "12125"]), rng.randint(100000, 999999)),
                "website": ("https://www.%s%d.example" % (slug[:18], i)) if has_site else "",
                "rating": round(rng.uniform(3.9, 4.9), 1),
                "reviews": rng.randint(4, 260),
                "address": "demo address %d" % i,
            })
        if len(pool) > 3:
            pool.insert(3, dict(pool[1]))  # one repeat so Skipped Duplicates has something to show
        for item in pool:
            time.sleep(self.delay)
            yield item


def demo_audit(url, delay=0.18):
    """Deterministic fake audit facts for a URL. No network."""
    if not url:
        return {}
    time.sleep(delay)
    rng = random.Random(url)
    secure = rng.random() > 0.25
    viewport = rng.random() > 0.3
    path = [p for p in ("form", "tel", "booking", "whatsapp") if rng.random() > 0.6]
    pixels = [p for p in ("Meta Pixel", "Google Tag", "TikTok Pixel") if rng.random() > 0.7]
    return {
        "ssl_ok": secure, "mobile_ready": viewport, "conversion_path": ",".join(path) if path else "none",
        "ad_pixels": pixels, "missing_ai_schema": rng.random() > 0.3, "ttfb_ms": rng.randint(90, 1400),
        "site_load_seconds": round(rng.uniform(0.8, 6.2), 2), "site_bytes": rng.randint(120000, 4200000),
        "homepage_html": "<html><body>demo</body></html>", "website": url,
    }


class DemoApi:
    """Behaves like net.Api for the routes the CLI uses."""

    def __init__(self, fast=False, secret=DEMO_SECRET, now=None, approve_after=4, fail_sync_times=0):
        self.secret = secret
        self.base_url = "https://demo.rentasweep.local"
        self.fast = fast
        self.now = now or time.time
        self.polls = 0
        self.approve_after = approve_after
        self.nonces = set()
        self.leads = {}
        self.calls = []
        self.fail_sync_times = fail_sync_times
        self.dnc = []
        self.last_ms = 42
        self.user_code = "RS-%04d" % random.Random().randint(1000, 9999)

    def get(self, path, query=None):
        return self.request("GET", path, query=query)

    def post(self, path, body=None):
        return self.request("POST", path, body=body)

    def request(self, method, path, body=None, query=None):
        self.calls.append((method, path))
        if not self.fast:
            time.sleep(0.05)
        if method == "GET" and path.startswith("/api/discovery/jobs/"):
            return self._job_detail(path.rsplit("/", 1)[-1])
        route = {"/api/auth/device/start": self._start, "/api/auth/device/poll": self._poll,
                 "/api/session": self._session, "/api/leads/sync": self._sync, "/api/ingest": self._sync,
                 "/api/health": lambda b, q: {"ok": True, "service": "rentasweep", "version": "1.0.0"},
                 "/api/dnc": lambda b, q: self._dnc(method, b, q),
                 "/api/discovery/jobs": lambda b, q: self._jobs(q),
                 "/api/sandbox": lambda b, q: self._sandbox(b),
                 "/api/leads": self._leads}.get(path)
        if not route:
            raise ApiError("NOT_FOUND", "no such route", 404)
        return route(body or {}, query or {})

    def _fresh(self, timestamp, window):
        try:
            stamp = datetime.strptime(timestamp, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp()
        except (TypeError, ValueError):
            raise ApiError("INVALID_INPUT", "bad timestamp", 400)
        if abs(self.now() - stamp) > window:
            raise ApiError("INVALID_INPUT", "timestamp outside the replay window", 400)

    def _start(self, body, query):
        return {"ok": True, "device_code": secrets.token_hex(16), "user_code": self.user_code,
                "device_id": body.get("device_id", ""), "expires_at": "2099-01-01T00:00:00Z"}

    def _poll(self, body, query):
        self.polls += 1
        if self.polls < self.approve_after:
            return {"ok": True, "status": "pending"}
        return {"ok": True, "status": "approved", "device_token": secrets.token_hex(32), "device_secret": self.secret, "device_id": "d3m0" + "0" * 28, "email": DEMO_EMAIL, "plan": "PRO"}

    def _session(self, body, query):
        if not canon.verify(canon.sign_body(body, self.secret), body.get("signature", "")):
            raise ApiError("INVALID_CODE", "bad signature", 401)
        self._fresh(body.get("timestamp"), 900)
        key = "session:" + str(body.get("nonce"))
        if key in self.nonces:
            raise ApiError("NONCE_REPLAY", "nonce replay rejected", 401)
        self.nonces.add(key)
        payload = {"account": {"email": body.get("email"), "name": "Operator", "plan": "PRO", "license_key": "",
                               "referral_code": "RS-DEMO"},
                   "quota": {"plan": "PRO", "limit": 1500, "remaining": 1458, "daily_used": 12, "monthly_used": 42},
                   "unlocked_packs": demo_packs(), "billing_config": {}}
        return {"ok": True, "payload": payload, "signature": canon.sign_payload(payload, self.secret), "latest_version": "1.0.0"}

    def _sync(self, body, query):
        if self.fail_sync_times > 0:
            self.fail_sync_times -= 1
            raise ApiError("INTERNAL", "lead sync failed, retry shortly", 500)
        if not canon.verify(canon.sign_body(body, self.secret), body.get("signature", "")):
            raise ApiError("INVALID_CODE", "bad signature", 401)
        self._fresh(body.get("timestamp"), 120)
        key = "sync:" + str(body.get("nonce"))
        if key in self.nonces:
            raise ApiError("NONCE_REPLAY", "nonce replay rejected", 401)
        self.nonces.add(key)
        leads = body.get("leads") or []
        if len(leads) > 100:
            leads = leads[:100]
        synced = 0
        for lead in leads:
            pid = lead.get("place_id") or lead.get("business_name")
            if pid:
                self.leads[pid] = lead
                synced += 1
        return {"ok": True, "synced": synced, "skipped_dnc": 0, "god_tier": sum(1 for l in leads if self._score(l)[0] >= 70)}

    def _leads(self, body, query):
        params = dict(query)
        if not canon.verify(canon.sign_query(params, self.secret), params.get("signature", "")):
            raise ApiError("INVALID_CODE", "bad signature", 401)
        rows = []
        for pid, lead in list(self.leads.items())[-int(params.get("limit", 100)):]:
            score, defects = self._score(lead)
            iso = DIAL_ISO.get(lead.get("country_code", ""), str(lead.get("country_code", "")).upper()[:2])
            order = CHANNELS.get(iso, ["whatsapp", "email", "call"])
            phone = str(lead.get("phone", ""))
            kind = "MOBILE" if phone.startswith(("+4477", "+6391", "+88017")) else "FIXED_LINE"
            rows.append({"place_id": pid, "business_name": lead.get("business_name"), "friction_score": score,
                         "defect_flags_json": json.dumps([{"code": c, "label": c.replace("_", " ")} for c in defects]),
                         "primary_channel": order[0], "phone_type": kind,
                         "reception_number": phone if kind != "MOBILE" else ""})
        return {"ok": True, "leads": rows, "count": len(rows), "total": len(self.leads)}

    def _dnc(self, method, body, query):
        if method == "GET":
            params = dict(query)
            if not canon.verify(canon.sign_query(params, self.secret), params.get("signature", "")):
                raise ApiError("INVALID_CODE", "bad signature", 401)
            return {"ok": True, "entries": list(self.dnc)}
        if not canon.verify(canon.sign_body(body, self.secret), body.get("signature", "")):
            raise ApiError("INVALID_CODE", "bad signature", 401)
        self._fresh(body.get("timestamp"), 900)
        domain = str(body.get("domain") or "").lower()
        phone = "".join(ch for ch in str(body.get("phone") or "") if ch.isdigit())
        if not domain and not phone:
            raise ApiError("INVALID_INPUT", "domain or phone is required", 400)
        self.dnc.append({"normalized_domain": domain, "phone": phone, "reason": body.get("reason", ""),
                         "created_at": "2099-01-01T00:00:00Z"})
        return {"ok": True, "domain": domain, "phone": phone}

    @staticmethod
    def _demo_job():
        return {"id": 1, "job_type": "discovery", "status": "completed", "location": "Harley Street",
                "category": "roofers", "country": "GB", "mode": "hybrid", "limit": 10,
                "query": "roofers in Harley Street", "provider_used": "demo",
                "provider_attempts": [{"provider": "demo", "status": "ok", "count": 10}],
                "counts": {"returned": 10, "saved": 10}, "error_summary": "",
                "warnings": ["Demo simulator: sample job, not a live discovery run."],
                "created_at": "2099-01-01T00:00:00Z", "updated_at": "2099-01-01T00:00:00Z"}

    def _jobs(self, query):
        params = dict(query)
        if not canon.verify(canon.sign_query(params, self.secret), params.get("signature", "")):
            raise ApiError("INVALID_CODE", "bad signature", 401)
        limit = max(1, min(20, int(params.get("limit", 5) or 5)))
        return {"ok": True, "jobs": [self._demo_job()][:limit]}

    def _job_detail(self, job_id):
        if str(job_id) != "1":
            raise ApiError("NOT_FOUND", "Discovery job not found.", 404)
        job = dict(self._demo_job())
        job["candidates"] = [{"business_name": "Demo Lead", "friction_score": 72, "already_saved": False}]
        return {"ok": True, "job": job}

    def _sandbox(self, body):
        url = str(body.get("url") or "").strip()
        if not url:
            return {"ok": True, "live": False, "sample": True, "note": "No URL supplied: sample preview cards only.", "audit": None}
        return {"ok": True, "live": False, "sample": True,
                "note": "Demo simulator: sample audit, not a live website check.",
                "niche": body.get("niche") or "local services", "city": body.get("city") or "Dhaka",
                "country": body.get("country") or "",
                "audit": {"friction_score": 68, "friction_max": 100, "leak_count": 2,
                          "leak_summary": "Sample only: demo defects, not a live check.",
                          "defect_codes": ["NO_CTA", "NOT_MOBILE"],
                          "money_leaks": [{"code": "NO_CTA", "impact": "Sample only"},
                                          {"code": "NOT_MOBILE", "impact": "Sample only"}],
                          "rules_version": "demo"}}

    @staticmethod
    def _score(lead):
        if not lead.get("website"):
            return 100, ["no_site"]
        defects = []
        if lead.get("ssl_ok") is False:
            defects.append("insecure_http")
        if lead.get("mobile_ready") is False:
            defects.append("no_mobile_viewport")
        if float(lead.get("site_load_seconds") or 0) > 3.5:
            defects.append("slow_mobile")
        no_path = str(lead.get("conversion_path", "none")) in ("none", "")
        if no_path:
            defects.append("no_conversion_path")
        if lead.get("missing_ai_schema"):
            defects.append("no_local_schema")
        if lead.get("ad_pixels") and no_path:
            defects.append("wasted_ad_pixel")
        return min(100, sum(DEFECT_WEIGHTS[d] for d in defects)), defects
