# RentaSweep CLI Setup Guide

The CLI finds local businesses, audits their public websites, scores verifiable conversion friction, syncs leads to your workspace, and exports results. It is pure Python: `rich`, `requests`, and `openpyxl`, plus the bundled modules. There is no web server and no native wheel.

Requires Python 3.9 or newer. The installer uses an isolated virtual environment and does not need administrator rights.

## 1. Install

**macOS, Linux, or Termux**

```bash
curl -fsSL https://YOUR-DOMAIN/install.sh | sh
```

On Android Termux, install Python first:

```bash
pkg install python
```

Then run the install command above.

**Windows PowerShell**

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Install Python 3.9 or newer first. The Windows installer downloads the source bundle, creates an isolated virtual environment under `%LOCALAPPDATA%\RentaSweep`, and adds `rentasweep` and `rentagone` commands to your user PATH.

Both installers register `rentasweep` and the compatibility alias `rentagone`. They do not register `rg`, because that name usually belongs to ripgrep.

**From source**

```bash
cd client_v7_1
python -m pip install -r requirements.txt
python rentasweep_cli.py
```

## 2. Pair and configure

1. Run `rentasweep login`.
2. Open the approval link it prints, or go to the device page (`/next/#/device` or `/device`) while signed in.
3. Enter the code shown in your terminal and approve it.

Signing API calls needs the HMAC secret that came with your account. You can pass it with `--hmac-secret`, set `RENTASWEEP_HMAC_SECRET`, or enter it when prompted and choose to save it to the local config file (mode 0600).

The account file (`rentagone_account.json`) and config file (`serp_config.json`) live in the folder where you run the CLI, or at paths you set with `--account`, `RENTASWEEP_ACCOUNT_FILE`, or `RENTASWEEP_CONFIG`.

## 3. Check the setup

```bash
rentasweep --doctor
```

`--doctor` checks Python version, API reachability, HMAC secret, account file mode, signed session, signed lead/DNC reads, and export folder. Before you configure the API, secret, and account, those checks report `FAIL`. When setup is complete, all checks should pass and the command exits 0.

## 4. Run commands

```bash
rentasweep status
rentasweep sweep --place "Banani" --niche "dentist" --limit 10 --free --yes
rentasweep sweep --country dhaka_bd --zone "Banani" --niche "dental clinic" --limit 25 --free --yes
rentasweep sync
rentasweep leads --limit 20
rentasweep dnc list
rentasweep dnc add --domain example.com
rentasweep export --format xlsx
rentasweep export --format csv --out out
rentasweep logout
```

- Free Mode uses DuckDuckGo and needs no key. It uses the optional `--free` flag or no SERP key.
- SerpApi mode needs `--serp-key` or `SERPAPI_KEY`; the key is not stored by the tool.
- `--place` accepts a city/area name or coordinates such as `"23.79,90.40"`. With a signed session, `--country` and `--zone` use the country pack from your account.
- `sync` sends queued leads in batches of up to 100. A server rejection exits nonzero and leaves queued leads in the local outbox.
- `export` writes CSV, JSON, or XLSX to `--out` (default `out`).
- `logout` removes the local account file. It does not revoke the paired device on the server; use the Account page to revoke a device.

## 5. Interactive TUI

Run `rentasweep` with no command to open the guided menu. Run `rentasweep --demo` for an offline simulated flow. Use `--compact` for the Termux layout or `--wide` for desktop layout. See `RENTASWEEP_TUI.md`.

## 6. Scores and routing

| Defect | Points | Evidence |
| --- | --- | --- |
| No website at all | 100 | No site on Maps and none in organic search |
| HTTP without TLS | 20 | Fetched URL scheme |
| No mobile viewport | 17 | Missing viewport meta tag |
| Slow mobile response | 14 | Measured fetch above 3.5 seconds |
| No conversion path | 22 | No form, booking, tel, or WhatsApp element |
| No LocalBusiness schema | 9 | No JSON-LD block |
| Wasted ad pixel | 10 | Pixel firing with no conversion path |
| Local Alpha gap | 8 | Competitor has more review proof |

Higher score means more friction. A missing website is always 100. There is no revenue estimate.

Contact routing: WhatsApp links are generated only when the number is confirmed mobile by the server classification. Landlines get `tel:` and alternative channels. US and Canadian numbers are treated as unconfirmed because number portability makes mobile status unprovable from digits alone.

## 7. Quality floor

Default minimum is 3.8 stars and 3 reviews; change it in `serp_config.json` (`min_rating`, `min_reviews`). This keeps real local businesses from being filtered out silently.

## 8. Updating

Run the install command again. It replaces the program and virtual environment under `~/.rentasweep` (or `%LOCALAPPDATA%\RentaSweep` on Windows). Your account file and config file stay where you run the tool, so they are not erased. No secrets are placed in the release bundle.

## 9. Troubleshooting

- `No API URL`: pass `--api`, set `RENTASWEEP_API_URL`, or enter it when prompted.
- `No usable HMAC secret`: pass `--hmac-secret`, set `RENTASWEEP_HMAC_SECRET`, or add `session_hmac_secret` to the config file.
- `signature rejected` / `INVALID_CODE`: the secret does not match the Worker secret, or the device clock is off by more than the allowed window.
- `SESSION_MISSING` / `SESSION_EXPIRED`: run `rentasweep login` again.
- `TIER_LOCKED`: device limit reached or plan gate. Revoke an unused device on the Account page or check your plan.
- `No results` in Free Mode: DuckDuckGo may be rate limited or blocked. Retry later or use a SerpApi key.
- `xlsx export needs openpyxl`: the installer includes it; for a manual source setup run `pip install openpyxl`.
- `--doctor` reports account file mode: on macOS/Linux, the account file must be mode 0600. The tool creates it that way; do not share it.
