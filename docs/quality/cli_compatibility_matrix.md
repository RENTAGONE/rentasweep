# CLI Compatibility Matrix

Last updated: 2026-12-20 (release candidate v1.1.2). CLI package version stays `1.0.0`; release tag uses app version `v1.1.2`.

| Environment | Install method | Runtime | Tested here | Result / limit |
| --- | --- | --- | --- | --- |
| Linux x86_64 desktop | `install.sh` source bundle -> venv | Python 3.9+ with rich, requests, openpyxl | YES | Packaged bundle -> install -> `rentasweep --version`, alias `rentagone --version`, help passed |
| macOS (Intel/arm64) | `install.sh` source bundle; optional compiled arm64 binary | Python 3.9+ | NO (no macOS runner) | Source logic shared with Linux; compiled workflow exists but unrun; NOT-VERIFIED on macOS |
| Windows 10/11 | `install.ps1` source bundle -> venv | Python 3.9+, tar.exe | NO (no Windows host) | Script rewritten to source install; static review only; NOT-VERIFIED |
| Android Termux | `pkg install python`, then `install.sh` | Python 3.9+, pure Python packages | PARTIAL | Profile/layout unit tests pass; Linux source install works; real Termux NOT-VERIFIED |
| TUI compact profile | `--compact` or `TERMUX_VERSION=1` or narrow terminal | Python | YES (unit) | Profile tests pass |
| TUI desktop profile | `--wide` or wide terminal | Python | YES (unit/demo) | Profile and demo tests pass |

## Release assets expected

| Asset | Producer | Consumer | Current status |
| --- | --- | --- | --- |
| `rentasweep-client.tar.gz` | `tools/package_cli.py`; `build-macos.yml` | `install.sh`, `install.ps1` | Built/verified locally (57 files); GitHub release `v1.0.1` has older bundle lacking requirements fix; installers compensate. New release `v1.1.2` not published yet. |
| `rentasweep-macos-arm64.tar.gz` | `build-macos.yml` PyInstaller | Manual macOS binary users | Present in `v1.0.1`; workflow marker checks pass; workflow not executed here |
| `SHA256SUMS.txt` | `build-macos.yml` | Release verification | Workflow writes flat checksums, uploads, downloads, and runs `shasum -a 256 -c`; not yet published |

## CLI commands and dependencies

- `rentasweep login`, `status`, `logout`, `sweep`, `sync`, `leads`, `dnc list|add`, `export`; flags `--version`, `--doctor`, `--api`, `--account`, `--hmac-secret`, `--serp-key`, `--json`, `--compact`, `--wide`, `--demo`, `--yes`.
- `--doctor` has no `--plain` flag. It reports missing API/secret/account as FAIL until setup is complete; exit code 1 then, 0 when all checks pass.
- Free Mode requires `requests`; XLSX export requires `openpyxl`. Installers always install `rich`, `requests`, and `openpyxl`, even when downloading an older bundle whose `requirements.txt` comments them out.
- Account/config files default to the current working folder (`rentagone_account.json`, `serp_config.json`). Re-running the installer does not delete them.
- `rentasweep logout` deletes the local account file only. Revoke the device on the Account page to remove server trust.
- No self-update command. Update by rerunning the installer.

## Required checks before release

1. `python3 tools/package_cli.py --out /tmp/rentasweep-client.tar.gz --verify`
2. Install into a clean temp home with `RENTASWEEP_HOME`, `RENTASWEEP_BIN_DIR`, `RENTASWEEP_BASE` and run version/help.
3. Run `--demo` flows and CLI unit tests.
4. On a real Windows host, run `install.ps1` in a clean profile and test `rentasweep login`, `--version`, and export.
5. On a real Termux device, run `pkg install python`, the installer, and `rentasweep --version` plus a compact demo.
6. Publish a new GitHub release (`v1.1.2`) from this tree and check both asset URLs return 200 and match checksums.
