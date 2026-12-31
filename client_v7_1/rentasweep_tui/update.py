"""Self update for the RentaSweep CLI.

The server publishes the current CLI build at GET /api/cli/version. The
installed client checks it on start, downloads the release bundle, checks the
SHA-256, replaces its own source folder and restarts with the same arguments.
Failure is always silent so an offline or read-only device keeps working.
"""

import hashlib
import io
import json
import os
import shutil
import ssl
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

from . import CLI_BUILD, __version__


def _get(url, timeout=4.0):
    req = urllib.request.Request(url, headers={"User-Agent": "RentaSweep-CLI/%s" % __version__, "Accept": "*/*"})
    ctx = ssl.create_default_context()
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        return resp.read()


def fetch_manifest(base_url, timeout=3.0):
    base = str(base_url or "").rstrip("/")
    if not base:
        return None
    raw = _get(base + "/api/cli/version", timeout=timeout)
    data = json.loads(raw.decode("utf-8"))
    if not isinstance(data, dict) or not data.get("ok") or not data.get("build"):
        return None
    return data


def install_root():
    """The client_v7_1 folder of this running copy."""
    return Path(__file__).resolve().parent.parent


def is_managed_install(root=None):
    """True when this copy lives in the installer layout (~/.rentasweep/src/client_v7_1)."""
    root = root or install_root()
    return root.name == "client_v7_1" and root.parent.name == "src"


def install_bundle(tar_bytes, sha256, root):
    expected = str(sha256 or "").strip().lower()
    actual = hashlib.sha256(tar_bytes).hexdigest()
    if expected and actual != expected:
        raise ValueError("bundle checksum mismatch")
    temp = Path(tempfile.mkdtemp(prefix="rentasweep-update-"))
    try:
        with tarfile.open(fileobj=io.BytesIO(tar_bytes), mode="r:gz") as archive:
            for member in archive.getmembers():
                name = member.name
                if name.startswith("/") or ".." in Path(name).parts or member.issym() or member.islnk():
                    raise ValueError("unsafe archive member: " + name)
            archive.extractall(temp)
        fresh = temp / "client_v7_1"
        if not (fresh / "rentasweep_cli.py").is_file():
            raise ValueError("bundle is missing client_v7_1/rentasweep_cli.py")
        backup = root.with_name(root.name + ".old")
        if backup.exists():
            shutil.rmtree(backup)
        os.replace(str(root), str(backup))
        try:
            shutil.copytree(str(fresh), str(root))
        except Exception:
            if root.exists():
                shutil.rmtree(root, ignore_errors=True)
            os.replace(str(backup), str(root))
            raise
        shutil.rmtree(backup, ignore_errors=True)
        return actual
    finally:
        shutil.rmtree(temp, ignore_errors=True)


def download_and_install(base_url, manifest):
    base = str(base_url or "").rstrip("/")
    target = str(manifest.get("url") or "")
    if not target:
        return "unavailable"
    if target.startswith("/"):
        target = base + target
    data = _get(target, timeout=30.0)
    install_bundle(data, manifest.get("sha256"), install_root())
    return "updated"


def restart(argv=None):
    entry = install_root() / "rentasweep_cli.py"
    args = list(sys.argv[1:] if argv is None else argv)
    os.execv(sys.executable, [sys.executable, str(entry)] + args)


def maybe_auto_update(app):
    """Check the server build on start and update in place when it differs."""
    if os.environ.get("RENTASWEEP_NO_AUTO_UPDATE"):
        return False
    try:
        if not is_managed_install():
            return False
        manifest = fetch_manifest(getattr(app, "base_url", ""), timeout=2.5)
        if not manifest or manifest.get("build") == CLI_BUILD:
            return False
        if download_and_install(app.base_url, manifest) != "updated":
            return False
        app.ui.info("Updated RentaSweep CLI to build %s. Restarting..." % manifest.get("build"))
        restart()
        return True
    except Exception:
        return False


def update_now(base_url):
    """Manual update. Returns (status, build, message)."""
    if not is_managed_install():
        return "unmanaged", CLI_BUILD, "This copy is not an installed release. Run the installer to update it."
    manifest = fetch_manifest(base_url, timeout=6.0)
    if not manifest:
        return "unavailable", CLI_BUILD, "The update server did not answer. Try again when you are online."
    build = str(manifest.get("build") or "")
    if build == CLI_BUILD:
        return "current", build, "The CLI is already on the latest build (%s)." % build
    download_and_install(base_url, manifest)
    return "updated", build, "Updated to build %s. Restart the CLI: rentasweep" % build
