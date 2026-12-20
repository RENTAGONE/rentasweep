import { useCallback, useEffect, useState } from "react";
import { Link, RouterProvider, useRouter } from "../../router.tsx";
import { SITE_BASE } from "../../router.tsx";
import { SessionProvider, useSession } from "../../state/session.tsx";
import { ToastProvider } from "../../state/toast.tsx";
import { getHealth } from "../../api/endpoints.ts";
import { Banner, Button, ErrorBanner } from "../../ui/kit.tsx";
import { SiteShell } from "./SiteShell.tsx";
import { Landing } from "./Landing.tsx";
import { Device, Login, Logout, Signup, Verify } from "./Auth.tsx";
import { CHANGELOG, PRIVACY, TERMS } from "./content.ts";
import type { Block, Part } from "./content.ts";

function Parts({ parts }: { parts: Part[] }) {
  return (
    <>
      {parts.map((p, i) => (typeof p === "string" ? <span key={i}>{p}</span> : <a key={i} href={`mailto:${p.mail}`}>{p.mail}</a>))}
    </>
  );
}

function Legal({ doc }: { doc: { title: string; blocks: Block[] } }) {
  return (
    <div className="pub-main">
      <article className="doc">
        <h1>{doc.title}</h1>
        {doc.blocks.map((b) => (
          <section key={b.h}>
            <h2>{b.h}</h2>
            <p><Parts parts={b.p} /></p>
          </section>
        ))}
      </article>
    </div>
  );
}

function Docs() {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return (
    <div className="pub-main">
      <article className="doc">
        <h1>Docs</h1>
        <p>RentaSweep sweeps run from a command line tool on your own machine and sync to your workspace.</p>
        <h2>Install on macOS, Linux or Termux</h2>
        <p><code>curl -fsSL {origin}/install.sh | sh</code></p>
        <h2>Install on Windows PowerShell</h2>
        <p><code>irm {origin}/install.ps1 | iex</code></p>
        <h2>Pair your device</h2>
        <p>Run <code>rentasweep login</code>, then approve the code on the <Link to="/device">device page</Link>.</p>
        <h2>Run a sweep</h2>
        <p><code>rentasweep sweep --place "Banani" --niche "dentist" --limit 10 --yes</code></p>
        <h2>Check your session</h2>
        <p><code>rentasweep status</code></p>
      </article>
    </div>
  );
}

function Changelog() {
  return (
    <div className="pub-main">
      <article className="doc">
        <h1>Changelog</h1>
        {CHANGELOG.map((e) => (
          <section key={e.title}>
            <h2>{e.title}</h2>
            <p>{e.when}</p>
          </section>
        ))}
      </article>
    </div>
  );
}

function Status() {
  const { config, configError } = useSession();
  const [state, setState] = useState<"idle" | "checking" | "ok" | "down">("idle");
  const [err, setErr] = useState<unknown>(null);
  const [checked, setChecked] = useState("");
  const [version, setVersion] = useState("");
  const check = useCallback(async () => {
    setState("checking");
    setErr(null);
    try {
      const res = await getHealth();
      setVersion(typeof res.version === "string" ? res.version : "");
      setState(res.ok === true ? "ok" : "down");
    } catch (e) {
      setErr(e);
      setState("down");
    } finally {
      setChecked(new Date().toLocaleTimeString());
    }
  }, []);
  useEffect(() => {
    void check();
  }, [check]);
  return (
    <div className="pub-main">
      <article className="doc">
        <h1>System status</h1>
        <p role="status" aria-live="polite">
          {state === "checking" || state === "idle" ? "Checking." : state === "ok" ? "The RentaSweep API responded to the latest check." : "The RentaSweep API did not respond to the latest check."}
        </p>
        {err ? <ErrorBanner error={err} onRetry={() => void check()} /> : null}
        <div className="panel stack-sm">
          <div className="row-between"><span>API health endpoint</span><span className={`badge ${state === "ok" ? "badge-success" : state === "down" ? "badge-critical" : ""}`}>{state === "ok" ? "Responding" : state === "down" ? "Not responding" : "Checking"}</span></div>
          <div className="row-between"><span>Maintenance mode</span><span className="badge">{config ? (config.maintenance_mode ? "On" : "Off") : configError ? "Unavailable" : "Checking"}</span></div>
          {version ? <div className="row-between"><span>Reported version</span><span className="mono small">{version}</span></div> : null}
        </div>
        <p className="small muted">{checked ? `Last checked at ${checked} from your browser.` : ""} This page reports only live checks made from your browser. It has no incident history or uptime figures.</p>
        <div><Button icon="refresh" onClick={() => void check()} loading={state === "checking"}>Run checks</Button></div>
        {config?.update_notice ? <Banner tone="info" title="Notice">{config.update_notice}</Banner> : null}
      </article>
    </div>
  );
}

function Simple({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="pub-main">
      <article className="doc">
        <h1>{title}</h1>
        {children}
      </article>
    </div>
  );
}

function Routes() {
  const { loc } = useRouter();
  switch (loc.path) {
    case "/": return <Landing />;
    case "/login": return <Login />;
    case "/signup": return <Signup />;
    case "/verify": return <Verify />;
    case "/device": return <Device />;
    case "/logout": return <Logout />;
    case "/docs": return <Docs />;
    case "/changelog": return <Changelog />;
    case "/status": return <Status />;
    case "/privacy": return <Legal doc={PRIVACY} />;
    case "/terms": return <Legal doc={TERMS} />;
    case "/offline":
      return <Simple title="You are offline"><p>Reconnect, then reload this page.</p></Simple>;
    case "/500":
      return (
        <Simple title="500: something broke on our side">
          <p>Reload in a moment. If it keeps happening, email <a href="mailto:support@rentasweep.com">support@rentasweep.com</a>.</p>
          <div><Link to="/status" className="btn">Check status</Link></div>
        </Simple>
      );
    default:
      return (
        <Simple title="404: page not found">
          <p>This address does not match any RentaSweep page. Check the link, or go back to the home page.</p>
          <div className="row"><Link to="/" className="btn btn-primary">Home</Link><Link to="/login" className="btn">Log in</Link></div>
        </Simple>
      );
  }
}

function Frame() {
  const { loc } = useRouter();
  // Focus the main region and set the title on navigation so keyboard and screen-reader users land at the new page.
  useEffect(() => {
    const titles: Record<string, string> = { "/": "RentaSweep", "/login": "Log in", "/signup": "Create account", "/verify": "Enter code", "/device": "Approve device", "/logout": "Sign out", "/docs": "Docs", "/changelog": "Changelog", "/status": "Status", "/privacy": "Privacy policy", "/terms": "Terms of service" };
    const t = titles[loc.path] || "Page not found";
    document.title = loc.path === "/" ? "RentaSweep" : `${t} | RentaSweep`;
  }, [loc.path]);
  return (
    <SiteShell minimal={["/login", "/signup", "/verify", "/device", "/logout"].includes(loc.path)}>
      <Routes />
    </SiteShell>
  );
}

export function SiteApp() {
  return (
    <RouterProvider mode="hash" base={SITE_BASE}>
      <SessionProvider>
        <ToastProvider>
          <Frame />
        </ToastProvider>
      </SessionProvider>
    </RouterProvider>
  );
}
