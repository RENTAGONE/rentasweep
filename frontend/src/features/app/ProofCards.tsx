import { Link } from "../../router.tsx";
import { listLeads } from "../../api/endpoints.ts";
import { EMPTY_QUERY } from "../../lib/filters.ts";
import { formatDateTime, hostOf } from "../../lib/format.ts";
import { Banner, CopyButton, EmptyState, ErrorBanner, PageHead, ScoreBadge, Skeleton } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { useSession } from "../../state/session.tsx";
import { useLoad } from "./data.ts";

export function ProofCards() {
  const { caps } = useSession();
  const leads = useLoad((signal) => listLeads({ ...EMPTY_QUERY, sort: "views_desc", pageSize: 100 }, { signal }), []);
  const rows = (leads.data?.leads ?? []).filter((l) => Boolean(l.proof_id));
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const viewed = rows.filter((l) => (l.proof_views ?? 0) > 0).length;
  const totalViews = rows.reduce((sum, l) => sum + (typeof l.proof_views === "number" ? l.proof_views : 0), 0);

  return (
    <div className="page">
      <PageHead title="Proof Cards" actions={<Link to="/leads" className="btn">Open leads</Link>}>
        Shareable, mobile-first proof pages built from the real audit. Anyone with the link can open a card. Private notes, tags and account data are not shown on the public page.
      </PageHead>

      {!caps.proofCards ? <Banner tone="info" title="Proof Cards are paused">Proof Cards are not enabled for your account right now.</Banner> : null}
      <section className="panel stack-sm" aria-labelledby="pc-sum-h">
        <h2 id="pc-sum-h">Views</h2>
        <div className="metrics">
          <div className="metric"><span className="small muted">Proof Cards ready</span><span className="v">{leads.data ? rows.length : "…"}</span></div>
          <div className="metric"><span className="small muted">Cards with views</span><span className="v">{leads.data ? viewed : "…"}</span></div>
          <div className="metric"><span className="small muted">Recorded views</span><span className="v">{leads.data ? totalViews : "…"}</span></div>
        </div>
        <p className="small muted">A recorded view means the page was loaded. It is not proof that a specific person read it. Link unfurlers and crawlers are ignored. Cards are generated for saved leads; open a lead to see its Proof Card section.</p>
      </section>

      <section className="panel panel-flush" aria-labelledby="pc-list-h">
        <h2 id="pc-list-h" style={{ padding: "16px 16px 0" }}>Your Proof Cards</h2>
        {leads.error && !leads.data ? <div style={{ padding: 16 }}><ErrorBanner error={leads.error} onRetry={leads.reload} /></div> : leads.loading && !leads.data ? (
          <div className="stack" style={{ padding: 16 }} role="status" aria-label="Loading Proof Cards">{[0, 1, 2].map((i) => <Skeleton key={i} h={36} />)}</div>
        ) : rows.length === 0 ? (
          <EmptyState icon="proof" title="No Proof Cards yet" action={<div className="row"><Link to="/discovery" className="btn btn-primary">Run discovery</Link><Link to="/leads" className="btn">Open leads</Link></div>}>
            Every saved lead with an audit gets a Proof Card link you can share.
          </EmptyState>
        ) : (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="tbl">
              <caption className="sr-only">Proof Cards for your leads</caption>
              <thead>
                <tr><th scope="col">Business</th><th scope="col">Score</th><th scope="col">Views</th><th scope="col">Last view</th><th scope="col">Actions</th></tr>
              </thead>
              <tbody>
                {rows.map((lead) => {
                  const path = `/p/${encodeURIComponent(lead.proof_id || "")}`;
                  return (
                    <tr key={lead.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{lead.business_name || "Unnamed lead"}</div>
                        <div className="small muted">{[hostOf(lead.website), lead.zone].filter(Boolean).join(" · ")}</div>
                      </td>
                      <td><ScoreBadge raw={lead.friction_score} /></td>
                      <td className="num">{lead.proof_views ?? 0}</td>
                      <td className="small">{lead.last_viewed_at ? formatDateTime(lead.last_viewed_at) : <span className="muted">No views yet</span>}</td>
                      <td>
                        <div className="row">
                          <a className="btn" href={path} target="_blank" rel="noopener noreferrer"><Icon name="proof" />Open<span className="sr-only"> Proof Card for {lead.business_name || "lead"} (opens in a new tab)</span></a>
                          <CopyButton text={`${origin}${path}`} label="Copy link" />
                          <Link to={`/leads/${lead.id}`} className="btn btn-ghost">Lead</Link>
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
