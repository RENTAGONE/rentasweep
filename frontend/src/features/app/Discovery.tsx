import { useEffect, useMemo, useState } from "react";
import { Link } from "../../router.tsx";
import {
  addManualLead,
  discoveryJobAction,
  getDiscoveryJob,
  getProviders,
  getUsage,
  listDiscoveryJobs,
  previewDiscoveryPlan,
  startDiscovery,
} from "../../api/endpoints.ts";
import type {
  DiscoveryCandidate,
  DiscoveryJob,
  DiscoveryPlanPreviewResponse,
  DiscoveryTargetSummary,
} from "../../api/types.ts";
import { formatDate } from "../../lib/format.ts";
import { ApiError } from "../../lib/errors.ts";
import { useSession } from "../../state/session.tsx";
import { useToast } from "../../state/toast.tsx";
import { Banner, Button, EmptyState, ErrorBanner, PageHead, ScoreBadge, Select, Skeleton, TextField } from "../../ui/kit.tsx";
import { useLoad } from "./data.ts";

const SEARCH_MODE_OPTIONS = [
  { value: "balanced", label: "Balanced (paid first, free fallback)" },
  { value: "precise", label: "Precise (paid API only)" },
  { value: "expanded", label: "Expanded (free provider only)" },
  { value: "custom", label: "Custom (choose provider below)" },
] as const;

const FETCH_MODE_OPTIONS = [
  { value: "hybrid", label: "Hybrid provider order" },
  { value: "api", label: "Paid API only (Serper, then SerpApi)" },
  { value: "free", label: "Free only (DuckDuckGo)" },
] as const;

const TARGET_SCOPE_OPTIONS = [
  { value: "job_total_unique", label: "Across the whole job" },
  { value: "per_location", label: "For each location" },
  { value: "per_niche", label: "For each niche" },
  { value: "per_location_niche", label: "For each location and niche pair" },
] as const;

const COUNTRY_NAMES: Record<string, string> = {
  uk: "GB", "united kingdom": "GB", "great britain": "GB", england: "GB", us: "US", usa: "US",
  "united states": "US", uae: "AE", "united arab emirates": "AE", bangladesh: "BD", canada: "CA",
  australia: "AU", india: "IN", pakistan: "PK", "saudi arabia": "SA", qatar: "QA", singapore: "SG",
  germany: "DE", france: "FR", netherlands: "NL", spain: "ES", italy: "IT", ireland: "IE",
  "new zealand": "NZ", "south africa": "ZA", nigeria: "NG", kenya: "KE", malaysia: "MY",
  indonesia: "ID", philippines: "PH", turkey: "TR", mexico: "MX", brazil: "BR", japan: "JP",
};

const STATUS_LABEL: Record<string, string> = {
  queued: "Queued",
  running: "Running",
  completed: "Completed",
  partial: "Partly completed",
  failed: "Failed",
  empty: "No results",
};

const SCOPE_LABEL: Record<string, string> = {
  job_total_unique: "all partitions",
  per_location: "each location",
  per_niche: "each niche",
  per_location_niche: "each location and niche pair",
};

function countryCode(value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  if (COUNTRY_NAMES[lower]) return COUNTRY_NAMES[lower];
  return /^[a-z]{2}$/i.test(raw) ? raw.toUpperCase() : "";
}

function splitList(value: string): string[] {
  return value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
}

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
    city: candidate.location || location || undefined,
    country: candidate.country || country || undefined,
    niche: candidate.category || category || undefined,
    phone: candidate.phone || undefined,
    place_id: candidate.place_id || undefined,
    rating: candidate.rating || undefined,
    reviews: candidate.reviews || undefined,
  };
  if (candidate.website) body.url = candidate.website;
  return body;
}

