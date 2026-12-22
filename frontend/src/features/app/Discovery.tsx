import { useEffect, useState } from "react";
import { Link } from "../../router.tsx";
import { addManualLead, getDiscoveryJob, getProviders, listDiscoveryJobs, startDiscovery } from "../../api/endpoints.ts";
import type { DiscoveryCandidate, DiscoveryJob } from "../../api/types.ts";
import { formatDate } from "../../lib/format.ts";
import { useSession } from "../../state/session.tsx";
import { useToast } from "../../state/toast.tsx";
import { Banner, Button, EmptyState, ErrorBanner, PageHead, ScoreBadge, Select, Skeleton, TextField } from "../../ui/kit.tsx";
import { useLoad } from "./data.ts";

const MODE_OPTIONS = [
  { value: "hybrid", label: "Hybrid (paid first, free fallback)" },
  { value: "api", label: "Paid API only (Serper, then SerpApi)" },
  { value: "free", label: "Free only (DuckDuckGo)" },
] as const;

const LIMIT_OPTIONS = [
  { value: "5", label: "5 businesses" },
  { value: "10", label: "10 businesses" },
] as const;

const STATUS_LABEL: Record<string, string> = {
  queued: "Queued",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
};

function auditLabel(candidate: DiscoveryCandidate): string {
  switch (candidate.audit_status) {
    case "audited": return "Audited";
    case "no_website": return "No website";
    case "blocked": return "Website blocked";
    case "unreachable": return "Website unreachable";
    default: return "Not audited";
  }
}

function candidateKey(candidate: DiscoveryCandidate): string {
  return candidate.place_id || candidate.place_hash || candidate.website || candidate.business_name || "";
}

function candidatePayload(candidate: DiscoveryCandidate, location: string, category: string, country: string): Record<string, unknown> {
  const body: Record<string, unknown> = {
    business_name: candidate.business_name || candidate.normalized_domain || "Unnamed business",
    city: location || undefined,
    country: country || undefined,
    niche: category || undefined,
    phone: candidate.phone || undefined,
    place_id: candidate.place_id || undefined,
    rating: candidate.rating || undefined,
    reviews: candidate.reviews || undefined,
  };
  if (candidate.website) body.url = candidate.website;
  return body;
}

