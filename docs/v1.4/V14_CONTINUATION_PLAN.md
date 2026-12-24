# V1.4 continuation plan

Status after final verification on 2026-12-23: local implementation, browser checks, local workerd + D1 integration, regression suites and load checks are complete. Production release checks remain.

## Completed in this slice
- Local browser verification of pricing, Discovery, Audits, Leads, Account, device approval and every HQ tab on desktop and mobile, plus the key interactions.
- Four verification defects fixed and re-tested: DNC error copy, HQ rules version, diagnostics notes, invalid admin provision email.
- Local workerd + local D1 schema apply, auth, device pairing, usage, DNC, discovery, provider failure handling, tenant isolation, HQ permissions and pack archive/restore checks (39/39).
- Load, concurrency, rate-limit, window recovery, duplicate add, duplicate job and unreachable/SSRF checks (13/13) with measured results.
- Full automated regression rerun and hygiene checks.

## Next steps
1. Deploy to isolated Cloudflare staging with a staging D1 export first, apply `schema.sql`, then run `tools/verify_v14_staging.mjs` and `tools/verify_v14_load.mjs` against the staging URL. Repeat the browser walkthrough on staging.
2. Run one controlled live discovery provider test with approved keys and record results. Verify provider timeout and retry on staging.
3. Test real email delivery (OTP and magic link) on staging if email auth will be enabled.
4. Review production country-pack rows and fix the UK-to-New-York mismatch. Add a pack country/coordinate consistency guard or geocoder check if the owner wants automated validation.
5. Before enabling any proposed cap, wire `/api/score-and-filter` and `consume_quota` (legacy CLI paths) to `usage_ledger` so monthly and rolling caps see every accepted lead. Add a replay/retry test around signed score/sync paths.
6. Add a plan-file mode to the CLI or a `rentasweep plan` command once flags are agreed, so multi-dimension plans can be exported and resumed from the terminal.
7. Move discovery execution to a queue or durable step runner if staging jobs exceed request limits; persist partition progress per step and resume from the last completed partition.
8. Extend usage reporting in HQ (per-user ledger view, per-plan totals, provider cost view) and add owner-owned provider health checks that make a real minimal request when asked.
9. Complete accessibility pass with keyboard and screen reader on Discovery preview, HQ config, archive dialogs and audit cards, and finish mobile checks on real devices. Rerun an automated accessibility scan after the final UI edits.
10. Only after owner approval, apply commercial plan values and update pricing/FAQ copy and tests together.
