import { useEffect, useRef, useState } from "react";
import { Link } from "../../router.tsx";
import { sandboxAudit } from "../../api/endpoints.ts";
import type { SandboxResponse } from "../../api/types.ts";
import { Banner, Button, ErrorBanner, ScoreBadge, TextField } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { useSession } from "../../state/session.tsx";
import { normaliseWebsiteInput } from "../../lib/safeUrl.ts";
import { SCORE_POLARITY_NOTE } from "../../lib/score.ts";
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
        <h2 id="audit-h">Audit a website</h2>
        <p className="secondary small" style={{ marginTop: 4 }}>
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
        {busy ? <p className="secondary small">Checking the website. This can take a little while.</p> : null}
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

export function Landing() {
  const { config } = useSession();
  const auditInput = useRef<HTMLInputElement>(null);
  const pro = config?.prices?.PRO;
  const agency = config?.prices?.AGENCY;
  const canSignup = config?.email_auth_enabled !== false;
  const focusAudit = () => {
    document.getElementById("audit")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    auditInput.current?.focus({ preventScroll: true });
  };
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

      {pro && agency ? (
        <section aria-labelledby="plans-h" className="stack">
          <div className="pub-heading"><span className="eyebrow">Pricing</span><h2 id="plans-h">Plans</h2></div>
          <p className="secondary">Free, Pro at {pro} and Agency at {agency}. Paid plans start after your payment is confirmed. You request an upgrade from inside your workspace.</p>
          <div style={{ marginTop: 12 }}><Link to="/pricing" className="btn">Compare plans</Link></div>
        </section>
      ) : null}

      <section aria-labelledby="faq-h" className="stack faq-v2">
        <div className="pub-heading"><span className="eyebrow">FAQ</span><h2 id="faq-h">Questions</h2></div>
        <h3>Does RentaSweep send messages for me?</h3>
        <p>No. It prepares pitch templates from the audit findings. You copy them and send them yourself.</p>
        <h3>Where does the score come from?</h3>
        <p>From an automated check of the business's public website. Findings can be wrong, so check them before you rely on them.</p>
        <h3>How do I find leads in bulk?</h3>
        <p>Use the Discovery page in your workspace, or run multi-lead sweeps from the RentaSweep command line tool. See <Link to="/docs">Docs</Link> and <Link to="/how-it-works">How it works</Link>.</p>
        <h3>Does a mobile number mean WhatsApp is available?</h3>
        <p>No. RentaSweep shows a WhatsApp action only when the business website provides a verified WhatsApp link. Otherwise a mobile number is shown as WhatsApp unverified and you get a normal call action.</p>
      </section>
    </div>
  );
}
