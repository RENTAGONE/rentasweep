"""Palette and glyphs. No green anywhere: success is cyan, trouble is magenta or orange."""

import sys

MAGENTA = "#FF3B9A"
ORANGE = "#FF5500"
CYAN = "#00E5FF"
TEXT = "#F4F4F5"      # zinc 100
SUBTLE = "#A1A1AA"    # zinc 400
BORDER = "#475569"    # slate 600
DIM = "#64748B"       # slate 500

STYLES = {
    "rs.text": TEXT,
    "rs.subtle": SUBTLE,
    "rs.dim": DIM,
    "rs.border": BORDER,
    "rs.title": "bold " + MAGENTA,
    "rs.accent": "bold " + ORANGE,
    "rs.cyan": "bold " + CYAN,
    "rs.ok": "bold " + CYAN,
    "rs.warn": "bold " + ORANGE,
    "rs.err": "bold " + MAGENTA,
    "rs.sel": "bold " + MAGENTA,
    "rs.code": "bold " + TEXT + " on " + MAGENTA,
}


def make_theme():
    from rich.theme import Theme
    return Theme(STYLES)


class Glyphs:
    """Unicode where the terminal can show it, plain ASCII otherwise."""

    def __init__(self, unicode_ok=True):
        self.unicode_ok = unicode_ok
        self.pointer = "\u276f" if unicode_ok else ">"
        self.dot = "\u25cf" if unicode_ok else "*"
        self.ring = "\u25cb" if unicode_ok else "o"
        self.sep = "\u2502" if unicode_ok else "|"
        self.ellipsis = "\u2026" if unicode_ok else "..."
        self.spinner = "dots" if unicode_ok else "line"
        self.rule = "\u2500" if unicode_ok else "-"


def unicode_supported(stream=None):
    stream = stream or sys.stdout
    enc = (getattr(stream, "encoding", None) or "").lower().replace("-", "")
    return enc.startswith("utf")


# Short labels for the channel column. Keys are the Worker channel names.
CHANNEL_SHORT = {
    "whatsapp": "WA", "messenger": "MS", "viber": "VB", "sms": "SMS", "line": "LN",
    "zalo": "ZL", "email": "EM", "call": "TEL", "instagram": "IG",
}
