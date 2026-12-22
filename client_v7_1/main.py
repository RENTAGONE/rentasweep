#!/usr/bin/env python3
"""RentaSweep by RENTAGONE v7.1: terminal lead scraping, auditing and CRM pipeline.

Pure CLI/TUI for Termux, Windows, macOS and Linux. No Flask, no FastAPI, no
localhost ports, no browser. Rich dashboards when rich is installed, automatic
clean ANSI fallback when it is not.
"""

import argparse
import atexit
import hashlib
import json
import os
import shutil
import signal
import subprocess
import sys
import time

import auditor
import auth_gatekeeper
import config as app_config
import diagnostics
import discovery
import enricher
import exporter
import fact_sheet
import friction
import integrations
import models_niches
import offer_engine
import onboarding
import scorer
import scroller
import storage
import teaser
import track_c
import verifier
from markets import all_markets, get_market, market_choices
from markets.geocoder import geocode_custom_place
from providers import AllProvidersFailed, build_waterfalls

APP_DIR = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
VERSION = "1.0.0"
CHECKPOINT_KEY = "sweep_checkpoint"
COLS = min(46, shutil.get_terminal_size((46, 24)).columns)
_WAKE_HELD = False
try:
    import owner_console  # noqa: F401
except ImportError:
    owner_console = None



