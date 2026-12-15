"""Layout profile detection: desktop versus Termux / Android."""

from dataclasses import dataclass

COMPACT_WIDTH = 38
DESKTOP_MAX_WIDTH = 120
WIDE_TABLE_COLS = 84


@dataclass(frozen=True)
class Profile:
    name: str            # "desktop" or "termux"
    compact: bool
    width: int           # render width cap
    wide_table: bool     # enough room for the 6 column scan table and 4 across telemetry
    reason: str


def detect_profile(env, platform, cols, force=None):
    """Pick a layout.

    force is None, "compact" or "wide" (the --compact and --wide flags).
    Termux or fewer than 65 columns gives the compact profile. Windows, macOS and Linux
    with at least 84 columns give the desktop profile. Linux between 65 and 83 columns
    is treated as compact so nothing wraps.
    """
    cols = max(20, int(cols or 80))
    if force == "compact":
        return _compact(cols, "flag --compact")
    if force == "wide":
        return _desktop(cols, "flag --wide")
    if env.get("TERMUX_VERSION"):
        return _compact(cols, "TERMUX_VERSION is set")
    if cols < 65:
        return _compact(cols, "terminal under 65 columns")
    if platform in ("win32", "darwin") or str(platform).startswith("cygwin"):
        return _desktop(cols, "platform " + str(platform))
    if str(platform).startswith("linux") and cols >= WIDE_TABLE_COLS:
        return _desktop(cols, "linux with %d columns" % cols)
    return _compact(cols, "narrow linux terminal")


def _compact(cols, reason):
    return Profile("termux", True, min(COMPACT_WIDTH, max(20, cols - 1)), False, reason)


def _desktop(cols, reason):
    width = min(DESKTOP_MAX_WIDTH, cols)
    return Profile("desktop", False, width, width >= WIDE_TABLE_COLS, reason)
