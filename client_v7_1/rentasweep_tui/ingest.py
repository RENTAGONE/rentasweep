"""Lead payloads, the local state file, and the signed sync and read calls."""

import json
import re
import time
from pathlib import Path

from . import canonical as canon
from .net import ApiError
from .settings import atomic_write_json, read_json

SYNC_MAX = 100
BACKOFF = (2, 5, 10)
SEEN_CAP = 5000
# The Worker exposes the batch write as /api/leads/sync, with /api/ingest as an
# alias. /api/leads/batch stays last in the chain for older deployments.
BATCH_PATHS = ("/api/leads/sync", "/api/ingest", "/api/leads/batch")


def _clip(value, size):
    return str(value)[:size] if value not in (None, "") else None


def build_lead(business, facts, place, niche):
    """One lead row using only fields the Worker reads. The CLI never sends proof_id or status."""
    lead = {
        "place_id": business.get("place_id") or None,
        "business_name": _clip(business.get("business_name"), 160),
        "niche": _clip(niche, 80),
        "country": _clip(place.get("country"), 80),
        "country_code": _clip(place.get("country_code") or place.get("iso"), 40),
        "zone": _clip(place.get("name") or (place.get("zone") or {}).get("name"), 80),
        "tier": _clip(place.get("tier"), 20),
        "website": _clip(business.get("website") or facts.get("website"), 300),
        "phone": _clip(business.get("phone"), 40),
        "rating": business.get("rating"),
        "reviews": business.get("reviews"),
    }
    for key in ("ttfb_ms", "conversion_path", "ssl_ok", "mobile_ready", "site_load_seconds",
                "ad_pixels", "missing_ai_schema", "site_bytes", "homepage_html"):
        if key in facts:
            lead[key] = facts[key]
    return {k: v for k, v in lead.items() if v is not None}


class Store:
    """Pending leads, seen place ids and the local DNC list. In memory when path is None."""

    def __init__(self, path=None):
        self.path = Path(path) if path else None
        data = read_json(self.path) if self.path else {}
        self.pending = [x for x in data.get("pending", []) if isinstance(x, dict)]
        self.seen = [str(x) for x in data.get("seen", [])]
        self.dnc_domains = [str(x).lower() for x in data.get("dnc_domains", [])]
        self.dnc_phones = [str(x) for x in data.get("dnc_phones", [])]
        self._seen_set = set(self.seen)

    def save(self):
        if not self.path:
            return
        atomic_write_json(self.path, {
            "version": 1,
            "pending": self.pending,
            "seen": self.seen[-SEEN_CAP:],
            "dnc_domains": self.dnc_domains,
            "dnc_phones": self.dnc_phones,
        }, 0o600)

    def is_seen(self, key):
        return bool(key) and key in self._seen_set

    def mark_seen(self, key):
        if key and key not in self._seen_set:
            self._seen_set.add(key)
            self.seen.append(key)

    def add_dnc(self, domain=None, phone=None):
        if domain:
            d = normalize_domain(domain)
            if d and d not in self.dnc_domains:
                self.dnc_domains.append(d)
        if phone:
            p = normalize_phone(phone)
            if p and p not in self.dnc_phones:
                self.dnc_phones.append(p)

    def is_dnc(self, website="", phone=""):
        return (normalize_domain(website) in self.dnc_domains and bool(normalize_domain(website))) or \
               (normalize_phone(phone) in self.dnc_phones and bool(normalize_phone(phone)))


def normalize_domain(value):
    text = str(value or "").strip().lower()
    text = re.sub(r"^[a-z]+://", "", text)
    text = text.split("/")[0].split("?")[0]
    return re.sub(r"^www\.", "", text)


def normalize_phone(value):
    text = re.sub(r"[^\d+]", "", str(value or ""))
    return text if len(re.sub(r"\D", "", text)) >= 6 else ""


def chunks(items, size=SYNC_MAX):
    for start in range(0, len(items), size):
        yield items[start:start + size]


def sync_leads(api, email, secret, leads, sleep=time.sleep, nonce=canon.new_nonce, now=canon.iso_now, device_id=""):
    """Send leads in batches of at most 100. Returns the server's own counts.

    Every attempt gets a fresh nonce. NONCE_REPLAY retries once. INTERNAL retries after
    2, 5 and 10 seconds. Everything else raises, and nothing is counted locally.
    """
    totals = {"synced": 0, "skipped_dnc": 0, "god_tier": 0, "batches": 0}
    path_index = 0
    for batch in chunks(list(leads)):
        replayed = False
        attempt = 0
        while True:
            body = {"email": email, "leads": batch, "timestamp": now(), "nonce": nonce()}
            if device_id:
                body["device_id"] = str(device_id)
            body["signature"] = canon.sign_body(body, secret)
            try:
                data = api.post(BATCH_PATHS[path_index], body)
            except ApiError as err:
                if err.status == 404 and path_index < len(BATCH_PATHS) - 1:
                    path_index += 1
                    continue
                if err.code == "NONCE_REPLAY" and not replayed:
                    replayed = True
                    continue
                if err.code == "INTERNAL" and attempt < len(BACKOFF):
                    sleep(BACKOFF[attempt])
                    attempt += 1
                    continue
                raise
            for key in ("synced", "skipped_dnc", "god_tier"):
                totals[key] += int(data.get(key) or 0)
            totals["batches"] += 1
            break
    return totals


