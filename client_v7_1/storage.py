"""Crash-safe SQLite storage for Android, plus atomic CSV/JSON exporters.

SQLite runs in WAL mode with synchronous=NORMAL so an Android process kill loses
no committed lead. CSV and JSON writes use temp -> flush -> fsync -> os.replace.
The v3 schema adds seen outcomes, a lifetime credit ledger and offer tier fields.
"""

import csv
import hashlib
import io
import json
import os
import sqlite3
import time

import models_niches
from config import atomic_write_text

DB_FILE = "rentagone_leads.db"
BLACKLIST_FILE = "blacklist.txt"
SCHEMA_VERSION = 8

LEAD_FIELDS = [
    "key",
    "place_id",
    "name",
    "model",
    "niche",
    "zone",
    "tier",
    "track",
    "track_note",
    "offer_tier",
    "score",
    "god",
    "rating",
    "reviews",
    "phone",
    "wa_link",
    "fb_url",
    "messenger_link",
    "site_url",
    "proof",
    "address",
    "maps_url",
    "status",
    "note",
    "synced",
    "sheet_synced",
    "discord_sent",
    "source",
    "created_at",
    "updated_at",
    "sales_hook",
    "ad_pixels",
    "cms_platform",
    "email_found",
    "prefilled_wa_pitch",
    "est_monthly_leak",
    "est_monthly_leak_text",
    "currency",
    "ssl_ok",
    "has_booking_widget",
    "has_whatsapp_widget",
    "missing_ai_schema",
    "schema_types",
    "mobile_ready",
    "http_status",
    "defects",
    "instagram_url",
    "tiktok_url",
    "site_health_score",
    "site_load_seconds",
    "conversion_path",
    "is_modern",
    "off_maps",
    "followers",
    "views",
    "comments",
    "local_alpha",
    "friction_score",
    "friction_max",
    "leak_summary",
    "leak_codes",
    "leak_evidence",
    "leak_count",
    "capability_tier",
    "locked",
    "teaser",
    "follower_bucket",
    "recommended_offer",
    "pitch_variant",
    "follow_up_day",
    "last_contact_at",
]

CSV_COLUMNS = [
    "Name",
    "Model",
    "Niche",
    "Zone",
    "Tier",
    "Track",
    "Offer_Tier",
    "Score",
    "Rating",
    "Reviews",
    "Phone",
    "WA_Link",
    "FB_URL",
    "Messenger_Link",
    "Proof",
    "Address",
    "Place_ID",
    "Status",
    "Locked_At",
]

