import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useRouter } from "../../router.tsx";
import { addManualLead, bulkLeads, deleteLeads, exportLeads, getLead, listLeads, pushWebhook } from "../../api/endpoints.ts";
import type { AddManualResponse, Lead } from "../../api/types.ts";
import { ApiError } from "../../lib/errors.ts";
import { ALL_SORT_OPTIONS, CHANNEL_FILTERS, EMAIL_FILTERS, PAGE_SIZES, RECEPTION_FILTERS, SNIPER_FILTERS, SORT_OPTIONS, STATUS_FILTERS, WEBSITE_FILTERS, WHATSAPP_FILTERS, activeFilterCount, clearFilters, pageCount, queryFromParams, queryToParams, stripGatedFilters, withFilter } from "../../lib/filters.ts";
import type { LeadQuery } from "../../lib/filters.ts";
import { formatDate, hostOf, quotaView } from "../../lib/format.ts";
import { normaliseWebsiteInput } from "../../lib/safeUrl.ts";
import { useSession } from "../../state/session.tsx";
import { useToast } from "../../state/toast.tsx";
import { Banner, Button, ConfirmDialog, ContactLabel, Dialog, EmptyState, ErrorBanner, PageHead, ScoreBadge, Select, Skeleton, TextField, useMedia } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { useLoad } from "./data.ts";
import { LeadDrawer, STATUS_CHOICES } from "./LeadDrawer.tsx";
import { loadSavedViews, saveView } from "../../lib/savedViews.ts";
import type { SavedView } from "../../lib/savedViews.ts";

const BULK_MAX = 100;

function useSelection(ids: number[]) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  // Selection is limited to rows on screen; it is cleared whenever the visible set changes.
  const key = ids.join(",");
  useEffect(() => setSel(new Set()), [key]);
  const toggle = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = ids.length > 0 && ids.every((i) => sel.has(i));
  const some = ids.some((i) => sel.has(i));
  const setAll = (on: boolean) => setSel(on ? new Set(ids) : new Set());
  return { sel, toggle, all, some, setAll, clear: () => setSel(new Set()) };
}

