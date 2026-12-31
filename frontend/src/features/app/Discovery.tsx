import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useRouter } from "../../router.tsx";
import {
  addManualLead,
  createCliHandoff,
  createScheduledJob,
  discoveryJobAction,
  getAuditRules,
  getDiscoveryJob,
  getProviders,
  getSuggestions,
  getUsage,
  listDiscoveryJobs,
  listScheduledJobs,
  previewDiscoveryPlan,
  scheduledJobAction,
  startDiscovery,
} from "../../api/endpoints.ts";
import type {
  CliHandoffResponse,
  DiscoveryCandidate,
  DiscoveryJob,
  DiscoveryPlanPreviewResponse,
  DiscoveryTargetSummary,
} from "../../api/types.ts";
import { COUNTRIES, countryByCode } from "../../lib/countries.ts";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import { ApiError, type PlaceSuggestion } from "../../lib/errors.ts";
import { useSession } from "../../state/session.tsx";
import { useToast } from "../../state/toast.tsx";
import { Banner, Button, CopyButton, EmptyState, ErrorBanner, PageHead, ScoreBadge, Select, Skeleton, TextField } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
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

const COUNTRY_ALIASES: Record<string, string> = {
  uk: "GB", "united kingdom": "GB", "great britain": "GB", england: "GB", usa: "US",
  uae: "AE", "united arab emirates": "AE", holland: "NL", "the netherlands": "NL",
};

const WEBSITE_FILTER_OPTIONS = [
  { value: "any", label: "Any website" },
  { value: "no", label: "No website only" },
  { value: "yes", label: "Has a website" },
] as const;

const ANY_YES_NO_OPTIONS = [
  { value: "any", label: "Any" },
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
] as const;

type RecentPlace = { name: string; country: string; kind: "area" | "city" };
const RECENT_PLACES_KEY = "rs_recent_places";

function loadRecentPlaces(): RecentPlace[] {
  try {
    const raw = window.localStorage.getItem(RECENT_PLACES_KEY) || "[]";
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p) => p && typeof p.name === "string" && p.name).slice(0, 12);
  } catch {
    return [];
  }
}

function saveRecentPlaces(list: RecentPlace[]) {
  try { window.localStorage.setItem(RECENT_PLACES_KEY, JSON.stringify(list.slice(0, 12))); } catch { /* local-only knowledge base */ }
}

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
  if (COUNTRY_ALIASES[lower]) return COUNTRY_ALIASES[lower];
  if (/^[a-z]{2}$/i.test(raw) && countryByCode(raw)) return raw.toUpperCase();
  return COUNTRIES.find((c) => c.name.toLowerCase() === lower)?.code || "";
}

function initialCountries(): string[] {
  try {
    const raw = window.localStorage.getItem("rs_default_country") || "";
    return Array.from(new Set(raw.split(/[,\n]/).map((v) => countryCode(v)).filter(Boolean)));
  } catch {
    return [];
  }
}

function NicheRules({ query }: { query: string }) {
  const rules = useLoad(() => getAuditRules(), []);
  if (rules.error) return null;
  const nicheRules = (rules.data?.rules ?? []).filter((r) => r.family === "niche");
  const tokens = query.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
  const matched = tokens.length
    ? nicheRules.filter((r) => tokens.some((t) => `${r.niche} ${r.name} ${r.id} ${r.evidence || ""}`.toLowerCase().includes(t)))
    : nicheRules;
  return (
    <details className="stack-sm" style={{ marginTop: 8 }}>
      <summary className="small secondary" style={{ cursor: "pointer" }}>Niche audit checks {rules.data ? `(${matched.length})` : ""}</summary>
      {rules.loading && !rules.data ? <Skeleton h={28} /> : matched.length ? (
        <ul className="small secondary" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
          {matched.map((r) => <li key={r.id}><strong>{r.name}</strong> <span className="muted">({r.niche}, {r.severity})</span></li>)}
        </ul>
      ) : (
        <p className="small muted" style={{ marginTop: 6 }}>No niche-specific rule matches that text. Generic page checks (HTTPS, mobile, call to action, schema, speed) still run.</p>
      )}
    </details>
  );
}

const SUGGEST_CACHE_KEY = "rs_suggest_cache_v1";

function suggestCacheKey(kind: string, query: string, country?: string): string {
  return `${kind}|${country || ""}|${query.trim().toLowerCase()}`;
}

