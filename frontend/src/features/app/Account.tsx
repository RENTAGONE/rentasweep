import { useMemo, useState } from "react";
import { getUsage, myUpgrades, requestUpgrade, revokeDevice, saveProfile } from "../../api/endpoints.ts";
import { formatDate, formatDateTime, quotaView } from "../../lib/format.ts";
import { priceFor, visibleRails } from "../../lib/payments.ts";
import { useSession } from "../../state/session.tsx";
import { useToast } from "../../state/toast.tsx";
import { Banner, Button, ConfirmDialog, CopyButton, EmptyState, ErrorBanner, PageHead, Select, Skeleton, TextArea, TextField } from "../../ui/kit.tsx";
import { useLoad } from "./data.ts";

function Profile() {
  const { me, readOnly, readOnlyReason, refresh } = useSession();
  const toast = useToast();
  const [name, setName] = useState(me?.account?.name || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const save = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await saveProfile(name.trim()); toast.push("success", "Name saved."); await refresh(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <section className="panel stack" aria-labelledby="pf-h">
      <h2 id="pf-h">Profile</h2>
      <form className="form-grid" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <TextField label="Email" value={me?.email || ""} onChange={() => {}} readOnly help="Your email is your sign-in and cannot be changed here." />
        <TextField label="Name" value={name} onChange={setName} maxLength={80} autoComplete="name" />
        <div><Button variant="primary" type="submit" loading={busy} disabledReason={readOnly ? readOnlyReason : undefined}>Save name</Button></div>
      </form>
      {error ? <ErrorBanner error={error} /> : null}
    </section>
  );
}

function Devices() {
  const { me, caps, readOnly, readOnlyReason, refresh } = useSession();
  const toast = useToast();
  const devices = me?.devices ?? [];
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const revoke = async () => {
    if (!target) return;
    setBusy(true); setError(null);
    try { await revokeDevice(target); toast.push("success", "Device revoked."); setTarget(null); await refresh(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const label = devices.find((d) => (d.device_hash || d.device_id) === target);
  return (
    <section className="panel stack" aria-labelledby="dv-h">
      <div>
        <h2 id="dv-h">Paired devices</h2>
        <p className="secondary small">{caps.maxDevices !== null ? `${devices.length} of ${caps.maxDevices} device${caps.maxDevices === 1 ? "" : "s"} paired.` : `${devices.length} device${devices.length === 1 ? "" : "s"} paired.`}</p>
      </div>
      {devices.length === 0 ? <EmptyState icon="device" title="No devices paired">Pair a command line device with <code>rentasweep login</code>.</EmptyState> : (
        <ul className="leak-list">
          {devices.map((d) => {
            const id = d.device_hash || d.device_id || "";
            return (
              <li key={id} className="leak row-between">
                <div><div style={{ fontWeight: 600 }}>{d.device_name || "Unnamed device"}</div>{d.last_seen_at ? <div className="small muted">Last seen {formatDateTime(d.last_seen_at)}</div> : null}</div>
                <Button variant="danger" disabledReason={readOnly ? readOnlyReason : !id ? "This device has no identifier to revoke." : undefined} onClick={() => setTarget(id)}>Revoke</Button>
              </li>
            );
          })}
        </ul>
      )}
      {target ? <ConfirmDialog title="Revoke device" confirmLabel="Revoke device" busy={busy} error={error} onClose={() => setTarget(null)} onConfirm={() => void revoke()} scope={<>This signs out <strong>{label?.device_name || "this device"}</strong>. It will need to be paired again with <code>rentasweep login</code>.</>} /> : null}
    </section>
  );
}

export function Plan() {
  const { me, caps } = useSession();
  const quota = quotaView(me?.quota_used, me?.quota_limit);
  const god = quotaView(me?.god_tier_used, me?.god_tier_limit);
  const usageLoad = useLoad(() => getUsage(), []);
  const usage = usageLoad.data?.usage;
  return (
    <section className="panel stack" aria-labelledby="pl-h">
      <h2 id="pl-h">Plan and usage</h2>
      <dl className="dl">
        <dt>Plan</dt><dd><span className="badge">{caps.plan || "Unknown"}</span></dd>
        {me?.trial_ends_at && caps.plan === "PRO" ? (<><dt>Trial ends</dt><dd>{formatDate(me.trial_ends_at)}</dd></>) : null}
        <dt>Audit allowance</dt><dd className="num">{quota.text}</dd>
        {me?.quota_reset_at ? (<><dt>Resets</dt><dd>{formatDate(me.quota_reset_at)}</dd></>) : null}
        {usage && usage.monthly_limit != null ? (<><dt>This month</dt><dd className="num">{usage.monthly_used ?? 0} of {usage.monthly_limit} new leads</dd></>) : null}
        {usage && usage.monthly_limit == null ? (<><dt>This month</dt><dd className="num">{usage.monthly_used ?? 0} new leads accepted</dd></>) : null}
        {usage && usage.burst_limit != null ? (
          <><dt>Rolling {usage.burst_window_hours ?? 12}h allowance</dt><dd className="num">{usage.burst_used ?? 0} of {usage.burst_limit} used, {usage.burst_remaining ?? 0} left</dd></>
        ) : null}
        {typeof me?.god_tier_limit === "number" && me.god_tier_limit !== 0 ? (<><dt>GOD-TIER</dt><dd className="num">{god.text}</dd></>) : null}
        {me?.account?.status ? (<><dt>Account status</dt><dd>{me.account.status}</dd></>) : null}
      </dl>
      {usageLoad.error ? <ErrorBanner error={usageLoad.error} onRetry={usageLoad.reload} /> : null}
      <p className="small muted">Only first acceptance of a unique lead is counted. Duplicates, Do Not Contact matches, failed audits and manual retries are not charged. Limits shown here are the server values currently in force.</p>
    </section>
  );
}

export function Upgrade() {
  const { config, caps, me, readOnly, readOnlyReason } = useSession();
  const toast = useToast();
  const rails = useMemo(() => visibleRails(config), [config]);
  const history = useLoad(() => myUpgrades(), []);
  const targets = (["PRO", "AGENCY"] as const).filter((p) => p !== caps.plan && caps.plan !== "OWNER" && !(caps.plan === "AGENCY" && p === "PRO"));
  const [plan, setPlan] = useState<string>(targets[0] || "PRO");
  const [rail, setRail] = useState(rails[0]?.name || "");
  const [trx, setTrx] = useState("");
  const [handle, setHandle] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [fieldErr, setFieldErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const selected = rails.find((r) => r.name === rail) || rails[0];
  const price = priceFor(config, plan as "PRO" | "AGENCY");
  const submit = async () => {
    if (busy || !selected) return;
    if (!trx.trim()) { setFieldErr("Enter the transaction or reference ID from your payment."); return; }
    setFieldErr(""); setError(null); setBusy(true);
    try {
      await requestUpgrade({ plan, method: selected.name.toLowerCase(), transaction_id: trx.trim(), contact_handle: handle.trim() || undefined, amount: amount.trim() || undefined, note: note.trim() || undefined });
      setDone(true);
      toast.push("success", "Upgrade request received for review.");
      history.reload();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  if (!caps.payments && !history.data?.upgrade_requests?.length) return null;
  const pending = typeof me?.pending_upgrade_count === "number" && me.pending_upgrade_count > 0;
  return (
    <section className="panel stack" aria-labelledby="up-h">
      <div>
        <h2 id="up-h">Upgrade</h2>
        <p className="secondary small">Paid plans start after your payment is confirmed. Submitting a request does not upgrade your plan by itself.</p>
      </div>
      {pending ? <Banner tone="info" title="A request is awaiting review">You have {me?.pending_upgrade_count} pending upgrade request(s).</Banner> : null}
      {caps.payments && targets.length > 0 ? (
        rails.length === 0 ? (
          <Banner tone="info" title="Online upgrade is not available right now">No payment method is currently available here.{config?.support_email ? <> Contact <a href={`mailto:${config.support_email}`}>{config.support_email}</a> to arrange an upgrade.</> : null}</Banner>
        ) : done ? (
          <Banner tone="success" title="Request received">The server recorded your request as pending. Your plan changes only after the payment is confirmed.</Banner>
        ) : (
          <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <div className="form-grid two">
              <Select label="Plan" value={plan} options={targets.map((p) => ({ value: p, label: priceFor(config, p) ? `${p} (${priceFor(config, p)})` : p }))} onChange={setPlan} />
              <Select label="Payment method" value={selected?.name || ""} options={rails.map((r) => ({ value: r.name, label: r.name }))} onChange={setRail} />
            </div>
            {selected ? (
              <div className="panel stack-sm" style={{ background: "var(--c-panel-muted)" }}>
                <div className="small muted">Send {price ? price : "the plan price"}{selected.currency ? ` (${selected.currency})` : ""} to</div>
                <div className="row"><code>{selected.account}</code><CopyButton text={selected.account} /></div>
                {selected.note ? <p className="small secondary">{selected.note}</p> : null}
              </div>
            ) : null}
            <TextField label="Transaction or reference ID" required value={trx} onChange={setTrx} error={fieldErr} maxLength={80} />
            <div className="form-grid two">
              <TextField label="Amount paid" value={amount} onChange={setAmount} maxLength={40} />
              <TextField label="Contact handle" value={handle} onChange={setHandle} maxLength={80} help="Optional, in case support needs to reach you." />
            </div>
            <TextArea label="Note" value={note} onChange={setNote} rows={2} maxLength={300} />
            {error ? <ErrorBanner error={error} /> : null}
            <div><Button variant="primary" type="submit" loading={busy} disabledReason={readOnly ? readOnlyReason : undefined}>Submit upgrade request</Button></div>
          </form>
        )
      ) : null}
      <div>
        <h3 style={{ marginBottom: 8 }}>Your requests</h3>
        {history.loading && !history.data ? <Skeleton h={40} /> : history.error ? <ErrorBanner error={history.error} onRetry={history.reload} /> : (history.data?.upgrade_requests || []).length === 0 ? <p className="small muted">No requests yet.</p> : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="sr-only">Upgrade requests</caption>
              <thead><tr><th scope="col">Plan</th><th scope="col">Method</th><th scope="col">Reference</th><th scope="col">Status</th><th scope="col">Submitted</th></tr></thead>
              <tbody>{(history.data?.upgrade_requests || []).map((r, i) => <tr key={r.id ?? i}><td>{r.requested_plan || r.plan || ""}</td><td>{r.method || ""}</td><td className="wrap-any">{r.transaction_id || ""}</td><td><span className="badge">{r.status || ""}</span></td><td>{formatDate(r.created_at)}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

export function Account() {
  return (
    <div className="page">
      <PageHead title="Account">Your profile, plan, devices and upgrades.</PageHead>
      <Profile />
      <Plan />
      <Devices />
      <Upgrade />
    </div>
  );
}
