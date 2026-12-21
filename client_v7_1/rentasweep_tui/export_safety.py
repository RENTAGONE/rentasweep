"""Spreadsheet export safety shared by the supported CLI export path.

Cells that a spreadsheet could read as a formula get an apostrophe prefix.
Phone numbers that start with + and look like phone numbers stay unchanged.
"""

import json


def _is_phone_like(text):
    if len(text) < 7 or len(text) > 32 or not text.startswith("+"):
        return False
    allowed = set("0123456789() .-+")
    if any(ch not in allowed for ch in text):
        return False
    digits = [ch for ch in text if ch.isdigit()]
    return 6 <= len(digits) <= 20


def safe_export_text(value):
    """Return a string safe for CSV/XLSX cells, preserving phone numbers."""
    if value is None:
        return ""
    text = str(value)
    if not text:
        return text
    if isinstance(value, (dict, list)):
        text = json.dumps(value, ensure_ascii=False)
    first = text[0]
    if first in "=-@\t\r":
        return "'" + text
    if first == "+" and not _is_phone_like(text):
        return "'" + text
    return text


def safe_export_value(value):
    """Sanitize text cells only so booleans and numbers keep their type."""
    if isinstance(value, bool) or isinstance(value, (int, float)):
        return value
    if value is None:
        return ""
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False)
    return safe_export_text(value)
