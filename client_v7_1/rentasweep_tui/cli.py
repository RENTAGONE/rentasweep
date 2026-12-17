"""Command line entry for the RentaSweep TUI.

Exit codes: 0 success, 1 handled error, 2 usage error. A rejected sync never exits 0.
"""

import argparse
import csv
import json
import os
import shlex
import sys
import time
from datetime import datetime
from pathlib import Path

from . import DEFAULT_BRAND, __version__
from . import canonical as canon
from . import demo, geo, ingest, session, settings
from .audit import audit_site
from .discovery import FREE_RATE_LIMIT_MESSAGE, FreeProvider, SerpApiProvider
from .engine import Engine
from .net import Api, ApiError
from .profile import detect_profile
from .ui import UI, Option, clip
from . import keys as K

HINTS = {
    "SESSION_MISSING": "Run rentasweep login to pair this device again.",
    "SESSION_EXPIRED": "Run rentasweep login to pair this device again.",
    "TOKEN_ROTATED": "Your session was rotated. Run rentasweep login.",
    "INVALID_CODE": "The signature was refused. Check the HMAC secret.",
    "NONCE_REPLAY": "A request was replayed. Try again.",
    "TIER_LOCKED": "Your plan limit was reached. Nothing will loop.",
    "ACCOUNT_ON_HOLD": "Account is temporarily on hold. Contact support.",
    "FEATURE_DISABLED": "This feature is disabled for your account.",
    "INVALID_INPUT": "The server rejected the data that was sent.",
    "NOT_FOUND": "The route or record was not found.",
    "BRANCH_FORBIDDEN": "This member is outside the branch.",
    "INTERNAL": "The server failed. Try again shortly.",
    "NETWORK": "Could not reach the server. Check the API URL and your connection.",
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
        self.auto = bool(getattr(args, "yes", False))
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
    parser.add_argument("--hmac-secret", dest="hmac_secret", default=d, help="shared HMAC secret")
    parser.add_argument("--serp-key", dest="serp_key", default=d, help="SERP provider key for discovery")
    parser.add_argument("--json", action="store_true", default=f, help="print one JSON object and nothing else")
    parser.add_argument("--compact", action="store_true", default=f, help="force the Termux layout")
    parser.add_argument("--wide", action="store_true", default=f, help="force the desktop layout")
    parser.add_argument("--demo", action="store_true", default=f, help="run offline with simulated data")
    parser.add_argument("--yes", action="store_true", default=f, help="accept defaults, no prompts")


def build_parser():
    p = argparse.ArgumentParser(prog="rentasweep", description="RentaSweep terminal client")
    p.add_argument("--version", action="store_true", help="print the version")
    p.add_argument("--doctor", action="store_true", help="check the whole chain")
    _common(p, False)
    sub = p.add_subparsers(dest="command")
    for name, text in (("login", "pair this device"), ("status", "account and quota"),
                       ("logout", "forget this device")):
        _common(sub.add_parser(name, help=text), True)
    sw = sub.add_parser("sweep", help="scan an area for a niche")
    _common(sw, True)
    sw.add_argument("--country", help="pack slug, ISO alpha-2 code or country name")
    sw.add_argument("--zone", help="pack zone name or any free text area")
    sw.add_argument("--place", "--city", dest="place", help="custom area, no country needed")
    sw.add_argument("--niche", help="free text niche")
    sw.add_argument("--limit", type=int, help="leads to scan, default 25")
    sw.add_argument("--deep", action="store_true", help="read more result pages")
    sw.add_argument("--mode", choices=["auto", "free", "serp"], default="auto", help="discovery mode, default auto")
    sw.add_argument("--free", action="store_true", help="Free Mode through DuckDuckGo, no key needed")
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
    dn = sub.add_parser("dnc", help="local do not contact list")
    _common(dn, True)
    dn.add_argument("action", choices=["list", "add"])
    dn.add_argument("--domain")
    dn.add_argument("--phone")
    ex = sub.add_parser("export", help="write leads to a file")
    _common(ex, True)
    ex.add_argument("--format", choices=["csv", "xlsx", "json"], default="csv")
    ex.add_argument("--out", default=None)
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
        emit(app, {"ok": False, "error": text, "code": getattr(err_or_text, "code", "ERROR")})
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
    if not app.base_url and app.ui.can_prompt:
        entered = app.ui.ask("API URL", "", validate=lambda v: None if settings.valid_url(v) else "Start with http:// or https://")
        app.base_url = settings.valid_url(entered)
        if app.base_url:
            cfg = settings.read_json(app.config_path)
            cfg["backend_url"] = app.base_url
            cfg.setdefault("schema_version", 8)
            settings.atomic_write_json(app.config_path, cfg, 0o600)
    if not app.base_url:
        return "No API URL. Pass --api or set RENTASWEEP_API_URL."
    app.api = Api(app.base_url, on_brand=lambda b: setattr(app.ui, "brand", b[:40]))
    return None


def pair(app):
    """Show the RS code, poll until approved, store the device receipt."""
    ui = app.ui
    app.device_id = demo_device(app) if app.demo else settings.ensure_device_id(app.config_path, app.account)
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
    if not app.demo:
        settings.save_account(app.account_path, app.email, app.plan, app.device_id,
                              approved.get("device_token", ""), app.base_url)
        app.account = settings.load_account(app.account_path)
    ui.good("Paired as %s (%s)" % (app.email, app.plan))
    return approved


def demo_device(app):
    return "d3m0" + "0" * 28


def ensure_secret(app):
    if app.demo:
        app.secret = demo.DEMO_SECRET
        return True
    app.secret = settings.resolve_secret(getattr(app.args, "hmac_secret", None), app.env, app.config)
    if app.secret:
        return True
    if not app.ui.can_prompt:
        return False
    app.ui.info("The HMAC secret was not found in the flag, environment or config.")
    entered = settings.clean_secret(app.ui.ask("HMAC secret (hidden)", "", secret=True))
    if len(entered) < 16:
        return False
    app.secret = entered
    if app.ui.ask_confirm("Save it to the config file with mode 0600?", False):
        settings.save_secret_to_config(app.config_path, entered)
    return True


def ensure_ready(app, need_session=True):
    """Pair if needed, find the secret, and load the signed session. Returns an exit code or 0."""
    problem = connect(app)
    if problem:
        return fail(app, problem)
    if app.demo or not app.account:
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
        return fail(app, "No usable HMAC secret. Set RENTASWEEP_HMAC_SECRET, pass --hmac-secret or add session_hmac_secret to the config.")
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
def provider_for(app):
    if app.demo:
        return demo.DemoProvider(delay=0.02 if app.auto else 0.12)
    mode = "free" if getattr(app.args, "free", False) else str(getattr(app.args, "mode", "auto") or "auto")
    key = (getattr(app.args, "serp_key", None) or app.env.get("RENTASWEEP_SERP_KEY") or app.env.get("SERPAPI_KEY") or "")
    if mode == "auto":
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
    auditor = (lambda url: demo.demo_audit(url, 0.02 if app.auto else 0.18)) if app.demo else audit_site
    ui = app.ui
    ui.rule("SCANNING")
    engine = Engine(app.api, app.email, app.secret, app.store, provider, auditor, ui, sleep=app.sleep)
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
            place = geo.geocode_custom(a.zone, [pack], places)
    elif getattr(a, "zone", None):
        place = geo.geocode_custom(a.zone, app.packs, places)
    if not place:
        return None, "Could not place that area offline. Give coordinates, for example --place \"51.52,-0.15\"."
    app.last_command = None
    from .wizard import command_string
    app.last_command = command_string(place, niche, batch, pack)
    return Params_(niche, place["coords"], batch, place), None


def Params_(niche, coords, batch, place):
    from .engine import Params
    return Params(niche=niche, coords=coords, batch=batch, place=place)


def cmd_sweep(app):
    code = ensure_ready(app)
    if code:
        return code
    a = app.args
    flags_given = any(getattr(a, k, None) for k in ("country", "zone", "place"))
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


def cmd_login(app):
    code = ensure_ready(app, need_session=False)
    if code:
        return code
    if app.account and not app.demo:
        if not getattr(app.args, "json", False):
            app.ui.good("Already paired as %s (%s). Run logout first to pair again." % (app.email, app.plan))
    if getattr(app.args, "json", False):
        emit(app, {"ok": True, "email": app.email, "plan": app.plan, "device_id": app.device_id})
    return 0


def cmd_status(app):
    code = ensure_ready(app)
    if code:
        return code
    info = app.session_info
    if getattr(app.args, "json", False):
        emit(app, {"ok": True, "email": info["email"] or app.email, "plan": app.plan, "device_id": app.device_id,
                   "api": app.base_url, "quota": {"limit": info["limit"], "remaining": info["remaining"],
                                                  "daily_used": info["daily_used"], "monthly_used": info["monthly_used"]},
                   "packs": len(app.packs), "pending_leads": len(app.store.pending)})
        return 0
    app.ui.header(app.header_info())
    rows = [("Email", info["email"] or app.email), ("Plan", app.plan), ("Packs", str(len(app.packs))),
            ("Used today", str(info["daily_used"])), ("Used this month", str(info["monthly_used"])),
            ("Queued leads", str(len(app.store.pending)))]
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
            result = ingest.sync_leads(app.api, app.email, app.secret, pending, sleep=app.sleep)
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
        data = ingest.fetch_leads(app.api, app.email, app.secret, limit=min(int(app.args.limit or 50), 200),
                                  track=getattr(app.args, "track", None), status=getattr(app.args, "status", None),
                                  zone=getattr(app.args, "zone", None), q=getattr(app.args, "query_text", None))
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
    secret = settings.resolve_secret(getattr(app.args, "hmac_secret", None), app.env, app.config)
    email = str(app.account.get("email") or "")
    if not (base and secret and email):
        return None
    return Api(base), email, secret


def cmd_dnc(app):
    store = app.store
    remote = remote_dnc(app)
    if app.args.action == "list":
        synced = False
        if remote:
            api, email, secret = remote
            try:
                data = ingest.fetch_dnc(api, email, secret)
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
        api, email, secret = remote
        try:
            ingest.push_dnc(api, email, secret, app.args.domain, app.args.phone)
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
            data = ingest.fetch_leads(app.api, app.email, app.secret, limit=100, offset=offset)
            batch = data.get("leads") or []
            rows.extend(r for r in batch if not r.get("locked"))
            offset += 100
            if len(batch) < 100 or offset >= int(data.get("total") or 0):
                break
    except ApiError as err:
        return fail(app, err)
    out = Path(app.args.out or app.env.get("RENTASWEEP_OUT") or "out")
    out.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    path = out / ("rentasweep_leads_%s.%s" % (stamp, app.args.format))
    cols = []
    for r in rows:
        for k in r:
            if k not in cols:
                cols.append(k)
    if app.args.format == "json":
        path.write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")
    elif app.args.format == "csv":
        with open(path, "w", newline="", encoding="utf-8") as handle:
            w = csv.DictWriter(handle, fieldnames=cols)
            w.writeheader()
            for r in rows:
                w.writerow({k: (json.dumps(v) if isinstance(v, (dict, list)) else v) for k, v in r.items()})
    else:
        try:
            import openpyxl
        except ImportError:
            return fail(app, "xlsx export needs openpyxl. Run: pip install openpyxl")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.append(cols)
        for r in rows:
            ws.append([json.dumps(r.get(c)) if isinstance(r.get(c), (dict, list)) else r.get(c) for c in cols])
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
    secret = settings.resolve_secret(getattr(app.args, "hmac_secret", None), app.env, app.config) if not app.demo else demo.DEMO_SECRET
    add("HMAC secret present and 16+ characters", len(secret) >= 16, "found" if secret else "missing")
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
            ingest.fetch_leads(app.api, email, secret, limit=1)
            ingest.fetch_dnc(app.api, email, secret)
            add("Signed GET /api/leads and /api/dnc round trip", True, "ok")
        except ApiError as err:
            add("Signed GET /api/leads and /api/dnc round trip", False, str(err))
    else:
        add("Signed POST /api/session round trip", False, "needs API, secret and a paired account")
        add("Signed GET /api/leads and /api/dnc round trip", False, "needs API, secret and a paired account")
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


def home(app):
    """The menu a non technical user sees when no command is given."""
    code = ensure_ready(app)
    if code:
        return code
    ui = app.ui
    while True:
        ui.header(app.header_info())
        choice = ui.menu("What now?", [Option("Guided scan", "sweep", "1"), Option("Sync queued leads", "sync", "2"),
                                       Option("Account status", "status", "3"), Option("Pair again", "pair", "4"),
                                       Option("Quit", "quit", "5")], default=0)
        if choice is None or choice.value == "quit":
            return 0
        if choice.value == "sweep":
            from .wizard import run_wizard
            params = run_wizard(app)
            if params:
                run_scan(app, params)
                _refresh_quota(app)
        elif choice.value == "sync":
            cmd_sync(app)
        elif choice.value == "status":
            cmd_status(app)
        elif choice.value == "pair":
            try:
                pair(app)
            except ApiError as err:
                fail(app, err)
        if app.auto:
            return 0


COMMANDS = {"login": cmd_login, "status": cmd_status, "sweep": cmd_sweep, "sync": cmd_sync, "leads": cmd_leads,
            "dnc": cmd_dnc, "export": cmd_export, "logout": cmd_logout}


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
        if args.doctor:
            return cmd_doctor(app)
        if args.command:
            return COMMANDS[args.command](app)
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
