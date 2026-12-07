"""Offline test suite for RentaScout by RENTAGONE v7.1.

Run from the repository root:
    python -m unittest discover -s tests -v

Every test is offline. No Serper, SerpApi, DuckDuckGo, Discord, D1 or Cloudflare
call is made. The Worker logic is covered separately by tests/test_worker.mjs.
"""

import hashlib
import hmac
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLIENT = os.path.join(ROOT, "client_v7_1")
sys.path.insert(0, CLIENT)

import discovery  # noqa: E402
import fact_sheet  # noqa: E402
import friction  # noqa: E402
import teaser  # noqa: E402
import track_c  # noqa: E402
import ddgs  # noqa: E402
import verifier  # noqa: E402
from markets import Market  # noqa: E402

DHAKA_PACK = {
    "slug": "dhaka_bd",
    "name": "Dhaka, Bangladesh",
    "gl": "bd",
    "city": "Dhaka",
    "region": "Dhaka Division",
    "country": "Bangladesh",
    "country_code": "+880",
    "currency": "BDT",
    "center": "23.8103,90.4125",
    "zones": [
        {"number": 1, "name": "Banani", "city": "Dhaka", "coords": "@23.79,90.40,15z",
         "tier": "Tier-1", "parent_market": "Bangladesh", "coverage_priority": 1,
         "market_opportunity": 0.9, "website_opportunity": 0.7},
        {"number": 2, "name": "Gulshan", "city": "Dhaka", "coords": "@23.78,90.41,15z",
         "tier": "Tier-1", "parent_market": "Bangladesh", "coverage_priority": 2,
         "market_opportunity": 0.88, "website_opportunity": 0.69},
    ],
}


def read(path):
    with open(os.path.join(ROOT, path), "r", encoding="utf-8") as handle:
        return handle.read()


def walk_files(base):
    for folder, _dirs, files in os.walk(base):
        for name in files:
            yield os.path.join(folder, name)


class TestDashesAndBans(unittest.TestCase):
    def test_no_em_or_en_dash_anywhere(self):
        banned = {"\u2014": "em dash", "\u2013": "en dash"}
        offenders = []
        for path in walk_files(ROOT):
            if "/.git/" in path or path.endswith((".zip", ".png", ".jpg")):
                continue
            try:
                with open(path, "r", encoding="utf-8") as handle:
                    text = handle.read()
            except (UnicodeDecodeError, OSError):
                continue
            for char, label in banned.items():
                if char in text:
                    offenders.append(os.path.relpath(path, ROOT) + " has an " + label)
        self.assertEqual(offenders, [])

    def test_zero_legacy_messaging_references(self):
        marker = "tele" + "gram"
        pattern = re.compile(marker + r"|t\.me/", re.IGNORECASE)
        offenders = []
        for path in walk_files(ROOT):
            if "/.git/" in path or "__pycache__" in path or path.endswith((".zip", ".png", ".jpg")):
                continue
            try:
                with open(path, "r", encoding="utf-8") as handle:
                    text = handle.read()
            except (UnicodeDecodeError, OSError):
                continue
            if pattern.search(text):
                offenders.append(os.path.relpath(path, ROOT))
        self.assertEqual(offenders, [])

    def test_no_forbidden_client_dependencies(self):
        requirements = read("client_v7_1/requirements.txt").lower()
        for banned in ("primp", "curl" + "_cffi"):
            self.assertNotIn(banned, requirements)
        self.assertNotIn("flask", requirements)
        self.assertNotIn("fastapi", requirements)
        self.assertIn("requests", requirements)


