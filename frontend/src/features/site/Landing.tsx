import { useEffect, useRef, useState } from "react";
import { Link } from "../../router.tsx";
import { sandboxAudit } from "../../api/endpoints.ts";
import type { SandboxResponse } from "../../api/types.ts";
import { Banner, Button, ErrorBanner, ScoreBadge, TextField } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { useSession } from "../../state/session.tsx";
import { normaliseWebsiteInput } from "../../lib/safeUrl.ts";
import { SCORE_POLARITY_NOTE } from "../../lib/score.ts";
import { BrandMark } from "../../ui/Brand.tsx";
import { ApiError } from "../../lib/errors.ts";

function leakLabel(code: unknown): string {
  const text = String(code ?? "").trim();
  return text ? text.replace(/_/g, " ").toLowerCase() : "Finding";
}

function AuditBox({ inputRef }: { inputRef: React.RefObject<HTMLInputElement> }) {
  const [url, setUrl] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<SandboxResponse | null>(null);
  const [host, setHost] = useState("");
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const run = async () => {
    if (busy) return; // prevent duplicate submission while a request is in flight
    const check = normaliseWebsiteInput(url);
    if (!check.ok) {
      setFieldError(check.reason);
      inputRef.current?.focus();
      return;
    }
    setFieldError("");
    setError(null);
    setResult(null);
    setBusy(true);
    abort.current = new AbortController();
    try {
      const res = await sandboxAudit(check.value, { signal: abort.current.signal, timeoutMs: 60000 });
      setHost(check.value);
      setResult(res);
    } catch (err) {
      if (abort.current?.signal.aborted) return;
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const audit = result?.audit;
  const real = result?.ok === true && result.live === true && result.sample !== true && audit && typeof audit.friction_score === "number";
  return (
    <section className="audit-box" aria-labelledby="audit-h" id="audit">
      <div>
        <span className="pub-heading"><span className="eyebrow">Free check</span><h2 id="audit-h">Audit a website</h2></span>
        <p className="secondary small" style={{ marginTop: 8 }}>
          Enter a business website. RentaSweep checks the public page and returns its Conversion Friction Score and findings. No account needed.
        </p>
      </div>
      <form
        className="audit-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <TextField label="Website address" required value={url} onChange={setUrl} inputRef={inputRef} inputMode="url" autoComplete="url" placeholder="example.com" error={fieldError} help="Only http and https addresses are supported." />
        <Button variant="primary" type="submit" loading={busy} icon="scan">{busy ? "Checking the website" : "Run audit"}</Button>
      </form>
      <div aria-live="polite">
        {busy ? (
          <div className="stack-sm" role="status" aria-label="Audit in progress">
            <p className="secondary small">Checking the website. This can take a little while.</p>
            <div className="bar" aria-hidden="true"><span style={{ width: "60%", animation: "auditPulse 1.2s ease-in-out infinite alternate" }} /></div>
          </div>
        ) : null}
        {error ? <ErrorBanner error={error} onRetry={() => void run()} /> : null}
        {result && !real && !error ? (
          <Banner tone="warning" title="No audit result was returned">
            The audit service did not return a score for that address. Nothing was saved. Try again or check the address.
          </Banner>
        ) : null}
        {real && audit ? (
          <div className="stack" style={{ marginTop: 4 }}>
            <div className="row-between">
              <div>
                <div className="small muted">Audited</div>
                <div className="wrap-any" style={{ fontWeight: 600 }}>{host}</div>
              </div>
              <ScoreBadge raw={audit.friction_score} big />
            </div>
            <p className="small muted">{SCORE_POLARITY_NOTE} Findings are automated and may be wrong. Check them before relying on them.</p>
            {audit.leak_summary ? <p className="secondary">{audit.leak_summary}</p> : null}
            {Array.isArray(audit.money_leaks) && audit.money_leaks.length > 0 ? (
              <div>
                <h3 style={{ marginBottom: 8 }}>Findings ({audit.money_leaks.length})</h3>
                <ul className="leak-list">
                  {audit.money_leaks.map((l, i) => (
                    <li key={`${String(l.code)}-${i}`} className="leak">
                      <div style={{ fontWeight: 600, textTransform: "capitalize" }}>{leakLabel(l.code)}</div>
                      {l.impact !== undefined && l.impact !== null && String(l.impact) !== "" ? <div className="small secondary wrap-any">Impact: {String(l.impact)}</div> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="small secondary">No individual findings were returned for this address.</p>
            )}
            <Banner tone="info" title="Want to keep leads and audits in a workspace?">
              A free account gives you a workspace for leads, pitch templates and follow-ups. This audit result is not carried into a new account, so you may need to run it again after signing up.
              <div className="banner-actions">
                <Link to="/signup" className="btn btn-primary">Create account</Link>
              </div>
            </Banner>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Preview() {
  // An illustrative layout only: real column names and labels, no businesses, scores or counts.
  const cols = ["Business", "Conversion Friction Score", "Contact route", "Status"];
  return (
    <div className="preview-frame" role="img" aria-label="Illustrative layout of the lead list. No real businesses or scores are shown.">
      <div className="preview-label"><Icon name="info" size={16} />Illustrative layout. No real businesses, scores or counts.</div>
      <div style={{ padding: 16 }} className="stack-sm" aria-hidden="true">
        <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1.2fr 1.4fr 0.8fr", gap: 8, fontSize: 12, color: "var(--t-muted)", fontWeight: 650 }}>
          {cols.map((c) => <span key={c}>{c}</span>)}
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "1.3fr 1.2fr 1.4fr 0.8fr", gap: 8, alignItems: "center", padding: "8px 0", borderTop: "1px solid var(--b-subtle)" }}>
            <div className="skel" style={{ height: 12, width: `${70 - i * 12}%` }} />
            <div className="row" style={{ gap: 6 }}>
              <div className="skel" style={{ height: 12, width: 24 }} />
              <span className={`badge ${["badge-critical", "badge-amber", "badge-green"][i]}`}>{["Critical", "Amber", "Green"][i]}</span>
            </div>
            <span className="small secondary">{["VERIFIED WHATSAPP: WhatsApp Ready", "RECEPTION / LANDLINE: Call Only", "Contact route not verified"][i]}</span>
            <div className="skel" style={{ height: 12, width: "60%" }} />
          </div>
        ))}
      </div>
    </div>
  );
}

function ProofMock() {
  // Illustrative only: no business name, score or count is shown as real data.
  return (
    <div className="proof-mock" role="img" aria-label="Illustrative Proof Card layout. No real business, score or counts are shown.">
      <div className="proof-mock-bar">
        <span className="proof-mock-brand"><BrandMark size={24} />RentaSweep</span>
        <span className="proof-mock-tag">Illustrative Proof Card</span>
      </div>
      <div className="proof-mock-hero">
        <div className="grow">
          <div className="skel" style={{ height: 20, width: "62%", marginBottom: 10 }} />
          <div className="skel" style={{ height: 11, width: "40%" }} />
          <p className="proof-mock-sub" style={{ marginTop: 10 }}>Public audit brief. No real business, score or counts are shown.</p>
        </div>
        <div className="proof-gauge" aria-hidden="true">
          <svg viewBox="0 0 104 104" width="104" height="104" focusable="false">
            <circle className="proof-gauge-track" cx="52" cy="52" r="42" />
            <circle className="proof-gauge-fill" cx="52" cy="52" r="42" strokeDasharray="198 264" />
          </svg>
          <div className="proof-gauge-label"><strong>/100</strong><span>Friction</span></div>
        </div>
      </div>
      <ul className="proof-mock-findings">
        {[["01", "No clear call to action"], ["02", "No mobile viewport tag"], ["03", "No click to call link"]].map(([n, label]) => (
          <li key={n}><span className="n">{n}</span><span>{label}</span></li>
        ))}
      </ul>
      <div className="proof-mock-foot">
        <span>View count and private notes stay off the card.</span>
        <span className="proof-mock-cta">Book a call <Icon name="right" size={16} /></span>
      </div>
    </div>
  );
}

const FAQ: { q: string; a: React.ReactNode }[] = [
  { q: "Does RentaSweep send messages for me?", a: "No. It prepares pitch templates from the audit findings. You copy them and send them yourself." },
  { q: "Where does the score come from?", a: "From an automated check of the business's public website. Findings can be wrong, so check them before you rely on them." },
  { q: "How do I find leads in bulk?", a: <>Use the Discovery page in your workspace, or run multi-lead sweeps from the RentaSweep command line tool. See <Link to="/docs">Docs</Link> and <Link to="/how-it-works">How it works</Link>.</> },
  { q: "Does a mobile number mean WhatsApp is available?", a: "No. RentaSweep shows a WhatsApp action only when the business website provides a verified WhatsApp link. Otherwise a mobile number is shown as WhatsApp unverified and you get a normal call action." },
  { q: "Is there a free plan?", a: <>Yes. Free gives you 15 leads every day with website audits, findings and Proof Cards. Paid plans start only after payment is confirmed. <Link to="/pricing">See plans</Link>.</> },
  { q: "How does a paid plan start?", a: "Choose a plan, send the payment using the details shown in Billing, then add the transaction ID. The owner reviews it in Owner HQ. Your plan changes only after approval. No card is stored and nothing renews automatically." },
];

function splitPrice(price: string): [string, string] {
  return price.includes("/") ? [price.split("/")[0], price.split("/")[1]] : [price, ""];
}

export function Landing() {
  const { config } = useSession();
  const auditInput = useRef<HTMLInputElement>(null);
  const pro = config?.prices?.PRO || "$29/mo";
  const agency = config?.prices?.AGENCY || "$79/mo";
  const canSignup = config?.email_auth_enabled !== false;
  const focusAudit = () => {
    document.getElementById("audit")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    auditInput.current?.focus({ preventScroll: true });
  };
  const serverPlans = config?.plans && config.plans.length ? config.plans : null;
  const plans = serverPlans || [
    { id: "FREE", name: "Free", price: "$0", audience: "Try the full workflow on a small allowance.", allowance: { text: "15 leads every day" } },
    { id: "PRO", name: "Pro", price: pro, audience: "For freelancers who send proof-backed outreach every day.", allowance: { text: "1,500 leads a month" } },
    { id: "AGENCY", name: "Agency", price: agency, audience: "For agencies that manage branches, clients and more volume.", allowance: { text: "No lead cap (fair use applies)" } },
  ];
  const planLine = (p: (typeof plans)[number]) => p.allowance?.text || (p.limits?.daily_cap ? `${p.limits.daily_cap} leads per day` : p.limits?.monthly_cap ? `${p.limits.monthly_cap.toLocaleString("en-US")} leads per month` : p.audience || "See the plan for limits.");
  return (
    <div className="pub-main">
      <section className="hero hero-v2" aria-labelledby="hero-h">
        <div className="hero-copy">
          <span className="hero-badge"><span className="hero-dot" aria-hidden="true" />Website audit and lead workspace</span>
          <h1 id="hero-h">Find businesses whose websites are <span className="hero-mark">costing them customers.</span></h1>
          <p className="lede">
            RentaSweep audits a business website, scores its Conversion Friction, and helps you prepare outreach backed by findings you can show.
          </p>
          <div className="hero-cta">
            {canSignup ? <Link to="/signup" className="btn btn-primary btn-lg">Create account</Link> : null}
            <Button size="lg" icon="scan" onClick={focusAudit}>Audit a website</Button>
          </div>
          {!canSignup && config ? <p className="small secondary">Account creation is unavailable because email verification is not configured on this deployment. The public website audit still works.</p> : null}
          <dl className="hero-facts">
            <div><dt>0 to 100</dt><dd>Conversion Friction Score with evidence for every finding</dd></div>
            <div><dt>No account</dt><dd>Needed to run one public website audit</dd></div>
            <div><dt>No card stored</dt><dd>Paid plans start only after manual payment review</dd></div>
          </dl>
        </div>
        <Preview />
      </section>

      <AuditBox inputRef={auditInput} />

      <section aria-labelledby="how-h" className="stack">
        <div className="pub-heading"><span className="eyebrow">Process</span><h2 id="how-h">How it works</h2></div>
        <div className="steps steps-v2">
          {[
            ["1", "Discover", "Run discovery in the web workspace by location and category, or sweep from the command line tool on your own machine. Leads land in one workspace."],
            ["2", "Inspect", "Review each lead's website audit, its Conversion Friction Score and the findings behind it."],
            ["3", "Prepare outreach", "Generate pitch templates from the findings, then copy them. RentaSweep does not send messages for you."],
            ["4", "Follow up", "Track status and follow-ups, and share a Proof Card link where it helps the conversation."],
          ].map(([n, t, d]) => (
            <div className="step" key={n}>
              <span className="n">Step {n}</span>
              <h3>{t}</h3>
              <p className="secondary small">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="proof-h" className="land-proof">
        <div className="land-proof-copy">
          <div className="pub-heading"><span className="eyebrow">Proof Cards</span><h2 id="proof-h">Send the proof, not a pitch.</h2></div>
          <p>Turn a real website audit into a clean public link. The prospect sees the score, the findings and what to fix. You keep your notes, deal values and contact details private.</p>
          <ul className="land-proof-points">
            <li><Icon name="check" /><span><strong>Real findings only.</strong> The card renders the saved audit for that lead, not a template.</span></li>
            <li><Icon name="check" /><span><strong>Views counted.</strong> See when a prospect opens the card without a tracking cookie.</span></li>
            <li><Icon name="check" /><span><strong>Private by default.</strong> You choose which leads get a card. A business can ask for removal at any time.</span></li>
          </ul>
          <div className="row">
            {canSignup ? <Link to="/signup" className="btn btn-primary">Create a Proof Card</Link> : null}
            <Link to="/how-it-works" className="btn">See the full flow</Link>
          </div>
        </div>
        <ProofMock />
      </section>

      <section aria-labelledby="score-h" className="stack">
        <div className="pub-heading"><span className="eyebrow">Scoring</span><h2 id="score-h">Reading the Conversion Friction Score</h2></div>
        <p className="secondary" style={{ maxWidth: "70ch" }}>
          The score runs from 0 to 100. A higher score means more friction, which is worse for the business and a stronger reason to reach out. It comes from an automated audit and is not a revenue estimate.
        </p>
        <div className="row">
          <span className="badge badge-critical"><Icon name="warn" size={16} />Critical: 70 to 100</span>
          <span className="badge badge-amber"><Icon name="alert" size={16} />Amber: 40 to 69</span>
          <span className="badge badge-green"><Icon name="check" size={16} />Green: below 40</span>
        </div>
      </section>

      <section aria-labelledby="plans-h" className="stack">
        <div className="pub-heading"><span className="eyebrow">Pricing</span><h2 id="plans-h">Plans</h2></div>
        <p className="secondary" style={{ maxWidth: "68ch" }}>Pick a plan to open its full card, limits and lead capacity. Paid plans start after your payment is confirmed. You request an upgrade from inside your workspace.</p>
        <div className="land-plans">
          {plans.map((p) => {
            const [main, suffix] = splitPrice(p.price);
            return (
              <a key={p.id} href={`/pricing#plan-${p.id}`} className={`land-plan${p.id === "PRO" ? " is-pro" : ""}`} aria-label={`See the ${p.name} plan details on the pricing page`}>
                <span className="land-plan-top">
                  <span className="land-plan-name">{p.name}</span>
                  {p.id === "PRO" ? <span className="land-plan-flag">Most popular</span> : null}
                </span>
                <span className="land-plan-price"><strong>{main}</strong>{suffix ? <span>/{suffix}</span> : null}</span>
                <span className="land-plan-allow">{planLine(p)}</span>
                <span className="land-plan-cta"><span>See the {p.name} plan</span><Icon name="right" size={16} /></span>
                <span className="sr-only">Opens pricing page, plan {p.name}</span>
              </a>
            );
          })}
        </div>
        <div className="land-plans-foot">
          <Link to="/pricing" className="btn btn-primary">Compare all plans <Icon name="right" size={16} /></Link>
          <Link to="/cli" className="btn">Get the CLI</Link>
          <span className="small muted">No card is stored. Paid plans start only after payment review.</span>
        </div>
      </section>

      <section aria-labelledby="faq-h" className="stack">
        <div className="pub-heading"><span className="eyebrow">FAQ</span><h2 id="faq-h">Questions</h2></div>
        <div className="faq-list">
          {FAQ.map((f, i) => (
            <details key={f.q} className="faq-item" name="landing-faq" open={i === 0}>
              <summary>
                <span>{f.q}</span>
                <span className="faq-ico" aria-hidden="true"><Icon name="down" size={16} /></span>
              </summary>
              <div className="faq-body"><p>{f.a}</p></div>
            </details>
          ))}
        </div>
      </section>

      <section className="cta-band" aria-labelledby="end-cta-h">
        <div>
          <h2 id="end-cta-h">Start with one website.</h2>
          <p className="secondary">Run a free public audit above, or create an account and keep every lead, score and follow-up in one workspace.</p>
        </div>
        <div className="row">
          {canSignup ? <Link to="/signup" className="btn btn-primary">Create account</Link> : null}
          <Button icon="scan" onClick={focusAudit}>Audit a website</Button>
        </div>
      </section>
    </div>
  );
}
