"""Offline test suite for RentaSweep by RENTAGONE v7.1.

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


PAMPANGA_PACK = {
    "slug": "ph_manila",
    "name": "Pampanga, Philippines",
    "gl": "ph",
    "city": "San Fernando",
    "region": "Central Luzon",
    "country": "Philippines",
    "country_code": "+63",
    "currency": "PHP",
    "center": "15.0286,120.6898",
    "zones": [
        {"number": 1, "name": "San Fernando", "city": "San Fernando", "coords": "@15.0286,120.6898,15z",
         "tier": "Tier-1", "parent_market": "Philippines", "coverage_priority": 1,
         "market_opportunity": 0.86, "website_opportunity": 0.66},
    ],
}


def read(path):
    with open(os.path.join(ROOT, path), "r", encoding="utf-8") as handle:
        return handle.read()


def walk_files(base):
    # Vendored dependencies are not our source. Skip them so the style rules
    # apply to the code we ship, not to third party changelogs.
    for folder, dirs, files in os.walk(base):
        dirs[:] = [d for d in dirs if d not in ("node_modules", ".git", "__pycache__", ".wrangler", ".staging")]
        for name in files:
            yield os.path.join(folder, name)


class TestDashesAndBans(unittest.TestCase):
    def test_no_em_or_en_dash_anywhere(self):
        banned = {chr(8212): "em dash", chr(8211): "en dash"}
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
        pattern = re.compile(r"t\.me/", re.IGNORECASE)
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

    def test_mobile_without_evidence_stays_unverified(self):
        routes = verifier.contact_routes({"phone": "01712 345678"}, self.market)
        self.assertTrue(routes["is_mobile"])
        self.assertEqual(routes["wa_link"], "")
        self.assertEqual(routes["wa_number"], "")
        self.assertEqual(routes["phone_state"], "DIRECT_MOBILE_UNVERIFIED")
        self.assertTrue(routes["tel_link"].startswith("tel:"))

    def test_verified_whatsapp_gets_link(self):
        routes = verifier.contact_routes({"phone": "01712 345678", "whatsapp_verified": True}, self.market)
        self.assertTrue(routes["whatsapp_verified"])
        self.assertTrue(routes["wa_link"].startswith("https://wa.me/880"))
        self.assertEqual(routes["phone_state"], "VERIFIED_WHATSAPP")

    def test_landline_state_is_reception(self):
        routes = verifier.contact_routes({"phone": "+880 2 9556 0000", "is_mobile": False}, self.market)
        self.assertEqual(routes["phone_state"], "RECEPTION_LANDLINE")
        self.assertEqual(routes["wa_link"], "")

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

    def test_dhaka_mobile_without_evidence_is_not_whatsapp_primary(self):
        result = verifier.primary_channel(
            {"phone": "01712 345678", "country": "Bangladesh", "email_found": "a@b.co"},
            self.market,
        )
        self.assertNotEqual(result["primary_channel"], "whatsapp")
        self.assertNotIn("whatsapp", result["channels"])

    def test_dhaka_verified_whatsapp_routes_whatsapp_primary(self):
        result = verifier.primary_channel(
            {"phone": "01712 345678", "whatsapp_verified": True, "country": "Bangladesh", "email_found": "a@b.co"},
            self.market,
        )
        self.assertEqual(result["primary_channel"], "whatsapp")
        self.assertIn("whatsapp", result["channels"])

    def test_dhaka_landline_routes_call_not_whatsapp(self):
        result = verifier.primary_channel(
            {"phone": "+880 2 9556 0000", "country": "Bangladesh"}, self.market
        )
        self.assertNotIn("whatsapp", result["channels"])
        self.assertEqual(result["primary_channel"], "call")

    def test_pampanga_mobile_prefers_viber(self):
        market = Market(PAMPANGA_PACK)
        result = verifier.primary_channel(
            {"phone": "+63 917 123 4567", "country": "Philippines"}, market
        )
        self.assertIn("viber", result["channels"])
        self.assertNotIn("whatsapp", result["channels"], "a mobile number alone is not WhatsApp evidence")
        self.assertEqual(result["primary_channel"], "viber")
        verified = verifier.primary_channel(
            {"phone": "+63 917 123 4567", "whatsapp_verified": True, "country": "Philippines"}, market
        )
        self.assertIn("whatsapp", verified["channels"])
        self.assertIn(verified["primary_channel"], ("viber", "whatsapp"))

    def test_pampanga_facebook_gets_messenger(self):
        market = Market(PAMPANGA_PACK)
        result = verifier.primary_channel(
            {
                "phone": "+63 917 123 4567",
                "country": "Philippines",
                "fb_url": "https://facebook.com/pampangaclinic",
            },
            market,
        )
        self.assertEqual(result["primary_channel"], "messenger")
        self.assertIn("messenger", result["channels"])

    def test_pampanga_landline_falls_back_to_call(self):
        market = Market(PAMPANGA_PACK)
        result = verifier.primary_channel(
            {"phone": "+63 45 123 4567", "country": "Philippines"}, market
        )
        self.assertNotIn("whatsapp", result["channels"])
        self.assertNotIn("viber", result["channels"])
        self.assertEqual(result["primary_channel"], "call")

    def test_default_country_routes_whatsapp(self):
        self.assertEqual(verifier.channels_for_country("")[0], "whatsapp")
        self.assertEqual(verifier.channels_for_country("Philippines")[0], "messenger")
        self.assertEqual(verifier.channels_for_country("VN")[0], "zalo")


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
        self.assertEqual(sheet["fact_sheet_version"], "1.0.0")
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

        self.assertEqual(main.VERSION, "1.0.0")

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

    def test_worker_serves_v2_routes_and_clean_pages(self):
        source = read("cloudflare_app/src/worker.js")
        for marker in ("/api/config", "payment_rails", "PIPELINE_STATUSES", "sniper_tags", "/api/leads/status", "/api/leads/bulk", "/api/auth/device/approve", "PUBLIC_APP_ROUTES"):
            self.assertIn(marker, source, marker)
        assets = read("cloudflare_app/src/html_assets.js")
        self.assertIn("hqHtml", assets)
        for route in ("/login", "/signup", "/verify", "/logout", "/device", "/workspace", "/docs", "/changelog", "/status", "/privacy", "/terms"):
            self.assertIn('"' + route + '"', source, route)
        wrangler = read("cloudflare_app/wrangler.toml")
        self.assertIn('not_found_handling = "404-page"', wrangler)
        self.assertNotIn("renta" + "scout", wrangler.lower())

    def test_macos_workflow_contract(self):
        workflow = read(".github/workflows/build-macos.yml")
        for marker in (
            "permissions:", "contents: write", "macos-latest", "timeout-minutes: 35",
            "actions/checkout@v4", "actions/setup-python@v5", 'python-version: "3.12"',
            "python3 -m pip install --upgrade pip pyinstaller",
            "--onefile", "--name rentasweep", "--paths client_v7_1",
            "--collect-submodules rentasweep_tui", "--collect-data rentasweep_tui",
            "client_v7_1/rentasweep_cli.py", "./dist/rentasweep --version",
            "tar -czf rentasweep-macos-arm64.tar.gz -C dist rentasweep",
            "startsWith(github.ref, 'refs/tags/v') || github.event_name == 'workflow_dispatch'",
            "gh release upload", "--clobber",
        ):
            self.assertIn(marker, workflow, marker)
        self.assertNotIn("renta" + "scout", workflow.lower())

    def test_installers_target_releases_and_mac_venv(self):
        shell = read("install.sh")
        ps1 = read("install.ps1")
        self.assertIn("RENTAGONE/rentasweep/archive/refs/heads/main.tar.gz", shell)
        self.assertIn("RENTAGONE/rentasweep/archive/refs/heads/main.tar.gz", ps1)
        self.assertNotIn("renta" + "scout", (shell + ps1).lower())
        self.assertIn("Darwin", shell)
        self.assertIn("python3", shell)
        self.assertIn(".rentasweep/venv", shell)
        self.assertIn(".local/bin/rentasweep", shell)
        self.assertIn("pbcopy", shell)
        self.assertIn("open ", shell)
        self.assertNotIn("apt-get", shell)
        self.assertNotIn("pkg ", shell)
        self.assertIn("rentasweep-client.tar.gz", ps1)
        self.assertIn("rentasweep.cmd", ps1)
        self.assertIn("rentagone.cmd", ps1)
        self.assertNotIn("rentasweep-windows-x64.exe", ps1)


class TestPortalContract(unittest.TestCase):
    """The active portal pages are the React shells plus the owner console."""

    def html(self, name):
        return read("cloudflare_app/public/" + name)

    def test_owner_console_ids_exist(self):
        page = self.html("hq.html")
        for element_id in (
            "secret", "gate", "lock", "pill", "deck", "nav", "t-o", "t-u", "t-t",
            "t-c", "t-p", "err", "sheet",
        ):
            self.assertIn('id="' + element_id + '"', page, element_id)

    def test_legacy_frontend_is_removed(self):
        self.assertFalse(os.path.exists(os.path.join(ROOT, "legacy_frontend")))
        for name in (
            "workspace.html", "login.html", "signup.html", "verify.html", "device.html",
            "docs.html", "status.html", "privacy.html", "terms.html", "changelog.html", "lists.js",
        ):
            self.assertFalse(os.path.exists(os.path.join(ROOT, "cloudflare_app", "public", name)), name)

    def test_asset_paths_resolve(self):
        for page_name in ("index.html", "workspace/index.html", "hq.html"):
            page = self.html(page_name)
            for match in re.finditer(r'(?:src|href)="(/[A-Za-z0-9_./-]+\.(?:css|js|svg|png|json))"', page):
                target = os.path.join(ROOT, "cloudflare_app", "public", match.group(1).lstrip("/"))
                self.assertTrue(os.path.isfile(target), page_name + " -> " + match.group(1))
        built = self.html("index.html")
        self.assertIn('rel="canonical" href="/"', built)
        self.assertNotIn("/next/", built)

    def test_only_owner_console_uses_shared_core(self):
        core = read("cloudflare_app/public/ui.js")
        self.assertIn("window.RS={", core)
        page = self.html("hq.html")
        self.assertIn("/ui.js", page)
        self.assertIn("RS.", page)
        self.assertNotIn("http://localhost", page)
        self.assertNotIn("http://127.0.0.1", page)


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

    def test_client_pack_stub_has_no_coordinates(self):
        data = json.loads(read("client_v7_1/markets/country_packs.json"))
        self.assertEqual(data["packs"], [])
        self.assertEqual(data.get("mode"), "remote_only")

    def test_no_database_or_env_files_shipped(self):
        for path in walk_files(ROOT):
            name = os.path.basename(path)
            self.assertNotIn(name, (".env", "serp_config.json", "rentagone_account.json"))
            self.assertFalse(name.endswith((".db", ".sqlite", ".log")), path)

    def test_frontend_hygiene_and_legal_copy(self):
        public_dirs = [os.path.join(ROOT, "cloudflare_app", "public")]
        banned = [chr(8212), chr(8211), "!" + "!", "#" + "10B981", "renta" + "scout"]
        for public_dir in public_dirs:
            for root_dir, _dirs, files in os.walk(public_dir):
                for name in sorted(files):
                    if not name.endswith((".html", ".css", ".js", ".json", ".svg")):
                        continue
                    rel = os.path.relpath(os.path.join(root_dir, name), ROOT)
                    if os.sep + "assets" + os.sep in rel:
                        continue
                    text = read(rel)
                    for token in banned:
                        self.assertNotIn(token.lower(), text.lower(), rel + " has " + token)
                    self.assertNotRegex(text, r"(?i)" + "<" + "select[\\s>]", rel)
                    self.assertNotRegex(text, r"(^|[^A-Za-z0-9_$])(" + "alert|confirm|prompt" + r")\s*\(", rel)
                    self.assertNotRegex(text, r"(?i)\b" + "fi" + "ber" + r"\b", rel)
        content = read("frontend/src/features/site/content.ts")
        self.assertNotIn("support@rentasweep.com", content)
        self.assertIn("delete your account", content)
        self.assertIn("Refund policy", content)
        self.assertIn("14 days", content)
        self.assertIn("7 days", content)
        self.assertIn("10 business days", content)

    def test_pyinstaller_path_helpers_exist(self):
        for rel in ("client_v7_1/markets/__init__.py", "client_v7_1/rentasweep_tui/geo.py", "client_v7_1/rentasweep_tui/discovery.py", "client_v7_1/auth_gatekeeper.py"):
            self.assertIn('getattr(sys, "_MEIPASS"', read(rel), rel)
        self.assertTrue(os.path.isfile(os.path.join(ROOT, "client_v7_1", "rentasweep_tui", "paths.py")))


if __name__ == "__main__":
    unittest.main()
