import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "../../router.tsx";
import { devicePairStatus, startDevicePairing } from "../../api/endpoints.ts";
import type { DeviceStartResponse } from "../../api/types.ts";
import { useSession } from "../../state/session.tsx";
import { Button, CopyButton, ErrorBanner } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";

type Platform = "windows" | "termux" | "unix";

function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "unix";
  const ua = String(navigator.userAgent || "");
  if (/Windows/i.test(ua)) return "windows";
  if (/Android|Termux/i.test(ua)) return "termux";
  return "unix";
}

function InstallBlock() {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://rentasweep.app";
  const [platform, setPlatform] = useState<Platform>(() => detectPlatform());
  const unix = `curl -fsSL ${origin}/install.sh | sh`;
  const termux = `pkg install python\ncurl -fsSL ${origin}/install.sh | sh`;
  const win = `irm ${origin}/install.ps1 | iex`;
  const downloadHref = platform === "windows" ? "/install.ps1" : "/install.sh";
  const downloadName = platform === "windows" ? "install.ps1" : "install.sh";
  return (
    <section className="panel stack" aria-labelledby="cli-install-h">
      <div>
        <h2 id="cli-install-h">1. Install the command line tool</h2>
        <p className="secondary small">The installer uses an isolated Python environment. It does not need administrator rights. Python 3.9 or newer is required; on Termux run <code>pkg install python</code> first.</p>
      </div>
      <div className="row" role="group" aria-label="Choose your platform">
        <Button variant={platform === "unix" ? "primary" : undefined} onClick={() => setPlatform("unix")}>macOS / Linux</Button>
        <Button variant={platform === "termux" ? "primary" : undefined} onClick={() => setPlatform("termux")}>Android Termux</Button>
        <Button variant={platform === "windows" ? "primary" : undefined} onClick={() => setPlatform("windows")}>Windows</Button>
      </div>
      {platform === "windows" ? (
        <div className="stack-sm">
          <span className="small muted">Windows PowerShell</span>
          <div className="row"><code className="wrap-any">{win}</code><CopyButton text={win} label="Copy command" /></div>
        </div>
      ) : (
        <div className="stack-sm">
          <span className="small muted">{platform === "termux" ? "Android Termux" : "macOS, Linux or Termux"}</span>
          <div className="row"><code className="wrap-any">{platform === "termux" ? "pkg install python" : unix}</code><CopyButton text={platform === "termux" ? "pkg install python" : unix} label="Copy command" /></div>
          {platform === "termux" ? <div className="row"><code className="wrap-any">{unix}</code><CopyButton text={unix} label="Copy install command" /></div> : null}
        </div>
      )}
      <div className="row">
        <a className="btn btn-primary" href={downloadHref} download={downloadName}><Icon name="download" />Download {downloadName}</a>
        <a className="btn" href={platform === "windows" ? "/install.sh" : "/install.ps1"} download={platform === "windows" ? "install.sh" : "install.ps1"}>{platform === "windows" ? "Download install.sh" : "Download install.ps1"}</a>
      </div>
      <p className="small muted">The installer adds <code>rentasweep</code> and <code>rentagone</code> to your user path. Run the install command again to update; your account file stays in place.</p>
    </section>
  );
}