# ---- Termux integration --------------------------------------------
def acquire_wake_lock(log=None):
    global _WAKE_HELD
    if _WAKE_HELD:
        return True
    if not shutil.which("termux-wake-lock"):
        return False
    try:
        subprocess.run(
            ["termux-wake-lock"], timeout=8, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        _WAKE_HELD = True
        if log:
            log.log("Termux wake lock acquired")
        return True
    except (OSError, subprocess.SubprocessError):
        return False


def release_wake_lock(log=None):
    global _WAKE_HELD
    if not _WAKE_HELD:
        return False
    try:
        subprocess.run(
            ["termux-wake-unlock"], timeout=8, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        if log:
            log.log("Termux wake lock released")
    except (OSError, subprocess.SubprocessError):
        pass
    _WAKE_HELD = False
    return True


atexit.register(release_wake_lock)


# ---- UI layer -------------------------------------------------------
class PlainUI:
    """ANSI fallback UI with no third party dependency."""

    has_live = False

    def __init__(self):
        self.color = sys.stdout.isatty()
        self.cols = COLS

    def paint(self, text, style=""):
        if not self.color or not style:
            return text
        codes = {
            "bold": "1",
            "dim": "2",
            "red": "31",
            "green": "32",
            "yellow": "33",
            "blue": "34",
            "magenta": "35",
            "cyan": "36",
            "white": "37",
            "gold": "33;1",
        }
        code = codes.get(style)
        if not code:
            return text
        return "\033[" + code + "m" + text + "\033[0m"

    def say(self, text="", style=""):
        print(self.paint(str(text), style))

    def banner(self, text):
        self.say("")
        self.say("=" * self.cols, "cyan")
        for line in str(text).splitlines():
            self.say(line, "bold")
        self.say("=" * self.cols, "cyan")

    def rule(self, title):
        self.say("")
        self.say("-- " + str(title) + " " + "-" * max(1, self.cols - len(str(title)) - 4), "cyan")

    def table(self, headers, rows, title=None):
        if title:
            self.say(title, "bold")
        headers = [str(h) for h in headers]
        rows = [[str(cell) for cell in row] for row in rows]
        widths = [len(h) for h in headers]
        for row in rows:
            for index, cell in enumerate(row):
                if index < len(widths):
                    widths[index] = max(widths[index], len(cell))
        widths = [min(width, 22) for width in widths]
        while len(widths) > 1 and sum(widths) + 3 * (len(widths) - 1) > self.cols:
            widest = max(range(len(widths)), key=lambda i: widths[i])
            if widths[widest] <= 5:
                break
            widths[widest] -= 1

        def line(row):
            cells = []
            for index, cell in enumerate(row[: len(widths)]):
                cells.append(cell[: widths[index]].ljust(widths[index]))
            return " | ".join(cells).rstrip()

        print(line(headers))
        print("-+-".join("-" * width for width in widths))
        for row in rows:
            print(line(row))
        if not rows:
            print("(none)")

    def panel(self, title, lines):
        self.say("")
        head = "+-- " + str(title)[: max(1, self.cols - 8)] + " "
        self.say(head + "-" * max(1, self.cols - len(head)), "cyan")
        for line in lines:
            self.say("| " + str(line))
        self.say("+" + "-" * max(1, self.cols - 2), "cyan")

    def ask(self, prompt, default=""):
        suffix = " [" + str(default) + "]" if str(default) != "" else ""
        try:
            value = input(self.paint(str(prompt), "bold") + suffix + ": ").strip()
        except EOFError:
            return default
        return value if value else default

    def ask_confirm(self, prompt, default="n"):
        answer = self.ask(prompt + " (y/n)", default).lower()
        return answer.startswith("y")

    def pause(self):
        try:
            input(self.paint("Press Enter to continue...", "dim"))
        except EOFError:
            pass

    def clear(self):
        print("\n" * 2)


class RichUI(PlainUI):
    """Portrait Rich dashboard. Never uses multi-line Live redraws."""

    has_live = False

    def __init__(self):
        from rich.console import Console

        self.cols = COLS
        self.console = Console(highlight=False, soft_wrap=True, width=COLS)
        self.color = True

    def say(self, text="", style=""):
        self.console.print(str(text), style=style or None, markup=False)

    def banner(self, text):
        from rich.panel import Panel

        body = "\n".join(str(line) for line in str(text).splitlines())
        self.console.print(Panel.fit(body, border_style="cyan", width=COLS))

    def rule(self, title):
        self.console.rule("[bold cyan]" + str(title) + "[/bold cyan]")

    def build_table(self, headers, rows, title=None):
        from rich.markup import escape
        from rich.table import Table

        table = Table(
            title=title,
            header_style="bold cyan",
            show_lines=False,
            expand=False,
            width=COLS,
        )
        for index, header in enumerate(headers):
            justify = "right" if index > 1 and str(header) in (
                "Found", "Kept", "GOD", "Score", "Reviews", "Leads", "Value", "Calls"
            ) else "left"
            table.add_column(str(header), justify=justify, overflow="fold")
        for row in rows:
            table.add_row(*[escape(str(cell)) for cell in row])
        return table

    def table(self, headers, rows, title=None):
        self.console.print(self.build_table(headers, rows, title))

    def panel(self, title, lines):
        from rich.panel import Panel

        body = "\n".join(str(line) for line in lines)
        self.console.print(Panel(body, title=str(title), border_style="cyan", width=COLS))

    def clear(self):
        self.console.clear()


def make_ui(force_plain=False):
    if force_plain:
        return PlainUI()
    try:
        from rich.console import Console  # noqa: F401

        return RichUI()
    except Exception:
        return PlainUI()


def sweep_signature(tasks, depth="standard"):
    payload = [
        [
            task.get("zone"),
            task.get("model"),
            task.get("niche"),
            task.get("query"),
            task.get("tier"),
            task.get("pocket", {}).get("coords"),
        ]
        for task in tasks
    ]
    payload.append({"depth": depth})
    return hashlib.sha1(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()


class SweepDashboard:
    """Live progress table while pins run, with a plain line fallback."""

    def __init__(self, ui, total):
        self.ui = ui
        self.total = max(int(total), 1)
        self.rows = []
        self.live = None

    def _render(self):
        title = "Live sweep " + str(len(self.rows)) + "/" + str(self.total)
        return self.ui.build_table(
            ["Zone", "Niche", "Found", "Kept", "GOD", "Status"],
            self.rows[-12:],
            title=title,
        )

    def add(self, zone, niche, found, kept, god, status):
        short_zone = str(zone)[:24]
        short_niche = str(niche)[:20]
        self.rows.append([short_zone, short_niche, found, kept, god, status])
        if self.live:
            try:
                self.live.update(self._render())
            except Exception:
                self.live = None
        if not self.live:
            self.ui.say(
                "  [" + str(status) + "] " + short_zone + " / " + short_niche
                + " found " + str(found) + " kept " + str(kept) + " god " + str(god),
                "dim",
            )

    def stop(self):
        if self.live:
            try:
                self.live.stop()
            except Exception:
                pass
            self.live = None


# ---- engine ---------------------------------------------------------
class Engine:
    def __init__(self, ui, plain=False, interactive=False, create_account=True):
        self.ui = ui
        self.plain = plain
        self.config = app_config.load_config()
        self.log = exporter.Logger(max_bytes=self.config.get("log_max_bytes") or 2000000)
        self.store = storage.Store()
        self.market = get_market(self.config.get("market"))
        if create_account:
            self.account = auth_gatekeeper.ensure_account(
                ui,
                self.config,
                market_slug=self.market.MARKET["slug"],
                interactive=interactive,
            )
        else:
            self.account = auth_gatekeeper.load_account(self.config)
        if self.account and self.account.get("country"):
            known = all_markets()
            country = str(self.account.get("country"))
            current = str(self.config.get("market") or "")
            if country in known and current not in known:
                self.config["market"] = country
                self.config.save()
        self.market = get_market(self.config.get("market"))
        self._boot_paywall_checked = False
        if self.account and str(self.config.get("backend_url") or "").strip():
            self.account = auth_gatekeeper.refresh_from_backend(self.config, self.account)
        self.session_result = {"ok": True, "source": "local"}
        if self.account:
            self.session_result = auth_gatekeeper.ensure_session(
                self.account,
                self.config,
                requested_country=self.market.MARKET["slug"],
            )
            if not self.session_result.get("ok"):
                self.log.log(
                    "Session denied: " + str(self.session_result.get("error") or "unknown"), "WARN"
                )
            elif self.session_result.get("billing"):
                self.config["billing_config"] = self.session_result["billing"]
            if self.session_result.get("ok"):
                loaded = all_markets()
                account_country = str((self.account or {}).get("country") or "")
                configured = str(self.config.get("market") or "")
                if account_country in loaded and configured not in loaded:
                    self.config["market"] = account_country
                    self.config.save()
                self.market = get_market(self.config.get("market"))
        self._boot_paywall_checked = False
        self.maps_waterfall = None
        self.organic_waterfall = None
        self.rebuild_waterfall()
        self.migrate()

    def migrate(self):
        legacy_leads = app_config.load_legacy_leads()
        if legacy_leads and self.store.count_leads() > 0:
            try:
                backup = self.store.backup(keep=int(self.config.get("backup_keep") or 5))
                self.log.log("Pre-migration database backup: " + os.path.basename(backup))
            except Exception as err:  # noqa: BLE001
                self.log.log("Pre-migration backup failed: " + str(err), "WARN")
        imported = self.store.migrate_legacy(legacy_leads)
        seen = app_config.load_seen_places()
        if seen:
            self.store.mark_seen(sorted(seen))
        cleanup = self.store.cleanup_v3()
        if cleanup["removed"]:
            self.log.log("Removed " + str(cleanup["removed"]) + " sandbox test rows")
            self.ui.say("Removed " + str(cleanup["removed"]) + " sandbox test rows.", "yellow")
        if cleanup["retagged"]:
            self.log.log("Retagged " + str(cleanup["retagged"]) + " legacy rows to model 1 aesthetic")
        if cleanup["removed"] or cleanup["retagged"]:
            self.export_csvs()
        if imported:
            self.log.log("Migrated " + str(imported) + " leads from all_locked_leads.json")
        if seen:
            self.log.log("Migrated " + str(len(seen)) + " seen places into SQLite")

    def rebuild_waterfall(self):
        self.maps_waterfall, self.organic_waterfall = build_waterfalls(
            self.config,
            logger=self.log,
            on_dead=self.on_key_dead,
            on_call=self.store.increment_credit,
            mode=self.config.get("mode") or "hybrid",
        )
        self.waterfall = self.maps_waterfall

    def on_key_dead(self, provider, key, reason):
        kind = provider + "_keys"
        keys = self.config.get(kind) or []
        if key in keys:
            keys.remove(key)
            self.config[kind] = keys
        dead = self.config.get("dead_keys") or []
        if key not in dead:
            dead.append(key)
        self.config["dead_keys"] = dead
        self.config.save()
        self.log.log("Key burned for " + provider + ": " + str(reason), "WARN")

    # ---- header and plans ------------------------------------------
    def header(self):
        stats = self.store.stats()
        totals = self.store.credit_totals()
        serper = int(totals.get("serper_maps_calls", 0)) + int(totals.get("serper_organic_calls", 0))
        serpapi = int(totals.get("serpapi_maps_calls", 0)) + int(totals.get("serpapi_organic_calls", 0))
        free = int(totals.get("zero_cost_calls", 0))
        badge = auth_gatekeeper.plan_badge(self.account, stats["total"], self.config)
        brand = "RentaSweep by RENTAGONE"
        if auth_gatekeeper.feature_allowed(self.account, "white_label") and self.config.get("white_label_name"):
            brand = str(self.config.get("white_label_name"))
        lines = [
            brand + " v7.0",
            badge,
            "Country " + self.market.MARKET["name"] + " (" + self.market.MARKET["gl"] + ")",
            "Mode " + str(self.config.get("mode") or "hybrid")
            + " | Depth " + str(self.config.get("scan_depth") or "standard").replace("_", " "),
            "Credits Serper " + str(serper) + " | SerpApi " + str(serpapi) + " | Zero-Cost " + str(free),
            "Leads " + str(stats["total"]) + " | GOD " + str(stats["god"])
            + " | Pending sheet " + str(stats["pending_sync"]),
            "Session " + str(self.session_result.get("source") or "local"),
        ]
        update = auth_gatekeeper.update_banner(self.config, VERSION)
        if update:
            lines.append(update)
        self.ui.banner("\n".join(lines))

    def account_is_active(self):
        return bool(self.account) and bool(self.account.get("active", True))

    def locked_count(self):
        return int(self.store.stats()["total"])

    def paywall(self, reason):
        """Local paywall. Never sends a webhook, never pings the owner."""
        lines = auth_gatekeeper.paywall_text(reason, self.account, self.config)
        self.ui.panel("PRO UPGRADE REQUIRED", lines)
        choice = self.ui.ask("[K] Enter License Key | [P] Submit Payment / TRX ID | [0] Back", "0").strip().lower()
        if choice in ("k", "key", "license"):
            key = self.ui.ask("License key", "").strip()
            if key:
                ok, _plan, message = auth_gatekeeper.activate_license(key, self.config, self.account)
                self.account = auth_gatekeeper.load_account(self.config)
                self.ui.say(message, "green" if ok else "red")
                self.log.log("License activation for " + str(self.account.get("email")) + ": " + message)
                self.ui.pause()
        elif choice in ("p", "pay", "payment", "trx"):
            self.submit_payment()
        return False

    def submit_payment(self):
        """Explicit in-app TRX proof submission. Never called automatically."""
        if not str(self.config.get("backend_url") or "").strip():
            self.ui.say("Set the backend URL in Settings 19 before submitting payment.", "yellow")
            self.ui.pause()
            return False
        self.ui.say("Plans: STARTER, PRO_MONTHLY, AGENCY, VIP_GIFT", "bold")
        plan = self.ui.ask("Plan", "STARTER").strip().upper()
        trx = self.ui.ask("TRX ID or transaction reference", "").strip()
        if not trx:
            self.ui.say("A transaction reference is required.", "yellow")
            self.ui.pause()
            return False
        amount = self.ui.ask("Amount paid", "").strip()
        sender = self.ui.ask("Sender wallet or name (optional)", "").strip()
        result = auth_gatekeeper.submit_payment(
            self.account, self.config, trx_id=trx, plan=plan, amount=amount, sender=sender
        )
        ok = bool(result.get("ok"))
        self.log.log(
            "Payment proof " + ("submitted" if ok else "failed") + ": " + trx[:24],
            "INFO" if ok else "WARN",
        )
        self.ui.say(
            "Payment proof submitted. The owner will verify and upgrade your account."
            if ok
            else "Submission failed: " + str(result.get("error") or "backend unreachable"),
            "green" if ok else "red",
        )
        self.ui.pause()
        return ok

    def gate(self, feature):
        allowed, reason = auth_gatekeeper.gate_feature(self.account, feature)
        if allowed:
            return True
        self.paywall(reason)
        return False

    def trial_status(self):
        return auth_gatekeeper.trial_status(self.account, self.locked_count(), self.config)

    def ensure_run_allowed(self):
        status = self.trial_status()
        if status["allowed"]:
            return True
        self.paywall(status["reason"])
        return False

    # ---- menus ------------------------------------------------------
    def ask_int(self, prompt, default, low, high):
        raw = self.ui.ask(prompt, str(default))
        try:
            value = int(str(raw).strip())
        except (TypeError, ValueError):
            return int(default)
        return max(int(low), min(int(high), value))

    def main_menu(self):
        while True:
            self.ui.clear()
            self.header()
            if not self._boot_paywall_checked:
                self._boot_paywall_checked = True
                if self.account and auth_gatekeeper.is_trial(self.account):
                    status = self.trial_status()
                    if not status["allowed"]:
                        self.paywall(status["reason"])
            if not self.account_is_active():
                self.ui.say("Account suspended by the owner backend.", "red")
                self.ui.say("1 Enter a license key   2 Exit", "bold")
                choice = self.ui.ask("Choose", "2")
                if choice == "1":
                    key = self.ui.ask("License key", "").strip()
                    if key:
                        _ok, _plan, message = auth_gatekeeper.activate_license(key, self.config, self.account)
                        self.account = auth_gatekeeper.load_account(self.config)
                        self.ui.say(message, "green" if self.account_is_active() else "red")
                        self.ui.pause()
                    continue
                self.shutdown()
                return
            self.ui.say("1  RUN SWEEP - model, niche, zone, depth", "bold")
            self.ui.say("2  CUSTOM QUERY - run your own search phrase")
            self.ui.say("3  CRM VIEWER - " + str(self.store.stats()["total"]) + " leads and demo briefs")
            self.ui.say("4  NODE 2 WAVE - export the top 5 lead packet")
            self.ui.say("5  UPDATE STATUS - move a lead forward")
            self.ui.say("6  SETTINGS - keys, Sheet, Discord, country")
            self.ui.say("7  SYNC SHEET - resume interrupted row sync")
            self.ui.say("8  LOGS AND EXPORT - copy logs to Downloads")
            self.ui.say("9  CREDIT LEDGER - see API and zero-cost calls")
            self.ui.say("10 SETUP DOCTOR - check this device")
            self.ui.say("11 INFO GUIDE - learn modes, limits and fields")
            self.ui.say("12 ACCOUNT - plan, license, payment")
            self.ui.say("13 QUICK SETUP - one box keys and links")
            self.ui.say("14 TRACK C - off-Maps social discovery")
            self.ui.say("15 CLOUD SYNC - score, redact and push to D1")
            self.ui.say("F  FOLLOW-UP - Day 3 and Day 7 queue")
            self.ui.say("T  FILTER AND TAG - bulk CRM actions")
            self.ui.say("O  FACT SHEETS - export raw factual audit JSON")
            self.ui.say("A  AUTO-PILOT - top un-swept districts")
            self.ui.say("0  EXIT - close the engine safely")
            choice = self.ui.ask("Choose", "0").strip().lower()
            handlers = {
                "1": self.menu_sweep,
                "2": self.menu_custom,
                "3": self.menu_crm,
                "4": self.menu_wave,
                "5": self.menu_status,
                "6": self.menu_settings,
                "7": self.menu_sync,
                "8": self.menu_logs,
                "9": self.show_credits,
                "10": self.menu_doctor,
                "11": self.menu_info,
                "i": self.menu_info,
                "12": self.menu_account,
                "13": self.menu_quick_setup,
                "14": self.menu_track_c,
                "15": self.menu_cloud_sync,
                "c": self.menu_track_c,
                "f": self.menu_followup,
                "t": self.menu_bulk_tags,
                "o": self.menu_fact_sheets,
                "a": self.menu_autopilot,
                "q": self.menu_quick_setup,
                "quick": self.menu_quick_setup,
                "0": None,
            }
            if choice == "0":
                self.shutdown()
                return
            handler = handlers.get(choice)
            if not handler:
                self.ui.say("Unknown choice.", "red")
                continue
            try:
                handler()
            except KeyboardInterrupt:
                self.ui.say("")
                self.ui.say("Cancelled.", "yellow")
            except Exception as err:  # noqa: BLE001 - menu must survive bad input
                self.log.log("Menu error: " + repr(err), "ERROR")
                self.ui.say("Error: " + str(err), "red")
                self.ui.pause()

    def shutdown(self):
        release_wake_lock(self.log)
        self.store.close()
        self.ui.say("Engine closed. Leads and logs are saved.", "green")

    def menu_quick_setup(self):
        """One-box smart paste onboarding, then a local verification pass."""
        self.ui.clear()
        self.ui.rule("One-box quick setup")
        self.ui.say("Step 1 of 2: paste any setup values", "bold")
        self.ui.say("Keys, Sheet URL, Apps Script, Discord, CRM, Gemini or Groq.")
        self.ui.say("Type free for DuckDuckGo only, or press Enter to skip.")
        raw = self.ui.ask("Smart paste", "free").strip()
        changed = []
        if raw.lower() in ("free", "zero", "none", ""):
            self.config["mode"] = "free"
            self.config.save()
            self.ui.say("Free mode selected. DuckDuckGo needs no key.", "green")
        else:
            found = onboarding.detect(raw)
            changed = onboarding.apply(found, self.config)
            if changed:
                self.ui.say("Detected and saved: " + ", ".join(changed), "green")
            else:
                self.ui.say("No recognized key or URL found. Nothing was saved.", "yellow")
            if not (self.config.get("serper_keys") or self.config.get("serpapi_keys")):
                self.config["mode"] = "free"
                self.config.save()
        self.rebuild_waterfall()

        self.ui.say("")
        self.ui.say("Step 2 of 2: save and verify", "bold")
        self.config.save()
        if self.account:
            self.session_result = auth_gatekeeper.ensure_session(
                self.account, self.config, requested_country=self.market.MARKET["slug"]
            )
            if self.session_result.get("billing"):
                self.config["billing_config"] = self.session_result["billing"]
                self.config.save()
        results = diagnostics.run_checks(self.store, self.config, base_dir=os.getcwd())
        failures = diagnostics.failed(results)
        warnings = [row for row in results if row["status"] == "WARN"]
        self.ui.say(
            "Saved. " + str(len(results)) + " checks, " + str(len(warnings)) + " warnings, "
            + str(len(failures)) + " failures.",
            "green" if not failures else "red",
        )
        if failures:
            for row in failures:
                self.ui.say("FAIL " + row["check"] + ": " + row["detail"], "red")
        self.log.log("One-box quick setup completed: " + ("mode " + str(self.config.get("mode"))))
        self.ui.pause()

    # ---- info explorer ---------------------------------------------
    def info_topics(self):
        return [
            ("Engine Modes Explained", [
                "Hybrid (50 Percent Credit Saver): Maps discovery uses your API keys,",
                "organic website checks run on built-in DuckDuckGo. Best balance.",
                "",
                "API Waterfall: Serper first, SerpApi backup, zero-cost safety net.",
                "Fastest and most accurate. Burns API credits on every page.",
                "",
                "100 Percent Free Mode: DuckDuckGo HTML plus page sniffing only.",
                "No API key needed. Slower, lower coverage, zero credit cost.",
            ]),
            ("Scan Depths Explained", [
                "Standard: one center pin per zone, pages 1 to 5.",
                "Deep Scroll (5-Point Compass Grid): center, NE, NW, SE, SW pins.",
                "It catches clinics one to two blocks off the main road.",
                "",
                "Saturation Blitz (9-Point Grid): a 3x3 bounding box over the zone.",
                "Max coverage for agencies hunting every lead in a dense area.",
                "",
                "Duplicate place ids across pins are removed before verification,",
                "so you never pay twice for the same clinic.",
            ]),
            ("Lead Tracks and Scoring", [
                "Track A (Confirmed No Website): no Maps site and no organic site.",
                "The cleanest first website sale. Offer tier: First Blood.",
                "",
                "Track B (Broken, Parked or Social Only): a dead domain,",
                "a free subdomain, or a Facebook page with no home domain.",
                "Offer tier: Flagship. Whale potential is higher.",
                "",
                "GOD-TIER: 4.8 stars with 40 or more reviews, or a Tier-1",
                "Track A clinic with 25 or more reviews. Score is 0 to 100.",
                "Weights: quality floor 10, rating 25, reviews 25, zone 20, track 20.",
            ]),
            ("60-Second Setup Guide", [
                "1. Get a free Serper.dev key (2,500 credits) at serper.dev.",
                "2. Optionally get SerpApi (250 searches per month) at serpapi.com.",
                "3. Settings, Add API keys, paste both keys in one line.",
                "4. Google Sheets: paste your Master Relay Apps Script URL, or",
                "   press [C] inside Sheet settings to copy the Code.gs template.",
                "5. Discord alerts: paste a channel webhook URL, then Test Discord.",
                "6. Run a Tier-1 sweep in Hybrid mode and open your Sheet.",
                "",
                "Installers: install_termux.sh, install_mac_linux.sh, install_windows.bat.",
            ]),
        ]

    def menu_info(self):
        topics = self.info_topics()
        while True:
            self.ui.clear()
            self.ui.rule("[I] Info and Feature Guide")
            for index, (title, _lines) in enumerate(topics, start=1):
                self.ui.say(str(index) + "  " + title)
            self.ui.say("0  Back")
            choice = self.ui.ask("Topic", "0")
            if choice == "0":
                return
            if choice.isdigit() and 1 <= int(choice) <= len(topics):
                title, lines = topics[int(choice) - 1]
                self.ui.panel(title, lines)
                self.ui.pause()

    # ---- sweep setup -----------------------------------------------
    def choose_model_niche(self):
        models = list(models_niches.MODELS.items())
        rows = []
        for index, (slug, model) in enumerate(models, start=1):
            rows.append([index, model["name"], len(model["niches"])])
        self.ui.table(["#", "Model", "Niches"], rows, "Website Models")
        choice = self.ui.ask("Model number or 'a' for all", "a").lower()
        if choice in ("a", "all", ""):
            return list(models_niches.all_pairs())
        try:
            index = int(choice)
            slug = models[index - 1][0]
        except (ValueError, IndexError):
            self.ui.say("Invalid model.", "red")
            return None
        model = models_niches.MODELS[slug]
        niches = list(model["niches"].items())
        rows = []
        for idx, (niche_slug, niche) in enumerate(niches, start=1):
            rows.append([idx, niche["label"], "; ".join(niche["queries"])])
        self.ui.table(["#", "Niche", "Queries"], rows, model["name"])
        pick = self.ui.ask("Niche number or 'a' for all niches", "a").lower()
        if pick in ("a", "all", ""):
            return [(slug, niche_slug) for niche_slug in model["niches"]]
        try:
            niche_slug = niches[int(pick) - 1][0]
        except (ValueError, IndexError):
            self.ui.say("Invalid niche.", "red")
            return None
        return [(slug, niche_slug)]

    def choose_pockets(self, market=None):
        market = market or self.market
        pockets = market.pockets()
        rows = [[p["number"], p["name"], p.get("city") or market.MARKET["city"], p["tier"]] for p in pockets]
        self.ui.table(["#", "Zone", "City", "Tier"], rows, market.MARKET["name"] + " zones")
        prompt = "Zones: all, tier1, numbers like 1,3,5 or c for custom place"
        choice = self.ui.ask(prompt, "all").lower()
        if choice in ("c", "custom"):
            place = self.ui.ask("Custom place name or lat,lng", "")
            found = geocode_custom_place(place)
            if not found:
                self.ui.say("Could not geocode that place. Add it to custom_places.json.", "red")
                return []
            if not auth_gatekeeper.feature_allowed(self.account, "custom_place"):
                self.paywall(auth_gatekeeper.feature_reason("custom_place"))
                return []
            self.ui.say(
                "Custom place: " + found["name"] + " in " + found["market"].MARKET["name"]
                + " at " + found["coords"],
                "green",
            )
            return [found["zone"]]
        if choice in ("all", "a", ""):
            return pockets
        if choice in ("tier1", "tier-1", "t1"):
            return market.tier1_pockets()
        numbers = []
        for chunk in choice.replace(" ", ",").split(","):
            if chunk.isdigit():
                numbers.append(int(chunk))
        selected = market.select_pockets(numbers)
        if not selected:
            self.ui.say("No valid zones selected.", "red")
            return []
        return selected

    def choose_depth(self):
        depths = list(scroller.SCAN_DEPTHS)
        rows = []
        for index, depth in enumerate(depths, start=1):
            rows.append([index, depth, scroller.DEPTH_LABELS[depth]])
        self.ui.table(["#", "Depth", "What it does"], rows, "Scan depth")
        current = str(self.config.get("scan_depth") or "standard")
        pick = self.ui.ask("Depth name or number", current).strip().lower()
        chosen = None
        if pick.isdigit() and 1 <= int(pick) <= len(depths):
            chosen = depths[int(pick) - 1]
        elif pick in depths:
            chosen = pick
        if not chosen:
            self.ui.say("Invalid depth.", "red")
            return None
        allowed, reason = auth_gatekeeper.gate_feature(self.account, chosen)
        if not allowed and chosen != "standard":
            self.paywall(reason)
            return None
        self.config["scan_depth"] = chosen
        self.config.save()
        return chosen

    def menu_sweep(self):
        if not self.ensure_run_allowed():
            return
        pairs = self.choose_model_niche()
        if not pairs:
            return
        trial = auth_gatekeeper.is_trial(self.account)
        if trial:
            pockets = auth_gatekeeper.top_trial_pockets(self.market, 3)
            if not pockets:
                self.ui.say("No Tier-1 districts in this country pack.", "red")
                return
            depth = "standard"
            self.ui.say("Trial sweep: top 3 Tier-1 districts, hybrid mode, 3 pages.", "yellow")
        else:
            pockets = self.choose_pockets()
            if not pockets:
                return
            if len(pockets) > 1 and not self.gate("multi_zone"):
                return
            depth = self.choose_depth()
            if not depth:
                return
        tasks = self.build_tasks(pairs, pockets)
        self.ui.say("")
        self.ui.say("Queries to run: " + str(len(tasks)), "bold")
        self.ui.say(
            "Floor: rating " + str(self.config["min_rating"])
            + "+, reviews " + str(self.config["min_reviews"]) + "+",
            "dim",
        )
        pages = self.ask_int("Pages per query (1-5)", self.config.get("pages_per_query") or 3, 1, 5)
        if auth_gatekeeper.is_trial(self.account):
            pages = min(3, pages)
        quota = self.ask_int("Target lead quota", self.config.get("target_quota") or 25, 0, 10000)
        cap = self.ask_int(
            "Max API credits for this sweep (0 is unlimited)",
            self.config.get("max_credits_per_sweep") or 0,
            0,
            1000000,
        )
        if trial:
            self.config["mode"] = "hybrid"
            self.config["scan_depth"] = "standard"
            pages = min(3, pages)
            self.rebuild_waterfall()
        self.config["pages_per_query"] = pages
        self.config["target_quota"] = quota
        self.config["max_credits_per_sweep"] = cap
        self.config.save()
        if not self.ui.ask_confirm("Start sweep now", "y"):
            return
        self.run_sweep(
            tasks, "Sweep", pages=pages, quota=quota, credit_cap=cap, depth=depth
        )

    def auto_sweep(self, cron=False):
        """Sweep the top three un-swept districts ranked by opportunity."""
        swept = {
            str(row.get("zone") or "")
            for row in self.store.district_yield(self.market.MARKET["slug"])
            if int(row.get("swept") or 0) > 0
        }
        ranked = sorted(
            self.market.pockets(),
            key=lambda item: (
                float(item.get("market_opportunity") or 0)
                + float(item.get("website_opportunity") or 0)
            ),
            reverse=True,
        )
        fresh = [item for item in ranked if item["name"] not in swept]
        pockets = (fresh or ranked)[: max(1, int(self.config.get("cron_max_zones") or 3))]
        if not pockets:
            self.ui.say("No districts available for auto-pilot.", "yellow")
            return None
        pairs = [models_niches.all_pairs()[0]]
        depth = str(self.config.get("scan_depth") or "standard")
        allowed, _reason = auth_gatekeeper.gate_feature(self.account, depth)
        if depth != "standard" and not allowed:
            depth = "standard"
        tasks = self.build_tasks(pairs, pockets)
        if not cron:
            self.ui.table(
                ["#", "Zone", "Tier", "Opportunity"],
                [[i, p["name"], p.get("tier"), round(float(p.get("market_opportunity") or 0) + float(p.get("website_opportunity") or 0), 2)] for i, p in enumerate(pockets, 1)],
                "Auto-pilot best zones",
            )
            if not self.ui.ask_confirm("Run auto-pilot on these " + str(len(pockets)) + " districts", "y"):
                return None
        if cron:
            self.config["resume_sweeps"] = False
            self.store.delete_meta(CHECKPOINT_KEY)
        return self.run_sweep(
            tasks, "Cron auto-pilot" if cron else "Auto-pilot",
            pages=min(5, int(self.config.get("pages_per_query") or 3)),
            quota=int(self.config.get("target_quota") or 25),
            credit_cap=int(self.config.get("max_credits_per_sweep") or 0),
            depth=depth,
        )

    def menu_autopilot(self):
        self.auto_sweep(cron=False)

    def menu_track_c(self):
        if not self.gate("track_c"):
            return
        pairs = self.choose_model_niche()
        if not pairs:
            return
        pockets = self.choose_pockets()
        if not pockets:
            return
        pockets = pockets[:3]
        niches = []
        for model_slug, niche_slug in pairs:
            label = models_niches.niche_label(model_slug, niche_slug)
            niches.append(str(label).split("(")[0].strip().lower())
        niches = discovery.unique_terms(niches)
        session = auth_gatekeeper.ensure_session(
            self.account, self.config, requested_country=self.market.MARKET["slug"]
        )
        if not session.get("ok"):
            self.ui.say("Session blocked: " + str(session.get("error")), "red")
            return

        def pocket_for(zone_name):
            return next((pocket for pocket in pockets if pocket.get("name") == zone_name), pockets[0])

        def maps_fn(query, zone_name=""):
            pocket = pocket_for(zone_name)
            try:
                return self.maps_waterfall.search_maps(
                    query, coords=pocket.get("coords") or "", limit=3, page=1,
                    market=self.market, zone=pocket.get("name") or "",
                )
            except Exception:
                return []

        def organic_fn(query, zone_name=""):
            pocket = pocket_for(zone_name)
            return self.organic_waterfall.search_organic(
                query, limit=8, market=self.market, zone=pocket.get("name") or ""
            )

        acquire_wake_lock(self.log)
        try:
            candidates = track_c.discover(
                self.market, organic_fn, niches=niches,
                zones=[pocket["name"] for pocket in pockets], maps_fn=maps_fn,
            )
            existing = self.store.all_leads(limit=5000)
            added = 0
            for candidate in candidates:
                pocket = pocket_for(candidate.get("zone") or "")
                candidate["zone"] = pocket["name"]
                candidate["tier"] = pocket.get("tier") or "Tier-2"
                candidate["market_opportunity"] = pocket.get("market_opportunity") or 0.65
                merged, _is_new = track_c.merge_or_create(existing, candidate, self.market)
                merged["model"] = pairs[0][0]
                merged["niche"] = pairs[0][1]
                merged = scorer.classify(merged, self.market)
                merged = offer_engine.apply_offer(merged, existing)
                merged["key"] = storage.lead_key(merged)
                self.store.add_lead(merged)
                existing = [lead for lead in existing if lead.get("key") != merged["key"]]
                existing.append(merged)
                added += 1
                if merged.get("god"):
                    integrations.notify_god(self.config, merged, log=self.log)
            self.log.log("Track C scanned " + str(len(pockets)) + " districts: " + str(added) + " social candidates")
            self.ui.panel(
                "Track C results",
                ["Districts: " + str(len(pockets)), "Social candidates: " + str(len(candidates)), "Leads merged: " + str(added)],
            )
            auth_gatekeeper.consume_quota(
                self.account, self.config, leads_used=self.locked_count(),
                sweeps_today_count=auth_gatekeeper.sweeps_today(self.account),
            )
        finally:
            release_wake_lock(self.log)
        self.ui.pause()

    def menu_followup(self):
        buckets = self.store.followup_queue()
        rows = []
        flat = []
        for day in sorted(buckets):
            for lead in buckets[day]:
                flat.append(lead)
                rows.append([len(flat), "Day " + str(day), str(lead.get("name") or "")[:22], lead.get("zone") or "", lead.get("status") or ""])
        self.ui.table(["#", "Due", "Clinic", "Zone", "Status"], rows, "Follow-up queue")
        if not flat:
            self.ui.say("No contacted leads are due yet.", "green")
            self.ui.pause()
            return
        pick = self.ui.ask("Lead number to bump, or 0 back", "0")
        if not pick.isdigit() or int(pick) < 1 or int(pick) > len(flat):
            return
        lead = flat[int(pick) - 1]
        text = exporter.build_followup_message(lead)
        ok = exporter.copy_to_clipboard(text)
        self.ui.panel(
            "Day " + str(lead.get("follow_up_day") or 3) + " bump",
            text.splitlines()[:10] + ["Copied: " + ("yes" if ok else "no"), "1 Mark CONTACTED  0 Back"],
        )
        if self.ui.ask("Action", "0") == "1":
            self.store.bulk_status([lead["key"]], "CONTACTED", note="Day " + str(lead.get("follow_up_day") or 3) + " bump sent")
            self.store.mark_followup(lead["key"], 0)
            self.ui.say("Marked CONTACTED and rescheduled.", "green")
            self.ui.pause()

    def menu_bulk_tags(self):
        choices = [("1", "track_c", "Track C only"), ("2", "god", "GOD-TIER"), ("3", "pixels", "Has ad pixels"), ("4", "no_booking", "No booking")]
        for number, _name, label in choices:
            self.ui.say(number + " " + label)
        pick = self.ui.ask("Filter", "0")
        selected = next((item for item in choices if item[0] == pick), None)
        if not selected:
            return
        leads = self.store.filter_leads(selected[1])
        self.lead_table(leads)
        if not leads:
            self.ui.pause()
            return
        status = self.ui.ask("Bulk status (LOCKED, CONTACTED, REPLY, DEMO_SENT, CLOSED) or 0", "0").upper()
        if status == "REPLY":
            status = "REPLIED"
        if status == "0" or status not in storage.VALID_STATUSES:
            return
        if self.ui.ask_confirm("Apply " + status + " to " + str(len(leads)) + " filtered leads", "n"):
            changed = self.store.bulk_status([lead["key"] for lead in leads], status, note="Bulk tag: " + selected[2])
            self.ui.say("Updated " + str(len(changed)) + " leads.", "green")
            self.log.log("Bulk status " + status + " on " + str(len(changed)) + " leads")
        self.ui.pause()

    def apply_contact_routes(self, lead):
        """Route WhatsApp only with explicit evidence, tel: to other numbers.

        verifier.contact_routes produces a wa.me link only when the lead has
        whatsapp_verified=True plus a usable number. A mobile number alone is
        DIRECT_MOBILE_UNVERIFIED and gets a tel: link. No guessed WhatsApp
        link is ever produced.
        """
        routes = verifier.contact_routes(lead, self.market)
        lead["is_mobile"] = routes.get("is_mobile")
        lead["whatsapp_verified"] = bool(routes.get("whatsapp_verified"))
        lead["phone_state"] = routes.get("phone_state") or "UNCLASSIFIED"
        lead["wa_number"] = routes.get("wa_number") or ""
        lead["wa_link"] = routes.get("wa_link") or ""
        lead["tel_link"] = routes.get("tel_link") or ""
        lead["messenger_link"] = lead.get("messenger_link") or routes.get("messenger_link") or ""
        lead["instagram_dm"] = routes.get("instagram_dm") or ""
        return lead

    def menu_cloud_sync(self):
        """Score and sync the local CRM into Cloudflare D1."""
        if not str(self.config.get("backend_url") or "").strip():
            self.ui.say("Set the backend URL in Settings or Quick Setup first.", "yellow")
            self.ui.pause()
            return
        leads = self.store.all_leads(limit=100)
        if not leads:
            self.ui.say("No local leads to push yet.", "yellow")
            self.ui.pause()
            return
        scored = auth_gatekeeper.score_and_filter(self.account, self.config, leads)
        if not scored.get("ok"):
            self.ui.say("Cloud scoring failed: " + str(scored.get("error")), "red")
            self.ui.pause()
            return
        unlocked = scored.get("unlocked") or []
        locked = scored.get("locked") or []
        pushed = 0
        if unlocked and self.ui.ask_confirm("Push " + str(len(unlocked)) + " unlocked rows to D1", "y"):
            result = auth_gatekeeper.cloud_sync(self.account, self.config, unlocked)
            if result.get("ok"):
                pushed = int(result.get("synced") or 0)
                self.ui.say("Synced " + str(pushed) + " rows to Cloudflare D1.", "green")
            else:
                self.ui.say("Cloud sync failed: " + str(result.get("error")), "red")
        if locked:
            for row in locked:
                row["key"] = storage.lead_key(row)
                self.store.add_lead(row)
            self.ui.say(
                "Stored " + str(len(locked)) + " blind teaser rows. Upgrade to unlock them.",
                "yellow",
            )
        counts = scored.get("counts") or {}
        self.ui.panel(
            "Cloud sync",
            [
                "Plan: " + str(scored.get("plan") or "FREE"),
                "Unlocked: " + str(counts.get("unlocked", len(unlocked))),
                "Locked: " + str(counts.get("locked", len(locked))),
                "Daily remaining: " + str(counts.get("daily_remaining", "n/a")),
                "Pushed: " + str(pushed),
            ],
        )
        self.ui.pause()

    def menu_fact_sheets(self):
        """Export one clean factual JSON fact sheet per lead. No pitch copy."""
        leads = self.store.all_leads(limit=100000)
        if not leads:
            self.ui.say("No leads stored yet. Run a sweep first.", "yellow")
            self.ui.pause()
            return
        folder = os.path.join(exporter.export_root(), "fact_sheets")
        self.ui.say("Writing " + str(len(leads)) + " fact sheets to " + folder, "dim")
        written = 0
        for lead in leads:
            try:
                fact_sheet.write_fact_sheet(lead, folder)
                written += 1
            except OSError as err:
                self.log.log("Fact sheet write failed: " + str(err), "WARN")
        self.ui.say("Exported " + str(written) + " raw fact sheets.", "green")
        self.ui.say("Each file holds verified facts and the factual friction audit only.", "dim")
        self.ui.pause()

    def build_tasks(self, pairs, pockets, custom_query=None, custom_model=None, custom_niche=None):
        """Build one clean task per term, zone and page set.

        v7.1 routes this through discovery so a term like "dental implant
        center" is never emitted twice as "<term> Center", which used to burn
        two API credits on the same intent.
        """
        if custom_query:
            tasks = []
            for model_slug, niche_slug in pairs:
                for pocket in pockets:
                    tasks.append(
                        {
                            "pocket": pocket,
                            "zone": pocket["name"],
                            "tier": pocket["tier"],
                            "model": model_slug,
                            "niche": niche_slug,
                            "query": str(custom_query).strip(),
                            "search_term": str(custom_query).strip(),
                            "custom": True,
                        }
                    )
            return tasks
        return discovery.build_tasks(pairs, pockets)

    def menu_custom(self):
        if not self.ensure_run_allowed():
            return
        self.ui.rule("Custom query run")
        model_label = self.ui.ask("Model label", "Custom Model")
        niche_label = self.ui.ask("Niche label", "Custom Niche")
        query = self.ui.ask("Search query", "")
        if not query:
            self.ui.say("A query is required.", "red")
            return
        trial = auth_gatekeeper.is_trial(self.account)
        if trial:
            pockets = auth_gatekeeper.top_trial_pockets(self.market, 3)
            depth = "standard"
            self.ui.say("Trial custom run: top 3 Tier-1 districts, 3 pages.", "yellow")
        else:
            pockets = self.choose_pockets()
            if not pockets:
                return
            if len(pockets) > 1 and not self.gate("multi_zone"):
                return
            depth = self.choose_depth()
            if not depth:
                return
        model_slug = model_label.strip()
        niche_slug = niche_label.strip()
        tasks = self.build_tasks(
            [(model_slug, niche_slug)],
            pockets,
            custom_query=query,
            custom_model=model_slug,
            custom_niche=niche_slug,
        )
        pages = self.ask_int("Pages per query (1-5)", self.config.get("pages_per_query") or 3, 1, 5)
        if trial:
            pages = min(3, pages)
            self.config["mode"] = "hybrid"
            self.rebuild_waterfall()
        if self.ui.ask_confirm("Run " + str(len(tasks)) + " custom queries", "y"):
            self.run_sweep(tasks, "Custom run", pages=pages, depth=depth)

    # ---- sweep execution -------------------------------------------
    def organic(self, query):
        return self.organic_waterfall.search_organic(
            query, limit=8, market=self.market
        )

    def run_sweep(
        self,
        tasks,
        label="Sweep",
        pages=None,
        quota=None,
        credit_cap=None,
        recheck_skipped=False,
        depth=None,
    ):
        mode = str(self.config.get("mode") or "hybrid")
        pages = max(1, min(5, int(pages if pages is not None else self.config.get("pages_per_query") or 3)))
        quota = max(0, int(quota if quota is not None else self.config.get("target_quota") or 25))
        cap = max(
            0,
            int(credit_cap if credit_cap is not None else self.config.get("max_credits_per_sweep") or 0),
        )
        depth = str(depth or self.config.get("scan_depth") or "standard")
        if depth not in scroller.SCAN_DEPTHS:
            depth = "standard"
        min_page = int(self.config.get("pages_min_results") or 15)
        if not self.account_is_active():
            self.paywall("Account Suspended: Contact support")
            return None
        status = self.trial_status()
        if not status["allowed"]:
            self.paywall(status["reason"])
            return None
        if not self.maps_waterfall.active():
            self.ui.say(
                "No live API keys and zero-cost search is unavailable. Open Settings and add keys.",
                "red",
            )
            return None
        if not tasks:
            self.ui.say("No queries to run.", "yellow")
            return None
        if auth_gatekeeper.is_trial(self.account):
            if depth != "standard":
                self.paywall(auth_gatekeeper.feature_reason(depth))
                return None
            if self.market.MARKET["slug"] != str(self.account.get("country") or ""):
                self.paywall(auth_gatekeeper.feature_reason("multi_country"))
                return None
            trial_zones = {task["zone"] for task in tasks}
            allowed_zones = {
                pocket["name"] for pocket in auth_gatekeeper.top_trial_pockets(self.market, 3)
            }
            if len(trial_zones) > 3 or any(zone not in allowed_zones for zone in trial_zones):
                self.paywall("Trial Limit: Top 3 Tier-1 Districts Only")
                return None
            if any(not str(task.get("tier") or "").lower().startswith("tier-1") for task in tasks):
                self.paywall("Trial Limit: Tier-1 Districts Only")
                return None
            if mode != "hybrid":
                self.paywall("Trial Limit: Hybrid Mode Only")
                return None
            pages = min(3, pages)
        else:
            if str(self.account.get("plan")) not in (auth_gatekeeper.AGENCY, auth_gatekeeper.OWNER):
                if self.market.MARKET["slug"] != str(self.account.get("country") or ""):
                    self.paywall(auth_gatekeeper.feature_reason("multi_country"))
                    return None
            allowed, reason = auth_gatekeeper.gate_feature(self.account, depth)
            if depth != "standard" and not allowed:
                self.paywall(reason)
                return None

        session = auth_gatekeeper.ensure_session(
            self.account, self.config, requested_country=self.market.MARKET["slug"]
        )
        self.session_result = session
        if not session.get("ok"):
            self.log.log("Sweep blocked by session: " + str(session.get("error")), "WARN")
            self.ui.say("Session blocked: " + str(session.get("error") or "remote session denied"), "red")
            self.ui.say("Connect once with a valid backend session and try again.", "yellow")
            return None
        if session.get("billing"):
            self.config["billing_config"] = session["billing"]
        if session.get("source") == "remote_hmac":
            self.market = get_market(self.config.get("market"))
            for task in tasks:
                fresh_zone = self.market.zone_by_name(task.get("zone"))
                if fresh_zone:
                    task["pocket"] = fresh_zone
                    task["tier"] = fresh_zone.get("tier") or task.get("tier")

        auth_gatekeeper.record_sweep(self.account, self.config)
        signature = sweep_signature(tasks, depth)
        start_index = 0
        stats_base = None
        done_pages = set()
        checkpoint = self.store.get_meta(CHECKPOINT_KEY)
        if checkpoint and checkpoint.get("signature") == signature:
            saved = int(checkpoint.get("index") or 0)
            if 0 < saved < len(tasks):
                if self.config.get("resume_sweeps", True) and self.ui.ask_confirm(
                    "Resume interrupted sweep at query " + str(saved + 1) + " of " + str(len(tasks)),
                    "y",
                ):
                    start_index = saved
                    stats_base = checkpoint.get("stats") or {}
                    done_pages = set(checkpoint.get("completed_pages") or [])
                else:
                    self.store.delete_meta(CHECKPOINT_KEY)

        self.log.log(
            "Starting " + label + " in " + mode + " mode, depth " + depth + ": "
            + str(len(tasks)) + " queries, " + str(pages) + " pages each, resumed from "
            + str(start_index)
        )
        acquire_wake_lock(self.log)
        dash = SweepDashboard(self.ui, len(tasks) - start_index)
        stats = {
            "market": self.market.MARKET["name"],
            "mode": mode,
            "depth": depth,
            "pages": pages,
            "quota": quota,
            "pins": 0,
            "deduped": 0,
            "queries": 0,
            "found": 0,
            "kept": 0,
            "god": 0,
            "track_a": 0,
            "track_b": 0,
            "track_c": 0,
            "zones": len({task["zone"] for task in tasks}),
            "provider_errors": 0,
            "notified": 0,
            "duration": "",
            "resumed_from": start_index,
            "serper_calls": 0,
            "serpapi_calls": 0,
            "zero_cost_calls": 0,
        }
        if stats_base:
            for field in (
                "queries", "found", "kept", "god", "track_a", "track_b", "track_c",
                "provider_errors", "notified", "pins", "deduped",
            ):
                try:
                    stats[field] = int(stats_base.get(field) or 0)
                except (TypeError, ValueError):
                    stats[field] = 0

        credit_before = self.store.credit_totals()
        outcomes = self.store.seen_outcomes()
        for row in self.store.conn.execute("SELECT key, place_id FROM leads"):
            outcomes[row["key"]] = "LOCKED"
            if row["place_id"]:
                outcomes["pid:" + str(row["place_id"])] = "LOCKED"

        def credit_delta():
            current = self.store.credit_totals()
            return {
                name: int(current.get(name, 0)) - int(credit_before.get(name, 0))
                for name in set(list(current.keys()) + list(credit_before.keys()))
            }

        def api_used():
            delta = credit_delta()
            return sum(
                int(delta.get(name, 0))
                for name in (
                    "serper_maps_calls",
                    "serper_organic_calls",
                    "serpapi_maps_calls",
                    "serpapi_organic_calls",
                )
            )

        trial_active = auth_gatekeeper.is_trial(self.account)
        trial_limit = int(self.config.get("trial_leads") or auth_gatekeeper.TRIAL_LEADS)
        base_locked = self.locked_count()
        trial_remaining = max(0, trial_limit - base_locked) if trial_active else 10 ** 9

        new_leads = []
        offer_pool = self.store.all_leads(limit=2000)
        exhausted_sent = False
        floor_rating = float(self.config.get("min_rating") or 4.5)
        floor_reviews = int(self.config.get("min_reviews") or 20)
        limit = int(self.config.get("page_limit") or 20)
        started = time.time()
        next_index = start_index
        completed = False
        stop_reason = ""

        def stop_now(signum, frame):
            raise KeyboardInterrupt()

        old_term = None
        try:
            old_term = signal.getsignal(signal.SIGTERM)
            signal.signal(signal.SIGTERM, stop_now)
        except (ValueError, OSError):
            old_term = None

        try:
            for index in range(start_index, len(tasks)):
                task = tasks[index]
                next_index = index
                if quota and stats["kept"] >= quota:
                    stop_reason = "quota"
                    break
                stats["queries"] += 1
                pins = scroller.build_pins(task["pocket"].get("coords"), depth)
                stats["pins"] += len(pins)
                candidates = []
                task_found = 0
                query_done = True
                for pin in pins:
                    for page in range(1, pages + 1):
                        page_key = (
                            str(task["zone"]) + "|" + str(task["query"]) + "|"
                            + str(pin["label"]) + "|" + str(page)
                        )
                        if page_key in done_pages:
                            continue
                        if quota and stats["kept"] >= quota:
                            stop_reason = "quota"
                            query_done = False
                            break
                        if trial_active and len(new_leads) >= trial_remaining:
                            stop_reason = "trial"
                            query_done = False
                            break
                        if cap and api_used() >= cap:
                            stop_reason = "cap"
                            query_done = False
                            break
                        try:
                            places = self.maps_waterfall.search_maps(
                                task["query"],
                                coords=pin["coords"],
                                limit=limit,
                                page=page,
                                market=self.market,
                                zone=task["zone"] + " " + str(task["pocket"].get("city") or ""),
                            )
                        except AllProvidersFailed as err:
                            stats["provider_errors"] += 1
                            self.log.log("Provider waterfall failed: " + str(err), "WARN")
                            dash.add(task["zone"], task["query"], 0, 0, 0, "PROVIDER DOWN")
                            if not self.maps_waterfall.active() and not exhausted_sent:
                                integrations.notify_keys(
                                    self.config,
                                    "All keys failed during " + label + ". Detail: " + str(err)[:400],
                                    log=self.log,
                                )
                                exhausted_sent = True
                                exporter.termux_notify(
                                    "API keys exhausted", "Open Settings and add fresh keys."
                                )
                                self.ui.say("All API keys are dead. Add keys in Settings.", "red")
                                stop_reason = "keys"
                                query_done = False
                            break

                        found = len(places)
                        task_found += found
                        for place in places:
                            place = dict(place)
                            place["overlap_group"] = self.market.MARKET["overlap_group"]
                            candidates.append(place)
                        done_pages.add(page_key)
                        dash.add(
                            task["zone"],
                            task["query"] + " " + str(pin["label"]) + " p" + str(page),
                            found,
                            0,
                            0,
                            "DONE",
                        )
                        self.save_checkpoint(signature, index, stats, label, done_pages)
                        if found < min_page:
                            break
                    if stop_reason in ("keys", "cap", "quota", "trial") or not query_done:
                        break
                if stop_reason in ("keys", "cap", "quota", "trial"):
                    if stop_reason == "quota":
                        completed = True
                    break
                if not query_done:
                    break

                unique = scroller.dedupe_overlap(
                    candidates, self.market.MARKET["overlap_group"]
                )
                stats["deduped"] += len(unique)
                stats["found"] += task_found
                task_kept = 0
                task_god = 0
                zone_context = task["zone"] + " " + str(task["pocket"].get("city") or "")
                audit_cache = {}
                preaudit_urls = [
                    str(place.get("website") or "").strip()
                    for place in unique
                    if str(place.get("website") or "").strip()
                ]
                if preaudit_urls:
                    for url, result in zip(preaudit_urls, auditor.audit_many(preaudit_urls)):
                        audit_cache[url] = result

                def task_organic(query, _context=zone_context):
                    return self.organic_waterfall.search_organic(
                        query, limit=8, market=self.market, zone=_context
                    )

                for place in unique:
                    if quota and stats["kept"] >= quota:
                        stop_reason = "quota"
                        break
                    if trial_active and len(new_leads) >= trial_remaining:
                        stop_reason = "trial"
                        break
                    candidate_key = str(place.get("place_id") or "")
                    key = storage.lead_key(place)
                    place_id = candidate_key
                    outcome = outcomes.get(key) or outcomes.get("pid:" + place_id)
                    if outcome == "LOCKED":
                        continue
                    if outcome == "SKIPPED" and not recheck_skipped:
                        continue
                    outcomes.pop(key, None)

                    if models_niches.is_noise(place.get("name")):
                        self.store.mark_outcome(key, place_id, "SKIPPED")
                        outcomes[key] = "SKIPPED"
                        continue
                    rating = float(place.get("rating") or 0)
                    reviews = int(place.get("reviews") or 0)
                    if rating and rating < floor_rating:
                        self.store.mark_outcome(key, place_id, "SKIPPED")
                        outcomes[key] = "SKIPPED"
                        continue
                    if reviews and reviews < floor_reviews:
                        self.store.mark_outcome(key, place_id, "SKIPPED")
                        outcomes[key] = "SKIPPED"
                        continue
                    if storage.blacklist_match(place.get("name"), place.get("phone")):
                        self.store.mark_outcome(key, place_id, "SKIPPED")
                        outcomes[key] = "SKIPPED"
                        continue

                    guard = self.market.validate_place(place, task["zone"])
                    if not guard["ok"]:
                        self.store.mark_outcome(key, place_id, "SKIPPED")
                        outcomes[key] = "SKIPPED"
                        self.log.log(
                            "GEO GUARD skipped " + str(place.get("name")) + ": " + str(guard["reason"]),
                            "WARN",
                        )
                        continue

                    phone = self.market.normalize_phone(place.get("phone"))
                    if not phone["ok"]:
                        self.store.mark_outcome(key, place_id, "SKIPPED")
                        outcomes[key] = "SKIPPED"
                        continue

                    try:
                        verdict = verifier.verify_lead(
                            place,
                            self.market,
                            organic_fn=task_organic,
                            site_timeout=int(self.config.get("site_timeout") or 6),
                            sniff=bool(self.config.get("sniff_parked", True)),
                            city=str(task["pocket"].get("city") or self.market.MARKET["city"]),
                            zone=task["zone"],
                        )
                    except AllProvidersFailed:
                        stats["provider_errors"] += 1
                        self.log.log("Organic verification aborted: providers failed", "WARN")
                        self.store.mark_outcome(key, place_id, "SKIPPED")
                        outcomes[key] = "SKIPPED"
                        continue
                    except Exception as err:  # noqa: BLE001
                        self.log.log(
                            "Verification error for " + str(place.get("name")) + ": " + str(err),
                            "ERROR",
                        )
                        self.store.mark_outcome(key, place_id, "SKIPPED")
                        outcomes[key] = "SKIPPED"
                        continue
                    if not verdict["accepted"]:
                        self.store.mark_outcome(key, place_id, "SKIPPED")
                        outcomes[key] = "SKIPPED"
                        continue

                    site_url = verdict.get("site_url") or ""
                    try:
                        audit = audit_cache.get(str(site_url or "").strip())
                        if audit is None:
                            audit = auditor.audit_site(
                                site_url,
                                timeout=min(8, max(2, int(self.config.get("site_timeout") or 6))),
                            )
                    except Exception as err:  # noqa: BLE001 - audit must not kill a sweep
                        self.log.log("Audit failed for " + str(place.get("name")) + ": " + str(err), "WARN")
                        audit = auditor.audit_site("")
                    if audit.get("healthy_skip"):
                        self.store.mark_outcome(key, place_id, "SKIPPED")
                        outcomes[key] = "SKIPPED"
                        self.log.log("Modern healthy site skipped: " + str(place.get("name")))
                        continue
                    lead = {
                        "place_id": place.get("place_id") or "",
                        "name": place.get("name") or "",
                        "model": task["model"],
                        "niche": task["niche"],
                        "zone": task["zone"],
                        "tier": task["tier"],
                        "track": verdict["track"],
                        "track_note": verdict["track_note"],
                        "rating": place.get("rating") or 0,
                        "reviews": place.get("reviews") or 0,
                        "phone": phone["phone"],
                        "whatsapp_verified": bool(audit.get("has_whatsapp_widget")),
                        "wa_number": phone["wa_number"] if audit.get("has_whatsapp_widget") else "",
                        "is_mobile": phone.get("is_mobile"),
                        "wa_link": self.market.wa_link(phone["wa_number"]) if audit.get("has_whatsapp_widget") else "",
                        "fb_url": verdict["fb_url"],
                        "messenger_link": verdict.get("messenger_link") or "",
                        "site_url": site_url,
                        "proof": verdict["proof"],
                        "address": place.get("address") or "",
                        "maps_url": place.get("maps_url") or "",
                        "status": "LOCKED",
                        "source": "custom" if task.get("custom") else "sweep",
                        "ssl_ok": audit["ssl_ok"],
                        "has_booking_widget": audit["has_booking_widget"],
                        "has_whatsapp_widget": audit["has_whatsapp_widget"],
                        "cms_platform": audit["cms_platform"],
                        "ad_pixels": audit["ad_pixels"],
                        "schema_types": audit["schema_types"],
                        "missing_ai_schema": audit["missing_ai_schema"],
                        "mobile_ready": audit.get("mobile_ready"),
                        "http_status": audit.get("http"),
                        "site_health_score": audit.get("site_health_score"),
                        "site_load_seconds": audit.get("load_seconds"),
                        "conversion_path": audit.get("conversion_path"),
                        "is_modern": audit.get("is_modern"),
                        "defects": audit.get("defects") or [],
                        "market_opportunity": task["pocket"].get("market_opportunity") or 0.65,
                    }
                    lead = self.apply_contact_routes(lead)
                    lead = scorer.classify(lead, self.market)
                    lead = enricher.enrich_lead(lead, audit, self.market)
                    lead = offer_engine.apply_offer(lead, offer_pool)
                    lead["key"] = storage.lead_key(lead)
                    offer_pool.append(lead)
                    self.apply_whale_tag(lead)
                    self.store.add_lead(lead)
                    self.store.mark_outcome(key, place_id, "LOCKED")
                    outcomes[key] = "LOCKED"
                    new_leads.append(lead)
                    task_kept += 1
                    stats["kept"] += 1
                    if lead["track"] == "Track A":
                        stats["track_a"] += 1
                    elif lead["track"] == "Track C":
                        stats["track_c"] += 1
                    else:
                        stats["track_b"] += 1
                    if lead["god"]:
                        stats["god"] += 1
                        task_god += 1
                        if auth_gatekeeper.feature_allowed(self.account, "discord_cards"):
                            ok, _, _ = integrations.notify_god(self.config, lead, log=self.log)
                            if ok:
                                stats["notified"] += 1
                                lead["discord_sent"] = 1
                                self.store.mark_discord_sent([lead.get("key")])
                        exporter.termux_notify(
                            "GOD lead locked",
                            lead["name"] + " | " + lead["zone"] + " | " + lead["phone"],
                        )
                    self.log.log(
                        "LOCKED " + lead["name"] + " | " + lead["track"] + " | score "
                        + str(lead["score"]) + " | " + lead["phone"]
                    )
                self.store.record_district_yield(
                    self.market.MARKET["slug"],
                    task["zone"],
                    len(unique),
                    task_kept,
                    task["pocket"].get("website_opportunity") or 0.0,
                )
                dash.add(task["zone"], task["query"], task_found, task_kept, task_god, "DONE")
                if stop_reason in ("quota", "trial"):
                    completed = stop_reason == "quota"
                    break
                next_index = index + 1
                self.save_checkpoint(signature, next_index, stats, label, done_pages)
            else:
                completed = True
        except KeyboardInterrupt:
            stats["interrupted"] = True
            self.log.log("Sweep interrupted by user", "WARN")
            self.ui.say("")
            self.ui.say(
                "Sweep stopped. Progress is checkpointed and locked leads are saved.", "yellow"
            )
        finally:
            dash.stop()
            release_wake_lock(self.log)
            if completed:
                self.store.delete_meta(CHECKPOINT_KEY)
            else:
                self.save_checkpoint(signature, next_index, stats, label, done_pages)
            if old_term is not None:
                try:
                    signal.signal(signal.SIGTERM, old_term)
                except (ValueError, OSError):
                    pass

        delta = credit_delta()
        stats["serper_calls"] = int(delta.get("serper_maps_calls", 0)) + int(
            delta.get("serper_organic_calls", 0)
        )
        stats["serpapi_calls"] = int(delta.get("serpapi_maps_calls", 0)) + int(
            delta.get("serpapi_organic_calls", 0)
        )
        stats["zero_cost_calls"] = int(delta.get("zero_cost_calls", 0))
        stats["duration"] = str(int(time.time() - started)) + "s"
        stats["keys_burned"] = len(self.maps_waterfall.dead) + len(self.organic_waterfall.dead)
        stats["stop_reason"] = stop_reason
        if new_leads:
            scores = [int(lead.get("score") or 0) for lead in new_leads]
            stats["avg_score"] = int(round(sum(scores) / float(len(scores)))) if scores else 0
            zone_counts = {}
            for lead in new_leads:
                zone_counts[lead.get("zone")] = zone_counts.get(lead.get("zone"), 0) + 1
            stats["top_zone"] = max(zone_counts, key=zone_counts.get) if zone_counts else "n/a"
        if stats.get("kept"):
            files = self.export_csvs()
            for name in files:
                self.log.log("CSV written: " + name)
            try:
                backup = self.store.backup(keep=int(self.config.get("backup_keep") or 5))
                self.log.log("Run backup: " + os.path.basename(backup))
            except Exception as err:  # noqa: BLE001
                self.log.log("Run backup failed: " + str(err), "WARN")
        sync = integrations.sync_pending(self.config, self.store, log=self.log)
        stats["synced"] = sync.get("pushed", 0)
        quota_result = auth_gatekeeper.consume_quota(
            self.account,
            self.config,
            leads_used=self.locked_count(),
            sweeps_today_count=auth_gatekeeper.sweeps_today(self.account),
        )
        stats["quota_checked"] = "yes" if quota_result.get("ok") else "no"
        if not quota_result.get("ok"):
            self.log.log(
                "Server quota check failed: " + str(quota_result.get("error") or "unreachable"),
                "WARN",
            )
        elif quota_result.get("bound_devices") is not None:
            stats["bound_devices"] = quota_result.get("bound_devices")
        if stats["queries"]:
            integrations.notify_run(self.config, stats, log=self.log)
            exporter.termux_notify(
                "Sweep complete",
                "Kept " + str(stats["kept"]) + " | GOD " + str(stats["god"]) + " | " + stats["duration"],
            )

        rows = [
            ["Kept", stats["kept"]],
            ["GOD-TIER", stats["god"]],
            ["Track A", stats["track_a"]],
            ["Track B", stats["track_b"]],
            ["Track C", stats["track_c"]],
            ["Queries", stats["queries"]],
            ["Scan depth", depth.replace("_", " ")],
            ["Pins scanned", stats["pins"]],
            ["Deduped places", stats["deduped"]],
            ["Pages per query", pages],
            ["Target quota", quota if quota else "none"],
            ["Engine mode", mode],
            ["Serper credits", stats["serper_calls"]],
            ["SerpApi credits", stats["serpapi_calls"]],
            ["Zero-cost calls", stats["zero_cost_calls"]],
            ["Duration", stats["duration"]],
            ["Keys burned", stats.get("keys_burned", 0)],
            ["Average score", stats.get("avg_score", 0)],
            ["Top zone", stats.get("top_zone", "n/a")],
            ["Sheet synced", sync.get("pushed", 0)],
            ["Sheet pending", sync.get("failed", 0)],
            ["Discord cards", stats.get("notified", 0)],
            ["Server quota", stats.get("quota_checked", "local")],
        ]
        if start_index:
            rows.append(["Resumed from query", start_index + 1])
        if stop_reason:
            rows.append(["Stopped early", stop_reason])
        self.ui.table(["Result", "Value"], rows, label + " summary")
        self.log.log(
            "Finished " + label + ": kept " + str(stats["kept"]) + ", god "
            + str(stats["god"]) + ", depth " + depth + ", duration " + stats["duration"]
        )
        if auth_gatekeeper.is_trial(self.account):
            current = self.trial_status()
            if not current["allowed"]:
                self.paywall(current["reason"])
        return stats

    def apply_whale_tag(self, lead):
        digits = "".join(ch for ch in str(lead.get("phone") or "") if ch.isdigit())
        if not digits:
            return
        others = self.store.leads_by_phone_digits(digits)
        if not others:
            return
        group = verifier.tag_multi_branch([lead] + others)
        stamp = time.strftime("%Y-%m-%d %H:%M:%S")
        for item in group:
            key = item.get("key")
            if key:
                self.store.conn.execute(
                    "UPDATE leads SET track_note = ?, updated_at = ? WHERE key = ?",
                    (item.get("track_note"), stamp, key),
                )
        self.store.conn.commit()

    def save_checkpoint(self, signature, index, stats, label, completed_pages=None):
        try:
            self.store.set_meta(
                CHECKPOINT_KEY,
                {
                    "signature": signature,
                    "index": int(index),
                    "stats": stats,
                    "label": label,
                    "completed_pages": sorted(completed_pages or []),
                    "saved_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                },
            )
        except Exception as err:  # noqa: BLE001
            self.log.log("Checkpoint failed: " + str(err), "WARN")

    def export_csvs(self, leads=None):
        leads = self.store.all_leads(limit=100000)
        groups = {}
        for lead in leads:
            groups.setdefault((lead.get("model") or "", lead.get("niche") or ""), []).append(lead)
        written = []
        for (model, niche), items in groups.items():
            if model in models_niches.MODELS:
                filename = models_niches.csv_name(model, niche)
            else:
                filename = (
                    "model_" + models_niches.safe_token(model)
                    + "_niche_" + models_niches.safe_token(niche) + ".csv"
                )
            self.store.export_csv(items, filename)
            written.append(filename)
        return written

    # ---- CRM --------------------------------------------------------
    def pipeline_line(self):
        stats = self.store.stats()
        parts = []
        for status in storage.VALID_STATUSES:
            parts.append(status + " " + str(stats["by_status"].get(status, 0)))
        parts.append("GOD " + str(stats["god"]))
        return "Pipeline: " + " | ".join(parts)

    def lead_table(self, leads, start=0):
        """46 column safe table. Locked cloud rows render as blind teasers."""
        rows = []
        for index, lead in enumerate(leads, start=start + 1):
            if teaser.is_locked(lead):
                rows.append(
                    [
                        index,
                        str(lead.get("teaser") or teaser.teaser_line(lead))[:30],
                        str(lead.get("zone") or "")[:12],
                        "C",
                        lead.get("friction_score") or 0,
                        "LOCK",
                        "LOCKED",
                    ]
                )
                continue
            rows.append(
                [
                    index,
                    str(lead.get("name") or "")[:22],
                    str(lead.get("zone") or "")[:14],
                    ("A" if lead.get("track") == "Track A" else "C" if lead.get("track") == "Track C" else "B"),
                    lead.get("friction_score") or 0,
                    "G" if lead.get("god") else "-",
                    lead.get("status") or "",
                ]
            )
        self.ui.table(
            ["#", "Clinic", "Zone", "Trk", "Fric", "G", "Status"],
            rows,
            "CRM: " + str(len(leads)) + " leads",
        )

    def lead_detail(self, lead):
        if teaser.is_locked(lead):
            self.ui.panel("Locked cloud lead", teaser.card_lines(lead))
            return
        lines = [
            "Clinic: " + str(lead.get("name") or ""),
            "Model: " + integrations.display_model(lead.get("model")),
            "Niche: " + integrations.display_niche(lead.get("model"), lead.get("niche")),
            "Zone: " + str(lead.get("zone") or "") + " (" + str(lead.get("tier") or "") + ")",
            "Track: " + str(lead.get("track_note") or lead.get("track") or ""),
            "Offer: " + str(lead.get("offer_tier") or ""),
            "Score: " + str(lead.get("score") or 0) + "/100",
            "Score parts: "
            + ", ".join(
                key + " " + str(value)
                for key, value in scorer.breakdown(
                    lead.get("rating"), lead.get("reviews"), lead.get("tier"), lead.get("track")
                ).items()
            ),
            "Rating: " + str(lead.get("rating") or 0) + " from " + str(lead.get("reviews") or 0) + " reviews",
            "Phone: " + str(lead.get("phone") or ""),
            "WhatsApp: " + str(lead.get("wa_link") or ""),
            "Facebook: " + str(lead.get("fb_url") or "none"),
            "Messenger: " + str(lead.get("messenger_link") or "none"),
            "Site: " + str(lead.get("site_url") or "none"),
            "Site health: " + str(lead.get("site_health_score") or 0) + "/100",
            "Load: " + str(lead.get("site_load_seconds") or 0) + "s",
            "Conversion path: " + str(lead.get("conversion_path") or "none"),
            "Social: " + str(lead.get("instagram_url") or lead.get("fb_url") or "none"),
            "Traction: " + str(lead.get("followers") or 0) + " followers | " + str(lead.get("views") or 0) + " views",
            "Local Alpha: " + str(lead.get("local_alpha") or "not calculated"),
            "Recommended: " + str(lead.get("recommended_offer") or ""),
            "CMS: " + str(lead.get("cms_platform") or "unknown"),
            "Ad pixels: " + str(lead.get("ad_pixels") or "none"),
            "Booking widget: " + ("yes" if lead.get("has_booking_widget") else "no"),
            "WhatsApp widget: " + ("yes" if lead.get("has_whatsapp_widget") else "no"),
            "AI schema: " + ("missing" if lead.get("missing_ai_schema") else "present"),
            "Email: " + str(lead.get("email_found") or "none"),
            "Friction: " + str(lead.get("friction_score") or 0) + "/100 ("
            + str(lead.get("leak_count") or 0) + " verified defects)",
            "Capability: " + str(lead.get("capability_tier") or "Standard Practice"),
            "Friction detail: " + str(lead.get("leak_summary") or "not audited"),
            "Sales hook: " + str(lead.get("sales_hook") or ""),
            "Pitch: " + str(lead.get("prefilled_wa_pitch") or "no number"),
            "Proof: " + str(lead.get("proof") or ""),
            "Address: " + str(lead.get("address") or ""),
            "Status: " + str(lead.get("status") or ""),
            "Synced: " + ("yes" if lead.get("synced") else "no"),
            "Note: " + str(lead.get("note") or ""),
        ]
        self.ui.panel("Lead detail", lines)

    def menu_crm(self):
        term = ""
        offset = 0
        page_size = 25
        while True:
            self.ui.clear()
            self.ui.rule("CRM viewer")
            self.ui.say(self.pipeline_line(), "dim")
            total = self.store.count_leads(term or None)
            if offset >= total and offset > 0:
                offset = max(0, total - page_size)
            if term:
                leads = self.store.search_leads(term, limit=page_size, offset=offset)
            else:
                leads = self.store.all_leads(limit=page_size, offset=offset)
            if not leads:
                self.ui.say("No leads in this view.", "yellow")
                self.ui.say("s search | c clear | 0 back")
                choice = self.ui.ask("Action", "0").lower()
                if choice == "s":
                    term = self.ui.ask("Search name, phone, zone or status", "")
                    offset = 0
                elif choice == "c":
                    term = ""
                elif choice == "0":
                    return
                continue
            if term:
                self.ui.say("Filter: " + term, "yellow")
            self.lead_table(leads, start=offset)
            self.ui.say(
                "Showing " + str(offset + 1) + " to " + str(offset + len(leads)) + " of " + str(total),
                "dim",
            )
            self.ui.say("Number detail | n next | p prev | s search | c clear")
            self.ui.say("e export page | d demo brief | j raw fact sheet | 0 back")
            choice = self.ui.ask("Action", "0").lower()
            if choice == "0":
                return
            if choice == "n":
                if offset + page_size < total:
                    offset += page_size
                else:
                    self.ui.say("Last page.", "yellow")
                    self.ui.pause()
            elif choice == "p":
                offset = max(0, offset - page_size)
            elif choice == "s":
                term = self.ui.ask("Search name, phone, zone or status", "")
                offset = 0
            elif choice == "c":
                term = ""
                offset = 0
            elif choice == "e":
                path = self.store.export_csv(leads, "crm_view.csv")
                self.log.log("CRM view exported: " + path)
                self.ui.say("Exported this page to " + path, "green")
                self.ui.pause()
            elif choice == "j":
                pick = self.ui.ask("Lead number for the raw fact sheet", "1")
                try:
                    index = int(pick) - 1
                    chosen = leads[index] if 0 <= index < len(leads) else None
                except (TypeError, ValueError):
                    chosen = None
                if not chosen:
                    self.ui.say("No lead at that number.", "red")
                    self.ui.pause()
                    continue
                folder = os.path.join(exporter.export_root(), "fact_sheets")
                path = fact_sheet.write_fact_sheet(chosen, folder)
                self.ui.say("Fact sheet written to " + path, "green")
                self.ui.pause()
            elif choice == "d":
                pick = self.ui.ask("Lead number for demo brief", "1")
                try:
                    lead = leads[int(pick) - 1]
                except (ValueError, IndexError):
                    self.ui.say("Invalid lead number on this page.", "red")
                    self.ui.pause()
                    continue
                path = exporter.export_demo_brief(lead)
                self.log.log("Demo brief written: " + path)
                self.ui.say("Demo brief saved: " + path, "green")
                self.ui.pause()
            elif choice.isdigit():
                local = int(choice) - 1 - offset
                if 0 <= local < len(leads):
                    self.lead_actions(leads[local])
                else:
                    self.ui.say("Invalid lead number on this page.", "red")
                    self.ui.pause()

    def lead_actions(self, lead):
        while True:
            self.ui.clear()
            self.lead_detail(lead)
            self.ui.say("1 Status  2 Copy WhatsApp draft  3 Copy follow up  4 Copy phone")
            self.ui.say("5 Blacklist  6 Maps  7 Demo brief  8 Copy pitch  9 HTML audit")
            self.ui.say("10 Copy recommended offer  0 Back")
            choice = self.ui.ask("Action", "0")
            if choice == "0":
                return
            if choice == "1":
                self.ui.say("Statuses: " + ", ".join(storage.VALID_STATUSES))
                status = self.ui.ask("New status", lead.get("status") or "PITCHED").upper()
                if status not in storage.VALID_STATUSES:
                    self.ui.say("Invalid status.", "red")
                    self.ui.pause()
                    continue
                note = self.ui.ask("Note (optional)", "")
                lead = self.store.update_status(lead["key"], status, note=note or None)
                self.log.log("Status " + str(lead.get("name")) + " -> " + status)
                self.ui.say("Updated to " + status + ".", "green")
                self.ui.pause()
            elif choice == "2":
                text = exporter.build_whatsapp_message(lead)
                ok = exporter.copy_to_clipboard(text)
                self.ui.say(
                    "Draft copied." if ok else "Clipboard tool missing. Draft shown below.",
                    "green" if ok else "yellow",
                )
                self.ui.panel("WhatsApp draft", text.splitlines())
                self.ui.pause()
            elif choice == "3":
                text = exporter.build_followup_message(lead)
                ok = exporter.copy_to_clipboard(text)
                self.ui.say("Follow up copied." if ok else "Clipboard tool missing.", "green" if ok else "yellow")
                self.ui.pause()
            elif choice == "4":
                ok = exporter.copy_to_clipboard(str(lead.get("phone") or ""))
                self.ui.say("Phone copied." if ok else "Clipboard tool missing.", "green" if ok else "yellow")
                self.ui.pause()
            elif choice == "5":
                if self.ui.ask_confirm("Blacklist " + str(lead.get("name")) + "", "n"):
                    storage.add_to_blacklist(lead.get("name"), lead.get("phone"))
                    self.log.log("Blacklisted " + str(lead.get("name")))
                    self.ui.say("Added to blacklist.txt.", "green")
                self.ui.pause()
            elif choice == "6":
                ok = exporter.copy_to_clipboard(integrations.maps_link(lead))
                self.ui.say("Maps link copied." if ok else "Clipboard tool missing.", "green" if ok else "yellow")
                self.ui.pause()
            elif choice == "7":
                path = exporter.export_demo_brief(lead)
                self.log.log("Demo brief written: " + path)
                self.ui.say("Demo brief saved: " + path, "green")
                self.ui.pause()
            elif choice == "9":
                if not self.gate("html_report"):
                    continue
                path = exporter.export_audit_report(lead)
                self.log.log("HTML audit report written: " + path)
                self.ui.say("HTML audit saved: " + path, "green")
                self.ui.pause()
            elif choice == "10":
                ok = exporter.copy_to_clipboard(str(lead.get("recommended_offer") or ""))
                self.ui.say("Offer copied." if ok else "Clipboard tool missing.", "green" if ok else "yellow")
                self.ui.pause()
            elif choice == "8":
                pitch = str(lead.get("prefilled_wa_pitch") or "")
                if not pitch:
                    self.ui.say("No pre-filled pitch available for this lead.", "yellow")
                else:
                    ok = exporter.copy_to_clipboard(pitch)
                    self.ui.say(
                        "Pitch link copied." if ok else "Clipboard tool missing. Link shown below.",
                        "green" if ok else "yellow",
                    )
                    if not ok:
                        self.ui.say(pitch)
                self.ui.pause()

    def menu_status(self):
        leads = self.store.all_leads(limit=100)
        if not leads:
            self.ui.say("No leads yet. Run a sweep first.", "yellow")
            return
        self.lead_table(leads)
        pick = self.ui.ask("Lead number", "")
        if not pick.isdigit() or not (1 <= int(pick) <= len(leads)):
            self.ui.say("Invalid lead number.", "red")
            return
        lead = leads[int(pick) - 1]
        self.ui.say("Lead: " + str(lead.get("name")) + " (" + str(lead.get("status")) + ")")
        self.ui.say("Statuses: " + ", ".join(storage.VALID_STATUSES))
        status = self.ui.ask("New status", "PITCHED").upper()
        if status not in storage.VALID_STATUSES:
            self.ui.say("Invalid status.", "red")
            return
        note = self.ui.ask("Note (optional)", "")
        updated = self.store.update_status(lead["key"], status, note=note or None)
        self.log.log("Status " + str(updated.get("name")) + " -> " + status)
        self.ui.say("Updated to " + status + ".", "green")
        self.ui.pause()

    def menu_wave(self):
        if not auth_gatekeeper.feature_allowed(self.account, "node2_wave"):
            self.paywall(auth_gatekeeper.feature_reason("node2_wave"))
            return
        leads = self.store.top_wave(count=5)
        if not leads:
            self.ui.say("No unpitched GOD-TIER or Track A leads available.", "yellow")
            return
        rows = []
        for index, lead in enumerate(leads, start=1):
            rows.append(
                [index, str(lead.get("name"))[:30], lead.get("track"), lead.get("score"), lead.get("phone")]
            )
        self.ui.table(["#", "Clinic", "Track", "Score", "Phone"], rows, "Next Node 2 wave")
        if not self.ui.ask_confirm("Queue these " + str(len(leads)) + " leads and build the briefing", "y"):
            return
        result = exporter.queue_wave(self.store, count=5, log=self.log)
        self.ui.say("Wave written to " + result["path"], "green")
        if result["clipboard"]:
            self.ui.say("Briefing copied to the clipboard.", "green")
        else:
            self.ui.say("Clipboard tool missing. Open node2_wave.txt and copy manually.", "yellow")
        ok, _, _ = integrations.notify_wave(self.config, result.get("leads") or leads, log=self.log)
        if ok:
            self.ui.say("Discord wave card sent with WhatsApp buttons.", "green")
        exporter.termux_notify("Node 2 wave ready", str(result["count"]) + " leads queued in node2_wave.txt")
        self.ui.panel("Wave preview", result["text"].splitlines()[:24])
        self.ui.pause()

    # ---- settings ----------------------------------------------------
    def menu_settings(self):
        while True:
            self.ui.clear()
            self.ui.rule("Settings")
            self.ui.say("1 Add API keys (bulk)")
            self.ui.say("2 View key pool")
            self.ui.say("3 Revive dead keys (" + str(len(self.config.get("dead_keys") or [])) + ")")
            self.ui.say("4 Set and test Discord webhook")
            self.ui.say("5 Discord alerts: " + ("ON" if self.config.get("discord_enabled") else "OFF"))
            self.ui.say("6 Sheet sync: " + ("ON" if self.config.get("sheet_enabled") else "OFF") + " | webhook set")
            self.ui.say(
                "7 Quality floor: " + str(self.config["min_rating"]) + " stars, "
                + str(self.config["min_reviews"]) + " reviews"
            )
            self.ui.say("8 Blacklist viewer and add")
            self.ui.say("9 Test Discord now")
            self.ui.say("10 Switch country (" + self.market.MARKET["slug"] + ")")
            self.ui.say("11 Backup database")
            self.ui.say("12 Setup doctor")
            self.ui.say("13 Clear seen cache")
            self.ui.say("14 Engine mode (" + str(self.config.get("mode") or "hybrid") + ")")
            self.ui.say("15 Pages per query and target quota")
            self.ui.say(
                "16 Max API credits per sweep (" + str(self.config.get("max_credits_per_sweep") or 0) + ")"
            )
            self.ui.say("17 Recheck skipped clinics")
            self.ui.say("18 Scan depth (" + str(self.config.get("scan_depth") or "standard") + ")")
            self.ui.say("19 Backend, checkout, HMAC secret")
            self.ui.say("20 Agency white-label brand name")
            self.ui.say("21 Custom CRM webhook")
            self.ui.say("0 Back")
            choice = self.ui.ask("Choose", "0")
            if choice == "0":
                return
            if choice == "1":
                self.add_keys()
            elif choice == "2":
                self.view_keys()
            elif choice == "3":
                self.revive_keys()
            elif choice == "4":
                self.set_discord()
            elif choice == "5":
                value = not bool(self.config.get("discord_enabled"))
                self.config.set("discord_enabled", value)
                self.ui.say("Discord alerts " + ("ON" if value else "OFF"), "green")
            elif choice == "6":
                self.sheet_settings()
            elif choice == "7":
                self.set_floor()
            elif choice == "8":
                self.blacklist_menu()
            elif choice == "9":
                ok, status, message = integrations.test_discord(self.config, log=self.log)
                self.ui.say(
                    ("Sent. HTTP " if ok else "Failed. HTTP ") + str(status) + " " + str(message)[:140],
                    "green" if ok else "red",
                )
                self.ui.pause()
            elif choice == "10":
                self.switch_market()
            elif choice == "11":
                try:
                    path = self.store.backup(keep=int(self.config.get("backup_keep") or 5))
                    self.log.log("Database backup: " + path)
                    self.ui.say("Backup saved: " + path, "green")
                except Exception as err:  # noqa: BLE001
                    self.ui.say("Backup failed: " + str(err), "red")
                self.ui.pause()
            elif choice == "12":
                self.menu_doctor()
            elif choice == "13":
                if self.ui.ask_confirm("Clear the seen cache so old places can be checked again", "n"):
                    self.store.clear_seen()
                    self.log.log("Seen cache cleared")
                    self.ui.say("Seen cache cleared. Leads are untouched.", "green")
                self.ui.pause()
            elif choice == "14":
                self.set_mode()
            elif choice == "15":
                pages = self.ask_int("Pages per query (1-5)", self.config.get("pages_per_query") or 3, 1, 5)
                quota = self.ask_int("Target lead quota", self.config.get("target_quota") or 25, 0, 10000)
                self.config["pages_per_query"] = pages
                self.config["target_quota"] = quota
                self.config.save()
                self.ui.say("Pages " + str(pages) + ", quota " + str(quota) + " saved.", "green")
                self.ui.pause()
            elif choice == "16":
                cap = self.ask_int(
                    "Max API credits per sweep (0 is unlimited)",
                    self.config.get("max_credits_per_sweep") or 0,
                    0,
                    1000000,
                )
                self.config["max_credits_per_sweep"] = cap
                self.config.save()
                self.ui.say("Credit cap set to " + str(cap) + ".", "green")
                self.ui.pause()
            elif choice == "17":
                if not self.gate("recheck_skipped"):
                    continue
                if self.ui.ask_confirm("Re-scan clinics marked SKIPPED by older floors", "n"):
                    removed = self.store.clear_skipped()
                    self.log.log("Cleared " + str(removed) + " skipped seen rows")
                    self.ui.say(
                        str(removed) + " skipped clinics will be checked again. Locked leads are untouched.",
                        "green",
                    )
                self.ui.pause()
            elif choice == "18":
                depth = self.choose_depth()
                if depth:
                    self.ui.say("Scan depth set to " + depth.replace("_", " ") + ".", "green")
                    self.ui.pause()
            elif choice == "19":
                self.set_backend_links()
            elif choice == "20":
                if not self.gate("white_label"):
                    continue
                brand = self.ui.ask("Agency brand name", self.config.get("white_label_name") or "")
                self.config["white_label_name"] = brand.strip()
                self.config.save()
                self.ui.say("White-label brand saved.", "green")
                self.ui.pause()
            elif choice == "21":
                url = self.ui.ask("Make, n8n, Zapier or custom CRM webhook", self.config.get("crm_webhook") or "")
                self.config["crm_webhook"] = url.strip()
                self.config.save()
                self.ui.say("CRM webhook saved.", "green")
                self.ui.pause()
            else:
                self.ui.say("Unknown choice.", "red")
                self.ui.pause()

    def set_mode(self):
        modes = [
            ("hybrid", "Hybrid: API maps, zero-cost organic, about 50 percent credit savings"),
            ("api", "API waterfall: Serper, then SerpApi, then zero-cost safety net"),
            ("free", "Free: DuckDuckGo only, no API keys needed"),
        ]
        self.ui.table(["#", "Mode", "What it does"], [[i, m[0], m[1]] for i, m in enumerate(modes, 1)])
        current = str(self.config.get("mode") or "hybrid")
        pick = self.ui.ask("Mode name or number", current).strip().lower()
        chosen = None
        if pick.isdigit() and 1 <= int(pick) <= len(modes):
            chosen = modes[int(pick) - 1][0]
        elif pick in [m[0] for m in modes]:
            chosen = pick
        if not chosen:
            self.ui.say("Invalid mode.", "red")
            self.ui.pause()
            return
        if not self.gate(chosen + "_mode"):
            return
        self.config["mode"] = chosen
        self.config.save()
        self.rebuild_waterfall()
        self.log.log("Engine mode set to " + chosen)
        self.ui.say("Engine mode set to " + chosen + ".", "green")
        self.ui.pause()

    def show_credits(self):
        totals = self.store.credit_totals()
        rows = [
            ["Serper maps", totals.get("serper_maps_calls", 0)],
            ["Serper organic", totals.get("serper_organic_calls", 0)],
            ["SerpApi maps", totals.get("serpapi_maps_calls", 0)],
            ["SerpApi organic", totals.get("serpapi_organic_calls", 0)],
            ["Zero-cost calls", totals.get("zero_cost_calls", 0)],
        ]
        cap = int(self.config.get("max_credits_per_sweep") or 0)
        rows.append(["Sweep cap", cap if cap else "unlimited"])
        self.ui.table(["Provider call type", "Lifetime"], rows, "Credit ledger")
        self.ui.say(
            "Live keys: " + str(len(self.config.get("serper_keys") or [])) + " Serper, "
            + str(len(self.config.get("serpapi_keys") or [])) + " SerpApi",
            "dim",
        )
        self.ui.pause()

    def add_keys(self):
        self.ui.say("Paste keys separated by spaces, commas or newlines.", "dim")
        raw = self.ui.ask("Keys", "")
        keys = app_config.split_keys(raw)
        if not keys:
            self.ui.say("No keys found.", "red")
            return
        added = {"serper": 0, "serpapi": 0}
        rejected = []
        dead = self.config.get("dead_keys") or []
        for key in keys:
            kind = app_config.classify_key(key)
            if not kind:
                rejected.append(key[:8] + "...")
                continue
            field = kind + "_keys"
            current = self.config.get(field) or []
            if key in current:
                continue
            current.append(key)
            self.config[field] = current
            if key in dead:
                dead.remove(key)
            added[kind] += 1
        self.config["dead_keys"] = dead
        self.config.save()
        self.rebuild_waterfall()
        self.log.log("Keys added: serper " + str(added["serper"]) + ", serpapi " + str(added["serpapi"]))
        self.ui.say(
            "Added " + str(added["serper"]) + " Serper and " + str(added["serpapi"]) + " SerpApi keys.",
            "green",
        )
        if rejected:
            self.ui.say("Rejected " + str(len(rejected)) + " keys with bad length.", "yellow")
        self.ui.pause()

    def view_keys(self):
        serper = self.config.get("serper_keys") or []
        serpapi = self.config.get("serpapi_keys") or []
        dead = self.config.get("dead_keys") or []
        rows = []
        for key in serper:
            rows.append(["serper", app_config.mask_secret(key), "live"])
        for key in serpapi:
            rows.append(["serpapi", app_config.mask_secret(key), "live"])
        for key in dead:
            rows.append([app_config.classify_key(key) or "unknown", app_config.mask_secret(key), "dead"])
        self.ui.table(["Provider", "Key", "State"], rows, "API key vault")
        self.ui.pause()

    def revive_keys(self):
        dead = self.config.get("dead_keys") or []
        if not dead:
            self.ui.say("No dead keys to revive.", "yellow")
            return
        if not self.ui.ask_confirm("Move " + str(len(dead)) + " dead keys back to the live pool", "y"):
            return
        revived = 0
        for key in list(dead):
            kind = app_config.classify_key(key)
            if not kind:
                continue
            field = kind + "_keys"
            current = self.config.get(field) or []
            if key not in current:
                current.append(key)
                self.config[field] = current
                revived += 1
            dead.remove(key)
        self.config["dead_keys"] = dead
        self.config.save()
        self.rebuild_waterfall()
        self.log.log("Revived " + str(revived) + " keys")
        self.ui.say("Revived " + str(revived) + " keys.", "green")
        self.ui.pause()

    def set_discord(self):
        current = self.config.get("discord_webhook") or ""
        self.ui.say("Current: " + app_config.mask_secret(current), "dim")
        url = self.ui.ask("Discord webhook URL (Enter keeps current)", "").strip()
        if url:
            if "discord.com/api/webhooks" not in url and "discordapp.com/api/webhooks" not in url:
                self.ui.say("That is not a Discord webhook URL.", "red")
                self.ui.pause()
                return
            self.config["discord_webhook"] = url
            self.config["discord_enabled"] = True
            self.config.save()
            self.log.log("Discord webhook saved")
        if not self.config.get("discord_webhook"):
            self.ui.say("No webhook set.", "yellow")
            return
        ok, status, message = integrations.test_discord(self.config, log=self.log)
        self.ui.say(
            ("Test sent. HTTP " if ok else "Test failed. HTTP ") + str(status) + " " + str(message)[:140],
            "green" if ok else "red",
        )
        self.ui.pause()

    def sheet_settings(self):
        self.ui.say("Current: " + app_config.mask_secret(self.config.get("sheet_webhook")), "dim")
        url = self.ui.ask("Apps Script URL (Enter keeps current)", "").strip()
        if url:
            self.config["sheet_webhook"] = url
            self.config["sheet_enabled"] = True
        target = self.ui.ask("Target Sheet URL for zero-script relay", self.config.get("target_sheet_url") or "").strip()
        if target:
            self.config["target_sheet_url"] = target
        self.config.save()
        self.log.log("Sheet destination saved")
        self.ui.say("1 Toggle sync  2 Test connection  [C] Copy Code.gs  0 Back")
        choice = self.ui.ask("Choose", "0").strip().lower()
        if choice == "1":
            value = not bool(self.config.get("sheet_enabled"))
            self.config.set("sheet_enabled", value)
            self.ui.say("Sheet sync " + ("ON" if value else "OFF"), "green")
        elif choice == "2":
            pending = self.store.pending(limit=1)
            test = pending if pending else [
                {
                    "name": "RentaSweep Connection Test",
                    "model": "aura-medical-flagship",
                    "niche": "aesthetic",
                    "zone": "Banani & Gulshan-2",
                    "tier": "Tier-1",
                    "track": "Track A",
                    "score": 0,
                    "rating": 0,
                    "reviews": 0,
                    "phone": "",
                    "wa_link": "",
                    "fb_url": "",
                    "proof": "connection test",
                    "address": "",
                    "place_id": "connection-test",
                    "status": "LOCKED",
                    "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                }
            ]
            ok, status, message = integrations.push_sheet(
                self.config, "Connection_Test", test, log=self.log
            )
            self.ui.say(
                ("Sheet OK. HTTP " if ok else "Sheet failed. HTTP ") + str(status) + " " + str(message)[:160],
                "green" if ok else "red",
            )
        elif choice in ("3", "c"):
            text = exporter.sheet_code_template()
            ok = exporter.copy_to_clipboard(text)
            self.ui.say("Code.gs copied." if ok else "Clipboard missing. Code shown below.", "green" if ok else "yellow")
            if not ok:
                self.ui.panel("Code.gs", text.splitlines()[:40])
        self.ui.pause()

    def set_backend_links(self):
        checkout = self.ui.ask("Checkout link", self.config.get("checkout_url") or "")
        backend = self.ui.ask("Owner backend URL (Worker or Apps Script)", self.config.get("backend_url") or "")
        secret = self.ui.ask(
            "Session HMAC secret (Enter keeps current)",
            app_config.mask_secret(self.config.get("session_hmac_secret")) if self.config.get("session_hmac_secret") else "",
        )
        if checkout:
            self.config["checkout_url"] = checkout.strip()
        if backend:
            self.config["backend_url"] = backend.strip()
        if secret and secret != app_config.mask_secret(self.config.get("session_hmac_secret")):
            self.config["session_hmac_secret"] = secret.strip()
        self.config.save()
        if self.account and str(self.config.get("backend_url") or "").strip():
            self.session_result = auth_gatekeeper.ensure_session(
                self.account, self.config, requested_country=self.market.MARKET["slug"]
            )
            if self.session_result.get("ok"):
                if self.session_result.get("billing"):
                    self.config["billing_config"] = self.session_result["billing"]
                    self.config.save()
                self.ui.say("Remote session verified. Packs and billing refreshed.", "green")
            else:
                self.ui.say("Session failed: " + str(self.session_result.get("error")), "red")
        self.ui.say("Links saved. The paywall uses the checkout link.", "green")
        self.ui.pause()

    def set_floor(self):
        rating = self.ui.ask("Minimum rating", str(self.config["min_rating"]))
        reviews = self.ui.ask("Minimum reviews", str(self.config["min_reviews"]))
        try:
            self.config["min_rating"] = round(float(rating), 2)
            self.config["min_reviews"] = int(reviews)
        except ValueError:
            self.ui.say("Numbers only.", "red")
            return
        self.config.save()
        self.ui.say("Floor updated.", "green")
        self.ui.pause()

    def blacklist_menu(self):
        entries = sorted(storage.load_blacklist())
        self.ui.table(["Blacklisted name or phone"], [[entry] for entry in entries[:60]], "blacklist.txt")
        self.ui.say("1 Add entry  0 Back")
        if self.ui.ask("Choose", "0") == "1":
            name = self.ui.ask("Clinic name or phone", "")
            if name:
                storage.add_to_blacklist(name, "")
                self.log.log("Blacklisted: " + name)
                self.ui.say("Added.", "green")
        self.ui.pause()

    def switch_market(self):
        if not auth_gatekeeper.feature_allowed(self.account, "multi_country"):
            self.paywall(auth_gatekeeper.feature_reason("multi_country"))
            return
        choices = market_choices()
        rows = [[index, slug, name] for index, (slug, name) in enumerate(choices, start=1)]
        self.ui.table(["#", "Slug", "Market"], rows)
        pick = self.ui.ask("Market number", "1")
        try:
            slug = choices[int(pick) - 1][0]
        except (ValueError, IndexError):
            self.ui.say("Invalid market.", "red")
            return
        self.config.set("market", slug)
        self.market = get_market(slug)
        if self.account:
            self.account["country"] = slug
            auth_gatekeeper.save_account(self.account, self.config)
        self.ui.say("Market set to " + self.market.MARKET["name"], "green")
        self.log.log("Market switched to " + slug)

    # ---- account -----------------------------------------------------
    def menu_account(self):
        while True:
            self.ui.clear()
            self.ui.rule("Account, plan and upgrade")
            rows = auth_gatekeeper.summary_rows(self.account, self.locked_count(), self.config)
            self.ui.table(["Field", "Value"], rows, "Account")
            self.ui.say("1 Enter license key")
            self.ui.say("2 Upgrade plans and paywall")
            self.ui.say("3 Refresh from owner backend")
            self.ui.say("4 Switch country")
            if owner_console is not None and str((self.account or {}).get("plan")) == auth_gatekeeper.OWNER:
                self.ui.say("5 Owner console: licenses, accounts, billing, client zips")
            self.ui.say("0 Back")
            choice = self.ui.ask("Choose", "0")
            if choice == "0":
                return
            if choice == "1":
                key = self.ui.ask("License key", "").strip()
                if key:
                    _ok, _plan, message = auth_gatekeeper.activate_license(key, self.config, self.account)
                    self.account = auth_gatekeeper.load_account(self.config)
                    self.ui.say(message, "green" if self.account and self.account.get("plan") != "TRIAL_7D" else "red")
                    self.ui.pause()
            elif choice == "2":
                self.paywall("Plan Comparison and Checkout")
            elif choice == "3":
                if not str(self.config.get("backend_url") or "").strip():
                    self.ui.say("Set the owner backend URL in Settings 19 first.", "yellow")
                else:
                    self.account = auth_gatekeeper.refresh_from_backend(self.config, self.account)
                    if self.account:
                        auth_gatekeeper.save_account(self.account, self.config)
                    self.ui.say("Remote state: " + str((self.account or {}).get("remote_state") or "unknown"), "green")
                self.ui.pause()
            elif choice == "4":
                self.switch_market()
                self.ui.pause()
            elif choice == "5":
                if owner_console is None or str((self.account or {}).get("plan")) != auth_gatekeeper.OWNER:
                    self.ui.say("Owner console is restricted to an OWNER plan.", "yellow")
                    self.ui.pause()
                else:
                    owner_console.run_console(self)
                    self.account = auth_gatekeeper.load_account(self.config)
                    self.ui.pause()
            else:
                self.ui.say("Unknown choice.", "red")
                self.ui.pause()

    # ---- sheet sync, logs, tests ------------------------------------
    def menu_sync(self):
        pending = self.store.pending()
        self.ui.say("Pending rows: " + str(len(pending)), "bold")
        if not pending:
            self.ui.say("Everything is synced.", "green")
            self.ui.pause()
            return
        if not self.ui.ask_confirm("Push " + str(len(pending)) + " rows to Google Sheets", "y"):
            return
        result = integrations.sync_pending(self.config, self.store, log=self.log)
        style = "green" if not result["failed"] else "yellow"
        self.ui.say(
            "Pushed " + str(result["pushed"]) + " rows, still pending "
            + str(result["failed"]) + ". " + result["message"],
            style,
        )
        self.ui.pause()

    def menu_logs(self):
        while True:
            self.ui.clear()
            self.ui.rule("Logs and downloads")
            self.ui.say("1 Show last 30 log lines")
            self.ui.say("2 Copy engine_log.txt to clipboard")
            self.ui.say("3 Export CSV, log and wave to Download folder")
            self.ui.say("4 Export native XLSX and share")
            self.ui.say("0 Back")
            choice = self.ui.ask("Choose", "0")
            if choice == "0":
                return
            if choice == "1":
                lines = self.log.tail(30)
                self.ui.panel("engine_log.txt", lines or ["(empty)"])
                self.ui.pause()
            elif choice == "2":
                text = "\n".join(self.log.tail(400))
                ok = exporter.copy_to_clipboard(text)
                self.ui.say("Copied." if ok else "Clipboard tool missing.", "green" if ok else "yellow")
                self.ui.pause()
            elif choice == "3":
                result = exporter.export_to_download(self.store, base_dir=os.getcwd(), log=self.log)
                copied = exporter.copy_to_clipboard("\n".join(self.log.tail(400)))
                self.ui.say("Exported " + str(len(result["files"])) + " files to " + result["dest"], "green")
                for name in result["files"]:
                    self.ui.say("  " + name, "dim")
                self.ui.say(
                    "engine_log.txt copied to clipboard."
                    if copied
                    else "Clipboard tool missing. The log is in the export folder.",
                    "green" if copied else "yellow",
                )
                self.ui.pause()
            elif choice == "4":
                if not self.gate("xlsx_export"):
                    continue
                path = os.path.join(exporter.export_root(), "rentasweep_leads_v7.xlsx")
                exporter.export_xlsx(self.store.all_leads(limit=100000), path)
                shared = False
                if shutil.which("termux-share"):
                    try:
                        subprocess.run(["termux-share", "-a", "send", path], timeout=8, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                        shared = True
                    except (OSError, subprocess.SubprocessError):
                        shared = False
                self.ui.say("XLSX written: " + path, "green")
                self.ui.say("Share sheet opened." if shared else "Open the file from Downloads to share it.", "yellow" if not shared else "green")
                self.ui.pause()

    def menu_doctor(self):
        self.ui.rule("Setup doctor")
        results = diagnostics.run_checks(self.store, self.config, base_dir=os.getcwd())
        rows = [[row["check"], row["status"], row["detail"]] for row in results]
        self.ui.table(["Check", "State", "Detail"], rows, "Local setup")
        failures = diagnostics.failed(results)
        warnings = [row for row in results if row["status"] == "WARN"]
        self.ui.say(
            str(len(results)) + " checks, " + str(len(warnings)) + " warnings, "
            + str(len(failures)) + " failures",
            "green" if not failures else "red",
        )
        self.ui.pause()


def run_cli_tests():
    tests_dir = os.path.join(APP_DIR, "tests")
    return subprocess.call(
        [sys.executable, "-m", "unittest", "discover", "-s", tests_dir, "-v"], cwd=APP_DIR
    )


def resolve_pairs(model_arg="all", niche_arg="all"):
    model_arg = str(model_arg or "all").strip()
    niche_arg = str(niche_arg or "all").strip()
    if model_arg.lower() in ("all", "a", ""):
        return list(models_niches.all_pairs())
    canonical = models_niches.resolve_model(model_arg)
    if not canonical or canonical not in models_niches.MODELS:
        raise ValueError("unknown model: " + model_arg)
    model_arg = canonical
    if niche_arg.lower() in ("all", "a", ""):
        return [(model_arg, niche) for niche in models_niches.MODELS[model_arg]["niches"]]
    if niche_arg not in models_niches.MODELS[model_arg]["niches"]:
        raise ValueError("unknown niche: " + niche_arg)
    return [(model_arg, niche_arg)]


def resolve_pockets(market, spec="all"):
    spec = str(spec or "all").strip().lower()
    if spec in ("all", "a", ""):
        return market.pockets()
    if spec in ("tier1", "tier-1", "t1"):
        return market.tier1_pockets()
    numbers = []
    for chunk in spec.replace(" ", ",").split(","):
        if chunk.isdigit():
            numbers.append(int(chunk))
    return market.select_pockets(numbers)


def export_client_zip(dest=None):
    """Delegate to the zero-IP AST-cleaned client packager."""
    return exporter.export_client_zip(dest)


def run_cli_sweep(args):
    ui = make_ui(force_plain=args.plain)
    try:
        engine = Engine(ui, interactive=False)
    except Exception as err:  # noqa: BLE001
        print("Sweep boot failed: " + repr(err))
        return 1
    try:
        pairs = resolve_pairs(args.model, args.niche)
        market = get_market(args.country or engine.config.get("market"))
        engine.config["market"] = market.MARKET["slug"]
        engine.market = market
        pockets = resolve_pockets(market, args.zones)
        if not pockets:
            print("No valid zones for: " + str(args.zones))
            return 1
        if auth_gatekeeper.is_trial(engine.account):
            pockets = auth_gatekeeper.top_trial_pockets(market, 3)
            if not pockets:
                print("No Tier-1 districts in this country pack.")
                return 1
            print("Trial selection: top 3 Tier-1 districts only.")
        depth = args.depth or engine.config.get("scan_depth") or "standard"
        if depth not in scroller.SCAN_DEPTHS:
            print("Unknown scan depth: " + str(depth))
            return 1
        allowed, reason = auth_gatekeeper.gate_feature(engine.account, depth)
        if depth != "standard" and not allowed:
            print("Paywall: " + reason)
            print("\n".join(auth_gatekeeper.paywall_text(reason, engine.account, engine.config)))
            return 3
        status = auth_gatekeeper.trial_status(engine.account, engine.store.stats()["total"], engine.config)
        if not status["allowed"]:
            print("Paywall: " + status["reason"])
            print("\n".join(auth_gatekeeper.paywall_text(status["reason"], engine.account, engine.config)))
            return 3
        tasks = engine.build_tasks(pairs, pockets)
        if not tasks:
            print("No queries to run.")
            return 1
        if args.fresh:
            engine.config["resume_sweeps"] = False
            engine.store.delete_meta(CHECKPOINT_KEY)
        if args.mode:
            engine.config["mode"] = args.mode
            engine.rebuild_waterfall()
        pages = args.pages if args.pages is not None else int(engine.config.get("pages_per_query") or 3)
        quota = args.quota if args.quota is not None else int(engine.config.get("target_quota") or 25)
        cap = (
            args.max_credits
            if args.max_credits is not None
            else int(engine.config.get("max_credits_per_sweep") or 0)
        )
        if str(engine.account.get("plan")) not in (auth_gatekeeper.AGENCY, auth_gatekeeper.OWNER):
            if market.MARKET["slug"] != str(engine.account.get("country") or ""):
                reason = auth_gatekeeper.feature_reason("multi_country")
                print("Paywall: " + reason)
                print("\n".join(auth_gatekeeper.paywall_text(reason, engine.account, engine.config)))
                return 3
        if auth_gatekeeper.is_trial(engine.account):
            if str(engine.config.get("mode")) != "hybrid":
                engine.config["mode"] = "hybrid"
                engine.rebuild_waterfall()
            if depth != "standard":
                print("Trial sweeps always use standard depth.")
                depth = "standard"
            pages = min(3, pages)
        engine.config["scan_depth"] = depth
        engine.config["pages_per_query"] = pages
        engine.config["target_quota"] = quota
        engine.config["max_credits_per_sweep"] = cap
        engine.ui.confirm = lambda prompt, default="y": True
        print(
            "Running " + str(len(tasks)) + " queries across " + str(len(pockets)) + " zones in "
            + str(engine.config.get("mode")) + " mode, " + str(pages) + " pages each, depth "
            + depth + "."
        )
        stats = engine.run_sweep(
            tasks,
            "Headless sweep",
            pages=pages,
            quota=quota,
            credit_cap=cap,
            recheck_skipped=bool(args.recheck_skipped),
            depth=depth,
        )
        if not stats:
            return 1
        return 0
    except ValueError as err:
        print("Invalid sweep selection: " + str(err))
        return 2
    except KeyboardInterrupt:
        print("Sweep interrupted. Progress is checkpointed.")
        return 130
    finally:
        engine.store.close()


def run_cli_cron_auto(force_plain=False):
    """Headless scheduled sweep on the top un-swept districts."""
    ui = make_ui(force_plain=force_plain)
    try:
        engine = Engine(ui, interactive=False)
    except Exception as err:  # noqa: BLE001
        print("Cron boot failed: " + repr(err))
        return 1
    try:
        stats = engine.auto_sweep(cron=True)
        return 0 if stats is not None else 1
    except KeyboardInterrupt:
        print("Cron sweep interrupted. Checkpoint saved.")
        return 130
    finally:
        engine.store.close()


def run_cli_teasers(force_plain=False):
    """Print the blind teaser cards for every locked row in the CRM."""
    ui = make_ui(force_plain=force_plain)
    try:
        store = storage.Store()
    except Exception as err:  # noqa: BLE001
        print("Database unavailable: " + str(err))
        return 1
    try:
        leads = [lead for lead in store.all_leads(limit=5000) if teaser.is_locked(lead)]
        if not leads:
            ui.say("No locked rows. Cloud-synced Track C and GOD-TIER rows appear here as teasers.", "yellow")
            return 0
        rows = [[index, str(lead.get("teaser") or teaser.teaser_line(lead)), str(lead.get("zone") or "")]
                for index, lead in enumerate(leads, start=1)]
        ui.table(["#", "Blind teaser", "Zone"], rows, "Locked cloud leads: " + str(len(leads)))
        return 0
    finally:
        store.close()


def run_cli_doctor(force_plain=False):
    ui = make_ui(force_plain=force_plain)
    try:
        engine = Engine(ui, interactive=False, create_account=False)
    except Exception as err:  # noqa: BLE001
        print("Doctor boot failed: " + repr(err))
        return 1
    try:
        results = diagnostics.run_checks(engine.store, engine.config, base_dir=os.getcwd())
        ui.table(
            ["Check", "State", "Detail"],
            [[row["check"], row["status"], row["detail"]] for row in results],
            "RentaSweep by RENTAGONE setup doctor",
        )
        failures = diagnostics.failed(results)
        print("")
        print("Checks: " + str(len(results)) + " | Failures: " + str(len(failures)))
        return 1 if failures else 0
    finally:
        engine.store.close()


def main():
    parser = argparse.ArgumentParser(description="RentaSweep by RENTAGONE SaaS lead engine v7.1")
    parser.add_argument("--self-test", action="store_true", help="run the offline test suite and exit")
    parser.add_argument("--cron-auto", action="store_true", help="headless sweep on top un-swept districts and exit")
    parser.add_argument("--doctor", action="store_true", help="check local setup and exit")
    parser.add_argument("--sweep", action="store_true", help="run a headless sweep with the flags and exit")
    parser.add_argument("--model", default="all", help="model slug for --sweep, or all")
    parser.add_argument("--niche", default="all", help="niche slug for --sweep, or all")
    parser.add_argument("--zones", default="all", help="all, tier1 or comma separated zone numbers")
    parser.add_argument("--country", default=None, help="country pack slug for --sweep, for example uk_gb")
    parser.add_argument("--depth", default=None, choices=list(scroller.SCAN_DEPTHS), help="scan depth")
    parser.add_argument("--fresh", action="store_true", help="ignore any saved sweep checkpoint")
    parser.add_argument("--mode", default=None, choices=["api", "hybrid", "free"], help="engine mode")
    parser.add_argument("--pages", type=int, default=None, help="pages per query, 1 to 5")
    parser.add_argument("--quota", type=int, default=None, help="target lead quota, 0 is no limit")
    parser.add_argument("--max-credits", type=int, default=None, help="max API credits for this sweep")
    parser.add_argument("--recheck-skipped", action="store_true", help="re-scan previously skipped clinics")
    parser.add_argument("--register", default=None, help="register a trial email and exit")
    parser.add_argument("--name", default="Operator", help="name for --register")
    parser.add_argument("--activate", default=None, help="activate a license key and exit")
    parser.add_argument(
        "--export-client",
        nargs="?",
        const="rentasweep_client_v7.zip",
        default=None,
        help="package a clean client zip and exit",
    )
    parser.add_argument("--teasers", action="store_true", help="print blind teaser cards for locked rows and exit")
    parser.add_argument("--plain", action="store_true", help="force ANSI output even if rich is installed")
    parser.add_argument("--version", action="store_true", help="print version and exit")
    parser.add_argument("--login", action="store_true", help="run device-code login and exit")
    parser.add_argument("command", nargs="?", default=None, help="positional command: login, sweep, doctor, version")
    args = parser.parse_args()

    if args.version or (args.command == "version"):
        print("RentaSweep by RENTAGONE v" + VERSION)
        return 0
    if args.login or (args.command == "login"):
        cfg = app_config.load_config()
        if not str(cfg.get("backend_url") or "").strip():
            cfg["backend_url"] = "https://rentasweep-cloud.rentagone-social.workers.dev"
            cfg.save()
        account = auth_gatekeeper.login(cfg, ui=None)
        if account:
            print("Logged in as " + str(account.get("email")))
            return 0
        return 2
    if args.self_test:
        return run_cli_tests()
    if args.export_client:
        path = export_client_zip(args.export_client)
        print("Client zip written: " + path)
        return 0
    if args.register:
        cfg = app_config.load_config()
        account = auth_gatekeeper.register(args.register, args.name, cfg.get("market") or "dhaka_bd", cfg)
        auth_gatekeeper.sync_registration(account, cfg)
        print("Trial active for " + (account.get("email") or "operator") + " until " + account["trial_ends"][:10])
        return 0
    if args.activate:
        cfg = app_config.load_config()
        ok, plan, message = auth_gatekeeper.activate_license(args.activate, cfg)
        print(message)
        return 0 if ok else 2
    if args.teasers:
        return run_cli_teasers(force_plain=args.plain)
    if args.doctor:
        return run_cli_doctor(force_plain=args.plain)
    if args.cron_auto:
        return run_cli_cron_auto(force_plain=args.plain)
    if args.sweep:
        return run_cli_sweep(args)

    ui = make_ui(force_plain=args.plain)
    try:
        engine = Engine(ui, interactive=sys.stdin.isatty())
    except Exception as err:  # noqa: BLE001
        print("Boot failed: " + repr(err))
        return 1
    try:
        engine.main_menu()
    except KeyboardInterrupt:
        print("")
        engine.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
