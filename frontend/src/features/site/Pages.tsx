import { Link } from "../../router.tsx";
import { useSession } from "../../state/session.tsx";
import { Icon } from "../../ui/Icon.tsx";
import type { IconName } from "../../ui/Icon.tsx";

function PageHead({ eyebrow, title, lede }: { eyebrow: string; title: string; lede: string }) {
  return (
    <header className="pub-hero">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p className="lede">{lede}</p>
    </header>
  );
}

const CAPABILITIES: { icon: IconName; title: string; body: string }[] = [
  { icon: "search", title: "Web discovery", body: "Find local businesses by location, country and category from the workspace. The server runs the approved provider order and audit each public website with the same rules as the command line." },
  { icon: "scan", title: "Factual website audits", body: "Each audit returns a Conversion Friction Score from 0 to 100 with evidence for every finding. Higher means more friction. The score is not a revenue or traffic estimate." },
  { icon: "flame", title: "Money Leak explanations", body: "Findings explain observable friction in plain English, such as a missing call to action, no mobile viewport, or ad pixels without a conversion path. RentaSweep never invents financial figures." },
  { icon: "users", title: "Lead workspace", body: "Filter by friction, niche, channel and follow-up state. Add notes, tags, deal values and follow-up dates. Bulk actions cover status changes, Do Not Contact and deletion." },
  { icon: "proof", title: "Shareable Proof Cards", body: "Turn a real audit into a branded, mobile-first link you can send to a prospect. Views are counted. Private notes and account data stay out of the public card." },
  { icon: "globe", title: "Business profile intelligence", body: "Keep the listing profile URL, website, international phone number, social links found on the site, and the source of every observation. Missing data stays marked as unavailable." },
  { icon: "phone", title: "Conservative contact routing", body: "A number is classified as reception or mobile where evidence supports it. WhatsApp is offered only when the site provides a verified WhatsApp link. A mobile number alone is labelled WhatsApp unverified." },
  { icon: "terminal", title: "First-class CLI and TUI", body: "Run multi-lead sweeps on your own machine, audit sites, enforce Do Not Contact, export results and sync signed batches to the same workspace. Web workflows do not need the CLI running." },
  { icon: "shield", title: "Owner operations console", body: "A private, server-protected owner area for account oversight, provider status, job diagnostics, runtime flags, country packs, reports and an audit trail. It does not depend on a customer plan." },
];

const AUDIENCE = [
  ["Agencies", "Find local businesses with weak conversion paths, prioritise by evidence, and share a branded Proof Card with the decision maker."],
  ["Freelancers", "Build a focused list in one city and niche, keep notes and follow-ups in one place, and send a proof-backed first message."],
  ["Outbound sales teams", "Work a dense lead table with saved views, tags, Do Not Contact rules and CSV or JSON export on plans that include it."],
  ["B2B operators", "Audit public websites before a call and keep the evidence next to the lead record."],
];

