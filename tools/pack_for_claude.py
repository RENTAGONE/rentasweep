"""Package only the Cloudflare app for the frontend handoff.

Zips cloudflare_app/ into rentasweep-cloud-only.zip at the project root. It
skips node_modules directories, SQLite databases and their journals, and any
file larger than 150 KB, so the archive stays small enough to paste into a chat
or attach to a review.

Usage:
    python3 tools/pack_for_claude.py
"""

import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, "cloudflare_app")
OUTPUT = os.path.join(ROOT, "rentasweep-cloud-only.zip")
MAX_FILE_BYTES = 150 * 1024
SKIP_DIRS = {"node_modules", ".git", "__pycache__"}
SKIP_SUFFIXES = (".sqlite", ".sqlite3", ".db", ".db-journal", ".sqlite-wal", ".sqlite-shm")


def should_skip_dir(name):
    return name in SKIP_DIRS


def should_skip_file(path, name):
    if name in (".DS_Store",):
        return True
    if name.lower().endswith(SKIP_SUFFIXES):
        return True
    try:
        size = os.path.getsize(path)
    except OSError:
        return True
    return size > MAX_FILE_BYTES


def main():
    if not os.path.isdir(SOURCE):
        print("missing source directory: " + SOURCE)
        return 1
    packed = 0
    skipped = 0
    with zipfile.ZipFile(OUTPUT, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for folder, dirs, files in os.walk(SOURCE):
            dirs[:] = [d for d in dirs if not should_skip_dir(d)]
            for name in files:
                path = os.path.join(folder, name)
                if should_skip_file(path, name):
                    skipped += 1
                    continue
                arcname = os.path.join("cloudflare_app", os.path.relpath(path, SOURCE))
                archive.write(path, arcname)
                packed += 1
    size = os.path.getsize(OUTPUT)
    print("Wrote " + OUTPUT)
    print("Files packed: " + str(packed))
    print("Files skipped: " + str(skipped))
    print("Archive bytes: " + str(size))
    return 0


if __name__ == "__main__":
    sys.exit(main())
