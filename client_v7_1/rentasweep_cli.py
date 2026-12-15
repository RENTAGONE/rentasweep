#!/usr/bin/env python3
"""Launcher: python rentasweep_cli.py [command] [flags]"""

import os
import sys

sys.path.insert(0, getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from rentasweep_tui.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
