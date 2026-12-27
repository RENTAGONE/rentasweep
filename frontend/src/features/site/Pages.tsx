import { useEffect, useState } from "react";
import { Link } from "../../router.tsx";
import { useSession } from "../../state/session.tsx";
import { Icon } from "../../ui/Icon.tsx";
import type { IconName } from "../../ui/Icon.tsx";

function PageHead({ eyebrow, title, lede, icon }: { eyebrow: string; title: string; lede: string; icon?: IconName }) {
  return (
    <header className="pub-hero">
      <span className="page-kicker">
        {icon ? <span className="page-ico" aria-hidden="true"><Icon name={icon} /></span> : null}
        <span className="eyebrow">{eyebrow}</span>
      </span>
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
        icon="dashboard"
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
        icon="activity"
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

import type { PlanCard } from "../../api/types.ts";

const FALLBACK_FEATURES: [string, string][] = [
  ["web_discovery", "Web discovery"],
  ["audits", "Website audits and findings"],
  ["proof_cards", "Proof Cards"],
  ["proof_branding", "Proof Card branding"],
  ["export", "CSV / JSON export"],
  ["scheduled_runs", "Scheduled discovery runs"],
  ["branches", "Branches, members and webhooks"],
];

const STATE_TEXT: Record<string, string> = { live: "Included", hold: "Paused", later: "Coming later", off: "Not included" };

function money(n: number): string {
  return n.toLocaleString("en-US");
}

function planState(plan: PlanCard, key: string): string {
  const explicit = plan.feature_states?.[key];
  if (explicit && STATE_TEXT[explicit]) return explicit;
  return plan.features?.[key] ? "live" : "off";
}

function limitLines(plan: PlanCard): string[] {
  const out: string[] = [];
  if (plan.allowance?.text) out.push(plan.allowance.text);
  else if (plan.limits?.daily_cap) out.push(`${plan.limits.daily_cap} leads per day`);
  else if (plan.limits?.monthly_cap) out.push(`${money(plan.limits.monthly_cap)} leads per month`);
  else out.push("No lead cap");
  if (plan.limits?.monthly_cap && plan.allowance?.window_hours) out.push(`${money(plan.limits.monthly_cap)} leads per calendar month cap`);
  if (plan.limits?.god_cap) out.push(`${money(plan.limits.god_cap)} GOD-TIER leads included`);
  return out;
}

function CapacityChart({ plans }: { plans: PlanCard[] }) {
  const values = plans.map((p) => (p.allowance?.unlimited ? null : p.allowance?.per_month ?? p.limits?.monthly_cap ?? 0));
  const max = Math.max(1, ...values.filter((v): v is number => typeof v === "number"));
  return (
    <section className="pub-section capacity-chart" aria-labelledby="capacity-h">
      <div className="row-between">
        <div>
          <h2 id="capacity-h">Monthly lead capacity</h2>
          <p className="small secondary">How much each plan can unlock in a month. Values come from the live plan limits.</p>
        </div>
      </div>
      <div className="capacity-bars">
        {plans.map((plan, i) => {
          const value = values[i];
          const unlimited = value === null;
          const pct = unlimited ? 100 : Math.max(3, Math.round(((value || 0) / max) * 100));
          return (
            <div className="capacity-row" key={plan.id}>
              <div className="capacity-label"><strong>{plan.name}</strong><span className="small muted">{plan.price}</span></div>
              <div className="capacity-track" role="img" aria-label={`${plan.name}: ${unlimited ? "no lead cap" : `${money(value || 0)} leads per month`}`}>
                <span style={{ width: `${pct}%` }} />
              </div>
              <div className="capacity-value">
                <strong>{unlimited ? "No cap" : `${plan.id === "FREE" ? "≈ " : ""}${money(value || 0)}` }</strong>
                <span className="small muted">{unlimited ? "fair use applies" : "leads / month"}</span>
              </div>
              <div className="capacity-cost small muted">
                {unlimited ? "Fair use" : plan.price_usd === 0 ? "Free" : plan.price_usd && value ? `$${((plan.price_usd / value) * 1000).toFixed(2)} per 1,000 leads` : ""}
              </div>
            </div>
          );
        })}
      </div>
      <p className="small muted">Free is an estimate from its rolling allowance. Paid plans start after payment is confirmed.</p>
    </section>
  );
}

export function Pricing() {
  const { config, status } = useSession();
  const pro = config?.prices?.PRO || "$29/mo";
  const agency = config?.prices?.AGENCY || "$79/mo";
  const serverPlans = config?.plans && config.plans.length ? config.plans : null;
  const featureRows: { key: string; label: string }[] = config?.features?.length
    ? config.features.map((f) => ({ key: f.key, label: f.label }))
    : FALLBACK_FEATURES.map(([key, label]) => ({ key, label }));
  const visibleFeatures = serverPlans
    ? featureRows.filter((f) => serverPlans.some((p) => planState(p, f.key) !== "off"))
    : featureRows;
  const fallbackPlans: PlanCard[] = [
    { id: "FREE", name: "Free", price: "$0", audience: "Try the full workflow on a small allowance.", allowance: { text: "15 leads every day", short: "15/day", per_month: 450, unlimited: false }, features: { web_discovery: true, audits: true, proof_cards: true, export: false, scheduled_runs: false, proof_branding: false, branches: false } },
    { id: "PRO", name: "Pro", price: pro, audience: "For freelancers who send proof-backed outreach every day.", allowance: { text: "1,500 leads a month", short: "1,500/mo", per_month: 1500, unlimited: false }, features: { web_discovery: true, audits: true, proof_cards: true, export: true, scheduled_runs: true, proof_branding: true, branches: false } },
    { id: "AGENCY", name: "Agency", price: agency, audience: "For agencies that manage branches, clients and more volume.", allowance: { text: "No lead cap (fair use applies)", short: "No cap", unlimited: true, per_month: null }, features: { web_discovery: true, audits: true, proof_cards: true, export: true, scheduled_runs: true, proof_branding: true, branches: true } },
  ];
  const plans = serverPlans || fallbackPlans;
  // A landing plan card links here as /pricing#plan-PRO. Highlight and scroll to that plan.
  const [picked, setPicked] = useState("");
  useEffect(() => {
    const readHash = () => {
      const m = /^#plan-(FREE|PRO|AGENCY)$/i.exec(window.location.hash || "");
      if (!m) { setPicked(""); return; }
      const id = m[1].toUpperCase();
      setPicked(id);
      const el = document.getElementById(`plan-${id}`);
      if (el) {
        const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "center" });
      }
    };
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);
  return (
    <div className="pub-main">
      <PageHead
        icon="card"
        eyebrow="Pricing"
        title="Plans that grow with your outreach."
        lede="Start free. Upgrade when you need more leads. Paid plans start only after payment is confirmed."
      />
      <section className="pub-section" aria-label="Plan comparison">
        {picked ? <p className="plan-picked-note"><Icon name="check" size={16} />Showing the {picked.charAt(0) + picked.slice(1).toLowerCase()} plan. Compare the other plans below or choose it in Billing.</p> : null}
        <div className="plan-cards">
          {plans.map((plan) => {
            const [priceMain, priceSuffix] = plan.price.includes("/") ? plan.price.split("/") : [plan.price, ""];
            return (
              <div key={plan.id} id={`plan-${plan.id}`} className={`plan-card${plan.id === "PRO" ? " plan-card-pro" : ""}${picked === plan.id ? " is-picked" : ""}`} aria-current={picked === plan.id ? "true" : undefined}>
                <div className="plan-top">
                  <div className="plan-title">
                    <span className="plan-name">{plan.name}</span>
                    {plan.id === "PRO" ? <span className="plan-flag">Most popular</span> : null}
                  </div>
                  <div className="plan-price"><strong>{priceMain}</strong>{priceSuffix ? <span>/{priceSuffix}</span> : null}</div>
                </div>
                {plan.audience ? <p className="plan-audience">{plan.audience}</p> : null}
                <div className="plan-allowance">
                  <span className="eyebrow">Lead allowance</span>
                  {limitLines(plan).map((line, i) => (
                    <span key={line} className={i === 0 ? "plan-allowance-main" : "plan-allowance-sub"}>{line}</span>
                  ))}
                </div>
                <ul className="plan-feats">
                  {visibleFeatures.map((f) => {
                    const state = planState(plan, f.key);
                    return (
                      <li key={f.key} className={`plan-feat is-${state}`}>
                        <span className="plan-feat-ico" aria-hidden="true">{state === "live" ? "✓" : state === "later" ? "→" : "-"}</span>
                        <span className="plan-feat-label">{f.label}</span>
                        {state !== "live" ? <span className="plan-feat-state">{STATE_TEXT[state] || STATE_TEXT.off}</span> : null}
                      </li>
                    );
                  })}
                </ul>
                <div className="plan-cta">
                  {plan.id === "FREE" ? (
                    status === "authed" ? <a className="btn" href="/workspace/overview">Open workspace</a> : config?.email_auth_enabled === false ? <Link to="/login" className="btn">Log in</Link> : <Link to="/signup" className="btn">Create account</Link>
                  ) : (
                    <a className="btn btn-primary" href={status === "authed" ? "/workspace/billing" : "/login?return=%2Fworkspace%2Fbilling"}>{status === "authed" ? "Choose in Billing" : "Log in to upgrade"}</a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="small muted">Live values from the server. These update when the owner changes a plan limit or feature.</p>
      </section>
      <CapacityChart plans={plans} />
      <section className="pub-section" aria-labelledby="pay-flow">
        <h2 id="pay-flow">How a paid plan starts</h2>
        <div className="steps">
          {[
            ["1", "Pick a plan", "Open Billing in your workspace and choose Pro or Agency."],
            ["2", "Send the payment", "Use one of the payment methods shown in Billing. Only send money to the account on the page."],
            ["3", "Add the transaction ID", "Paste the reference ID from your payment."],
            ["4", "Owner checks it", "The owner reviews the payment in Owner HQ and approves or rejects it."],
            ["5", "Your plan changes", "Only after approval. No card is charged here and nothing renews automatically."],
          ].map(([n, t, d]) => (
            <div className="step" key={n}>
              <span className="n">Step {n}</span>
              <h3>{t}</h3>
              <p className="secondary small">{d}</p>
            </div>
          ))}
        </div>
        <p className="small muted">Provider usage (Serper or SerpApi) is billed by the provider you connect. RentaSweep does not include provider credits.</p>
      </section>
      <section className="pub-section cta-band">
        <div>
          <h2>Start free</h2>
          <p className="secondary">{config?.email_auth_enabled === false ? "This deployment uses a login link. Log in if you already have an account." : "Create an account, verify your email, and run your first discovery."}</p>
        </div>
        <div className="row">
          {config?.email_auth_enabled === false ? <Link to="/login" className="btn btn-primary">Log in</Link> : <Link to="/signup" className="btn btn-primary">Create account</Link>}
          <Link to="/cli" className="btn">Get the CLI</Link>
          <Link to="/docs" className="btn">Read the docs</Link>
        </div>
      </section>
    </div>
  );
}