CREDIT_PROVIDERS = (
    "serper_maps_calls",
    "serper_organic_calls",
    "serpapi_maps_calls",
    "serpapi_organic_calls",
    "zero_cost_calls",
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS leads (
    key TEXT PRIMARY KEY,
    place_id TEXT,
    name TEXT NOT NULL,
    model TEXT,
    niche TEXT,
    zone TEXT,
    tier TEXT,
    track TEXT,
    track_note TEXT,
    offer_tier TEXT,
    score INTEGER DEFAULT 0,
    god INTEGER DEFAULT 0,
    rating REAL DEFAULT 0,
    reviews INTEGER DEFAULT 0,
    phone TEXT,
    wa_link TEXT,
    fb_url TEXT,
    messenger_link TEXT,
    site_url TEXT,
    proof TEXT,
    address TEXT,
    maps_url TEXT,
    status TEXT DEFAULT 'LOCKED',
    note TEXT,
    synced INTEGER DEFAULT 0,
    sheet_synced INTEGER DEFAULT 0,
    discord_sent INTEGER DEFAULT 0,
    source TEXT,
    created_at TEXT,
    updated_at TEXT,
    sales_hook TEXT,
    ad_pixels TEXT,
    cms_platform TEXT,
    email_found TEXT,
    prefilled_wa_pitch TEXT,
    est_monthly_leak INTEGER DEFAULT 0,
    est_monthly_leak_text TEXT,
    currency TEXT,
    ssl_ok INTEGER,
    has_booking_widget INTEGER,
    has_whatsapp_widget INTEGER,
    missing_ai_schema INTEGER,
    schema_types TEXT,
    mobile_ready INTEGER,
    http_status INTEGER,
    defects TEXT,
    instagram_url TEXT,
    tiktok_url TEXT,
    site_health_score INTEGER DEFAULT 0,
    site_load_seconds REAL DEFAULT 0,
    conversion_path TEXT,
    is_modern INTEGER DEFAULT 0,
    off_maps INTEGER DEFAULT 0,
    followers INTEGER DEFAULT 0,
    views INTEGER DEFAULT 0,
    comments INTEGER DEFAULT 0,
    local_alpha TEXT,
    friction_score INTEGER DEFAULT 0,
    friction_max INTEGER DEFAULT 100,
    leak_summary TEXT,
    leak_codes TEXT,
    leak_evidence TEXT,
    leak_count INTEGER DEFAULT 0,
    capability_tier TEXT,
    locked INTEGER DEFAULT 0,
    teaser TEXT,
    follower_bucket TEXT,
    recommended_offer TEXT,
    pitch_variant TEXT,
    follow_up_day INTEGER DEFAULT 0,
    last_contact_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
CREATE INDEX IF NOT EXISTS idx_leads_score ON leads(score DESC);
CREATE TABLE IF NOT EXISTS seen (
    key TEXT PRIMARY KEY,
    place_id TEXT,
    outcome TEXT DEFAULT 'SKIPPED',
    first_seen TEXT,
    updated_at TEXT
);
CREATE TABLE IF NOT EXISTS credits (
    provider TEXT PRIMARY KEY,
    calls INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT
);
CREATE TABLE IF NOT EXISTS district_yield (
    market TEXT NOT NULL,
    zone TEXT NOT NULL,
    swept INTEGER DEFAULT 0,
    accepted INTEGER DEFAULT 0,
    website_opportunity_yield REAL DEFAULT 0,
    updated_at TEXT,
    PRIMARY KEY (market, zone)
);
"""

VALID_STATUSES = ["LOCKED", "QUEUED_WAVE", "PITCHED", "CONTACTED", "REPLIED", "DEMO_SENT", "CLOSED"]


def now():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def lead_key(lead):
    """Stable identity: place_id if present, else name + phone + zone."""
    place_id = str(lead.get("place_id") or "").strip()
    if place_id:
        return "pid:" + place_id
    name = str(lead.get("name") or "").strip().lower()
    phone = "".join(ch for ch in str(lead.get("phone") or "") if ch.isdigit())
    zone = str(lead.get("zone") or "").strip().lower()
    # A blinded cloud row has no name or phone, so the teaser text carries its
    # identity. Without this, every locked row in a zone would share one key.
    teaser = str(lead.get("teaser") or "").strip().lower()
    seed = name + "|" + phone + "|" + zone + "|" + teaser
    return "key:" + hashlib.sha1(seed.encode("utf-8")).hexdigest()[:16]


def _resolve(path, base_dir=None):
    if os.path.isabs(path):
        return path
    return os.path.join(base_dir or os.getcwd(), path)


def _phone_digits(value):
    return "".join(ch for ch in str(value or "") if ch.isdigit())


class Store:
    def __init__(self, path=DB_FILE, base_dir=None):
        self.path = _resolve(path, base_dir)
        self.conn = sqlite3.connect(self.path, timeout=30)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.conn.execute("PRAGMA busy_timeout=30000")
        self.conn.executescript(SCHEMA)
        self._upgrade_columns()
        self.conn.commit()

    def _table_columns(self, table):
        try:
            return {row[1] for row in self.conn.execute("PRAGMA table_info(" + table + ")")}
        except sqlite3.Error:
            return set()

    def _upgrade_columns(self):
        """Add v7 columns to a database created by an earlier build."""
        for field, ddl in (
            ("offer_tier", "ALTER TABLE leads ADD COLUMN offer_tier TEXT"),
            ("messenger_link", "ALTER TABLE leads ADD COLUMN messenger_link TEXT"),
            ("sheet_synced", "ALTER TABLE leads ADD COLUMN sheet_synced INTEGER DEFAULT 0"),
            ("discord_sent", "ALTER TABLE leads ADD COLUMN discord_sent INTEGER DEFAULT 0"),
            ("sales_hook", "ALTER TABLE leads ADD COLUMN sales_hook TEXT"),
            ("ad_pixels", "ALTER TABLE leads ADD COLUMN ad_pixels TEXT"),
            ("cms_platform", "ALTER TABLE leads ADD COLUMN cms_platform TEXT"),
            ("email_found", "ALTER TABLE leads ADD COLUMN email_found TEXT"),
            ("prefilled_wa_pitch", "ALTER TABLE leads ADD COLUMN prefilled_wa_pitch TEXT"),
            ("est_monthly_leak", "ALTER TABLE leads ADD COLUMN est_monthly_leak INTEGER DEFAULT 0"),
            ("est_monthly_leak_text", "ALTER TABLE leads ADD COLUMN est_monthly_leak_text TEXT"),
            ("currency", "ALTER TABLE leads ADD COLUMN currency TEXT"),
            ("ssl_ok", "ALTER TABLE leads ADD COLUMN ssl_ok INTEGER"),
            ("has_booking_widget", "ALTER TABLE leads ADD COLUMN has_booking_widget INTEGER"),
            ("has_whatsapp_widget", "ALTER TABLE leads ADD COLUMN has_whatsapp_widget INTEGER"),
            ("missing_ai_schema", "ALTER TABLE leads ADD COLUMN missing_ai_schema INTEGER"),
            ("schema_types", "ALTER TABLE leads ADD COLUMN schema_types TEXT"),
            ("mobile_ready", "ALTER TABLE leads ADD COLUMN mobile_ready INTEGER"),
            ("http_status", "ALTER TABLE leads ADD COLUMN http_status INTEGER"),
            ("defects", "ALTER TABLE leads ADD COLUMN defects TEXT"),
            ("instagram_url", "ALTER TABLE leads ADD COLUMN instagram_url TEXT"),
            ("tiktok_url", "ALTER TABLE leads ADD COLUMN tiktok_url TEXT"),
            ("site_health_score", "ALTER TABLE leads ADD COLUMN site_health_score INTEGER DEFAULT 0"),
            ("site_load_seconds", "ALTER TABLE leads ADD COLUMN site_load_seconds REAL DEFAULT 0"),
            ("conversion_path", "ALTER TABLE leads ADD COLUMN conversion_path TEXT"),
            ("is_modern", "ALTER TABLE leads ADD COLUMN is_modern INTEGER DEFAULT 0"),
            ("off_maps", "ALTER TABLE leads ADD COLUMN off_maps INTEGER DEFAULT 0"),
            ("followers", "ALTER TABLE leads ADD COLUMN followers INTEGER DEFAULT 0"),
            ("views", "ALTER TABLE leads ADD COLUMN views INTEGER DEFAULT 0"),
            ("comments", "ALTER TABLE leads ADD COLUMN comments INTEGER DEFAULT 0"),
            ("local_alpha", "ALTER TABLE leads ADD COLUMN local_alpha TEXT"),
            ("friction_score", "ALTER TABLE leads ADD COLUMN friction_score INTEGER DEFAULT 0"),
            ("friction_max", "ALTER TABLE leads ADD COLUMN friction_max INTEGER DEFAULT 100"),
            ("leak_summary", "ALTER TABLE leads ADD COLUMN leak_summary TEXT"),
            ("leak_codes", "ALTER TABLE leads ADD COLUMN leak_codes TEXT"),
            ("leak_evidence", "ALTER TABLE leads ADD COLUMN leak_evidence TEXT"),
            ("leak_count", "ALTER TABLE leads ADD COLUMN leak_count INTEGER DEFAULT 0"),
            ("capability_tier", "ALTER TABLE leads ADD COLUMN capability_tier TEXT"),
            ("locked", "ALTER TABLE leads ADD COLUMN locked INTEGER DEFAULT 0"),
            ("teaser", "ALTER TABLE leads ADD COLUMN teaser TEXT"),
            ("follower_bucket", "ALTER TABLE leads ADD COLUMN follower_bucket TEXT"),
            ("recommended_offer", "ALTER TABLE leads ADD COLUMN recommended_offer TEXT"),
            ("pitch_variant", "ALTER TABLE leads ADD COLUMN pitch_variant TEXT"),
            ("follow_up_day", "ALTER TABLE leads ADD COLUMN follow_up_day INTEGER DEFAULT 0"),
            ("last_contact_at", "ALTER TABLE leads ADD COLUMN last_contact_at TEXT"),
        ):
            if field not in self._table_columns("leads"):
                try:
                    self.conn.execute(ddl)
                except sqlite3.Error:
                    pass
        seen_columns = self._table_columns("seen")
        for field, ddl in (
            ("place_id", "ALTER TABLE seen ADD COLUMN place_id TEXT"),
            ("outcome", "ALTER TABLE seen ADD COLUMN outcome TEXT DEFAULT 'SKIPPED'"),
            ("updated_at", "ALTER TABLE seen ADD COLUMN updated_at TEXT"),
        ):
            if seen_columns and field not in seen_columns:
                try:
                    self.conn.execute(ddl)
                except sqlite3.Error:
                    pass

    def close(self):
        try:
            self.conn.commit()
            self.conn.close()
        except sqlite3.Error:
            pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    # ---- seen cache with outcomes ----------------------------------
    def mark_seen(self, keys, outcome="SKIPPED", place_ids=None):
        stamp = now()
        rows = [(str(key), stamp) for key in keys if key]
        if not rows:
            return
        place_ids = place_ids or {}
        self.conn.executemany(
            "INSERT OR IGNORE INTO seen(key, outcome, first_seen, updated_at) VALUES(?, ?, ?, ?)",
            [(key, outcome, stamp, stamp) for key, _ in rows],
        )
        self.conn.executemany(
            "UPDATE seen SET outcome = ?, place_id = COALESCE(?, place_id), updated_at = ? WHERE key = ?",
            [(outcome, place_ids.get(key), stamp, key) for key, _ in rows],
        )
        self.conn.commit()

    def mark_outcome(self, key, place_id="", outcome="SKIPPED"):
        stamp = now()
        self.conn.execute(
            "INSERT INTO seen(key, place_id, outcome, first_seen, updated_at) VALUES(?, ?, ?, ?, ?) "
            "ON CONFLICT(key) DO UPDATE SET outcome = excluded.outcome, "
            "place_id = COALESCE(excluded.place_id, seen.place_id), updated_at = excluded.updated_at",
            (str(key), str(place_id or ""), outcome, stamp, stamp),
        )
        self.conn.commit()

    def seen_outcomes(self):
        """Map key and pid: forms to their outcome so the sweep can skip fast."""
        result = {}
        for row in self.conn.execute("SELECT key, place_id, outcome FROM seen"):
            outcome = str(row["outcome"] or "SKIPPED").upper()
            result[row["key"]] = outcome
            if row["place_id"]:
                result["pid:" + str(row["place_id"])] = outcome
        return result

    def seen_keys(self):
        seen = set(self.seen_outcomes().keys())
        for row in self.conn.execute("SELECT key, place_id FROM leads"):
            seen.add(row["key"])
            if row["place_id"]:
                seen.add("pid:" + row["place_id"])
        return seen

    def is_seen(self, key):
        row = self.conn.execute("SELECT 1 FROM seen WHERE key = ?", (key,)).fetchone()
        if row:
            return True
        return self.conn.execute("SELECT 1 FROM leads WHERE key = ?", (key,)).fetchone() is not None

    def clear_seen(self):
        self.conn.execute("DELETE FROM seen")
        self.conn.commit()

    def clear_skipped(self):
        cursor = self.conn.execute("DELETE FROM seen WHERE upper(outcome) = 'SKIPPED'")
        self.conn.commit()
        return cursor.rowcount

    # ---- credit ledger ---------------------------------------------
    def increment_credit(self, provider, amount=1):
        name = str(provider or "").strip()
        if not name:
            return
        self.conn.execute(
            "INSERT INTO credits(provider, calls) VALUES(?, ?) "
            "ON CONFLICT(provider) DO UPDATE SET calls = calls + excluded.calls",
            (name, int(amount)),
        )
        self.conn.commit()

    def credit_totals(self):
        totals = {name: 0 for name in CREDIT_PROVIDERS}
        for row in self.conn.execute("SELECT provider, calls FROM credits"):
            totals[str(row["provider"])] = int(row["calls"] or 0)
        return totals

    # ---- meta / checkpoints ----------------------------------------
    def set_meta(self, key, value):
        self.conn.execute(
            "INSERT INTO meta(key, value) VALUES(?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (str(key), json.dumps(value, ensure_ascii=False)),
        )
        self.conn.commit()

    def get_meta(self, key, default=None):
        row = self.conn.execute("SELECT value FROM meta WHERE key = ?", (str(key),)).fetchone()
        if not row:
            return default
        try:
            return json.loads(row["value"])
        except (TypeError, ValueError):
            return default

    def delete_meta(self, key):
        self.conn.execute("DELETE FROM meta WHERE key = ?", (str(key),))
        self.conn.commit()

    def backup(self, folder=None, keep=5):
        """Consistent online backup through the SQLite backup API."""
        folder = folder or os.path.dirname(self.path) or "."
        os.makedirs(folder, exist_ok=True)
        stamp = time.strftime("%Y%m%d_%H%M%S")
        dest = os.path.join(folder, "rentagone_leads.backup-" + stamp + ".db")
        target = sqlite3.connect(dest)
        try:
            self.conn.backup(target)
        finally:
            target.close()
        backups = sorted(
            [
                os.path.join(folder, name)
                for name in os.listdir(folder)
                if name.startswith("rentagone_leads.backup-") and name.endswith(".db")
            ],
            key=os.path.getmtime,
        )
        for old in backups[: max(0, len(backups) - int(keep))]:
            try:
                os.remove(old)
            except OSError:
                pass
        return dest

    def integrity(self):
        try:
            row = self.conn.execute("PRAGMA integrity_check").fetchone()
            return str(row[0]) if row else "unknown"
        except sqlite3.Error as err:
            return "error: " + str(err)

    # ---- leads -----------------------------------------------------
    def add_lead(self, lead):
        record = {field: lead.get(field) for field in LEAD_FIELDS}
        record["key"] = lead.get("key") or lead_key(lead)
        record["name"] = str(lead.get("name") or "").strip()
        record["status"] = lead.get("status") or "LOCKED"
        record["score"] = int(lead.get("score") or 0)
        record["rating"] = float(lead.get("rating") or 0)
        record["reviews"] = int(lead.get("reviews") or 0)
        record["place_id"] = lead.get("place_id") or ""
        record["god"] = 1 if lead.get("god") else 0
        record["synced"] = 1 if lead.get("synced") else 0
        record["sheet_synced"] = 1 if (lead.get("sheet_synced") or lead.get("synced")) else 0
        record["discord_sent"] = 1 if lead.get("discord_sent") else 0
        record["created_at"] = lead.get("created_at") or now()
        record["updated_at"] = now()
        for flag in (
            "ssl_ok", "has_booking_widget", "has_whatsapp_widget", "missing_ai_schema",
            "is_modern", "off_maps", "mobile_ready",
        ):
            value = lead.get(flag)
            record[flag] = None if value is None else (1 if value else 0)
        for field in ("site_health_score", "followers", "views", "comments", "follow_up_day", "locked"):
            try:
                record[field] = int(lead.get(field) or 0)
            except (TypeError, ValueError):
                record[field] = 0
        try:
            record["site_load_seconds"] = float(lead.get("site_load_seconds") or 0)
        except (TypeError, ValueError):
            record["site_load_seconds"] = 0.0
        for list_field in ("ad_pixels", "schema_types", "defects", "leak_codes"):
            value = lead.get(list_field)
            if isinstance(value, (list, tuple)):
                record[list_field] = json.dumps(list(value), ensure_ascii=False)
        evidence = lead.get("leak_evidence")
        if isinstance(evidence, dict):
            record["leak_evidence"] = json.dumps(evidence, ensure_ascii=False)
        for num_field in ("friction_score", "friction_max", "leak_count"):
            try:
                record[num_field] = int(lead.get(num_field) or 0)
            except (TypeError, ValueError):
                record[num_field] = 0
        alpha = lead.get("local_alpha")
        if isinstance(alpha, dict):
            record["local_alpha"] = json.dumps(alpha, ensure_ascii=False)
        elif alpha is not None:
            record["local_alpha"] = str(alpha)
        record["http_status"] = lead.get("http_status") or lead.get("http") or None
        record["est_monthly_leak"] = int(lead.get("est_monthly_leak") or 0)
        exists = self.conn.execute("SELECT 1 FROM leads WHERE key = ?", (record["key"],)).fetchone()
        if exists:
            keep = self.conn.execute(
                "SELECT status, note, created_at, synced, sheet_synced, discord_sent, pitch_variant, "
                "follow_up_day, last_contact_at FROM leads WHERE key = ?",
                (record["key"],),
            ).fetchone()
            record["status"] = keep["status"]
            record["note"] = keep["note"]
            record["created_at"] = keep["created_at"]
            record["synced"] = keep["synced"]
            record["sheet_synced"] = keep["sheet_synced"]
            record["discord_sent"] = keep["discord_sent"]
            record["pitch_variant"] = keep["pitch_variant"] or record["pitch_variant"]
            record["follow_up_day"] = keep["follow_up_day"]
            record["last_contact_at"] = keep["last_contact_at"]
        columns = [field for field in LEAD_FIELDS]
        placeholders = ", ".join("?" for _ in columns)
        updates = ", ".join(field + " = excluded." + field for field in columns if field != "key")
        sql = (
            "INSERT INTO leads (" + ", ".join(columns) + ") VALUES (" + placeholders + ") "
            "ON CONFLICT(key) DO UPDATE SET " + updates
        )
        self.conn.execute(sql, [record[field] for field in columns])
        self.conn.commit()
        return "updated" if exists else "inserted"

    def get(self, key):
        row = self.conn.execute("SELECT * FROM leads WHERE key = ?", (key,)).fetchone()
        return dict(row) if row else None

    def find_by_phone_or_name(self, name=None, phone=None):
        if phone:
            digits = _phone_digits(phone)
            tail = digits[-10:]
            if tail:
                row = self.conn.execute(
                    "SELECT * FROM leads WHERE replace(replace(phone, ' ', ''), '-', '') LIKE ? LIMIT 1",
                    ("%" + tail,),
                ).fetchone()
                if row:
                    return dict(row)
        if name:
            row = self.conn.execute(
                "SELECT * FROM leads WHERE lower(name) = ? LIMIT 1", (str(name).lower(),)
            ).fetchone()
            if row:
                return dict(row)
        return None

    def leads_by_phone_digits(self, digits):
        tail = _phone_digits(digits)[-10:]
        if not tail:
            return []
        rows = self.conn.execute(
            "SELECT * FROM leads WHERE replace(replace(replace(phone, ' ', ''), '-', ''), '+', '') LIKE ?",
            ("%" + tail,),
        )
        return [dict(row) for row in rows]

    def all_leads(self, status=None, track=None, god_only=False, min_score=0, limit=500, offset=0):
        clauses = ["COALESCE(score, 0) >= ?"]
        params = [int(min_score)]
        if status and status != "ALL":
            if isinstance(status, (list, tuple)):
                clauses.append("status IN (" + ", ".join("?" for _ in status) + ")")
                params.extend(status)
            else:
                clauses.append("status = ?")
                params.append(status)
        if track and track != "ALL":
            clauses.append("track = ?")
            params.append(track)
        if god_only:
            clauses.append("god = 1")
        sql = (
            "SELECT * FROM leads WHERE "
            + " AND ".join(clauses)
            + " ORDER BY COALESCE(score, 0) DESC, COALESCE(reviews, 0) DESC LIMIT ? OFFSET ?"
        )
        params.append(int(limit))
        params.append(int(offset))
        return [dict(row) for row in self.conn.execute(sql, params)]

    def _search_parts(self, term):
        like = "%" + str(term or "").strip().lower() + "%"
        digits = _phone_digits(term)
        clause = (
            "(lower(name) LIKE ? OR phone LIKE ? OR lower(zone) LIKE ? "
            "OR lower(address) LIKE ? OR lower(niche) LIKE ? OR lower(status) LIKE ?"
        )
        params = [like, like, like, like, like, like]
        if digits:
            clause += " OR replace(replace(replace(phone, ' ', ''), '-', ''), '+', '') LIKE ?"
            params.append("%" + digits + "%")
        clause += ")"
        return clause, params

    def search_leads(self, term, limit=100, offset=0):
        clause, params = self._search_parts(term)
        sql = (
            "SELECT * FROM leads WHERE "
            + clause
            + " ORDER BY COALESCE(score, 0) DESC, COALESCE(reviews, 0) DESC LIMIT ? OFFSET ?"
        )
        params.extend([int(limit), int(offset)])
        return [dict(row) for row in self.conn.execute(sql, params)]

    def count_leads(self, term=None):
        if term:
            clause, params = self._search_parts(term)
            row = self.conn.execute("SELECT COUNT(*) AS n FROM leads WHERE " + clause, params).fetchone()
        else:
            row = self.conn.execute("SELECT COUNT(*) AS n FROM leads").fetchone()
        return int(row["n"]) if row else 0

    def top_wave(self, count=5):
        sql = (
            "SELECT * FROM leads WHERE status = 'LOCKED' AND (god = 1 OR track = 'Track A') "
            "ORDER BY god DESC, score DESC, reviews DESC LIMIT ?"
        )
        return [dict(row) for row in self.conn.execute(sql, (int(count),))]

    def update_status(self, key, status, note=None, blacklist_path=BLACKLIST_FILE):
        status = str(status or "").upper()
        if status not in VALID_STATUSES:
            raise ValueError("invalid status: " + status)
        lead = self.get(key)
        if not lead:
            raise KeyError("lead not found: " + key)
        stamp = now()
        self.conn.execute(
            "UPDATE leads SET status = ?, note = COALESCE(?, note), updated_at = ?, "
            "last_contact_at = CASE WHEN ? IN ('PITCHED', 'CONTACTED', 'REPLIED', 'DEMO_SENT', 'CLOSED') "
            "THEN ? ELSE last_contact_at END WHERE key = ?",
            (status, note, stamp, status, stamp, key),
        )
        self.conn.execute("UPDATE leads SET synced = 0 WHERE key = ?", (key,))
        self.conn.commit()
        lead = self.get(key)
        if status in ("PITCHED", "REPLIED", "DEMO_SENT", "CLOSED"):
            add_to_blacklist(lead.get("name"), lead.get("phone"), path=blacklist_path)
        return lead

    def set_pitch_variant(self, key, variant):
        self.conn.execute(
            "UPDATE leads SET pitch_variant = ?, updated_at = ? WHERE key = ?",
            (str(variant or "P1"), now(), key),
        )
        self.conn.commit()
        return self.get(key)

    def bulk_status(self, keys, status, note=None):
        status = str(status or "").upper()
        if status not in VALID_STATUSES:
            raise ValueError("invalid status: " + status)
        changed = []
        for key in keys or []:
            lead = self.get(key)
            if not lead:
                continue
            stamp = now()
            contact = stamp if status in ("PITCHED", "CONTACTED", "REPLIED", "DEMO_SENT", "CLOSED") else None
            self.conn.execute(
                "UPDATE leads SET status = ?, note = COALESCE(?, note), updated_at = ?, "
                "last_contact_at = COALESCE(?, last_contact_at) WHERE key = ?",
                (status, note, stamp, contact, key),
            )
            self.conn.execute("UPDATE leads SET synced = 0 WHERE key = ?", (key,))
            changed.append(key)
        self.conn.commit()
        return changed

    def filter_leads(self, name, limit=500):
        """Batch filters used by the [T] tagger and [F] follow-up queue."""
        filters = {
            "track_c": "track = 'Track C'",
            "god": "god = 1",
            "pixels": "COALESCE(ad_pixels, '') NOT IN ('', '[]', 'none')",
            "no_booking": "COALESCE(has_booking_widget, 0) = 0 AND COALESCE(site_url, '') != ''",
        }
        clause = filters.get(str(name or "").strip().lower())
        if not clause:
            return []
        rows = self.conn.execute(
            "SELECT * FROM leads WHERE " + clause + " ORDER BY COALESCE(score, 0) DESC LIMIT ?",
            (int(limit),),
        )
        return [dict(row) for row in rows]

    def followup_queue(self, nudge_days=(3, 7), limit=500):
        """Return contacted leads due for a Day 3 or Day 7 bump."""
        import datetime as _dt

        rows = self.conn.execute(
            "SELECT * FROM leads WHERE status IN ('PITCHED', 'CONTACTED') "
            "ORDER BY COALESCE(last_contact_at, updated_at, created_at) ASC LIMIT ?",
            (int(limit),),
        )
        buckets = {int(day): [] for day in nudge_days}
        today = _dt.datetime.now(_dt.timezone.utc)
        for row in rows:
            lead = dict(row)
            stamp = lead.get("last_contact_at") or lead.get("updated_at") or lead.get("created_at")
            try:
                when = _dt.datetime.strptime(str(stamp)[:19], "%Y-%m-%d %H:%M:%S").replace(
                    tzinfo=_dt.timezone.utc
                )
            except ValueError:
                continue
            age = (today - when).days
            due = [day for day in sorted(buckets) if age >= day]
            if due:
                day = due[-1]
                lead["follow_up_day"] = day
                lead["days_since_contact"] = age
                buckets[day].append(lead)
        return buckets

    def mark_followup(self, key, day):
        self.conn.execute(
            "UPDATE leads SET follow_up_day = ?, last_contact_at = ?, synced = 0, updated_at = ? WHERE key = ?",
            (int(day or 0), now(), now(), key),
        )
        self.conn.commit()
        return self.get(key)

    def pitch_leaderboard(self):
        rows = self.conn.execute(
            "SELECT COALESCE(NULLIF(pitch_variant, ''), 'P1') AS variant, COUNT(*) AS total, "
            "SUM(CASE WHEN status IN ('REPLIED', 'DEMO_SENT', 'CLOSED') THEN 1 ELSE 0 END) AS replies, "
            "SUM(CASE WHEN status IN ('DEMO_SENT', 'CLOSED') THEN 1 ELSE 0 END) AS demos, "
            "SUM(CASE WHEN status = 'CLOSED' THEN 1 ELSE 0 END) AS closed "
            "FROM leads GROUP BY variant ORDER BY variant"
        )
        board = []
        for row in rows:
            total = int(row["total"] or 0)
            replies = int(row["replies"] or 0)
            demos = int(row["demos"] or 0)
            closed = int(row["closed"] or 0)
            board.append(
                {
                    "variant": row["variant"],
                    "total": total,
                    "replies": replies,
                    "demos": demos,
                    "closed": closed,
                    "reply_rate": round((replies / total) * 100, 1) if total else 0.0,
                    "demo_rate": round((demos / total) * 100, 1) if total else 0.0,
                    "close_rate": round((closed / total) * 100, 1) if total else 0.0,
                }
            )
        return sorted(board, key=lambda item: (item["close_rate"], item["demo_rate"], item["reply_rate"]), reverse=True)

    def pending(self, limit=200):
        rows = self.conn.execute(
            "SELECT * FROM leads WHERE synced = 0 ORDER BY created_at ASC LIMIT ?", (int(limit),)
        )
        return [dict(row) for row in rows]

    def mark_synced(self, keys):
        rows = [(str(key),) for key in keys if key]
        if not rows:
            return
        self.conn.executemany(
            "UPDATE leads SET synced = 1, sheet_synced = 1 WHERE key = ?", rows
        )
        self.conn.commit()

    def mark_sheet_synced(self, keys):
        return self.mark_synced(keys)

    def mark_discord_sent(self, keys):
        rows = [(str(key),) for key in keys if key]
        if not rows:
            return
        self.conn.executemany("UPDATE leads SET discord_sent = 1 WHERE key = ?", rows)
        self.conn.commit()

    def record_district_yield(self, market, zone, swept, accepted, opportunity=0.0):
        swept = max(0, int(swept or 0))
        accepted = max(0, int(accepted or 0))
        rate = (float(accepted) / float(swept)) if swept else 0.0
        previous = self.conn.execute(
            "SELECT swept, accepted FROM district_yield WHERE market = ? AND zone = ?",
            (str(market), str(zone)),
        ).fetchone()
        total_swept = swept + (int(previous["swept"] or 0) if previous else 0)
        total_accepted = accepted + (int(previous["accepted"] or 0) if previous else 0)
        cumulative = (float(total_accepted) / float(total_swept)) if total_swept else rate
        self.conn.execute(
            "INSERT INTO district_yield(market, zone, swept, accepted, website_opportunity_yield, updated_at) "
            "VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(market, zone) DO UPDATE SET "
            "swept = excluded.swept, accepted = excluded.accepted, "
            "website_opportunity_yield = excluded.website_opportunity_yield, updated_at = excluded.updated_at",
            (str(market), str(zone), total_swept, total_accepted, round(cumulative, 4), now()),
        )
        self.conn.commit()
        return {
            "market": str(market),
            "zone": str(zone),
            "swept": total_swept,
            "accepted": total_accepted,
            "website_opportunity_yield": round(cumulative, 4),
            "opportunity": float(opportunity or 0),
        }

    def district_yield(self, market=None):
        if market:
            rows = self.conn.execute(
                "SELECT * FROM district_yield WHERE market = ? ORDER BY website_opportunity_yield DESC",
                (str(market),),
            )
        else:
            rows = self.conn.execute(
                "SELECT * FROM district_yield ORDER BY website_opportunity_yield DESC"
            )
        return [dict(row) for row in rows]

    def stats(self):
        def count(where="", params=()):
            row = self.conn.execute("SELECT COUNT(*) AS n FROM leads " + where, params).fetchone()
            return int(row["n"])

        data = {
            "total": count(),
            "locked": count("WHERE status = 'LOCKED'"),
            "queued": count("WHERE status = 'QUEUED_WAVE'"),
            "pitched": count("WHERE status IN ('PITCHED', 'REPLIED', 'DEMO_SENT', 'CLOSED')"),
            "god": count("WHERE god = 1"),
            "track_a": count("WHERE track = 'Track A'"),
            "track_b": count("WHERE track = 'Track B'"),
            "track_c": count("WHERE track = 'Track C'"),
            "pending_sync": count("WHERE synced = 0"),
        }
        data["by_status"] = {
            row["status"]: int(row["n"])
            for row in self.conn.execute("SELECT status, COUNT(*) AS n FROM leads GROUP BY status")
        }
        return data

    def cleanup_v3(self):
        """Remove sandbox test rows and retag legacy rows for model 1 aesthetic."""
        removed = 0
        try:
            cursor = self.conn.execute(
                "DELETE FROM leads WHERE lower(COALESCE(place_id, '')) LIKE 'sandbox%' "
                "OR lower(COALESCE(name, '')) LIKE '%sandbox%'"
            )
            removed = cursor.rowcount
        except sqlite3.Error:
            removed = 0
        retagged = 0
        try:
            cursor = self.conn.execute(
                "UPDATE leads SET model = ?, niche = ?, synced = 0, updated_at = ? "
                "WHERE lower(COALESCE(model, '')) = 'legacy' OR lower(COALESCE(niche, '')) = 'legacy'",
                ("model 1", "aesthetic", now()),
            )
            retagged = cursor.rowcount
        except sqlite3.Error:
            retagged = 0
        self.conn.commit()
        return {"removed": removed, "retagged": retagged}

    def migrate_legacy(self, leads):
        """Import lead dicts from all_locked_leads.json without data loss."""
        imported = 0
        for item in leads or []:
            name = item.get("name") or item.get("Name") or item.get("title")
            if not name:
                continue
            low_name = str(name).lower()
            place_id = item.get("place_id") or item.get("Place_ID") or ""
            if str(place_id).lower().startswith("sandbox") or "sandbox" in low_name:
                continue
            phone = item.get("phone") or item.get("Phone") or ""
            model = item.get("model") or item.get("Model") or "legacy"
            niche = item.get("niche") or item.get("Niche") or "legacy"
            if str(model).lower() == "legacy" or str(niche).lower() == "legacy":
                model, niche = "model 1", "aesthetic"
            lead = {
                "place_id": place_id,
                "name": name,
                "model": model,
                "niche": niche,
                "zone": item.get("zone") or item.get("Zone") or "",
                "tier": item.get("tier") or item.get("Tier") or "",
                "track": item.get("track") or item.get("Track") or "Track B",
                "track_note": item.get("track_note") or "legacy import",
                "offer_tier": item.get("offer_tier") or item.get("Offer_Tier") or "",
                "score": item.get("score") or item.get("Score") or 0,
                "god": 1 if str(item.get("god") or item.get("GOD") or "").lower() in ("1", "true", "yes") else 0,
                "rating": item.get("rating") or item.get("Rating") or 0,
                "reviews": item.get("reviews") or item.get("Reviews") or 0,
                "phone": phone,
                "wa_link": item.get("wa_link") or item.get("WA_Link") or "",
                "fb_url": item.get("fb_url") or item.get("FB_URL") or "",
                "messenger_link": item.get("messenger_link") or item.get("Messenger_Link") or "",
                "site_url": item.get("site_url") or "",
                "proof": item.get("proof") or item.get("Proof") or "legacy import",
                "address": item.get("address") or item.get("Address") or "",
                "maps_url": item.get("maps_url") or "",
                "status": item.get("status") or item.get("Status") or "LOCKED",
                "note": item.get("note") or "imported from all_locked_leads.json",
                "synced": 0,
                "source": "legacy",
                "created_at": item.get("locked_at") or item.get("Locked_At") or None,
            }
            if lead["status"] not in VALID_STATUSES:
                lead["status"] = "LOCKED"
            self.add_lead(lead)
            self.mark_seen([lead_key(lead)], outcome="LOCKED", place_ids={lead_key(lead): lead["place_id"]})
            imported += 1
        return imported

    # ---- exporters --------------------------------------------------
    def to_sheet_rows(self, leads):
        rows = []
        for lead in leads:
            model = lead.get("model") or ""
            niche = lead.get("niche") or ""
            rows.append(
                [
                    lead.get("name") or "",
                    models_niches.model_name(model) if model else "",
                    models_niches.niche_label(model, niche) if niche else "",
                    lead.get("zone") or "",
                    lead.get("tier") or "",
                    lead.get("track") or "",
                    lead.get("offer_tier") or "",
                    lead.get("score") or 0,
                    lead.get("rating") or 0,
                    lead.get("reviews") or 0,
                    lead.get("phone") or "",
                    lead.get("wa_link") or "",
                    lead.get("fb_url") or "",
                    lead.get("messenger_link") or "",
                    lead.get("proof") or "",
                    lead.get("address") or "",
                    lead.get("place_id") or "",
                    lead.get("status") or "LOCKED",
                    lead.get("created_at") or "",
                ]
            )
        return rows

    def export_csv(self, leads, path):
        try:
            from rentasweep_tui.export_safety import safe_export_value
        except ImportError:
            safe_export_value = lambda value: value
        buffer = io.StringIO()
        writer = csv.writer(buffer, quoting=csv.QUOTE_MINIMAL)
        writer.writerow(CSV_COLUMNS)
        writer.writerows([[safe_export_value(value) for value in row] for row in self.to_sheet_rows(leads)])
        atomic_write_text(path, buffer.getvalue())
        return path

    def export_json(self, leads, path):
        atomic_write_text(path, json.dumps(leads, indent=2, ensure_ascii=False) + "\n")
        return path


# ---- blacklist ------------------------------------------------------
def load_blacklist(path=BLACKLIST_FILE):
    if not os.path.exists(path):
        return set()
    entries = set()
    try:
        with open(path, "r", encoding="utf-8") as fh:
            for line in fh:
                cleaned = line.strip()
                if cleaned:
                    entries.add(cleaned.lower())
    except OSError:
        return set()
    return entries


def blacklist_match(name, phone, path=BLACKLIST_FILE):
    entries = load_blacklist(path)
    if not entries:
        return False
    name_key = str(name or "").strip().lower()
    phone_digits = _phone_digits(phone)
    for entry in entries:
        if name_key and entry == name_key:
            return True
        entry_digits = _phone_digits(entry)
        if entry_digits and phone_digits and entry_digits[-10:] == phone_digits[-10:]:
            return True
    return False


def add_to_blacklist(name, phone, path=BLACKLIST_FILE):
    entries = load_blacklist(path)
    added = []
    for value in (name, phone):
        cleaned = str(value or "").strip()
        if cleaned and cleaned.lower() not in entries:
            entries.add(cleaned.lower())
            added.append(cleaned)
    if added:
        folder = os.path.dirname(os.path.abspath(path)) or "."
        os.makedirs(folder, exist_ok=True)
        with open(path, "a", encoding="utf-8") as fh:
            for item in added:
                fh.write(item + "\n")
            fh.flush()
            os.fsync(fh.fileno())
    return added
