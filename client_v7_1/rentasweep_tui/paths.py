"""Path helpers that work in source checkouts and PyInstaller onefile builds.

When frozen, PyInstaller unpacks bundled data (markets, providers, country
packs) under sys._MEIPASS. Every runtime resource lookup goes through
bundle_root() so the same code finds files in both layouts.
"""

import os
import sys


def bundle_root():
    """Return the folder that holds bundled data for this run."""
    return getattr(sys, "_MEIPASS", os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def resource_path(*parts):
    """Join a bundled resource path such as markets or providers."""
    return os.path.join(bundle_root(), *parts)


def user_home_dir():
    """Writable per-user folder for account, config and custom places."""
    override = os.environ.get("RENTASWEEP_HOME")
    if override:
        return os.path.expanduser(override)
    return os.path.join(os.path.expanduser("~"), ".rentasweep")


def user_state_path(*parts):
    """Join a writable per-user state path."""
    return os.path.join(user_home_dir(), *parts)
