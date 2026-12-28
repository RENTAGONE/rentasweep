import { useCallback, useEffect, useState } from "react";
import { Link, RouterProvider, useRouter } from "../../router.tsx";
import { SITE_BASE } from "../../router.tsx";
import { SessionProvider, useSession } from "../../state/session.tsx";
import { ToastProvider } from "../../state/toast.tsx";
import { getHealth } from "../../api/endpoints.ts";
import { CliPage } from "./Cli.tsx";
import { Banner, Button, ErrorBanner } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import type { IconName } from "../../ui/Icon.tsx";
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

function ErrorScreen({ code, icon, title, children, actions, support }: { code: string; icon: IconName; title: string; children: React.ReactNode; actions: React.ReactNode; support?: string }) {
  return (
    <div className="pub-main err-wrap">
      <section className="err-page" role="alert" aria-labelledby="err-title">
        <div className="err-art" aria-hidden="true"><Icon name={icon} /></div>
        <span className="err-eyebrow">{code}</span>
        <h1 id="err-title">{title}</h1>
        <p className="lede">{children}</p>
        <div className="err-actions">{actions}</div>
        <nav className="err-links" aria-label="Helpful pages">
          <Link to="/">Home</Link>
          <Link to="/status">System status</Link>
          <Link to="/docs">Docs</Link>
          <Link to="/pricing">Pricing</Link>
          {support ? <a href={`mailto:${support}`}>{support}</a> : null}
        </nav>
      </section>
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
      return (
        <ErrorScreen
          code="No connection"
          icon="globe"
          title="You are offline"
          actions={<Button variant="primary" icon="refresh" onClick={() => window.location.reload()}>Try again</Button>}
          support={support}
        >
          Your device has no network right now. Reconnect, then reload this page. Pages you opened before may still work.
        </ErrorScreen>
      );
    case "/500":
      return (
        <ErrorScreen
          code="Server error"
          icon="warn"
          title="Something broke on our side"
          actions={<><Button variant="primary" icon="refresh" onClick={() => window.location.reload()}>Reload this page</Button><Link to="/status" className="btn">Check status</Link></>}
          support={support}
        >
          This page could not load. Reload in a moment. If it keeps happening, email {support}.
        </ErrorScreen>
      );
    default:
      return (
        <ErrorScreen
          code="404: not found"
          icon="search"
          title="This page does not exist"
          actions={<><Link to="/" className="btn btn-primary">Go to home</Link><Link to="/login" className="btn">Log in</Link></>}
          support={support}
        >
          This address does not match any RentaSweep page. Check the link, or start again from the home page.
        </ErrorScreen>
      );
  }
}

interface PageMeta { title: string; description: string; noindex?: boolean }

// Keep client navigation in step with the head the Worker writes for each path.
const PAGE_META: Record<string, PageMeta> = {
  "/": { title: "Website audit and lead workspace", description: "Audit a business website, score its conversion friction, and prepare outreach backed by findings you can show. Free to start." },
  "/product": { title: "Product", description: "Discover businesses, audit their public websites, explain conversion friction and keep every lead and follow-up in one workspace." },
  "/how-it-works": { title: "How it works", description: "See how RentaSweep runs discovery, audits public websites, scores conversion friction and turns findings into Proof Cards." },
  "/pricing": { title: "Pricing", description: "Free, Pro and Agency plans with live lead allowances, feature lists and monthly capacity. Paid plans start after payment review." },
  "/cli": { title: "Command line", description: "Install the RentaSweep command line tool, pair your device and run multi-lead sweeps that sync to your workspace." },
  "/docs": { title: "Docs", description: "Set up the RentaSweep command line tool, pair a device, run sweeps, sync leads and export results." },
  "/changelog": { title: "Changelog", description: "Shipped changes to RentaSweep, including Owner HQ, CLI pairing, manual payments and Proof Cards." },
  "/status": { title: "Status", description: "Live checks of the RentaSweep API health, maintenance mode and reported version from your browser." },
  "/privacy": { title: "Privacy policy", description: "What RentaSweep stores, why it stores it and the choices you have over account and lead data." },
  "/terms": { title: "Terms of service", description: "The terms that apply when you use RentaSweep for website audits, lead discovery and outreach tracking." },
  "/refund": { title: "Refund policy", description: "How to ask for a refund on a RentaSweep paid plan and how approved refunds are processed." },
  "/cookies": { title: "Cookie policy", description: "The cookies and local storage RentaSweep uses for sign-in, security and preferences." },
  "/login": { title: "Log in", description: "Log in to your RentaSweep workspace.", noindex: true },
  "/signup": { title: "Create account", description: "Create a free RentaSweep account and run your first website discovery.", noindex: true },
  "/verify": { title: "Enter code", description: "Enter your one-time code to finish signing in to RentaSweep.", noindex: true },
  "/device": { title: "Approve device", description: "Approve a command line device for your RentaSweep account.", noindex: true },
  "/workspace/device": { title: "Approve device", description: "Approve a command line device for your RentaSweep account.", noindex: true },
  "/logout": { title: "Sign out", description: "Sign out of RentaSweep.", noindex: true },
  "/offline": { title: "You are offline", description: "Reconnect to use RentaSweep.", noindex: true },
  "/500": { title: "500: something broke on our side", description: "A server error stopped this RentaSweep page from loading.", noindex: true },
};

function setHeadTag(selector: string, attrs: Record<string, string>): void {
  let el = document.head.querySelector<HTMLMetaElement | HTMLLinkElement>(selector);
  if (!el) {
    el = document.createElement(selector.startsWith("link") ? "link" : "meta");
    document.head.appendChild(el);
  }
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
}

function Frame() {
  const { loc } = useRouter();
  // Focus the main region and set the title and share tags on navigation so keyboard, screen-reader and link-preview users land at the new page.
  useEffect(() => {
    const meta = PAGE_META[loc.path];
    const t = meta ? meta.title : "Page not found";
    document.title = loc.path === "/" ? "RentaSweep | Website audit and lead workspace" : `${t} | RentaSweep`;
    const url = window.location.origin + (loc.path === "/" ? "/" : loc.path);
    const image = window.location.origin + "/og-card.png";
    const desc = meta ? meta.description : "This address does not match any RentaSweep page.";
    const fullTitle = document.title;
    setHeadTag('link[rel="canonical"]', { rel: "canonical", href: url });
    setHeadTag('meta[name="description"]', { name: "description", content: desc });
    setHeadTag('meta[name="robots"]', { name: "robots", content: meta && !meta.noindex ? "index,follow" : "noindex,nofollow" });
    setHeadTag('meta[property="og:title"]', { property: "og:title", content: fullTitle });
    setHeadTag('meta[property="og:description"]', { property: "og:description", content: desc });
    setHeadTag('meta[property="og:url"]', { property: "og:url", content: url });
    setHeadTag('meta[property="og:image"]', { property: "og:image", content: image });
    setHeadTag('meta[property="og:type"]', { property: "og:type", content: "website" });
    setHeadTag('meta[name="twitter:card"]', { name: "twitter:card", content: "summary_large_image" });
    setHeadTag('meta[name="twitter:title"]', { name: "twitter:title", content: fullTitle });
    setHeadTag('meta[name="twitter:description"]', { name: "twitter:description", content: desc });
    setHeadTag('meta[name="twitter:image"]', { name: "twitter:image", content: image });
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