function shellQuote(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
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
          {candidate.location || candidate.category ? <span className="small muted">{[candidate.category, candidate.location, candidate.country].filter(Boolean).join(" | ")}</span> : null}
          {candidate.website ? <a className="small wrap-any" href={candidate.website} target="_blank" rel="noopener noreferrer">{candidate.normalized_domain || candidate.website}</a> : <span className="small muted">No website</span>}
          {candidate.business_profile_url ? <a className="small" href={candidate.business_profile_url} target="_blank" rel="noopener noreferrer">Listing profile<span className="sr-only"> (opens in a new tab)</span></a> : null}
          {(candidate.social_profiles || []).length > 0 ? <span className="small muted">{candidate.social_profiles?.length} social link{candidate.social_profiles?.length === 1 ? "" : "s"} found | activity not checked</span> : null}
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

function TargetSummaryLine({ summary }: { summary: DiscoveryTargetSummary | null | undefined }) {
  if (!summary) return null;
  const roles = SCOPE_LABEL[summary.scope] || summary.scope;
  return (
    <div className="stack-sm">
      <p className="small secondary">
        Target ceiling: at most {summary.max_intended ?? summary.value} unique leads {roles}. {" "}
        {summary.partitions ?? 0} partition{(summary.partitions ?? 0) === 1 ? "" : "s"} ({summary.locations ?? 0} location{(summary.locations ?? 0) === 1 ? "" : "s"} x {summary.niches ?? 0} niche{(summary.niches ?? 0) === 1 ? "" : "s"}).
        Plan provider fetch ceiling: {summary.fetch_ceiling ?? 0}.
      </p>
      {summary.explanation ? <p className="small muted">{summary.explanation}</p> : null}
    </div>
  );
}

export function Discovery() {
  const { readOnly, readOnlyReason } = useSession();
  const toast = useToast();
  const providersLoad = useLoad(() => getProviders(), []);
  const recent = useLoad(() => listDiscoveryJobs(8), []);
  const usageLoad = useLoad(() => getUsage(), []);
  const [countryText, setCountryText] = useState(() => { try { return window.localStorage.getItem("rs_default_country") || ""; } catch { return ""; } });
  const [locationText, setLocationText] = useState("");
  const [nicheText, setNicheText] = useState("");
  const [searchMode, setSearchMode] = useState("balanced");
  const [fetchMode, setFetchMode] = useState("hybrid");
  const [targetScope, setTargetScope] = useState("job_total_unique");
  const [targetValue, setTargetValue] = useState("10");
  const [includeExisting, setIncludeExisting] = useState(false);
  const [preview, setPreview] = useState<DiscoveryPlanPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<unknown>(null);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [job, setJob] = useState<DiscoveryJob | null>(null);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());
  const [savingAll, setSavingAll] = useState(false);
  const [jobBusy, setJobBusy] = useState(false);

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
  const usage = usageLoad.data?.usage;
  const countries = useMemo(() => Array.from(new Set(splitList(countryText).map(countryCode).filter(Boolean))), [countryText]);
  const invalidCountries = useMemo(() => splitList(countryText).filter((item) => !countryCode(item)), [countryText]);
  const niches = useMemo(() => Array.from(new Set(splitList(nicheText))), [nicheText]);
  const locationLines = useMemo(() => locationText.split("\n").map((line) => line.trim()).filter(Boolean), [locationText]);

  // Each line is either a place name (single selected country) or "Place, CC".
  // With several countries, a location line must carry its own country code.
  const parsedLocations = useMemo(() => {
    const out: { raw_input: string; country_code?: string; type?: string }[] = [];
    for (const line of locationLines) {
      const match = line.match(/^(.*?)[,\s]+([A-Za-z]{2})$/);
      if (countries.length > 1) {
        const code = match ? countryCode(match[2]) : "";
        if (!code) return [];
        out.push({ raw_input: match ? match[1].trim() : line, country_code: code, type: "locality" });
      } else {
        const bare = match && !line.includes(",") && line.length <= 2 ? line : null;
        out.push({ raw_input: bare ? "" : line, country_code: countries[0], type: countries.length === 1 ? "locality" : "locality" });
      }
    }
    return out;
  }, [locationLines, countries]);

  const planBody = useMemo(() => {
    const body: Record<string, unknown> = {
      countries,
      niches,
      search: searchMode === "custom" ? { mode: searchMode, fetch_mode: fetchMode } : { mode: searchMode },
      target: { scope: targetScope, value: Number(targetValue) || 0, include_existing: includeExisting },
    };
    if (parsedLocations.length) body.locations = parsedLocations;
    return body;
  }, [countries, niches, searchMode, fetchMode, targetScope, targetValue, includeExisting, parsedLocations]);

  const refreshPreview = async () => {
    if (previewing) return;
    setPreviewError(null); setPreviewing(true);
    try {
      const res = await previewDiscoveryPlan(planBody);
      setPreview(res);
    } catch (e) {
      setPreview(null);
      setPreviewError(e);
    } finally { setPreviewing(false); }
  };

  const clearPreview = () => { setPreview(null); setPreviewError(null); };

  const run = async () => {
    if (busy) return;
    if (!countries.length || invalidCountries.length) { setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "Enter at least one valid country name or two-letter code." })); return; }
    if (!niches.length) { setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "Enter at least one niche or category." })); return; }
    if (countries.length > 1 && locationLines.length && !parsedLocations.length) {
      setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "With several countries, write each location line as \"Place, CC\" (for example \"London, GB\") or leave locations empty for country-wide search." }));
      return;
    }
    setError(null); setBusy(true); setJob(null); setSavedKeys(new Set());
    try {
      const res = await startDiscovery(planBody);
      setJob(res.job);
      const count = res.job.candidates?.length || 0;
      if (res.job.status === "failed") toast.push("error", "The discovery run failed. Review the job state and try again.");
      else if (res.job.status === "partial") toast.push("info", res.job.error_summary || "Some partitions failed. Completed partitions are shown.");
      else if (count === 0) toast.push("info", res.job.error_summary || "No businesses were found for this plan.");
      else toast.push("success", `Discovery completed with ${count} candidate${count === 1 ? "" : "s"}.`);
      recent.reload();
      usageLoad.reload();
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

  const queueRun = async () => {
    if (busy) return;
    if (!countries.length || invalidCountries.length || !niches.length) {
      setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "Enter at least one valid country and one niche before queuing a job." }));
      return;
    }
    setError(null); setJobBusy(true);
    try {
      const res = await startDiscovery({ ...planBody, queue: true });
      setJob(res.job);
      setSavedKeys(new Set());
      toast.push("success", `Job #${res.job.id} is queued. Run it when you are ready to process the partitions.`);
      recent.reload();
    } catch (e) { setError(e); } finally { setJobBusy(false); }
  };

  const controlJob = async (action: "run" | "pause" | "resume" | "cancel" | "retry", body: Record<string, unknown> = {}) => {
    if (!job || jobBusy) return;
    setJobBusy(true); setError(null);
    try {
      const res = await discoveryJobAction(job.id, action, body);
      setJob(res.job);
      recent.reload();
      if (action === "cancel") toast.push("info", `Job #${job.id} was cancelled. Queued units were skipped.`);
      else if (action === "pause") toast.push("success", `Job #${job.id} is paused. The checkpoint is saved.`);
      else if (res.job.status === "completed") toast.push("success", `Job #${job.id} completed.`);
      else if (res.job.status === "paused") toast.push("info", `Job #${job.id} paused at a step limit. Resume to continue.`);
      else if (res.job.status === "partial" || res.job.status === "failed") toast.push("error", res.job.error_summary || "Some units failed. Select retry for the failed units.");
      else toast.push("success", `Job #${job.id} is ${res.job.status}.`);
      usageLoad.reload();
    } catch (e) { setError(e); } finally { setJobBusy(false); }
  };

  const saveAllEligible = async () => {
    if (!job || savingAll) return;
    const pending = (job.candidates || []).filter((c) => !c.already_saved && !savedKeys.has(candidateKey(c)) && c.audit_status !== "blocked");
    if (pending.length === 0) return;
    setSavingAll(true); setError(null);
    let ok = 0; let failed = 0;
    for (const c of pending) {
      try {
        await addManualLead(candidatePayload(c, job.location || "", job.category || "", job.country || ""));
        ok += 1;
        setSavedKeys((s) => new Set(s).add(candidateKey(c)));
      } catch (e) { failed += 1; setError(e); }
    }
    setSavingAll(false);
    usageLoad.reload();
    if (ok > 0) toast.push("success", `${ok} lead${ok === 1 ? "" : "s"} saved to your workspace.`);
    if (failed > 0) toast.push("error", `${failed} candidate${failed === 1 ? "" : "s"} could not be saved. Review the error above.`);
  };

  // The CLI takes one place, one niche and a limit. Show a command only when the
  // current plan maps to those flags exactly; otherwise say so and offer the JSON.
  const cliCommand = useMemo(() => {
    if (!countries.length || countries.length > 1) return "";
    if (invalidCountries.length || niches.length !== 1) return "";
    if (!parsedLocations.length && locationLines.length) return "";
    if (parsedLocations.length > 1) return "";
    if (targetScope !== "job_total_unique" || includeExisting) return "";
    const providerMode = searchMode === "precise" ? "serp" : searchMode === "expanded" ? "free" : searchMode === "custom" ? (fetchMode === "api" ? "serp" : fetchMode) : "auto";
    const parts = ["rentasweep", "sweep", "--country", shellQuote(countries[0]), "--niche", shellQuote(niches[0]), "--limit", String(Number(targetValue) || 10), "--mode", providerMode];
    if (parsedLocations.length === 1 && parsedLocations[0].raw_input) parts.push("--place", shellQuote(parsedLocations[0].raw_input));
    parts.push("--yes");
    return parts.join(" ");
  }, [countries, invalidCountries, niches, parsedLocations, locationLines, targetScope, includeExisting, searchMode, fetchMode, targetValue]);

  const downloadPlan = () => {
    if (!preview) return;
    const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), plan: preview.plan, target_summary: preview.target_summary, coverage_summary: preview.coverage_summary, warnings: preview.warnings }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rentasweep-discovery-plan.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const copyCommand = async () => {
    if (!cliCommand) return;
    try {
      await navigator.clipboard.writeText(cliCommand);
      toast.push("success", "CLI command copied.");
    } catch {
      toast.push("info", "Copy is not available in this browser. Select the command text and copy it.");
    }
  };

  const candidates = job?.candidates ?? [];
  const saveable = candidates.filter((c) => !c.already_saved && !savedKeys.has(candidateKey(c)) && c.audit_status !== "blocked").length;
  const counts = job?.counts;
  const modeUsed = job?.provider_used ? (providers.find((p) => p.id === job.provider_used)?.label || job.provider_used) : "";
  const planning = preview?.plan;
  const warnings = preview?.warnings ?? [];

  return (
    <div className="page">
      <PageHead title="Discovery" actions={<Link to="/leads" className="btn">Open leads</Link>}>
        Build a multi-country, multi-location, multi-niche discovery plan, preview every partition, then run it. Audits use the same server score and findings as the command line.
      </PageHead>

      {usage ? (
        <section className="panel stack-sm" aria-label="Plan usage">
          <p className="small secondary">
            Plan {usage.plan}: {usage.remaining < 0 ? "no lead cap" : `${usage.remaining} new lead${usage.remaining === 1 ? "" : "s"} remaining`}
            {usage.monthly_limit != null ? ` | this month ${usage.monthly_used ?? 0} of ${usage.monthly_limit}` : ` | this month ${usage.monthly_used ?? 0}`}
            {usage.burst_limit != null ? ` | rolling ${usage.burst_window_hours ?? 12}h ${usage.burst_used ?? 0} of ${usage.burst_limit}` : ""}.
            {" "}Saving leads is enforced on the server.
          </p>
          {usageLoad.error ? <ErrorBanner error={usageLoad.error} onRetry={usageLoad.reload} /> : null}
        </section>
      ) : null}

      <section className="panel stack" aria-labelledby="disc-form-h">
        <div>
          <h2 id="disc-form-h">Discovery plan</h2>
          <p className="secondary small">Discovery finds businesses and audits their public websites. Nothing is added to your workspace until you save it, and saved leads use your normal plan allowance. Duplicates, Do Not Contact matches and failed audits are never charged.</p>
        </div>
        {providersLoad.error ? <Banner tone="warning" title="Provider status could not be loaded">Runs still use the server provider settings. <Button onClick={providersLoad.reload}>Retry</Button></Banner> : null}
        {!providersLoad.loading && providersLoad.data ? (
          <p className="small secondary">
            {paidConfigured.length ? `Paid providers configured: ${paidConfigured.join(", ")}.` : "No paid provider is configured. Hybrid and free modes use DuckDuckGo."}{" "}
            <Link to="/connections">Provider connections</Link>
          </p>
        ) : null}

        <div className="form-grid two">
          <TextField label="Countries" required value={countryText} onChange={(v) => { setCountryText(v); clearPreview(); }} placeholder="United Kingdom, United States" maxLength={200} help="One or more country names or ISO codes, separated by commas." error={invalidCountries.length ? `Unknown country: ${invalidCountries.join(", ")}` : ""} />
          <TextField label="Niches or categories" required value={nicheText} onChange={(v) => { setNicheText(v); clearPreview(); }} placeholder="dentist, dental clinic" maxLength={300} help="Separate several niches with commas." />
          <div className="span-2">
            <label className="label" htmlFor="disc-locations">Locations (optional)</label>
            <textarea id="disc-locations" className="input" rows={2} value={locationText} onChange={(e) => { setLocationText(e.target.value); clearPreview(); }} placeholder={"London\nManchester"} maxLength={600} />
            <p className="small muted">One place per line. Leave empty to search each selected country as a whole. With several countries, write each line as "Place, CC" (for example "London, GB").</p>
          </div>
          <Select label="Search mode" value={searchMode} options={SEARCH_MODE_OPTIONS} onChange={(v) => { setSearchMode(v); clearPreview(); }} />
          {searchMode === "custom" ? <Select label="Provider order" value={fetchMode} options={FETCH_MODE_OPTIONS} onChange={(v) => { setFetchMode(v); clearPreview(); }} /> : <div />}
          <Select label="Target counts" value={targetScope} options={TARGET_SCOPE_OPTIONS} onChange={(v) => { setTargetScope(v); clearPreview(); }} />
          <TextField label="Target value" required value={targetValue} onChange={(v) => { setTargetValue(v.replace(/[^0-9]/g, "").slice(0, 3)); clearPreview(); }} placeholder="10" maxLength={3} help="Whole number from 1 to 500. It is a ceiling, not a guaranteed volume." />
          <label className="row small" style={{ alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={includeExisting} onChange={(e) => { setIncludeExisting(e.target.checked); clearPreview(); }} />
            Count already saved leads toward the target
          </label>
        </div>

        <div className="row" style={{ alignItems: "center" }}>
          <Button onClick={() => void refreshPreview()} loading={previewing} disabledReason={readOnly ? readOnlyReason : undefined}>{previewing ? "Building preview" : "Preview plan"}</Button>
          <Button variant="primary" loading={busy} disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => void run()}>{busy ? "Running discovery" : "Run discovery"}</Button>
          <Button loading={jobBusy} disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => void queueRun()}>Queue job</Button>
          {busy ? <span className="small secondary" role="status">Searching and auditing websites. Multi-partition plans can take longer.</span> : null}
        </div>
        {error ? <ErrorBanner error={error} /> : null}
        {previewError ? <ErrorBanner error={previewError} /> : null}

        {preview && planning ? (
          <div className="card stack" aria-label="Plan preview">
            <div className="row-between">
              <h3>Plan preview</h3>
              <Button onClick={downloadPlan}>Download plan JSON</Button>
            </div>
            <TargetSummaryLine summary={preview.target_summary || planning.target_summary} />
            <p className="small secondary">
              Provider mode: {preview.coverage_summary?.provider_mode || planning.search.fetch_mode}
              {preview.coverage_summary && preview.coverage_summary.provider_available === false ? " (no paid provider configured; api mode will be rejected)" : ""}.
              {" "}{planning.partitions.length} partition{planning.partitions.length === 1 ? "" : "s"}.
            </p>
            {warnings.length ? (
              <div className="stack-sm">
                {warnings.map((w) => <Banner key={w.code + w.message} tone="warning" title={w.code.replace(/_/g, " ")}>{w.message}</Banner>)}
              </div>
            ) : null}
            <div className="table-wrap">
              <table className="tbl">
                <caption className="sr-only">Partitions in this discovery plan</caption>
                <thead><tr><th scope="col">Query</th><th scope="col">Location</th><th scope="col">Niche</th><th scope="col">Fetch limit</th><th scope="col">State</th></tr></thead>
                <tbody>
                  {planning.partitions.map((p) => (
                    <tr key={p.partition_id}>
                      <td className="wrap-any">{p.query}</td>
                      <td>{p.location?.name || p.location?.raw_input || p.country_code} <span className="small muted">({p.location?.type || "locality"}, {p.country_code})</span></td>
                      <td>{p.niche?.phrase} <span className="small muted">({p.niche?.source || "custom"})</span></td>
                      <td className="num">{p.fetch_limit}</td>
                      <td>{STATUS_LABEL[p.state || "queued"] || p.state}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="stack-sm">
              <h3>CLI command</h3>
              {cliCommand ? (
                <>
                  <p className="small secondary">This plan maps exactly to one CLI sweep query. The CLI runs its own scan and syncs saved leads to this workspace.</p>
                  <pre className="wrap-any" style={{ whiteSpace: "pre-wrap" }}><code>{cliCommand}</code></pre>
                  <div><Button onClick={() => void copyCommand()}>Copy CLI command</Button></div>
                </>
              ) : (
                <p className="small secondary">This plan has several countries, locations, niches or a per-scope target, so a single CLI sweep command cannot express it. Download the plan JSON to keep the exact plan, or run it here.</p>
              )}
            </div>
          </div>
        ) : null}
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
          {job.status === "partial" ? <Banner tone="warning" title="Some partitions failed">{job.error_summary}</Banner> : null}
          {job.status === "paused" ? <Banner tone="warning" title="Job paused">{job.error_summary || "The job is paused at a saved checkpoint."} Resume to process the remaining units.</Banner> : null}
          {job.status === "queued" || job.status === "cancelled" ? <Banner tone="info" title={job.status === "queued" ? "Job queued" : "Job cancelled"}>{job.status === "queued" ? "No provider call has run yet. Resume or run the job to start." : "Remaining units were skipped. Finished candidates stay in this job record."}</Banner> : null}
          {job.checkpoint ? (
            <p className="small secondary">Checkpoint: {job.checkpoint.processed_units ?? 0} of {job.checkpoint.total_units ?? 0} units finished{typeof job.checkpoint.pending_units === "number" ? `, ${job.checkpoint.pending_units} pending` : ""}{(job.checkpoint.retries ?? 0) > 0 ? `, ${job.checkpoint.retries} retry pass${job.checkpoint.retries === 1 ? "" : "es"}` : ""}.</p>
          ) : null}
          {(job.can_pause || job.can_resume || job.can_cancel || job.can_retry || job.status === "queued") ? (
            <div className="row" aria-label="Job controls">
              {job.status === "queued" || job.can_resume ? <Button loading={jobBusy} disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => void controlJob(job.status === "queued" ? "run" : "resume")}>{job.status === "queued" ? "Run job" : "Resume job"}</Button> : null}
              {job.can_pause && job.status !== "paused" ? <Button loading={jobBusy} disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => void controlJob("pause")}>Pause job</Button> : null}
              {(job.failed_units || []).length > 0 ? <Button loading={jobBusy} disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => void controlJob("retry", { partition_ids: (job.failed_units || []).map((u) => u.partition_id) })}>Retry {job.failed_units?.length} failed unit{job.failed_units?.length === 1 ? "" : "s"}</Button> : null}
              {job.can_cancel ? <Button variant="danger" loading={jobBusy} disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => { if (window.confirm(`Cancel job #${job.id}? Queued units will be skipped.`)) void controlJob("cancel"); }}>Cancel job</Button> : null}
            </div>
          ) : null}
          {(job.failed_units || []).length > 0 ? (
            <div className="stack-sm" role="status">
              <strong className="small">Failed units</strong>
              {(job.failed_units || []).map((u) => <p key={u.partition_id} className="small wrap-any">{u.query || u.partition_id}: {u.error || "Unit failed."}{(u.retry_count ?? 0) > 0 ? ` (retried ${u.retry_count}x)` : ""}</p>)}
            </div>
          ) : null}
          {job.target_summary ? <TargetSummaryLine summary={job.target_summary} /> : null}
          {job.status !== "failed" && counts ? (
            <p className="small secondary">
              Provider: {modeUsed || "none"}. Found {counts.found ?? 0}, unique {counts.unique ?? 0}, accepted {counts.accepted ?? candidates.length}, audited {counts.audited ?? 0}, Do Not Contact skipped {counts.dnc_skipped ?? 0}, already saved {counts.already_saved ?? 0}
              {counts.partitions_total ? `, partitions ${counts.partitions_total - (counts.partitions_failed ?? 0)} of ${counts.partitions_total} completed` : ""}.
            </p>
          ) : null}
          {(job.warnings || []).length ? (
            <div className="stack-sm">
              {(job.warnings || []).map((w) => <Banner key={w.code + w.message} tone="warning" title={w.code.replace(/_/g, " ")}>{w.message}</Banner>)}
            </div>
          ) : null}
          {(job.partitions || []).length ? (
            <div className="table-wrap">
              <table className="tbl">
                <caption className="sr-only">Partition results for this job</caption>
                <thead><tr><th scope="col">Query</th><th scope="col">State</th><th scope="col">Found</th><th scope="col">Unique</th><th scope="col">Saved to job</th></tr></thead>
                <tbody>
                  {(job.partitions || []).map((p) => (
                    <tr key={p.partition_id}>
                      <td className="wrap-any">{p.query}</td>
                      <td>{STATUS_LABEL[p.state || ""] || p.state}{p.error ? ` - ${p.error}` : ""}</td>
                      <td className="num">{p.found ?? 0}</td>
                      <td className="num">{p.unique ?? 0}</td>
                      <td className="num">{p.candidates ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {(job.provider_attempts || []).some((a) => a.status === "error") ? (
            <p className="small muted">Provider attempts: {(job.provider_attempts || []).map((a) => `${a.provider} ${a.status}${a.error ? ` (${a.error})` : ""}${a.reason ? ` (${a.reason})` : ""}`).join(", ")}.</p>
          ) : null}
          {job.status !== "failed" && candidates.length === 0 ? (
            <EmptyState icon="search" title="No candidates to show">{job.error_summary || "No businesses matched this plan."}</EmptyState>
          ) : null}
          {candidates.length > 0 ? (
            <>
              <div className="row">
                <Button variant="primary" icon="plus" loading={savingAll} disabledReason={readOnly ? readOnlyReason : saveable === 0 ? "Every eligible candidate in this run is already saved." : undefined} onClick={() => void saveAllEligible()}>
                  Save all eligible{saveable > 0 ? ` (${saveable})` : ""}
                </Button>
                <span className="small muted">Saving uses your normal plan allowance. Blocked websites, duplicates and DNC entries are skipped.</span>
              </div>
              <div className="table-wrap">
                <table className="tbl">
                  <caption className="sr-only">Discovery candidates for {job.query || "this run"}</caption>
                  <thead><tr><th scope="col">Business</th><th scope="col">Phone</th><th scope="col">Rating (reviews)</th><th scope="col">Audit</th><th scope="col">Workspace</th></tr></thead>
                  <tbody>
                    {candidates.map((c) => {
                      const key = candidateKey(c);
                      return <CandidateRow key={key} candidate={{ ...c, already_saved: Boolean(c.already_saved) || savedKeys.has(key) }} location={job.location || ""} category={job.category || ""} country={job.country || ""} onSaved={(k) => setSavedKeys((s) => new Set(s).add(k))} />;
                    })}
                  </tbody>
                </table>
              </div>
            </>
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
