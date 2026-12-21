import { useEffect, useMemo, useRef, useState } from "react";
import { pitchFor, setLeadStatus } from "../../api/endpoints.ts";
import type { Lead, PitchResponse } from "../../api/types.ts";
import { contactView, telHref, whatsappHref } from "../../lib/contact.ts";
import { formatDateTime, hostOf } from "../../lib/format.ts";
import { leadFindings } from "../../lib/findings.ts";
import { safeExternalUrl } from "../../lib/safeUrl.ts";
import { SCORE_POLARITY_NOTE, scoreView } from "../../lib/score.ts";
import { useSession } from "../../state/session.tsx";
import { useToast } from "../../state/toast.tsx";
import { Banner, Button, ContactLabel, CopyButton, ErrorBanner, IconButton, ScoreBadge, Select, TextArea, TextField, useMedia, useModalFocus } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { HuntOwner } from "./HuntOwner.tsx";

// Statuses offered when changing a lead. Existing data may also hold "Demo Sent" / "Dropped".
export const STATUS_CHOICES = ["New", "Pitched", "Replied", "Demo", "Closed", "Lost"] as const;
const LANGS = [
  { value: "english", label: "English" },
  { value: "banglish", label: "Banglish" },
  { value: "taglish", label: "Taglish" },
] as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="section-title">{title}</h3>
      {children}
    </section>
  );
}

function Pitch({ lead, readOnly }: { lead: Lead; readOnly: boolean }) {
  const [lang, setLang] = useState("english");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [res, setRes] = useState<PitchResponse | null>(null);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      // Previous text stays visible until a new response replaces it.
      setRes(await pitchFor(lead.id, lang));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const blocks: [string, string | undefined][] = [
    ["Initial pitch", res?.initial_pitch],
    ["Footer", res?.footer],
    ["Day-3 follow-up text", res?.day3_followup],
    ["Cold email", res?.cold_email],
  ];
  return (
    <div className="stack">
      <p className="small muted">These are fixed templates filled from the top findings, not AI-written. Copying text does not send it or change the lead's status.</p>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <Select label="Language" value={lang} options={LANGS} onChange={setLang} />
        <Button icon="mail" loading={busy} disabled={readOnly} onClick={() => void run()}>{res ? "Regenerate template" : "Generate pitch template"}</Button>
      </div>
      {error ? <ErrorBanner error={error} /> : null}
      {res?.primary_channel ? <p className="small secondary">Suggested channel from the audit: <strong>{res.primary_channel}</strong></p> : null}
      {blocks.map(([title, text]) =>
        text ? (
          <div key={title} className="stack-sm">
            <div className="row-between"><strong className="small">{title}</strong><CopyButton text={text} /></div>
            <div className="copy-block">{text}</div>
          </div>
        ) : null,
      )}
    </div>
  );
}

function StatusEditor({ lead, onSaved, readOnly }: { lead: Lead; onSaved: () => void; readOnly: boolean }) {
  const toast = useToast();
  const current = lead.pipeline_status || "New";
  const [status, setStatus] = useState(STATUS_CHOICES.includes(current as (typeof STATUS_CHOICES)[number]) ? current : "New");
  // The status route overwrites notes and deal value with whatever is sent, so the
  // existing values are always sent back to avoid silently erasing them.
  const [note, setNote] = useState(lead.notes || "");
  const [deal, setDeal] = useState(lead.deal_value ? String(lead.deal_value) : "");
  const [currency, setCurrency] = useState(lead.deal_currency || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState<{ status: string; next?: string | null } | null>(null);
  const tooLong = (lead.notes || "").length > 500;
  const options = useMemo(() => {
    const base = STATUS_CHOICES.map((s) => ({ value: s, label: s }));
    return base.some((o) => o.value === current) ? base : [{ value: current, label: current }, ...base];
  }, [current]);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const body: { id: number; status: string; note: string; deal_value?: number; deal_currency?: string } = { id: lead.id, status, note: note.slice(0, 500) };
      const dv = parseFloat(deal);
      if (Number.isFinite(dv) && dv > 0) {
        body.deal_value = dv;
        body.deal_currency = currency.trim().slice(0, 8);
      }
      const res = await setLeadStatus(body);
      // Update only from the confirmed response.
      setSaved({ status: res.status || status, next: res.next_followup_at });
      toast.push("success", `Status saved as ${res.status || status}.`);
      onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack">
      <dl className="dl">
        <dt>Current status</dt><dd>{current}</dd>
        {lead.followup_due ? (<><dt>Follow-up</dt><dd><span className="badge badge-amber"><Icon name="calendar" size={16} />Follow-up due</span></dd></>) : null}
        {lead.next_followup_at ? (<><dt>Scheduled</dt><dd>{formatDateTime(lead.next_followup_at) || String(lead.next_followup_at)}</dd></>) : null}
        {lead.pitched_at ? (<><dt>Pitched</dt><dd>{formatDateTime(lead.pitched_at)}</dd></>) : null}
      </dl>
      <Select label="Change status" value={status} options={options} onChange={setStatus} />
      <TextArea label="Note" value={note} onChange={setNote} rows={3} maxLength={500} help="Saved with the status. Up to 500 characters." />
      {tooLong ? <Banner tone="warning">The existing note is longer than 500 characters and will be shortened when you save.</Banner> : null}
      <div className="form-grid two">
        <TextField label="Deal value" value={deal} onChange={setDeal} inputMode="decimal" help="Leave empty if none." />
        <TextField label="Currency" value={currency} onChange={setCurrency} maxLength={8} placeholder="USD" />
      </div>
      {status === "Pitched" ? <p className="small muted">Marking a lead Pitched makes the server schedule a follow-up. The schedule shown after saving comes from the server.</p> : null}
      {error ? <ErrorBanner error={error} /> : null}
      {saved ? <Banner tone="success" title={`Saved as ${saved.status}`}>{saved.next ? `Follow-up scheduled for ${formatDateTime(saved.next)}.` : "No follow-up is scheduled for this status."}</Banner> : null}
      <div><Button variant="primary" loading={busy} disabled={readOnly} onClick={() => void save()}>Save status</Button></div>
    </div>
  );
}