function FiltersBar({ query, onChange, views, onApplyView, onSaveView, canFilters, canSort }: { query: LeadQuery; onChange: (q: LeadQuery) => void; views: SavedView[]; onApplyView: (v: SavedView) => void; onSaveView: () => void; canFilters: boolean; canSort: boolean }) {
  const [text, setText] = useState(query.q);
  const [open, setOpen] = useState(false);
  const wide = useMedia("(min-width: 900px)");
  useEffect(() => setText(query.q), [query.q]);
  useEffect(() => {
    if (text.trim() === query.q) return undefined;
    const t = window.setTimeout(() => onChange(withFilter(query, { q: text.trim() })), 450);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const count = activeFilterCount(query);
  const showPanel = wide || open;
  return (
    <div className="panel stack-sm" role="search" aria-label="Filter leads">
      <div className="row" style={{ alignItems: "flex-end" }}>
        <TextField className="grow" hideOptional label="Search leads" value={text} onChange={setText} placeholder="Business, niche or place" maxLength={120} />
        {!wide ? <Button icon="filter" aria-expanded={open} aria-controls="lead-filters" onClick={() => setOpen((o) => !o)}>Filters{count ? ` (${count})` : ""}</Button> : null}
      </div>
      {showPanel ? (
        <div id="lead-filters" className="stack-sm">
          <div className="row" style={{ alignItems: "flex-end" }}>
            <Select label="Status" value={query.status} options={[{ value: "", label: "All statuses" }, ...STATUS_FILTERS.map((s) => ({ value: s, label: s }))]} onChange={(v) => onChange(withFilter(query, { status: v }))} />
            <Select label="Channel" value={query.channel} options={[{ value: "", label: "All channels" }, ...CHANNEL_FILTERS]} onChange={(v) => onChange(withFilter(query, { channel: v }))} />
            <Select label="Sort" value={query.sort} options={canSort ? ALL_SORT_OPTIONS : SORT_OPTIONS} onChange={(v) => onChange(withFilter(query, { sort: v }))} />
          </div>
          <div className="smart-filters" role="group" aria-label="Smart filters">
            {canFilters ? (
              <>
                <Select label="Website" value={query.website} options={WEBSITE_FILTERS} onChange={(v) => onChange(withFilter(query, { website: v }))} />
                <Select label="WhatsApp" value={query.whatsapp} options={WHATSAPP_FILTERS} onChange={(v) => onChange(withFilter(query, { whatsapp: v }))} />
                <Select label="Reception" value={query.reception} options={RECEPTION_FILTERS} onChange={(v) => onChange(withFilter(query, { reception: v }))} />
                <Select label="Email" value={query.email} options={EMAIL_FILTERS} onChange={(v) => onChange(withFilter(query, { email: v }))} />
                <TextField className="smart-reviews" hideOptional label="Min reviews" value={query.minReviews} onChange={(v) => onChange(withFilter(query, { minReviews: v.replace(/[^0-9]/g, "").slice(0, 6) }))} inputMode="numeric" placeholder="Any" maxLength={6} />
              </>
            ) : (
              <p className="smart-lock"><Icon name="lock" size={16} /> <span>Website gap, review count, WhatsApp, reception and email filters are not included in your plan right now.</span> <Link to="/billing">See plans</Link></p>
            )}
          </div>
          {!canSort ? <p className="small muted smart-sort-note">Sort by most reviews, highest rating or lowest friction first on Pro and Agency. <Link to="/billing">See plans</Link></p> : null}
          <div className="chips" role="group" aria-label="Quick filters">
            {SNIPER_FILTERS.map((f) => (
              <button key={f.value} type="button" className="chip" aria-pressed={query.sniper === f.value} onClick={() => onChange(withFilter(query, { sniper: query.sniper === f.value ? "" : f.value }))}>{f.label}</button>
            ))}
            <button type="button" className="chip" aria-pressed={query.followupDue} onClick={() => onChange(withFilter(query, { followupDue: !query.followupDue }))}>Follow-up due</button>
            <button type="button" className="chip" aria-pressed={query.hotView} onClick={() => onChange(withFilter(query, { hotView: !query.hotView }))}>Proof Card viewed</button>
            {count > 0 ? <Button variant="ghost" onClick={() => onChange(clearFilters(query))}>Clear filters</Button> : null}
          </div>
          <div className="row-between" style={{ borderTop: "1px solid var(--b-subtle)", paddingTop: "var(--s-2)" }}>
            <div className="row">
              <span className="small muted">Saved views</span>
              {views.length === 0 ? <span className="small muted">None yet.</span> : views.map((v) => (
                <button key={v.name} type="button" className="chip" onClick={() => onApplyView(v)} title={`Apply saved view: ${v.name}`}>{v.name}</button>
              ))}
            </div>
            <Button icon="plus" onClick={onSaveView}>Save view</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function RowLocked({ lead }: { lead: Lead }) {
  return (
    <span className="small muted"><Icon name="lock" size={16} /> {lead.teaser || "Locked on your plan"}</span>
  );
}

function AddLeadDialog({ onClose, onCreated, remaining }: { onClose: () => void; onCreated: (r: AddManualResponse) => void; remaining: string }) {
  const [f, setF] = useState({ url: "", name: "", city: "", country: "", niche: "", phone: "", email: "" });
  const [fieldError, setFieldError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<AddManualResponse | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const submit = async () => {
    if (busy) return; // no duplicate submissions while a request is in flight
    const hasUrl = f.url.trim() !== "";
    if (!hasUrl && !f.name.trim()) {
      setFieldError("Enter a website or a business name.");
      return;
    }
    if (hasUrl) {
      const chk = normaliseWebsiteInput(f.url);
      if (!chk.ok) { setFieldError(chk.reason); return; }
    }
    setFieldError("");
    setError(null);
    setBusy(true);
    try {
      const body: Record<string, unknown> = {};
      if (hasUrl) body.url = f.url.trim();
      if (f.name.trim()) body.business_name = f.name.trim();
      if (f.city.trim()) body.city = f.city.trim();
      if (f.country.trim()) body.country = f.country.trim();
      if (f.niche.trim()) body.niche = f.niche.trim();
      if (f.phone.trim()) body.phone = f.phone.trim();
      if (f.email.trim()) body.email = f.email.trim();
      const res = await addManualLead(body);
      setResult(res);
      onCreated(res);
    } catch (e) {
      // Entered values are kept so nothing has to be retyped.
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  if (result) {
    const score = result.friction_score ?? result.audit?.friction_score;
    return (
      <Dialog title={result.duplicate ? "Lead already exists" : "Lead added"} onClose={onClose} actions={<Button variant="primary" onClick={onClose}>Done</Button>}>
        {result.duplicate ? <p className="secondary">This lead was already in your workspace, so it was updated and no allowance was used.</p> : <p className="secondary">The server added the lead and ran its audit.</p>}
        {typeof score === "number" ? <ScoreBadge raw={score} big /> : null}
      </Dialog>
    );
  }
  return (
    <Dialog
      title="Add a lead"
      description="Add one business by hand. Provide a website, a business name, or both."
      onClose={busy ? () => {} : onClose}
      dismissOnScrim={false}
      wide
      actions={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void submit()}>{busy ? "Adding and auditing" : "Add lead"}</Button></>}
    >
      <Banner tone="info" title="What this uses">A new lead runs a live audit of the website and uses one unlock of your allowance ({remaining}). A lead that already exists uses nothing. The audit can take a while.</Banner>
      <form className="form-grid two" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <TextField className="span-2" label="Website" value={f.url} onChange={set("url")} inputMode="url" placeholder="example.com" error={fieldError} help="Required unless you enter a business name." />
        <TextField label="Business name" value={f.name} onChange={set("name")} maxLength={120} />
        <TextField label="Niche" value={f.niche} onChange={set("niche")} maxLength={80} />
        <details className="span-2 stack-sm">
          <summary className="btn">More details (optional)</summary>
          <div className="form-grid two" style={{ marginTop: 12 }}>
            <TextField label="City" value={f.city} onChange={set("city")} maxLength={80} />
            <TextField label="Country" value={f.country} onChange={set("country")} maxLength={80} />
            <TextField label="Phone" value={f.phone} onChange={set("phone")} inputMode="tel" maxLength={40} />
            <TextField label="Email" value={f.email} onChange={set("email")} inputMode="email" maxLength={120} />
          </div>
        </details>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
      {error ? <ErrorBanner error={error} /> : null}
    </Dialog>
  );
}

export function Leads() {
  const { loc, navigate } = useRouter();
  const { caps, me, readOnly, readOnlyReason } = useSession();
  const toast = useToast();
  const wide = useMedia("(min-width: 900px)");
  const canFilters = caps.leadFilters;
  const canSort = caps.leadSort;
  const query = useMemo(() => stripGatedFilters(queryFromParams(loc.search), canFilters, canSort), [loc.search, canFilters, canSort]);
  const pathLeadId = Number((loc.path.match(/^\/leads\/(\d+)$/) || [])[1]) || 0;
  const openId = Number(loc.search.get("lead")) || pathLeadId || 0;
  const key = queryToParams(query).toString();
  const { data, loading, error, reload } = useLoad((signal) => listLeads(query, { signal }), [key]);
  const leads = data?.leads ?? [];
  const selectable = leads.filter((l) => !l.locked).map((l) => l.id);
  const selection = useSelection(selectable);
  const [dialog, setDialog] = useState<null | "add" | "delete" | "dnc" | "status">(null);
  const [bulkStatus, setBulkStatus] = useState<string>("Pitched");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [outcome, setOutcome] = useState<{ tone: "success" | "warning"; title: string; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [views, setViews] = useState<SavedView[]>(() => loadSavedViews());
  const [saveDialog, setSaveDialog] = useState(false);
  const [viewName, setViewName] = useState("");
  const [viewError, setViewError] = useState("");
  const headCheck = useRef<HTMLInputElement>(null);
  useEffect(() => { if (headCheck.current) headCheck.current.indeterminate = selection.some && !selection.all; }, [selection.some, selection.all]);

  const go = useCallback((q: LeadQuery, lead?: number, replace = false) => {
    const p = queryToParams(q);
    const s = p.toString();
    navigate((lead ? `/leads/${lead}` : "/leads") + (s ? "?" + s : ""), { replace });
  }, [navigate]);
  const applyView = (v: SavedView) => { setQuery({ ...v.query, page: 0 }); toast.push("info", `Applied saved view: ${v.name}.`); };
  const submitView = () => {
    if (!viewName.trim()) { setViewError("Enter a name for this view."); return; }
    setViewError("");
    setViews(saveView(viewName, query));
    setSaveDialog(false);
    setViewName("");
    toast.push("success", "Saved view stored in this browser.");
  };
  // Filters and sorting replace the history entry; changing page pushes one so Back returns to the previous page.
  const setQuery = (q: LeadQuery) => go(q, undefined, q.page === query.page);
  const open = (id: number) => go(query, id);
  const close = () => go(query);
  const openLead = leads.find((l) => l.id === openId) || null;
  // A direct link to /workspace/leads/:id can point outside the current page or
  // filter. Fetch that lead by id so the drawer still opens.
  const [deep, setDeep] = useState<{ id: number; lead: Lead | null; loading: boolean; error: string }>({ id: 0, lead: null, loading: false, error: "" });
  useEffect(() => {
    if (!openId || openLead) { setDeep({ id: 0, lead: null, loading: false, error: "" }); return; }
    let alive = true;
    setDeep({ id: openId, lead: null, loading: true, error: "" });
    getLead(openId)
      .then((res) => { if (alive) setDeep({ id: openId, lead: res.lead, loading: false, error: "" }); })
      .catch((err) => { if (alive) setDeep({ id: openId, lead: null, loading: false, error: err instanceof ApiError ? err.message : "This lead is not available." }); });
    return () => { alive = false; };
  }, [openId, openLead]);
  const detailLead = openLead || (deep.id === openId ? deep.lead : null);

  const quota = quotaView(me?.quota_used, me?.quota_limit);
  const exhausted = quota.exhausted;
  const total = data?.total ?? 0;
  const pages = pageCount(total, query.pageSize);
  const filtered = activeFilterCount(query) > 0;
  const chosen = leads.filter((l) => selection.sel.has(l.id));

  const afterBulk = (title: string, text: string, tone: "success" | "warning" = "success") => {
    setOutcome({ tone, title, text });
    selection.clear();
    reload();
  };

  const runStatus = async () => {
    setBusy(true); setActionError(null);
    try {
      const res = await bulkLeads({ ids: chosen.map((l) => l.id), status: bulkStatus });
      const updated = res.updated ?? 0;
      const requested = res.requested ?? chosen.length;
      setDialog(null);
      afterBulk(updated === requested ? "Status updated" : "Status partly updated", `${updated} of ${requested} leads were set to ${res.status || bulkStatus}. The count comes from the server.`, updated === requested ? "success" : "warning");
    } catch (e) { setActionError(e); } finally { setBusy(false); }
  };
  const runDnc = async () => {
    setBusy(true); setActionError(null);
    try {
      const res = await bulkLeads({ ids: [], suppress: chosen.map((l) => ({ domain: l.normalized_domain || l.website || "", phone: l.phone || "" })).filter((s) => s.domain || s.phone) });
      setDialog(null);
      afterBulk("Do Not Contact updated", `The server added ${res.suppressed ?? 0} entries from ${chosen.length} selected leads.`, "success");
    } catch (e) { setActionError(e); } finally { setBusy(false); }
  };
  const runDelete = async () => {
    setBusy(true); setActionError(null);
    try {
      const res = await deleteLeads(chosen.map((l) => l.id));
      setDialog(null);
      if (openId && chosen.some((l) => l.id === openId)) close();
      afterBulk("Leads deleted", `${res.deleted ?? 0} of ${chosen.length} selected leads were deleted by the server.`, (res.deleted ?? 0) === chosen.length ? "success" : "warning");
    } catch (e) { setActionError(e); } finally { setBusy(false); }
  };
  const runPush = async () => {
    setBusy(true); setActionError(null);
    try {
      const res = await pushWebhook(chosen.map((l) => l.id));
      afterBulk("Sent to your webhook", `The server accepted ${res.pushed ?? 0} leads for delivery. Delivery results at your endpoint are not visible here.`);
    } catch (e) { setActionError(e); setOutcome(null); } finally { setBusy(false); }
  };
  const runExport = async (format: "csv" | "json") => {
    setExporting(true); setActionError(null);
    try {
      const { blob, filename } = await exportLeads(query, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename || `rentasweep-leads.${format}`;
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast.push("success", `Export downloaded (${format.toUpperCase()}).`);
    } catch (e) { setActionError(e); } finally { setExporting(false); }
  };

  const writeOff = readOnly ? readOnlyReason : undefined;

  const rowName = (l: Lead) => l.business_name || "Unnamed lead";
  return (
    <>
      <div className={`page leads-page ${openLead ? "has-drawer" : ""}`}>
        <PageHead
          title="Leads"
          actions={
            <>
              <Button icon="download" loading={exporting} disabledReason={!caps.exportLeads ? "Export is not included in your plan." : writeOff} onClick={() => void runExport("csv")}>Export CSV</Button>
              <Button variant="primary" icon="plus" disabledReason={writeOff} onClick={() => setDialog("add")}>Add lead</Button>
            </>
          }
        >
          Highest Conversion Friction first by default. A higher score means more friction.
        </PageHead>

        {exhausted ? <Banner tone="warning" title="Allowance used">Some rows may be hidden and new leads cannot be unlocked until your allowance resets{me?.quota_reset_at ? ` on ${formatDate(me.quota_reset_at)}` : ""}.</Banner> : null}
        {outcome ? <Banner tone={outcome.tone} title={outcome.title} actions={<Button onClick={() => setOutcome(null)}>Dismiss</Button>}>{outcome.text}</Banner> : null}
        {actionError ? <ErrorBanner error={actionError} /> : null}

        <FiltersBar query={query} onChange={setQuery} views={views} onApplyView={applyView} onSaveView={() => { setViewError(""); setSaveDialog(true); }} canFilters={canFilters} canSort={canSort} />

        {chosen.length > 0 ? (
          <div className="panel row-between" role="region" aria-label="Bulk actions">
            <span><strong>{chosen.length}</strong> selected on this page{chosen.length >= BULK_MAX ? ` (the server handles up to ${BULK_MAX} at a time)` : ""}</span>
            <div className="row">
              <Select label="Set status" hideLabel value={bulkStatus} options={STATUS_CHOICES.map((s) => ({ value: s, label: s }))} onChange={setBulkStatus} />
              <Button disabledReason={writeOff} onClick={() => setDialog("status")}>Apply status</Button>
              {caps.webhooks ? <Button icon="webhook" loading={busy} disabledReason={writeOff} onClick={() => void runPush()}>Send to webhook</Button> : null}
              <Button disabledReason={writeOff} onClick={() => setDialog("dnc")}>Do Not Contact</Button>
              <Button variant="danger" icon="trash" disabledReason={writeOff} onClick={() => setDialog("delete")}>Delete</Button>
              <Button variant="ghost" onClick={selection.clear}>Clear selection</Button>
            </div>
          </div>
        ) : null}

        <div className="panel panel-flush" aria-busy={loading}>
          {error && !data ? (
            <div style={{ padding: 20 }}><ErrorBanner error={error} onRetry={reload} /></div>
          ) : loading && !data ? (
            <div className="stack" style={{ padding: 20 }} role="status" aria-label="Loading leads">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={36} />)}</div>
          ) : leads.length === 0 ? (
            filtered ? (
              <EmptyState icon="filter" title="No leads match these filters" action={<Button onClick={() => setQuery(clearFilters(query))}>Clear filters</Button>}>Try fewer filters or a different search.</EmptyState>
            ) : (
              <EmptyState icon="users" title="No leads yet" action={<div className="row"><Button variant="primary" icon="plus" disabledReason={writeOff} onClick={() => setDialog("add")}>Add a lead</Button><a className="btn" href="/docs">Run a sweep from the command line</a></div>}>
                Leads appear after a command line sweep syncs, or when you add one by hand.
              </EmptyState>
            )
          ) : (
            <>
              {error ? <div style={{ padding: 12 }}><ErrorBanner error={error} onRetry={reload} /></div> : null}
              {wide ? (
                <div className="table-wrap">
                  <table className="tbl">
                    <caption className="sr-only">Leads, highest friction first unless sorted otherwise</caption>
                    <thead>
                      <tr>
                        <th className="col-check"><label className="check"><input ref={headCheck} type="checkbox" checked={selection.all} onChange={(e) => selection.setAll(e.target.checked)} aria-label="Select all leads on this page" /></label></th>
                        <th scope="col">Business</th>
                        <th scope="col">Conversion Friction Score</th>
                        <th scope="col">Contact route</th>
                        <th scope="col">Status</th>
                        <th scope="col" className="hide-with-drawer">Follow-up</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leads.map((l) => (
                        <tr key={l.id} aria-selected={openId === l.id || selection.sel.has(l.id) || undefined} className={l.locked ? "" : "row-open"} onClick={(e) => { if (l.locked) return; if ((e.target as HTMLElement).closest("button,input,a,label")) return; open(l.id); }}>
                          <td className="col-check">{l.locked ? null : <label className="check"><input type="checkbox" checked={selection.sel.has(l.id)} onChange={() => selection.toggle(l.id)} aria-label={`Select ${rowName(l)}`} /></label>}</td>
                          <td style={{ maxWidth: 320 }}>
                            {l.locked ? <RowLocked lead={l} /> : (
                              <>
                                <button type="button" className="lead-name truncate" onClick={() => open(l.id)} aria-label={`Open ${rowName(l)}`}>{rowName(l)}</button>
                                <div className="small muted truncate">{[hostOf(l.website), l.zone, typeof l.reviews_count === "number" && l.reviews_count > 0 ? `${l.reviews_count} reviews` : ""].filter(Boolean).join(" \u00b7 ")}</div>
                              </>
                            )}
                          </td>
                          <td>{l.locked ? <span className="muted">Locked</span> : <ScoreBadge raw={l.friction_score} />}</td>
                          <td>{l.locked ? null : <ContactLabel lead={l} />}</td>
                          <td>{l.locked ? null : <span className="badge">{l.pipeline_status || "New"}</span>}</td>
                          <td className="hide-with-drawer">{l.locked ? null : l.followup_due ? <span className="badge badge-amber"><Icon name="calendar" size={16} />Due</span> : l.next_followup_at ? <span className="small secondary">{formatDate(l.next_followup_at)}</span> : <span className="muted small">None</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="cards" style={{ padding: 12 }}>
                  {leads.map((l) => (
                    <div key={l.id} className="lead-card" aria-selected={selection.sel.has(l.id) || undefined}>
                      {l.locked ? <RowLocked lead={l} /> : (
                        <>
                          <div className="row-between" style={{ flexWrap: "nowrap" }}>
                            <button type="button" className="lead-name wrap-any" onClick={() => open(l.id)}>{rowName(l)}</button>
                            <label className="check" style={{ minHeight: 44, minWidth: 44, justifyContent: "center" }}><input type="checkbox" checked={selection.sel.has(l.id)} onChange={() => selection.toggle(l.id)} aria-label={`Select ${rowName(l)}`} /></label>
                          </div>
                          <div className="small muted wrap-any">{[hostOf(l.website), l.zone, typeof l.reviews_count === "number" && l.reviews_count > 0 ? `${l.reviews_count} reviews` : ""].filter(Boolean).join(" \u00b7 ")}</div>
                          <ScoreBadge raw={l.friction_score} />
                          <ContactLabel lead={l} />
                          <div className="row"><span className="badge">{l.pipeline_status || "New"}</span>{l.followup_due ? <span className="badge badge-amber">Follow-up due</span> : null}</div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="pager">
                <span className="small muted">{total.toLocaleString()} {filtered ? "matching " : ""}leads{pages > 1 ? ` \u00b7 page ${query.page + 1} of ${pages}` : ""}</span>
                <div className="row">
                  <Select label="Rows per page" hideLabel value={String(query.pageSize)} options={PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} per page` }))} onChange={(v) => setQuery(withFilter(query, { pageSize: Number(v) }))} />
                  <Button icon="left" disabled={query.page <= 0} onClick={() => setQuery({ ...query, page: query.page - 1 })}>Previous</Button>
                  <Button disabled={query.page + 1 >= pages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>Next<Icon name="right" /></Button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {openId && detailLead ? <LeadDrawer lead={detailLead} onClose={close} onChanged={reload} /> : null}
      {openId && !openLead && !loading && data && deep.id === openId && deep.error ? (
        <Dialog title="Lead not available" onClose={close} actions={<><Button onClick={close}>Close</Button><Button variant="primary" onClick={() => go(clearFilters(query))}>Show all leads</Button></>}>
          <p className="secondary">{deep.error} The lead may have been deleted, or it belongs to another workspace.</p>
        </Dialog>
      ) : null}

      {saveDialog ? (
        <Dialog title="Save this lead view" description="Saved views are stored in this browser only." onClose={() => setSaveDialog(false)}
          actions={<><Button onClick={() => setSaveDialog(false)}>Cancel</Button><Button variant="primary" onClick={submitView}>Save view</Button></>}>
          <TextField label="View name" required value={viewName} onChange={setViewName} maxLength={60} error={viewError} placeholder="For example: Dentists with follow-ups due" />
          <p className="small muted">The current search, filters and sort are stored. Page position is not stored.</p>
        </Dialog>
      ) : null}
      {dialog === "add" ? <AddLeadDialog remaining={quota.state === "known" ? `${quota.remaining ?? "?"} left` : quota.text} onClose={() => setDialog(null)} onCreated={() => reload()} /> : null}
      {dialog === "status" ? (
        <ConfirmDialog title="Change status" confirmLabel={`Set ${chosen.length} to ${bulkStatus}`} busy={busy} error={actionError} onClose={() => setDialog(null)} onConfirm={() => void runStatus()}
          scope={<>This sets <strong>{chosen.length}</strong> selected leads on this page to <strong>{bulkStatus}</strong>. {bulkStatus === "Pitched" ? "The server schedules a follow-up for each. " : "Any scheduled follow-up on these leads is cleared. "}Notes and deal values are not changed.</>} />
      ) : null}
      {dialog === "dnc" ? (
        <ConfirmDialog title="Add to Do Not Contact" confirmLabel={`Add ${chosen.length} to Do Not Contact`} busy={busy} error={actionError} onClose={() => setDialog(null)} onConfirm={() => void runDnc()}
          scope={<>This adds the website and phone of <strong>{chosen.length}</strong> selected leads to your Do Not Contact list. You can remove entries later on the Tools page. The leads themselves are kept.</>} />
      ) : null}
      {dialog === "delete" ? (
        <ConfirmDialog title="Delete leads" confirmLabel={`Delete ${chosen.length} leads`} busy={busy} error={actionError} onClose={() => setDialog(null)} onConfirm={() => void runDelete()}
          scope={<>This permanently deletes <strong>{chosen.length}</strong> selected leads from your workspace, including their notes and status. It cannot be undone.</>} />
      ) : null}
    </>
  );
}

export { Link };
export type { ApiError };
