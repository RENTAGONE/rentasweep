import { Link } from "../../router.tsx";
import { getProviders } from "../../api/endpoints.ts";
import { Banner, EmptyState, ErrorBanner, PageHead, Skeleton } from "../../ui/kit.tsx";
import { useLoad } from "./data.ts";

const SETUP = [
  { key: "SERPER_API_KEY", label: "Serper", where: "google.serper.dev", note: "Primary paid provider. Charges per search on your Serper account." },
  { key: "SERPAPI_API_KEY", label: "SerpApi", where: "serpapi.com", note: "Secondary paid provider. Used when Serper is not configured or fails. Charges per search on your SerpApi account." },
];

export function Connections() {
  const { data, loading, error, reload } = useLoad(() => getProviders(), []);
  const providers = data?.providers ?? [];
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
                    <td>{p.free ? "No key needed" : "Server environment secret"}</td>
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
            Provider keys are Worker secrets, not browser settings. This workspace does not accept or store user provider keys, and no key value is sent to the browser. To change a key, update the Worker secret in Cloudflare and reload this page.
          </Banner>
        ) : null}
      </section>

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
