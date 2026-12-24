# V1.4 owner actions and approvals

Nothing below was done in production. No production secret, billing setting, quota or pack was changed.

## Required before production release
1. Approve or reject the V1.4 plan proposal before changing live billing:
   - FREE: 15 new leads per rolling 12 hours, strict 300 per calendar month.
   - PRO: $29/month, 3,000 leads per month.
   - AGENCY: $79/month, 200 GOD-TIER leads, fair-use cap if any.
   If approved, first wire legacy CLI paths to `usage_ledger`, then set in HQ Config: `FREE_BURST_LIMIT=15`, `FREE_MONTHLY_CAP=300`, `BURST_WINDOW_HOURS=12`, `PRO_MONTHLY_CAP=3000` (was 1500), `AGENCY_FAIR_USE_CAP=<agreed or 0>`. Also update pricing page copy and `PRICE_*` labels together.
2. Decide whether to change `FREE_DAILY_CAP` (currently 15). With FREE monthly and burst limits on, the daily cap still applies as an additional limit.
3. Approve production deploy, D1 export and migration timing, and any secret changes. None were performed. Remote staging deploy and D1 migration still need to be run and tested.
4. Provide or confirm Cloudflare staging credentials so the remote staging checks can run. Provide Serper/SerpApi keys for a controlled live discovery test, and Resend/Brevo for email delivery if email auth is to be enabled.
5. Review production country-pack rows for the UK-to-New-York mismatch, then decide whether to archive or correct the affected packs in HQ.
6. Approve whether HQ rule editing and multi-dimension CLI plan execution stay out of scope for V1.4. Both are documented limitations.

## Optional decisions
7. Confirm whether real-device and screen-reader checks are required before release. Only headless Chromium desktop/mobile checks were done.
8. Review whether legacy CLI quota paths should also write ledger rows even if proposal caps are not enabled yet. This is recommended before enabling any monthly or rolling cap.

## Repository state
9. Commit and push were not performed. Review the diff and request a commit when ready.
10. Verification runtime files (SQLite database, logs, wrangler state, screenshots) were kept outside the repository and are not part of the handoff.
