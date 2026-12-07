# RentaScout by RENTAGONE v7.1 - Client Setup Guide

The thin client finds local businesses, audits their real websites, and scores
verifiable conversion friction. It is pure Python: `requests`, `rich`,
`beautifulsoup4` and the bundled `ddgs.py`. There is no web server, no Flask, no
FastAPI and no native wheel.

Requires Python 3.8 or newer. Python 3.8, 3.9, 3.10 and 3.11 are supported.

## 1. Install

**Compiled binary (recommended, no Python needed)**

```bash
curl -fsSL https://YOUR-DOMAIN/install.sh | sh
```

Windows:

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Both register the global commands `rentagone` and `rg`.

**From source**

```bash
cd client_v7_1
python -m pip install -r requirements.txt
python main.py
```

## 2. First run

```bash
python main.py --doctor --plain
```

Every line should be OK, or a WARN that is expected on a fresh install (no API
key, no account, no country pack before the first cloud session). Failures must
be zero.

## 3. Connect to your cloud backend

1. Run the client and choose `13 QUICK SETUP`.
2. Paste your backend URL, your email and the session secret from your receipt
   email.
3. Choose `6 SETTINGS` for the engine mode:
   - `free`: DuckDuckGo plus local directory parsing, no key required.
   - `hybrid`: paid Maps discovery, zero-cost organic verification.
   - `api`: paid providers only.
4. Choose `14 TRACK C` or `1 SWEEP` and pick a country pack.

Zones and coordinates come from the cloud session, not from the shipped files.
The bundled `markets/country_packs.json` is a `remote_only` stub on purpose.

## 4. Daily loop

1. `1 SWEEP` for a niche and zone set. The client stores leads locally in SQLite.
2. `15 CLOUD SYNC` scores and redacts rows on the server, then pushes unlocked
   rows into Cloudflare D1.
3. Open your portal, review the leak cards, and export XLSX or CSV.
4. `O FACT SHEETS` writes one `fact_sheet_<slug>.json` per lead. Hand that file
   to a client as evidence: it holds measured facts and the defect list only.

## 5. What the friction score means

| Defect | Points | Evidence |
| --- | --- | --- |
| No website at all | Maximum, 100 | No site on Maps and none in organic search |
| HTTP without TLS | 20 | The fetched URL scheme |
| No mobile viewport | 17 | Missing viewport meta tag |
| Slow mobile response | 14 | Measured fetch above 3.5 seconds |
| No conversion path | 22 | No form, booking, tel or WhatsApp element |
| No LocalBusiness schema | 9 | No JSON-LD block |
| Wasted ad pixel | 10 | Pixel firing with no conversion path |
| Local Alpha gap | 8 | Competitor has more review proof |

A live site can reach 100. A missing site is always 100. There is no revenue
estimate anywhere: v7.1 removed that invented number.

## 6. Contact routing rules

- WhatsApp links are generated only when the number matches the country mobile
  pattern, for example `017` to `019` in Bangladesh.
- Landlines get a `tel:` link plus Messenger and Instagram DM links instead.
- US and Canadian numbers are treated as unconfirmed, because number
  portability makes a mobile impossible to prove from the digits alone.

## 7. Quality floor

The default floor is 3.8 stars and 3 reviews, changeable in Settings. This keeps
high opportunity clinics in Dhaka, Manila and similar markets from being
silently filtered out.

## 8. Useful commands

```bash
python main.py --version
python main.py --doctor
python main.py --sweep --country dhaka_bd --model aura-medical-flagship --niche dental
python main.py --cron-auto
python main.py --teasers
python main.py --export-client
```

## 9. Troubleshooting

- `session HMAC secret missing or placeholder`: paste the secret in Quick Setup.
- `signature rejected`: the client secret does not match the Worker secret, or
  the device clock is off by more than 15 minutes.
- `No live API keys`: switch mode to `free`, or add a Serper key in Settings.
- `Device limit reached`: ask the owner to reset the device slot in the owner
  console.
- `Country packs: 1 markets, 0 zones` in the doctor means no cloud session has
  run yet. Sign in once.
