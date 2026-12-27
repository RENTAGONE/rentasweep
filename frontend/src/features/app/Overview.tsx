import { useState } from "react";
import { Link } from "../../router.tsx";
import { listDiscoveryJobs, listLeads } from "../../api/endpoints.ts";
import { EMPTY_QUERY } from "../../lib/filters.ts";
import { quotaView, formatDate } from "../../lib/format.ts";
import { useSession } from "../../state/session.tsx";
import { Banner, Button, EmptyState, ErrorBanner, Skeleton } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import type { IconName } from "../../ui/Icon.tsx";
import { useLoad } from "./data.ts";

const ONBOARD_KEY = "rs_onboarding_dismissed";

function readDismissed(): boolean {
  try { return window.localStorage.getItem(ONBOARD_KEY) === "1"; } catch { return false; }
}

function Metric({ label, value, hint, loading, error, retry, icon, tone = "rose" }: { label: string; value: string; hint?: string; loading?: boolean; error?: boolean; retry?: () => void; icon?: IconName; tone?: "rose" | "cyan" | "amber" | "green" }) {
  return (
    <div className={`stat-card stat-${tone}`}>
      <div className="stat-top">
        <span className="stat-icon" aria-hidden="true">{icon ? <Icon name={icon} /> : null}</span>
        <span className="stat-label">{label}</span>
      </div>
      {loading ? <Skeleton h={34} w={84} /> : error ? <span className="small stat-error">Unavailable <button type="button" className="btn btn-ghost" onClick={retry}>Retry</button></span> : <span className="stat-value num">{value}</span>}
      {hint ? <span className="stat-hint">{hint}</span> : null}
    </div>
  );
}

