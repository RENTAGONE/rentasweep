"""One-box smart paste detection for setup and onboarding."""

import re
from urllib.parse import urlparse

import config as app_config

URL_RE = re.compile(r"https?://[^\s,]+", re.IGNORECASE)
GEMINI_RE = re.compile(r"\bAIza[0-9A-Za-z_-]{20,}\b")
GROQ_RE = re.compile(r"\bgsk_[0-9A-Za-z]{20,}\b")
SERPER_RE = re.compile(r"\b[0-9a-f]{40}\b", re.IGNORECASE)
SERPAPI_RE = re.compile(r"\b[0-9a-f]{60,64}\b", re.IGNORECASE)
SHEET_RE = re.compile(r"docs\.google\.com/spreadsheets/d/([a-zA-Z0-9_-]+)", re.IGNORECASE)
SCRIPT_RE = re.compile(r"script\.google\.com/macros/s/[^/]+/exec", re.IGNORECASE)
DISCORD_RE = re.compile(r"(?:discord|discordapp)\.com/api/webhooks/", re.IGNORECASE)
CRM_RE = re.compile(r"(?:make\.com|n8n\.cloud|zapier\.com|airtable\.com|hook\.|webhook)", re.IGNORECASE)


def detect(paste):
    """Detect one or more setup values from a single pasted block."""
    text = str(paste or "").strip()
    found = {
        "target_sheet_url": "",
        "sheet_webhook": "",
        "discord_webhook": "",
        "crm_webhook": "",
        "gemini_key": "",
        "groq_key": "",
        "serper_keys": [],
        "serpapi_keys": [],
        "urls": [],
    }
    if not text:
        return found
    for match in SHEET_RE.finditer(text):
        found["target_sheet_url"] = "https://docs.google.com/spreadsheets/d/" + match.group(1)
    for match in SCRIPT_RE.finditer(text):
        found["sheet_webhook"] = "https://" + match.group(0).split("://", 1)[-1]
    for match in DISCORD_RE.finditer(text):
        url = next((item for item in URL_RE.findall(text) if match.group(0).split("://")[-1] in item), "")
        if url:
            found["discord_webhook"] = url
    for url in URL_RE.findall(text):
        low = url.lower()
        if "script.google.com/macros" in low:
            found["sheet_webhook"] = url
        elif detect_discord(url):
            found["discord_webhook"] = url
        elif CRM_RE.search(low) and "google.com" not in low:
            found["crm_webhook"] = url
        elif SHEET_RE.search(url):
            match = SHEET_RE.search(url)
            found["target_sheet_url"] = "https://docs.google.com/spreadsheets/d/" + match.group(1)
        found["urls"].append(url)
    gemini = GEMINI_RE.search(text)
    if gemini:
        found["gemini_key"] = gemini.group(0)
    groq = GROQ_RE.search(text)
    if groq:
        found["groq_key"] = groq.group(0)
    for token in re.split(r"[\s,]+", text):
        token = token.strip()
        if not token or "/" in token or token in found["urls"]:
            continue
        if SERPER_RE.fullmatch(token) and token not in found["serper_keys"]:
            found["serper_keys"].append(token)
        elif SERPAPI_RE.fullmatch(token) and token not in found["serpapi_keys"]:
            found["serpapi_keys"].append(token)
    if not found["serper_keys"] and not found["serpapi_keys"]:
        for token in re.split(r"[\s,]+", text):
            kind = app_config.classify_key(token)
            if kind == "serper" and token not in found["serper_keys"]:
                found["serper_keys"].append(token)
            elif kind == "serpapi" and token not in found["serpapi_keys"]:
                found["serpapi_keys"].append(token)
    return found


def detect_discord(url):
    text = str(url or "")
    return bool(DISCORD_RE.search(text))


def apply(found, config):
    """Merge detected values into the live config and return a summary."""
    changed = []
    if found.get("target_sheet_url") and found["target_sheet_url"] != config.get("target_sheet_url"):
        config["target_sheet_url"] = found["target_sheet_url"]
        config["sheet_enabled"] = True
        changed.append("Sheet URL")
    if found.get("sheet_webhook"):
        config["sheet_webhook"] = found["sheet_webhook"]
        config["sheet_enabled"] = True
        changed.append("Apps Script relay")
    if found.get("discord_webhook"):
        config["discord_webhook"] = found["discord_webhook"]
        config["discord_enabled"] = True
        changed.append("Discord webhook")
    if found.get("crm_webhook"):
        config["crm_webhook"] = found["crm_webhook"]
        changed.append("CRM webhook")
    if found.get("gemini_key"):
        config["gemini_key"] = found["gemini_key"]
        changed.append("Gemini BYOK")
    if found.get("groq_key"):
        config["groq_key"] = found["groq_key"]
        changed.append("Groq BYOK")
    for key in found.get("serper_keys") or []:
        keys = list(config.get("serper_keys") or [])
        if key not in keys:
            keys.append(key)
            config["serper_keys"] = keys
            changed.append("Serper key")
    for key in found.get("serpapi_keys") or []:
        keys = list(config.get("serpapi_keys") or [])
        if key not in keys:
            keys.append(key)
            config["serpapi_keys"] = keys
            changed.append("SerpApi key")
    if changed and (config.get("serper_keys") or config.get("serpapi_keys")):
        config["mode"] = "hybrid"
    config.save()
    return sorted(set(changed))


def parse_destination(url):
    parsed = urlparse(str(url or "").strip())
    return parsed.netloc.lower()
