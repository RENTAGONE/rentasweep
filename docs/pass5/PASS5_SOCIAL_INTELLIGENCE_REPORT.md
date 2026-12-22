# Pass 5 Social Intelligence Report

## What is implemented
- `extractSocialProfiles(html, { observedAt })` in `audit_engine.js` scans audited public page HTML for links to public business profiles on Facebook, Instagram, LinkedIn, X/Twitter, YouTube and TikTok where domain patterns are recognized.
- Share/intent links (for example Facebook sharer links) and bare platform home links are skipped; profile links are grouped by platform and deduplicated.
- Each profile record includes: `platform`, `url`, `handle` when present, `source: "website_html"`, `verification: "public_link_found"`, `observed_at`, and an `activity` object.
- Default activity state is `not_checked` with the explicit note: "Public social activity was not checked. This is not a claim of inactivity."
- `assessSocialActivity(profiles, results)` returns an updated list without mutating core lead records. A provider result can mark a platform `observed_activity` with `last_activity_at` and `lookback_days`, or another bounded state; unobserved platforms remain `not_checked`.
- The lead payload and shaped API response include `social_profiles` and `social_activity`. Locked rows clear them. Discovery candidates include the same fields when the site was audited.
- Lead detail shows a "Social presence" section listing evidence and the limitation note; when no links were found it states that no links were found and that this is not a claim that the business has no social pages.

## What is not implemented or not claimed
- No social platform is logged into, scraped behind authentication, or bypassed. No private data is collected.
- No live social profile existence/activity check was performed in this pass because no permitted provider or credentials were configured; the activity module is modular and disabled by default.
- No engagement metrics, follower counts or business performance inferences are derived from social links.
- A broken or missing link is not labelled as inactivity; absence of a link on the audited page is only absence of evidence on that page.
- Platform terms and rate limits would need review before enabling any live social check provider.

## Verification
`tests/test_pass5.mjs` assertions cover: extraction of Facebook, Instagram and LinkedIn profile links while skipping sharer links; metadata (`source`, `verification`, `observed_at`); default `not_checked` activity note; observed versus not-checked activity through `assessSocialActivity`; empty list when no links exist; discovery and lead payload carrying social evidence; locked/absent values are not fabricated.
