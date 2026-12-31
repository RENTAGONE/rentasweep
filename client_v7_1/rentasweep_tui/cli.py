"""Command line entry for the RentaSweep TUI.

Exit codes: 0 success, 1 handled error, 2 usage error. A rejected sync never exits 0.
"""

import argparse
import csv
import io
import json
import os
import shlex
import sys
import time
from datetime import datetime
from pathlib import Path

from . import DEFAULT_BRAND, __version__
from . import canonical as canon
from . import demo, geo, ingest, session, settings, update as selfupdate
from .audit import audit_site
from .discovery import FREE_RATE_LIMIT_MESSAGE, FreeProvider, SerpApiProvider
from .engine import Engine
from .net import Api, ApiError
from .profile import detect_profile
from .export_safety import safe_export_value
from .ui import UI, Option, clip
from . import keys as K

HINTS = {
    "SESSION_MISSING": "Run rentasweep login to pair this device again.",
    "SESSION_EXPIRED": "Run rentasweep login to pair this device again.",
    "TOKEN_ROTATED": "Your session was rotated. Run rentasweep login.",
    "INVALID_CODE": "The signature was refused. Run rentasweep login to pair this device again.",
    "NONCE_REPLAY": "A request was replayed. Try again.",
    "TIER_LOCKED": "Your plan limit was reached. Nothing will loop.",
    "ACCOUNT_ON_HOLD": "Account is temporarily on hold. Contact support.",
    "FEATURE_DISABLED": "This feature is disabled for your account.",
    "INVALID_INPUT": "The server rejected the data that was sent.",
    "NOT_FOUND": "The route or record was not found.",
    "BRANCH_FORBIDDEN": "This member is outside the branch.",
    "INTERNAL": "The server failed. Try again shortly.",
    "NETWORK": "Could not reach the server. Check your connection.",
}
RE_PAIR = session.RE_PAIR_CODES


class App:
    """Everything one run needs, resolved once."""

    def __init__(self, args, env, ui, keysrc):
        self.args = args
        self.env = env
        self.ui = ui
        self.keys = keysrc
        self.demo = bool(getattr(args, "demo", False))
        self.auto = bool(getattr(args, "yes", False) or getattr(args, "no_input", False))
        self.script_dir = Path(__file__).resolve().parent.parent
        self.config_path = settings.config_path(env, script_dir=self.script_dir)
        self.config = settings.load_config(self.config_path)
        self.account_path = settings.account_path(getattr(args, "account", None), env, self.config)
        self.account = None if self.demo else settings.load_account(self.account_path)
        self.store = ingest.Store(None if self.demo else self.account_path.parent / "rentasweep_state.json")
        self.api = None
        self.base_url = ""
        self.email = ""
        self.device_id = ""
        self.secret = ""
        self.plan = ""
        self.remaining = None
        self.limit = None
        self.packs = []
        self.prefill = {}
        self.last_command = ""
        self.newly_paired = False
        self.sleep = time.sleep

    @property
    def host(self):
        return self.base_url.replace("https://", "").replace("http://", "") if self.base_url else ""

    def header_info(self):
        return {"plan": self.plan, "device_id": self.device_id, "remaining": self.remaining,
                "limit": self.limit, "api_host": self.host}


# ---------------------------------------------------------------- parser
def _common(parser, suppress):
    d = argparse.SUPPRESS if suppress else None
    f = argparse.SUPPRESS if suppress else False
    parser.add_argument("--api", default=d, help="API base URL")
    parser.add_argument("--account", default=d, help="account file path")
    parser.add_argument("--hmac-secret", dest="hmac_secret", default=d, help=argparse.SUPPRESS)
    parser.add_argument("--serp-key", dest="serp_key", default=d, help="SERP provider key for discovery")
    parser.add_argument("--json", action="store_true", default=f, help="print one JSON object and nothing else")
    parser.add_argument("--compact", action="store_true", default=f, help="force the Termux layout")
    parser.add_argument("--wide", action="store_true", default=f, help="force the desktop layout")
    parser.add_argument("--demo", action="store_true", default=f, help="run offline with simulated data")
    parser.add_argument("--yes", action="store_true", default=f, help="accept defaults, no prompts")
    parser.add_argument("--no-input", dest="no_input", action="store_true", default=f, help="never prompt; same non-interactive behavior as --yes")
    parser.add_argument("--quiet", action="store_true", default=f, help="suppress normal human output; errors and JSON still print")
    parser.add_argument("--verbose", action="store_true", default=f, help="print extra request detail to stderr")


def _add_sweep_args(parser):
    parser.add_argument("--country", help="pack slug, ISO alpha-2 code or country name")
    parser.add_argument("--zone", help="pack zone name or any free text area")
    parser.add_argument("--place", "--city", dest="place", help="custom area, no country needed")
    parser.add_argument("--niche", help="free text niche")
    parser.add_argument("--limit", type=int, help="leads to scan, default 25")
    parser.add_argument("--deep", action="store_true", help="read more result pages")
    parser.add_argument("--mode", choices=["auto", "free", "serp"], default="auto", help="discovery mode, default auto")
    parser.add_argument("--free", action="store_true", help="Free Mode through DuckDuckGo, no key needed")
    parser.add_argument("--server", action="store_true", help="use the shared server discovery pipeline instead of local scanning")
    parser.add_argument("--countries", help="comma-separated ISO codes for the shared server plan")
    parser.add_argument("--locations", help="comma-separated locations for the shared server plan")
    parser.add_argument("--niches", help="comma-separated niches for the shared server plan")
    parser.add_argument("--target", type=int, help="target unique leads for the shared server plan")
    parser.add_argument("--scope", choices=["job_total_unique", "per_location", "per_niche", "per_location_niche"], help="target scope")
    parser.add_argument("--search-mode", dest="search_mode", choices=["precise", "balanced", "expanded", "custom"], help="server search mode")
    parser.add_argument("--queue", action="store_true", help="queue the server job and return without waiting")
    parser.add_argument("--website", choices=["any", "yes", "no"], default=None, help="lead requirement: any website, with a website, or no website")
    parser.add_argument("--min-rating", dest="min_rating", type=float, default=None, help="lead requirement: minimum rating from 0 to 5")
    parser.add_argument("--min-reviews", dest="min_reviews", type=int, default=None, help="lead requirement: minimum review count")
    parser.add_argument("--whatsapp", choices=["any", "yes", "no"], default=None, help="lead requirement: verified WhatsApp link on the website (server plan)")
    parser.add_argument("--reception", choices=["any", "yes", "no"], default=None, help="lead requirement: reception or landline number (server plan)")
    parser.add_argument("--email", choices=["any", "yes", "no"], default=None, help="lead requirement: email found on the website (server plan)")


def build_parser():
    p = argparse.ArgumentParser(prog="rentasweep", description="RentaSweep terminal client")
    p.add_argument("--version", action="store_true", help="print the version")
    p.add_argument("--doctor", action="store_true", help="check the whole chain")
    _common(p, False)
    sub = p.add_subparsers(dest="command")
    for name, text in (("login", "pair this device"), ("status", "account and quota"),
                       ("logout", "forget this device"), ("packs", "list packs unlocked for this account"),
                       ("version", "print the client version"), ("diagnostics", "check the whole chain"),
                       ("update", "download the latest CLI build now")):
        _common(sub.add_parser(name, help=text), True)
    pr = sub.add_parser("pair", help="pair with a one-time code created on the website")
    _common(pr, True)
    pr.add_argument("code", nargs="?", help="code from the website CLI page, for example RS-1A2B3C4D")
    hf = sub.add_parser("handoff", help="run a plan sent from the website Discovery page")
    _common(hf, True)
    hf.add_argument("action", nargs="?", choices=["run", "pending"], default="run", help="run the pending handoff or only show it")
    hf.add_argument("--max-units", dest="max_units", type=int, help="process at most this many units")
    sw = sub.add_parser("sweep", help="scan an area for a niche")
    _common(sw, True)
    _add_sweep_args(sw)
    dv = sub.add_parser("discover", help="discover leads for an area and niche (alias of sweep)")
    _common(dv, True)
    _add_sweep_args(dv)
    cfg = sub.add_parser("config", help="show or change non-secret local settings")
    _common(cfg, True)
    cfg.add_argument("--set", dest="set_values", nargs=2, action="append", metavar=("KEY", "VALUE"), help="set one allowed setting, repeatable")
    jb = sub.add_parser("jobs", help="list discovery jobs or show one job")
    _common(jb, True)
    jb.add_argument("--id", type=int, help="show one discovery job by id")
    jb.add_argument("--limit", type=int, default=10, help="most jobs to list, up to 20")
    jb.add_argument("--action", choices=["run", "pause", "resume", "cancel", "retry", "inspect"], help="control or inspect one job (needs --id)")
    jb.add_argument("--partition", dest="partitions", action="append", help="retry only this failed partition id; repeatable")
    jb.add_argument("--max-units", dest="max_units", type=int, help="process at most this many units in one step")
    au = sub.add_parser("audits", help="audit one public website without a session")
    _common(au, True)
    au.add_argument("--url", required=True, help="public website URL to audit")
    au.add_argument("--niche")
    au.add_argument("--city")
    au.add_argument("--country")
    au.add_argument("--phone")
    au.add_argument("--name")
    sy = sub.add_parser("sync", help="send queued leads")
    _common(sy, True)
    sy.add_argument("--limit", type=int, default=100, help="most leads to send, up to 100")
    ld = sub.add_parser("leads", help="list synced leads")
    _common(ld, True)
    ld.add_argument("--track")
    ld.add_argument("--status")
    ld.add_argument("--zone")
    ld.add_argument("--q", dest="query_text")
    ld.add_argument("--limit", type=int, default=50)
    ld.add_argument("--sort", choices=["", "newest", "views_desc", "followup", "reviews_desc", "rating_desc", "friction_asc"], default=None)
    ld.add_argument("--website", choices=["", "yes", "no"], default=None)
    ld.add_argument("--min-reviews", dest="min_reviews", type=int, default=None)
    ld.add_argument("--whatsapp", choices=["", "yes", "no"], default=None)
    ld.add_argument("--reception", choices=["", "yes", "no"], default=None)
    ld.add_argument("--email", choices=["", "yes", "no"], default=None)
    dn = sub.add_parser("dnc", help="local do not contact list")
    _common(dn, True)
    dn.add_argument("action", choices=["list", "add"])
    dn.add_argument("--domain")
    dn.add_argument("--phone")
    ex = sub.add_parser("export", help="write leads to a file")
    _common(ex, True)
    ex.add_argument("--format", choices=["csv", "xlsx", "json", "jsonl"], default="csv")
    ex.add_argument("--out", default=None)
    pl = sub.add_parser("plan", help="preview or run a saved discovery plan")
    _common(pl, True)
    pl.add_argument("--file", required=True, help="plan JSON file exported from the workspace")
    pl.add_argument("--dry-run", dest="dry_run", action="store_true", help="validate and print partitions only")
    return p