class TestTrackCQueries(unittest.TestCase):
    def setUp(self):
        self.market = Market(DHAKA_PACK)

    def test_queries_are_positive_and_localized(self):
        queries = track_c.build_queries(self.market, niches=["dental"], zones=["Banani"])
        self.assertTrue(queries)
        for query in queries:
            self.assertNotIn("-inurl:", query)
            self.assertNotIn("+880", query)
            self.assertTrue(query.startswith("site:facebook.com") or query.startswith("site:instagram.com"))
        joined = " ".join(queries)
        self.assertIn('"017"', joined)
        self.assertIn('"Banani"', joined)

    def test_no_duplicate_center_suffix(self):
        for query in track_c.build_queries(self.market, niches=["dental implant center"], zones=["Banani"]):
            self.assertNotIn("center center", query.lower())
            self.assertNotIn("center Center", query)

    def test_post_and_reel_urls_are_filtered(self):
        for link in (
            "https://facebook.com/clinic/posts/123",
            "https://facebook.com/reel/99",
            "https://instagram.com/p/abc",
            "https://facebook.com/groups/xyz",
        ):
            self.assertEqual(track_c.social_url(link), "")
        self.assertTrue(track_c.social_url("https://facebook.com/smiledental"))

    def test_recent_activity_required(self):
        stale = {"link": "https://facebook.com/oldclinic", "title": "Old Clinic 1.2K followers", "snippet": "since 2019"}
        fresh = {"link": "https://facebook.com/newclinic", "title": "New Clinic 2.4K followers", "snippet": "appointments 2026"}
        self.assertIsNone(track_c.parse_result(stale))
        self.assertIsNotNone(track_c.parse_result(fresh))


class TestDiscovery(unittest.TestCase):
    def test_duplicate_center_token_is_collapsed(self):
        self.assertEqual(discovery.normalize_term("dental implant center Center"), "dental implant center")
        self.assertEqual(discovery.normalize_term("IVF center center"), "IVF center")
        self.assertEqual(discovery.normalize_term("dental clinic  "), "dental clinic")

    def test_one_task_per_term_and_zone(self):
        pockets = [{"name": "Banani", "tier": "Tier-1", "parent_market": "Bangladesh"}]
        tasks = discovery.build_tasks([("aura-medical-flagship", "dental")], pockets)
        queries = [task["query"] for task in tasks]
        self.assertEqual(len(queries), len(set(queries)))
        self.assertEqual(len(tasks), 3)
        for task in tasks:
            self.assertNotIn("Center", task["query"].replace("center", ""))

    def test_unique_results_dedupes(self):
        items = [{"link": "https://a.com"}, {"link": "https://a.com"}, {"link": "https://b.com"}]
        self.assertEqual(len(discovery.unique_results(items)), 2)


class TestLocalListingParser(unittest.TestCase):
    def test_parses_phone_and_address_block(self):
        text = (
            "Smile Dental Studio, House 12 Road 7 Banani, Dhaka. "
            "Phone 01712 345678. 4.6 stars (128 reviews)"
        )
        listing = ddgs.extract_listing(text, title="Smile Dental Studio")
        self.assertIsNotNone(listing)
        self.assertIn("01712", listing["phone"])
        self.assertGreaterEqual(listing["rating"], 4.0)
        self.assertGreaterEqual(listing["reviews"], 100)

    def test_block_without_contact_is_rejected(self):
        self.assertIsNone(ddgs.extract_listing("Best clinic in town, call us today"))

    def test_local_pack_fallback_builds_real_queries(self):
        market = Market(DHAKA_PACK)
        queries = ddgs.local_pack_fallback(market, term="dental clinic", zone="Banani")
        self.assertTrue(queries)
        self.assertIn("Dhaka", " ".join(queries))
        self.assertTrue(all("phone number address" in query for query in queries))

    def test_parse_listings_from_directory_html(self):
        html = """
        <div class="listing">
          <h3>Gulshan Dental Care</h3>
          <p>Plot 5 Road 11 Gulshan, Dhaka 1212</p>
          <p>+880 1812 345678</p>
          <span>4.4 stars</span><span>(86 reviews)</span>
        </div>
        """
        listings = ddgs.parse_listings(html)
        self.assertTrue(listings)
        self.assertIn("Gulshan", listings[0]["address"])


