"""Unit tests for the RentaSweep TUI package. Standard library unittest, offline only.

Run from the client_v7_1 folder:  python -m unittest discover -s tests -v
"""

import contextlib
import io
import json
import os
import re
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from rentasweep_tui import canonical as canon  # noqa: E402
from rentasweep_tui import cli, demo, geo, ingest, keys as K, session, settings  # noqa: E402
from rentasweep_tui.engine import Engine, Params, classify  # noqa: E402
from rentasweep_tui.net import Api, ApiError  # noqa: E402
from rentasweep_tui.profile import detect_profile  # noqa: E402
from rentasweep_tui.ui import UI, Option, ScanView  # noqa: E402

PACKS = demo.demo_packs()
SECRET = demo.DEMO_SECRET


def make_ui(mode="wide", cols=100, keysrc=None, auto=True):
    env = {"TERMUX_VERSION": "1"} if mode == "compact" else {}
    platform = "linux" if mode == "compact" else "darwin"
    ui = UI(detect_profile(env, platform, cols), keysrc, auto=auto, stream=io.StringIO())
    ui.plain = True
    return ui


class CanonicalTests(unittest.TestCase):
    def test_sorted_keys_and_no_whitespace(self):
        self.assertEqual(canon.canonical({"b": 1, "a": [True, None, "x"]}), '{"a":[true,null,"x"],"b":1}')

    def test_numbers_follow_javascript(self):
        self.assertEqual(canon.canonical([1.0, 0.1, 1e-7, -0.0, 1e21, float("nan")]), "[1,0.1,1e-7,0,1e+21,null]")

    def test_unicode_is_not_escaped_and_controls_are(self):
        self.assertEqual(canon.canonical({"k": "caf\u00e9\n"}), '{"k":"caf\u00e9\\n"}')

    def test_key_order_uses_utf16_units(self):
        astral, bmp = "\U0001F600", "\uff5e"
        self.assertEqual(canon.canonical({astral: 1, bmp: 2}), '{"%s":1,"%s":2}' % (astral, bmp))

    def test_sign_body_ignores_signature_key(self):
        a = canon.sign_body({"x": 1}, SECRET)
        b = canon.sign_body({"x": 1, "signature": "old"}, SECRET)
        self.assertEqual(a, b)
        self.assertRegex(a, r"^[0-9a-f]{64}$")

    def test_sign_query_stringifies_and_skips_signature(self):
        self.assertEqual(canon.sign_query({"limit": 1, "signature": "z"}, SECRET), canon.sign_query({"limit": "1"}, SECRET))

    def test_nonce_and_timestamp_shapes(self):
        self.assertRegex(canon.new_nonce(), r"^[0-9a-f]{24}$")
        self.assertRegex(canon.iso_now(), r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")


class ProfileTests(unittest.TestCase):
    def test_matrix(self):
        self.assertEqual(detect_profile({"TERMUX_VERSION": "1"}, "linux", 200).name, "termux")
        self.assertEqual(detect_profile({}, "linux", 60).name, "termux")
        self.assertEqual(detect_profile({}, "win32", 100).name, "desktop")
        self.assertEqual(detect_profile({}, "darwin", 100).name, "desktop")
        self.assertEqual(detect_profile({}, "linux", 90).name, "desktop")
        self.assertEqual(detect_profile({}, "linux", 70).name, "termux")

    def test_flags_override(self):
        self.assertTrue(detect_profile({}, "darwin", 200, "compact").compact)
        self.assertFalse(detect_profile({"TERMUX_VERSION": "1"}, "linux", 50, "wide").compact)

    def test_compact_never_exceeds_38(self):
        self.assertEqual(detect_profile({"TERMUX_VERSION": "1"}, "linux", 120).width, 38)
        self.assertLessEqual(detect_profile({}, "linux", 30).width, 29)


class GeoTests(unittest.TestCase):
    def test_coordinates_first(self):
        self.assertEqual(geo.geocode_custom("@51.5,-0.12,14z", PACKS)["source"], "coordinates")
        self.assertEqual(geo.geocode_custom("51.5, -0.12", PACKS)["market"], "dhaka_bd")

    def test_invalid_coordinates_are_not_coordinates(self):
        self.assertIsNone(geo.parse_coords("95,10"))
        self.assertIsNone(geo.parse_coords("10,181"))

    def test_custom_places_beat_pack_zones(self):
        saved = [{"name": "Harley Street", "coords": "@1,2,15z", "market": "x_y", "iso": "gb"}]
        self.assertEqual(geo.geocode_custom("harley street", PACKS, saved)["source"], "custom_places.json")

    def test_pack_zone_scoring_then_city_center_then_none(self):
        self.assertEqual(geo.geocode_custom("Harley Street London", PACKS)["name"], "Harley Street")
        center = geo.geocode_custom("Atlantis", PACKS)
        self.assertIsNone(center)

    def test_city_center_fallback(self):
        bare = [{"slug": "ie_ireland", "name": "Ireland", "city": "Dublin", "center": "53.3,-6.2", "zones": []}]
        self.assertEqual(geo.geocode_custom("somewhere in dublin", bare)["source"], "city center")

    def test_find_pack_by_slug_iso_name_and_dial(self):
        self.assertEqual(geo.find_pack(PACKS, "uk_gb")["slug"], "uk_gb")
        self.assertEqual(geo.find_pack(PACKS, "gb")["slug"], "uk_gb")
        self.assertEqual(geo.find_pack(PACKS, "Bangladesh")["slug"], "dhaka_bd")
        self.assertEqual(geo.find_pack(PACKS, "+974")["slug"], "qa_qatar")
        self.assertEqual(geo.pack_iso({"slug": "us_general"}), "US")

    def test_twenty_packs(self):
        self.assertEqual(len(PACKS), 20)


class SettingsTests(unittest.TestCase):
    def test_url_precedence_and_legacy_env(self):
        env = {"RENTAGONE_API_URL": "https://legacy.example"}
        self.assertEqual(settings.resolve_base_url(None, env, {}, {}), "https://legacy.example")
        env["RENTASWEEP_API_URL"] = "https://new.example/"
        self.assertEqual(settings.resolve_base_url(None, env, {}, {}), "https://new.example")
        self.assertEqual(settings.resolve_base_url("https://flag.example", env, {}, {}), "https://flag.example")
        self.assertEqual(settings.resolve_base_url(None, {}, {"backend_url": "https://cfg.example"}, {"backend_url": "https://acc.example"}), "https://cfg.example")
        with self.assertRaises(ValueError):
            settings.resolve_base_url("ftp://nope", {}, {}, {})

    def test_secret_rejects_placeholders(self):
        self.assertEqual(settings.resolve_secret(None, {"RENTASWEEP_HMAC_SECRET": "change-me"}, {}), "")
        self.assertEqual(settings.resolve_secret(None, {"RENTASWEEP_HMAC_SECRET": "a" * 20}, {}), "a" * 20)

    def test_atomic_write_and_mode(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sub" / "acct.json"
            settings.atomic_write_json(path, {"plan": "PRO"})
            self.assertEqual(json.loads(path.read_text())["plan"], "PRO")
            if os.name != "nt":
                self.assertTrue(settings.file_mode_ok(path))
            self.assertEqual(list(path.parent.glob("*.tmp")), [])

    def test_device_id_is_stable_and_lives_in_config(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg = Path(tmp) / "serp_config.json"
            cfg.write_text(json.dumps({"min_rating": 4.1}))
            first = settings.ensure_device_id(cfg)
            self.assertEqual(first, settings.ensure_device_id(cfg))
            self.assertEqual(len(first), 32)
            self.assertEqual(json.loads(cfg.read_text())["min_rating"], 4.1)

    def test_account_without_plan_is_ignored(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "a.json"
            path.write_text(json.dumps({"email": "x@y.z"}))
            self.assertIsNone(settings.load_account(path))


class NetTests(unittest.TestCase):
    def api(self, status, body, headers=None, brand=None):
        def transport(method, url, hdrs, data, timeout):
            return status, headers or {}, json.dumps(body).encode()
        return Api("https://x.example", transport=transport, on_brand=brand)

    def test_code_prefers_data_code_over_error(self):
        with self.assertRaises(ApiError) as ctx:
            self.api(401, {"ok": False, "code": "SESSION_EXPIRED", "error": "old text"}).get("/api/x")
        self.assertEqual(ctx.exception.code, "SESSION_EXPIRED")

    def test_error_field_and_status_fallback(self):
        with self.assertRaises(ApiError) as a:
            self.api(400, {"error": "INVALID_INPUT"}).get("/x")
        self.assertEqual(a.exception.code, "INVALID_INPUT")
        with self.assertRaises(ApiError) as b:
            self.api(502, {}).get("/x")
        self.assertEqual(b.exception.code, "HTTP_502")

    def test_retry_after_and_brand_header(self):
        seen = []
        with self.assertRaises(ApiError) as ctx:
            self.api(429, {"ok": False, "code": "RATE_LIMITED", "retry_after": 12}, {"X-App-Brand": "Acme"}, seen.append).get("/x")
        self.assertEqual(ctx.exception.retry_after, 12.0)
        self.assertEqual(seen, ["Acme"])

    def test_ok_false_on_200_is_an_error(self):
        with self.assertRaises(ApiError):
            self.api(200, {"ok": False, "code": "NOT_FOUND"}).get("/x")


class ScriptedApi:
    """Fails with the queued errors first, then accepts. Records every body."""

    def __init__(self, errors):
        self.errors = list(errors)
        self.bodies, self.paths = [], []

    def post(self, path, body):
        self.paths.append(path)
        self.bodies.append(body)
        if self.errors:
            raise self.errors.pop(0)
        return {"ok": True, "synced": len(body["leads"]), "skipped_dnc": 0, "god_tier": 1}


class SyncTests(unittest.TestCase):
    def leads(self, n):
        return [{"place_id": "p%d" % i, "business_name": "B%d" % i} for i in range(n)]

    def test_batches_of_100_with_valid_signatures(self):
        api = ScriptedApi([])
        out = ingest.sync_leads(api, "a@b.co", SECRET, self.leads(250), sleep=lambda s: None)
        self.assertEqual([len(b["leads"]) for b in api.bodies], [100, 100, 50])
        self.assertEqual(out["synced"], 250)
        for body in api.bodies:
            self.assertTrue(canon.verify(canon.sign_body(body, SECRET), body["signature"]))
            self.assertEqual(set(body), {"email", "leads", "timestamp", "nonce", "signature"})
        self.assertEqual(len({b["nonce"] for b in api.bodies}), 3)

    def test_nonce_replay_retries_once_with_fresh_nonce(self):
        api = ScriptedApi([ApiError("NONCE_REPLAY", "", 401)])
        ingest.sync_leads(api, "a@b.co", SECRET, self.leads(2), sleep=lambda s: None)
        self.assertEqual(len(api.bodies), 2)
        self.assertNotEqual(api.bodies[0]["nonce"], api.bodies[1]["nonce"])
        api = ScriptedApi([ApiError("NONCE_REPLAY", "", 401)] * 2)
        with self.assertRaises(ApiError):
            ingest.sync_leads(api, "a@b.co", SECRET, self.leads(2), sleep=lambda s: None)

    def test_internal_backs_off_2_5_10_then_gives_up(self):
        naps = []
        api = ScriptedApi([ApiError("INTERNAL", "", 500)] * 2)
        ingest.sync_leads(api, "a@b.co", SECRET, self.leads(1), sleep=naps.append)
        self.assertEqual(naps, [2, 5])
        naps.clear()
        api = ScriptedApi([ApiError("INTERNAL", "", 500)] * 4)
        with self.assertRaises(ApiError):
            ingest.sync_leads(api, "a@b.co", SECRET, self.leads(1), sleep=naps.append)
        self.assertEqual(naps, [2, 5, 10])

    def test_tier_locked_does_not_loop(self):
        api = ScriptedApi([ApiError("TIER_LOCKED", "", 403)])
        with self.assertRaises(ApiError):
            ingest.sync_leads(api, "a@b.co", SECRET, self.leads(1), sleep=lambda s: None)
        self.assertEqual(len(api.bodies), 1)

    def test_404_falls_back_to_ingest_alias(self):
        api = ScriptedApi([ApiError("NOT_FOUND", "", 404)])
        ingest.sync_leads(api, "a@b.co", SECRET, self.leads(1), sleep=lambda s: None)
        self.assertEqual(api.paths, ["/api/leads/sync", "/api/ingest"])

    def test_lead_has_only_worker_fields(self):
        lead = ingest.build_lead({"place_id": "p", "business_name": "A", "website": "https://a.com", "phone": "+1"},
                                 {"ssl_ok": True, "homepage_html": "<html>"}, {"country": "UK", "name": "Soho"}, "roofers")
        for forbidden in ("proof_id", "status", "track", "place_hash"):
            self.assertNotIn(forbidden, lead)
        self.assertEqual(lead["niche"], "roofers")


class SessionTests(unittest.TestCase):
    def test_envelope_is_signed_and_complete(self):
        env = session.session_envelope("a@b.co", "d" * 32, SECRET)
        for key in ("email", "name", "license_key", "device_id", "device_name", "nonce", "timestamp", "requested_country", "signature"):
            self.assertIn(key, env)
        self.assertEqual(env["device_name"], "cli")
        self.assertTrue(canon.verify(canon.sign_body(env, SECRET), env["signature"]))

    def test_fetch_session_verifies_the_response(self):
        api = demo.DemoApi(fast=True)
        payload, version = session.fetch_session(api, "a@b.co", "d" * 32, SECRET)
        self.assertEqual(len(payload["unlocked_packs"]), 20)
        self.assertEqual(version, "1.0.0")

        class Tampered(demo.DemoApi):
            def _session(self, body, query):
                resp = super()._session(body, query)
                resp["payload"]["quota"]["remaining"] = 999999
                return resp
        with self.assertRaises(ApiError) as ctx:
            session.fetch_session(Tampered(fast=True), "a@b.co", "d" * 32, SECRET)
        self.assertEqual(ctx.exception.code, "INVALID_CODE")

    def test_pairing_polls_until_approved(self):
        api = demo.DemoApi(fast=True, approve_after=3)
        started = session.start_pairing(api, "d" * 32)
        approved = session.poll_pairing(api, started["device_code"], interval=0, sleep=lambda s: None)
        self.assertEqual(approved["plan"], "PRO")
        self.assertEqual(api.polls, 3)

    def test_pairing_times_out(self):
        api = demo.DemoApi(fast=True, approve_after=99)
        with self.assertRaises(ApiError):
            session.poll_pairing(api, "x", interval=0, max_polls=3, sleep=lambda s: None)

    def test_approval_url(self):
        self.assertEqual(session.approval_url("https://a.example/", "RS-1234"), "https://a.example/device?code=RS-1234")


class EngineTests(unittest.TestCase):
    def run_engine(self, batch=12, mode="wide", store=None, api=None):
        ui = make_ui(mode)
        api = api or demo.DemoApi(fast=True)
        place = geo.zone_place(PACKS[0], PACKS[0]["zones"][0])
        store = store or ingest.Store(None)
        engine = Engine(api, demo.DEMO_EMAIL, SECRET, store, demo.DemoProvider(0), lambda u: demo.demo_audit(u, 0), ui,
                        sleep=lambda s: None)
        return engine, engine.run(Params("roofers", place["coords"], batch, place)), api, store

    def test_scan_syncs_everything_and_counts_duplicates(self):
        engine, stats, api, store = self.run_engine()
        self.assertIsNone(engine.error)
        self.assertEqual(stats["scanned"], 12)
        self.assertEqual(stats["synced"], 12)
        self.assertEqual(stats["duplicates"], 1)
        self.assertEqual(store.pending, [])
        self.assertTrue(all(r.sync == "SYNCED" and r.score is not None for r in stats["rows"]))

    def test_server_values_drive_the_summary(self):
        _, stats, _, _ = self.run_engine()
        self.assertEqual(stats["direct_mobile"] + stats["reception_only"], stats["scanned"])

    def test_second_run_skips_everything_seen(self):
        store = ingest.Store(None)
        self.run_engine(store=store)
        _, again, _, _ = self.run_engine(store=store)
        self.assertLessEqual(again["scanned"], 6)
        self.assertGreaterEqual(again["duplicates"], 12)
        seen_names = {r.place_id for r in again["rows"]}
        self.assertFalse(seen_names & set(store.seen[:12]))

    def test_local_dnc_is_skipped(self):
        store = ingest.Store(None)
        store.add_dnc(domain="www.nothing.example")
        for phone in ("+447700", "+639170", "+88017"):
            store.add_dnc(phone=phone + "123456")
        _, stats, _, _ = self.run_engine(store=store)
        self.assertEqual(stats["scanned"], 12)

    def test_sync_failure_keeps_leads_queued_and_marks_fail(self):
        api = demo.DemoApi(fast=True, fail_sync_times=99)
        engine, stats, _, store = self.run_engine(batch=5, api=api)
        self.assertEqual(engine.error.code, "INTERNAL")
        self.assertTrue(all(r.sync == "FAIL" for r in stats["rows"]))
        self.assertEqual(len(store.pending), 5)

    def test_classify_priority(self):
        tag, flags = classify({"website": "", "rating": 4.8, "reviews": 90}, {"phone_type": "MOBILE", "ad_burn": False})
        self.assertEqual(tag, "RICH NO SITE")
        self.assertTrue(flags["direct_mobile"])
        tag, _ = classify({"website": "x"}, {"phone_type": "FIXED_LINE", "ad_burn": True})
        self.assertEqual(tag, "AD BURN")


class UiTests(unittest.TestCase):
    OPTS = [Option("Custom Area Worldwide", "custom", "0"), Option("Alpha", "a"), Option("Bravo", "b"), Option("Charlie", "c")]

    def menu(self, keys, mode="wide", filterable=True):
        ui = make_ui(mode, auto=False, keysrc=K.ScriptedKeys(keys))
        ui.live_menus = True
        return ui.menu("Pick", self.OPTS, filterable=filterable, default=1)

    def test_arrows_and_enter(self):
        self.assertEqual(self.menu([K.DOWN, K.ENTER]).value, "b")
        self.assertEqual(self.menu([K.UP, K.ENTER]).value, "custom")
        self.assertEqual(self.menu([K.UP, K.UP, K.ENTER]).value, "c")

    def test_digit_shortcuts_in_compact(self):
        self.assertEqual(self.menu(["2"], "compact").value, "b")
        self.assertEqual(self.menu(["0"], "compact").value, "custom")

    def test_typing_filters_on_desktop(self):
        self.assertEqual(self.menu(list("char") + [K.ENTER]).value, "c")

    def test_slash_starts_filter_in_compact(self):
        self.assertEqual(self.menu(["/"] + list("bra") + [K.ENTER], "compact").value, "b")

    def test_escape_backs_out(self):
        self.assertIsNone(self.menu([K.ESC]))

    def test_decode_arrow_sequences(self):
        self.assertEqual(K.decode(b"\x1b[A"), K.UP)
        self.assertEqual(K.decode(b"\x1bOB"), K.DOWN)
        self.assertEqual(K.decode(b"\x1b[1;5C"), K.RIGHT)
        self.assertEqual(K.decode(b"\x7f"), K.BACKSPACE)

    def test_ticker_line_fits_38_columns(self):
        ui = make_ui("compact")
        view = ScanView(ui, 25)
        row = SimpleNamespace(index=12, name="An Extremely Long Business Name Roofing and Gutters", score=84,
                              channel="whatsapp", sync="SYNCED", final=True)
        self.assertLessEqual(len(view.ticker_line(row).plain), 38)

    def test_compact_summary_lines_fit(self):
        ui = make_ui("compact")
        ui.summary({"scanned": 25, "synced": 25, "direct_mobile": 9, "reception_only": 11, "ad_burn": 3, "rich_no_site": 2, "duplicates": 4})
        out = ui.console.file.getvalue()
        self.assertTrue(all(len(line) <= 38 for line in out.splitlines()))
        self.assertIn("Skipped Duplicates", out)

    def test_header_compact_status_bar(self):
        ui = make_ui("compact")
        ui.header({"plan": "pro", "remaining": 42, "device_id": "abcdef123456", "api_host": "x.example"})
        self.assertIn("RENTASWEEP // PRO // 42 left", ui.console.file.getvalue())


class WizardTests(unittest.TestCase):
    def app(self, **extra):
        ui = make_ui("compact", auto=True)
        base = dict(ui=ui, packs=PACKS, prefill={}, env={}, demo=True, auto=True, remaining=1458, last_command="")
        base.update(extra)
        return SimpleNamespace(**base)

    def test_auto_wizard_picks_defaults(self):
        from rentasweep_tui.wizard import run_wizard
        app = self.app(prefill={"niche": "salons", "limit": 10})
        params = run_wizard(app)
        self.assertEqual((params.niche, params.batch), ("salons", 10))
        self.assertIn("rentasweep sweep --country uk_gb", app.last_command)

    def test_custom_zone_in_pack_and_custom_batch(self):
        from rentasweep_tui import wizard
        self.assertIsNone(wizard._valid_niche("roofers"))
        self.assertIsNotNone(wizard._valid_niche("12345"))
        pack = geo.find_pack(PACKS, "us_general")
        place = geo.area_place(pack, "Times Square")
        self.assertEqual((place["source"], place["iso"], place["name"]), ("custom area", "US", "Times Square"))
        self.assertTrue(place["coords"])
        self.assertEqual(geo.geocode_custom("New York", [pack])["name"], "New York")

    def test_custom_zone_option_is_first_in_zone_menu(self):
        from rentasweep_tui.wizard import run_wizard
        pack = geo.find_pack(PACKS, "us_general")
        app = self.app(packs=[pack])
        seen = []
        answers = [Option("USA", pack), None, None]

        def fake_menu(label, opts, **kwargs):
            if label.startswith("Pick a district"):
                seen.extend(opts)
                return None
            return answers.pop(0) if answers else None

        app.ui.menu = fake_menu
        run_wizard(app)
        self.assertTrue(seen and seen[0].value == "custom" and seen[0].hotkey == "0")

    def test_custom_area_resolves_through_saved_place(self):
        from rentasweep_tui.wizard import _resolve_custom
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "custom_places.json"
            geo.save_custom_place(path, {"name": "Lagos Island", "coords": "@6.45,3.39,15z", "market": "dhaka_bd", "iso": "NG"})
            app = self.app(env={"RENTASWEEP_CUSTOM_PLACES": str(path)}, prefill={"place": "Lagos Island"})
            place = _resolve_custom(app, PACKS)
            self.assertEqual((place["iso"], place["source"]), ("NG", "custom_places.json"))


class CliTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = os.getcwd()
        os.chdir(self.tmp.name)

    def tearDown(self):
        os.chdir(self.old)
        self.tmp.cleanup()

    def run_cli(self, argv):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(argv, env={}, keysrc=None, stream=io.StringIO())
        return code, out.getvalue()

    def test_version(self):
        code, out = self.run_cli(["--version"])
        self.assertEqual(code, 0)
        self.assertIn("1.0.0", out)

    def test_demo_status_json(self):
        code, out = self.run_cli(["--demo", "--yes", "status", "--json"])
        data = json.loads(out)
        self.assertEqual((code, data["plan"], data["packs"]), (0, "PRO", 20))

    def test_demo_sweep_flags_json(self):
        code, out = self.run_cli(["--demo", "--yes", "sweep", "--country", "uk_gb", "--zone", "Harley Street",
                                  "--niche", "roofers", "--limit", "10", "--json"])
        data = json.loads(out)
        self.assertEqual((code, data["ok"], data["scanned"], data["synced"]), (0, True, 10, 10))

    def test_demo_plan_dry_run_and_run_json(self):
        plan = {"countries": ["GB"], "locations": [{"raw_input": "Harley Street", "country_code": "GB"}],
                "niches": ["roofers", "plumbers"], "target": {"scope": "per_location_niche", "value": 3}}
        path = Path(self.tmp.name) / "plan.json"
        path.write_text(json.dumps(plan), encoding="utf-8")
        code, out = self.run_cli(["--demo", "--yes", "plan", "--file", str(path), "--dry-run", "--json"])
        dry = json.loads(out)
        self.assertEqual((code, dry["ok"], dry["dry_run"], len(dry["partitions"])), (0, True, True, 2))
        code, out = self.run_cli(["--demo", "--yes", "plan", "--file", str(path), "--json"])
        data = json.loads(out)
        self.assertEqual((code, data["ok"], len(data["partitions"]), data["totals"]["scanned"]), (0, True, 2, 6))

    def test_plan_rejects_zone_outside_selected_country(self):
        plan = {"countries": ["GB"], "locations": [{"raw_input": "New York", "country_code": "GB"}],
                "niches": ["roofers"], "target": {"scope": "job_total_unique", "value": 2}}
        path = Path(self.tmp.name) / "bad-plan.json"
        path.write_text(json.dumps(plan), encoding="utf-8")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(["--demo", "--yes", "plan", "--file", str(path), "--json"], env={}, keysrc=None, stream=io.StringIO())
        data = json.loads(out.getvalue())
        self.assertEqual(code, 2)
        self.assertFalse(data["ok"])
        self.assertIn("not found", data["error"])

    def test_demo_doctor_all_checks_pass(self):
        code, out = self.run_cli(["--demo", "--yes", "--doctor", "--json"])
        data = json.loads(out)
        self.assertEqual(code, 0, out)
        self.assertEqual(len(data["checks"]), 7)

    def test_usage_error_exit_code_2(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as ctx:
            cli.main(["dnc", "bogus"], env={}, keysrc=None)
        self.assertEqual(ctx.exception.code, 2)

    def test_sweep_without_terminal_or_flags_is_usage_error(self):
        code, _ = self.run_cli(["--demo", "sweep", "--niche", "x"])
        self.assertEqual(code, 2)

    def test_dnc_local_list_round_trip(self):
        env = {"RENTASWEEP_ACCOUNT_FILE": str(Path(self.tmp.name) / "acct.json")}
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(cli.main(["dnc", "add", "--domain", "https://www.Bad.example/x", "--json"], env=env, keysrc=None, stream=io.StringIO()), 0)
        self.assertEqual(json.loads(out.getvalue())["domains"], ["bad.example"])

    def test_export_safety_neutralizes_formulas_but_keeps_phones(self):
        from rentasweep_tui.export_safety import safe_export_value
        self.assertEqual(safe_export_value("=SUM(1,1)"), "'=SUM(1,1)")
        self.assertEqual(safe_export_value("-2+3"), "'-2+3")
        self.assertEqual(safe_export_value("@cmd"), "'@cmd")
        self.assertEqual(safe_export_value("+1+1"), "'+1+1")
        self.assertEqual(safe_export_value("+880 1712-345678"), "+880 1712-345678")
        self.assertEqual(safe_export_value("+1 (555) 123-4567"), "+1 (555) 123-4567")
        self.assertEqual(safe_export_value(25), 25)
        self.assertEqual(safe_export_value({"a": 1}), '{"a": 1}')


class HygieneTests(unittest.TestCase):
    def sources(self):
        for path in list((ROOT / "rentasweep_tui").glob("*.py")) + [ROOT / "rentasweep_cli.py", ROOT / "requirements.txt",
                                                                       ROOT / "RENTASWEEP_TUI.md", Path(__file__)]:
            if path.exists():
                yield path, path.read_text(encoding="utf-8")

    def test_no_em_or_en_dashes(self):
        for path, text in self.sources():
            self.assertNotIn("\u2014", text, path.name)
            self.assertNotIn("\u2013", text, path.name)

    def test_no_repeated_exclamation_marks(self):
        for path, text in self.sources():
            self.assertNotIn("!" * 2, text, path.name)

    def test_palette_has_no_green(self):
        from rentasweep_tui import theme
        for name, style in theme.STYLES.items():
            self.assertNotIn("green", style.lower(), name)
        self.assertEqual((theme.MAGENTA, theme.ORANGE, theme.CYAN), ("#FF3B9A", "#FF5500", "#00E5FF"))

    def test_requirements_cover_the_imports(self):
        reqs = [l.strip() for l in (ROOT / "requirements.txt").read_text().splitlines() if l.strip() and not l.startswith("#")]
        names = [r.split(">=")[0].split("<")[0].strip().lower() for r in reqs]
        self.assertEqual(names, ["rich", "requests", "openpyxl"])


class PackPathTests(unittest.TestCase):
    """Bundled markets, providers and country packs resolve via sys._MEIPASS."""

    def test_bundle_root_uses_meipass(self):
        import importlib
        import markets
        from rentasweep_tui import discovery, paths

        with tempfile.TemporaryDirectory() as tmp:
            with mock.patch.object(sys, "_MEIPASS", tmp, create=True):
                self.assertEqual(paths.bundle_root(), tmp)
                self.assertEqual(paths.resource_path("markets", "country_packs.json"), os.path.join(tmp, "markets", "country_packs.json"))
                self.assertEqual(str(geo.custom_places_path()), os.path.join(tmp, "markets", "custom_places.json"))
                self.assertEqual(str(geo.bundle_root()), tmp)
                importlib.reload(markets)
                self.assertEqual(markets.PACK_FILE, os.path.join(tmp, "country_packs.json"))
                self.assertEqual(markets.LOCAL_PACK_FILE, os.path.join(tmp, "country_packs.local.json"))
                self.assertEqual(markets.bundle_root(), tmp)
                importlib.reload(discovery)
                self.assertEqual(str(discovery.LEGACY_DIR), tmp)
        importlib.reload(markets)
        importlib.reload(discovery)

    def test_source_paths_still_resolve_without_meipass(self):
        import markets
        from rentasweep_tui import paths

        self.assertEqual(paths.bundle_root(), str(ROOT))
        self.assertEqual(markets.bundle_root(), str(ROOT / "markets"))
        self.assertTrue((ROOT / "markets" / "country_packs.json").is_file())
        self.assertTrue((ROOT / "providers" / "__init__.py").is_file())

    def test_auth_gatekeeper_uses_meipass_for_packs(self):
        try:
            import auth_gatekeeper
        except ImportError:
            self.skipTest("requests is not installed")
        with tempfile.TemporaryDirectory() as tmp:
            markets_dir = os.path.join(tmp, "markets")
            os.makedirs(markets_dir)
            with open(os.path.join(markets_dir, "country_packs.json"), "w", encoding="utf-8") as handle:
                json.dump({"packs": [{"slug": "demo", "name": "Demo"}]}, handle)
            before = dict(auth_gatekeeper.SESSION_MEMORY)
            try:
                with mock.patch.object(sys, "_MEIPASS", tmp, create=True):
                    self.assertEqual(auth_gatekeeper._bundle_root(), tmp)
                    result = auth_gatekeeper.load_owner_packs()
                    self.assertTrue(result.get("ok"), result)
                    self.assertEqual(result.get("source"), "owner_local")
            finally:
                auth_gatekeeper.SESSION_MEMORY.clear()
                auth_gatekeeper.SESSION_MEMORY.update(before)

    def test_runtime_modules_reference_meipass(self):
        for rel in ("markets/__init__.py", "rentasweep_tui/geo.py", "rentasweep_tui/discovery.py", "auth_gatekeeper.py", "exporter.py", "main.py"):
            text = (ROOT / rel).read_text(encoding="utf-8")
            self.assertIn('getattr(sys, "_MEIPASS"', text, rel)


class InstallerTests(unittest.TestCase):
    """macOS installer helpers and release URLs are wired to rentasweep-releases."""

    def setUp(self):
        self.repo = ROOT.parent
        if not (self.repo / "install.sh").is_file():
            self.skipTest("repository installers are not present")
        self.shell = (self.repo / "install.sh").read_text(encoding="utf-8")
        self.ps1 = (self.repo / "install.ps1").read_text(encoding="utf-8")

    def test_release_repo_and_brand(self):
        for text in (self.shell, self.ps1):
            self.assertIn("RENTAGONE/rentasweep", text)
            self.assertIn("rentasweep-client.tar.gz", text)
            self.assertNotIn("renta" + "scout", text.lower())
            self.assertNotIn("rentagone.exe", text.lower())

    def test_macos_uses_isolated_venv_and_no_linux_packages(self):
        for marker in ("Darwin", "python3", "$HOME/.rentasweep", "venv", "$HOME/.local/bin", "rentasweep", "pbcopy", "open ", "mkdir -p"):
            self.assertIn(marker, self.shell, marker)
        self.assertNotIn("apt-get", self.shell)
        self.assertNotIn("pkg install", self.shell)
        self.assertNotIn("sudo", self.shell)

    def test_shell_script_parses(self):
        import shutil
        import subprocess

        if not shutil.which("sh"):
            self.skipTest("sh is not installed")
        check = subprocess.run(["sh", "-n", str(self.repo / "install.sh")], capture_output=True, text=True)
        self.assertEqual(check.returncode, 0, check.stderr)


class WiredFrontendTests(unittest.TestCase):
    """The v2 web frontend is wired to the real Worker contract."""

    def setUp(self):
        self.app = ROOT.parent / "cloudflare_app"
        if not (self.app / "public").is_dir():
            self.skipTest("cloudflare_app is not present in this package")

    def read(self, rel):
        return (self.app / rel).read_text(encoding="utf-8")

    def public_js(self):
        return "\n".join(
            p.read_text(encoding="utf-8")
            for p in sorted((self.app / "public" / "assets").glob("*.js"))
        )

    def test_clean_routes_and_404_page(self):
        worker = self.read("src/worker.js")
        for route in ("/login", "/signup", "/verify", "/logout", "/device", "/workspace", "/hq", "/docs", "/changelog", "/status", "/privacy", "/terms", "/refund", "/cookies"):
            self.assertIn('"' + route + '"', worker, route)
        assets = self.read("src/html_assets.js")
        self.assertIn("hqHtml", assets)
        self.assertNotIn('"/login":', assets)
        self.assertIn('not_found_handling = "404-page"', self.read("wrangler.toml"))
        self.assertIn('"/"', self.read("wrangler.toml"))
        self.assertIn('"/workspace/*"', self.read("wrangler.toml"))
        self.assertTrue((self.app / "public" / "404.html").is_file())
        self.assertTrue((self.app / "public" / "index.html").is_file())
        self.assertTrue((self.app / "public" / "workspace" / "index.html").is_file())
        self.assertIn("PUBLIC_APP_ROUTES", worker)
        self.assertIn("/p/", worker)
        self.assertFalse((ROOT.parent / "legacy_frontend").exists())
        for name in ("workspace.html", "login.html", "signup.html", "verify.html", "device.html", "docs.html", "status.html", "privacy.html", "terms.html", "changelog.html", "lists.js"):
            self.assertFalse((self.app / "public" / name).exists(), name)

    def test_config_and_status_contract(self):
        worker = self.read("src/worker.js")
        self.assertIn("payment_rails", worker)
        self.assertIn("feature_flags: flags", worker)
        self.assertIn("RATE_LIMITED", worker)
        js = self.public_js()
        self.assertIn("RATE_LIMITED", js)
        self.assertIn('"/api/health"', js)

    def test_legal_copy_and_install_docs(self):
        public_js = self.public_js()
        for marker in (
            "rentasweep.app@gmail.com", "Refund policy", "14 days", "7 days", "10 business days",
            "install.sh", "install.ps1", "rentasweep login", "rentasweep sweep --place", "rentasweep status",
        ):
            self.assertIn(marker, public_js, marker)

    def test_tui_signing_matches_worker_inputs(self):
        worker = self.read("src/worker.js")
        ingest_source = (ROOT / "rentasweep_tui" / "ingest.py").read_text(encoding="utf-8")
        session_source = (ROOT / "rentasweep_tui" / "session.py").read_text(encoding="utf-8")
        self.assertIn('BATCH_PATHS = ("/api/leads/sync", "/api/ingest", "/api/leads/batch")', ingest_source)
        self.assertIn("/device?code=", session_source)
        self.assertIn("/api/auth/device/start", session_source)
        self.assertIn("/api/auth/device/poll", session_source)
        for route in ("/api/leads/sync", "/api/leads", "/api/dnc", "/api/auth/device/start", "/api/auth/device/poll", "/api/auth/device/approve"):
            self.assertIn(route, worker, route)


class TestV14CliFixes(unittest.TestCase):
    def test_coordinate_place_keeps_real_input_in_name_and_command(self):
        from rentasweep_tui import wizard
        place = geo.geocode_custom("51.52,-0.15", PACKS, [])
        self.assertEqual(place["source"], "coordinates")
        self.assertNotIn("Custom coordinates", place["name"])
        self.assertIn("51.52", place["name"])
        cmd = wizard.command_string(place, "roofers", 10)
        self.assertIn("--place", cmd)
        self.assertIn("51.52,-0.15", cmd)
        self.assertNotIn("Custom coordinates", cmd)

    def test_saved_place_and_pack_commands_round_trip(self):
        from rentasweep_tui import wizard
        saved = {"name": "My Area", "raw_input": "Near the station", "coords": "1,2", "source": "custom_places.json"}
        self.assertIn("--place 'Near the station'", wizard.command_string(saved, "dentist", 25))
        pack = {"slug": "dhaka_bd", "name": "Dhaka, Bangladesh", "country": "Bangladesh"}
        place = {"name": "Banani", "source": "country_packs", "coords": "1,2"}
        self.assertIn("--country dhaka_bd --zone Banani", wizard.command_string(place, "dentist", 25, pack))

    def test_demo_status_does_not_pair_or_print_device_code(self):
        import subprocess
        env = dict(os.environ)
        env["PYTHONPATH"] = str(ROOT)
        proc = subprocess.run([sys.executable, "-m", "rentasweep_tui", "--demo", "--yes", "status", "--json"],
                              cwd=str(ROOT), env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        combined = proc.stdout + proc.stderr
        self.assertNotIn("PAIR THIS DEVICE", combined)
        self.assertNotIn("Waiting for approval", combined)
        payload = json.loads(proc.stdout)
        self.assertTrue(payload.get("ok"))
        self.assertEqual(payload.get("email"), demo.DEMO_EMAIL)


class TestV17CliCommands(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = os.getcwd()
        os.chdir(self.tmp.name)

    def tearDown(self):
        os.chdir(self.old)
        self.tmp.cleanup()

    def run_cli(self, argv, env=None):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(argv, env=dict(env or {}), keysrc=None, stream=io.StringIO())
        return code, out.getvalue()

    def test_discover_alias_and_packs(self):
        code, out = self.run_cli(["--demo", "--yes", "discover", "--country", "uk_gb", "--zone", "Harley Street",
                                  "--niche", "roofers", "--limit", "5", "--json"])
        data = json.loads(out)
        self.assertEqual((code, data["ok"], data["scanned"]), (0, True, 5))
        code, out = self.run_cli(["--demo", "--yes", "packs", "--json"])
        data = json.loads(out)
        self.assertEqual((code, data["count"]), (0, 20))

    def test_version_and_diagnostics(self):
        code, out = self.run_cli(["--demo", "--yes", "version", "--json"])
        data = json.loads(out)
        self.assertEqual((code, data["name"], data["runtime"]), (0, "rentasweep", "python"))
        code, out = self.run_cli(["--demo", "--yes", "diagnostics", "--json"])
        data = json.loads(out)
        self.assertIn("checks", data)
        self.assertTrue(any("Signed POST /api/session" in c["name"] for c in data["checks"]))

    def test_jobs_list_detail_and_missing(self):
        code, out = self.run_cli(["--demo", "--yes", "jobs", "--json"])
        data = json.loads(out)
        self.assertEqual((code, data["ok"], data["jobs"][0]["id"]), (0, True, 1))
        code, out = self.run_cli(["--demo", "--yes", "jobs", "--id", "1", "--json"])
        data = json.loads(out)
        self.assertEqual((code, data["job"]["id"], len(data["job"]["candidates"])), (0, 1, 1))
        code, out = self.run_cli(["--demo", "--yes", "jobs", "--id", "99", "--json"])
        data = json.loads(out)
        self.assertEqual((code, data["ok"], data["code"]), (1, False, "NOT_FOUND"))

    def test_audits_demo_is_clearly_sample(self):
        code, out = self.run_cli(["--demo", "--yes", "audits", "--url", "https://example.com", "--json"])
        data = json.loads(out)
        self.assertEqual((code, data["ok"], data["live"], data["sample"]), (0, True, False, True))
        self.assertIn("sample", data["note"].lower())

    def test_config_hides_secrets_and_validates_sets(self):
        path = Path(self.tmp.name) / "cfg.json"
        path.write_text(json.dumps({"session_hmac_secret": "s" * 40, "min_rating": 4.2}), encoding="utf-8")
        env = {"RENTASWEEP_CONFIG": str(path)}
        code, out = self.run_cli(["--demo", "--yes", "config", "--json"], env=env)
        data = json.loads(out)
        self.assertEqual((code, data["config"]["min_rating"]), (0, 4.2))
        self.assertNotIn("s" * 40, out)
        self.assertNotIn("session_hmac_secret", out)
        code, out = self.run_cli(["--demo", "--yes", "config", "--set", "min_rating", "9", "--json"], env=env)
        self.assertEqual(code, 2)
        code, out = self.run_cli(["--demo", "--yes", "config", "--set", "session_hmac_secret", "abc", "--json"], env=env)
        self.assertEqual(code, 2)
        code, out = self.run_cli(["--demo", "--yes", "config", "--set", "page_limit", "30", "--json"], env=env)
        data = json.loads(out)
        self.assertEqual((code, data["saved"], data["config"]["page_limit"]), (0, True, 30))
        self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["page_limit"], 30)

    def test_legacy_consume_quota_signs_when_secret_available(self):
        import auth_gatekeeper as gate
        captured = {}
        original = gate._post_backend_json

        def fake(config, payload, timeout=6):
            captured["payload"] = dict(payload)
            return {"ok": True, "leads_used": 3}, None

        gate._post_backend_json = fake
        try:
            secret = "k" * 32
            gate.consume_quota({"email": "owner@example.com", "license_key": ""},
                               {"backend_url": "https://example.com", "session_hmac_secret": secret}, 3, 1)
            payload = captured["payload"]
            body = {k: v for k, v in payload.items() if k != "signature"}
            self.assertTrue(gate.verify_session_signature(body, payload.get("signature"), secret))
            gate.consume_quota({"email": "owner@example.com", "license_key": ""},
                               {"backend_url": "https://example.com"}, 1, 0)
            self.assertNotIn("signature", captured["payload"])
        finally:
            gate._post_backend_json = original


if __name__ == "__main__":
    unittest.main()