function UsageRing({ ratio, used, limit }: { ratio: number | null; used: number | null; limit: number | null }) {
  const pct = ratio === null ? 0 : Math.round(ratio * 100);
  const r = 44;
  const c = 2 * Math.PI * r;
  const dash = ratio === null ? 0 : Math.max(0, Math.min(1, ratio)) * c;
  return (
    <div className="usage-ring" role="img" aria-label={ratio === null ? "Audit allowance has no numeric limit" : `${pct} percent of audit allowance used`}>
      <svg viewBox="0 0 108 108" width="108" height="108" aria-hidden="true" focusable="false">
        <circle className="usage-ring-track" cx="54" cy="54" r={r} />
        <circle className="usage-ring-fill" cx="54" cy="54" r={r} strokeDasharray={`${dash} ${c}`} />
      </svg>
      <div className="usage-ring-label">
        {ratio !== null ? <><strong className="num">{pct}%</strong><span>used</span></> : <><strong className="num">{used ?? 0}</strong><span>{limit === -1 ? "no limit" : "used"}</span></>}
      </div>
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
  const jobs = useLoad((signal) => listDiscoveryJobs(5), []);

  const quota = quotaView(me?.quota_used, me?.quota_limit);
  const stats = me?.daily_stats;
  const total = all.data?.total;
  const newAccount = !all.loading && !all.error && total === 0;
  const displayName = me?.account?.name?.trim() || "";
  const planLabel = caps.plan || me?.plan || "";

  const dismiss = () => {
    setDismissed(true);
    try { window.localStorage.setItem(ONBOARD_KEY, "1"); } catch { /* local-only flag; fine if unavailable */ }
  };

  const todayItems: { label: string; value: number | undefined }[] = [
    { label: "Pitched today", value: stats?.pitched_today },
    { label: "Replies today", value: stats?.replied_today },
    { label: "Demos today", value: stats?.demos_today },
    { label: "Proof Card views today", value: stats?.proof_views_today },
  ];

  return (
    <div className="page">
      <section className="ov-hero" aria-labelledby="ov-title">
        <div className="ov-hero-copy">
          <span className="eyebrow">Overview</span>
          <h1 id="ov-title">{displayName ? `Welcome back, ${displayName.split(/\s+/)[0]}` : "Welcome back"}</h1>
          <p className="ov-hero-sub">
            {me?.email ? <>Signed in as {me.email}. </> : null}
            {planLabel ? <>Plan: <span className="badge badge-rose">{planLabel}</span></> : null}
          </p>
          <div className="ov-hero-actions">
            <Link to="/leads" className="btn btn-primary">Open leads</Link>
            {caps.webDiscovery ? <Link to="/discovery" className="btn">Run discovery</Link> : null}
            {caps.proofCards ? <Link to="/proof-cards" className="btn btn-ghost">Proof Cards</Link> : null}
          </div>
        </div>
        <div className="ov-hero-usage">
          <UsageRing ratio={quota.ratio} used={quota.used} limit={quota.limit} />
          <div className="ov-hero-usage-text">
            <span className="eyebrow">Audit allowance</span>
            <strong className="num">{quota.text}</strong>
            {me?.quota_reset_at ? <span className="small muted">Resets {formatDate(me.quota_reset_at)}</span> : null}
          </div>
        </div>
      </section>

      {quota.exhausted ? <Banner tone="warning" title="Allowance used">New leads cannot be unlocked until it resets{me?.quota_reset_at ? ` on ${formatDate(me.quota_reset_at)}` : ""}.</Banner> : null}

      {newAccount && !dismissed ? (
        <Banner tone="info" title="Get your first lead into the workspace" actions={<Button onClick={dismiss}>Dismiss</Button>}>
          1. Run discovery by location and category, run a sweep from the command line, or add one lead by hand. 2. Open Leads and select a lead to see its Conversion Friction Score and findings. 3. Check the contact route (direct mobile or reception) before you reach out. 4. Generate a pitch template and copy it.
          <div className="banner-actions"><Link to="/discovery" className="btn">Open discovery</Link><Link to="/leads" className="btn">Open leads</Link><a className="btn" href="/docs">Command line setup</a></div>
        </Banner>
      ) : null}

      <section aria-labelledby="quick-h" className="stack-sm">
        <h2 id="quick-h" className="sr-only">Quick actions</h2>
        <div className="quick-grid">
          {caps.webDiscovery ? (
            <Link to="/discovery" className="quick-tile">
              <span className="quick-icon"><Icon name="search" /></span>
              <span className="quick-text"><strong>Find new leads</strong><span>Search a city and niche, then audit each website.</span></span>
              <Icon name="right" size={16} />
            </Link>
          ) : null}
          <Link to="/leads" className="quick-tile">
            <span className="quick-icon quick-icon-cyan"><Icon name="users" /></span>
            <span className="quick-text"><strong>Work your leads</strong><span>Filter, score and follow up in one list.</span></span>
            <Icon name="right" size={16} />
          </Link>
          {caps.proofCards ? (
            <Link to="/proof-cards" className="quick-tile">
              <span className="quick-icon quick-icon-amber"><Icon name="proof" /></span>
              <span className="quick-text"><strong>Share a Proof Card</strong><span>Send a public page with real audit findings.</span></span>
              <Icon name="right" size={16} />
            </Link>
          ) : null}
          <a href="/cli" className="quick-tile">
            <span className="quick-icon quick-icon-green"><Icon name="terminal" /></span>
            <span className="quick-text"><strong>Command line</strong><span>Install, pair a device, sweep in bulk and sync leads.</span></span>
            <Icon name="right" size={16} />
          </a>
        </div>
      </section>

      <section aria-labelledby="work-h" className="stack-sm">
        <div className="section-head">
          <h2 id="work-h">Your leads</h2>
          <Link to="/leads" className="btn btn-ghost">View all <Icon name="right" size={16} /></Link>
        </div>
        {all.error && due.error && hot.error ? <ErrorBanner error={all.error} onRetry={() => { all.reload(); due.reload(); hot.reload(); }} /> : null}
        <div className="metrics metrics-3">
          <Metric icon="users" tone="rose" label="Leads in your workspace" value={String(total ?? "")} loading={all.loading} error={Boolean(all.error)} retry={all.reload} hint="All leads you can see, unfiltered" />
          <Metric icon="calendar" tone="amber" label="Follow-ups due" value={String(due.data?.total ?? "")} loading={due.loading} error={Boolean(due.error)} retry={due.reload} hint="Pitched at least 3 days ago" />
          <Metric icon="activity" tone="cyan" label="Proof Cards viewed" value={String(hot.data?.total ?? "")} loading={hot.loading} error={Boolean(hot.error)} retry={hot.reload} hint="Leads with a recorded Proof Card view" />
        </div>
        {all.data && all.data.total > 0 ? <p className="small muted">Counts come from the server for each filter. They are not derived from the rows on screen.</p> : null}
      </section>

      {stats ? (
        <section aria-labelledby="today-h" className="stack-sm">
          <h2 id="today-h">Today</h2>
          <div className="today-panel">
            {todayItems.filter((t) => typeof t.value === "number").map((t) => (
              <div key={t.label} className="today-item">
                <span className="today-value num">{t.value}</span>
                <span className="today-label">{t.label}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="recent-h" className="stack-sm">
        <div className="section-head">
          <h2 id="recent-h">Recent discovery runs</h2>
          <Link to="/discovery" className="btn btn-ghost">Open discovery</Link>
        </div>
        {jobs.loading && !jobs.data ? (
          <div className="run-list" role="status" aria-label="Loading recent discovery runs">
            {[0, 1, 2].map((i) => <div key={i} className="run-skel"><Skeleton h={38} w={38} /><div className="grow stack-sm"><Skeleton h={12} w="55%" /><Skeleton h={10} w="30%" /></div></div>)}
          </div>
        ) : jobs.error ? <ErrorBanner error={jobs.error} onRetry={jobs.reload} /> : (jobs.data?.jobs ?? []).length === 0 ? (
          <p className="small secondary">No discovery runs yet. Run one from Discovery to see its state and results here.</p>
        ) : (
          <ul className="run-list">
            {(jobs.data?.jobs ?? []).map((j) => {
              const failed = j.status === "failed";
              const done = j.status === "completed";
              return (
                <li key={j.id} className="run-row">
                  <span className={`run-ic ${done ? "is-done" : failed ? "is-fail" : ""}`} aria-hidden="true"><Icon name={done ? "check" : failed ? "alert" : "search"} /></span>
                  <div className="run-main">
                    <span className="run-query">{j.query || `${j.category || "business"} in ${j.location || "your area"}`}</span>
                    <span className="run-meta"><span className="run-id">#{j.id}</span><span>{formatDate(j.created_at)}</span><span className={`badge ${failed ? "badge-critical" : done ? "badge-success" : "badge-warning"}`}>{j.status}</span></span>
                  </div>
                  <div className="run-side">
                    <Link to={`/discovery?job=${j.id}`} className="btn" aria-label={`View results for run ${j.id}`}>View results <Icon name="right" size={16} /></Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {!due.loading && (due.data?.leads ?? []).length > 0 ? (
        <section aria-labelledby="due-h" className="stack-sm">
          <div className="section-head">
            <h2 id="due-h">Follow-ups due</h2>
            <Link to="/leads?followup_due=1&sort=followup" className="btn btn-ghost">Open follow-ups</Link>
          </div>
          <ul className="leak-list">
            {(due.data?.leads ?? []).slice(0, 5).map((l) => (
              <li key={l.id} className="leak row-between">
                <div><div style={{ fontWeight: 600 }}>{l.locked ? "Locked lead" : l.business_name || "Unnamed lead"}</div>{l.locked ? null : <div className="small muted">{[l.niche, l.zone, l.next_followup_at ? `due since ${formatDate(l.next_followup_at)}` : ""].filter(Boolean).join(" · ")}</div>}</div>
                {l.locked ? null : <Link to={`/leads/${l.id}`} className="btn">Open</Link>}
              </li>
            ))}
          </ul>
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
