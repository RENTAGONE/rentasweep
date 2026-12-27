// Legal and documentation copy for the public site. Keep the language plain and
// factual. Do not add company details, addresses or promises that the operator
// has not supplied. The `mail` marker renders the support mailto link.

export type Part = string | { mail: string };
export interface Block { h: string; p: Part[] }

export const PRIVACY: { title: string; blocks: Block[] } = {
  title: "Privacy policy",
  blocks: [
    { h: "What this service does", p: ["RentaSweep audits public business websites and helps you track outreach. It is operated by RENTAGONE (\"we\", \"us\"). This policy explains what we store, why we store it, and the choices you have."] },
    { h: "What we store", p: ["Account data: email address, name, plan, role, account status and paired devices. Lead data: business name, public listing details, public website address, phone numbers shown publicly, audit findings, your statuses, notes, tags, deal values and follow-up dates. You may also save API provider keys, which are stored encrypted and used only for your discovery runs. Optional owner security data: a password hash and an encrypted authenticator secret, if the owner sets them up."] },
    { h: "Public business data and Proof Cards", p: ["Audits read publicly reachable web pages and public business listing information. A Proof Card is a public web page for one audited business. It shows the business name, public audit findings and the friction score. It does not show your private notes, deal values, contact details or account email. Anyone with the link can view a Proof Card, and each view is counted on the server without a tracking cookie. A business owner or anyone acting for them can ask for a card to be removed using the link on the card or by emailing ", { mail: "support@rentasweep.com" }, ". Removal takes effect immediately and the old link stops showing the report."] },
    { h: "How we use it", p: ["To run your workspace, enforce plan limits, secure accounts, process manual upgrade requests, respond to support requests and keep an audit trail for account and owner actions. We do not sell personal data and we do not use it for advertising."] },
    { h: "Who sees it", p: ["You and the service operator. Anyone with a Proof Card link can see that card. Data goes to a webhook only if you set one up. Our hosting, database and email providers process data to run the service. If you choose paid discovery on the server, search queries go to the configured provider (for example Serper or SerpApi) under that provider's terms. If you paste a plan to the command line tool, the tool runs on your device and syncs results to your workspace."] },
    { h: "Do Not Contact and business opt out", p: ["Businesses on your Do Not Contact list are skipped by discovery and sweeps. A business can ask to be removed from outreach or from a Proof Card by emailing ", { mail: "support@rentasweep.com" }, ". We may ask for the card link or business name to find the record."] },
    { h: "Keeping and deleting data", p: ["Leads stay until you delete them or delete your account. Sessions expire, one-time sign-in codes expire, and expired device codes are cleaned up. When you delete a lead or your account, active data is removed from the live database. Backup copies and copies held by providers may remain for a limited period before they are overwritten. To delete your account, email ", { mail: "support@rentasweep.com" }, " from your account address."] },
    { h: "Your choices and rights", p: ["Depending on where you live, you may have the right to access, correct, export, delete or restrict the use of your personal data, and to object to certain processing. You can export leads from the workspace on plans that include export, update your name and lead data at any time, or email ", { mail: "support@rentasweep.com" }, ". You may also complain to your local data protection authority."] },
    { h: "Legal basis", p: ["We process account and lead data to perform our contract with you, to run and secure the service, and to meet legal obligations. Where consent is required, we ask for it before the processing that needs it."] },
    { h: "International transfers", p: ["Our providers may process data in countries other than yours. Where required, we rely on the safeguards those providers offer for international transfers."] },
    { h: "Children", p: ["RentaSweep is a business tool and is not directed to children under 16. Do not create an account or submit data if you are under 16."] },
    { h: "Security", p: ["Sessions use signed, HTTP-only cookies. Owner sign-in can use a password hash and a time-based authenticator code. No system is completely risk free. Tell us at ", { mail: "support@rentasweep.com" }, " if you believe an account was accessed without permission."] },
    { h: "Changes", p: ["We post updates on this page. If a change materially affects how we use personal data, we will make it clear on this page before it takes effect."] },
    { h: "Contact", p: ["For privacy questions or requests, email ", { mail: "support@rentasweep.com" }, "."] },
  ],
};

