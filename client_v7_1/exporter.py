"""Timestamped logs, Node 2 wave briefing, demo briefs and clean client exports."""

import ast
import glob
import io
import json
import os
import re
import shutil
import subprocess
import sys
import time
import tokenize
import zipfile

import models_niches
from storage import add_to_blacklist

LOG_FILE = "engine_log.txt"
WAVE_FILE = "node2_wave.txt"
EXPORT_DIR = "/sdcard/Download/RENTAGONE_Exports"
DESKTOP_EXPORT_DIR = os.path.join(os.path.expanduser("~"), "Downloads", "RENTAGONE_Exports")

CLIENT_SOURCE_FILES = [
    "main.py",
    "config.py",
    "storage.py",
    "models_niches.py",
    "scorer.py",
    "verifier.py",
    "auditor.py",
    "enricher.py",
    "integrations.py",
    "exporter.py",
    "track_c.py",
    "discovery.py",
    "friction.py",
    "fact_sheet.py",
    "teaser.py",
    "offer_engine.py",
    "onboarding.py",
    "diagnostics.py",
    "auth_gatekeeper.py",
    "scroller.py",
    "ddgs.py",
    "requirements.txt",
    "SETUP_GUIDE.md",
    "install_termux.sh",
    "install_mac_linux.sh",
    "install_windows.bat",
    "desktop_app.py",
    "RENTAGONE.bat",
    "RENTAGONE.command",
    "RENTAGONE.desktop",
]

CLIENT_SOURCE_FOLDERS = ("markets", "providers")

CLIENT_EXCLUDED_NAMES = (
    "owner_console.py",
    "tests",
    "saas_backend_templates",
    "country_packs.local.json",
    "custom_places.json",
)

PACK_STUB = {"version": "1.0.0", "mode": "remote_only", "packs": []}

OFFER_ANGLES = {
    "aura-medical-flagship": "Offer a credibility-first clinic site with treatment pages, doctor proof, and one-tap WhatsApp booking.",
    "obsidian-arch-flagship": "Offer a portfolio-led design-build site with project galleries, process proof, and a fitout enquiry form.",
    "statutory-ledger-flagship": "Offer a compliance-first corporate site with service pages, credentials, and a fast enquiry route.",
    "jv-land-portal": "Offer a land and JV pipeline site with project inventory, location proof, and an investor enquiry funnel.",
    "real-estate-jv": "Offer a land and JV pipeline site with project inventory, location proof, and an investor enquiry funnel.",
}


class Logger:
    """Append every event to engine_log.txt, rotate by size, and echo to terminal."""

    def __init__(self, path=LOG_FILE, echo=True, max_bytes=2000000):
        self.path = path
        self.echo = echo
        self.max_bytes = int(max_bytes or 0)

    def rotate(self):
        if self.max_bytes <= 0 or not os.path.exists(self.path):
            return False
        try:
            if os.path.getsize(self.path) < self.max_bytes:
                return False
            os.replace(self.path, self.path + ".1.txt")
            return True
        except OSError:
            return False

    def log(self, message, level="INFO"):
        stamp = time.strftime("%Y-%m-%d %H:%M:%S")
        line = "[" + stamp + "] " + str(level).upper() + " " + str(message)
        self.rotate()
        try:
            folder = os.path.dirname(os.path.abspath(self.path)) or "."
            os.makedirs(folder, exist_ok=True)
            with open(self.path, "a", encoding="utf-8") as fh:
                fh.write(line + "\n")
                fh.flush()
                os.fsync(fh.fileno())
        except OSError:
            pass
        if self.echo:
            print(line)
        return line

    def info(self, message):
        return self.log(message, "INFO")

    def warn(self, message):
        return self.log(message, "WARN")

    def error(self, message):
        return self.log(message, "ERROR")

    def tail(self, lines=40):
        if not os.path.exists(self.path):
            return []
        try:
            with open(self.path, "r", encoding="utf-8") as fh:
                return [line.rstrip("\n") for line in fh.readlines()[-lines:]]
        except OSError:
            return []


