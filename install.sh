#!/usr/bin/env sh
# RentaSweep by RENTAGONE installer (macOS, Linux, Android Termux)
#
#   curl -fsSL https://YOUR-DOMAIN/install.sh | sh
#
# Installs the RentaSweep CLI into an isolated Python virtual environment at
# ~/.rentasweep/venv and writes the launcher ~/.local/bin/rentasweep. It never
# touches system Python packages and never asks for administrator rights. On macOS it skips every
# Linux package manager command and uses python3 from PATH (or Homebrew).
#
# Overrides:
#   RENTASWEEP_BASE        release download base URL
#   RENTASWEEP_VERSION     version label shown in the banner
#   RENTASWEEP_HOME        app directory (default ~/.rentasweep)
#   RENTASWEEP_BIN_DIR     command directory (default ~/.local/bin)
#   RENTASWEEP_SOURCE_DIR  use an existing client_v7_1 checkout
#   RENTASWEEP_OPEN_URL    optional page to open after install on macOS

set -eu

VERSION="${RENTASWEEP_VERSION:-1.0.0}"
BASE="${RENTASWEEP_BASE:-https://github.com/RENTAGONE/rentasweep/archive/refs/heads/main.tar.gz}"
APP_DIR="${RENTASWEEP_HOME:-$HOME/.rentasweep}"
VENV="$APP_DIR/venv"
SRC_DIR="$APP_DIR/src"
BIN_DIR="${RENTASWEEP_BIN_DIR:-$HOME/.local/bin}"
ASSET="rentasweep-client.tar.gz"
UNPACK="$APP_DIR/unpack"

os="$(uname -s)"
arch="$(uname -m)"

copy_clip() {
  if command -v pbcopy >/dev/null 2>&1; then
    printf '%s' "$1" | pbcopy >/dev/null 2>&1 || true
  elif command -v xclip >/dev/null 2>&1; then
    printf '%s' "$1" | xclip -selection clipboard >/dev/null 2>&1 || true
  fi
}

open_url() {
  [ -n "${1:-}" ] || return 0
  if [ "$os" = "Darwin" ] && command -v open >/dev/null 2>&1; then
    open "$1" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$1" >/dev/null 2>&1 || true
  fi
}

download() {
  url="$1"
  dest="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fL --retry 3 --retry-delay 2 -o "$dest" "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget -O "$dest" "$url"
  else
    echo "curl or wget is required." >&2
    exit 1
  fi
}

case "$os" in
  Darwin|Linux) ;;
  *)
    echo "This script supports macOS and Linux. On Windows run install.ps1." >&2
    exit 1
    ;;
esac

echo "RentaSweep v$VERSION"
echo "Platform: $os $arch"

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 is required. Install Python 3.9 or newer, then rerun this installer." >&2
  exit 1
fi
if ! python3 -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)'; then
  echo "Python 3.9 or newer is required." >&2
  exit 1
fi

mkdir -p "$APP_DIR" "$BIN_DIR"

if [ -n "${RENTASWEEP_SOURCE_DIR:-}" ] && [ -f "$RENTASWEEP_SOURCE_DIR/client_v7_1/rentasweep_cli.py" ]; then
  SRC_DIR="$RENTASWEEP_SOURCE_DIR"
  echo "Using local source: $SRC_DIR"
else
  archive="$APP_DIR/$ASSET"
  rm -rf "$SRC_DIR" "$UNPACK"
  mkdir -p "$SRC_DIR" "$UNPACK"
  echo "Downloading $BASE"
  download "$BASE" "$archive"
  if ! tar -xzf "$archive" -C "$UNPACK"; then
    echo "Could not unpack the download." >&2
    exit 1
  fi
  rm -f "$archive"
  # The archive may have a top-level folder. Keep only client_v7_1.
  found="$(find "$UNPACK" -maxdepth 4 -type f -path '*/client_v7_1/rentasweep_cli.py' | head -n 1 || true)"
  if [ -z "$found" ]; then
    echo "The download does not contain client_v7_1/rentasweep_cli.py." >&2
    exit 1
  fi
  mv "$(dirname "$found")" "$SRC_DIR/client_v7_1"
  rm -rf "$UNPACK"
fi

CLI="$SRC_DIR/client_v7_1/rentasweep_cli.py"
if [ ! -f "$CLI" ]; then
  echo "The source bundle does not contain client_v7_1/rentasweep_cli.py." >&2
  exit 1
fi

if [ ! -x "$VENV/bin/python" ]; then
  echo "Creating isolated virtual environment at $VENV"
  python3 -m venv "$VENV"
fi

"$VENV/bin/python" -m pip install --quiet --upgrade pip
if [ -f "$SRC_DIR/client_v7_1/requirements.txt" ]; then
  "$VENV/bin/python" -m pip install --quiet -r "$SRC_DIR/client_v7_1/requirements.txt"
fi
# Always install the packages the CLI imports. Older release bundles listed
# requests and openpyxl as optional comments only.
"$VENV/bin/python" -m pip install --quiet "rich>=13.4,<15" "requests>=2.28" "openpyxl>=3.1"

launcher="$BIN_DIR/rentasweep"
cat > "$launcher" <<EOF
#!/usr/bin/env sh
exec "$VENV/bin/python" "$CLI" "\$@"
EOF
chmod +x "$launcher"
# Compatibility alias for older instructions. Do not install "rg": that name
# belongs to ripgrep on many machines.
ln -sf "$launcher" "$BIN_DIR/rentagone"

case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *)
    echo ""
    echo "Add this line to your shell profile (~/.zshrc or ~/.bashrc):"
    echo "  export PATH=\"$BIN_DIR:\$PATH\""
    ;;
esac

if [ "$os" = "Darwin" ] && command -v pbcopy >/dev/null 2>&1; then
  copy_clip "rentasweep --doctor"
fi
if [ -n "${RENTASWEEP_OPEN_URL:-}" ]; then
  open_url "$RENTASWEEP_OPEN_URL"
fi

echo ""
echo "Installed to $launcher"
echo "Commands: rentasweep (alias: rentagone)"
# Show the installed version so a stale or broken download is visible at once.
"$VENV/bin/python" "$CLI" version 2>/dev/null || echo "Warning: the CLI did not start. Run: rentasweep --doctor"
echo "Next: rentasweep login"
echo "Pairing opens the numbered menu automatically. Start it any time with: rentasweep"
echo "Then check the setup: rentasweep --doctor"
echo "The CLI updates itself on start. Manual update: rentasweep update"
