// Legal and documentation copy ported VERBATIM from the legacy pages
// (cloudflare_app/public/privacy.html, terms.html, docs.html, changelog.html).
// RS-02 18.4: do not paraphrase policy text without product-owner approval.
// The `mail` marker renders the legacy mailto link at that position.

export type Part = string | { mail: string };
export interface Block { h: string; p: Part[] }

export const PRIVACY: { title: string; blocks: Block[] } = {
  title: "Privacy policy",
  blocks: [
    { h: "What this service does", p: ["RentaSweep audits public business websites and helps you track outreach."] },
    { h: "What we store", p: ["Account data: email, name, plan and paired devices. Lead data: business details, audit findings, your statuses, notes and deal values. On your device: your email, theme, a pending audit and any discovery API key you save."] },
    { h: "How we use it", p: ["To run your workspace, enforce plan limits, secure accounts and handle payments."] },
    { h: "Who sees it", p: ["You and the service operator. Anyone with a Proof Card link can view that card. Data goes to a webhook only if you set one up. Our hosting and payment providers process data to run the service."] },
    { h: "Do Not Contact and business opt out", p: ["A business can ask to be removed by emailing ", { mail: "support@rentasweep.com" }, "."] },
    { h: "Keeping and deleting data", p: ["You can delete leads in your workspace. To delete your account, email ", { mail: "support@rentasweep.com" }, "."] },
    { h: "Security", p: ["Sessions use secure, HTTP-only cookies. No system is risk free."] },
    { h: "Changes", p: ["We post updates on this page."] },
  ],
};

export const TERMS: { title: string; blocks: Block[] } = {
  title: "Terms of service",
  blocks: [
    { h: "The service", p: ["Website audits and outreach tracking. Findings are automated and may be wrong. Check them before you rely on them."] },
    { h: "Accounts and access", p: ["Keep your sign-in codes and devices private."] },
    { h: "Plans and manual subscriptions", p: ["Paid plans start after we confirm your payment."] },
    { h: "Refund policy", p: ["Ask within 14 days of your first payment, or within 7 days of a renewal, by emailing ", { mail: "support@rentasweep.com" }, ". Approved refunds are sent within 10 business days."] },
    { h: "Acceptable use", p: ["Follow the law where you and your prospects are. No spam. Respect opt outs."] },
    { h: "Your data", p: ["Your notes and pipeline stay yours. See the privacy policy."] },
    { h: "Suspension and ending", p: ["We may suspend accounts that break these terms."] },
    { h: "Warranty and liability", p: ["The service is provided as is, as far as the law allows."] },
    { h: "Changes to these terms", p: ["We post updates on this page."] },
  ],
};

// Changelog entries. Only real shipped changes; no invented dates.
export const CHANGELOG: { title: string; when: string; body: string }[] = [
  { title: "v1.1.2 | Verification, export safety and DNC cleanup", when: "December 2026", body: "New signup accounts verify email before a session starts. CSV exports neutralize spreadsheet formula cells and keep phone numbers intact. DNC entries can be removed from Tools. CLI installers use the source bundle, and the release docs and trackers are current." },
  { title: "Dual-Polarity Design System", when: "December 2026", body: "Dark Abyss and Light Pearl themes share one set of semantic tokens and accessible components." },
  { title: "Proof Cards", when: "December 2026", body: "Public Proof Cards render persisted audit findings for a lead and track views." },
  { title: "Worldwide Phone Waterfall", when: "December 2026", body: "Country-aware channel ordering and phone type checks separate direct mobile from reception lines." },
  { title: "v1.0.0 | Initial Public Release", when: "December 2026", body: "First public release of the website audit, lead workspace, and CLI." },
];