# ---------------------------------------------------------------- helpers
def explain(err):
    hint = HINTS.get(err.code, "")
    text = str(err)
    return text + ((" | " + hint) if hint else "")


def emit(app, payload):
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")


def fail(app, err_or_text, code=1):
    text = explain(err_or_text) if isinstance(err_or_text, ApiError) else str(err_or_text)
    if getattr(app.args, "json", False):
        envelope = {"ok": False, "error": text, "code": getattr(err_or_text, "code", "ERROR"),
                    "message": getattr(err_or_text, "message", "") or text, "exit_code": code,
                    "retry_after": getattr(err_or_text, "retry_after", None)}
        details = getattr(err_or_text, "detail", None)
        if details:
            envelope["details"] = details
        emit(app, envelope)
    else:
        app.ui.error(text)
    return code


def make_ui(args, env, keysrc, stream=None):
    cols = _terminal_cols()
    force = "compact" if getattr(args, "compact", False) else "wide" if getattr(args, "wide", False) else None
    profile = detect_profile(env, sys.platform, cols, force)
    brand = env.get("APP_BRAND_NAME") or DEFAULT_BRAND
    interactive = keysrc is not None
    quiet_json = bool(getattr(args, "json", False))
    if quiet_json and stream is None:
        stream = sys.stderr
    elif getattr(args, "quiet", False) and stream is None:
        stream = io.StringIO()
    return UI(profile, keysrc if interactive else None, auto=bool(getattr(args, "yes", False)), brand=brand, stream=stream,
              force_plain=quiet_json)


def _terminal_cols():
    import shutil
    return shutil.get_terminal_size((80, 24)).columns


# ---------------------------------------------------------------- connection and pairing
def connect(app):
    """Resolve the API client. Returns an error string or None."""
    if app.demo:
        app.api = demo.DemoApi(fast=app.auto)
        app.base_url = app.api.base_url
        return None
    try:
        app.base_url = settings.resolve_base_url(getattr(app.args, "api", None), app.env, app.config, app.account)
    except ValueError as err:
        return str(err)
    if not app.base_url:
        app.base_url = settings.DEFAULT_API_URL
    app.api = Api(app.base_url, on_brand=lambda b: setattr(app.ui, "brand", b[:40]))
    return None


def pair(app, code=None):
    """Pair this device. Without a code, show an RS code for the website to approve.
    With a code from the website CLI page, claim it and finish sign-in."""
    ui = app.ui
    app.device_id = demo_device(app) if app.demo else settings.ensure_device_id(app.config_path, app.account)
    if code and not app.demo:
        started = session.claim_pairing(app.api, code, app.device_id)
        ui.good("Claimed website code %s" % started["user_code"])
    else:
        started = session.start_pairing(app.api, app.device_id)
        ui.pairing_box(started["user_code"], session.approval_url(app.base_url, started["user_code"]))
    interval = 0.5 if app.demo else session.POLL_INTERVAL
    t0 = time.time()
    with ui.spinner("Waiting for approval") as update:
        approved = session.poll_pairing(
            app.api, started["device_code"], interval=interval, sleep=app.sleep,
            on_tick=lambda n, m: update("Waiting for approval %ds" % int(time.time() - t0)))
    app.email = approved.get("email", "")
    app.plan = str(approved.get("plan", "")).upper()
    device_secret = str(approved.get("device_secret") or "")
    if not app.demo:
        settings.save_account(app.account_path, app.email, app.plan, approved.get("device_id") or app.device_id,
                              approved.get("device_token", ""), app.base_url, device_secret)
        app.account = settings.load_account(app.account_path)
        app.device_id = app.account.get("device_id") or app.device_id
        app.secret = settings.account_secret(app.account) or device_secret
    app.newly_paired = True
    ui.good("Paired as %s (%s)" % (app.email, app.plan))
    return approved


def demo_device(app):
    return "d3m0" + "0" * 28


def ensure_secret(app):
    if app.demo:
        app.secret = demo.DEMO_SECRET
        return True
    # Pairing issues one signing secret per device and stores it in the 0600
    # account file. The old shared secret stays as an optional fallback.
    app.secret = settings.account_secret(app.account) or settings.resolve_secret(
        getattr(app.args, "hmac_secret", None), app.env, app.config)
    return bool(app.secret)


def ensure_ready(app, need_session=True):
    """Pair if needed, find the secret, and load the signed session. Returns an exit code or 0."""
    problem = connect(app)
    if problem:
        return fail(app, problem)
    if app.demo:
        # Demo mode is a local simulator. It must not run the pairing flow (or
        # print PAIR THIS DEVICE) on every command.
        app.email = demo.DEMO_EMAIL
        app.plan = "PRO"
        app.device_id = demo_device(app)
    elif not app.account:
        try:
            pair(app)
        except ApiError as err:
            return fail(app, err)
    else:
        app.email = app.account.get("email", "")
        app.plan = str(app.account.get("plan", "")).upper()
        app.device_id = app.account.get("device_id") or settings.ensure_device_id(app.config_path, app.account)
    if not need_session:
        return 0
    if not ensure_secret(app):
        return fail(app, "No device signing secret. Run rentasweep login to pair this device.")
    for attempt in range(2):
        try:
            payload, _ = session.fetch_session(app.api, app.email, app.device_id, app.secret)
            break
        except ApiError as err:
            if err.code in RE_PAIR and attempt == 0 and not app.demo and app.ui.can_prompt:
                app.ui.warn("Session rejected (%s). Pairing again." % err.code)
                try:
                    pair(app)
                except ApiError as pair_err:
                    return fail(app, pair_err)
                continue
            return fail(app, err)
    info = session.summarize(payload)
    app.plan = info["plan"] or app.plan
    app.remaining, app.limit = info["remaining"], info["limit"]
    app.packs = info["packs"]
    app.session_info = info
    return 0


# ---------------------------------------------------------------- commands
def choose_search_provider(app):
    """After login, show which server providers are ready and save the user's choice."""
    if app.demo or not app.ui.can_prompt or app.auto or not app.account:
        return
    token = app.account.get("device_token") or ""
    device_id = app.account.get("device_id") or app.device_id
    if not token or not device_id:
        return
    try:
        info = session.device_request(app.api, "GET", "/api/cli/providers", device_id, token)
    except (ApiError, OSError):
        return
    providers = info.get("providers") or {}
    names = []
    if providers.get("serper"):
        names.append("Serper")
    if providers.get("serpapi"):
        names.append("SerpApi")
    app.ui.info("Server search providers ready: %s." % (", ".join(names) if names else "none (free search only)"))
    options = [Option("Free search (DuckDuckGo, no API key)", "free", "1")]
    if names:
        options.append(Option("API search (use my own Serper or SerpApi key)", "serp", "2"))
    options.append(Option("Ask me each time I run a sweep", "auto", "3"))
    choice = app.ui.menu("Which search mode should be the default?", options, default=0)
    if choice and choice.value in ("free", "serp", "auto"):
        cfg = settings.read_json(app.config_path)
        cfg["search_mode"] = choice.value
        cfg.setdefault("schema_version", 8)
        settings.atomic_write_json(app.config_path, cfg, 0o600)
        app.ui.good("Default search mode saved: %s" % choice.value)


