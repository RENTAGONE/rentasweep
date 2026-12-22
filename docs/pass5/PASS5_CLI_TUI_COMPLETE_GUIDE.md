# Pass 5 CLI and TUI Complete Guide

The CLI (`client_v7_1`, installed as `rentasweep`) and TUI remain first-class surfaces. They share the Worker API for pairing, sync, DNC and entitlements. Ordinary web workflows do not require a local CLI.

## Inventory
- Entry: `client_v7_1/rentasweep_cli.py` delegates to `main.py`; TUI package in `client_v7_1/rentasweep_tui/`.
- Setup and auth: interactive setup/Quick Setup, device pairing (`rentasweep login` and device approval), backend URL and HMAC secret configuration, `--doctor` diagnostics, status, logout.
- Configuration and providers: provider selection, Free Mode/zero-cost providers, Serper/SerpApi key options where supported by the existing pipeline, market/country packs, niche models, export folder.
- Discovery: `sweep` with `--place`, `--country`, `--zone`, `--niche`, `--limit`, `--free`, `--yes`, model/niche tasks, batching/concurrency and deduplication in the existing pipeline; zone/district/microgrid processing from market packs.
- Enrichment and audit: page audit, scoring, Money Leak evidence, contact extraction, social/website links where present in page HTML, decision-maker enrichment, Track C social-only leads, DNC checks.
- CRM and sync: local storage, result review, filters/statuses, signed batch sync to workspace (timestamp/nonce/HMAC protections retained), export to CSV/JSON/XLSX.
- TUI: dashboard, ingest, filters, lead table, run views and summary screens; help and examples in `client_v7_1/RENTASWEEP_TUI.md` and `SETUP_GUIDE.md`.

## Pass 5 behaviour changes
- `verifier.contact_routes` returns `whatsapp_verified` and `phone_state`. `wa_link` is built only when the lead has `whatsapp_verified=True` and a usable number.
- A mobile number alone is `DIRECT_MOBILE_UNVERIFIED`; it gets a `tel:` link, never a generated `wa.me` link. `phone_state` is `VERIFIED_WHATSAPP`, `DIRECT_MOBILE_UNVERIFIED`, `RECEPTION_LANDLINE` or `UNCLASSIFIED`.
- `main.apply_contact_routes` stores `whatsapp_verified` and `phone_state`. Sweeper leads set verification from the audited page's WhatsApp widget/link evidence (`has_whatsapp_widget`); Track C leads default to unverified.
- `enricher.build_pitch` and `build_prefilled_pitch` emit a `wa.me` URL only from an existing verified `wa_link`; the default channel wording is "by phone" otherwise.
- `integrations.god_buttons` shows Open WhatsApp only for a verified link, otherwise a Call action; the embed field is labelled "WhatsApp (verified)" with "not verified - call instead" when applicable.
- `teaser` says "not verified - use the call link" instead of assuming landline-only.
- Removed "Estimated .../mo revenue leak" sentences from pitch hooks so the CLI does not present fabricated financial figures.
- Provider extraction of `wa.me` links from public page HTML is retained as evidence; those links can set verified state only when carried through the lead's evidence path.

## Commands and help
Run `rentasweep --help`, `rentasweep <command> --help`, and TUI help screens for exact flags. Installers and the `/docs` page describe install, pairing, sweep, sync, export, DNC and update. No production release bundle was published from this pass.

## Packaging and tests
- `python3 tools/package_cli.py --out /tmp/rentasweep-client.tar.gz --verify` succeeded: 57 files, verified CLI printed `RentaSweep CLI 1.0.0 (python)`.
- `python3 tests/test_v7_1.py`: 61 tests passed, including new tests for unverified mobile, verified WhatsApp, reception state and Viber preference without WhatsApp.
- TUI unit tests: 77 passed.
- Local staging seed/verify scripts: 21 checks passed.

## Not verified
- Live Windows, macOS, Termux and Linux installs were not executed on those systems in this environment.
- Real provider, real email and real signed sync against live Cloudflare staging were not run; sync protection tests are local fixtures.
- TUI visual layout and screen reader behavior were not manually reviewed in a terminal session for this pass.
