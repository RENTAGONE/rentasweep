import { useState } from "react";
import { Link } from "../../router.tsx";
import { deleteProviderKey, getProviders, saveProviderKey } from "../../api/endpoints.ts";
import { Banner, Button, EmptyState, ErrorBanner, PageHead, Select, Skeleton, TextField } from "../../ui/kit.tsx";
import { useToast } from "../../state/toast.tsx";
import { ApiError } from "../../lib/errors.ts";
import { useLoad } from "./data.ts";

const SETUP = [
  { key: "SERPER_API_KEY", label: "Serper", where: "google.serper.dev", note: "Primary paid provider. Charges per search on your Serper account." },
  { key: "SERPAPI_API_KEY", label: "SerpApi", where: "serpapi.com", note: "Secondary paid provider. Used when Serper is not configured or fails. Charges per search on your SerpApi account." },
];

export function Connections() {
  const { data, loading, error, reload } = useLoad(() => getProviders(), []);
  const providers = data?.providers ?? [];
  const toast = useToast();
  const [provider, setProvider] = useState("serper");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [keyError, setKeyError] = useState<unknown>(null);
  const saveKey = async () => {
    if (busy) return;
    if (apiKey.trim().length < 12) { setKeyError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "Enter a valid provider API key (at least 12 characters)." })); return; }
    setBusy(true); setKeyError(null);
    try {
      const res = await saveProviderKey(provider, apiKey.trim());
      setApiKey("");
      toast.push("success", `${provider === "serper" ? "Serper" : "SerpApi"} key saved as ${res.masked}.`);
      reload();
    } catch (e) { setKeyError(e); } finally { setBusy(false); }
  };
  const removeKey = async (which: string) => {
    if (busy) return;
    setBusy(true); setKeyError(null);
    try { await deleteProviderKey(which); toast.push("success", `${which === "serper" ? "Serper" : "SerpApi"} key removed.`); reload(); }
    catch (e) { setKeyError(e); } finally { setBusy(false); }
  };
  return (
    <div className="page">
      <PageHead title="Connections" actions={<Link to="/discovery" className="btn btn-primary">Open discovery</Link>}>
        Discovery provider status. Keys are held by the server and are never shown in the browser.
      </PageHead>

      <section className="panel stack" aria-labelledby="conn-status-h">
        <div>
          <h2 id="conn-status-h">Provider waterfall</h2>
          <p className="secondary small">RentaSweep tries providers in this order: Serper, then SerpApi, then DuckDuckGo. A failed paid provider is recorded and the next provider is tried. The provider that answered is shown on each discovery job.</p>
        </div>
        {loading && !data ? <Skeleton h={120} /> : error ? <ErrorBanner error={error} onRetry={reload} /> : providers.length === 0 ? (
          <EmptyState icon="webhook" title="No provider status">The server did not return provider settings.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="sr-only">Discovery providers</caption>
              <thead><tr><th scope="col">Priority</th><th scope="col">Provider</th><th scope="col">State</th><th scope="col">Key storage</th><th scope="col">Use</th></tr></thead>
              <tbody>
                {providers.map((p) => (
                  <tr key={p.id}>
                    <td className="num">{p.priority}</td>
                    <td>{p.label}</td>
                    <td>{p.free ? "Always available" : p.configured ? "Configured on server" : "Not configured"}</td>
                    <td>{p.free ? "No key needed" : p.key_storage === "user_byok_encrypted" ? "Your encrypted key" : "Server environment secret"}</td>
                    <td>{p.free ? "Free fallback (hybrid and free modes)" : p.configured ? "Ready for discovery" : "Skipped until a server key is set"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data ? (
          <p className="small secondary">
            Supported modes: {(data.modes || []).join(", ") || "none"}. Browser-provided provider keys: {data.user_keys_supported ? "supported" : "not supported"}.
          </p>
        ) : null}
        {data ? (
          <Banner tone="info" title="How keys are stored">
            Server keys are Worker secrets. Your own provider key is encrypted at rest, used before server keys for your discovery jobs, and only its masked value is returned to this browser. No full key is ever sent back.
          </Banner>
        ) : null}
      </section>

      <section className="panel stack" aria-labelledby="conn-byok-h">
        <div>
          <h2 id="conn-byok-h">Your provider key</h2>
          <p className="secondary small">Optional. Add your own Serper or SerpApi key to use your provider account first. Remove it at any time.</p>
        </div>
        {(data?.user_keys ?? []).length > 0 ? (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="sr-only">Your saved provider keys</caption>
              <thead><tr><th scope="col">Provider</th><th scope="col">Saved key</th><th scope="col">Action</th></tr></thead>
              <tbody>
                {(data?.user_keys ?? []).map((k) => (
                  <tr key={k.provider}>
                    <td>{k.provider === "serper" ? "Serper" : "SerpApi"}</td>
                    <td><code>{k.masked}</code></td>
                    <td><Button loading={busy} onClick={() => void removeKey(k.provider)}>Remove key</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="small secondary">No personal provider key is saved. Server keys and the free fallback are used.</p>}
        <div className="form-grid two">
          <Select label="Provider" value={provider} options={[{ value: "serper", label: "Serper" }, { value: "serpapi", label: "SerpApi" }]} onChange={setProvider} />
          <TextField label="Provider API key" type="password" value={apiKey} onChange={setApiKey} placeholder="Paste your key" autoComplete="off" help="Stored encrypted on the server and never shown again in full." />
        </div>
        {keyError ? <ErrorBanner error={keyError} /> : null}
        <div><Button variant="primary" loading={busy} disabledReason={apiKey.trim().length < 12 ? "Enter a key of at least 12 characters." : undefined} onClick={() => void saveKey()}>Save key</Button></div>
      </section>

      {data?.dataforseo_evaluation ? (
        <section className="panel stack" aria-labelledby="conn-dfs-h">
          <h2 id="conn-dfs-h">DataForSEO evaluation</h2>
          <p className="small secondary">{data.dataforseo_evaluation.decision}</p>
          <p className="small muted">{data.dataforseo_evaluation.billing_model} {data.dataforseo_evaluation.evaluation_reference}</p>
          <p className="small secondary">Needed before activation: {(data.dataforseo_evaluation.missing_before_activation ?? []).join(", ")}.</p>
        </section>
      ) : null}

      <section className="panel stack" aria-labelledby="conn-setup-h">
        <h2 id="conn-setup-h">Server setup</h2>
        <p className="secondary small">Set these secrets on the Worker deployment. The status above updates after the Worker uses the new environment.</p>
        <div className="table-wrap">
          <table className="tbl">
            <caption className="sr-only">Provider secret setup</caption>
            <thead><tr><th scope="col">Provider</th><th scope="col">Secret name</th><th scope="col">Service</th><th scope="col">Notes</th></tr></thead>
            <tbody>
              {SETUP.map((s) => (
                <tr key={s.key}>
                  <td>{s.label}</td>
                  <td><code>{s.key}</code></td>
                  <td>{s.where}</td>
                  <td>{s.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small secondary">DuckDuckGo needs no key and is the free fallback. Availability and result quality depend on the public site. RentaSweep does not show provider balances or credit counts because it does not receive that data from these endpoints.</p>
        <p className="small secondary">The command line client keeps its own provider keys in its local configuration for local sweeps. Those keys are separate from the server connections shown here.</p>
      </section>
    </div>
  );
}
