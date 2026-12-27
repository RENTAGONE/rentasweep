import { useEffect, useMemo, useRef, useState } from "react";
import { auditLeadNow, pitchFor, setLeadStatus } from "../../api/endpoints.ts";
import type { AuditFinding, Lead, PitchResponse, SocialProfile } from "../../api/types.ts";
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

function FindingList({ items }: { items: AuditFinding[] }) {
  return (
    <ul className="leak-list">
      {items.map((f, i) => (
        <li className="leak" key={`${f.rule_id || i}-${i}`}>
          <div className="row-between" style={{ gap: 6 }}>
            <strong style={{ textTransform: "capitalize" }}>{String(f.name || f.rule_id || "Finding").replace(/_/g, " ").toLowerCase()}</strong>
            <span className="row" style={{ gap: 4 }}>
              {f.severity ? <span className={`badge ${f.severity === "high" ? "badge-critical" : f.severity === "medium" ? "badge-amber" : "badge-neutral"}`}>{f.severity}</span> : null}
              {f.confidence ? <span className="badge">{f.confidence}</span> : null}
            </span>
          </div>
          {f.evidence ? <div className="small secondary wrap-any">{f.evidence}</div> : null}
          {f.remediation ? <div className="small secondary wrap-any">Fix: {f.remediation}</div> : null}
          {f.rule_id ? <div className="small muted wrap-any">Rule {f.rule_id}{f.version ? ` · v${f.version}` : ""}</div> : null}
        </li>
      ))}
    </ul>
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
  const [dealError, setDealError] = useState("");
  const [tagsText, setTagsText] = useState((lead.tags || []).join(", "));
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
    const rawDeal = deal.trim();
    const dv = rawDeal ? Number(rawDeal) : 0;
    if (rawDeal && (!Number.isFinite(dv) || dv < 0)) {
      setDealError("Enter a number of 0 or more, or leave this empty to clear the value.");
      return;
    }
    setDealError("");
    setBusy(true);
    setError(null);
    try {
      const body: { id: number; status: string; note: string; deal_value: number; deal_currency: string; tags: string[] } = {
        id: lead.id, status, note: note.slice(0, 500),
        tags: tagsText.split(",").map((t) => t.trim().slice(0, 24)).filter(Boolean).slice(0, 12),
        deal_value: rawDeal ? dv : 0,
        deal_currency: rawDeal ? currency.trim().slice(0, 8) : "",
      };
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
      <TextField label="Tags" value={tagsText} onChange={setTagsText} maxLength={200} placeholder="priority, follow-up, referral" help="Comma separated. Up to 12 tags, 24 characters each." />
      {tooLong ? <Banner tone="warning">The existing note is longer than 500 characters and will be shortened when you save.</Banner> : null}
      <div className="form-grid two">
        <TextField label="Deal value" value={deal} onChange={(v) => { setDeal(v); setDealError(""); }} inputMode="decimal" error={dealError} help="Leave empty to clear the deal value." />
        <TextField label="Currency" value={currency} onChange={setCurrency} maxLength={8} placeholder="USD" help="Stored only when a deal value is set." />
      </div>
      {status === "Pitched" ? <p className="small muted">Marking a lead Pitched makes the server schedule a follow-up. The schedule shown after saving comes from the server.</p> : null}
      {error ? <ErrorBanner error={error} /> : null}
      {saved ? <Banner tone="success" title={`Saved as ${saved.status}`}>{saved.next ? `Follow-up scheduled for ${formatDateTime(saved.next)}.` : "No follow-up is scheduled for this status."}</Banner> : null}
      <div><Button variant="primary" loading={busy} disabled={readOnly} onClick={() => void save()}>Save status</Button></div>
    </div>
  );
}

function OutreachTemplates({ lead, proofUrl }: { lead: Lead; proofUrl: string }) {
  const name = lead.business_name || "there";
  const city = lead.zone || lead.country || "";
  const top = [...(lead.audit_findings || []), ...(lead.niche_findings || [])]
    .map((f) => String(f.name || f.rule_id || "").replace(/_/g, " ").toLowerCase())
    .filter(Boolean)
    .slice(0, 3);
  const leakText = top.length ? top.join(", ") : lead.leak_summary || "a few friction points on your website";
  const score = typeof lead.friction_score === "number" ? lead.friction_score : null;
  const templates = [
    {
      title: "Email | first touch",
      text: `Subject: Quick website check for ${name}\n\nHi ${name} team,\n\nI ran a free public check on your website${score !== null ? ` and it scored ${score}/100 on conversion friction` : ""}. A few things stood out: ${leakText}.\n\n${proofUrl ? `Here is the short report with the exact evidence: ${proofUrl}\n\n` : ""}No cost and no obligation. If you would like, I can send three quick fixes you can do this week.\n\nBest regards,\n[Your name]`,
    },
    { title: "WhatsApp or SMS | short", text: `Hi ${name}, I checked your website${city ? ` for ${city}` : ""} and found ${leakText}. Short report: ${proofUrl || "[link]"}. Want me to send the three easiest fixes?` },
    { title: "Follow-up | day 3", text: `Hi ${name}, just following up on the website check I sent${score !== null ? ` (score ${score}/100)` : ""}. The main thing I noticed was ${leakText}. Want me to send the one-page fix list?` },
    { title: "Call opener", text: `Hi, this is [Your name]. I ran a quick public check on ${name}'s website and found ${leakText}${score !== null ? ` (friction score ${score}/100)` : ""}. Do you have two minutes to hear the top fix?` },
  ];
  return (
    <div className="stack">
      <p className="small muted">Fixed outreach templates filled from this lead's real findings. Copy a template and edit it before sending. RentaSweep does not send messages or change the lead status.</p>
      {templates.map((t) => (
        <div key={t.title} className="stack-sm">
          <div className="row-between"><strong className="small">{t.title}</strong><CopyButton text={t.text} /></div>
          <div className="copy-block">{t.text}</div>
        </div>
      ))}
    </div>
  );
}

function socialBrand(platform: string, url: string) {
  const s = `${platform || ""} ${url || ""}`.toLowerCase();
  if (s.includes("facebook") || s.includes("fb.com")) return { label: "Facebook", icon: "facebook", color: "#1877F2" };
  if (s.includes("instagram")) return { label: "Instagram", icon: "instagram", color: "#C13584" };
  if (s.includes("linkedin")) return { label: "LinkedIn", icon: "linkedin", color: "#0A66C2" };
  if (s.includes("twitter") || /(^|[\s./])x\.com/.test(s)) return { label: "X", icon: "x", color: "#111111" };
  if (s.includes("tiktok")) return { label: "TikTok", icon: "tiktok", color: "#111111" };
  if (s.includes("youtube") || s.includes("youtu.be")) return { label: "YouTube", icon: "youtube", color: "#FF0000" };
  if (s.includes("pinterest")) return { label: "Pinterest", icon: "pinterest", color: "#E60023" };
  if (s.includes("whatsapp") || s.includes("wa.me")) return { label: "WhatsApp", icon: "whatsapp", color: "#25D366" };
  return { label: platform ? platform.charAt(0).toUpperCase() + platform.slice(1) : "Social profile", icon: "globe", color: "#5B6472" };
}

function SocialGlyph({ kind }: { kind: string }) {
  if (kind === "facebook") return <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M22 12a10 10 0 1 0-11.6 9.9v-7H7.9V12h2.5V9.8c0-2.5 1.5-3.9 3.8-3.9 1.1 0 2.2.2 2.2.2v2.5h-1.3c-1.2 0-1.6.8-1.6 1.6V12h2.8l-.4 2.9h-2.4v7A10 10 0 0 0 22 12Z" /></svg>;
  if (kind === "instagram") return <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" /></svg>;
  if (kind === "linkedin") return <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="currentColor" d="M4.98 3.5A2.5 2.5 0 1 0 5 8.5a2.5 2.5 0 0 0-.02-5ZM3 9.75h4v10.75H3V9.75Zm6.5 0h3.8v1.5h.05c.53-.95 1.83-1.95 3.77-1.95 4.03 0 4.77 2.5 4.77 5.75v5.45h-4v-4.85c0-1.15.02-2.65-1.65-2.65-1.65 0-1.9 1.25-1.9 2.55v4.95h-4V9.75Z" /></svg>;
  if (kind === "x") return <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path fill="currentColor" d="M18.9 2H22l-7 8L23 22h-6.5l-5-6.6L5.6 22H2.5l7.6-8.7L2 2h6.6l4.6 6.1L18.9 2Zm-1.1 18h1.8L7.3 3.9H5.4L17.8 20Z" /></svg>;
  if (kind === "tiktok") return <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M16.6 3c.4 2.2 1.7 3.5 3.9 3.7v3c-1.5.1-2.9-.3-4.1-1.1v6.7a5.9 5.9 0 1 1-5.9-5.9c.4 0 .8 0 1.2.1v3.2a2.8 2.8 0 1 0 2 2.7V3h2.9Z" /></svg>;
  if (kind === "youtube") return <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M22 8.2a3 3 0 0 0-2.1-2.1C18 5.6 12 5.6 12 5.6s-6 0-7.9.5A3 3 0 0 0 2 8.2 31 31 0 0 0 1.6 12 31 31 0 0 0 2 15.8a3 3 0 0 0 2.1 2.1c1.9.5 7.9.5 7.9.5s6 0 7.9-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 22.4 12 31 31 0 0 0 22 8.2ZM10 15V9l5.2 3L10 15Z" /></svg>;
  if (kind === "pinterest") return <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-3.7 19.3c-.1-.8-.2-2 0-2.9l1.2-5s-.3-.6-.3-1.5c0-1.4.8-2.4 1.8-2.4.9 0 1.3.6 1.3 1.4 0 .9-.6 2.2-.9 3.4-.2 1 .5 1.9 1.6 1.9 1.9 0 3.3-2 3.3-4.9 0-2.5-1.8-4.3-4.4-4.3a4.6 4.6 0 0 0-4.8 4.6c0 .9.4 1.9.8 2.4a.3.3 0 0 1 .1.3l-.3 1.2c0 .2-.2.3-.4.2-1.4-.7-2.2-2.7-2.2-4.2 0-3.4 2.5-6.6 7.2-6.6 3.8 0 6.7 2.7 6.7 6.3 0 3.8-2.4 6.8-5.7 6.8-1.1 0-2.2-.6-2.5-1.3l-.7 2.6c-.2 1-.9 2.2-1.4 2.9A10 10 0 1 0 12 2Z" /></svg>;
  if (kind === "whatsapp") return <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15L2 22l5.2-1.4A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .1-1.7-.1-.4-.1-.9-.3-1.6-.6-2.8-1.2-4.6-4-4.8-4.2-.1-.2-1.1-1.5-1.1-2.8s.7-1.9.9-2.1c.3-.3.6-.4.8-.4h.6c.2 0 .4 0 .7.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.1-.3.3-.1.6.1.3.7 1.2 1.5 1.9 1 .9 1.8 1.2 2.1 1.3.3.1.5.1.6-.1l.9-1.1c.2-.2.4-.2.6-.1l2 1c.3.1.5.2.6.3 0 .2 0 .8-.3 1.4Z" /></svg>;
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.4 3.8 5.4 3.8 9S14.5 18.6 12 21c-2.5-2.4-3.8-5.4-3.8-9S9.5 5.4 12 3Z" /></svg>;
}

function socialSource(profile: SocialProfile): string {
  const raw = String(profile.source || "").trim();
  if (!raw) return "Public link in the audited website HTML";
  const low = raw.toLowerCase();
  if (low.includes("html") || low.includes("website") || low.includes("public")) return "Public link in the audited website HTML";
  return raw.replace(/_/g, " ");
}

function SocialCard({ profile, showProof }: { profile: SocialProfile; showProof: boolean }) {
  const toast = useToast();
  const url = safeExternalUrl(profile.url);
  const brand = socialBrand(profile.platform, profile.url);
  const timer = useRef<number | null>(null);
  const longPress = useRef(false);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(profile.url);
      toast.push("success", `${brand.label} link copied.`);
    } catch {
      toast.push("info", "Copy is blocked in this browser. Right-click the icon and choose Copy link address.");
    }
  };
  const start = () => { longPress.current = false; timer.current = window.setTimeout(() => { longPress.current = true; void copy(); }, 650); };
  const stop = () => { if (timer.current) window.clearTimeout(timer.current); timer.current = null; };
  const activity = profile.activity?.state && profile.activity.state !== "not_checked" ? profile.activity.state : "Activity not checked";
  return (
    <li className="social-card">
      <div className="social-card-main">
        {url ? (
          <a
            className="social-round"
            style={{ background: brand.color }}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${brand.label} profile (opens in a new tab). Hold to copy the link.`}
            title={`${brand.label} - click to open, hold or right-click to copy`}
            onClick={(e) => { e.stopPropagation(); if (longPress.current) { e.preventDefault(); longPress.current = false; } }}
            onContextMenu={(e) => { e.preventDefault(); void copy(); }}
            onTouchStart={start}
            onTouchEnd={stop}
            onTouchCancel={stop}
            onMouseDown={start}
            onMouseUp={stop}
            onMouseLeave={stop}
          >
            <SocialGlyph kind={brand.icon} />
          </a>
        ) : (
          <span className="social-round" style={{ background: brand.color }}><SocialGlyph kind={brand.icon} /></span>
        )}
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 6 }}>
            <strong>{brand.label}</strong>
            <span className="badge">{activity}</span>
          </div>
          {profile.url ? <div className="small muted wrap-any">{profile.url.replace(/^https?:\/\/(www\.)?/i, "")}</div> : null}
          <div className="row" style={{ gap: 6, marginTop: 6 }}>
            {url ? <CopyButton text={profile.url} label="Copy link" /> : null}
            <span className="small muted">Click the icon to open. Hold it to copy.</span>
          </div>
        </div>
      </div>
      {showProof ? (
        <details className="social-proof">
          <summary>How we found this</summary>
          <dl className="dl compact">
            <dt>Source</dt><dd>{socialSource(profile)}</dd>
            <dt>Method</dt><dd>The auditor read the public page HTML and matched this link to {brand.label}.</dd>
            {profile.verification ? (<><dt>Check</dt><dd>{String(profile.verification).replace(/_/g, " ")}</dd></>) : null}
            {profile.observed_at ? (<><dt>Seen</dt><dd>{formatDateTime(profile.observed_at)}</dd></>) : null}
            <dt>Activity</dt><dd>{profile.activity?.note || "Public activity was not checked. This is not a claim of inactivity."}{profile.activity?.last_activity_at ? ` Last public activity: ${formatDateTime(profile.activity.last_activity_at)}.` : ""}</dd>
          </dl>
          <p className="small muted">Public links only. RentaSweep does not log in or bypass access controls.</p>
        </details>
      ) : null}
    </li>
  );
}

export function LeadDrawer({ lead, onClose, onChanged }: { lead: Lead; onClose: () => void; onChanged: () => void }) {
  const { caps, readOnly } = useSession();
  const wide = useMedia("(min-width: 1100px)");
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState<unknown>(null);
  const reaudit = async () => {
    if (auditing) return;
    setAuditing(true); setAuditError(null);
    try { await auditLeadNow(lead.id); onChanged(); } catch (e) { setAuditError(e); } finally { setAuditing(false); }
  };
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
  const rawListing = lead.business_profile_url || (lead.place_id ? `https://www.google.com/maps/place/?q=place_id:${lead.place_id}` : "");
  const listing = safeExternalUrl(rawListing);
  const wa = whatsappHref(contact);
  const socialProfiles = lead.social_profiles || [];
  const nicheFindings = lead.niche_findings || [];
  const auditFindings = lead.audit_findings || [];
  const auditHistory = lead.audit_history || [];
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
            <ScoreBadge raw={lead.friction_score} />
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
            <dd>{site ? <span className="row" style={{ gap: 8 }}><a href={site} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} title={site}>{hostOf(lead.website) || site}<span className="sr-only"> (opens in a new tab)</span> <Icon name="external" size={16} /></a><CopyButton text={site} label="Copy" /></span> : <span className="muted">Not available</span>}</dd>
            <dt>Business listing</dt>
            <dd>{listing ? <span className="row" style={{ gap: 8 }}><a href={listing} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Open listing profile<span className="sr-only"> (opens in a new tab)</span> <Icon name="external" size={16} /></a><CopyButton text={listing} label="Copy" /></span> : <span className="muted">No listing profile URL</span>}</dd>
            <dt>Location</dt><dd>{[lead.zone, lead.country].filter(Boolean).join(", ") || <span className="muted">Not available</span>}</dd>
            <dt>Niche</dt><dd>{lead.niche || <span className="muted">Not available</span>}</dd>
            {typeof lead.rating === "number" && lead.rating > 0 ? (<><dt>Rating</dt><dd className="num">{lead.rating}{typeof lead.reviews_count === "number" && lead.reviews_count > 0 ? ` (${lead.reviews_count} reviews)` : ""}</dd></>) : null}
          </dl>
        </Section>

        <Section title="Conversion Friction Score">
          <ScoreBadge raw={lead.friction_score} big />
          <p className="small muted" style={{ marginTop: 8 }}>{SCORE_POLARITY_NOTE} {score.band === "unavailable" ? "The server did not return a valid score for this lead." : ""}</p>
          <div className="row" style={{ marginTop: 8 }}>
            <Button icon="refresh" loading={auditing} disabledReason={readOnly ? "Changes are paused." : !lead.website ? "No website is stored for this lead." : undefined} onClick={() => void reaudit()}>Re-run audit</Button>
            {lead.rules_version ? <span className="small muted">Rules v{lead.rules_version}{lead.audited_at ? ` · ${formatDateTime(lead.audited_at)}` : ""}</span> : null}
          </div>
          {auditError ? <ErrorBanner error={auditError} /> : null}
        </Section>

        <Section title="GOD-TIER qualification">
          {lead.god_explanation ? (
            <div className="stack-sm">
              <p className="small secondary">
                <strong>{lead.god_explanation.qualified ? "GOD-TIER" : "STANDARD"}.</strong> {lead.god_explanation.rule_label || "No GOD-TIER rule matched."}
              </p>
              <ul className="plain-list small">
                {(lead.god_explanation.factors || []).map((f) => (
                  <li key={f.id}>{f.met ? "Met" : "Not met"}: {f.label}</li>
                ))}
              </ul>
              {lead.god_explanation.method ? <details className="social-proof"><summary>How this is checked</summary><p className="small muted">{lead.god_explanation.method}</p></details> : null}
            </div>
          ) : <p className="small muted">This lead row does not include a qualification explanation. Reopen the lead after the next sync.</p>}
        </Section>

        <Section title="Audit findings">
          {auditFindings.length > 0 ? <FindingList items={auditFindings} /> : null}
          {nicheFindings.length > 0 ? (
            <div className="stack-sm">
              <strong className="small">Industry checks{lead.niche_detected ? ` (${lead.niche_detected.replace(/_/g, " ")})` : ""}</strong>
              <FindingList items={nicheFindings} />
              <p className="small muted">Niche checks are heuristics and are not a judgment about the quality of the business or its professionals.</p>
            </div>
          ) : null}
          {auditFindings.length === 0 && nicheFindings.length === 0 ? null : <div className="divider" role="presentation" />}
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
              <dt>Phone state</dt><dd>{lead.phone_state_label || contact.label}</dd>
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
            {contact.hasDirectMobile && !wa ? <p className="small muted">{contact.whatsappVerified ? "The WhatsApp evidence could not produce a dialable link." : "A mobile number does not prove WhatsApp. WhatsApp is unverified for this lead, so only a normal call action is offered."}</p> : null}
          </div>
        </Section>

        <Section title="Social profiles">
          {socialProfiles.length > 0 ? (
            <ul className="social-grid">
              {socialProfiles.map((p, i) => (
                <SocialCard key={`${p.platform}-${i}`} profile={p} showProof={caps.socialProof} />
              ))}
            </ul>
          ) : (
            <p className="small muted">No social links were found on the audited page. This does not mean the business has no social pages.</p>
          )}
        </Section>

        <Section title="Outreach">
          <Pitch lead={lead} readOnly={readOnly} />
        </Section>

        <Section title="Outreach templates (copy-ready)">
          <OutreachTemplates lead={lead} proofUrl={proofUrl} />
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
              <p className="small muted">Anyone with the link can open it.{typeof lead.proof_views === "number" ? ` Views: ${lead.proof_views}.` : ""}{lead.last_viewed_at ? ` Last view: ${formatDateTime(lead.last_viewed_at)}.` : ""} A view means the page loaded.</p>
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
            {(lead.tags || []).length > 0 ? (<><dt>Tags</dt><dd className="wrap-any">{lead.tags?.join(", ")}</dd></>) : null}
            {lead.synced_at ? (<><dt>Synced</dt><dd>{formatDateTime(lead.synced_at)}</dd></>) : null}
            {lead.track ? (<><dt>Track</dt><dd>{lead.track}</dd></>) : null}
            {lead.last_audited_at ? (<><dt>Last audit</dt><dd>{formatDateTime(lead.last_audited_at)}</dd></>) : null}
          </dl>
          {auditHistory.length > 0 ? (
            <div className="stack-sm" style={{ marginTop: 8 }}>
              <strong className="small">Audit history</strong>
              <ul className="plain-list small">
                {auditHistory.slice().reverse().map((h, i) => (
                  <li key={`${h.at || i}-${i}`}>{h.at ? formatDateTime(h.at) : "Unknown time"} · score {typeof h.friction_score === "number" ? h.friction_score : "-"}{h.audit_status ? ` · ${h.audit_status.replace(/_/g, " ")}` : ""}{h.rules_version ? ` · rules v${h.rules_version}` : ""}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </Section>
      </div>
    </aside>
  );
}