def termux_notify(title, content):
    """Show an Android notification through termux-api. No-op off Termux."""
    if not shutil.which("termux-notification"):
        return False
    try:
        subprocess.run(
            [
                "termux-notification",
                "--title",
                str(title)[:120],
                "--content",
                str(content)[:400],
                "--priority",
                "high",
            ],
            timeout=8,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return True
    except (OSError, subprocess.SubprocessError):
        return False


def copy_to_clipboard(text):
    """Copy to the Android clipboard through Termux, with desktop fallbacks."""
    commands = [
        ["termux-clipboard-set"],
        ["xclip", "-selection", "clipboard"],
        ["pbcopy"],
        ["clip"],
    ]
    for command in commands:
        try:
            proc = subprocess.run(
                command,
                input=text,
                text=True,
                timeout=10,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            if proc.returncode == 0:
                return True
        except (OSError, subprocess.SubprocessError):
            continue
    return False


def _phone_digits(value):
    return "".join(ch for ch in str(value or "") if ch.isdigit())


def _angle_for(model_slug):
    return OFFER_ANGLES.get(
        model_slug,
        "Lead with a faster, more credible web presence and a direct WhatsApp next step.",
    )


def build_whatsapp_message(lead):
    """Ready-to-send opener using the lead proof, no dashes, no placeholders."""
    name = str(lead.get("name") or "the clinic")
    model = lead.get("model") or ""
    niche = models_niches.niche_label(model, lead.get("niche")) if lead.get("niche") else "clinic"
    zone = str(lead.get("zone") or "your area")
    proof = str(lead.get("proof") or "your clinic stands out on Maps")
    angle = _angle_for(model)
    lines = [
        "Hello " + name + " team,",
        "I was checking " + niche.lower() + " clinics in " + zone + " and noticed something.",
        proof,
        angle,
        "I can send a free one page mockup made for " + name + " on WhatsApp. Would that be useful?",
        "RENTAGONE",
    ]
    return "\n".join(lines)


def build_followup_message(lead):
    name = str(lead.get("name") or "the clinic")
    return (
        "Hello " + name + " team, just following up on the mockup offer. "
        "If now is not the right time, tell me and I will close the file. "
        "RENTAGONE"
    )


def build_wave_packet(leads, generated=None):
    """Build a clean Node 2 briefing packet with no em or en dashes."""
    stamp = generated or time.strftime("%Y-%m-%d %H:%M")
    lines = []
    lines.append("RENTAGONE NODE 2 - 5 LEAD WAVE")
    lines.append("Generated: " + stamp)
    lines.append("Leads: " + str(len(leads)))
    lines.append("")
    lines.append("HOW TO RUN THIS WAVE")
    lines.append("1. Send each WhatsApp message within 15 minutes of this packet.")
    lines.append("2. Open with the proof line, not a generic introduction.")
    lines.append("3. Ask one short question and stop typing.")
    lines.append("4. Mark the lead PITCHED in the CRM the moment it is sent.")
    lines.append("5. Never message a clinic already marked PITCHED or blacklisted.")
    lines.append("")

    for index, lead in enumerate(leads, start=1):
        model = lead.get("model") or ""
        niche = lead.get("niche") or ""
        model_label = models_niches.model_name(model) if model else "Custom"
        niche_label = models_niches.niche_label(model, niche) if niche else "Custom"
        rating = lead.get("rating") or 0
        reviews = lead.get("reviews") or 0
        lines.append(str(index) + ") " + str(lead.get("name") or "Unknown clinic"))
        lines.append("   Model: " + model_label)
        lines.append("   Niche: " + niche_label)
        lines.append(
            "   Zone: "
            + str(lead.get("zone") or "unknown")
            + " ("
            + str(lead.get("tier") or "unrated")
            + ")"
        )
        lines.append(
            "   Score: "
            + str(lead.get("score") or 0)
            + "/100, Rating "
            + str(rating)
            + " from "
            + str(reviews)
            + " reviews"
        )
        lines.append("   Track: " + str(lead.get("track_note") or lead.get("track") or ""))
        lines.append("   Offer tier: " + str(lead.get("offer_tier") or ""))
        lines.append("   Phone: " + str(lead.get("phone") or "no mobile"))
        lines.append("   WhatsApp: " + str(lead.get("wa_link") or "no link"))
        if lead.get("fb_url"):
            lines.append("   Facebook: " + str(lead["fb_url"]))
        lines.append("   Proof: " + str(lead.get("proof") or "none"))
        lines.append("   Opening angle: " + _angle_for(model))
        draft = build_whatsapp_message(lead).splitlines()
        lines.append("   Draft opener: " + draft[0])
        for part in draft[1:]:
            lines.append("     " + part)
        lines.append("")

    lines.append("AFTER THE WAVE")
    lines.append("- Queue the next 5 only after this wave is marked PITCHED.")
    lines.append("- Replies: update status to REPLIED, then DEMO_SENT, then CLOSED.")
    lines.append("- Any clinic that says no is blacklisted automatically.")
    return "\n".join(lines).rstrip() + "\n"


def sheet_code_template():
    """Copyable Apps Script receiver. Keyed JSON rows, no undefined values."""
    return """function doPost(e) {
  var body = JSON.parse(e.postData.contents);
  var tab = body.tab || "Leads";
  var sheet = SpreadsheetApp.getActiveSpreadsheet();
  var page = sheet.getSheetByName(tab);
  if (!page) { page = sheet.insertSheet(tab); }
  var columns = body.columns || [
    "Name", "Model", "Niche", "Zone", "Tier", "Track", "Offer_Tier",
    "Score", "Rating", "Reviews", "Phone", "WA_Link", "FB_URL",
    "Messenger_Link", "Proof", "Address", "Place_ID", "Status", "Locked_At"
  ];
  if (page.getLastRow() === 0) { page.appendRow(columns); }
  var rows = body.rows || [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    page.appendRow([
      r.name || "", r.model || "", r.niche || "", r.zone || "",
      r.tier || "", r.track || "", r.offer_tier || "", r.score || 0,
      r.rating || 0, r.reviews || 0, r.phone || "", r.wa_link || "",
      r.fb_url || "", r.messenger_link || "", r.proof || "",
      r.address || "", r.place_id || "", r.status || "LOCKED", r.locked_at || ""
    ]);
  }
  return ContentService.createTextOutput(JSON.stringify({"ok": true, "rows": rows.length}))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || "status";
  if (action === "status") {
    return ContentService.createTextOutput(JSON.stringify({"account": {"active": true}}))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return ContentService.createTextOutput(JSON.stringify({"ok": true}))
    .setMimeType(ContentService.MimeType.JSON);
}
"""


def queue_wave(store, count=5, path=WAVE_FILE, clipboard=True, log=None):
    """Pull top unpitched leads, mark QUEUED_WAVE, write and copy the briefing."""
    leads = store.top_wave(count=count)
    if not leads:
        return {"count": 0, "text": "", "clipboard": False, "path": ""}
    keys = [lead["key"] for lead in leads]
    for key in keys:
        store.conn.execute(
            "UPDATE leads SET status = 'QUEUED_WAVE', synced = 0, updated_at = ? WHERE key = ?",
            (time.strftime("%Y-%m-%d %H:%M:%S"), key),
        )
    store.conn.commit()
    text = build_wave_packet(leads)
    folder = os.path.dirname(os.path.abspath(path)) or "."
    os.makedirs(folder, exist_ok=True)
    tmp = os.path.join(folder, ".tmp_" + os.path.basename(path))
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(text)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)
    copied = copy_to_clipboard(text) if clipboard else False
    if log:
        log.log("Wave queued: " + str(len(leads)) + " leads, clipboard " + ("ok" if copied else "unavailable"))
    return {"count": len(leads), "text": text, "clipboard": copied, "path": path, "leads": leads}


def mark_pitched(store, lead_or_key, status="PITCHED", note=None, blacklist_path="blacklist.txt", log=None):
    key = lead_or_key.get("key") if isinstance(lead_or_key, dict) else lead_or_key
    lead = store.update_status(key, status, note=note, blacklist_path=blacklist_path)
    if log:
        log.log("Status " + str(lead.get("name")) + " -> " + status)
    return lead


def blacklist_lead(name, phone, path="blacklist.txt"):
    return add_to_blacklist(name, phone, path=path)


def export_root():
    """Android shared Download folder first, then desktop Downloads."""
    candidates = [EXPORT_DIR, DESKTOP_EXPORT_DIR]
    for candidate in candidates:
        try:
            os.makedirs(candidate, exist_ok=True)
            probe = os.path.join(candidate, ".rentagone_write_probe")
            with open(probe, "w", encoding="utf-8") as fh:
                fh.write("ok")
            os.remove(probe)
            return candidate
        except OSError:
            continue
    fallback = os.path.join(os.getcwd(), "RENTAGONE_Exports")
    os.makedirs(fallback, exist_ok=True)
    return fallback


def demo_brief_dir():
    target = os.path.join(export_root(), "demo_briefs")
    os.makedirs(target, exist_ok=True)
    return target


def _safe_slug(value):
    slug = re.sub(r"[^a-z0-9]+", "_", str(value or "lead").lower()).strip("_")
    return slug[:60] or "lead"


def build_demo_brief(lead):
    pixels = lead.get("ad_pixels") or []
    if isinstance(pixels, str):
        pixels = [item.strip() for item in pixels.split(",") if item.strip()]
    gaps = []
    if lead.get("site_url") and lead.get("ssl_ok") in (0, False):
        gaps.append("HTTP-only, no SSL")
    if lead.get("site_url") and not lead.get("has_booking_widget"):
        gaps.append("No online booking widget")
    if lead.get("site_url") and not lead.get("has_whatsapp_widget"):
        gaps.append("No WhatsApp button")
    if lead.get("missing_ai_schema") in (1, True):
        gaps.append("Missing LocalBusiness or MedicalClinic schema")
    if lead.get("site_url") and str(lead.get("conversion_path") or "none") == "none":
        gaps.append("No form, booking, call or WhatsApp conversion path")
    if not lead.get("site_url"):
        gaps.append("No website at all")
    if lead.get("off_maps") or lead.get("track") == "Track C":
        gaps.append("No Google Maps listing while social traction is active")
    if lead.get("email_found"):
        gaps.append("Public email discovered")
    lines = [
        "# Demo brief: " + str(lead.get("name") or "Lead"),
        "",
        "## Verified business facts",
        "",
        "- Name: " + str(lead.get("name") or ""),
        "- District: " + str(lead.get("zone") or ""),
        "- Rating: " + str(lead.get("rating") or 0) + " from " + str(lead.get("reviews") or 0) + " reviews",
        "- Phone: " + str(lead.get("phone") or ""),
        "- Address: " + str(lead.get("address") or ""),
        "- Website: " + str(lead.get("site_url") or "none"),
        "- CMS: " + str(lead.get("cms_platform") or "unknown"),
        "- Site health: " + str(lead.get("site_health_score") or 0) + "/100",
        "- Social: " + str(lead.get("instagram_url") or lead.get("fb_url") or "none"),
        "- Social traction: " + str(lead.get("followers") or 0) + " followers, " + str(lead.get("views") or 0) + " views",
        "- Local Alpha: " + str(lead.get("local_alpha") or "not calculated"),
        "- Recommended offer: " + str(lead.get("recommended_offer") or "Conversion sprint"),
        "- Ad pixels: " + ("none" if not pixels else ", ".join(str(item) for item in pixels)),
        "- Friction score: " + str(lead.get("friction_score") or 0) + "/100",
        "- Capability tier: " + str(lead.get("capability_tier") or "Standard Practice"),
        "- Verified defects: " + str(lead.get("leak_summary") or "not audited"),
        "",
        "## Conversion gaps",
        "",
    ]
    lines.extend(["- " + gap for gap in gaps] or ["- No major gap detected"])
    lines.extend(
        [
            "",
            "## Sales angle",
            "",
            str(lead.get("sales_hook") or "Lead with a faster booking path."),
            "",
            "## Demo build direction",
            "",
            "- Hero with clinic name, district and rating proof.",
            "- One-tap WhatsApp and booking actions above the fold.",
            "- Mobile-first treatment cards and doctor credibility.",
            "- LocalBusiness and MedicalClinic JSON-LD for AI answer engines.",
            "- Meta, Google and TikTok pixel hooks ready for the owner to fill.",
            "",
            "Generated by RentaSweep by RENTAGONE v1.0.0",
        ]
    )
    return "\n".join(lines) + "\n"


def export_demo_brief(lead):
    filename = "demo_brief_" + _safe_slug(lead.get("name")) + ".md"
    path = os.path.join(demo_brief_dir(), filename)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(build_demo_brief(lead))
        fh.flush()
        os.fsync(fh.fileno())
    return path


def build_audit_report(lead):
    """Dark-mode, mobile-first HTML leak report card for one lead."""
    import html as html_lib

    score = int(lead.get("site_health_score") or 0)
    score_color = "#25d07a" if score >= 80 else "#f3bf4d" if score >= 50 else "#ff5d6c"
    name = html_lib.escape(str(lead.get("name") or "Lead"))
    zone = html_lib.escape(str(lead.get("zone") or ""))
    leak = html_lib.escape(str(lead.get("friction_text") or "not audited"))
    friction_detail = html_lib.escape(str(lead.get("leak_summary") or ""))
    offer = html_lib.escape(str(lead.get("recommended_offer") or "Conversion sprint"))
    alpha = lead.get("local_alpha") or ""
    if isinstance(alpha, dict):
        alpha = str(alpha.get("name") or "") + " with " + str(alpha.get("reviews") or 0) + " reviews"
    alpha = html_lib.escape(str(alpha or "No healthy competitor found"))
    checks = [
        ("SSL", lead.get("ssl_ok")),
        ("Mobile viewport", lead.get("mobile_ready")),
        ("Booking path", bool(lead.get("has_booking_widget") or "booking" in str(lead.get("conversion_path") or ""))),
        ("WhatsApp path", lead.get("has_whatsapp_widget")),
        ("AI schema", not bool(lead.get("missing_ai_schema"))),
        ("Local Alpha edge", bool(alpha and alpha != "No healthy competitor found")),
    ]
    badge_rows = "".join(
        '<div class="check"><span class="' + ("pass" if value else "fail") + '">' + ("PASS" if value else "FAIL") + '</span><span>' + html_lib.escape(label) + '</span></div>'
        for label, value in checks
    )
    defects = lead.get("defects") or []
    if isinstance(defects, str):
        defects = [item.strip() for item in defects.split(",") if item.strip()]
    defect_rows = "".join("<li>" + html_lib.escape(str(item).replace("_", " ")) + "</li>" for item in defects) or "<li>No critical defect</li>"
    return """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Audit: NAME</title><style>
body{margin:0;background:#0b1020;color:#eaf0ff;font-family:system-ui,-apple-system,Segoe UI,sans-serif;line-height:1.45}
.wrap{max-width:760px;margin:0 auto;padding:28px 18px 60px}
.kicker{color:#7dd3fc;font-size:12px;letter-spacing:.14em;text-transform:uppercase}
h1{font-size:30px;margin:8px 0 4px}h2{font-size:17px;margin:26px 0 10px;color:#9fb0d0}
.hero{background:#141b30;border:1px solid #26304a;border-radius:18px;padding:22px;margin-top:18px}
.score{font-size:54px;font-weight:800;color:SCORE_COLOR;line-height:1}.score small{font-size:14px;color:#9fb0d0}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px}
.check{display:flex;gap:8px;align-items:center;background:#10172a;border-radius:10px;padding:9px 11px;font-size:13px}
.pass,.fail{font-size:10px;font-weight:800;padding:3px 6px;border-radius:5px}.pass{background:#123d2a;color:#6ef2a4}.fail{background:#431a22;color:#ff9aaa}
.metric{background:#141b30;border-left:4px solid SCORE_COLOR;border-radius:8px;padding:12px 14px;margin:12px 0}
.leak{font-size:25px;font-weight:750}.muted{color:#8ea0c0;font-size:13px}ul{padding-left:20px}
.footer{margin-top:30px;color:#6d7c98;font-size:12px}.brand{color:#7dd3fc;font-weight:700}
@media(max-width:520px){.grid{grid-template-columns:1fr}h1{font-size:24px}}
</style></head><body><div class="wrap">
<div class="kicker">RentaSweep by RENTAGONE | conversion audit</div>
<h1>NAME</h1><div class="muted">ZONE | verified prospect</div>
<div class="hero"><div class="score">SCORE<small>/100 site health</small></div>
<div class="grid">BADGES</div></div>
<div class="metric"><div class="muted">Estimated monthly revenue leak</div><div class="leak">LEAK</div></div>
<h2>What is failing</h2><ul>DEFECTS</ul>
<h2>Local Alpha comparison</h2><p>ALPHA</p>
<h2>Recommended agency deliverable</h2><p>OFFER</p>
<div class="footer">Prepared by <span class="brand">RentaSweep by RENTAGONE</span>. Figures are estimates based on public reviews, district opportunity and detected conversion gaps.</div>
</div></body></html>""".replace("NAME", name).replace("ZONE", zone).replace("SCORE_COLOR", score_color).replace("SCORE", str(score)).replace("BADGES", badge_rows).replace("LEAK", leak).replace("DEFECTS", defect_rows).replace("ALPHA", alpha).replace("OFFER", offer)


def export_audit_report(lead):
    path = os.path.join(export_root(), "audit_" + _safe_slug(lead.get("name")) + ".html")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(build_audit_report(lead))
        fh.flush()
        os.fsync(fh.fileno())
    return path


XLSX_COLUMNS = [
    "Name", "Track", "Zone", "Phone", "Score", "Status", "Followers", "Views",
    "Site Health", "Revenue Leak", "Local Alpha", "Recommended Offer", "Sales Hook",
]


def _xml(value):
    import html as html_lib

    return html_lib.escape(str(value if value is not None else ""), quote=True)


def _col(index):
    letters = ""
    index = int(index)
    while index:
        index, remainder = divmod(index - 1, 26)
        letters = chr(65 + remainder) + letters
    return letters


def export_xlsx(leads, path):
    """Write a native XLSX with no third-party dependency."""
    rows = [XLSX_COLUMNS]
    for lead in leads or []:
        rows.append([
            lead.get("name") or "", lead.get("track") or "", lead.get("zone") or "",
            lead.get("phone") or "", lead.get("score") or 0, lead.get("status") or "",
            lead.get("followers") or 0, lead.get("views") or 0,
            lead.get("site_health_score") or 0,
            str(lead.get("friction_score") or 0) + "/100",
            json.dumps(lead.get("local_alpha"), ensure_ascii=False) if isinstance(lead.get("local_alpha"), dict) else (lead.get("local_alpha") or ""),
            lead.get("recommended_offer") or "", lead.get("sales_hook") or "",
        ])
    sheet_rows = []
    for r_index, row in enumerate(rows, start=1):
        cells = []
        for c_index, value in enumerate(row, start=1):
            ref = _col(c_index) + str(r_index)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                cells.append('<c r="' + ref + '"><v>' + str(value) + '</v></c>')
            else:
                cells.append('<c r="' + ref + '" t="inlineStr"><is><t>' + _xml(value) + '</t></is></c>')
        sheet_rows.append('<row r="' + str(r_index) + '">' + "".join(cells) + '</row>')
    sheet = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
             '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
             + "".join(sheet_rows) + '</sheetData></worksheet>')
    content_types = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                     '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                     '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                     '<Default Extension="xml" ContentType="application/xml"/>'
                     '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                     '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
                     '</Types>')
    root_rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                 '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                 '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
                 '</Relationships>')
    workbook = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                '<sheets><sheet name="RentaSweep Leads" sheetId="1" r:id="rId1"/></sheets></workbook>')
    workbook_rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                     '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                     '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
                     '</Relationships>')
    os.makedirs(os.path.dirname(os.path.abspath(path)) or ".", exist_ok=True)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", content_types)
        archive.writestr("_rels/.rels", root_rels)
        archive.writestr("xl/workbook.xml", workbook)
        archive.writestr("xl/_rels/workbook.xml.rels", workbook_rels)
        archive.writestr("xl/worksheets/sheet1.xml", sheet)
    return path


