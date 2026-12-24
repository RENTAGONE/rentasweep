import { useEffect, useState } from "react";
import { Link } from "../../router.tsx";
import { deleteSavedView, loadSavedViews } from "../../lib/savedViews.ts";
import type { SavedView } from "../../lib/savedViews.ts";
import { readTheme, saveTheme } from "../../lib/theme.ts";
import type { Theme } from "../../lib/theme.ts";
import { useSession } from "../../state/session.tsx";
import { useToast } from "../../state/toast.tsx";
import { Button, PageHead, Select, TextField } from "../../ui/kit.tsx";

const COUNTRY_KEY = "rs_default_country";

export function Settings() {
  const { caps } = useSession();
  const toast = useToast();
  const [theme, setTheme] = useState<Theme>(() => readTheme());
  const [country, setCountry] = useState(() => {
    try { return window.localStorage.getItem(COUNTRY_KEY) || ""; } catch { return ""; }
  });
  const [views, setViews] = useState<SavedView[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setViews(loadSavedViews());
    setLoaded(true);
    const syncTheme = () => setTheme(readTheme());
    window.addEventListener("rs-theme-change", syncTheme);
    window.addEventListener("storage", syncTheme);
    return () => {
      window.removeEventListener("rs-theme-change", syncTheme);
      window.removeEventListener("storage", syncTheme);
    };
  }, []);

  const applyTheme = (value: string) => {
    const next: Theme = value === "light" ? "light" : "dark";
    saveTheme(next);
    setTheme(next);
    window.dispatchEvent(new CustomEvent("rs-theme-change"));
  };
  const saveCountry = () => {
    try { window.localStorage.setItem(COUNTRY_KEY, country.trim().slice(0, 80)); } catch { /* local only */ }
    toast.push("success", country.trim() ? "Default country saved for discovery." : "Default country cleared.");
  };
  const removeView = (name: string) => {
    setViews(deleteSavedView(name));
    toast.push("success", `Saved view "${name}" removed.`);
  };

  return (
    <div className="page">
      <PageHead title="Settings" actions={<Link to="/account" className="btn">Account settings</Link>}>
        Theme, discovery defaults and saved views. These preferences are stored in this browser only.
      </PageHead>

      <section className="panel stack" aria-labelledby="set-theme-h">
        <div>
          <h2 id="set-theme-h">Theme</h2>
          <p className="secondary small">Abyss is the default dark theme. Pearl is the light theme. Both use the same layout and components.</p>
        </div>
        <div className="row">
          <Select label="Theme" value={theme} options={[{ value: "dark", label: "Abyss (dark)" }, { value: "light", label: "Pearl (light)" }]} onChange={applyTheme} />
          <span className="badge">{theme === "dark" ? "Abyss" : "Pearl"}</span>
        </div>
      </section>

      <section className="panel stack" aria-labelledby="set-disc-h">
        <div>
          <h2 id="set-disc-h">Discovery defaults</h2>
          <p className="secondary small">The default country fills the country field on the Discovery page. It is only a hint for phone parsing and region; it does not limit results.</p>
        </div>
        <form className="form-grid two" noValidate onSubmit={(e) => { e.preventDefault(); saveCountry(); }}>
          <TextField label="Default country" value={country} onChange={setCountry} maxLength={80} placeholder="For example: United Kingdom" help="Leave empty for no default." />
          <div style={{ alignSelf: "end" }}><Button type="submit">Save default country</Button></div>
        </form>
      </section>

      <section className="panel stack" aria-labelledby="set-views-h">
        <div>
          <h2 id="set-views-h">Saved lead views</h2>
          <p className="secondary small">Saved views are named lead filters stored in this browser. Create one on the Leads page with “Save view”.</p>
        </div>
        {!loaded ? null : views.length === 0 ? (
          <p className="small muted">No saved views in this browser yet. <Link to="/leads">Open Leads</Link> to create one.</p>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="sr-only">Saved lead views in this browser</caption>
              <thead><tr><th scope="col">Name</th><th scope="col">Search</th><th scope="col">Status</th><th scope="col">Quick filter</th><th scope="col">Sort</th><th scope="col">Action</th></tr></thead>
              <tbody>
                {views.map((v) => (
                  <tr key={v.name}>
                    <td>{v.name}</td>
                    <td>{v.query.q || <span className="muted">Any</span>}</td>
                    <td>{v.query.status || <span className="muted">Any</span>}</td>
                    <td>{v.query.sniper || (v.query.followupDue ? "Follow-up due" : v.query.hotView ? "Proof Card viewed" : <span className="muted">None</span>)}</td>
                    <td>{v.query.sort || "Highest friction"}</td>
                    <td><Button variant="danger" onClick={() => removeView(v.name)}>Remove</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel stack" aria-labelledby="set-more-h">
        <h2 id="set-more-h">Account, plan and devices</h2>
        <div className="row">
          <Link to="/account" className="btn">Profile and devices</Link>
          <Link to="/billing" className="btn">Plan and billing</Link>
          <a href="/workspace/device" className="btn">Approve a CLI device</a>
          {caps.plan === "OWNER" ? <a href="/hq" className="btn">Owner HQ</a> : null}
        </div>
        <p className="small muted">Profile, devices, plan, allowance and payment requests are stored on the server and controlled there.</p>
      </section>
    </div>
  );
}
