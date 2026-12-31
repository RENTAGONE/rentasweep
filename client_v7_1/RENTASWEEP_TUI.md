# RentaSweep TUI

Run it: `python rentasweep_cli.py` (or `python -m rentasweep_tui`). Install: `pip install -r requirements.txt`. The requirements file installs `rich`, `requests`, and `openpyxl`. The one-line installer adds `rentasweep` and alias `rentagone`; it does not install `rg`.

No flags are needed. With no command it opens a menu: account and status, run a job, run plan sent from the website, leads with sort and filters, sync, jobs, Do Not Contact list, export, pairing and doctor. Pick an item by number or arrow keys. The header shows `no cap` for plans without a lead limit. Pairing opens the menu automatically and prints the `rentasweep` command to open it again.

The Leads menu has one `Add filter or sort` box. It opens a scrollable list (sort, website, WhatsApp, reception, email, minimum rating, minimum reviews, search text). Add one filter, then pick another or show the leads. The active filters stay on screen.

The CLI checks `/api/cli/version` on start. When the server has a newer build, the installed CLI downloads it, checks the SHA-256, replaces its own files under `~/.rentasweep/src` and restarts with the same arguments. Set `RENTASWEEP_NO_AUTO_UPDATE=1` to turn this off. Run `rentasweep update` to update by hand.

## Layouts

| Profile | When | Look |
| --- | --- | --- |
| Desktop | Windows, macOS, Linux with 84 or more columns | Framed header with four telemetry tiles, live six column table, boxed summary |
| Termux | `TERMUX_VERSION` set, or under 65 columns | One column capped at 38 characters, two line status bar, one line ticker |

Force one with `--compact` or `--wide`. Linux terminals between 65 and 83 columns use the compact layout so nothing wraps.

Menus take arrow keys and Enter. In the compact layout every menu row also has a number key, `0` is Custom Area Worldwide (and "Type my own area" is the first row inside a country pack), and `/` starts a filter. On desktop, just type to filter. The wizard niche needs at least one letter. Batch size offers 10, 25, 50 and a custom value from 1 to 100.

## Demo

`python rentasweep_cli.py --demo` runs the whole flow offline with simulated pairing, discovery, audits and server answers.
Add `--yes` to accept defaults without prompts, and `--compact` or `--wide` to check each layout.

## Commands

`login`, `status`, `sweep`, `sync`, `leads`, `dnc list|add`, `export`, `logout`, plus `--doctor` and `--version`.
Global flags: `--api`, `--account`, `--serp-key`, `--json`, `--compact`, `--wide`, `--demo`, `--yes`.
The default server is `https://rentasweep.re-edge.workers.dev`. Use `--api` or `RENTASWEEP_API_URL` only for a different server.

`sweep --country uk_gb --zone "Harley Street" --niche roofers --limit 25` runs without the wizard.
`--place "any city"` resolves offline from saved places, pack zones and city centers, otherwise it asks for coordinates once and remembers them in `markets/custom_places.json`. `--country us_general --zone "Times Square"` also accepts a typed area that is not in the pack and uses the pack center coordinates when none are given.
`--country MA` matches an ISO code exactly. A two letter code never substring matches a country name.

Lead requirement flags work in local sweeps and in `--server` plans:

- `--website yes|no|any` keeps leads with a website or only leads without one.
- `--min-rating 4.2` keeps leads at or above that rating.
- `--min-reviews 50` keeps leads at or above that review count.
- `--whatsapp yes|no|any` checks a verified WhatsApp link on the audited website (server plan).
- `--reception yes|no|any` checks a reception or landline number (server plan).
- `--email yes|no|any` checks an email address found on the audited website (server plan).

The guided wizard asks for lead requirements too. `leads` accepts the same filters plus `--sort newest|views_desc|followup|reviews_desc|rating_desc|friction_asc`. Rating and review limits use provider data when it is present. Free search results without rating or review data do not match a non-zero limit. WhatsApp, reception and email checks use audited website data, so run those with `--server`. The owner sets who gets lead requirements per plan in HQ under Features (lead filters).

## Notes

- Scores, channels and phone types shown in the scan table are the server values, read back after each sync batch.
- The Sniper Tag column is a label built from those server values: AD BURN, RICH NO SITE, DIRECT MOBILE, RECEPTION.
- `dnc list` merges the device signed `GET /api/dnc` list into `rentasweep_state.json`. `dnc add` writes the local list first, then sends the same entry to `POST /api/dnc` when a paired account is present. An offline add still works and stays local. Workspace DNC entries can be removed on the Tools page.
- Pairing gives each device its own signing secret. `rentasweep login` (or `rentasweep pair <CODE>`) saves the device id and secret in the private account file with mode 0600, and every signed call uses them. No shared secret is asked for or saved in the config file.
- `logout` removes the local account file only. It does not revoke the paired device on the server; revoke it on the Account page.
- `--doctor` has no `--plain` flag. Before API, secret, and account setup it reports those missing items as FAIL. When setup is complete all checks pass and it exits 0.

## Discovery

Two modes run inside the TUI:

- Free Mode uses `client_v7_1/ddgs.py` and DuckDuckGo local listings. No key is needed. It needs the optional `requests` package.
- SerpApi Mode uses your own key from `--serp-key` or `SERPAPI_KEY`. It reuses `client_v7_1/discovery.py` so each niche term is normalized and sent once per page, and it falls back to `markets/custom_places.json` when a place has no coordinates.

With no `--mode`, a key selects SerpApi Mode and no key selects Free Mode. Force one with `--mode free`, `--mode serp` or `--free`.

## Endpoints

The TUI signs every call the same way as `cloudflare_app/src/worker.js`:

- `POST /api/leads/sync` for batched lead writes, with `/api/ingest` as the Worker alias and `/api/leads/batch` as the last fallback for older deployments. Bodies carry `email`, `leads`, `timestamp`, `nonce` and `signature`.
- `GET /api/leads` with a signed query of `email`, `limit`, `offset`, `track`, `status`, `zone`, `q`, `timestamp`, `nonce` and `signature`.
- `GET /api/dnc` and `POST /api/dnc` with the same device signature.
- Device pairing: `POST /api/auth/device/start`, then poll `POST /api/auth/device/poll`. Open the printed `/device?code=RS-XXXX` link to approve.
- `--doctor` checks health, the paired device signing secret, the account file, the signed session, the signed leads and DNC reads, and the export folder.

## Tests

`python -m unittest discover -s tests -v` from this folder. With `--doctor` and `--demo`, no network is needed. Unit tests run offline.