class TestFrictionAudit(unittest.TestCase):
    def perfect(self):
        return {
            "site_url": "https://clinic.example",
            "ssl_ok": True,
            "mobile_ready": True,
            "site_load_seconds": 1.2,
            "conversion_path": "form,booking,whatsapp",
            "missing_ai_schema": False,
            "ad_pixels": [],
        }

    def test_perfect_site_scores_zero(self):
        self.assertEqual(friction.friction_score(self.perfect()), 0)

    def test_no_site_is_maximum_friction(self):
        self.assertEqual(friction.friction_score({"site_url": ""}), 100)

    def test_all_defects_cap_at_one_hundred(self):
        lead = {
            "site_url": "http://clinic.example",
            "ssl_ok": False,
            "mobile_ready": False,
            "site_load_seconds": 6.0,
            "conversion_path": "none",
            "missing_ai_schema": True,
            "ad_pixels": ["Meta Pixel"],
            "local_alpha": {"reviews": 400},
            "reviews": 10,
        }
        self.assertEqual(friction.friction_score(lead), 100)

    def test_leak_summary_is_factual_and_specific(self):
        summary = friction.leak_summary({"site_url": "", "track": "Track C"})
        self.assertIn("No website", summary)
        self.assertIn("Evidence", summary)
        self.assertNotIn("$", summary)

    def test_capability_tiers(self):
        self.assertEqual(friction.capability_tier({"name": "Dhaka Dental Implant Center"}), "High-Ticket Specialist")
        self.assertEqual(friction.capability_tier({"name": "Smile Group", "branch_count": 3}), "Multi-Branch Chain")
        self.assertEqual(
            friction.capability_tier({"name": "Laser Skin Clinic", "branch_count": 2}),
            "High-Ticket Specialist",
        )


class TestScorerIsFactual(unittest.TestCase):
    def test_classify_has_no_revenue_estimate(self):
        import scorer

        lead = scorer.classify({"name": "Smile Dental", "track": "Track A", "rating": 4.6, "reviews": 60, "site_url": ""})
        self.assertEqual(lead["est_monthly_leak"], 0)
        self.assertIn("not estimated", lead["est_monthly_leak_text"])
        self.assertGreaterEqual(lead["friction_score"], 30)
        self.assertIn("leak_summary", lead)
        self.assertNotRegex(lead["sales_hook"], r"\$\s?\d")

    def test_god_tier_social_traction(self):
        import scorer

        lead = scorer.classify(
            {"name": "Skin Lab", "track": "Track C", "followers": 2400, "views": 12000, "off_maps": True}
        )
        self.assertTrue(lead["god"])


class TestMobileRouting(unittest.TestCase):
    def setUp(self):
        self.market = Market(DHAKA_PACK)

    def test_mobile_gets_whatsapp(self):
        routes = verifier.contact_routes({"phone": "01712 345678"}, self.market)
        self.assertTrue(routes["is_mobile"])
        self.assertTrue(routes["wa_link"].startswith("https://wa.me/880"))

    def test_landline_gets_tel_only(self):
        # A Dhaka landline starts with 02 / 09 and cannot be on WhatsApp.
        result = self.market.normalize_phone("+880 2 9556 0000")
        if result.get("ok"):
            routes = verifier.contact_routes({"phone": "+880 2 9556 0000"}, self.market)
            self.assertFalse(routes["wa_link"])
            self.assertTrue(routes["tel_link"].startswith("tel:"))

    def test_invalid_number_has_no_whatsapp(self):
        routes = verifier.contact_routes({"phone": "12345"}, self.market)
        self.assertEqual(routes["wa_link"], "")


class TestSignedSessionRequest(unittest.TestCase):
    def test_request_is_signed_and_verifies(self):
        import auth_gatekeeper
        import config

        cfg = config.Config({"session_hmac_secret": "unit-test-secret"})
        payload = auth_gatekeeper.session_request_payload({"email": "buyer@example.com"}, cfg)
        self.assertIn("signature", payload)
        signature = payload.pop("signature")
        self.assertTrue(
            auth_gatekeeper.verify_session_signature(payload, signature, "unit-test-secret")
        )
        self.assertFalse(
            auth_gatekeeper.verify_session_signature(payload, signature, "other-secret")
        )

    def test_unsigned_request_has_no_signature(self):
        import auth_gatekeeper
        import config

        cfg = config.Config({"session_hmac_secret": ""})
        payload = auth_gatekeeper.session_request_payload({"email": "buyer@example.com"}, cfg)
        self.assertNotIn("signature", payload)


