import { useState } from "react";
import { Link } from "../../router.tsx";
import { listLeads } from "../../api/endpoints.ts";
import { EMPTY_QUERY } from "../../lib/filters.ts";
import { quotaView, formatDate } from "../../lib/format.ts";
import { useSession } from "../../state/session.tsx";
import { Banner, Button, EmptyState, ErrorBanner, PageHead, Skeleton } from "../../ui/kit.tsx";
import { useLoad } from "./data.ts";

const ONBOARD_KEY = "rs_onboarding_dismissed";

function readDismissed(): boolean {
  try { return window.localStorage.getItem(ONBOARD_KEY) === "1"; } catch { return false; }
}

function Metric({ label, value, hint, loading, error, retry }: { label: string; value: string; hint?: string; loading?: boolean; error?: boolean; retry?: () => void }) {
  return (
    <div className="metric">
      <span className="small muted">{label}</span>
      {loading ? <Skeleton h={30} w={70} /> : error ? <span className="small" style={{ color: "var(--st-warning-fg)" }}>Unavailable <button type="button" className="btn btn-ghost" onClick={retry}>Retry</button></span> : <span className="v">{value}</span>}
      {hint ? <span className="small muted">{hint}</span> : null}
    </div>
  );
}

export function Overview() {
  const { me, caps } = useSession();
  const [dismissed, setDismissed] = useState(readDismissed);
  // Each module loads independently: one failing request never erases the others.
  const all = useLoad((signal) => listLeads({ ...EMPTY_QUERY, pageSize: 25 }, { signal }), []);
  const due = useLoad((signal) => listLeads({ ...EMPTY_QUERY, followupDue: true, pageSize: 25 }, { signal }), []);
  const hot = useLoad((signal) => listLeads({ ...EMPTY_QUERY, hotView: true, pageSize: 25 }, { signal }), []);

  const quota = quotaView(me?.quota_used, me?.quota_limit);
  const stats = me?.daily_stats;
  const total = all.data?.total;
  const newAccount = !all.loading && !all.error && total === 0;

  const dismiss = () => {
    setDismissed(true);
    try { window.localStorage.setItem(ONBOARD_KEY, "1"); } catch { /* local-only flag; fine if unavailable */ }
  };

  return (
    <div className="page">
      <PageHead title="Overview" actions={<><Link to="/leads" className="btn btn-primary" >Open leads</Link></>}>
        {me?.email ? <>Signed in as {me.email}. {caps.plan ? `Plan: ${caps.plan}.` : ""}</> : null}
      </PageHead>

      {newAccount && !dismissed ? (
        <Banner tone="info" title="Get your first lead into the workspace" actions={<Button onClick={dismiss}>Dismiss</Button>}>
          1. Run discovery by location and category, run a sweep from the command line, or add one lead by hand. 2. Open Leads and select a lead to see its Conversion Friction Score and findings. 3. Check the contact route (direct mobile or reception) before you reach out. 4. Generate a pitch template and copy it.
          <div className="banner-actions"><Link to="/discovery" className="btn">Open discovery</Link><Link to="/leads" className="btn">Open leads</Link><a className="btn" href="/docs">Command line setup</a></div>
        </Banner>
      ) : null}

      <section aria-labelledby="usage-h" className="stack-sm">
        <h2 id="usage-h">Usage</h2>
        <div className="panel stack-sm">
          <div className="row-between">
            <span>Audit allowance</span>
            <span className="num">{quota.text}</span>
          </div>
          {quota.state === "known" && quota.ratio !== null ? (
            <div className={`bar ${quota.exhausted ? "full" : ""}`} role="progressbar" aria-label="Allowance used" aria-valuemin={0} aria-valuemax={quota.limit ?? 0} aria-valuenow={quota.used ?? 0}><span style={{ width: `${Math.round(quota.ratio * 100)}%` }} /></div>
          ) : null}
          {quota.exhausted ? <Banner tone="warning" title="Allowance used">New leads cannot be unlocked until it resets{me?.quota_reset_at ? ` on ${formatDate(me.quota_reset_at)}` : ""}.</Banner> : null}
          {me?.quota_reset_at && !quota.exhausted ? <span className="small muted">Resets {formatDate(me.quota_reset_at)}</span> : null}
        </div>
      </section>

      <section aria-labelledby="work-h" className="stack-sm">
        <h2 id="work-h">Your leads</h2>
        {all.error && due.error && hot.error ? <ErrorBanner error={all.error} onRetry={() => { all.reload(); due.reload(); hot.reload(); }} /> : null}
        <div className="metrics">
          <Metric label="Leads in your workspace" value={String(total ?? "")} loading={all.loading} error={Boolean(all.error)} retry={all.reload} hint="All leads you can see, unfiltered" />
          <Metric label="Follow-ups due" value={String(due.data?.total ?? "")} loading={due.loading} error={Boolean(due.error)} retry={due.reload} hint="Pitched at least 3 days ago" />
          <Metric label="Proof Cards viewed" value={String(hot.data?.total ?? "")} loading={hot.loading} error={Boolean(hot.error)} retry={hot.reload} hint="Leads with a recorded Proof Card view" />
        </div>
        {all.data && all.data.total > 0 ? <p className="small muted">Counts come from the server for each filter. They are not derived from the rows on screen.</p> : null}
      </section>

      {stats ? (
        <section aria-labelledby="today-h" className="stack-sm">
          <h2 id="today-h">Today</h2>
          <div className="metrics">
            {typeof stats.pitched_today === "number" ? <Metric label="Pitched today" value={String(stats.pitched_today)} /> : null}
            {typeof stats.replied_today === "number" ? <Metric label="Replies today" value={String(stats.replied_today)} /> : null}
            {typeof stats.demos_today === "number" ? <Metric label="Demos today" value={String(stats.demos_today)} /> : null}
            {typeof stats.proof_views_today === "number" ? <Metric label="Proof Card views today" value={String(stats.proof_views_today)} /> : null}
          </div>
        </section>
      ) : null}

      {newAccount ? (
        <EmptyState icon="users" title="No leads yet" action={<div className="row"><Link to="/discovery" className="btn btn-primary">Run discovery</Link><Link to="/leads" className="btn">Add a lead</Link><a className="btn" href="/docs">Command line setup</a></div>}>
          Leads appear here after a discovery run is saved, after a command line sweep syncs, or when you add one by hand. Nothing is shown until real data exists.
        </EmptyState>
      ) : null}
    </div>
  );
}
