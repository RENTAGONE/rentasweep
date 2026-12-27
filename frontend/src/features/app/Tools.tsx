import { useState } from "react";
import { addDnc, deleteDnc, getReferrals, listDnc, testWebhook } from "../../api/endpoints.ts";
import type { DncEntry } from "../../api/types.ts";
import { formatDate } from "../../lib/format.ts";
import { useSession } from "../../state/session.tsx";
import { useToast } from "../../state/toast.tsx";
import { Banner, Button, ConfirmDialog, CopyButton, EmptyState, ErrorBanner, PageHead, Skeleton, TextField } from "../../ui/kit.tsx";
import { useLoad } from "./data.ts";

function Dnc() {
  const { readOnly, readOnlyReason } = useSession();
  const toast = useToast();
  const { data, loading, error, reload } = useLoad(() => listDnc(), []);
  const [domain, setDomain] = useState("");
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [fieldErr, setFieldErr] = useState("");
  const [target, setTarget] = useState<DncEntry | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeErr, setRemoveErr] = useState<unknown>(null);
  const remove = async () => {
    if (!target || removing) return;
    setRemoving(true); setRemoveErr(null);
    try {
      const res = await deleteDnc([target.id]);
      if (res.deleted) toast.push("success", "Removed from Do Not Contact.");
      else toast.push("info", "That entry was already removed.");
      setTarget(null);
      reload();
    } catch (e) { setRemoveErr(e); } finally { setRemoving(false); }
  };
  const add = async () => {
    if (busy) return;
    if (!domain.trim() && !phone.trim()) { setFieldErr("Enter a website or a phone number."); return; }
    setFieldErr(""); setErr(null); setBusy(true);
    try {
      const res = await addDnc({ domain: domain.trim() || undefined, phone: phone.trim() || undefined, reason: reason.trim() || undefined });
      if (res.duplicate) toast.push("info", "That entry is already on the Do Not Contact list.");
      else toast.push("success", "Added to Do Not Contact.");
      setDomain(""); setPhone(""); setReason("");
      reload();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const entries = data?.entries ?? [];
  return (
    <section className="panel stack" aria-labelledby="dnc-h">
      <div>
        <h2 id="dnc-h">Do Not Contact</h2>
        <p className="secondary small">Businesses on this list are skipped by your sweeps. Remove an entry when a business has agreed to be contacted again.</p>
      </div>
      <form className="form-grid two" noValidate onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <TextField label="Website" value={domain} onChange={setDomain} placeholder="example.com" error={fieldErr} />
        <TextField label="Phone" value={phone} onChange={setPhone} inputMode="tel" />
        <TextField className="span-2" label="Reason" value={reason} onChange={setReason} maxLength={120} />
        <div className="span-2"><Button variant="primary" type="submit" loading={busy} disabledReason={readOnly ? readOnlyReason : undefined}>Add to list</Button></div>
      </form>
      {err ? <ErrorBanner error={err} /> : null}
      {loading && !data ? <Skeleton h={80} /> : error ? <ErrorBanner error={error} onRetry={reload} /> : entries.length === 0 ? (
        <EmptyState icon="shield" title="Nothing on the list">No entries yet.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="tbl">
            <caption className="sr-only">Do Not Contact entries</caption>
            <thead><tr><th scope="col">Website</th><th scope="col">Phone</th><th scope="col">Reason</th><th scope="col">Added</th><th scope="col">Action</th></tr></thead>
            <tbody>{entries.map((e) => <tr key={e.id}><td className="wrap-any">{e.normalized_domain || ""}</td><td className="num">{e.phone || ""}</td><td>{e.reason || ""}</td><td>{formatDate(e.created_at)}</td><td><Button variant="danger" disabledReason={readOnly ? readOnlyReason : undefined} onClick={() => { setRemoveErr(null); setTarget(e); }}>Remove</Button></td></tr>)}</tbody>
          </table>
        </div>
      )}
      {target ? (
        <ConfirmDialog title="Remove from Do Not Contact" confirmLabel="Remove entry" busy={removing} error={removeErr} onClose={() => setTarget(null)} onConfirm={() => void remove()}
          scope={<>This removes <strong>{target.normalized_domain || target.phone || "this entry"}</strong> from your Do Not Contact list. Future sweeps may include this business again.</>} />
      ) : null}
    </section>
  );
}

function Cli() {
  const origin = window.location.origin;
  return (
    <section className="panel stack" aria-labelledby="cli-h">
      <div>
        <h2 id="cli-h">Command line</h2>
        <p className="secondary small">Use the workspace Discovery page for server-side discovery, or run multi-lead sweeps on your own machine. Discovery can also send the exact plan to the CLI with Send to CLI, and Pro+ plans can run on a schedule.</p>
        <div className="row"><a className="btn btn-primary" href="/workspace/discovery">Open Discovery</a><a className="btn" href="/cli">Install and pair</a></div>
      </div>
      <div className="stack-sm"><span className="small muted">macOS, Linux or Termux</span><div className="row"><code>curl -fsSL {origin}/install.sh | sh</code><CopyButton text={`curl -fsSL ${origin}/install.sh | sh`} /></div></div>
      <div className="stack-sm"><span className="small muted">Windows PowerShell</span><div className="row"><code>irm {origin}/install.ps1 | iex</code><CopyButton text={`irm ${origin}/install.ps1 | iex`} /></div></div>
      <p className="small secondary">Then run <code>rentasweep login</code> and approve the code on the <a href="/device">device page</a>, or create a code on the <a href="/cli">CLI page</a> and run <code>rentasweep pair CODE</code>. After login the tool shows server provider status and lets you choose API or free search. Read a plan from Discovery with <code>rentasweep handoff run</code>.</p>
    </section>
  );
}

const SUPPORT_TEMPLATES: { title: string; text: string }[] = [
  { title: "Payment received | approved", text: "Hi,\n\nThanks for sending the payment details. We matched your transaction and your plan is now active. Reload the workspace to see the new limits.\n\nIf anything looks wrong, reply to this email.\n\nRentaSweep support" },
  { title: "Payment needs more detail", text: "Hi,\n\nThanks for submitting your payment reference. We could not match it yet. Please reply with the sender name, the exact amount and the date of the payment. Do not send card numbers or passwords.\n\nRentaSweep support" },
  { title: "Refund request | received", text: "Hi,\n\nWe received your refund request. We will check the payment and reply within 3 business days. Approved refunds are sent within 10 business days to the original payment method.\n\nRentaSweep support" },
  { title: "Do Not Contact | added", text: "Hi,\n\nThank you for the request. We added the business to the Do Not Contact list and future sweeps will skip it. If you also want a public Proof Card removed, send us the card link.\n\nRentaSweep support" },
  { title: "Proof Card removal | done", text: "Hi,\n\nThe public report has been removed. The old link no longer shows the report. Thank you for letting us know.\n\nRentaSweep support" },
  { title: "CLI pairing issue", text: "Hi,\n\nPlease run rentasweep logout, then rentasweep login again and create a new code. Codes expire after 15 minutes and can be used once. If it still fails, send us the error text without any secret or key.\n\nRentaSweep support" },
  { title: "Account deletion | confirmed", text: "Hi,\n\nWe completed the deletion of the active account data linked to your email. Backup copies may remain for a limited period before they are overwritten.\n\nRentaSweep support" },
];

function SupportTemplates() {
  return (
    <section className="panel stack" aria-labelledby="sup-h">
      <div>
        <h2 id="sup-h">Support reply templates</h2>
        <p className="secondary small">Copy-ready replies for common support email requests. Replace placeholders and check the account before you send.</p>
      </div>
      <div className="stack">
        {SUPPORT_TEMPLATES.map((t) => (
          <div key={t.title} className="stack-sm">
            <div className="row-between"><strong className="small">{t.title}</strong><CopyButton text={t.text} /></div>
            <div className="copy-block">{t.text}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Referrals() {
  const { data, loading, error, reload } = useLoad(() => getReferrals(), []);
  const link = data?.code ? `${window.location.origin}/signup?ref=${encodeURIComponent(data.code)}` : "";
  return (
    <section className="panel stack" aria-labelledby="ref-h">
      <h2 id="ref-h">Referrals</h2>
      {loading && !data ? <Skeleton h={60} /> : error ? <ErrorBanner error={error} onRetry={reload} /> : data ? (
        <>
          <dl className="dl">
            <dt>Your code</dt><dd className="mono">{data.code || "Not available"}</dd>
            {typeof data.count === "number" ? (<><dt>Credited referrals</dt><dd className="num">{data.count}{typeof data.cap === "number" ? ` of ${data.cap}` : ""}</dd></>) : null}
          </dl>
          {link ? <div className="row"><span className="small wrap-any muted">{link}</span><CopyButton text={link} label="Copy link" /></div> : null}
        </>
      ) : null}
    </section>
  );
}

function WebhookTest() {
  const { me, readOnly, readOnlyReason } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [res, setRes] = useState<{ sent?: boolean; status?: number } | null>(null);
  const run = async () => {
    setBusy(true); setError(null); setRes(null);
    try { setRes(await testWebhook()); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const configured = Boolean(me?.agency_profile?.webhook_url);
  return (
    <section className="panel stack" aria-labelledby="wh-h">
      <div>
        <h2 id="wh-h">Webhook</h2>
        <p className="secondary small">Sends a test ping to the webhook saved in your agency profile. Selected leads can be sent from the Leads page.</p>
      </div>
      <div><Button icon="webhook" loading={busy} disabledReason={readOnly ? readOnlyReason : !configured ? "Save a webhook URL in Agency first." : undefined} onClick={() => void run()}>Send test ping</Button></div>
      {error ? <ErrorBanner error={error} /> : null}
      {res ? <Banner tone={res.sent ? "success" : "warning"} title={res.sent ? "Test ping sent" : "Test ping was not delivered"}>{res.sent ? `Your endpoint answered with HTTP ${res.status ?? "?"}.` : "The server could not confirm delivery."}</Banner> : null}
    </section>
  );
}

export function Tools() {
  const { caps } = useSession();
  return (
    <div className="page">
      <PageHead title="Tools">Companion tools for your workspace.</PageHead>
      <Cli />
      <SupportTemplates />
      <Dnc />
      {caps.referrals ? <Referrals /> : null}
      {caps.webhooks ? <WebhookTest /> : null}
    </div>
  );
}