class TestBlindTeaser(unittest.TestCase):
    def lead(self):
        return {
            "name": "Smile Dental",
            "phone": "+880 1712-345678",
            "email_found": "hello@smile.example",
            "fb_url": "https://facebook.com/smiledental",
            "track": "Track C",
            "zone": "Banani",
            "followers": 12400,
            "views": 88000,
            "leak_count": 3,
            "god": True,
            "capability_tier": "High-Ticket Specialist",
        }

    def test_redaction_strips_identity(self):
        clean = teaser.redact(self.lead())
        for field in ("name", "phone", "email_found", "fb_url"):
            self.assertEqual(clean[field], "", field)
        self.assertNotIn("followers", clean)
        self.assertTrue(clean["locked"])

    def test_teaser_shape(self):
        clean = teaser.redact(self.lead())
        self.assertTrue(clean["teaser"].startswith("[LOCKED GOD-TIER]"))
        self.assertIn("Banani", clean["teaser"])
        self.assertIn("12K+ Followers", clean["teaser"])
        self.assertIn("3 Verified Conversion Leaks", clean["teaser"])

    def test_sync_payload_skips_locked_rows(self):
        self.assertIsNone(teaser.sync_payload(teaser.redact(self.lead())))
        self.assertIsNotNone(teaser.sync_payload({"name": "Open Lead"}))


class TestLockedRowKeys(unittest.TestCase):
    def test_locked_rows_in_one_zone_do_not_collide(self):
        import storage

        first = {"zone": "Banani", "teaser": "[LOCKED GOD-TIER] dental in Banani | 10K+ Followers | 3 Verified Conversion Leaks"}
        second = {"zone": "Banani", "teaser": "[LOCKED GOD-TIER] skin in Banani | 4K+ Followers | 2 Verified Conversion Leaks"}
        self.assertNotEqual(storage.lead_key(first), storage.lead_key(second))


class TestFactSheet(unittest.TestCase):
    def test_fact_sheet_is_evidence_only(self):
        lead = {
            "name": "Smile Dental",
            "zone": "Banani",
            "track": "Track B",
            "site_url": "",
            "rating": 4.4,
            "reviews": 80,
            "phone": "+880 1712-345678",
            "sales_hook": "Buy my pitch",
        }
        sheet = fact_sheet.build_fact_sheet(lead)
        text = json.dumps(sheet).lower()
        self.assertIn("conversion_friction", sheet)
        self.assertNotIn("estimated leak", text)
        self.assertNotIn("buy my pitch", text)
        self.assertNotIn("prefilled", text)
        self.assertEqual(sheet["fact_sheet_version"], "7.1.0")
        self.assertGreater(sheet["conversion_friction"]["friction_score"], 0)

    def test_file_name_is_safe(self):
        self.assertEqual(fact_sheet.fact_sheet_name({"name": "Smile/Dental: BD"}), "fact_sheet_smile_dental_bd.json")


class TestConfigAndVersion(unittest.TestCase):
    def test_floors_are_3_8_and_3(self):
        import config

        cfg = config.Config(dict(config.DEFAULTS))
        self.assertEqual(float(cfg["min_rating"]), 3.8)
        self.assertEqual(int(cfg["min_reviews"]), 3)

    def test_client_version(self):
        import main

        self.assertEqual(main.VERSION, "7.1.0")

    def test_schema_version_is_8(self):
        import storage

        self.assertEqual(storage.SCHEMA_VERSION, 8)


class TestD1Schema(unittest.TestCase):
    def test_schema_executes_with_indexes(self):
        sql = read("cloudflare_app/schema.sql")
        connection = sqlite3.connect(":memory:")
        connection.executescript(sql)
        tables = {
            row[0]
            for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
        }
        for name in ("users", "devices", "leads", "country_packs", "payments"):
            self.assertIn(name, tables)
        indexes = {
            row[0]
            for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'index'")
        }
        for name in ("idx_leads_user_place", "idx_users_email", "idx_payments_status"):
            self.assertIn(name, indexes)
        unique = connection.execute(
            "SELECT sql FROM sqlite_master WHERE name = 'leads'"
        ).fetchone()[0]
        self.assertIn("UNIQUE (user_id, place_hash)", unique)
        connection.close()