function CandidateRow({ candidate, location, category, country, onSaved }: {
  candidate: DiscoveryCandidate;
  location: string;
  category: string;
  country: string;
  onSaved: (key: string) => void;
}) {
  const { readOnly, readOnlyReason } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(Boolean(candidate.already_saved));
  const key = candidateKey(candidate);
  const blocked = candidate.audit_status === "blocked";
  const noScore = blocked || candidate.audit_status === "unreachable";
  const save = async () => {
    if (busy || saved) return;
    setBusy(true); setError(null);
    try {
      const res = await addManualLead(candidatePayload(candidate, location, category, country));
      setSaved(true);
      onSaved(key);
      toast.push("success", res.duplicate ? "That lead was already in your workspace." : "Lead saved to your workspace.");
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <tr>
      <td>
        <div className="stack-sm">
          <strong>{candidate.business_name || "Unnamed business"}</strong>
          {candidate.address ? <span className="small muted">{candidate.address}</span> : null}
          {candidate.website ? <a className="small wrap-any" href={candidate.website} target="_blank" rel="noopener noreferrer">{candidate.normalized_domain || candidate.website}</a> : <span className="small muted">No website</span>}
          {candidate.business_profile_url ? <a className="small" href={candidate.business_profile_url} target="_blank" rel="noopener noreferrer">Listing profile<span className="sr-only"> (opens in a new tab)</span></a> : null}
          {(candidate.social_profiles || []).length > 0 ? <span className="small muted">{candidate.social_profiles?.length} social link{candidate.social_profiles?.length === 1 ? "" : "s"} found · activity not checked</span> : null}
        </div>
      </td>
      <td>
        <div className="num">{candidate.phone || ""}</div>
        {candidate.phone_state_label ? <div className="small muted">{candidate.phone_state_label}</div> : null}
      </td>
      <td>{typeof candidate.rating === "number" && candidate.rating > 0 ? `${candidate.rating} (${candidate.reviews || 0})` : ""}</td>
      <td>
        <div className="stack-sm">
          <span>{auditLabel(candidate)}</span>
          {!noScore && typeof candidate.friction_score === "number" ? <ScoreBadge raw={candidate.friction_score} /> : null}
          {candidate.leak_summary ? <span className="small secondary">{candidate.leak_summary}</span> : null}
        </div>
      </td>
      <td>
        {saved ? <span className="badge badge-neutral">Saved</span> : (
          <Button variant="primary" loading={busy} disabledReason={readOnly ? readOnlyReason : blocked ? "This website URL is not allowed. Add the lead by hand if it is correct." : undefined} onClick={() => void save()}>{saved ? "Saved" : "Save to workspace"}</Button>
        )}
        {error ? <ErrorBanner error={error} /> : null}
      </td>
    </tr>
  );
}

export function Discovery() {
  const { readOnly, readOnlyReason } = useSession();
  const toast = useToast();
  const providersLoad = useLoad(() => getProviders(), []);
  const recent = useLoad(() => listDiscoveryJobs(5), []);
  const [location, setLocation] = useState("");
  const [category, setCategory] = useState("");
  const [country, setCountry] = useState(() => { try { return window.localStorage.getItem("rs_default_country") || ""; } catch { return ""; } });
  const [mode, setMode] = useState("hybrid");
  const [savingAll, setSavingAll] = useState(false);
  const [limit, setLimit] = useState("5");
  const [locationError, setLocationError] = useState("");
  const [categoryError, setCategoryError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [job, setJob] = useState<DiscoveryJob | null>(null);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());

  // The server runs discovery synchronously and returns a terminal job. If a
  // queued/running state is ever returned, poll the real job route until it ends.
  useEffect(() => {
    if (!job || !["queued", "running"].includes(job.status)) return undefined;
    const timer = window.setTimeout(() => {
      void getDiscoveryJob(job.id).then((res) => setJob(res.job)).catch((e) => setError(e));
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [job]);

  const providers = providersLoad.data?.providers ?? [];
  const paidConfigured = providers.filter((p) => !p.free && p.configured).map((p) => p.label);
  const run = async () => {
    if (busy) return;
    const loc = location.trim();
    const cat = category.trim();
    setLocationError(loc ? "" : "Enter a city, district or zone.");
    setCategoryError(cat ? "" : "Enter a business category.");
    if (!loc || !cat) return;
    setError(null); setBusy(true); setJob(null); setSavedKeys(new Set());
    try {
      const res = await startDiscovery({ location: loc, category: cat, country: country.trim() || undefined, mode, limit: Number(limit) });
      setJob(res.job);
      if (res.job.status === "failed") toast.push("error", "The discovery run failed. Review the job state and try again.");
      else if ((res.job.candidates || []).length === 0) toast.push("info", res.job.error_summary || "No businesses were found for this query.");
      else toast.push("success", `Discovery completed with ${res.job.candidates?.length || 0} candidate${(res.job.candidates?.length || 0) === 1 ? "" : "s"}.`);
      recent.reload();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const openRecent = async (id: number) => {
    setError(null);
    try {
      const res = await getDiscoveryJob(id);
      setJob(res.job);
      setSavedKeys(new Set());
    } catch (e) { setError(e); }
  };
  const saveAllEligible = async () => {
    if (!job || savingAll) return;
    const pending = (job.candidates || []).filter((c) => !c.already_saved && !savedKeys.has(candidateKey(c)) && c.audit_status !== "blocked");
    if (pending.length === 0) return;
    setSavingAll(true); setError(null);
    let ok = 0; let failed = 0;
    for (const c of pending) {
      try {
        await addManualLead(candidatePayload(c, job.location || location, job.category || category, job.country || country));
        ok += 1;
        setSavedKeys((s) => new Set(s).add(candidateKey(c)));
      } catch (e) { failed += 1; setError(e); }
    }
    setSavingAll(false);
    if (ok > 0) toast.push("success", `${ok} lead${ok === 1 ? "" : "s"} saved to your workspace.`);
    if (failed > 0) toast.push("error", `${failed} candidate${failed === 1 ? "" : "s"} could not be saved. Review the error above.`);
  };
  const candidates = job?.candidates ?? [];
  const saveable = candidates.filter((c) => !c.already_saved && !savedKeys.has(candidateKey(c)) && c.audit_status !== "blocked").length;
  const counts = job?.counts;
  const modeUsed = job?.provider_used ? (providers.find((p) => p.id === job.provider_used)?.label || job.provider_used) : "";

  return (
    <div className="page">
      <PageHead title="Discovery" actions={<Link to="/leads" className="btn">Open leads</Link>}>
        Find local businesses by location and category. Audits run on the server with the same score and findings as the command line.
      </PageHead>

      <section className="panel stack" aria-labelledby="disc-form-h">
        <div>
          <h2 id="disc-form-h">New discovery run</h2>
          <p className="secondary small">Discovery finds businesses and audits their public websites. Nothing is added to your workspace until you save it, and saved leads use your normal plan allowance.</p>
        </div>
        {providersLoad.error ? <Banner tone="warning" title="Provider status could not be loaded">Runs still use the server provider settings. <Button onClick={providersLoad.reload}>Retry</Button></Banner> : null}
        {!providersLoad.loading && providersLoad.data ? (
          <p className="small secondary">
            {paidConfigured.length ? `Paid providers configured: ${paidConfigured.join(", ")}.` : "No paid provider is configured. Hybrid and free modes use DuckDuckGo."}{" "}
            <Link to="/connections">Provider connections</Link>
          </p>
        ) : null}
        <form className="form-grid two" noValidate onSubmit={(e) => { e.preventDefault(); void run(); }}>
          <TextField label="Location" required value={location} onChange={setLocation} placeholder="Banani, Dhaka" maxLength={120} error={locationError} />
          <TextField label="Business category" required value={category} onChange={setCategory} placeholder="dentist" maxLength={120} error={categoryError} />
          <TextField label="Country" value={country} onChange={setCountry} placeholder="Bangladesh" maxLength={80} help="Optional. Helps phone parsing and region hints." />
          <Select label="Mode" value={mode} options={MODE_OPTIONS} onChange={setMode} />
          <Select label="Result limit" value={limit} options={LIMIT_OPTIONS} onChange={setLimit} />
          <div className="span-2 row" style={{ alignItems: "center" }}>
            <Button variant="primary" type="submit" loading={busy} disabledReason={readOnly ? readOnlyReason : undefined}>{busy ? "Running discovery" : "Run discovery"}</Button>
            {busy ? <span className="small secondary" role="status">Searching and auditing websites. This can take a few seconds.</span> : null}
          </div>
        </form>
        {error ? <ErrorBanner error={error} /> : null}
      </section>

      {job ? (
        <section className="panel stack" aria-labelledby="disc-result-h">
          <div className="row-between">
            <div>
              <h2 id="disc-result-h">Discovery job #{job.id}</h2>
              <p className="small secondary wrap-any">{job.query || `${job.category || ""} in ${job.location || ""}`}</p>
            </div>
            <span className="badge badge-neutral" role="status">{STATUS_LABEL[job.status] || job.status}</span>
          </div>
          {job.status === "failed" ? <Banner tone="critical" title="Discovery failed">{job.error_summary || "The discovery run did not complete."}</Banner> : null}
          {job.status === "completed" && counts ? (
            <p className="small secondary">
              Provider: {modeUsed || "none"}. Found {counts.found ?? 0}, unique {counts.unique ?? 0}, audited {counts.audited ?? 0}, Do Not Contact skipped {counts.dnc_skipped ?? 0}, already saved {counts.already_saved ?? 0}.
            </p>
          ) : null}
          {(job.provider_attempts || []).some((a) => a.status === "error") ? (
            <p className="small muted">Provider attempts: {(job.provider_attempts || []).map((a) => `${a.provider} ${a.status}${a.error ? ` (${a.error})` : ""}${a.reason ? ` (${a.reason})` : ""}`).join(", ")}.</p>
          ) : null}
          {job.status === "completed" && candidates.length === 0 ? (
            <EmptyState icon="search" title="No candidates to show">{job.error_summary || "No businesses matched this query."}</EmptyState>
          ) : null}
          {candidates.length > 0 ? (
            <div className="row">
              <Button variant="primary" icon="plus" loading={savingAll} disabledReason={readOnly ? readOnlyReason : saveable === 0 ? "Every eligible candidate in this run is already saved." : undefined} onClick={() => void saveAllEligible()}>
                Save all eligible{saveable > 0 ? ` (${saveable})` : ""}
              </Button>
              <span className="small muted">Saving uses your normal plan allowance. Blocked website URLs are skipped.</span>
            </div>
          ) : null}
          {candidates.length > 0 ? (
            <div className="table-wrap">
              <table className="tbl">
                <caption className="sr-only">Discovery candidates for {job.query || "this run"}</caption>
                <thead><tr><th scope="col">Business</th><th scope="col">Phone</th><th scope="col">Rating (reviews)</th><th scope="col">Audit</th><th scope="col">Workspace</th></tr></thead>
                <tbody>
                  {candidates.map((c) => {
                    const key = candidateKey(c);
                    return <CandidateRow key={key} candidate={{ ...c, already_saved: Boolean(c.already_saved) || savedKeys.has(key) }} location={job.location || location} category={job.category || category} country={job.country || country} onSaved={(k) => setSavedKeys((s) => new Set(s).add(k))} />;
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="panel stack" aria-labelledby="disc-recent-h">
        <h2 id="disc-recent-h">Recent runs</h2>
        {recent.loading && !recent.data ? <Skeleton h={60} /> : recent.error ? <ErrorBanner error={recent.error} onRetry={recent.reload} /> : (recent.data?.jobs ?? []).length === 0 ? (
          <p className="small secondary">No discovery runs yet. Completed and failed runs appear here so you can reopen their results.</p>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="sr-only">Recent discovery runs</caption>
              <thead><tr><th scope="col">Run</th><th scope="col">Query</th><th scope="col">Status</th><th scope="col">When</th><th scope="col">Action</th></tr></thead>
              <tbody>
                {(recent.data?.jobs ?? []).map((j) => (
                  <tr key={j.id}>
                    <td className="num">#{j.id}</td>
                    <td className="wrap-any">{j.query || `${j.category || ""} in ${j.location || ""}`}</td>
                    <td>{STATUS_LABEL[j.status] || j.status}</td>
                    <td>{formatDate(j.created_at)}</td>
                    <td><Button onClick={() => void openRecent(j.id)}>View results</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