export const TERMS: { title: string; blocks: Block[] } = {
  title: "Terms of service",
  blocks: [
    { h: "The service", p: ["RentaSweep provides website audits, lead discovery and outreach tracking. It is operated by RENTAGONE. Findings are automated checks of public pages and may be wrong, incomplete or out of date. Check the evidence before you rely on a finding."] },
    { h: "What RentaSweep is not", p: ["RentaSweep does not send messages, make calls or run your outreach for you. It does not promise sales, rankings, traffic, revenue, legal compliance or a specific number of leads. A friction score describes observable website friction only. It is not a revenue or traffic estimate."] },
    { h: "Accounts and access", p: ["Keep your sign-in codes, device receipts, API keys and owner credentials private. You are responsible for activity under your account. Tell us promptly if a device or key is lost. The owner can sign in with the owner email, a password and an authenticator code, and can create test accounts in Owner HQ."] },
    { h: "Plans and manual subscriptions", p: ["Free, Pro and Agency plans are shown on the pricing page with the limits and features that apply at the time. Where a manual payment method is shown, you send the amount to the listed account, submit the transaction ID in your workspace, and the owner reviews it. A paid plan starts only after the owner approves the payment. Manual payments are one-time payments for the period described at checkout or by support. They do not renew automatically and we do not store card details. We may change plan prices or limits for future periods and will show the current values on the pricing page and in your workspace."] },
    { h: "Payment review and proof", p: ["We may ask for the sender name, amount, date or a screenshot to match a payment. Requests that cannot be matched may be rejected or left pending. Never send money to an account that is not listed on the pricing or billing page of this site."] },
    { h: "Refund policy", p: ["Ask within 14 days of your first payment, or within 7 days of a renewal, by emailing ", { mail: "support@rentasweep.com" }, ". Approved refunds are sent within 10 business days to the original payment method. The full policy is on the refund policy page."] },
    { h: "Acceptable use", p: ["Follow the law where you and your prospects are. Contact only businesses you have a lawful reason to contact. Follow Do Not Contact lists and opt-out requests. Do not use RentaSweep to send spam or unlawful messages. Do not attempt to bypass access controls, rate limits, paywalls or account limits. Do not audit private, password-protected or harmful pages, and do not resell access without our written permission. Do not upload unlawful content or another person's confidential data."] },
    { h: "Public Proof Cards", p: ["You choose which cards to share. A Proof Card is public to anyone with the link. If a business asks for removal, you must stop sharing the link. We may remove a card after a valid privacy or business request, and the link will stop working."] },
    { h: "Third-party providers and credits", p: ["If the server is connected to a paid search provider, the provider is named in your workspace and its use is billed by that provider. RentaSweep does not include provider credits. API keys you save must be yours and valid under the provider's terms. The command line tool can run in free mode without a paid provider."] },
    { h: "Your data", p: ["Your notes, statuses and pipeline stay yours. See the privacy policy for how we handle data and how to export or delete it."] },
    { h: "Account security and owner actions", p: ["The service owner can inspect accounts, adjust plans, cancel a paid plan back to Free, reset sessions, revoke devices and create test accounts. These actions are recorded in an owner audit trail. The owner account cannot be moved off its plan from the owner console."] },
    { h: "Suspension and ending", p: ["We may suspend or close accounts that break these terms, present a security or abuse risk, or fail to pay. Where reasonable, we will tell you why. You can stop using the service at any time and ask for account deletion."] },
    { h: "Warranty and liability", p: ["The service is provided as is and as available, as far as the law allows. We do not promise uninterrupted or error-free operation. To the extent permitted by law, we are not liable for indirect or consequential loss, lost profits, or decisions made from automated findings. Nothing in these terms limits liability that cannot be limited by law, or your mandatory consumer rights."] },
    { h: "Changes to these terms", p: ["We post updates on this page. Continued use after an update means you accept the updated terms."] },
    { h: "Contact", p: ["Questions about these terms: ", { mail: "support@rentasweep.com" }, "."] },
  ],
};