def fetch_leads(api, email, secret, limit=100, offset=0, track=None, status=None, zone=None, q=None,
                sort=None, website=None, min_rating=None, min_reviews=None, whatsapp=None, reception=None, email_filter=None,
                nonce=canon.new_nonce, now=canon.iso_now, device_id=""):
    """GET /api/leads with a signed query. Returns the response dict."""
    params = {"email": email, "limit": int(limit), "timestamp": now(), "nonce": nonce()}
    if device_id:
        params["device_id"] = str(device_id)
    if offset:
        params["offset"] = int(offset)
    if track:
        params["track"] = track
    if status:
        params["status"] = status
    if zone:
        params["zone"] = zone
    if q:
        params["q"] = q
    if sort:
        params["sort"] = sort
    if website:
        params["website"] = website
    if min_rating:
        params["min_rating"] = float(min_rating)
    if min_reviews:
        params["min_reviews"] = int(min_reviews)
    if whatsapp:
        params["whatsapp"] = whatsapp
    if reception:
        params["reception"] = reception
    if email_filter:
        params["has_email"] = email_filter
    params["signature"] = canon.sign_query(params, secret)
    return api.get("/api/leads", {k: str(v) for k, v in params.items()})


def fetch_dnc(api, email, secret, nonce=canon.new_nonce, now=canon.iso_now, device_id=""):
    """GET /api/dnc with a signed query. The Worker checks signature and email."""
    params = {"email": email, "timestamp": now(), "nonce": nonce()}
    if device_id:
        params["device_id"] = str(device_id)
    params["signature"] = canon.sign_query(params, secret)
    return api.get("/api/dnc", {k: str(v) for k, v in params.items()})


def push_dnc(api, email, secret, domain=None, phone=None, reason="cli", nonce=canon.new_nonce, now=canon.iso_now, device_id=""):
    """POST /api/dnc with a signed body. The Worker checks signature and timestamp."""
    body = {"email": email, "domain": normalize_domain(domain) if domain else "",
            "phone": normalize_phone(phone) if phone else "", "reason": reason,
            "timestamp": now(), "nonce": nonce()}
    if device_id:
        body["device_id"] = str(device_id)
    body["signature"] = canon.sign_body(body, secret)
    return api.post("/api/dnc", body)


def fetch_jobs(api, email, secret, limit=10, nonce=canon.new_nonce, now=canon.iso_now, device_id=""):
    """GET /api/discovery/jobs with a signed query. Returns the job list."""
    params = {"email": email, "limit": int(limit), "timestamp": now(), "nonce": nonce()}
    if device_id:
        params["device_id"] = str(device_id)
    params["signature"] = canon.sign_query(params, secret)
    return api.get("/api/discovery/jobs", {k: str(v) for k, v in params.items()})


def fetch_job(api, email, secret, job_id, nonce=canon.new_nonce, now=canon.iso_now, device_id=""):
    """GET /api/discovery/jobs/<id> with a signed query."""
    params = {"email": email, "timestamp": now(), "nonce": nonce()}
    if device_id:
        params["device_id"] = str(device_id)
    params["signature"] = canon.sign_query(params, secret)
    return api.get("/api/discovery/jobs/%d" % int(job_id), {k: str(v) for k, v in params.items()})


def post_signed(api, email, secret, path, body=None, nonce=canon.new_nonce, now=canon.iso_now, device_id=""):
    """POST a body signed with the device HMAC. Used for discovery job actions."""
    data = dict(body or {})
    data.update({"email": email, "timestamp": now(), "nonce": nonce()})
    if device_id:
        data["device_id"] = str(device_id)
    data["signature"] = canon.sign_body(data, secret)
    return api.post(path, data)


def job_action(api, email, secret, job_id, action, partition_ids=None, max_units=None, device_id=""):
    body = {}
    if partition_ids:
        body["partition_ids"] = list(partition_ids)
    if max_units:
        body["max_units"] = int(max_units)
    return post_signed(api, email, secret, "/api/discovery/jobs/%d/%s" % (int(job_id), action), body, device_id=device_id)


def start_server_discovery(api, email, secret, payload, device_id=""):
    """Start or queue a discovery plan through the shared web/CLI Worker pipeline."""
    return post_signed(api, email, secret, "/api/discovery/jobs", payload, device_id=device_id)


def server_view(row):
    """Normalize one GET /api/leads row into the fields the UI shows."""
    def as_text(value):
        if isinstance(value, str):
            return value
        try:
            return json.dumps(value)
        except (TypeError, ValueError):
            return ""
    defects = as_text(row.get("defect_flags_json") or "").lower()
    score = row.get("friction_score")
    return {
        "place_id": str(row.get("place_id") or ""),
        "name": str(row.get("business_name") or ""),
        "score": int(score) if isinstance(score, (int, float)) else None,
        "channel": str(row.get("primary_channel") or "").lower(),
        "phone_type": str(row.get("phone_type") or "").upper(),
        "has_reception": bool(row.get("reception_number")),
        "ad_burn": "wasted_ad_pixel" in defects,
        "no_site": "no_site" in defects,
        "locked": bool(row.get("locked")),
    }