def _lead_filter_args(app):
    a = app.args
    website = str(getattr(a, "website", None) or "any").strip().lower()
    try:
        min_rating = float(getattr(a, "min_rating", None) or 0)
    except (TypeError, ValueError):
        min_rating = 0.0
    try:
        min_reviews = int(getattr(a, "min_reviews", None) or 0)
    except (TypeError, ValueError):
        min_reviews = 0
    out = {"website": website if website in ("any", "yes", "no") else "any",
           "min_rating": max(0.0, min(5.0, min_rating)), "min_reviews": max(0, min_reviews)}
    for key in ("whatsapp", "reception", "email"):
        value = str(getattr(a, key, None) or "any").strip().lower()
        out[key] = value if value in ("any", "yes", "no") else "any"
    return out


def _filter_active(filters):
    return filters.get("website", "any") != "any" or filters.get("min_rating", 0) > 0 or filters.get("min_reviews", 0) > 0


def _audit_filter_active(filters):
    return any(filters.get(key, "any") != "any" for key in ("whatsapp", "reception", "email"))


def _passes_lead_filters(business, filters):
    website = str(business.get("website") or "").strip()
    has_site = bool(website) and website.lower() != "none"
    if filters.get("website") == "yes" and not has_site:
        return False
    if filters.get("website") == "no" and has_site:
        return False
    if float(filters.get("min_rating") or 0) > 0 and float(business.get("rating") or 0) < float(filters["min_rating"]):
        return False
    if int(filters.get("min_reviews") or 0) > 0 and int(business.get("reviews") or 0) < int(filters["min_reviews"]):
        return False
    return True


class _FilteredProvider:
    """Apply the lead requirement flags to local sweep results."""

    def __init__(self, inner, filters):
        self.inner = inner
        self.filters = filters
        self.name = getattr(inner, "name", "provider")

    def search(self, niche, coords, limit, place=None):
        for business in self.inner.search(niche, coords, limit, place=place):
            if _passes_lead_filters(business, self.filters):
                yield business


def provider_for(app):
    provider = _provider_for(app)
    if provider is None:
        return None
    filters = _lead_filter_args(app)
    local_filters = {key: filters[key] for key in ("website", "min_rating", "min_reviews")}
    return _FilteredProvider(provider, local_filters) if _filter_active(local_filters) else provider


def _provider_for(app):
    if app.demo:
        return demo.DemoProvider(delay=0.02 if app.auto else 0.12)
    mode = "free" if getattr(app.args, "free", False) else str(getattr(app.args, "mode", "auto") or "auto")
    key = (getattr(app.args, "serp_key", None) or app.env.get("RENTASWEEP_SERP_KEY") or app.env.get("SERPAPI_KEY") or "")
    if mode == "auto":
        saved = str(app.config.get("search_mode") or "auto").lower()
        if saved == "free":
            mode = "free"
        elif saved == "serp":
            mode = "serp"
        else:
            mode = "serp" if key else "free"
    if mode == "free":
        app.ui.info("Free Mode uses DuckDuckGo and needs no key.")
        return FreeProvider(timeout=15, max_results=int(app.config.get("page_limit", 20) or 20))
    if not key and app.ui.can_prompt:
        app.ui.info("SerpApi Mode uses your own SERP key. It is not stored.")
        key = app.ui.ask("SERP key (hidden)", "", secret=True)
    if not key:
        return None
    pages = 5 if getattr(app.args, "deep", False) else int(app.config.get("pages_per_query", 3))
    return SerpApiProvider(key, app.config.get("min_rating", 3.8), app.config.get("min_reviews", 3), pages)


def run_scan(app, params):
    provider = provider_for(app)
    if provider is None:
        return fail(app, "SerpApi Mode needs a SERP key. Pass --serp-key, set SERPAPI_KEY or use --free.")
    filters = dict(getattr(params, "filters", None) or {}) or _lead_filter_args(app)
    if _audit_filter_active(filters):
        app.ui.info("WhatsApp, reception and email checks use audited website data. Local scans use the website, rating and review limits only. Use --server for all checks.")
    base = provider.inner if isinstance(provider, _FilteredProvider) else provider
    local_filters = {key: filters.get(key, "any") for key in ("website", "min_rating", "min_reviews")}
    provider = _FilteredProvider(base, local_filters) if _filter_active(local_filters) else base
    auditor = (lambda url: demo.demo_audit(url, 0.02 if app.auto else 0.18)) if app.demo else audit_site
    ui = app.ui
    ui.rule("SCANNING")
    engine = Engine(app.api, app.email, app.secret, app.store, provider, auditor, ui, sleep=app.sleep, device_id=app.device_id)
    try:
        stats = engine.run(params)
    except KeyboardInterrupt:
        ui.warn("Stopped. Queued leads stay in the local outbox.")
        return 1
    except ApiError as err:
        return fail(app, err)
    rows = stats.pop("rows", [])
    if getattr(app.args, "json", False):
        emit(app, {"ok": engine.error is None, **stats})
    else:
        ui.summary(stats)
        if stats["skipped_dnc"]:
            ui.info("Server skipped %d on the DNC list" % stats["skipped_dnc"])
        if stats["god_tier"]:
            ui.info("GOD-TIER from the server: %d" % stats["god_tier"])
        if app.last_command:
            ui.info("Repeat this run:")
            ui.console.print(app.last_command, soft_wrap=True, highlight=False, style="rs.cyan")
    if engine.error:
        if not getattr(app.args, "json", False):
            if engine.error.code == "RATE_LIMITED":
                app.ui.error(engine.error.message or FREE_RATE_LIMIT_MESSAGE)
            else:
                fail(app, engine.error)
        return 1
    return 0


def params_from_flags(app):
    """Build engine.Params from sweep flags. Returns (Params, None) or (None, error text)."""
    a = app.args
    niche = (getattr(a, "niche", None) or "").strip()
    if not niche:
        return None, "--niche is required for discovery"
    if not any(ch.isalpha() for ch in niche):
        return None, "--niche needs letters, for example dentist"
    batch = max(1, min(int(getattr(a, "limit", None) or app.config.get("target_quota", 25)), 100))
    places = geo.load_custom_places(geo.custom_places_path(app.env))
    place, pack = None, None
    if getattr(a, "place", None):
        place = geo.geocode_custom(a.place, app.packs, places)
    elif getattr(a, "country", None):
        pack = geo.find_pack(app.packs, a.country)
        if not pack:
            return None, "No pack matches --country %s" % a.country
        zone = geo.find_zone(pack, a.zone) if getattr(a, "zone", None) else (pack.get("zones") or [None])[0]
        if zone:
            place = geo.zone_place(pack, zone)
        elif getattr(a, "zone", None):
            place = geo.geocode_custom(a.zone, [pack], places) or geo.area_place(pack, a.zone)
    elif getattr(a, "zone", None):
        place = geo.geocode_custom(a.zone, app.packs, places)
    if not place:
        return None, "No saved place or unlocked pack zone matches that area. Enter coordinates, for example --place \"51.52,-0.15\", or choose a country pack."
    app.last_command = None
    from .wizard import command_string
    app.last_command = command_string(place, niche, batch, pack, _lead_filter_args(app))
    return Params_(niche, place["coords"], batch, place, _lead_filter_args(app)), None


def Params_(niche, coords, batch, place, filters=None):
    from .engine import Params
    return Params(niche=niche, coords=coords, batch=batch, place=place, filters=filters or {})


MAX_PLAN_PARTITIONS = 12
MAX_PLAN_TARGET = 1000
PLAN_SCOPES = ("job_total_unique", "per_location", "per_niche", "per_location_niche")


def _plan_iso(packs, value):
    raw = str(value or "").strip()
    if not raw:
        return ""
    if len(raw) == 2 and raw.isalpha():
        return raw.upper()
    pack = geo.find_pack(packs, raw)
    return geo.pack_iso(pack) if pack else ""