function PairBlock() {
  const { status } = useSession();
  const [pair, setPair] = useState<DeviceStartResponse | null>(null);
  const [pairState, setPairState] = useState<"idle" | "waiting" | "claimed" | "paired" | "expired">("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const timer = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  }, []);
  useEffect(() => stop, [stop]);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await startDevicePairing();
      if (!res.ok || !res.user_code) throw new Error("The server did not return a pairing code.");
      setPair(res);
      setPairState("waiting");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  // Poll the server for the real state of this browser-started code.
  useEffect(() => {
    if (!pair?.user_code || pairState === "paired" || pairState === "expired") {
      stop();
      return undefined;
    }
    const code = pair.user_code;
    timer.current = window.setInterval(() => {
      void devicePairStatus(code)
        .then((res) => {
          if (res.paired || res.status === "paired") { setPairState("paired"); stop(); }
          else if (res.status === "claimed") setPairState("claimed");
          else if (res.status === "expired") { setPairState("expired"); stop(); }
        })
        .catch(() => { /* keep polling; the next tick retries */ });
    }, 2500);
    return stop;
  }, [pair?.user_code, pairState, stop]);

  const command = pair?.user_code ? `rentasweep pair ${pair.user_code}` : "";
  const message =
    pairState === "waiting" ? "Code ready. Run the command in your terminal. This page updates by itself when the terminal picks it up." :
    pairState === "claimed" ? "Your terminal picked up the code and is finishing sign-in." :
    pairState === "paired" ? "Paired. The terminal is signed in to this account." :
    pairState === "expired" ? "That code expired. Create a new code." : "";

  return (
    <section className="panel stack" aria-labelledby="cli-pair-h">
      <div>
        <h2 id="cli-pair-h">2. Pair your device</h2>
        <p className="secondary small">There are two ways to pair. The code is random each time and expires after 15 minutes.</p>
      </div>
      <div className="stack-sm">
        <strong>Website → terminal</strong>
        {status !== "authed" ? (
          <>
            <p className="secondary small">Sign in to create a one-time code on this page, then type it in your terminal with <code>rentasweep pair CODE</code>.</p>
            <div><Link to="/login?return=%2Fcli" className="btn btn-primary">Log in to create a code</Link></div>
          </>
        ) : (
          <>
            <p className="secondary small">Create a code here, then run the command it shows in your terminal. Nothing needs to be typed on the website.</p>
            <div className="row">
              <Button variant="primary" icon="device" loading={busy} onClick={() => void create()}>{pair ? "Create a new code" : "Create pairing code"}</Button>
            </div>
            {error ? <ErrorBanner error={error} /> : null}
            {pair?.user_code ? (
              <div className="card stack-sm" role="status" aria-live="polite">
                <div className="row-between">
                  <span className="small muted">One-time code</span>
                  <span className={`badge ${pairState === "paired" ? "badge-success" : pairState === "expired" ? "badge-critical" : "badge-amber"}`}>{pairState}</span>
                </div>
                <strong className="mono" style={{ fontSize: "1.8rem", letterSpacing: "0.08em" }}>{pair.user_code}</strong>
                {pairState !== "paired" && pairState !== "expired" ? (
                  <>
                    <div className="row"><code className="wrap-any">{command}</code><CopyButton text={command} label="Copy command" /></div>
                    <p className="small muted">Default server: <code>https://rentasweep.re-edge.workers.dev</code>. Older CLI versions may need <code>--api https://rentasweep.re-edge.workers.dev</code>.</p>
                  </>
                ) : null}
                <p className="small secondary wrap-any">{message}</p>
                {pair.expires_at && pairState !== "paired" ? <p className="small muted">Expires at {new Date(pair.expires_at).toLocaleTimeString()}.</p> : null}
              </div>
            ) : null}
          </>
        )}
      </div>
      <hr className="divider" />
      <div className="stack-sm">
        <strong>Terminal → website</strong>
        <p className="secondary small">Run <code>rentasweep login</code> in your terminal. It prints a random <code>RS-XXXX</code> code and a link. Open the <Link to="/device">device approval page</Link> and enter that code, or open the link it prints.</p>
        <div><Link to="/device" className="btn">Open device approval page</Link></div>
      </div>
    </section>
  );
}

const STEPS: [string, string][] = [
  ["Open the numbered menu", "Run rentasweep with no command to get a short menu: 1 Guided scan, 2 Sync queued leads, 3 Account status, 4 Pair again, 5 Quit. Flags below are optional shortcuts for the same actions."],
  ["Choose the search provider", "After login the tool shows which server API providers are configured, then asks you to choose API search or free search. Pick free and nothing extra is needed. Pick API and add your Serper or SerpApi key when asked."],
  ["Run a sweep", "rentasweep sweep --country MA --niche \"dentist\" --limit 10 --mode auto --yes"],
  ["Send a plan from the website", "On Discovery, select countries, locations and niches, then choose Send to CLI. In the terminal run the command below. Both sides work on the same server job."],
  ["Sync to your workspace", "rentasweep sync sends saved leads in batches up to 100."],
];

function AfterLoginBlock() {
  return (
    <section className="panel stack" aria-labelledby="cli-start-h">
      <div>
        <h2 id="cli-start-h">3. Choose API or free, then run</h2>
        <p className="secondary small">The terminal shows live provider status from the server before you choose how to search.</p>
      </div>
      <ol className="plain-list stack-sm">
        {STEPS.map(([title, body]) => (
          <li key={title}><strong>{title}</strong><div className="small secondary">{body}</div></li>
        ))}
      </ol>
      <div className="stack-sm">
        <span className="small muted">Run a plan sent from the website</span>
        <div className="row"><code className="wrap-any">rentasweep handoff run</code><CopyButton text="rentasweep handoff run" label="Copy command" /></div>
      </div>
      <p className="small muted">Pairing saves the device receipt and its own signing secret in a private account file. Every signed request uses them automatically. Read the <Link to="/docs">setup guide</Link> for every command.</p>
    </section>
  );
}

export function CliPage() {
  return (
    <div className="pub-main">
      <header className="pub-hero">
        <span className="eyebrow">Command line</span>
        <h1>Install, pair and run RentaSweep from your terminal.</h1>
        <p className="lede">One command installs the tool. A random one-time code pairs it with your account in either direction. The tool shows which server providers are ready, then lets you choose API search or free search.</p>
      </header>
      <div className="pub-section stack">
        <InstallBlock />
        <PairBlock />
        <AfterLoginBlock />
      </div>
    </div>
  );
}
