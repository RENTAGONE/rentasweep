#!/usr/bin/env python3
"""Launch checks for the shipping surfaces.

Run: python3 tools/check_launch.py
Checks the support email, legacy address removal, CLI zero-config onboarding,
per-device signing secrets and the dash ban in source and built public files.
"""

import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SUPPORT = "rentasweep.app@gmail.com"
LEGACY = "support@rentasweep.com"
errors = []


def read(rel):
    path = os.path.join(ROOT, rel)
    try:
        return open(path, encoding="utf-8", errors="ignore").read()
    except OSError:
        return ""


def need(rel, needle, label):
    if needle not in read(rel):
        errors.append("%s: missing %r in %s" % (label, needle, rel))


def forbid(rel, needle, label):
    if needle in read(rel):
        errors.append("%s: forbidden %r in %s" % (label, needle, rel))


# 1. Support email is the Gmail address on every public and runtime surface.
need("cloudflare_app/src/worker.js", SUPPORT, "support email")
need("cloudflare_app/wrangler.toml", SUPPORT, "support email")
need("cloudflare_app/wrangler.staging.toml", SUPPORT, "support email")
need("frontend/src/features/site/content.ts", SUPPORT, "support email")
need("cloudflare_app/public/404.html", SUPPORT, "support email")
need("cloudflare_app/public/offline.html", SUPPORT, "support email")
for rel in ("cloudflare_app/src/html_assets.js", "cloudflare_app/public/index.html"):
    if os.path.exists(os.path.join(ROOT, rel)) and LEGACY in read(rel):
        errors.append("legacy support email in %s" % rel)

# 2. The old support address is gone from source, public files, CLI and tests.
for base in ("cloudflare_app/src", "cloudflare_app/public", "frontend/src",
             "client_v7_1", "tests", "tools", "docs"):
    for dirpath, dirnames, files in os.walk(os.path.join(ROOT, base)):
        dirnames[:] = [d for d in dirnames if d not in ("node_modules", ".git", "dist", "venv", "__pycache__")]
        for name in files:
            if not name.endswith((".js", ".mjs", ".ts", ".tsx", ".html", ".css", ".py", ".md", ".toml", ".json", ".sh", ".ps1")):
                continue
            path = os.path.join(dirpath, name)
            if os.path.abspath(path) == os.path.abspath(__file__):
                continue
            text = open(path, encoding="utf-8", errors="ignore").read()
            if LEGACY in text and base != "tests" and os.path.basename(path) != "check_launch.py":
                errors.append("legacy support address in %s" % os.path.relpath(path, ROOT))
            if "\u2014" in text or "\u2013" in text:
                errors.append("em/en dash in %s" % os.path.relpath(path, ROOT))

# 3. CLI zero-config onboarding.
settings_py = read("client_v7_1/rentasweep_tui/settings.py")
if 'DEFAULT_API_URL = "https://rentasweep.re-edge.workers.dev"' not in settings_py:
    errors.append("CLI default API URL is missing in settings.py")
cli_py = read("client_v7_1/rentasweep_tui/cli.py")
for needle in ("No API URL", 'ask("API URL"', "HMAC secret", "RENTASWEEP_HMAC_SECRET", "Set RENTASWEEP_HMAC_SECRET"):
    if needle in cli_py:
        errors.append("CLI still mentions %r in cli.py" % needle)
if "settings.account_secret(app.account)" not in cli_py:
    errors.append("CLI does not read the paired device secret from the account file")
if "device_secret" not in read("client_v7_1/rentasweep_tui/session.py"):
    errors.append("CLI pairing does not accept device_secret")

# 4. Worker per-device secret and admin lockout fixes.
worker = read("cloudflare_app/src/worker.js")
for needle in ("device_secret", "signingSecretFor", "admin_vault_lock:"):
    if needle not in worker:
        errors.append("worker.js missing %r" % needle)
if "epoch === (adminVaultEpochs.get(id) || 0)" in worker:
    errors.append("worker.js still uses the per-isolate admin epoch check")

# 5. Web pairing and install docs do not tell users to set a shared HMAC secret.
for rel in ("frontend/src/features/site/SiteApp.tsx", "frontend/src/features/site/Cli.tsx",
            "frontend/src/features/site/Auth.tsx", "frontend/src/features/site/content.ts"):
    text = read(rel)
    for needle in ("RENTASWEEP_HMAC_SECRET", "--hmac-secret", "HMAC_SECRET", "HMAC secret"):
        if needle in text:
            errors.append("HMAC instruction %r still in %s" % (needle, rel))
if "rentasweep pair" not in read("frontend/src/features/site/Auth.tsx"):
    errors.append("device page does not show the rentasweep pair command")
if "Default server:" not in read("frontend/src/features/site/Auth.tsx"):
    errors.append("device page does not show the default server URL note")

# 6. Built HTML assets match the current source when they exist.
assets_dir = os.path.join(ROOT, "cloudflare_app/public/assets")
if os.path.isdir(assets_dir):
    for name in os.listdir(assets_dir):
        if name.endswith((".js", ".css")):
            text = open(os.path.join(assets_dir, name), encoding="utf-8", errors="ignore").read()
            if LEGACY in text:
                errors.append("legacy support address in built asset %s" % name)
            for needle in ("RENTASWEEP_HMAC_SECRET", "check the HMAC secret", "HMAC secret that came"):
                if needle in text:
                    errors.append("old HMAC instruction %r in built asset %s" % (needle, name))

print("Launch checks: %d problem(s)" % len(errors))
for item in errors:
    print(" - " + item)
sys.exit(1 if errors else 0)
