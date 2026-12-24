# RentaSweep Cookie and Storage Notice

Review draft for legal counsel. NOT reviewed and NOT approved for publication.
Prepared from source inspection on 2026-12-23. Verify against the production build and network log before publication.

## 1. Summary

RentaSweep sets two strictly necessary authentication cookies and uses browser local storage for a few preferences. Product code does not set advertising cookies or third-party analytics cookies. Proof Card pages request fonts from Google, which discloses the visitor IP address to Google.

## 2. Cookies set by RentaSweep

| Name | Category | Purpose | Set by | Duration | Flags |
| --- | --- | --- | --- | --- | --- |
| `rs_session` | Strictly necessary | Keeps a user signed in to the workspace and public pages; signed value binds the user id and a session nonce | Worker after email verification, magic link, or device approval | Up to 30 days | HttpOnly, Secure, SameSite=Lax, Path=/ |
| `rs_admin_session` | Strictly necessary | Keeps Owner HQ unlocked after an admin unlock; signed value binds user id, expiry, session epoch and nonce | Worker on successful HQ unlock | Up to 2 hours | HttpOnly, Secure, SameSite=Strict, Path=/ |

Signing out clears both cookies and records a revocation marker for the presented session nonce so a copied cookie stops working.

No other cookies are set by Worker code. [OWNER TO CONFIRM: production response headers and any Cloudflare or hosting feature that adds cookies.]

## 3. Browser local storage

| Key | Where used | Purpose | Contains personal data? |
| --- | --- | --- | --- |
| `rs_theme` | Public site, workspace, Proof Cards | Remembers light or dark theme | No |
| `rs_saved_views` | Workspace lead lists | Saves named lead list filters on the device | Filter text only; may contain a country or search term |
| `rs_default_country` | Workspace settings and discovery | Remembers a country preference on the device | Text entered by the user |
| `rs_onboarding_dismissed` | Workspace overview | Remembers that the checklist was dismissed | No |
| `rs_email` | Legacy shared helper `ui.js` (Owner HQ and legacy pages) | Adds an email hint to API calls when present | Email; the built React pages do not set this key. [OWNER TO CONFIRM: clear if unused or remove from `ui.js` before publication.] |

Session storage is not used by product code for account data. Service worker `/sw.js` caches only `/offline`, `/styles.css`, `/ui.js` and `/icon.svg`. It does not cache API responses.

## 4. Third-party requests

- Proof Card pages at `/p/:id` load stylesheets and fonts from `fonts.googleapis.com` and `fonts.gstatic.com`. The browser sends the visitor IP address and request headers to Google. No cookie is set by this request in product code, but it is a third-party request that may require disclosure or a consent analysis in some markets.
- The built public site and workspace do not link Google Fonts.
- No analytics, tag manager, advertising pixel, session recording or error-monitoring script is wired in product code.
- A customer-configured webhook is called from the server, not from the visitor browser.

## 5. Proof Card view counting

On a GET request to a Proof Card from a non-bot user agent, the Worker increments `proof_views` and sets `last_viewed_at` and `hot_view` on the lead row. It does not store a cookie, IP address or per-view log for this counter. Bot user agents are ignored. If the lead owner is on an AGENCY or OWNER plan with a webhook URL, the Worker sends a `proof.viewed` event to that webhook with the proof id, business name and time.

## 6. Your controls

- Clear or block cookies in your browser. Blocking `rs_session` prevents stay-signed-in access to the workspace.
- Clear local storage to reset preferences and saved views.
- Signing out clears session cookies.
- Where consent is required for any future non-essential technology, it must be obtained before that technology runs, with an equally prominent reject option and easy withdrawal. RentaSweep currently does not run non-essential product cookies, but Google Fonts on Proof Cards needs a legal decision. [OWNER TO CONFIRM: self-host fonts or add disclosure/consent.]

## 7. Contact

[OWNER TO SUPPLY: monitored privacy email address].

## Publication checklist

- Run a production page scan for public pages, workspace, HQ and Proof Cards.
- Confirm cookie flags and lifetimes from live response headers.
- Decide on Google Fonts self-hosting or disclosure.
- Confirm `rs_email` in `ui.js` is removed or disclosed.
- Add this notice link to the footer and privacy policy after approval.
