import { useState } from "react";
import { branchSummary, mintBranch, saveAgencyProfile } from "../../api/endpoints.ts";
import { useSession } from "../../state/session.tsx";
import { useToast } from "../../state/toast.tsx";
import { Banner, Button, EmptyState, ErrorBanner, PageHead, Skeleton, TextField } from "../../ui/kit.tsx";
import { useLoad } from "./data.ts";

function Profile() {
  const { me, caps, readOnly, readOnlyReason, refresh } = useSession();
  const toast = useToast();
  const p = me?.agency_profile;
  const [name, setName] = useState(p?.agency_name || "");
  const [contact, setContact] = useState(p?.agency_contact || "");
  const [booking, setBooking] = useState(p?.booking_url || "");
  const [hook, setHook] = useState(p?.webhook_url || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const save = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      // An empty string clears a field on the server, so every field is sent as shown.
      const body: { agency_name: string; agency_contact: string; booking_url: string; webhook_url?: string } = { agency_name: name.trim(), agency_contact: contact.trim(), booking_url: booking.trim() };
      if (caps.webhooks) body.webhook_url = hook.trim();
      await saveAgencyProfile(body);
      toast.push("success", "Agency profile saved.");
      await refresh();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <section className="panel stack" aria-labelledby="ap-h">
      <div>
        <h2 id="ap-h">Agency profile</h2>
        <p className="secondary small">Shown on Proof Cards you share where your plan supports branding.</p>
      </div>
      <form className="form-grid two" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <TextField label="Agency name" value={name} onChange={setName} maxLength={80} />
        <TextField label="Contact" value={contact} onChange={setContact} maxLength={120} />
        <TextField className="span-2" label="Booking link" value={booking} onChange={setBooking} inputMode="url" placeholder="https://" />
        {caps.webhooks ? <TextField className="span-2" label="Webhook URL" value={hook} onChange={setHook} inputMode="url" placeholder="https://" help="Must be a public http or https address." /> : null}
        <div className="span-2"><Button variant="primary" type="submit" loading={busy} disabledReason={readOnly ? readOnlyReason : undefined}>Save profile</Button></div>
      </form>
      {error ? <ErrorBanner error={error} /> : null}
    </section>
  );
}

function Branches() {
  const { readOnly, readOnlyReason } = useSession();
  const toast = useToast();
  const { data, loading, error, reload } = useLoad(() => branchSummary(), []);
  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [fieldErr, setFieldErr] = useState("");
  const mint = async () => {
    if (busy) return;
    if (!name.trim()) { setFieldErr("Enter a branch name."); return; }
    setFieldErr(""); setErr(null); setBusy(true);
    try {
      await mintBranch({ name: name.trim(), region_code: region.trim() || undefined });
      toast.push("success", "Branch created.");
      setName(""); setRegion("");
      reload();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const rows = data?.branches ?? [];
  return (
    <section className="panel stack" aria-labelledby="br-h">
      <h2 id="br-h">Branches</h2>
      {loading && !data ? <Skeleton h={80} /> : error ? <ErrorBanner error={error} onRetry={reload} /> : rows.length === 0 ? (
        <EmptyState icon="building" title="No branches yet">Create a branch to separate leads and reporting by team or region.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="tbl">
            <caption className="sr-only">Branch summary</caption>
            <thead><tr><th scope="col">Branch</th><th scope="col">Region</th><th scope="col">Leads</th><th scope="col">Pitched</th><th scope="col">Closed value</th></tr></thead>
            <tbody>{rows.map((b) => <tr key={b.branch_id}><td>{b.name}</td><td>{b.region_code || ""}</td><td className="num">{b.leads ?? ""}</td><td className="num">{b.pitched ?? ""}</td><td className="num">{typeof b.closed_value === "number" ? b.closed_value.toLocaleString() : ""}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      <p className="small muted">Closed value adds deal values as entered, without grouping by currency.</p>
      <form className="form-grid two" noValidate onSubmit={(e) => { e.preventDefault(); void mint(); }}>
        <TextField label="New branch name" required value={name} onChange={setName} maxLength={80} error={fieldErr} />
        <TextField label="Region code" value={region} onChange={setRegion} maxLength={12} />
        <div className="span-2"><Button type="submit" loading={busy} disabledReason={readOnly ? readOnlyReason : undefined}>Create branch</Button></div>
      </form>
      {err ? <ErrorBanner error={err} /> : null}
    </section>
  );
}

export function Agency() {
  const { caps } = useSession();
  return (
    <div className="page">
      <PageHead title="Agency">Profile and branches for agency plans.</PageHead>
      {!caps.manageBranches || !caps.branchesFeature ? <Banner tone="info" title="Not available on your plan">Agency tools are included with agency plans.</Banner> : (<><Profile /><Branches /></>)}
    </div>
  );
}
