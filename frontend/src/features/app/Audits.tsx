import { useMemo, useState } from "react";
import { Link } from "../../router.tsx";
import { auditLeadNow, getAuditRules, listLeads } from "../../api/endpoints.ts";
import type { Lead } from "../../api/types.ts";
import { EMPTY_QUERY } from "../../lib/filters.ts";
import { formatDateTime, hostOf } from "../../lib/format.ts";
import { SCORE_POLARITY_NOTE } from "../../lib/score.ts";
import { useSession } from "../../state/session.tsx";
import { useToast } from "../../state/toast.tsx";
import { Banner, Button, EmptyState, ErrorBanner, PageHead, ScoreBadge, Skeleton } from "../../ui/kit.tsx";
import { useLoad } from "./data.ts";

const BANDS = [
  { value: "all", label: "All" },
  { value: "critical", label: "Critical (70+)" },
  { value: "amber", label: "Amber (40-69)" },
  { value: "green", label: "Green (below 40)" },
  { value: "unavailable", label: "No score" },
] as const;

function bandOf(lead: Lead): string {
  const s = lead.friction_score;
  if (typeof s !== "number" || !Number.isFinite(s) || s < 0 || s > 100) return "unavailable";
  if (s >= 70) return "critical";
  if (s >= 40) return "amber";
  return "green";
}

export function Audits() {
  const { readOnly, readOnlyReason } = useSession();
  const toast = useToast();
  const leads = useLoad((signal) => listLeads({ ...EMPTY_QUERY, sort: "", pageSize: 100 }, { signal }), []);
  const rules = useLoad(() => getAuditRules(), []);
  const [band, setBand] = useState<string>("all");
  const [running, setRunning] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);

  const rows = leads.data?.leads ?? [];
  const counts = useMemo(() => {
    const out: Record<string, number> = { all: rows.length, critical: 0, amber: 0, green: 0, unavailable: 0 };
    for (const r of rows) out[bandOf(r)] += 1;
    return out;
  }, [rows]);
  const shown = band === "all" ? rows : rows.filter((r) => bandOf(r) === band);
  const ruleList = rules.data?.rules ?? [];
  const genericCount = ruleList.filter((r) => r.family === "generic").length;
  const nicheCount = ruleList.filter((r) => r.family === "niche").length;

  const rerun = async (lead: Lead) => {
    if (running !== null) return;
    setRunning(lead.id);
    setError(null);
    try {
      const res = await auditLeadNow(lead.id);
      toast.push("success", `Audit finished: score ${res.friction_score} (${res.audit_status.replace(/_/g, " ")}).`);
      leads.reload();
    } catch (e) {
      setError(e);
    } finally {
      setRunning(null);
    }
  };

  return (
    <div className="page">
      <PageHead
        title="Audits"
        actions={<Link to="/leads" className="btn">Open leads</Link>}
      >
        Website audits for your leads. A higher Conversion Friction Score means more friction. Re-running an audit uses the same public-page rules as discovery and does not use an allowance unlock.
      </PageHead>

      <Banner tone="info" title="How to read a score">
        {SCORE_POLARITY_NOTE} Critical is 70 and above, Amber is 40 to 69, and Green is below 40. Findings are automated checks of public HTML. They are not a revenue estimate and not a complete accessibility or security certification.
      </Banner>
      {error ? <ErrorBanner error={error} /> : null}

      <section className="panel stack" aria-labelledby="rules-h">
        <div className="row-between">
          <div>
            <h2 id="rules-h">Audit rule registry</h2>
            <p className="secondary small">Rules are versioned in code so every scan uses the same definition. Niche rules run only when the lead niche matches an industry family.</p>
          </div>
          {rules.data ? <span className="badge">Rules v{rules.data.version}</span> : null}
        </div>
        {rules.error ? <ErrorBanner error={rules.error} onRetry={rules.reload} /> : null}
        {rules.loading && !rules.data ? <Skeleton h={40} /> : rules.data ? (
          <p className="small secondary">
            {genericCount} generic rules and {nicheCount} niche rules across {rules.data.industries.length} industry families: {rules.data.industries.map((i) => i.label).join(", ")}.
          </p>
        ) : null}
      </section>

      <section className="panel panel-flush" aria-labelledby="audited-h">
        <div className="row-between" style={{ padding: "16px 16px 0" }}>
          <h2 id="audited-h">Audit results</h2>
          <div className="chips" role="group" aria-label="Filter by friction band">
            {BANDS.map((b) => (
              <button key={b.value} type="button" className="chip" aria-pressed={band === b.value} onClick={() => setBand(b.value)}>
                {b.label} ({counts[b.value] ?? 0})
              </button>
            ))}
          </div>
        </div>
        <p className="small muted" style={{ padding: "0 16px" }}>Counts and filters cover the latest {rows.length} lead{rows.length === 1 ? "" : "s"} loaded from the server, highest friction first.</p>
        {leads.error && !leads.data ? <div style={{ padding: 16 }}><ErrorBanner error={leads.error} onRetry={leads.reload} /></div> : leads.loading && !leads.data ? (
          <div className="stack" style={{ padding: 16 }} role="status" aria-label="Loading audits">{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={36} />)}</div>
        ) : rows.length === 0 ? (
          <EmptyState icon="scan" title="No audits yet" action={<div className="row"><Link to="/discovery" className="btn btn-primary">Run discovery</Link><Link to="/leads" className="btn">Add a lead</Link></div>}>
            Audits appear here after you save a discovered business, add a lead by hand, or sync from the command line.
          </EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState icon="filter" title="No leads in this band" action={<Button onClick={() => setBand("all")}>Show all</Button>}>Try another friction band.</EmptyState>
        ) : (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="tbl">
              <caption className="sr-only">Lead website audits</caption>
              <thead>
                <tr>
                  <th scope="col">Business</th>
                  <th scope="col">Score</th>
                  <th scope="col">Findings</th>
                  <th scope="col">Last audited</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((lead) => {
                  const findings = (lead.audit_findings && lead.audit_findings.length ? lead.audit_findings.length : null) ?? (lead.defect_codes?.length ?? lead.money_leaks?.length ?? 0);
                  const nicheFindings = lead.niche_findings?.length ?? 0;
                  return (
                    <tr key={lead.id}>
                      <td>
                        <Link to={`/leads/${lead.id}`} className="lead-name">{lead.business_name || "Unnamed lead"}</Link>
                        <div className="small muted">{[hostOf(lead.website), lead.niche, lead.zone].filter(Boolean).join(" · ") || "No website"}</div>
                      </td>
                      <td><ScoreBadge raw={lead.friction_score} /></td>
                      <td>
                        <div className="small">{findings} general{nicheFindings ? ` · ${nicheFindings} niche` : ""}</div>
                        {lead.rules_version ? <div className="small muted">Rules v{lead.rules_version}</div> : null}
                      </td>
                      <td className="small">{lead.last_audited_at ? formatDateTime(lead.last_audited_at) : <span className="muted">Not recorded</span>}</td>
                      <td>
                        <div className="row">
                          <Link to={`/leads/${lead.id}`} className="btn">Open lead</Link>
                          <Button icon="refresh" loading={running === lead.id} disabledReason={readOnly ? readOnlyReason : !lead.website ? "No website is stored for this lead. The score stays at the no-website rule." : undefined} onClick={() => void rerun(lead)}>
                            Re-run audit
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