def _resolve_plan_place(app, location, saved):
    """Resolve one plan location to a place dict. Returns (place, error text)."""
    if isinstance(location, dict):
        raw = str(location.get("raw_input") or location.get("name") or location.get("label") or "").strip()
        country = str(location.get("country_code") or location.get("country") or "").strip()
    else:
        raw, country = str(location or "").strip(), ""
    wanted = _plan_iso(app.packs, country)
    if raw and geo.parse_coords(raw):
        place = geo.geocode_custom(raw, app.packs, saved)
        if place:
            return place, None
    pack = geo.find_pack(app.packs, country) if country else None
    if country and not pack:
        return None, "No unlocked country pack matches %s. Load the pack or change the plan." % country
    if pack is not None:
        if raw:
            zone = geo.find_zone(pack, raw)
            if zone:
                return geo.zone_place(pack, zone), None
            place = geo.geocode_custom(raw, [pack], saved)
            if place:
                return place, None
            other = geo.geocode_custom(raw, app.packs, saved)
            if other and str(other.get("iso") or "").upper() not in ("", geo.pack_iso(pack).upper()):
                return None, "Location \"%s\" was not found in the %s pack. It resolves to %s." % (raw, geo.pack_label(pack), other.get("iso"))
            place = geo.area_place(pack, raw)
            if place:
                return place, None
            hints = geo.suggest_places(raw, [pack])
            message = "Location \"%s\" was not found in the %s pack. Pick a listed zone or use coordinates." % (raw, geo.pack_label(pack))
            if hints:
                message = "Location \"%s\" was not found in the %s pack. Did you mean \"%s\"?" % (raw, geo.pack_label(pack), hints[0][1].get("name", ""))
            return None, message
        zone = (pack.get("zones") or [None])[0]
        if zone:
            return geo.zone_place(pack, zone), None
        center = geo.parse_coords(pack.get("center") or "")
        if center:
            synthetic = {"number": 0, "name": str(pack.get("city") or geo.pack_label(pack)),
                         "coords": geo.coords_text(center[0], center[1], pack.get("maps_zoom") or "12z"),
                         "city": pack.get("city", ""), "tier": "Tier-1"}
            return geo.zone_place(pack, synthetic), None
        return None, "The %s pack has no zone or center coordinates." % geo.pack_label(pack)
    if not raw:
        return None, "A location needs a place name, a country pack or coordinates."
    place = geo.geocode_custom(raw, app.packs, saved)
    if not place:
        return None, "No unlocked pack zone or saved place matches \"%s\". Use coordinates as lat,lng in the plan." % raw
    if wanted and place.get("iso") and str(place["iso"]).upper() != wanted:
        return None, "Location \"%s\" resolves to %s, not %s." % (raw, place["iso"], wanted)
    return place, None