class _DocstringStripper(ast.NodeTransformer):
    def _strip(self, node):
        body = getattr(node, "body", None)
        if body and isinstance(body[0], ast.Expr) and isinstance(getattr(body[0], "value", None), ast.Constant):
            if isinstance(body[0].value.value, str):
                node.body = body[1:]
                if not node.body:
                    node.body = [ast.Pass()]
        return node

    def visit_Module(self, node):
        self.generic_visit(node)
        return self._strip(node)

    def visit_FunctionDef(self, node):
        self.generic_visit(node)
        return self._strip(node)

    def visit_AsyncFunctionDef(self, node):
        self.generic_visit(node)
        return self._strip(node)

    def visit_ClassDef(self, node):
        self.generic_visit(node)
        return self._strip(node)


def strip_comments_and_docstrings(source):
    """AST plus tokenize cleaner for every Python file shipped to buyers."""
    text = str(source or "")
    try:
        list(tokenize.generate_tokens(io.StringIO(text).readline))
    except (tokenize.TokenError, IndentationError):
        pass
    try:
        tree = ast.parse(text)
    except SyntaxError:
        lines = []
        for line in text.splitlines():
            stripped = line.lstrip()
            if stripped.startswith("#"):
                continue
            lines.append(line)
        return "\n".join(lines).strip() + "\n"
    tree = _DocstringStripper().visit(tree)
    ast.fix_missing_locations(tree)
    cleaned = ast.unparse(tree).strip() + "\n"
    if cleaned.count("\n") < 2 and len(text) > 200:
        return text
    return cleaned