class TestWorkerSource(unittest.TestCase):
    def test_required_routes_exist(self):
        source = read("cloudflare_app/src/worker.js")
        for route in (
            "/api/session",
            "/api/score-and-filter",
            "/api/leads/sync",
            "/api/leads",
            "/api/sandbox",
            "/api/payments/submit",
            "/api/webhooks/lemonsqueezy",
            "/install.sh",
            "/install.ps1",
        ):
            self.assertIn(route, source)
        self.assertIn("caches.default", source)
        self.assertIn("env.DB.batch", source)
        self.assertIn("canaryCoords", source)
        self.assertIn("x-admin-secret", source)

    def test_worker_has_no_revenue_estimate(self):
        source = read("cloudflare_app/src/worker.js")
        self.assertNotIn("est_monthly_leak", source)
        self.assertNotIn("revenue leak", source)

    def test_node_syntax_check(self):
        node = subprocess.run(["node", "--check", "cloudflare_app/src/worker.js"], cwd=ROOT,
                              capture_output=True, text=True)
        self.assertEqual(node.returncode, 0, node.stderr)


class TestPortalContract(unittest.TestCase):
    """The portal pages and their scripts must agree on ids and asset paths."""

    def html(self, name):
        return read("cloudflare_app/public/" + name)

    def test_workspace_ids_exist(self):
        page = self.html("app.html")
        for element_id in (
            "login-form", "workspace", "lead-rows", "lead-count", "filter-track",
            "filter-status", "filter-search", "export-csv", "export-xlsx",
            "install-command", "copy-install", "quota-limit", "quota-used",
            "quota-left", "acc-plan", "acc-email", "lic-key", "ref-code",
            "latest-version", "update-notice", "refresh", "logout", "ws-status",
        ):
            self.assertIn('id="' + element_id + '"', page, element_id)

    def test_admin_ids_exist(self):
        page = self.html("admin.html")
        for element_id in (
            "admin-secret", "admin-connect", "admin-refresh", "admin-status",
            "m-users", "m-leads", "m-pending", "m-devices", "m-packs", "m-paid",
            "queue-rows", "queue-count", "key-email", "key-plan", "key-action",
            "key-run", "key-result", "pack-drop", "pack-file", "pack-result",
            "broadcast-text", "broadcast-send",
        ):
            self.assertIn('id="' + element_id + '"', page, element_id)

    def test_landing_ids_exist(self):
        page = self.html("index.html")
        for element_id in ("sb-run", "sb-url", "sb-city", "sb-niche", "sb-result", "sb-hint", "install-code", "copy-install"):
            self.assertIn('id="' + element_id + '"', page, element_id)
        self.assertIn("data-checkout=", page)

    def test_asset_paths_resolve(self):
        for page_name in ("index.html", "app.html", "admin.html"):
            page = self.html(page_name)
            for match in re.finditer(r'(?:src|href)="(/assets/[^"]+)"', page):
                target = os.path.join(ROOT, "cloudflare_app", "public", match.group(1).lstrip("/"))
                self.assertTrue(os.path.isfile(target), page_name + " -> " + match.group(1))

    def test_scripts_use_shared_core(self):
        core = read("cloudflare_app/public/assets/app.js")
        self.assertIn("window.RS = RS", core)
        for script in ("app.js", "landing.js", "admin.js"):
            text = read("cloudflare_app/public/assets/" + script)
            self.assertIn("RS.", text, script)
            self.assertNotIn("http://localhost", text, script)
            self.assertNotIn("http://127.0.0.1", text, script)


class TestWorkerEndToEnd(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node is not installed")
    def test_e2e_suite_runs(self):
        node = subprocess.run(
            ["node", "tests/test_worker_e2e.mjs"], cwd=ROOT, capture_output=True, text=True
        )
        self.assertEqual(node.returncode, 0, node.stderr[-1500:])
        self.assertIn("worker e2e tests passed", node.stdout)


class TestRepoSafety(unittest.TestCase):
    def test_client_pack_is_remote_only_stub(self):
        data = json.loads(read("client_v7_1/markets/country_packs.json"))
        self.assertEqual(data["mode"], "remote_only")
        self.assertEqual(data["packs"], [])

    def test_owner_packs_are_complete(self):
        data = json.loads(read("owner_data/country_packs.json"))
        self.assertEqual(len(data["packs"]), 20)
        self.assertEqual(sum(len(pack["zones"]) for pack in data["packs"]), 400)

    def test_no_database_or_env_files_shipped(self):
        for path in walk_files(ROOT):
            name = os.path.basename(path)
            self.assertNotIn(name, (".env", "serp_config.json", "rentagone_account.json"))
            self.assertFalse(name.endswith((".db", ".sqlite", ".log")), path)


if __name__ == "__main__":
    unittest.main()
