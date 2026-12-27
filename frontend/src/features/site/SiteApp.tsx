import { useCallback, useEffect, useState } from "react";
import { Link, RouterProvider, useRouter } from "../../router.tsx";
import { SITE_BASE } from "../../router.tsx";
import { SessionProvider, useSession } from "../../state/session.tsx";
import { ToastProvider } from "../../state/toast.tsx";
import { getHealth } from "../../api/endpoints.ts";
import { CliPage } from "./Cli.tsx";
import { Banner, Button, ErrorBanner } from "../../ui/kit.tsx";
import { SiteShell } from "./SiteShell.tsx";
import { Landing } from "./Landing.tsx";
import { HowItWorks, Pricing, Product } from "./Pages.tsx";
import { Device, Login, Logout, Signup, Verify } from "./Auth.tsx";
import { CHANGELOG, COOKIES, PRIVACY, REFUND, TERMS } from "./content.ts";
import type { Block, Part } from "./content.ts";

function Parts({ parts, support }: { parts: Part[]; support: string }) {
  return (
    <>
      {parts.map((p, i) => {
        if (typeof p === "string") return <span key={i}>{p}</span>;
        const address = p.mail === "support@rentasweep.com" ? support : p.mail;
        return <a key={i} href={`mailto:${address}`}>{address}</a>;
      })}
    </>
  );
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function Legal({ doc }: { doc: { title: string; blocks: Block[] } }) {
  const { config } = useSession();
  const support = config?.support_email || "support@rentasweep.com";
  return (
    <div className="pub-main">
      <header className="legal-hero">
        <span className="eyebrow">Legal</span>
        <h1>{doc.title}</h1>
        <p className="lede">Plain-language {doc.title.toLowerCase()} for RentaSweep, operated by RENTAGONE. Questions go to <a href={`mailto:${support}`}>{support}</a>.</p>
      </header>
      <div className="doc-layout">
        <article className="doc prose">
          {doc.blocks.map((b) => (
            <section key={b.h} id={slug(b.h)}>
              <h2>{b.h}</h2>
              <p><Parts parts={b.p} support={support} /></p>
            </section>
          ))}
        </article>
        <aside className="doc-toc" aria-label="On this page">
          <span className="eyebrow">On this page</span>
          <nav>
            {doc.blocks.map((b) => <a key={b.h} href={`#${slug(b.h)}`}>{b.h}</a>)}
          </nav>
          <div className="doc-help">
            <strong>Need help?</strong>
            <span className="small secondary">Email <a href={`mailto:${support}`}>{support}</a>. We reply to account, payment and privacy requests.</span>
          </div>
        </aside>
      </div>
    </div>
  );
}

const DOCS_TOC: [string, string][] = [
  ["install-on-macos-linux-or-termux", "Install on macOS, Linux or Termux"],
  ["install-on-windows-powershell", "Install on Windows PowerShell"],
  ["pair-your-device", "Pair your device"],
  ["run-a-sweep", "Run a sweep"],
  ["send-leads-to-your-workspace", "Send leads to your workspace"],
  ["check-your-session-and-leads", "Check your session and leads"],
  ["export", "Export"],
  ["do-not-contact", "Do Not Contact"],
  ["update", "Update"],
  ["troubleshooting", "Troubleshooting"],
];

function Docs() {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return (
    <div className="pub-main">
      <header className="legal-hero">
        <span className="eyebrow">Documentation</span>
        <h1>Docs</h1>
        <p className="lede">Set up the RentaSweep command line tool, pair your device, run sweeps and sync leads to your workspace.</p>
      </header>
      <div className="doc-layout">
        <article className="doc prose">
        <p>RentaSweep sweeps run from a command line tool on your own machine and sync to your workspace. The tool needs Python 3.9 or newer. The installer uses an isolated virtual environment and does not need administrator rights.</p>
        <h2 id="install-on-macos-linux-or-termux">Install on macOS, Linux or Termux</h2>
        <p><code>curl -fsSL {origin}/install.sh | sh</code></p>
        <p>On Android Termux, install Python first with <code>pkg install python</code>, then run the same command. The installer adds <code>rentasweep</code> and <code>rentagone</code> to <code>~/.local/bin</code>.</p>
        <h2 id="install-on-windows-powershell">Install on Windows PowerShell</h2>
        <p><code>irm {origin}/install.ps1 | iex</code></p>
        <p>Install Python 3.9 or newer first. The installer creates <code>%LOCALAPPDATA%\RentaSweep</code> and adds <code>rentasweep</code> and <code>rentagone</code> commands to your user PATH.</p>
        <h2 id="pair-your-device">Pair your device</h2>
        <p>Run <code>rentasweep login</code>. Open the approval link it prints, or use the <Link to="/device">device page</Link>, and enter the code from your terminal.</p>
        <p>Signing API calls also needs the HMAC secret that came with your account. Pass it with <code>--hmac-secret</code>, set <code>RENTASWEEP_HMAC_SECRET</code>, or enter it when the tool asks.</p>
        <h2 id="run-a-sweep">Run a sweep</h2>
        <p><code>rentasweep sweep --place "Banani" --niche "dentist" --limit 10 --free --yes</code></p>
        <p>Use <code>--country</code> and <code>--zone</code> with a pack from your session, or <code>--place</code> with coordinates such as <code>"23.79,90.40"</code>. Without <code>--serp-key</code>, the tool uses Free Mode.</p>
        <h2 id="send-leads-to-your-workspace">Send leads to your workspace</h2>
        <p><code>rentasweep sync</code></p>
        <p>Queued leads are sent in batches of up to 100. The command exits with an error if the server rejects the batch.</p>
        <h2 id="check-your-session-and-leads">Check your session and leads</h2>
        <p><code>rentasweep status</code> shows your plan and allowance. <code>rentasweep leads --limit 20</code> lists synced leads. <code>rentasweep --doctor</code> checks the API, secret, account and export folder.</p>
        <h2 id="export">Export</h2>
        <p><code>rentasweep export --format xlsx</code> writes a spreadsheet to the current folder. CSV and JSON are also supported with <code>--format csv</code> or <code>--format json</code>.</p>
        <h2 id="do-not-contact">Do Not Contact</h2>
        <p><code>rentasweep dnc list</code> shows entries. <code>rentasweep dnc add --domain example.com</code> adds one. Entries added in the workspace can be removed on the Tools page.</p>
        <h2 id="update">Update</h2>
        <p>Run the install command again. It replaces the program in <code>~/.rentasweep</code>. Your account file and settings stay where you run the tool, so an update does not erase them.</p>
        <h2 id="troubleshooting">Troubleshooting</h2>
        <p>If a signed request fails, check that the HMAC secret matches the one given with your account and that your clock is correct. If pairing fails, run <code>rentasweep logout</code> and pair again. For account help, use the support email shown on the legal pages.</p>
        </article>
        <aside className="doc-toc" aria-label="On this page">
          <span className="eyebrow">On this page</span>
          <nav>
            {DOCS_TOC.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
          </nav>
        </aside>
      </div>
    </div>
  );
}

function Changelog() {
  return (
    <div className="pub-main">
      <header className="legal-hero">
        <span className="eyebrow">Releases</span>
        <h1>Changelog</h1>
        <p className="lede">Shipped changes to RentaSweep. Only real releases are listed.</p>
      </header>
      <article className="doc prose changelog">
        {CHANGELOG.map((e) => (
          <section key={e.title}>
            <span className="small muted">{e.when}</span>
            <h2>{e.title}</h2>
            <p>{e.body}</p>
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
        <p role="status" aria-live="polite" className="lede">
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
  const { config } = useSession();
  const support = config?.support_email || "support@rentasweep.com";
  // Changing the address to a public page always shows that public page, even
  // when signed in. No forced redirect back into the workspace.
  switch (loc.path) {
    case "/": return <Landing />;
    case "/cli": return <CliPage />;
    case "/product": return <Product />;
    case "/how-it-works": return <HowItWorks />;
    case "/pricing": return <Pricing />;
    case "/login": return <Login />;
    case "/signup": return <Signup />;
    case "/verify": return <Verify />;
    case "/device": return <Device />;
    case "/workspace/device": return <Device />;
    case "/logout": return <Logout />;
    case "/docs": return <Docs />;
    case "/changelog": return <Changelog />;
    case "/status": return <Status />;
    case "/privacy": return <Legal doc={PRIVACY} />;
    case "/terms": return <Legal doc={TERMS} />;
    case "/refund": return <Legal doc={REFUND} />;
    case "/cookies": return <Legal doc={COOKIES} />;
    case "/offline":
      return <Simple title="You are offline"><p>Reconnect, then reload this page.</p></Simple>;
    case "/500":
      return (
        <Simple title="500: something broke on our side">
          <p>Reload in a moment. If it keeps happening, email <a href={`mailto:${support}`}>{support}</a>.</p>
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
    const titles: Record<string, string> = { "/cli": "Command line", "/": "RentaSweep", "/product": "Product", "/how-it-works": "How it works", "/pricing": "Pricing", "/login": "Log in", "/signup": "Create account", "/verify": "Enter code", "/device": "Approve device", "/workspace/device": "Approve device", "/logout": "Sign out", "/docs": "Docs", "/changelog": "Changelog", "/status": "Status", "/privacy": "Privacy policy", "/terms": "Terms of service", "/refund": "Refund policy", "/cookies": "Cookie policy" };
    const t = titles[loc.path] || "Page not found";
    document.title = loc.path === "/" ? "RentaSweep | Website audit and lead workspace" : `${t} | RentaSweep`;
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = window.location.origin + (loc.path === "/" ? "/" : loc.path);
  }, [loc.path]);
  return (
    <SiteShell minimal={["/login", "/signup", "/verify", "/device", "/logout"].includes(loc.path)}>
      <Routes />
    </SiteShell>
  );
}

export function SiteApp() {
  return (
    <RouterProvider base={SITE_BASE}>
      <SessionProvider>
        <ToastProvider>
          <Frame />
        </ToastProvider>
      </SessionProvider>
    </RouterProvider>
  );
}