def _write_zip_text(archive, arcname, text):
    info = zipfile.ZipInfo(arcname)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o644 << 16
    archive.writestr(info, text)


def _write_clean_python(archive, path, arcname):
    with open(path, "r", encoding="utf-8") as fh:
        source = fh.read()
    _write_zip_text(archive, arcname, strip_comments_and_docstrings(source))


def export_client_zip(dest=None):
    """Build a zero-IP client zip: no owner code, tests, templates or coordinates."""
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    if not dest:
        dest = os.path.join(export_root(), "rentasweep_client_v7.zip")
    if not os.path.isabs(dest):
        dest = os.path.join(base, dest)
    os.makedirs(os.path.dirname(os.path.abspath(dest)) or ".", exist_ok=True)
    included = []
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as archive:
        for name in CLIENT_SOURCE_FILES:
            path = os.path.join(base, name)
            if name == "SETUP_GUIDE.md":
                buyer_guide = os.path.join(base, "SETUP_GUIDE_CLIENT.md")
                if os.path.isfile(buyer_guide):
                    path = buyer_guide
            if not os.path.isfile(path):
                continue
            if name.endswith(".py"):
                _write_clean_python(archive, path, name)
            else:
                with open(path, "r", encoding="utf-8") as fh:
                    _write_zip_text(archive, name, fh.read())
            included.append(name)
        _write_zip_text(
            archive,
            "markets/country_packs.json",
            json.dumps(PACK_STUB, indent=2) + "\n",
        )
        included.append("markets/country_packs.json")
        for folder in CLIENT_SOURCE_FOLDERS:
            root_dir = os.path.join(base, folder)
            if not os.path.isdir(root_dir):
                continue
            for root, dirs, files in os.walk(root_dir):
                dirs[:] = [item for item in dirs if item != "__pycache__"]
                for filename in sorted(files):
                    if filename == "country_packs.json" or filename in CLIENT_EXCLUDED_NAMES:
                        continue
                    if filename in ("dhaka_bd.py", "manila_ph.py") or not filename.endswith(".py"):
                        continue
                    path = os.path.join(root, filename)
                    arcname = os.path.relpath(path, base).replace(os.sep, "/")
                    _write_clean_python(archive, path, arcname)
                    included.append(arcname)
    return dest