def build_plan_units(app, plan):
    """Turn a saved workspace plan into ordered location x niche work units."""
    if not isinstance(plan, dict):
        raise ValueError("plan must be a JSON object")
    target = plan.get("target") if isinstance(plan.get("target"), dict) else {}
    scope = str(target.get("scope") or "job_total_unique").strip()
    if scope not in PLAN_SCOPES:
        raise ValueError("target.scope must be job_total_unique, per_location, per_niche or per_location_niche")
    try:
        value = int(target.get("value", 10))
    except (TypeError, ValueError):
        raise ValueError("target.value must be a whole number")
    if value < 1 or value > MAX_PLAN_TARGET:
        raise ValueError("target.value must be from 1 to %d" % MAX_PLAN_TARGET)
    niches = []
    for item in plan.get("niches") or []:
        if isinstance(item, dict):
            phrase = item.get("phrase") or item.get("custom_phrase") or item.get("name") or str(item.get("taxonomy_id") or "").replace("_", " ")
        else:
            phrase = item
        text = str(phrase or "").strip()
        if text and text.lower() not in [n.lower() for n in niches]:
            niches.append(text)
    if not niches:
        raise ValueError("The plan needs at least one niche.")
    locations = list(plan.get("locations") or [])
    if not locations:
        locations = [{"raw_input": "", "country_code": str(c), "type": "country"} for c in (plan.get("countries") or [])]
    if not locations:
        raise ValueError("The plan needs at least one location or country.")
    saved = geo.load_custom_places(geo.custom_places_path(app.env))
    resolved = []
    for item in locations:
        place, problem = _resolve_plan_place(app, item, saved)
        if problem:
            raise ValueError(problem)
        if isinstance(item, dict):
            label = str(item.get("raw_input") or item.get("name") or "").strip()
            code = item.get("country_code") or item.get("country") or ""
        else:
            label, code = str(item or "").strip(), ""
        resolved.append({"place": place, "label": label or place.get("name", ""),
                         "country": _plan_iso(app.packs, code) or place.get("iso") or ""})
    units = []
    loc_count, niche_count = len(resolved), len(niches)
    for loc in resolved:
        for niche in niches:
            units.append({"location": loc["label"], "country": loc["country"], "niche": niche,
                          "coords": loc["place"].get("coords", ""), "place": loc["place"],
                          "query": niche + " in " + loc["label"], "batch": min(100, value)})
    if len(units) > MAX_PLAN_PARTITIONS:
        raise ValueError("This plan has %d location x niche partitions; the limit is %d." % (len(units), MAX_PLAN_PARTITIONS))
    for unit in units:
        if scope == "per_location":
            unit["batch"] = min(100, max(1, (value + niche_count - 1) // niche_count))
        elif scope == "per_niche":
            unit["batch"] = min(100, max(1, (value + loc_count - 1) // loc_count))
    return units, scope, value


def cmd_plan(app):
    code = ensure_ready(app)
    if code:
        return code
    path = getattr(app.args, "file", None)
    if not path:
        return fail(app, "--file is required", 2)
    try:
        with open(path, "r", encoding="utf-8") as handle:
            raw = handle.read(1024 * 1024 + 1)
        if len(raw) > 1024 * 1024:
            raise ValueError("plan file is larger than 1 MB")
        data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError("plan file must contain a JSON object")
        plan = data.get("plan") if isinstance(data.get("plan"), dict) else data.get("normalized_plan") if isinstance(data.get("normalized_plan"), dict) else data
        units, scope, target = build_plan_units(app, plan)
    except (OSError, ValueError) as err:
        return fail(app, "Invalid plan: " + str(err), 2)
    dry = bool(getattr(app.args, "dry_run", False))
    preview = [{"location": u["location"], "country": u["country"], "niche": u["niche"], "query": u["query"],
                "coords": u["coords"], "batch": u["batch"]} for u in units]
    if dry:
        if getattr(app.args, "json", False):
            emit(app, {"ok": True, "dry_run": True, "scope": scope, "target": target, "partitions": preview})
        else:
            app.ui.header(app.header_info())
            app.ui.rule("PLAN PREVIEW")
            app.ui.say("Scope: %s | target: %d | partitions: %d" % (scope, target, len(units)), "rs.text")
            for item in preview:
                app.ui.say("  %s | %s | batch %d | %s" % (item["location"], item["niche"], item["batch"], item["coords"]), "rs.subtle")
        return 0
    if not app.auto and not app.ui.can_prompt:
        return fail(app, "plan needs --yes when there is no terminal", 2)
    if not app.auto and app.ui.can_prompt:
        if not app.ui.ask_confirm("Run %d partitions for up to %d leads?" % (len(units), target), True):
            return 1
    provider = provider_for(app)
    if provider is None:
        return fail(app, "SerpApi Mode needs a SERP key. Pass --serp-key, set SERPAPI_KEY or use --free.")
    auditor = (lambda url: demo.demo_audit(url, 0.02 if app.auto else 0.18)) if app.demo else audit_site
    if not getattr(app.args, "json", False):
        app.ui.header(app.header_info())
        app.ui.rule("PLAN RUN")
    engine = Engine(app.api, app.email, app.secret, app.store, provider, auditor, app.ui, sleep=app.sleep, device_id=app.device_id)
    totals = {"scanned": 0, "synced": 0, "skipped_dnc": 0, "god_tier": 0, "duplicates": 0}
    results = []
    error = None
    for unit in units:
        batch = unit["batch"]
        if scope == "job_total_unique":
            remaining = target - totals["scanned"]
            if remaining <= 0:
                break
            batch = max(1, min(100, remaining))
        params = Params_(unit["niche"], unit["coords"], batch, unit["place"])
        stats = engine.run(params)
        stats.pop("rows", None)
        for key in totals:
            totals[key] += int(stats.get(key) or 0)
        error = engine.error
        results.append({"location": unit["location"], "country": unit["country"], "niche": unit["niche"],
                        "batch": batch, "stats": stats, "error": str(error) if error else ""})
        if error:
            break
    app.last_command = "rentasweep plan --file " + shlex.quote(str(path))
    if getattr(app.args, "json", False):
        emit(app, {"ok": error is None, "scope": scope, "target": target, "partitions": results,
                   "totals": totals, "error": str(error) if error else ""})
    else:
        app.ui.summary(totals)
        app.ui.info("Partitions run: %d of %d" % (len(results), len(units)))
        if error:
            app.ui.error(str(error))
    return 1 if error else 0


def _split_csv(value):
    return [item.strip() for item in str(value or "").split(",") if item.strip()]


def _server_plan_payload(app, params=None):
    a = app.args
    if getattr(a, "countries", None) or getattr(a, "locations", None) or getattr(a, "niches", None):
        return {
            "plan_version": "1.0",
            "countries": _split_csv(getattr(a, "countries", "")),
            "locations": [{"raw_input": item} for item in _split_csv(getattr(a, "locations", ""))],
            "niches": [{"custom_phrase": item, "name": item} for item in _split_csv(getattr(a, "niches", "") or getattr(a, "niche", ""))],
            "target": {"scope": getattr(a, "scope", None) or "job_total_unique", "value": int(getattr(a, "target", None) or getattr(a, "limit", None) or 25)},
            "search": {"mode": getattr(a, "search_mode", None) or "balanced"},
            "filters": _lead_filter_args(app),
            "queue": bool(getattr(a, "queue", False)),
        }
    place = (params.place if params else {}) or {}
    location = (getattr(a, "zone", None) or getattr(a, "place", None) or getattr(a, "place", None) or place.get("name") or "").strip()
    category = (getattr(a, "niche", None) or "").strip()
    country = (getattr(a, "country", None) or place.get("iso") or place.get("country_code") or place.get("country") or "").strip()
    raw_mode = getattr(a, "mode", None) or "auto"
    if getattr(a, "free", False) or raw_mode == "free":
        mode = "free"
    elif raw_mode == "serp":
        mode = "api"
    else:
        mode = "hybrid"
    return {"location": location, "category": category, "country": country,
            "limit": max(1, min(100, int(getattr(a, "limit", None) or 25))), "mode": mode,
            "filters": _lead_filter_args(app),
            "queue": bool(getattr(a, "queue", False))}


def run_server_discovery(app, params=None):
    payload = _server_plan_payload(app, params)
    if not payload.get("countries") and (not payload.get("location") or not payload.get("category")):
        return fail(app, "Server discovery needs --niche with --country/--zone/--place, or --countries with --niches.", 2)
    try:
        data = ingest.start_server_discovery(app.api, app.email, app.secret, payload, device_id=app.device_id)
    except ApiError as err:
        return fail(app, err)
    job = data.get("job") or {}
    if payload.get("queue") or job.get("status") in ("queued", "running", "paused"):
        if getattr(app.args, "json", False):
            emit(app, {"ok": True, "shared_pipeline": True, "queued": True, "job": job})
        else:
            app.ui.header(app.header_info())
            app.ui.good("Job %s is queued in the shared pipeline. Manage it with: rentasweep jobs --id %s --action resume" % (job.get("id"), job.get("id")))
        return 0
    candidates = job.get("candidates") or []
    leads = []
    for item in candidates:
        leads.append({
            "place_id": item.get("place_id") or None,
            "business_name": item.get("business_name") or "Unnamed business",
            "niche": item.get("category") or payload.get("category") or "",
            "country": item.get("country") or payload.get("country") or "",
            "zone": item.get("location") or payload.get("location") or "",
            "website": item.get("website") or None,
            "phone": item.get("phone") or None,
            "rating": item.get("rating"),
            "reviews": item.get("reviews"),
            "source_provider": item.get("source_provider") or job.get("provider_used") or "server",
        })
    leads = [{k: v for k, v in lead.items() if v is not None} for lead in leads]
    synced = {"synced": 0, "skipped_dnc": 0, "god_tier": 0}
    if leads:
        try:
            synced = ingest.sync_leads(app.api, app.email, app.secret, leads, sleep=app.sleep, device_id=app.device_id)
        except ApiError as err:
            return fail(app, err)
    result = {"ok": True, "shared_pipeline": True, "job": job, "candidates": len(candidates), "synced": synced.get("synced", 0),
              "skipped_dnc": synced.get("skipped_dnc", 0), "god_tier": synced.get("god_tier", 0)}
    if getattr(app.args, "json", False):
        emit(app, result)
    else:
        app.ui.header(app.header_info())
        app.ui.good("Shared pipeline job %s: %d candidates, %d synced, %d skipped by DNC, %d GOD-TIER" % (job.get("id"), len(candidates), result["synced"], result["skipped_dnc"], result["god_tier"]))
    return 0


def cmd_sweep(app):
    code = ensure_ready(app)
    if code:
        return code
    a = app.args
    flags_given = any(getattr(a, k, None) for k in ("country", "zone", "place"))
    if getattr(a, "server", False):
        params = None
        if flags_given and getattr(a, "niche", None):
            params, problem = params_from_flags(app)
            if problem and not (getattr(a, "countries", None) or getattr(a, "niches", None)):
                return fail(app, problem, 2)
        elif not (getattr(a, "countries", None) or getattr(a, "locations", None)) and not app.ui.can_prompt and not app.auto:
            return fail(app, "server discovery needs --niche with --country/--zone/--place, or --countries with --niches when there is no terminal", 2)
        return run_server_discovery(app, params)
    if flags_given and getattr(a, "niche", None):
        params, problem = params_from_flags(app)
        if problem:
            return fail(app, problem, 2)
    else:
        if not app.ui.can_prompt and not app.auto:
            return fail(app, "sweep needs --niche and --country/--zone or --place when there is no terminal", 2)
        from .wizard import run_wizard
        app.prefill = {"niche": getattr(a, "niche", "") or "", "place": getattr(a, "place", "") or "",
                       "limit": getattr(a, "limit", None)}
        if not getattr(a, "json", False):
            app.ui.header(app.header_info())
        params = run_wizard(app)
        if params is None:
            app.ui.info("Cancelled")
            return 1
    if not getattr(a, "json", False) and flags_given:
        app.ui.header(app.header_info())
    return run_scan(app, params)


def _open_menu_after_pair(app):
    """Tell the user how to start the menu, then open it once on an interactive terminal."""
    if getattr(app.args, "json", False) or app.demo or app.auto:
        return
    app.ui.say("Start this menu any time with: rentasweep", "rs.subtle")
    if app.ui.can_prompt and not getattr(app, "_in_home", False):
        app.ui.info("Opening the RentaSweep menu now.")
        home(app)


def cmd_login(app):
    code = ensure_ready(app, need_session=False)
    if code:
        return code
    if app.account and not app.demo:
        if not getattr(app.args, "json", False):
            app.ui.good("Already paired as %s (%s). Run logout first to pair again." % (app.email, app.plan))
    choose_search_provider(app)
    if getattr(app.args, "json", False):
        emit(app, {"ok": True, "email": app.email, "plan": app.plan, "device_id": app.device_id})
    else:
        _open_menu_after_pair(app)
    return 0


def cmd_pair(app):
    problem = connect(app)
    if problem:
        return fail(app, problem)
    if app.demo:
        return fail(app, "Pairing needs a real server, not demo mode.")
    code = (getattr(app.args, "code", None) or "").strip().upper()
    try:
        pair(app, code or None)
    except ApiError as err:
        return fail(app, err)
    if not code:
        choose_search_provider(app)
    if getattr(app.args, "json", False):
        emit(app, {"ok": True, "email": app.email, "plan": app.plan, "device_id": app.device_id})
    else:
        _open_menu_after_pair(app)
    return 0


def cmd_update(app):
    base = ""
    try:
        base = settings.resolve_base_url(getattr(app.args, "api", None), app.env, app.config, app.account)
    except ValueError:
        base = settings.DEFAULT_API_URL
    status, build, message = selfupdate.update_now(base)
    if getattr(app.args, "json", False):
        emit(app, {"ok": status in ("current", "updated"), "status": status, "build": build, "message": message})
        return 0 if status in ("current", "updated") else 1
    if status in ("current", "updated"):
        app.ui.good(message)
        return 0
    app.ui.warn(message)
    return 1


def cmd_handoff(app):
    problem = connect(app)
    if problem:
        return fail(app, problem)
    if app.demo:
        return fail(app, "Handoff needs a real paired account.")
    if not app.account:
        return fail(app, "Pair this device first with rentasweep login or rentasweep pair CODE.")
    device_id = app.account.get("device_id") or ""
    token = app.account.get("device_token") or ""
    if not device_id or not token:
        return fail(app, "This device has no receipt. Run rentasweep login again.")
    action = getattr(app.args, "action", None) or "run"
    try:
        pending = session.device_request(app.api, "GET", "/api/cli/handoff/pending", device_id, token)
        handoff = pending.get("handoff")
        if action == "pending":
            if getattr(app.args, "json", False):
                emit(app, pending)
            elif not handoff:
                app.ui.info("No plan is waiting. Use Send to CLI on the Discovery page first.")
            else:
                app.ui.good("Waiting handoff #%s for job #%s (%s)." % (handoff.get("id"), handoff.get("job_id"), handoff.get("status")))
            return 0
        if not handoff:
            if getattr(app.args, "json", False):
                emit(app, {"ok": True, "handoff": None})
            else:
                app.ui.info("No plan is waiting. Use Send to CLI on the Discovery page first.")
            return 0
        hid = handoff.get("id")
        session.device_request(app.api, "POST", "/api/cli/handoff/%s/ack" % hid, device_id, token, {})
        if not getattr(app.args, "json", False):
            app.ui.info("Running handoff job #%s from the website plan..." % handoff.get("job_id"))
        body = {"max_units": getattr(app.args, "max_units", None) or 1000}
        result = session.device_request(app.api, "POST", "/api/cli/handoff/%s/start" % hid, device_id, token, body, timeout=120)
        job = result.get("job") or {}
        if getattr(app.args, "json", False):
            emit(app, result)
        else:
            counts = job.get("counts") or {}
            app.ui.good("Job #%s finished with state %s: %s found, %s unique, %s candidates." % (
                job.get("id"), job.get("status"), counts.get("found", 0), counts.get("unique", 0), len(job.get("candidates") or [])))
            if job.get("error_summary"):
                app.ui.warn(job.get("error_summary"))
        return 0
    except ApiError as err:
        return fail(app, err)


def cmd_version(app):
    brand = getattr(app.ui, "brand", DEFAULT_BRAND)
    if getattr(app.args, "json", False):
        emit(app, {"ok": True, "name": "rentasweep", "version": __version__, "runtime": "python"})
    else:
        app.ui.say("%s CLI %s (python)" % (brand, __version__))
    return 0


def cmd_packs(app):
    code = ensure_ready(app)
    if code:
        return code
    packs = list(app.packs or [])
    if getattr(app.args, "json", False):
        emit(app, {"ok": True, "email": app.email, "plan": app.plan, "count": len(packs), "packs": packs})
        return 0
    app.ui.header(app.header_info())
    if not packs:
        app.ui.info("No packs are unlocked for this account. Use the workspace or ask the owner to enable a country pack.")
        return 0
    for pack in packs:
        name = pack.get("name") or pack.get("slug") or "pack"
        slug = pack.get("slug") or ""
        zones = pack.get("zone_count") if pack.get("zone_count") is not None else len(pack.get("zones") or [])
        app.ui.say("%-18s %-28s %s zones" % (slug, name, zones if zones is not None else "-"))
    app.ui.info("%d packs unlocked" % len(packs))
    return 0


CONFIG_ALLOWED = {
    "min_rating": ("float", 1.0, 5.0),
    "min_reviews": ("int", 0, 100000),
    "page_limit": ("int", 1, 100),
    "pages_per_query": ("int", 1, 10),
    "target_quota": ("int", 1, 500),
    "backend_url": ("url", None, None),
}


def _safe_config(config):
    safe = {}
    for key, value in config.items():
        low = str(key).lower()
        if any(word in low for word in ("secret", "token", "password", "api_key", "apikey", "license")):
            continue
        if key in CONFIG_ALLOWED or key in ("schema_version", "brand", "model", "language"):
            safe[key] = value
    return safe


def cmd_config(app):
    path = app.config_path
    changes = getattr(app.args, "set_values", None) or []
    if changes:
        raw = settings.read_json(path)
        for key, value in changes:
            spec = CONFIG_ALLOWED.get(key)
            if not spec:
                return fail(app, "Unknown or secret setting: %s. Allowed: %s." % (key, ", ".join(sorted(CONFIG_ALLOWED))), 2)
            kind, low, high = spec
            text = str(value).strip()
            if kind == "url":
                if not settings.valid_url(text):
                    return fail(app, "%s must start with http:// or https://" % key, 2)
                parsed = text.rstrip("/")
            elif kind == "int":
                try:
                    parsed = int(text)
                except ValueError:
                    return fail(app, "%s must be a whole number" % key, 2)
                if parsed < low or parsed > high:
                    return fail(app, "%s must be from %s to %s" % (key, low, high), 2)
            else:
                try:
                    parsed = float(text)
                except ValueError:
                    return fail(app, "%s must be a number" % key, 2)
                if parsed < low or parsed > high:
                    return fail(app, "%s must be from %s to %s" % (key, low, high), 2)
            raw[key] = parsed
        raw.setdefault("schema_version", 8)
        settings.atomic_write_json(path, raw, 0o600)
        app.config = settings.load_config(path)
    safe = _safe_config(app.config)
    if getattr(app.args, "json", False):
        emit(app, {"ok": True, "saved": bool(changes), "path": str(path), "config": safe})
        return 0
    for key in sorted(safe):
        app.ui.say("%-18s %s" % (key, safe[key]))
    app.ui.info("Config file: %s" % path)
    if changes:
        app.ui.good("Saved.")
    return 0


def cmd_jobs(app):
    code = ensure_ready(app)
    if code:
        return code
    action = getattr(app.args, "action", None)
    try:
        if action and action != "inspect":
            if not getattr(app.args, "id", None):
                return fail(app, "jobs --action needs --id", 2)
            data = ingest.job_action(app.api, app.email, app.secret, int(app.args.id), action,
                                     partition_ids=getattr(app.args, "partitions", None),
                                     max_units=getattr(app.args, "max_units", None), device_id=app.device_id)
        elif getattr(app.args, "id", None):
            data = ingest.fetch_job(app.api, app.email, app.secret, int(app.args.id), device_id=app.device_id)
        else:
            data = ingest.fetch_jobs(app.api, app.email, app.secret, limit=max(1, min(int(getattr(app.args, "limit", 10) or 10), 20)), device_id=app.device_id)
    except ApiError as err:
        return fail(app, err)
    if getattr(app.args, "json", False):
        emit(app, data)
        return 0
    single = data.get("job") if isinstance(data.get("job"), dict) else None
    jobs = [single] if single else (data.get("jobs") or [])
    if not jobs:
        app.ui.info("No discovery jobs yet")
        return 0
    for job in jobs:
        counts = job.get("counts") or {}
        parts = [str(job.get("status") or ""), str(job.get("location") or ""), str(job.get("category") or "")]
        if counts.get("returned") is not None:
            parts.append("%s leads" % counts.get("returned"))
        parts.append(str(job.get("created_at") or ""))
        app.ui.say("%-5s %s" % (job.get("id"), " | ".join(p for p in parts if p)))
        if single:
            for key in ("query", "mode", "limit", "provider_used", "error_summary", "updated_at"):
                if job.get(key) not in (None, ""):
                    app.ui.say("      %s: %s" % (key, job.get(key)), "rs.dim")
            checkpoint = job.get("checkpoint") or {}
            if checkpoint:
                app.ui.say("      checkpoint: %s/%s units | pending %s | retries %s" % (checkpoint.get("processed_units", 0), checkpoint.get("total_units", 0), checkpoint.get("pending_units", 0), checkpoint.get("retries", 0)), "rs.dim")
            for unit in job.get("failed_units") or []:
                app.ui.say("      failed unit %s: %s" % (unit.get("partition_id"), unit.get("error")), "rs.dim")
            for candidate in job.get("candidates") or []:
                app.ui.say("      - %s | score %s" % (candidate.get("business_name") or "lead", candidate.get("friction_score", "-")), "rs.dim")
    return 0


def cmd_audits(app):
    problem = connect(app)
    if problem:
        return fail(app, problem)
    url = str(getattr(app.args, "url", "") or "").strip()
    if not url:
        return fail(app, "audits needs --url", 2)
    body = {"url": url}
    for key in ("niche", "city", "country", "phone", "name"):
        value = getattr(app.args, key, None)
        if value:
            body[key] = value
    try:
        data = app.api.post("/api/sandbox", body)
    except ApiError as err:
        return fail(app, err)
    if getattr(app.args, "json", False):
        emit(app, data)
        return 0
    if not data.get("live"):
        app.ui.info(data.get("note") or "Sample preview only. No live audit was run.")
    audit = data.get("audit") or {}
    app.ui.say("URL: %s" % url)
    app.ui.say("Friction score: %s / %s" % (audit.get("friction_score", "-"), audit.get("friction_max", 100)))
    for leak in audit.get("money_leaks") or []:
        app.ui.say("  - %s: %s" % (leak.get("code", ""), leak.get("impact", "")), "rs.dim")
    if audit.get("leak_summary"):
        app.ui.say(str(audit.get("leak_summary")))
    return 0


def cmd_status(app):
    code = ensure_ready(app)
    if code:
        return code
    info = app.session_info
    if getattr(app.args, "json", False):
        quota = {"limit": info["limit"], "remaining": info["remaining"],
                 "daily_used": info["daily_used"], "monthly_used": info["monthly_used"]}
        for key in ("monthly_cap_effective", "burst_limit", "burst_window_hours"):
            if info.get(key) is not None:
                quota[key] = info[key]
        emit(app, {"ok": True, "email": info["email"] or app.email, "plan": app.plan, "device_id": app.device_id,
                   "api": app.base_url, "quota": quota,
                   "packs": len(app.packs), "pending_leads": len(app.store.pending)})
        return 0
    app.ui.header(app.header_info())
    rows = [("Email", info["email"] or app.email), ("Plan", app.plan), ("Packs", str(len(app.packs))),
            ("Used today", str(info["daily_used"])), ("Used this month", str(info["monthly_used"])),
            ("Queued leads", str(len(app.store.pending)))]
    if info.get("monthly_cap_effective") is not None:
        rows.append(("Monthly cap", str(info["monthly_cap_effective"])))
    if info.get("burst_limit") is not None:
        rows.append(("Rolling window", "%s per %sh" % (info["burst_limit"], info.get("burst_window_hours") or 12)))
    for label, value in rows:
        app.ui.say("%-16s %s" % (label, value), "rs.text")
    return 0


def cmd_sync(app):
    code = ensure_ready(app)
    if code:
        return code
    limit = max(1, min(int(getattr(app.args, "limit", 100) or 100), 100))
    pending = app.store.pending[:limit]
    if not pending:
        if getattr(app.args, "json", False):
            emit(app, {"ok": True, "synced": 0, "skipped_dnc": 0, "god_tier": 0})
        else:
            app.ui.info("Nothing queued to sync")
        return 0
    try:
        with app.ui.spinner("Syncing %d leads" % len(pending)):
            result = ingest.sync_leads(app.api, app.email, app.secret, pending, sleep=app.sleep, device_id=app.device_id)
    except ApiError as err:
        return fail(app, err)
    sent = {id(x) for x in pending}
    app.store.pending = [x for x in app.store.pending if id(x) not in sent]
    app.store.save()
    if getattr(app.args, "json", False):
        emit(app, {"ok": True, "synced": result["synced"], "skipped_dnc": result["skipped_dnc"], "god_tier": result["god_tier"]})
    else:
        app.ui.good("synced %d | skipped_dnc %d | god_tier %d" % (result["synced"], result["skipped_dnc"], result["god_tier"]))
    return 0


def cmd_leads(app):
    code = ensure_ready(app)
    if code:
        return code
    try:
        data = ingest.fetch_leads(app.api, app.email, app.secret, limit=min(int(getattr(app.args, "limit", None) or 50), 200),
                                  track=getattr(app.args, "track", None), status=getattr(app.args, "status", None),
                                  zone=getattr(app.args, "zone", None), q=getattr(app.args, "query_text", None),
                                  sort=getattr(app.args, "sort", None), website=getattr(app.args, "website", None),
                                  min_rating=getattr(app.args, "min_rating", None),
                                  min_reviews=getattr(app.args, "min_reviews", None), whatsapp=getattr(app.args, "whatsapp", None),
                                  reception=getattr(app.args, "reception", None), email_filter=getattr(app.args, "email", None),
                                  device_id=app.device_id)
    except ApiError as err:
        return fail(app, err)
    if getattr(app.args, "json", False):
        emit(app, data)
        return 0
    leads = data.get("leads") or []
    if not leads:
        app.ui.info("No leads match")
        return 0
    from .theme import CHANNEL_SHORT
    w = app.ui.profile.width
    for i, row in enumerate(leads, 1):
        v = ingest.server_view(row)
        status = str(row.get("pipeline_status") or row.get("status") or "")
        chan = CHANNEL_SHORT.get(v["channel"], "--")
        score = "--" if v["score"] is None else str(v["score"])
        tail = " | %s | %s | %s" % (score, chan, status)
        app.ui.say("%-3d%s%s" % (i, clip(v["name"] or "locked", max(6, w - 3 - len(tail))), tail))
    app.ui.info("%s shown of %s" % (len(leads), data.get("total", len(leads))))
    return 0


def remote_dnc(app):
    """Return (api, email, secret) for the device signed DNC routes, or None.

    This never prompts and never pairs, so offline dnc commands still work.
    """
    if app.demo or not app.account:
        return None
    try:
        base = settings.resolve_base_url(getattr(app.args, "api", None), app.env, app.config, app.account)
    except ValueError:
        return None
    secret = settings.account_secret(app.account) or settings.resolve_secret(
        getattr(app.args, "hmac_secret", None), app.env, app.config)
    email = str(app.account.get("email") or "")
    device_id = str(app.account.get("device_id") or "")
    if not (base and secret and email):
        return None
    return Api(base), email, secret, device_id


def cmd_dnc(app):
    store = app.store
    remote = remote_dnc(app)
    if app.args.action == "list":
        synced = False
        if remote:
            api, email, secret, device_id = remote
            try:
                data = ingest.fetch_dnc(api, email, secret, device_id=device_id)
                for entry in data.get("entries") or []:
                    before = (len(store.dnc_domains), len(store.dnc_phones))
                    store.add_dnc(entry.get("normalized_domain"), entry.get("phone"))
                    if (len(store.dnc_domains), len(store.dnc_phones)) != before:
                        synced = True
                if synced:
                    store.save()
            except ApiError as err:
                if not getattr(app.args, "json", False):
                    app.ui.warn("Server DNC unavailable (%s). Showing the local list." % err.code)
        if getattr(app.args, "json", False):
            emit(app, {"ok": True, "domains": store.dnc_domains, "phones": store.dnc_phones, "server": bool(remote)})
        else:
            for item in store.dnc_domains + store.dnc_phones:
                app.ui.say(item)
            if not (store.dnc_domains or store.dnc_phones):
                app.ui.info("The local DNC list is empty")
            if synced:
                app.ui.info("Merged the server DNC list")
        return 0
    if not (app.args.domain or app.args.phone):
        return fail(app, "dnc add needs --domain or --phone", 2)
    store.add_dnc(app.args.domain, app.args.phone)
    store.save()
    pushed = False
    if remote:
        api, email, secret, device_id = remote
        try:
            ingest.push_dnc(api, email, secret, app.args.domain, app.args.phone, device_id=device_id)
            pushed = True
        except ApiError as err:
            if not getattr(app.args, "json", False):
                app.ui.warn("Saved locally. Server DNC was not updated (%s)." % err.code)
    if getattr(app.args, "json", False):
        emit(app, {"ok": True, "domains": store.dnc_domains, "phones": store.dnc_phones, "server": pushed})
    else:
        app.ui.good("Added. Sweeps on this device now skip it.")
        if pushed:
            app.ui.info("The server DNC list is updated for this account.")
        else:
            app.ui.info("The server DNC list was not reached. The local list still applies.")
    return 0


def cmd_export(app):
    code = ensure_ready(app)
    if code:
        return code
    rows, offset = [], 0
    try:
        while offset < 1000:
            data = ingest.fetch_leads(app.api, app.email, app.secret, limit=100, offset=offset, device_id=app.device_id)
            batch = data.get("leads") or []
            rows.extend(r for r in batch if not r.get("locked"))
            offset += 100
            if len(batch) < 100 or offset >= int(data.get("total") or 0):
                break
    except ApiError as err:
        return fail(app, err)
    fmt = getattr(app.args, "format", None) or "csv"
    out = Path(getattr(app.args, "out", None) or app.env.get("RENTASWEEP_OUT") or "out")
    out.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    path = out / ("rentasweep_leads_%s.%s" % (stamp, fmt))
    cols = []
    for r in rows:
        for k in r:
            if k not in cols:
                cols.append(k)
    if app.args.format == "json":
        path.write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")
    elif app.args.format == "jsonl":
        with open(path, "w", encoding="utf-8") as handle:
            for row in rows:
                handle.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")
    elif app.args.format == "csv":
        with open(path, "w", newline="", encoding="utf-8") as handle:
            w = csv.DictWriter(handle, fieldnames=cols)
            w.writeheader()
            for r in rows:
                w.writerow({k: safe_export_value(v) for k, v in r.items()})
    else:
        try:
            import openpyxl
        except ImportError:
            return fail(app, "xlsx export needs openpyxl. Run: pip install openpyxl")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.append(cols)
        for r in rows:
            ws.append([safe_export_value(r.get(c)) for c in cols])
        wb.save(str(path))
    if getattr(app.args, "json", False):
        emit(app, {"ok": True, "path": str(path), "rows": len(rows)})
    else:
        app.ui.good("Wrote %d leads to %s" % (len(rows), path))
    return 0


def cmd_logout(app):
    removed = False
    if not app.demo and app.account_path.exists():
        try:
            app.account_path.unlink()
            removed = True
        except OSError as err:
            return fail(app, "Could not remove the account file: %s" % err)
    if getattr(app.args, "json", False):
        emit(app, {"ok": True, "removed": removed})
    else:
        app.ui.good("Logged out. Pair again with rentasweep login.")
    return 0


def cmd_doctor(app):
    checks = []

    def add(name, ok, detail=""):
        checks.append({"name": name, "ok": bool(ok), "detail": detail})

    add("Python 3.8 or newer", sys.version_info >= (3, 8), "%d.%d.%d" % sys.version_info[:3])
    problem = connect(app)
    reachable = False
    if problem:
        add("API URL present and reachable", False, problem)
    else:
        try:
            data = app.api.get("/api/health")
            reachable = bool(data.get("ok"))
            add("API URL present and reachable", reachable, "%s v%s %dms" % (data.get("service", "?"), data.get("version", "?"), app.api.last_ms or 0))
        except ApiError as err:
            add("API URL present and reachable", False, str(err))
    if app.demo:
        secret = demo.DEMO_SECRET
    else:
        secret = settings.account_secret(app.account) or settings.resolve_secret(
            getattr(app.args, "hmac_secret", None), app.env, app.config)
    add("Device signing secret present and 16+ characters", len(secret) >= 16, "found" if secret else "missing")
    account = app.account
    if app.demo:
        add("Account file valid with mode 0600", True, "demo mode keeps the account in memory")
    else:
        mode = settings.file_mode_ok(app.account_path) if app.account_path.exists() else False
        add("Account file valid with mode 0600", bool(account) and mode is not False,
            "no account file" if not app.account_path.exists() else ("no plan in file" if not account else ("mode n/a on Windows" if mode is None else "ok")))
    email = (account or {}).get("email", demo.DEMO_EMAIL if app.demo else "")
    device_id = (account or {}).get("device_id", "") or (demo_device(app) if app.demo else "")
    if reachable and secret and email:
        try:
            session.fetch_session(app.api, email, device_id, secret)
            add("Signed POST /api/session round trip", True, "fresh nonce accepted")
        except ApiError as err:
            add("Signed POST /api/session round trip", False, str(err))
        try:
            ingest.fetch_leads(app.api, email, secret, limit=1, device_id=device_id)
            ingest.fetch_dnc(app.api, email, secret, device_id=device_id)
            add("Signed GET /api/leads and /api/dnc round trip", True, "ok")
        except ApiError as err:
            add("Signed GET /api/leads and /api/dnc round trip", False, str(err))
    else:
        add("Signed POST /api/session round trip", False, "needs a paired account with its device secret")
        add("Signed GET /api/leads and /api/dnc round trip", False, "needs a paired account with its device secret")
    out = Path(app.env.get("RENTASWEEP_OUT") or "out")
    try:
        out.mkdir(parents=True, exist_ok=True)
        probe = out / ".rs_write_test"
        probe.write_text("x")
        probe.unlink()
        add("Export folder writable", True, str(out))
    except OSError as err:
        add("Export folder writable", False, str(err))
    if getattr(app.args, "json", False):
        emit(app, {"ok": all(c["ok"] for c in checks), "checks": checks})
    else:
        app.ui.rule("DOCTOR")
        for c in checks:
            style = "rs.ok" if c["ok"] else "rs.err"
            mark = "OK  " if c["ok"] else "FAIL"
            line = "%s %s" % (mark, c["name"])
            app.ui.say(clip(line, app.ui.profile.width), style)
            if c["detail"]:
                app.ui.say("     " + clip(c["detail"], app.ui.profile.width - 5), "rs.dim")
    return 0 if all(c["ok"] for c in checks) else 1


def _refresh_quota(app):
    """Pull the signed session again so the header shows the new remaining quota."""
    try:
        payload, _ = session.fetch_session(app.api, app.email, app.device_id, app.secret)
    except ApiError:
        return
    info = session.summarize(payload)
    app.remaining, app.limit = info["remaining"], info["limit"]


def _leads_menu(app):
    """One Add filter box: open a scrollable list, add filters or sort, then list leads."""
    ui = app.ui
    if not ui.can_prompt or app.auto:
        return cmd_leads(app)
    yn = [Option("Any", "", "1"), Option("Yes", "yes", "2"), Option("No", "no", "3")]
    sorts = [Option("Highest friction", "", "1"), Option("Newest", "newest", "2"),
             Option("Most Proof Card views", "views_desc", "3"), Option("Follow-up soonest", "followup", "4"),
             Option("Most reviews", "reviews_desc", "5"), Option("Highest rating", "rating_desc", "6"),
             Option("Lowest friction first", "friction_asc", "7")]
    a = app.args
    a.sort = getattr(a, "sort", None)
    _set = ("website", "whatsapp", "reception", "email")
    for key in _set:
        if not hasattr(a, key):
            setattr(a, key, None)
    if not hasattr(a, "min_rating"):
        a.min_rating = None
    if not hasattr(a, "min_reviews"):
        a.min_reviews = None
    if not hasattr(a, "query_text"):
        a.query_text = None

    def summary():
        parts = []
        if a.sort:
            parts.append("sort=" + str(a.sort))
        for key in _set:
            if getattr(a, key, None):
                parts.append("%s=%s" % (key.replace("_", " "), getattr(a, key)))
        if a.min_rating:
            parts.append("min rating=%s" % a.min_rating)
        if a.min_reviews:
            parts.append("min reviews=%s" % a.min_reviews)
        if a.query_text:
            parts.append("search=%s" % a.query_text)
        return ", ".join(parts) if parts else "none"

    kind = None
    while kind is None:
        ui.say("Active filters: %s" % summary(), "rs.subtle")
        top = ui.menu("Leads: add filters", [Option("+ Add filter or sort", "add", "1"), Option("Show leads", "show", "2"),
                                              Option("Clear all filters", "clear", "3"), Option("Back", "back", "4")], default=0)
        if top is None or top.value == "back":
            return 0
        if top.value == "clear":
            a.sort = None
            for key in _set:
                setattr(a, key, None)
            a.min_rating = None
            a.min_reviews = None
            a.query_text = None
            continue
        if top.value == "show":
            kind = "show"
            break
        pick = ui.menu("Add filter or sort", [Option("Sort order", "sort", "1"), Option("Website present", "website", "2"),
                                              Option("WhatsApp verified", "whatsapp", "3"), Option("Reception or landline", "reception", "4"),
                                              Option("Email found", "email", "5"), Option("Minimum rating", "min_rating", "6"),
                                              Option("Minimum reviews", "min_reviews", "7"), Option("Search text", "query_text", "8")],
                            filterable=True, default=0, hint="scroll or type to filter")
        if pick is None:
            continue
        chosen = pick.value
        if chosen == "sort":
            picked = ui.menu("Sort leads by", sorts, default=0)
            if picked is not None:
                a.sort = picked.value or None
        elif chosen in _set:
            picked = ui.menu(pick.label, yn, default=0)
            if picked is not None:
                setattr(a, chosen, picked.value or None)
        elif chosen == "min_rating":
            raw = ui.ask("Minimum rating 0 to 5 (blank for any)", "")
            try:
                value = float(raw)
                a.min_rating = round(value, 1) if 0 < value <= 5 else None
            except (TypeError, ValueError):
                a.min_rating = None
        elif chosen == "min_reviews":
            raw = ui.ask("Minimum reviews (blank for any)", "")
            a.min_reviews = int(raw) if str(raw).strip().isdigit() else None
        elif chosen == "query_text":
            text = ui.ask("Search text (blank for any)", "")
            a.query_text = str(text).strip() or None
    a.limit = getattr(a, "limit", None) or 50
    return cmd_leads(app)


def home(app):
    """The menu a non technical user sees when no command is given."""
    app._in_home = True
    code = ensure_ready(app)
    if code:
        return code
    ui = app.ui
    while True:
        ui.header(app.header_info())
        choice = ui.menu("What now?", [Option("Account and status", "status", "1"), Option("Run a job", "sweep", "2"),
                                       Option("Run plan sent from the website", "handoff", "3"), Option("Leads: sort and filter", "leads", "4"),
                                       Option("Sync queued leads", "sync", "5"), Option("Discovery jobs", "jobs", "6"),
                                       Option("Do Not Contact list", "dnc", "7"), Option("Export leads", "export", "8"),
                                       Option("Pair again", "pair", "9"), Option("Doctor check", "doctor", "10"),
                                       Option("Quit", "quit", "11")], default=1)
        if choice is None or choice.value == "quit":
            return 0
        if choice.value == "status":
            cmd_status(app)
        elif choice.value == "sweep":
            from .wizard import run_wizard
            params = run_wizard(app)
            if params:
                run_scan(app, params)
                _refresh_quota(app)
        elif choice.value == "handoff":
            cmd_handoff(app)
            _refresh_quota(app)
        elif choice.value == "leads":
            _leads_menu(app)
        elif choice.value == "sync":
            cmd_sync(app)
        elif choice.value == "jobs":
            cmd_jobs(app)
        elif choice.value == "dnc":
            if not getattr(app.args, "action", None):
                app.args.action = "list"
            cmd_dnc(app)
        elif choice.value == "export":
            cmd_export(app)
        elif choice.value == "pair":
            try:
                pair(app)
            except ApiError as err:
                fail(app, err)
        elif choice.value == "doctor":
            cmd_doctor(app)
        if app.auto:
            return 0


COMMANDS = {"login": cmd_login, "pair": cmd_pair, "handoff": cmd_handoff, "status": cmd_status, "sweep": cmd_sweep, "discover": cmd_sweep, "plan": cmd_plan, "sync": cmd_sync,
            "leads": cmd_leads, "dnc": cmd_dnc, "export": cmd_export, "logout": cmd_logout, "packs": cmd_packs,
            "config": cmd_config, "jobs": cmd_jobs, "audits": cmd_audits, "diagnostics": cmd_doctor,
            "version": cmd_version, "update": cmd_update}


def main(argv=None, env=None, keysrc="auto", stream=None):
    env = dict(os.environ) if env is None else env
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.version:
        brand = env.get("APP_BRAND_NAME") or DEFAULT_BRAND
        if getattr(args, "json", False):
            print(json.dumps({"ok": True, "name": "rentasweep", "version": __version__, "runtime": "python"}))
        else:
            print("%s CLI %s (python)" % (brand, __version__))
        return 0
    if keysrc == "auto":
        keysrc = K.TTYKeys() if K.interactive() else None
    ui = make_ui(args, env, keysrc, stream)
    app = App(args, env, ui, keysrc)
    try:
        if not app.demo and not getattr(args, "json", False) and getattr(args, "command", None) != "update":
            try:
                app.base_url = settings.resolve_base_url(getattr(args, "api", None), env, app.config, app.account)
            except ValueError:
                app.base_url = ""
            selfupdate.maybe_auto_update(app)
        if args.doctor:
            return cmd_doctor(app)
        if args.command:
            result = COMMANDS[args.command](app)
            if getattr(args, "verbose", False):
                sys.stderr.write("rentasweep: command=%s exit=%s api=%s\n" % (args.command, result, app.base_url or "offline"))
            return result
        if getattr(args, "json", False):
            if app.demo:
                return cmd_status(app)
            return fail(app, "give a command with --json, for example status", 2)
        if not ui.can_prompt and not app.auto:
            parser.print_help()
            return 2
        return home(app)
    except KeyboardInterrupt:
        ui.warn("Interrupted")
        return 1
    except ApiError as err:
        return fail(app, err)
