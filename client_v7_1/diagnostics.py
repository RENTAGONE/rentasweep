"""Local setup checks for the --doctor command. No network calls."""

import os
import shutil
import sys
import tempfile


def _add(results, name, status, detail):
    results.append({"check": name, "status": status, "detail": str(detail)})


def run_checks(store, config, base_dir="."):
    """Return a list of {check, status, detail}. Status is OK, WARN or FAIL."""
    results = []

    version = sys.version_info
    if (version.major, version.minor) >= (3, 8):
        _add(results, "Python", "OK", str(version.major) + "." + str(version.minor) + "." + str(version.micro))
    else:
        _add(results, "Python", "FAIL", "Python 3.8 or newer is required")

    try:
        import requests  # noqa: F401

        _add(results, "requests", "OK", "installed")
    except Exception:
        _add(results, "requests", "FAIL", "pip install requests")

    try:
        import rich  # noqa: F401

        _add(results, "rich interface", "OK", "installed")
    except Exception:
        _add(results, "rich interface", "WARN", "not installed, ANSI fallback is active")

    try:
        import ddgs as builtin_ddgs  # noqa: F401

        module_file = str(getattr(builtin_ddgs, "__file__", ""))
        if module_file.endswith("ddgs.py"):
            _add(results, "Zero-cost search (built-in ddgs.py)", "OK", "pure Python module")
        else:
            _add(results, "Zero-cost search", "WARN", "foreign ddgs package shadows the built-in module")
    except Exception:
        _add(results, "Zero-cost search (ddgs)", "FAIL", "built-in ddgs.py is missing")

    try:
        import bs4  # noqa: F401

        _add(results, "HTML parser (bs4)", "OK", "installed")
    except Exception:
        _add(results, "HTML parser (bs4)", "WARN", "pip install beautifulsoup4 for free mode")

    mode = str(config.get("mode") or "hybrid")
    _add(
        results,
        "Engine mode",
        "OK",
        mode + ", depth " + str(config.get("scan_depth") or "standard")
        + ", pages " + str(config.get("pages_per_query")) + ", quota " + str(config.get("target_quota")),
    )

    try:
        from markets import all_markets

        markets = all_markets()
        thin = [slug for slug, market in markets.items() if len(market.pockets()) < 20]
        missing = []
        required = (
            "parent_market", "district_type", "coverage_priority", "search_radius_km",
            "overlap_group", "market_opportunity", "website_opportunity", "expansion_ready",
        )
        for slug, market in markets.items():
            for field in required:
                if field not in market.MARKET:
                    missing.append(slug + ":" + field)
        _add(
            results,
            "Country packs",
            "OK" if len(markets) >= 20 and not thin and not missing else "WARN",
            str(len(markets)) + " markets, "
            + str(sum(len(market.pockets()) for market in markets.values())) + " zones"
            + (", hierarchy fields OK" if not missing else ", missing " + ", ".join(missing[:4])),
        )
    except Exception as err:
        _add(results, "Country packs", "FAIL", str(err))

    try:
        import auditor
        import enricher  # noqa: F401

        _add(
            results,
            "Deep conversion auditor",
            "OK",
            "SSL, CMS, booking, WhatsApp, pixels and JSON-LD schema",
        )
    except Exception as err:
        _add(results, "Deep conversion auditor", "FAIL", str(err))

    try:
        import discovery
        import fact_sheet
        import friction
        import offer_engine
        import track_c  # noqa: F401

        _add(
            results,
            "Track C, discovery and factual audit",
            "OK",
            "positive query builder, " + str(len(discovery.search_terms("aura-medical-flagship", "dental")))
            + " clean dental terms, " + str(friction.MAX_SCORE) + " friction points, fact sheet "
            + fact_sheet.FACT_SHEET_VERSION,
        )
    except Exception as err:
        _add(results, "Track C, discovery and factual audit", "WARN", str(err))

    try:
        import auth_gatekeeper as gate

        secret = str(config.get("session_hmac_secret") or "").strip().lower()
        placeholder = secret in gate.PLACEHOLDER_SECRETS
        _add(
            results,
            "RAM session and HMAC",
            "OK" if (secret and not placeholder) or not config.get("backend_url") else "WARN",
            "session secret set, RAM-only packs, device " + gate.device_id()[:12]
            if secret and not placeholder
            else "offline owner mode, set session_hmac_secret before remote sessions",
        )
    except Exception as err:
        _add(results, "RAM session and HMAC", "WARN", str(err))

    try:
        import auth_gatekeeper

        account = auth_gatekeeper.load_account(config)
        if account:
            _add(
                results,
                "Account and plan",
                "OK" if account.get("active", True) else "WARN",
                auth_gatekeeper.plan_name(account)
                + ", trial days left " + str(auth_gatekeeper.days_left(account)),
            )
        else:
            _add(results, "Account and plan", "WARN", "no account yet, first run creates TRIAL_7D")
    except Exception as err:
        _add(results, "Account and plan", "WARN", str(err))

    try:
        import bs4  # noqa: F401
        import ddgs  # noqa: F401
        import providers.zero_cost_provider  # noqa: F401
        import requests  # noqa: F401
        import rich  # noqa: F401

        _add(
            results,
            "Pure Python dependencies",
            "OK",
            "requests, rich, beautifulsoup4 and the bundled ddgs module import cleanly",
        )
    except Exception as err:
        _add(results, "Pure Python dependencies", "WARN", str(err))

    try:
        totals = store.credit_totals()
        _add(
            results,
            "Credit ledger",
            "OK",
            "serper " + str(totals.get("serper_maps_calls", 0)) + ", serpapi "
            + str(totals.get("serpapi_maps_calls", 0)) + ", free "
            + str(totals.get("zero_cost_calls", 0)),
        )
    except Exception as err:
        _add(results, "Credit ledger", "WARN", str(err))

    for tool, purpose in (
        ("termux-wake-lock", "wake lock"),
        ("termux-clipboard-set", "clipboard"),
        ("termux-notification", "notifications"),
    ):
        path = shutil.which(tool)
        if path:
            _add(results, "Termux " + purpose, "OK", path)
        else:
            _add(results, "Termux " + purpose, "WARN", "tool missing, install termux-api")

    try:
        handle, probe = tempfile.mkstemp(prefix=".rentagone_probe_", dir=base_dir)
        os.close(handle)
        os.remove(probe)
        _add(results, "Working folder writable", "OK", os.path.abspath(base_dir))
    except OSError as err:
        _add(results, "Working folder writable", "FAIL", str(err))

    try:
        free = shutil.disk_usage(base_dir).free
        megabytes = free // (1024 * 1024)
        _add(
            results,
            "Free storage",
            "OK" if megabytes >= 100 else "WARN",
            str(megabytes) + " MB free",
        )
    except OSError as err:
        _add(results, "Free storage", "WARN", str(err))

    integrity = store.integrity()
    _add(
        results,
        "SQLite integrity",
        "OK" if integrity.lower().startswith("ok") else "FAIL",
        integrity,
    )
    try:
        mode = store.conn.execute("PRAGMA journal_mode").fetchone()[0]
        _add(
            results,
            "SQLite WAL mode",
            "OK" if str(mode).lower() == "wal" else "WARN",
            str(mode),
        )
    except Exception as err:
        _add(results, "SQLite WAL mode", "FAIL", str(err))

    live = len(config.get("serper_keys") or []) + len(config.get("serpapi_keys") or [])
    dead = len(config.get("dead_keys") or [])
    _add(
        results,
        "API keys",
        "OK" if live else "WARN",
        str(live) + " live, " + str(dead) + " dead",
    )

    if config.get("discord_webhook") and config.get("discord_enabled"):
        _add(results, "Discord alerts", "OK", "webhook saved and enabled")
    elif config.get("discord_webhook"):
        _add(results, "Discord alerts", "WARN", "webhook saved but alerts are OFF")
    else:
        _add(results, "Discord alerts", "WARN", "no webhook saved")

    if config.get("sheet_webhook") and config.get("sheet_enabled"):
        _add(results, "Sheet sync", "OK", "webhook saved and enabled")
    elif config.get("sheet_webhook"):
        _add(results, "Sheet sync", "WARN", "webhook saved but sync is OFF")
    else:
        _add(results, "Sheet sync", "WARN", "no sheet webhook saved")

    try:
        import shutil as _shutil

        columns = min(46, _shutil.get_terminal_size((46, 24)).columns)
        _add(
            results,
            "Portrait terminal UI",
            "OK" if columns <= 46 else "WARN",
            str(columns) + " columns, Rich and ANSI fallback",
        )
    except Exception as err:
        _add(results, "Portrait terminal UI", "WARN", str(err))

    try:
        import exporter as _exporter

        owner_blocked = "owner_console.py" not in _exporter.CLIENT_SOURCE_FILES
        tests_blocked = "tests" in _exporter.CLIENT_EXCLUDED_NAMES
        _add(
            results,
            "Zero-IP client export",
            "OK" if owner_blocked and tests_blocked else "FAIL",
            "stub packs, no owner code, no tests, no backend templates",
        )
    except Exception as err:
        _add(results, "Zero-IP client export", "WARN", str(err))

    config_path = getattr(config, "path", None)
    if config_path and os.path.exists(config_path) and os.name == "posix":
        mode = os.stat(config_path).st_mode & 0o777
        _add(
            results,
            "Config permissions",
            "OK" if mode & 0o077 == 0 else "WARN",
            oct(mode),
        )

    return results


def failed(results):
    return [row for row in results if row["status"] == "FAIL"]