def export_to_download(store, base_dir=".", dest=None, log=None):
    """Copy CSV snapshots, engine_log.txt and node2_wave.txt to the Download folder."""
    copied = []
    target = dest or export_root()
    try:
        os.makedirs(target, exist_ok=True)
    except OSError:
        target = os.path.join(base_dir, "RENTAGONE_Exports")
        os.makedirs(target, exist_ok=True)

    for pattern in ("*.csv",):
        for path in sorted(glob.glob(os.path.join(base_dir, pattern))):
            if os.path.isfile(path):
                shutil.copy2(path, os.path.join(target, os.path.basename(path)))
                copied.append(os.path.basename(path))

    for name in (LOG_FILE, LOG_FILE + ".1.txt", WAVE_FILE):
        path = os.path.join(base_dir, name)
        if os.path.exists(path):
            shutil.copy2(path, os.path.join(target, name))
            copied.append(name)

    leads = store.all_leads(limit=5000)
    snapshot = os.path.join(target, "rentasweep_leads_v7.json")
    store.export_json(leads, snapshot)
    copied.append("rentasweep_leads_v7.json")
    workbook = os.path.join(target, "rentasweep_leads_v7.xlsx")
    export_xlsx(leads, workbook)
    copied.append("rentasweep_leads_v7.xlsx")

    if log:
        log.log("Exported " + str(len(copied)) + " files to " + target)
    return {"dest": target, "files": copied}
