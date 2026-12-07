#!/usr/bin/env python3
"""Migrate existing Google Sheets accounts and packs into Cloudflare D1.

The v6 and v7.0 builds kept accounts in a Google Sheet and country packs in a
private JSON file. This script moves both into the v7.1 D1 database through the
Worker admin API, so no direct database credentials are needed.

Usage:
    python migrate_gs_to_d1.py --backend https://app.example.com \
        --accounts accounts.csv --packs country_packs.json

Environment:
    RG_ADMIN_SECRET   the ADMIN_SECRET value. Never pass it on the command line.

Accounts CSV columns (header row required, extra columns ignored):
    email,name,plan,license_key,allowed_countries,referral_code

Only requests is used. No Google API client, no gspread, no native wheels.
"""

import argparse
import csv
import json
import os
import sys

import requests

PLANS = ("FREE", "PRO", "AGENCY", "OWNER")


def read_accounts(path):
    rows = []
    with open(path, "r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        for line in reader:
            email = str(line.get("email") or "").strip().lower()
            if not email:
                continue
            plan = str(line.get("plan") or "FREE").strip().upper()
            rows.append(
                {
                    "email": email,
                    "name": str(line.get("name") or "").strip(),
                    "plan": plan if plan in PLANS else "FREE",
                    "license_key": str(line.get("license_key") or "").strip(),
                    "allowed_countries": str(line.get("allowed_countries") or "").strip(),
                    "referral_code": str(line.get("referral_code") or "").strip(),
                }
            )
    return rows


def admin_post(backend, secret, action, payload, timeout=30):
    url = backend.rstrip("/") + "/api/admin/" + action
    response = requests.post(
        url,
        json=payload,
        headers={"x-admin-secret": secret, "content-type": "application/json"},
        timeout=timeout,
    )
    try:
        data = response.json()
    except ValueError:
        data = {"ok": False, "error": "invalid json"}
    return response.status_code, data


def main(argv=None):
    parser = argparse.ArgumentParser(description="Migrate Google Sheets data into D1")
    parser.add_argument("--backend", required=True, help="Worker origin, for example https://app.example.com")
    parser.add_argument("--accounts", help="accounts.csv exported from the old Sheet")
    parser.add_argument("--packs", help="country_packs.json from the owner build")
    parser.add_argument("--dry-run", action="store_true", help="validate files without sending anything")
    args = parser.parse_args(argv)

    secret = os.environ.get("RG_ADMIN_SECRET", "").strip()
    if not secret and not args.dry_run:
        print("RG_ADMIN_SECRET is not set. Export it first.", file=sys.stderr)
        return 2

    accounts = read_accounts(args.accounts) if args.accounts else []
    packs = []
    if args.packs:
        with open(args.packs, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        packs = data.get("packs") if isinstance(data, dict) else data
        if not isinstance(packs, list):
            packs = []
        print("Loaded " + str(len(packs)) + " packs and " + str(len(accounts)) + " accounts")
        if args.dry_run:
            return 0

    if accounts:
        # The admin keys/mint endpoint creates or rotates one user at a time.
        # A FREE row is a no-op because free accounts are created on first
        # session, so only paid plans are pushed here.
        pushed = 0
        for row in accounts:
            if row["plan"] == "FREE":
                continue
            status, body = admin_post(
                args.backend,
                secret,
                "keys/mint",
                {"email": row["email"], "plan": row["plan"]},
            )
            if status == 200 and body.get("ok"):
                pushed += 1
            else:
                print("Skip " + row["email"] + ": " + str(body.get("error") or status))
        print("Provisioned " + str(pushed) + " paid accounts")

    if packs:
        status, body = admin_post(args.backend, secret, "packs", {"packs": packs})
        if status == 200 and body.get("ok"):
            print("Uploaded " + str(body.get("packs")) + " packs and " + str(body.get("zones")) + " zones")
        else:
            print("Pack upload failed: " + str(body.get("error") or status), file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
