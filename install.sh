#!/usr/bin/env sh
# RentaScout by RENTAGONE v7.1 one-line installer (macOS, Linux, Android Termux)
#
#   curl -fsSL https://YOUR-DOMAIN/install.sh | sh
#
# It detects the OS and CPU, downloads the compiled Nuitka binary from GitHub
# Releases, and registers the global commands rentagone and rg. Python is not
# required on the target machine.
#
# Overrides:
#   RENTASCOUT_BASE        release download base URL
#   RENTASCOUT_BIN_DIR     install directory (default ~/.local/bin)
#   RENTASCOUT_VERSION     version label used in the echo only

set -eu

VERSION="${RENTASCOUT_VERSION:-7.1.0}"
BASE="${RENTASCOUT_BASE:-https://github.com/RENTAGONE/rentascout-releases/releases/latest/download}"
BIN_DIR="${RENTASCOUT_BIN_DIR:-$HOME/.local/bin}"
mkdir -p "$BIN_DIR"

os="$(uname -s)"
arch="$(uname -m)"

case "$os" in
  Darwin)
    case "$arch" in
      arm64|aarch64) asset="rentascout-macos-arm64.bin" ;;
      x86_64) echo "Intel macOS builds are not published. Use the source client." >&2; exit 1 ;;
      *) echo "Unsupported macOS architecture: $arch" >&2; exit 1 ;;
    esac
    ;;
  Linux)
    case "$arch" in
      aarch64|arm64) asset="rentascout-linux-arm64.bin" ;;
      x86_64|amd64) asset="rentascout-linux-x64.bin" ;;
      *) echo "Unsupported Linux architecture: $arch" >&2; exit 1 ;;
    esac
    ;;
  *)
    echo "This script supports macOS and Linux. On Windows run install.ps1." >&2
    exit 1
    ;;
esac

url="$BASE/$asset"
echo "RentaScout v$VERSION"
echo "Downloading $url"
if command -v curl >/dev/null 2>&1; then
  curl -fL --retry 3 --retry-delay 2 -o "$BIN_DIR/rentagone" "$url"
elif command -v wget >/dev/null 2>&1; then
  wget -O "$BIN_DIR/rentagone" "$url"
else
  echo "curl or wget is required." >&2
  exit 1
fi
chmod +x "$BIN_DIR/rentagone"
ln -sf "$BIN_DIR/rentagone" "$BIN_DIR/rg"

case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *)
    echo ""
    echo "Add this line to your shell profile (~/.bashrc or ~/.zshrc):"
    echo "  export PATH=\"$BIN_DIR:\$PATH\""
    ;;
esac

echo ""
echo "Installed to $BIN_DIR"
echo "Next: rentagone --doctor"
echo "Short command: rg --version"
