"""Regenerate cloudflare_app/src/html_assets.js and installer_assets.js.

Run from the repository root after editing public HTML or the installers.
"""
import json
import os

PUB = os.path.join("cloudflare_app", "public")
SRC = os.path.join("cloudflare_app", "src")
PAGES = {
    "/login": "login.html", "/signup": "signup.html", "/verify": "verify.html",
    "/logout": "logout.html", "/device": "device.html", "/workspace": "workspace.html",
    "/hq": "hq.html", "/docs": "docs.html", "/changelog": "changelog.html",
    "/status": "status.html", "/privacy": "privacy.html", "/terms": "terms.html",
    "/404": "404.html", "/500": "500.html", "/offline": "offline.html",
}
NAMED = [("index.html", "indexHtml"), ("workspace.html", "workspaceHtml"),
         ("hq.html", "hqHtml"), ("404.html", "notFoundHtml")]
STATIC = {
    "/ui.js": ("ui.js", "text/javascript; charset=utf-8"),
    "/lists.js": ("lists.js", "text/javascript; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/sw.js": ("sw.js", "text/javascript; charset=utf-8"),
    "/manifest.json": ("manifest.json", "application/manifest+json; charset=utf-8"),
    "/icon.svg": ("icon.svg", "image/svg+xml"),
    "/logo.svg": ("logo.svg", "image/svg+xml"),
    "/logo-lockup.svg": ("logo-lockup.svg", "image/svg+xml"),
    "/og-card.svg": ("og-card.svg", "image/svg+xml"),
    "/og-card.png": ("og-card.png", "image/png"),
    "/icon-192.png": ("icon-192.png", "image/png"),
    "/icon-512.png": ("icon-512.png", "image/png"),
    "/logo.png": ("logo.png", "image/png"),
}
BINARY = {".png"}
BASE = "https://github.com/RENTAGONE/rentasweep-releases/releases/latest/download"


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def main():
    lines = ["// Generated from cloudflare_app/public/*.html. Do not edit by hand; run tools/build_html_assets.py."]
    for filename, var in NAMED:
        lines.append("export const %s = %s;" % (var, json.dumps(read(os.path.join(PUB, filename)), ensure_ascii=False)))
    lines.append("export const pageHtml = {")
    for path, filename in PAGES.items():
        lines.append("  %s: %s," % (json.dumps(path), json.dumps(read(os.path.join(PUB, filename)), ensure_ascii=False)))
    lines.append("};")
    lines.append("export const staticAssets = {")
    for path, (filename, ctype) in STATIC.items():
        full = os.path.join(PUB, filename)
        if os.path.splitext(filename)[1] in BINARY:
            import base64
            with open(full, "rb") as handle:
                encoded = base64.b64encode(handle.read()).decode("ascii")
            lines.append("  %s: { type: %s, encoding: \"base64\", body: %s }," % (
                json.dumps(path), json.dumps(ctype), json.dumps(encoded)))
        else:
            lines.append("  %s: { type: %s, body: %s }," % (
                json.dumps(path), json.dumps(ctype), json.dumps(read(full), ensure_ascii=False)))
    lines.append("};")
    with open(os.path.join(SRC, "html_assets.js"), "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")
    sh = read("install.sh").replace(BASE, "__DOWNLOAD_BASE__")
    ps = read("install.ps1").replace(BASE, "__DOWNLOAD_BASE__")
    with open(os.path.join(SRC, "installer_assets.js"), "w", encoding="utf-8") as handle:
        handle.write("// Generated from install.sh and install.ps1. Do not edit by hand; run tools/build_html_assets.py.\n")
        handle.write("export const installerSh = %s;\n" % json.dumps(sh, ensure_ascii=False))
        handle.write("export const installerPs1 = %s;\n" % json.dumps(ps, ensure_ascii=False))


if __name__ == "__main__":
    main()