export const REFUND: { title: string; blocks: Block[] } = {
  title: "Refund policy",
  blocks: [
    { h: "Paid plans", p: ["RentaSweep paid plans are activated after the owner confirms your payment. The payment instructions shown at checkout or in your workspace tell you who receives the payment and by which method. RentaSweep does not store card details."] },
    { h: "Refund window", p: ["Ask within 14 days of your first payment, or within 7 days of a renewal, by emailing ", { mail: "support@rentasweep.com" }, "."] },
    { h: "How to ask", p: ["Email us from the address on your account and include your transaction ID or payment reference, the plan and the reason for the request. We may ask for details needed to find the payment, such as the sender name, amount or date."] },
    { h: "Processing approved refunds", p: ["Approved refunds are sent within 10 business days to the original payment method. Your bank or payment provider can take longer to show the credit."] },
    { h: "When a refund may be refused", p: ["We may refuse a refund where an account was suspended for breaking the terms, where the request is fraudulent or duplicates a previous refund, or where payment provider rules require it."] },
    { h: "Your legal rights", p: ["This policy does not limit any mandatory consumer rights you have under the law that applies to you."] },
    { h: "Questions", p: ["Email ", { mail: "support@rentasweep.com" }, " if anything about a payment or refund is unclear."] },
  ],
};

export const COOKIES: { title: string; blocks: Block[] } = {
  title: "Cookie policy",
  blocks: [
    { h: "Strictly necessary cookies", p: ["rs_session keeps you signed in to the workspace and public pages. It is signed, HttpOnly, Secure, SameSite=Lax and lasts up to 30 days. rs_admin_session keeps the owner console unlocked for up to 2 hours after you unlock it with your owner password, authenticator code or admin secret. It is HttpOnly, Secure, SameSite=Strict. These cookies are needed for sign-in and security."] },
    { h: "Storage on your device", p: ["Your browser stores a few preferences locally: rs_theme for the light or dark theme, rs_saved_views for lead list views you save, rs_default_country for the last country chosen in Discovery and rs_onboarding_dismissed for the workspace checklist. These stay on your device and are not sent to us as cookies."] },
    { h: "No advertising or analytics cookies", p: ["RentaSweep does not set advertising cookies or third-party analytics cookies. Proof Card view counts are recorded on the server without a cookie."] },
    { h: "Managing cookies", p: ["You can clear or block cookies in your browser settings. Blocking the sign-in cookies stops the workspace from staying signed in. Signing out clears the session cookies."] },
    { h: "More detail", p: ["The privacy policy explains what we store and why. For questions about cookies or storage, email ", { mail: "support@rentasweep.com" }, "."] },
  ],
};

// Changelog entries. Only real shipped changes; no invented dates.
export const CHANGELOG: { title: string; when: string; body: string }[] = [
  { title: "Phase 1 launch candidate | Owner HQ, CLI pairing and manual payments", when: "December 2026", body: "Manual payment flow with owner approval in HQ. Owner sign-in with password and authenticator setup. One-click CLI install and two-way device pairing. Discovery sends the exact plan to the CLI or runs it on a Pro+ schedule. Full country picker with Morocco. Public Proof Card removal and no-cache privacy fixes. Clearer terms, privacy and refund pages, plus copy-ready outreach and support templates." },
  { title: "v1.1.2 | Verification, export safety and DNC cleanup", when: "December 2026", body: "New signup accounts verify email before a session starts. CSV exports neutralize spreadsheet formula cells and keep phone numbers intact. DNC entries can be removed from Tools. CSV and JSON export are now included with Pro, Agency and Owner plans only. CLI installers use the source bundle, and the release docs and trackers are current." },
  { title: "Dual-Polarity Design System", when: "December 2026", body: "Dark Abyss and Light Pearl themes share one set of semantic tokens and accessible components." },
  { title: "Proof Cards", when: "December 2026", body: "Public Proof Cards render persisted audit findings for a lead and track views." },
  { title: "Worldwide Phone Waterfall", when: "December 2026", body: "Country-aware channel ordering and phone type checks separate direct mobile from reception lines." },
  { title: "v1.0.0 | Initial Public Release", when: "December 2026", body: "First public release of the website audit, lead workspace, and CLI." },
];