function readSuggestCache(key: string): { value: string; label: string }[] {
  try {
    const all = JSON.parse(window.localStorage.getItem(SUGGEST_CACHE_KEY) || "{}");
    const items = all && all[key];
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

function writeSuggestCache(key: string, items: { value: string; label: string }[]) {
  try {
    const all = JSON.parse(window.localStorage.getItem(SUGGEST_CACHE_KEY) || "{}") || {};
    all[key] = items;
    const keys = Object.keys(all);
    for (const old of keys.slice(0, Math.max(0, keys.length - 40))) delete all[old];
    window.localStorage.setItem(SUGGEST_CACHE_KEY, JSON.stringify(all));
  } catch { /* local-only suggestion knowledge */ }
}

function Suggestions({ kind, query, country, onPick }: { kind: "niche" | "place"; query: string; country?: string; onPick: (v: string) => void }) {
  const trimmed = query.trim();
  const cacheKey = suggestCacheKey(kind, trimmed, country);
  const [items, setItems] = useState<{ value: string; label: string }[]>(() => (trimmed ? readSuggestCache(cacheKey) : []));
  useEffect(() => {
    if (!trimmed) { setItems([]); return undefined; }
    let live = true;
    const cached = readSuggestCache(cacheKey);
    if (cached.length) setItems(cached);
    const timer = window.setTimeout(() => {
      getSuggestions(kind, trimmed, country)
        .then((r) => {
          if (!live) return;
          const next = r.suggestions || [];
          setItems(next);
          writeSuggestCache(cacheKey, next);
        })
        .catch(() => { if (live && !cached.length) setItems([]); });
    }, 160);
    return () => { live = false; window.clearTimeout(timer); };
  }, [kind, trimmed, country, cacheKey]);
  if (!items.length) return null;
  return (
    <div className="chips" style={{ marginTop: 6 }} aria-label={kind === "niche" ? "Suggested niches" : "Suggested locations"}>
      {items.map((s) => (
        <button key={s.value} type="button" className="chip" style={{ cursor: "pointer" }} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(s.value)}>
          {s.label}
        </button>
      ))}
    </div>
  );
}

function CountryPicker({ selected, onChange }: { selected: string[]; onChange: (codes: string[]) => void }) {
  const [query, setQuery] = useState("");
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return COUNTRIES.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q || c.code.toLowerCase().startsWith(q)).slice(0, 8);
  }, [query]);
  const add = (code: string) => {
    if (!selected.includes(code)) onChange([...selected, code]);
    setQuery("");
  };
  const remove = (code: string) => onChange(selected.filter((c) => c !== code));
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && matches[0]) {
      e.preventDefault();
      add(matches[0].code);
    }
  };
  return (
    <div className="field span-2">
      <label className="field-label" htmlFor="disc-country-search">Countries <span aria-hidden="true">*</span></label>
      {selected.length ? (
        <div className="chips" aria-label="Selected countries">
          {selected.map((code) => {
            const c = countryByCode(code);
            return (
              <span key={code} className="chip" data-on="true">
                {c ? `${c.name} (${code})` : code}
                <button type="button" className="btn btn-ghost btn-icon" style={{ minHeight: 24, width: 24, height: 24, padding: 0 }} aria-label={`Remove ${c?.name || code}`} onClick={() => remove(code)}>×</button>
              </span>
            );
          })}
        </div>
      ) : null}
      <div className="picker-wrap">
        <input
          id="disc-country-search"
          className="input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
          placeholder="Search 280 countries or type a code, for example Morocco or MA"
          autoComplete="off"
        />
        {query.trim() ? (
          <ul className="select-list" role="listbox" aria-label="Country matches">
            {matches.length === 0 ? <li className="small muted" style={{ padding: "8px 12px" }}>No country matches "{query.trim()}".</li> : null}
            {matches.map((c) => (
              <li key={c.code}>
                <button type="button" role="option" className="chip" style={{ width: "100%", justifyContent: "space-between", border: 0, borderRadius: 0, background: "transparent" }} onClick={() => add(c.code)}>
                  {c.name}<span className="small muted">{c.code}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <p className="field-help">Pick one or more countries. Press Enter to add the first match. Leave locations empty to search the whole country.</p>
    </div>
  );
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

function discoveryFilterLabel(filters: { website?: string; min_rating?: number; min_reviews?: number; whatsapp?: string; reception?: string; email?: string } | undefined): string {
  if (!filters) return "";
  const parts: string[] = [];
  if (filters.website === "no") parts.push("no website");
  if (filters.website === "yes") parts.push("has a website");
  if (Number(filters.min_rating || 0) > 0) parts.push(`rating ${filters.min_rating}+`);
  if (Number(filters.min_reviews || 0) > 0) parts.push(`${filters.min_reviews}+ reviews`);
  if (filters.whatsapp === "yes") parts.push("WhatsApp verified");
  if (filters.whatsapp === "no") parts.push("no verified WhatsApp");
  if (filters.reception === "yes") parts.push("reception or landline");
  if (filters.reception === "no") parts.push("no reception or landline");
  if (filters.email === "yes") parts.push("email found");
  if (filters.email === "no") parts.push("no email found");
  return parts.join(", ");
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
  const { readOnly, readOnlyReason, caps } = useSession();
  const toast = useToast();
  const providersLoad = useLoad(() => getProviders(), []);
  const recent = useLoad(() => listDiscoveryJobs(8), []);
  const usageLoad = useLoad(() => getUsage(), []);
  const scheduleLoad = useLoad(() => listScheduledJobs(), []);
  const [countries, setCountries] = useState<string[]>(initialCountries);
  const [intervalMinutes, setIntervalMinutes] = useState("1440");
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [handoff, setHandoff] = useState<CliHandoffResponse | null>(null);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [locationText, setLocationText] = useState("");
  const [cityText, setCityText] = useState("");
  const [recentPlaces, setRecentPlaces] = useState<RecentPlace[]>(loadRecentPlaces);
  const [websiteFilter, setWebsiteFilter] = useState("any");
  const [whatsappFilter, setWhatsappFilter] = useState("any");
  const [receptionFilter, setReceptionFilter] = useState("any");
  const [emailFilter, setEmailFilter] = useState("any");
  const [minRating, setMinRating] = useState("");
  const [minReviews, setMinReviews] = useState("");
  const canFilters = Boolean(caps.leadFilters);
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
  const [runIn, setRunIn] = useState<"web" | "cli">("web");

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
  const updateCountries = (next: string[]) => {
    setCountries(next);
    clearPreview();
    try { window.localStorage.setItem("rs_default_country", next.join(",")); } catch { /* local-only preference */ }
  };
  const niches = useMemo(() => Array.from(new Set(splitList(nicheText))), [nicheText]);
  const locationLines = useMemo(() => locationText.split("\n").map((line) => line.trim()).filter(Boolean), [locationText]);
  const cityLines = useMemo(() => cityText.split("\n").map((line) => line.trim()).filter(Boolean), [cityText]);
  const placeLines = useMemo(
    () => [...locationLines.map((line) => ({ line, type: "locality" })), ...cityLines.map((line) => ({ line, type: "city" }))],
    [locationLines, cityLines],
  );

  // Each line is either a place name (single selected country) or "Place, CC".
  // With several countries, a place line must carry its own country code.
  const parsedLocations = useMemo(() => {
    const out: { raw_input: string; country_code?: string; type?: string }[] = [];
    for (const item of placeLines) {
      const match = item.line.match(/^(.*?)[,\s]+([A-Za-z]{2})$/);
      if (countries.length > 1) {
        const code = match ? countryCode(match[2]) : "";
        if (!code) return [];
        out.push({ raw_input: match ? match[1].trim() : item.line, country_code: code, type: item.type });
      } else {
        const bare = match && !item.line.includes(",") && item.line.length <= 2 ? item.line : null;
        out.push({ raw_input: bare ? "" : item.line, country_code: countries[0], type: item.type });
      }
    }
    return out;
  }, [placeLines, countries]);

  const rememberPlaces = (places: { raw_input: string; country_code?: string; type?: string }[]) => {
    const next = [...recentPlaces];
    for (const place of places) {
      const name = String(place.raw_input || "").trim();
      if (!name) continue;
      const country = String(place.country_code || "");
      const kind: "area" | "city" = place.type === "city" ? "city" : "area";
      const key = (p: RecentPlace) => `${p.kind}|${p.name.toLowerCase()}|${p.country}`;
      const entry: RecentPlace = { name, country, kind };
      const rest = next.filter((p) => key(p) !== key(entry));
      next.splice(0, next.length, entry, ...rest);
    }
    setRecentPlaces(next.slice(0, 12));
    saveRecentPlaces(next);
  };

  const recentlyUsed = useMemo(() => {
    const visible = recentPlaces.filter((p) => !p.country || !countries.length || countries.includes(p.country));
    return (visible.length ? visible : recentPlaces).slice(0, 8);
  }, [recentPlaces, countries]);

  const addRecentPlace = (p: RecentPlace) => {
    const label = p.country && countries.length !== 1 ? `${p.name}, ${p.country}` : p.name;
    if (p.kind === "city") {
      const lines = cityText.split("\n").map((l) => l.trim()).filter(Boolean);
      if (!lines.some((l) => l.toLowerCase() === label.toLowerCase())) lines.push(label);
      setCityText(lines.join("\n"));
    } else {
      const lines = locationText.split("\n").map((l) => l.trim()).filter(Boolean);
      if (!lines.some((l) => l.toLowerCase() === label.toLowerCase())) lines.push(label);
      setLocationText(lines.join("\n"));
    }
    clearPreview();
  };

  const planBody = useMemo(() => {
    const body: Record<string, unknown> = {
      countries,
      niches,
      search: searchMode === "custom" ? { mode: searchMode, fetch_mode: fetchMode } : { mode: searchMode },
      target: { scope: targetScope, value: Number(targetValue) || 0, include_existing: includeExisting },
    };
    if (canFilters) {
      body.filters = {
        website: websiteFilter, min_rating: Number(minRating) || 0, min_reviews: Number(minReviews) || 0,
        whatsapp: whatsappFilter, reception: receptionFilter, email: emailFilter,
      };
    }
    if (parsedLocations.length) body.locations = parsedLocations;
    return body;
  }, [countries, niches, searchMode, fetchMode, targetScope, targetValue, includeExisting, parsedLocations, websiteFilter, whatsappFilter, receptionFilter, emailFilter, minRating, minReviews, canFilters]);

  const filtersActive = canFilters && (websiteFilter !== "any" || whatsappFilter !== "any" || receptionFilter !== "any" || emailFilter !== "any" || Number(minRating) > 0 || Number(minReviews) > 0);

  const refreshPreview = async () => {
    if (previewing) return;
    setPreviewError(null); setPreviewing(true);
    try {
      const res = await previewDiscoveryPlan(planBody);
      setPreview(res);
      rememberPlaces(parsedLocations);
    } catch (e) {
      setPreview(null);
      setPreviewError(e);
    } finally { setPreviewing(false); }
  };

  const clearPreview = () => { setPreview(null); setPreviewError(null); };

  const run = async () => {
    if (busy) return;
    if (!countries.length) { setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "Select at least one country." })); return; }
    if (!niches.length) { setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "Enter at least one niche or category." })); return; }
    if (countries.length > 1 && placeLines.length && !parsedLocations.length) {
      setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "With several countries, write each place line as \"Place, CC\" (for example \"London, GB\") or leave both place boxes empty for country-wide search." }));
      return;
    }
    setError(null); setBusy(true); setJob(null); setSavedKeys(new Set());
    try {
      const res = await startDiscovery(planBody);
      setJob(res.job);
      rememberPlaces(parsedLocations);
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

  // Deep link from Overview: /discovery?job=123 opens that run once.
  const { loc } = useRouter();
  const openedJob = useRef(0);
  useEffect(() => {
    const jobId = Number(loc.search.get("job")) || 0;
    if (!jobId || openedJob.current === jobId) return;
    openedJob.current = jobId;
    void openRecent(jobId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.search]);

  const queueRun = async () => {
    if (busy) return;
    if (!countries.length || !niches.length) {
      setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "Select at least one country and enter one niche before queuing a job." }));
      return;
    }
    if (countries.length > 1 && placeLines.length && !parsedLocations.length) {
      setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "With several countries, write each place line as \"Place, CC\" (for example \"London, GB\") or leave both place boxes empty." }));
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

  const placeError = previewError instanceof ApiError && previewError.suggestions.length
    ? previewError
    : error instanceof ApiError && error.suggestions.length ? error : null;
  const placeHints: PlaceSuggestion[] = placeError ? placeError.suggestions : [];
  const applyPlaceHint = (s: PlaceSuggestion) => {
    let replacement = s.value || s.label || s.name || "";
    if (countries.length <= 1 && s.country_code) {
      if (!countries.length || s.country_code !== countries[0]) updateCountries([s.country_code]);
      replacement = s.name || s.value || s.label || "";
    }
    if (!replacement) return;
    const typed = (placeError?.query || "").trim().toLowerCase();
    const swap = (text: string): string => {
      const lines = text.split("\n");
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim();
        if ((typed && line.toLowerCase() === typed) || (!typed && line && line.toLowerCase() === (s.name || "").toLowerCase())) {
          lines[i] = replacement;
          return lines.join("\n");
        }
      }
      return text;
    };
    const nextLoc = swap(locationText);
    if (nextLoc !== locationText) setLocationText(nextLoc);
    else {
      const nextCity = swap(cityText);
      if (nextCity !== cityText) setCityText(nextCity);
      else setLocationText((locationText.trim() ? locationText.replace(/\n?$/, "\n") : "") + replacement);
    }
    setError(null);
    setPreviewError(null);
    clearPreview();
  };

  const planProblem = (): string => {
    if (!countries.length) return "Select at least one country.";
    if (!niches.length) return "Enter at least one niche or category.";
    if (countries.length > 1 && placeLines.length && !parsedLocations.length) return "With several countries, write each place line as \"Place, CC\" (for example \"London, GB\") or leave both place boxes empty for country-wide search.";
    return "";
  };

  const sendToCli = async () => {
    if (handoffBusy) return;
    const problem = planProblem();
    if (problem) { setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: problem })); return; }
    setError(null); setHandoffBusy(true);
    try {
      const res = await createCliHandoff(planBody);
      setHandoff(res);
      toast.push("success", `Plan sent to CLI as job #${res.handoff?.job_id}. Run the handoff command in your terminal.`);
      recent.reload();
    } catch (e) { setError(e); } finally { setHandoffBusy(false); }
  };

  const schedulePlan = async () => {
    if (scheduleBusy) return;
    const problem = planProblem();
    if (problem) { setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: problem })); return; }
    setError(null); setScheduleBusy(true);
    try {
      await createScheduledJob({ ...planBody, interval_minutes: Number(intervalMinutes) });
      toast.push("success", "Scheduled run saved. The server runs it when it is due.");
      scheduleLoad.reload();
    } catch (e) { setError(e); } finally { setScheduleBusy(false); }
  };

  const scheduleAction = async (id: number, action: "pause" | "resume" | "delete" | "run-now") => {
    if (scheduleBusy) return;
    setError(null); setScheduleBusy(true);
    try {
      const res = await scheduledJobAction(id, action);
      if (action === "run-now" && res.job) {
        setJob(res.job);
        setSavedKeys(new Set());
        toast.push(res.job.status === "failed" ? "error" : "success", `Scheduled run #${id} finished with state ${res.job.status}.`);
        recent.reload();
        usageLoad.reload();
      } else if (action === "delete") {
        toast.push("info", `Scheduled run #${id} deleted.`);
      }
      scheduleLoad.reload();
    } catch (e) { setError(e); } finally { setScheduleBusy(false); }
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
    if (niches.length !== 1) return "";
    if (!parsedLocations.length && placeLines.length) return "";
    if (parsedLocations.length > 1) return "";
    if (targetScope !== "job_total_unique" || includeExisting || filtersActive) return "";
    const providerMode = searchMode === "precise" ? "serp" : searchMode === "expanded" ? "free" : searchMode === "custom" ? (fetchMode === "api" ? "serp" : fetchMode) : "auto";
    const parts = ["rentasweep", "sweep", "--country", shellQuote(countries[0]), "--niche", shellQuote(niches[0]), "--limit", String(Number(targetValue) || 10), "--mode", providerMode];
    if (parsedLocations.length === 1 && parsedLocations[0].raw_input) parts.push("--place", shellQuote(parsedLocations[0].raw_input));
    parts.push("--yes");
    return parts.join(" ");
  }, [countries, niches, parsedLocations, placeLines, targetScope, includeExisting, searchMode, fetchMode, targetValue, filtersActive]);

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
        Find local businesses by country, city and niche, then audit their websites. Pick where each run happens: in this browser or in your paired CLI.
      </PageHead>

      {usage ? (
        <section className="panel stack-sm" aria-label="Plan usage">
          <p className="small secondary">
            Plan {usage.plan}: {usage.remaining < 0 ? "no lead cap" : `${usage.remaining} lead${usage.remaining === 1 ? "" : "s"} left`}
            {usage.burst_limit != null ? ` in the current ${usage.burst_window_hours ?? 12}h window (${usage.burst_used ?? 0} of ${usage.burst_limit} used)` : ""}
            {usage.monthly_limit != null ? ` | this month ${usage.monthly_used ?? 0} of ${usage.monthly_limit}` : ""}.
            {" "}Saving leads uses this allowance. Duplicates, Do Not Contact matches and failed audits are free.
          </p>
          {usageLoad.error ? <ErrorBanner error={usageLoad.error} onRetry={usageLoad.reload} /> : null}
        </section>
      ) : null}

      <section className="panel stack" aria-labelledby="disc-form-h">
        <div>
          <h2 id="disc-form-h">Discovery plan</h2>
          <p className="secondary small">Build a list of local businesses and audit their public websites. You get the business name, website, phone, rating, friction score, findings and a Proof Card. Nothing is saved until you choose a candidate, so you can search freely first.</p>
        </div>
        {providersLoad.error ? <Banner tone="warning" title="Provider status could not be loaded">Runs still use the server provider settings. <Button onClick={providersLoad.reload}>Retry</Button></Banner> : null}
        {!providersLoad.loading && providersLoad.data ? (
          <p className="small secondary">
            {paidConfigured.length ? `Paid providers configured: ${paidConfigured.join(", ")}.` : "No paid provider is configured. Hybrid and free modes use DuckDuckGo."}{" "}
            <Link to="/connections">Provider connections</Link>
          </p>
        ) : null}

        <div className="form-grid two">
          <CountryPicker selected={countries} onChange={updateCountries} />
          <div className="span-2">
            <TextField label="Niches or categories" required value={nicheText} onChange={(v) => { setNicheText(v); clearPreview(); }} placeholder="dentist, dental clinic" maxLength={300} help="Separate several niches with commas. Pick a suggestion or type your own." />
            <Suggestions kind="niche" query={(nicheText.split(",").pop() || "").trim()} onPick={(v) => {
              const parts = nicheText.split(",").map((p) => p.trim()).filter(Boolean);
              if (!nicheText.trim() || nicheText.trim().endsWith(",")) parts.push(v);
              else { parts.pop(); if (!parts.some((p) => p.toLowerCase() === v.toLowerCase())) parts.push(v); }
              setNicheText(parts.join(", "));
              clearPreview();
            }} />
            <NicheRules query={nicheText} />
          </div>
          <div className="span-2 form-grid two">
            <div>
              <label className="label" htmlFor="disc-locations">Area or region (optional)</label>
              <textarea id="disc-locations" className="input" rows={2} value={locationText} onChange={(e) => { setLocationText(e.target.value); clearPreview(); }} placeholder={"London\nManchester"} maxLength={600} />
              <Suggestions kind="place" country={countries.length === 1 ? countries[0] : ""} query={(locationText.split("\n").pop() || "").trim()} onPick={(v) => {
                const lines = locationText.split("\n").map((l) => l.trim()).filter(Boolean);
                const typed = (locationText.split("\n").pop() || "").trim();
                if (typed && lines.length) lines.pop();
                if (!lines.some((l) => l.toLowerCase() === v.toLowerCase())) lines.push(v);
                setLocationText(lines.join("\n"));
                clearPreview();
              }} />
              <p className="small muted">Pick a zone from your country packs or type your own. One area per line.</p>
            </div>
            <div>
              <label className="label" htmlFor="disc-cities">City (optional)</label>
              <textarea id="disc-cities" className="input" rows={2} value={cityText} onChange={(e) => { setCityText(e.target.value); clearPreview(); }} placeholder={"London\nManchester"} maxLength={600} />
              <Suggestions kind="place" country={countries.length === 1 ? countries[0] : ""} query={(cityText.split("\n").pop() || "").trim()} onPick={(v) => {
                const lines = cityText.split("\n").map((l) => l.trim()).filter(Boolean);
                const typed = (cityText.split("\n").pop() || "").trim();
                if (typed && lines.length) lines.pop();
                if (!lines.some((l) => l.toLowerCase() === v.toLowerCase())) lines.push(v);
                setCityText(lines.join("\n"));
                clearPreview();
              }} />
              <p className="small muted">Use this box for city searches. One city per line.</p>
            </div>
            <p className="small muted span-2" style={{ margin: 0 }}>Both place boxes are optional. Leave both empty to search each selected country as a whole. With several countries, write each line as "Place, CC" (for example "London, GB").</p>
            {recentlyUsed.length ? (
              <div className="stack-sm span-2">
                <span className="label">Recent places</span>
                <div className="chips" aria-label="Recent places">
                  {recentlyUsed.map((p) => (
                    <button key={`${p.kind}|${p.name}|${p.country}`} type="button" className="chip" style={{ cursor: "pointer" }} onClick={() => addRecentPlace(p)}>
                      {p.name}{p.country ? `, ${p.country}` : ""} <span className="muted">({p.kind === "city" ? "city" : "area"})</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
          <Select label="Search mode" value={searchMode} options={SEARCH_MODE_OPTIONS} onChange={(v) => { setSearchMode(v); clearPreview(); }} />
          {searchMode === "custom" ? <Select label="Provider order" value={fetchMode} options={FETCH_MODE_OPTIONS} onChange={(v) => { setFetchMode(v); clearPreview(); }} /> : <div />}
          <Select label="Target counts" value={targetScope} options={TARGET_SCOPE_OPTIONS} onChange={(v) => { setTargetScope(v); clearPreview(); }} />
          <TextField label="Target value" required value={targetValue} onChange={(v) => { setTargetValue(v.replace(/[^0-9]/g, "").slice(0, 3)); clearPreview(); }} placeholder="10" maxLength={3} help="1 to 500 leads. A ceiling, not a guaranteed count." />
          <div className="span-2 stack-sm">
            <span className="label">Lead requirements</span>
            {canFilters ? (
              <div className="smart-filters" role="group" aria-label="Lead requirements">
                <Select label="Website" value={websiteFilter} options={WEBSITE_FILTER_OPTIONS} onChange={(v) => { setWebsiteFilter(v); clearPreview(); }} />
                <Select label="WhatsApp verified" value={whatsappFilter} options={ANY_YES_NO_OPTIONS} onChange={(v) => { setWhatsappFilter(v); clearPreview(); }} />
                <Select label="Reception or landline" value={receptionFilter} options={ANY_YES_NO_OPTIONS} onChange={(v) => { setReceptionFilter(v); clearPreview(); }} />
                <Select label="Email found" value={emailFilter} options={ANY_YES_NO_OPTIONS} onChange={(v) => { setEmailFilter(v); clearPreview(); }} />
                <TextField className="smart-reviews" hideOptional label="Min rating" value={minRating} onChange={(v) => { setMinRating(v.replace(/[^0-9.]/g, "").slice(0, 3)); clearPreview(); }} inputMode="decimal" placeholder="Any" maxLength={3} />
                <TextField className="smart-reviews" hideOptional label="Min reviews" value={minReviews} onChange={(v) => { setMinReviews(v.replace(/[^0-9]/g, "").slice(0, 6)); clearPreview(); }} inputMode="numeric" placeholder="Any" maxLength={6} />
              </div>
            ) : (
              <p className="smart-lock"><Icon name="lock" size={16} /> <span>Lead requirements (website, rating, review count, WhatsApp, reception and email) are not included in your plan right now.</span> <Link to="/billing">See plans</Link></p>
            )}
            {canFilters ? <p className="small muted" style={{ margin: 0 }}>Website, rating and review limits use provider data. WhatsApp, reception and email are checked during the website audit. Free search results without rating or review data do not match a non-zero limit.</p> : null}
          </div>
          <label className="row small" style={{ alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={includeExisting} onChange={(e) => { setIncludeExisting(e.target.checked); clearPreview(); }} />
            Count already saved leads toward the target
          </label>
        </div>

        <fieldset className="run-in">
          <legend>Run this plan in</legend>
          <label className={runIn === "web" ? "run-in-option is-active" : "run-in-option"}>
            <input type="radio" name="disc-run-in" checked={runIn === "web"} onChange={() => setRunIn("web")} disabled={!caps.webDiscovery} />
            <span><strong>This browser</strong><small>Run now and save candidates to your workspace.</small></span>
          </label>
          <label className={runIn === "cli" ? "run-in-option is-active" : "run-in-option"}>
            <input type="radio" name="disc-run-in" checked={runIn === "cli"} onChange={() => setRunIn("cli")} disabled={!caps.cliHandoff} />
            <span><strong>CLI terminal</strong><small>Send this plan to your paired CLI. Run it with <code>rentasweep handoff run</code>.</small></span>
          </label>
        </fieldset>
        {!caps.webDiscovery && !caps.cliHandoff ? <Banner tone="warning" title="Discovery is paused">Discovery is not enabled for your plan right now.</Banner> : null}
        <div className="row" style={{ alignItems: "center" }}>
          <Button onClick={() => void refreshPreview()} loading={previewing} disabledReason={readOnly ? readOnlyReason : undefined}>{previewing ? "Building preview" : "Preview plan"}</Button>
          {runIn === "web" && caps.webDiscovery ? (
            <>
              <Button variant="primary" loading={busy} disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => void run()}>{busy ? "Running discovery" : "Run in browser"}</Button>
              <Button loading={jobBusy} disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => void queueRun()}>Queue for later</Button>
            </>
          ) : null}
          {runIn === "cli" && caps.cliHandoff ? (
            <Button variant="primary" loading={handoffBusy} disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => void sendToCli()}>Send to CLI</Button>
          ) : null}
          {busy ? <span className="small secondary" role="status">Searching and auditing websites. Multi-partition plans can take longer.</span> : null}
        </div>
        {runIn === "cli" ? <p className="small muted">Send to CLI creates one queued job. No paired device yet? <a href="/cli">Install and pair the CLI</a>, then run the handoff command.</p> : null}
        {error ? <ErrorBanner error={error} /> : null}
        {previewError ? <ErrorBanner error={previewError} /> : null}
        {placeHints.length ? (
          <div className="stack-sm" role="status">
            <span className="small secondary">Did you mean:</span>
            <div className="chips">
              {placeHints.map((s) => (
                <button key={s.label || s.name || s.value} type="button" className="chip" style={{ cursor: "pointer" }} onClick={() => applyPlaceHint(s)}>
                  {s.label || s.name || s.value}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {preview && planning ? (
          <div className="card stack" aria-label="Plan preview">
            <div className="row-between">
              <h3>Plan preview</h3>
              <Button onClick={downloadPlan}>Download plan JSON</Button>
            </div>
            <TargetSummaryLine summary={preview.target_summary || planning.target_summary} />
            {discoveryFilterLabel(preview.plan.filters) ? <p className="small secondary">Lead filters: {discoveryFilterLabel(preview.plan.filters)}.</p> : null}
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

      {handoff?.handoff ? (
        <section className="panel stack" aria-labelledby="disc-handoff-h">
          <div className="row-between">
            <div>
              <h2 id="disc-handoff-h">Plan sent to CLI</h2>
              <p className="small secondary">Job #{handoff.handoff.job_id} is queued on the server for this plan. The terminal runs this same job, so no second job is created.</p>
            </div>
            <span className="badge badge-info">Job #{handoff.handoff.job_id}</span>
          </div>
          <p className="small secondary">{handoff.handoff.cli_connected ? "A paired CLI device is connected to your account. Run this command in your terminal within 24 hours:" : "No paired CLI device is visible yet. Install and pair the CLI on the CLI page, then run this command within 24 hours:"}</p>
          <div className="row"><code className="wrap-any">{handoff.command || "rentasweep handoff run"}</code><CopyButton text={handoff.command || "rentasweep handoff run"} label="Copy command" /></div>
          <div className="row"><a className="btn" href="/cli">Open CLI install and pairing</a><Link to="/discovery" className="btn btn-ghost" onClick={() => setHandoff(null)}>Dismiss</Link></div>
        </section>
      ) : null}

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
              Provider: {modeUsed || "none"}. Found {counts.found ?? 0}, unique {counts.unique ?? 0}, accepted {counts.accepted ?? candidates.length}, audited {counts.audited ?? 0}, filtered out {counts.filtered_skipped ?? 0}, Do Not Contact skipped {counts.dnc_skipped ?? 0}, already saved {counts.already_saved ?? 0}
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

      <section className="panel stack" aria-labelledby="disc-sched-h">
        <div>
          <h2 id="disc-sched-h">Scheduled runs</h2>
          <p className="secondary small">Repeat this plan automatically. The server checks due runs every 5 minutes. Saving leads uses your normal allowance.</p>
        </div>
        {scheduleLoad.loading && !scheduleLoad.data ? <Skeleton h={50} /> : scheduleLoad.error ? <ErrorBanner error={scheduleLoad.error} onRetry={scheduleLoad.reload} /> : !scheduleLoad.data?.eligible ? (
          <Banner tone="info" title="Pro plan feature">Scheduled discovery runs are included with Pro, Agency and Owner. Your current plan: {scheduleLoad.data?.plan || caps.plan || "FREE"}.</Banner>
        ) : (
          <>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <Select label="Repeat every" value={intervalMinutes} options={[{ value: "60", label: "Hour" }, { value: "360", label: "6 hours" }, { value: "720", label: "12 hours" }, { value: "1440", label: "Day" }, { value: "4320", label: "3 days" }, { value: "10080", label: "Week" }]} onChange={setIntervalMinutes} />
              <Button variant="primary" loading={scheduleBusy} disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => void schedulePlan()}>Schedule current plan</Button>
            </div>
            {(scheduleLoad.data?.schedules ?? []).length === 0 ? <p className="small muted">No scheduled runs yet. Set a repeat interval and schedule the plan above.</p> : (
              <ul className="leak-list">
                {(scheduleLoad.data?.schedules ?? []).map((s) => (
                  <li key={s.id} className="leak row-between">
                    <div>
                      <strong>{s.name || `Scheduled run #${s.id}`}</strong> <span className={`badge ${s.status === "active" ? "badge-success" : "badge-neutral"}`}>{s.status}</span>
                      <div className="small muted">Every {s.interval_minutes} min | next {formatDateTime(s.next_run_at)} | last {s.last_status || "not run yet"}{s.last_job_id ? ` (job #${s.last_job_id})` : ""} | {s.runs_count ?? 0} run{(s.runs_count ?? 0) === 1 ? "" : "s"}{s.last_error ? ` | ${s.last_error}` : ""}</div>
                    </div>
                    <div className="row">
                      {s.status === "active" ? <Button onClick={() => void scheduleAction(s.id, "pause")}>Pause</Button> : <Button onClick={() => void scheduleAction(s.id, "resume")}>Resume</Button>}
                      <Button loading={scheduleBusy} disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => void scheduleAction(s.id, "run-now")}>Run now</Button>
                      <Button variant="danger" disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => { if (window.confirm("Delete this scheduled run?")) void scheduleAction(s.id, "delete"); }}>Delete</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className="panel stack" aria-labelledby="disc-recent-h">
        <h2 id="disc-recent-h">Recent runs</h2>
        {recent.loading && !recent.data ? (
          <div className="run-list" role="status" aria-label="Loading recent runs">
            {[0, 1, 2].map((i) => <div key={i} className="run-skel"><Skeleton h={38} w={38} /><div className="grow stack-sm"><Skeleton h={12} w="55%" /><Skeleton h={10} w="30%" /></div></div>)}
          </div>
        ) : recent.error ? <ErrorBanner error={recent.error} onRetry={recent.reload} /> : (recent.data?.jobs ?? []).length === 0 ? (
          <p className="small secondary">No discovery runs yet. Completed and failed runs appear here so you can reopen their results.</p>
        ) : (
          <ul className="run-list">
            {(recent.data?.jobs ?? []).map((j) => {
              const failed = j.status === "failed";
              const done = j.status === "completed";
              return (
                <li key={j.id} className="run-row">
                  <span className={`run-ic ${done ? "is-done" : failed ? "is-fail" : ""}`} aria-hidden="true"><Icon name={done ? "check" : failed ? "alert" : "search"} /></span>
                  <div className="run-main">
                    <span className="run-query">{j.query || `${j.category || "business"} in ${j.location || "your area"}`}</span>
                    <span className="run-meta"><span className="run-id">#{j.id}</span><span>{formatDate(j.created_at)}</span><span className={`badge ${failed ? "badge-critical" : done ? "badge-success" : "badge-warning"}`}>{STATUS_LABEL[j.status] || j.status}</span></span>
                  </div>
                  <div className="run-side">
                    <Button onClick={() => void openRecent(j.id)} aria-label={`View results for run ${j.id}`}>View results <Icon name="right" size={16} /></Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