export function LeadDrawer({ lead, onClose, onChanged }: { lead: Lead; onClose: () => void; onChanged: () => void }) {
  const { caps, readOnly } = useSession();
  const wide = useMedia("(min-width: 1100px)");
  const ref = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const modal = !wide;
  // Modal (small screens): trap focus. Non-modal side panel (desktop): move focus in, restore on close, no trap.
  useModalFocus(ref, modal, onClose);
  useEffect(() => {
    if (!modal) {
      returnTo.current = document.activeElement as HTMLElement | null;
      title.current?.focus();
      return () => { returnTo.current?.focus?.(); };
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal, lead.id]);
  const onKey = (e: React.KeyboardEvent) => {
    if (!modal && e.key === "Escape") { e.stopPropagation(); onClose(); }
  };
  const contact = contactView(lead);
  const site = safeExternalUrl(lead.website);
  const wa = whatsappHref(contact);
  const callMobile = telHref(contact.mobileNumber);
  const callReception = telHref(contact.receptionNumber);
  const score = scoreView(lead.friction_score);
  const findings = leadFindings(lead);
  const leaks = findings.leaks;
  const proofPath = lead.proof_id ? `/p/${encodeURIComponent(lead.proof_id)}` : "";
  const proofUrl = proofPath ? `${window.location.origin}${proofPath}` : "";
  const summary = lead.leak_summary || lead.money_leak_summary || "";
  return (
    <aside ref={ref} className="drawer side-panel" role={modal ? "dialog" : "complementary"} aria-modal={modal ? true : undefined} aria-label={`Lead detail: ${lead.business_name || "lead"}`} tabIndex={-1} onKeyDown={onKey}>
      <div className="drawer-head">
        <div className="grow">
          <h2 ref={title} tabIndex={-1} className="wrap-any" style={{ outline: "none" }}>{lead.business_name || "Unnamed lead"}</h2>
          <div className="row" style={{ marginTop: 6 }}>
            <span className="badge">{lead.pipeline_status || "New"}</span>
            {lead.followup_due ? <span className="badge badge-amber"><Icon name="calendar" size={16} />Follow-up due</span> : null}
          </div>
        </div>
        <IconButton icon="close" label="Close lead detail" onClick={onClose} />
      </div>
      <div className="drawer-body">
        {readOnly ? <Banner tone="warning" title="Changes are paused">You can read this lead. Saving and generating are turned off.</Banner> : null}
        <Section title="Business">
          <dl className="dl">
            <dt>Website</dt>
            <dd>{site ? <a href={site} target="_blank" rel="noopener noreferrer">{hostOf(lead.website)}<span className="sr-only"> (opens in a new tab)</span> <Icon name="external" size={16} /></a> : <span className="muted">Not available</span>}</dd>
            <dt>Location</dt><dd>{[lead.zone, lead.country].filter(Boolean).join(", ") || <span className="muted">Not available</span>}</dd>
            <dt>Niche</dt><dd>{lead.niche || <span className="muted">Not available</span>}</dd>
            {typeof lead.rating === "number" && lead.rating > 0 ? (<><dt>Rating</dt><dd className="num">{lead.rating}{typeof lead.reviews_count === "number" && lead.reviews_count > 0 ? ` (${lead.reviews_count} reviews)` : ""}</dd></>) : null}
          </dl>
        </Section>

        <Section title="Conversion Friction Score">
          <ScoreBadge raw={lead.friction_score} big />
          <p className="small muted" style={{ marginTop: 8 }}>{SCORE_POLARITY_NOTE} {score.band === "unavailable" ? "The server did not return a valid score for this lead." : ""}</p>
        </Section>

        <Section title="Audit findings">
          {leaks.length > 0 ? (
            <ul className="leak-list">
              {leaks.map((l, i) => (
                <li className="leak" key={`${String(l.code ?? l.label ?? i)}-${i}`}>
                  <div style={{ fontWeight: 600, textTransform: "capitalize" }}>{String(l.label || l.title || l.code || "Finding").replace(/_/g, " ").toLowerCase()}</div>
                  {l.detail ? <div className="small secondary wrap-any">{String(l.detail)}</div> : null}
                  {l.impact !== undefined && l.impact !== null && String(l.impact) !== "" ? <div className="small secondary wrap-any">Impact: {String(l.impact)}</div> : null}
                </li>
              ))}
            </ul>
          ) : summary ? (
            <p className="secondary wrap-any">{summary}</p>
          ) : (
            <p className="muted small">No audit findings were returned for this lead.</p>
          )}
          {findings.codes.length > 0 && leaks.some((l) => !l.code) ? <p className="small muted wrap-any" style={{ marginTop: 8 }}>Finding codes: {findings.codes.join(", ")}</p> : null}
        </Section>

        <Section title="Contact">
          <div className="stack-sm">
            <ContactLabel lead={lead} />
            <dl className="dl">
              {contact.mobileNumber ? (<><dt>Mobile</dt><dd className="num">{contact.mobileNumber}</dd></>) : null}
              {contact.receptionNumber ? (<><dt>Reception</dt><dd className="num">{contact.receptionNumber}</dd></>) : null}
              {contact.kind === "unknown" && lead.phone ? (<><dt>Phone</dt><dd className="num">{lead.phone} <span className="muted small">(route not verified)</span></dd></>) : null}
              {lead.secondary_phone ? (<><dt>Other phone</dt><dd className="num">{lead.secondary_phone}</dd></>) : null}
              {lead.email ? (<><dt>Email</dt><dd className="wrap-any">{lead.email}</dd></>) : null}
            </dl>
            <div className="row">
              {wa ? <a className="btn" href={wa} target="_blank" rel="noopener noreferrer"><Icon name="mobile" />WhatsApp<span className="sr-only"> (opens in a new tab)</span></a> : null}
              {callMobile ? <a className="btn" href={callMobile}><Icon name="phone" />Call mobile</a> : null}
              {callReception ? <a className="btn" href={callReception}><Icon name="phone" />Call reception</a> : null}
              {lead.email ? <a className="btn" href={`mailto:${lead.email}`}><Icon name="mail" />Email</a> : null}
              {!wa && !callMobile && !callReception && !lead.email ? <span className="small muted">No contact action is available for this lead.</span> : null}
            </div>
          </div>
        </Section>

        <Section title="Outreach">
          <Pitch lead={lead} readOnly={readOnly} />
        </Section>

        <Section title="Status and follow-up">
          <StatusEditor key={lead.id} lead={lead} onSaved={onChanged} readOnly={readOnly} />
        </Section>

        <Section title="Proof Card">
          {proofPath ? (
            <div className="stack-sm">
              <div className="row">
                <a className="btn" href={proofPath} target="_blank" rel="noopener noreferrer"><Icon name="proof" />Open Proof Card<span className="sr-only"> (opens in a new tab)</span></a>
                <CopyButton text={proofUrl} label="Copy link" />
              </div>
              <p className="small muted">Anyone with the link can view it. A recorded view means the page was loaded, not that a specific person read it.{typeof lead.proof_views === "number" ? ` Recorded views: ${lead.proof_views}.` : ""}{lead.last_viewed_at ? ` Last view: ${formatDateTime(lead.last_viewed_at)}.` : ""}</p>
            </div>
          ) : (
            <p className="small muted">No Proof Card link was returned for this lead.</p>
          )}
        </Section>

        {caps.huntOwner ? (
          <Section title="Decision maker">
            <HuntOwner lead={lead} readOnly={readOnly} />
          </Section>
        ) : null}

        <Section title="Record">
          <dl className="dl">
            {lead.notes ? (<><dt>Notes</dt><dd className="wrap-any">{lead.notes}</dd></>) : null}
            {lead.synced_at ? (<><dt>Synced</dt><dd>{formatDateTime(lead.synced_at)}</dd></>) : null}
            {lead.track ? (<><dt>Track</dt><dd>{lead.track}</dd></>) : null}
          </dl>
        </Section>
      </div>
    </aside>
  );
}
