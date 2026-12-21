#!/usr/bin/env python3
"""Build the RentaSweep CLI source release bundle and verify it runs.

Usage:
  python3 tools/package_cli.py --out dist/rentasweep-client.tar.gz --verify

The archive contains only client_v7_1 runtime files at the same paths the
installers expect (client_v7_1/rentasweep_cli.py). Tests and caches are left out.
"""

import argparse
import hashlib
import os
import stat
import subprocess
import sys
import tarfile
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLIENT = os.path.join(ROOT, "client_v7_1")
SKIP_DIRS = {"__pycache__", "tests", ".pytest_cache", ".mypy_cache"}


def collect_files():
    files = []
    for folder, dirs, names in os.walk(CLIENT):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not d.startswith("."))
        for name in sorted(names):
            if name.endswith((".pyc", ".pyo", ".sqlite", ".db", ".log")):
                continue
            full = os.path.join(folder, name)
            if os.path.isfile(full):
                files.append(full)
    return files


def build(out_path):
    out_path = os.path.abspath(out_path)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    files = collect_files()
    with tarfile.open(out_path, "w:gz") as archive:
        for full in files:
            rel = os.path.relpath(full, ROOT).replace(os.sep, "/")
            info = archive.gettarinfo(full, arcname=rel)
            info.uid = 0
            info.gid = 0
            info.uname = ""
            info.gname = ""
            mode = 0o755 if rel.endswith(("rentasweep_cli.py", "install.sh")) else 0o644
            info.mode = mode
            with open(full, "rb") as handle:
                archive.addfile(info, handle)
    digest = hashlib.sha256(open(out_path, "rb").read()).hexdigest()
    return out_path, len(files), digest


def verify(out_path):
    with tempfile.TemporaryDirectory() as tmp:
        with tarfile.open(out_path, "r:gz") as archive:
            for member in archive.getmembers():
                name = member.name
                if name.startswith("/") or ".." in name.split("/"):
                    raise SystemExit("unsafe archive member: " + name)
            archive.extractall(tmp)
        cli = os.path.join(tmp, "client_v7_1", "rentasweep_cli.py")
        if not os.path.isfile(cli):
            raise SystemExit("bundle is missing client_v7_1/rentasweep_cli.py")
        result = subprocess.run([sys.executable, cli, "--version"], capture_output=True, text=True)
        if result.returncode != 0 or "RentaSweep CLI" not in result.stdout:
            raise SystemExit("bundled CLI did not run: " + (result.stderr or result.stdout)[-400:])
        return result.stdout.strip()


def main():
    parser = argparse.ArgumentParser(description="Build and verify rentasweep-client.tar.gz")
    parser.add_argument("--out", default=os.path.join("dist", "rentasweep-client.tar.gz"))
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    out_path, count, digest = build(args.out)
    print("archive=%s files=%d sha256=%s" % (out_path, count, digest))
    if args.verify:
        print("verified=%s" % verify(out_path))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