export function Product() {
  const { config, status } = useSession();
  const pro = config?.prices?.PRO || "$29/mo";
  const agency = config?.prices?.AGENCY || "$79/mo";
  return (
    <div className="pub-main">
      <PageHead
        eyebrow="Product"
        title="Evidence-backed lead discovery for teams that sell websites and marketing services."
        lede="RentaSweep finds businesses, audits their public websites, explains conversion friction in plain English, and keeps every lead and follow-up in one workspace. It works worldwide and does not depend on one industry."
      />
      <section className="pub-section" aria-labelledby="prod-flow">
        <h2 id="prod-flow">Discover → inspect → audit → prioritise → contact → prove</h2>
        <div className="steps">
          {[
            ["1", "Discover", "Search a location and category from the workspace or run a sweep from the command line."],
            ["2", "Inspect", "Review the business listing, website, phone states and social links found on the public page."],
            ["3", "Audit", "Run a website audit with a 0 to 100 friction score, evidence and remediation guidance."],
            ["4", "Prioritise", "Sort by friction, filter with saved views, and tag the leads worth a personal message."],
            ["5", "Contact", "Generate a pitch template from the findings. RentaSweep does not send messages for you."],
            ["6", "Prove", "Share a Proof Card link with the real findings, then track status and follow-ups."],
          ].map(([n, t, d]) => (
            <div className="step" key={n}>
              <span className="n">Step {n}</span>
              <h3>{t}</h3>
              <p className="secondary small">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="pub-section" aria-labelledby="prod-cap">
        <h2 id="prod-cap">What is in the product</h2>
        <div className="feature-grid">
          {CAPABILITIES.map((c) => (
            <article className="feature-card" key={c.title}>
              <span className="feature-icon"><Icon name={c.icon} /></span>
              <h3>{c.title}</h3>
              <p className="secondary small">{c.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="pub-section" aria-labelledby="prod-aud">
        <h2 id="prod-aud">Who it is for</h2>
        <div className="feature-grid two">
          {AUDIENCE.map(([title, body]) => (
            <article className="feature-card" key={title}>
              <h3>{title}</h3>
              <p className="secondary small">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="pub-section" aria-labelledby="prod-honest">
        <h2 id="prod-honest">What RentaSweep does not claim</h2>
        <ul className="plain-list">
          <li>No invented revenue, ROI, traffic or ad spend figures. The audit explains observable friction only.</li>
          <li>No “WhatsApp Ready” label without a verified WhatsApp link on the public page.</li>
          <li>No claim that a social profile is inactive when it simply was not checked or could not be reached.</li>
          <li>Automated checks are not a complete accessibility or security certification. Review findings before you rely on them.</li>
          <li>No fabricated testimonials, customer logos or usage numbers on this site.</li>
        </ul>
      </section>

      <section className="pub-section cta-band" aria-labelledby="prod-cta">
        <div>
          <h2 id="prod-cta">Plans</h2>
          <p className="secondary">Free, Pro at {pro} and Agency at {agency}. Paid plans start only after payment is confirmed. You request an upgrade from inside your workspace.</p>
        </div>
        <div className="row">
          <Link to="/pricing" className="btn">Compare plans</Link>
          {status === "authed" ? <a className="btn btn-primary" href="/workspace/overview">Open workspace</a> : <Link to="/login" className="btn btn-primary">Log in</Link>}
        </div>
      </section>
    </div>
  );
}

export function HowItWorks() {
  return (
    <div className="pub-main">
      <PageHead
        eyebrow="How it works"
        title="A clear pipeline from a local search to a proof-backed conversation."
        lede="Two equal ways to work: the web workspace for discovery, triage and follow-up, and the command line tool for multi-lead sweeps and local exports. Both use the same scoring and Do Not Contact rules."
      />
      <section className="pub-section" aria-labelledby="hiw-web">
        <h2 id="hiw-web">Web workspace</h2>
        <div className="steps">
          {[
            ["1", "Discovery", "Choose a location, country and business category. Pick a result limit and mode. Hybrid uses paid providers first where server keys exist, then DuckDuckGo as the free fallback."],
            ["2", "Candidates", "Each candidate is deduplicated against your workspace and Do Not Contact list, then its public website is audited. Save one candidate or save all eligible candidates."],
            ["3", "Lead detail", "Open a lead to see the score, findings, business listing link, phone state, social links found on the site, notes, tags and follow-up schedule."],
            ["4", "Audits", "The Audits page groups leads by friction band and lets you re-run an audit. Each run is recorded in the lead audit history."],
            ["5", "Proof Cards", "Open or copy a shareable Proof Card. The public card shows the business, the score and the findings only."],
          ].map(([n, t, d]) => (
            <div className="step" key={n}>
              <span className="n">Step {n}</span>
              <h3>{t}</h3>
              <p className="secondary small">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="pub-section" aria-labelledby="hiw-cli">
        <h2 id="hiw-cli">Command line tool</h2>
        <p className="secondary">Install on macOS, Linux, Windows PowerShell or Android Termux. Pair the device from the terminal, run a sweep, then sync signed batches of up to 100 leads.</p>
        <pre className="code-block"><code>{`curl -fsSL ${typeof window !== "undefined" ? window.location.origin : "https://rentasweep.app"}/install.sh | sh
rentasweep login
rentasweep sweep --place "Your city" --niche "dentist" --limit 10 --free --yes
rentasweep sync`}</code></pre>
        <p className="small secondary">Without a paid provider key the tool uses Free Mode. <Link to="/docs">Read the setup guide</Link>.</p>
      </section>

      <section className="pub-section" aria-labelledby="hiw-score">
        <h2 id="hiw-score">Reading the score</h2>
        <p className="secondary">The Conversion Friction Score runs from 0 to 100. A higher score means more friction for the business and a stronger reason to reach out.</p>
        <div className="row">
          <span className="badge badge-critical"><Icon name="warn" size={16} />Critical: 70 and above</span>
          <span className="badge badge-amber"><Icon name="alert" size={16} />Amber: 40 to 69</span>
          <span className="badge badge-green"><Icon name="check" size={16} />Green: below 40</span>
        </div>
        <p className="small muted">Findings are automated checks of public HTML. They can be wrong. Check the evidence before you rely on it.</p>
      </section>

      <section className="pub-section" aria-labelledby="hiw-niche">
        <h2 id="hiw-niche">Industry-aware checks</h2>
        <p className="secondary">The audit engine has a versioned rule registry. Generic rules apply to every website. Niche rule sets add checks such as appointment access for clinics, menu and ordering paths for restaurants, listings and inquiry paths for real estate, cart and policy pages for e-commerce, booking and room information for hospitality, and services, credentials and team clarity for professional services.</p>
        <p className="small muted">Niche findings are heuristic checks. They are labelled with confidence and do not replace a human review.</p>
      </section>

      <section className="pub-section cta-band">
        <div>
          <h2>Try a public audit</h2>
          <p className="secondary">No account is needed to audit one website from the home page.</p>
        </div>
        <div className="row">
          <Link to="/" className="btn btn-primary">Audit a website</Link>
          <Link to="/pricing" className="btn">See plans</Link>
        </div>
      </section>
    </div>
  );
}

export function Pricing() {
  const { config } = useSession();
  const pro = config?.prices?.PRO || "$29/mo";
  const agency = config?.prices?.AGENCY || "$79/mo";
  const rows: [string, string, string, string][] = [
    ["Lead allowance", "15 unlocked leads per rolling UTC day", "1,500 per calendar month", "Unlimited"],
    ["Web discovery", "Included", "Included", "Included"],
    ["Website audits and findings", "Included", "Included", "Included"],
    ["Proof Cards", "Included", "Included with your branding", "Included with your branding"],
    ["CSV / JSON export", "Not included", "Included", "Included"],
    ["Paid provider discovery", "If the server has a provider key", "If the server has a provider key", "If the server has a provider key"],
    ["Agency profile and branches", "Not included", "Branding and booking link", "Branches, members, API key and webhooks"],
    ["Parallel devices (CLI pairing)", "2 by default", "2 by default", "2 by default; the owner can change the limit"],
    ["Referral credits", "Included", "Included", "Included"],
  ];
  return (
    <div className="pub-main">
      <PageHead
        eyebrow="Pricing"
        title="Simple plans. Paid features start only after payment is confirmed."
        lede="Free lets you test the whole workflow with a daily allowance. Pro adds volume, export and Proof Card branding. Agency adds branch and client tools."
      />
      <section className="pub-section" aria-label="Plan comparison">
        <div className="table-wrap panel panel-flush">
          <table className="tbl plan-table">
            <caption className="sr-only">Plan comparison</caption>
            <thead>
              <tr><th scope="col">Feature</th><th scope="col">Free</th><th scope="col">Pro <span className="muted">{pro}</span></th><th scope="col">Agency <span className="muted">{agency}</span></th></tr>
            </thead>
            <tbody>
              {rows.map(([f, a, b, c]) => (
                <tr key={f}><th scope="row">{f}</th><td>{a}</td><td>{b}</td><td>{c}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small secondary">Prices shown come from the live server configuration. Payment methods shown in your workspace are the methods that are currently configured. A plan change happens only after the owner confirms the payment.</p>
        <p className="small muted">Provider usage is billed by the provider you configure on the server (Serper or SerpApi). RentaSweep does not include provider credits.</p>
      </section>
      <section className="pub-section cta-band">
        <div>
          <h2>Start with the free allowance</h2>
          <p className="secondary">{config?.email_auth_enabled === false ? "Account creation needs email delivery on this deployment. Use the public audit or log in if you already have an account." : "Create an account with your email, verify the code, and your workspace is ready."}</p>
        </div>
        <div className="row">
          {config?.email_auth_enabled === false ? <Link to="/login" className="btn btn-primary">Log in</Link> : <Link to="/signup" className="btn btn-primary">Create account</Link>}
          <Link to="/docs" className="btn">Read the docs</Link>
        </div>
      </section>
    </div>
  );
}
