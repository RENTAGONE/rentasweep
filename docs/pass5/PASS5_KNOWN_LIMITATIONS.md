# Pass 5 Known Limitations

## Environment and verification limits
- Cloudflare staging and production were not touched. No `CLOUDFLARE_API_TOKEN`, account id, real D1 database, DNS change or secret change was available. Staging deploy, real D1 migrations, real OWNER `/hq` on Cloudflare and production routing are NOT VERIFIED.
- All provider, email, page fetch and social checks in automated tests are local mocks/fixtures. No live Serper, SerpApi, Resend, Brevo or social platform verification was performed.
- The canonical Master Project Vault was not present in this checkout/context. Pass 5 therefore did not update it and did not create a competing vault. A reconciled owner update should be applied to the vault by the owner or in a future session with vault access.
- Firefox, WebKit, physical iOS/Android devices, screen readers, Windows/macOS/Termux installers and real terminal TUI sessions were not tested.
- Production deployment, commit and push were not performed; the worktree is dirty on branch `freebuff/5e57152988fded2a0f00c4c5` at HEAD `b9b455a`.

## Product limitations
- Owner HQ rules and country packs are read-only. Rule enable/disable, niche mapping edits, preview, approval and rollback are not implemented because no safe versioned mutation store exists. Runtime config overrides and existing user/triage controls remain functional.
- Social activity intelligence is modular but not enabled live. All activity defaults to `not_checked`; no profile existence, posting or engagement check was executed.
- Niche checks are heuristic wording checks. They are not quality, clinical, legal, financial or security certifications and can produce false positives or false negatives. Rule copy and detection are versioned in code only (v8.0.0).
- Audit checks cover the main page HTML fetched by the existing audit fetcher; deep-page crawl coverage, JavaScript-rendered content and full accessibility/security certification are not provided.
- Discovery uses the existing approved providers and fallback. Real provider limits, paid usage, latency and candidate shape against live APIs were not verified.
- Phone normalization/classification relies on the existing phone library data; numbers that cannot be proven valid remain `UNCLASSIFIED`. A verified WhatsApp state requires explicit page evidence, so a business that uses WhatsApp without linking it on its website remains unverified by design.
- Re-audit history stores the last 10 snapshots per lead. It is not an unlimited immutable audit log.
- Proof Card sharing is link-based per existing design; revocation/expiry were not expanded in this pass.
- Saved views and theme/default-country preferences are stored in the browser only and do not sync across devices or accounts.
- Signup for an existing email still returns the existing-account message and plan for contract and regression compatibility. This can confirm account existence to someone who knows the email. Owner decision recommended for further hardening.
- Upgrade/payment flows depend on the existing configured rails and admin approval; no new payment provider or real payment verification was added.
- The owner logo was recreated as clean SVG variants from the visual reference. Pixel-exact comparison with the uploaded reference bitmap and full visual review in all contexts remain an owner review item.
- A full axe/WCAG automated scan, 360/768 responsive screenshot matrix, light theme visual review and keyboard/screen-reader passes were not completed for Pass 5.

## Known issues fixed during Pass 5 verification
- A JavaScript syntax error in the first HQ Jobs implementation broke all HQ handlers; rewritten cleanly and covered by an automated inline script compile check.
- The dev server's public path set did not include the three new public routes, causing local 404 responses; corrected and verified.
- Discovery candidate audits were initially adding `DIRECT_MOBILE` to the generic candidate defect list, changing baseline candidate findings; corrected to preserve Pass 4 behavior while still returning phone state.
- Direct lead links outside the current page initially showed "not in this view"; replaced with `/api/leads/:id` fetch and a clear not-available dialog for missing/foreign ids.
- The generated OG card badge text overlapped adjacent copy; SVG layout corrected and PNG re-rendered.
