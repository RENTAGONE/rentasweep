import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, appHref, useRouter } from "../../router.tsx";
import { useSession } from "../../state/session.tsx";
import { Banner, Button, ErrorBanner, IconButton, Skeleton } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import type { IconName } from "../../ui/Icon.tsx";
import { BrandMark } from "../../ui/Brand.tsx";
import { ThemeToggle } from "../site/SiteShell.tsx";
import { CommandPalette } from "./CommandPalette.tsx";

interface NavItem { to: string; label: string; short: string; icon: IconName; show: boolean }

function Brand() {
  return (
    <Link to="/overview" className="brand" aria-label="RentaSweep workspace home">
      <BrandMark size={30} />
      <span className="brand-words"><span className="brand-word">RentaSweep</span><span className="brand-by">BY RENTAGONE</span></span>
    </Link>
  );
}

function AccountMenu({ isOwner }: { isOwner: boolean }) {
  const { me, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); (root.current?.querySelector("button") as HTMLElement | null)?.focus(); } };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const [failed, setFailed] = useState(false);
  return (
    <div className="account-menu" ref={root}>
      <button type="button" className="btn btn-ghost" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="user" />
        <span className="truncate account-name">{me?.account?.name || me?.email}</span>
        <Icon name="down" size={16} />
      </button>
      {open ? (
        <div className="menu-pop" role="menu">
          <div className="small muted wrap-any" style={{ padding: "8px 12px" }}>{me?.email}</div>
          <Link to="/account" role="menuitem" onNavigate={() => setOpen(false)}><Icon name="user" />Account</Link>
          <Link to="/billing" role="menuitem" onNavigate={() => setOpen(false)}><Icon name="card" />Billing</Link>
          <Link to="/settings" role="menuitem" onNavigate={() => setOpen(false)}><Icon name="settings" />Settings</Link>
          {isOwner ? <a href="/hq" role="menuitem"><Icon name="shield" />Owner HQ</a> : null}
          <a href="/docs" role="menuitem"><Icon name="book" />Docs</a>
          <button type="button" role="menuitem" onClick={async () => { const ok = await signOut(); setFailed(!ok); }}><Icon name="logout" />Sign out</button>
          {failed ? <div className="field-error" role="alert" style={{ padding: "6px 12px" }}>Sign-out was not confirmed. Try again.</div> : null}
        </div>
      ) : null}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { status, caps, me, readOnly, readOnlyReason, configError, error, refresh } = useSession();
  const { loc, navigate } = useRouter();
  const main = useRef<HTMLElement>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Signed-out visitors go to the sign-in page with a safe, same-origin return path.
  useEffect(() => {
    if (status === "anon") {
      const back = window.location.pathname + window.location.search;
      window.location.replace(`/login?return=${encodeURIComponent(back)}`);
    }
  }, [status]);

  useEffect(() => {
    main.current?.focus({ preventScroll: true });
  }, [loc.path]);

  // Global command palette shortcut: Ctrl+K or Cmd+K.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const items: NavItem[] = [
    { to: "/overview", label: "Overview", short: "Overview", icon: "dashboard", show: true },
    { to: "/discovery", label: "Discovery", short: "Discover", icon: "search", show: caps.webDiscovery },
    { to: "/leads", label: "Leads", short: "Leads", icon: "users", show: true },
    { to: "/audits", label: "Audits", short: "Audits", icon: "scan", show: caps.audits },
    { to: "/proof-cards", label: "Proof Cards", short: "Proofs", icon: "proof", show: caps.proofCards },
    { to: "/tools", label: "Tools", short: "Tools", icon: "tools", show: true },
    { to: "/connections", label: "Connections", short: "Connect", icon: "webhook", show: true },
    // Agency is shown only when the server says branch management is available.
    { to: "/agency", label: "Agency", short: "Agency", icon: "building", show: caps.manageBranches && caps.branchesFeature },
    { to: "/billing", label: "Billing", short: "Billing", icon: "card", show: true },
    { to: "/account", label: "Account", short: "Account", icon: "user", show: true },
    { to: "/settings", label: "Settings", short: "Settings", icon: "settings", show: true },
  ];
  const visible = items.filter((i) => i.show);
  const isOwner = caps.plan === "OWNER" || me?.plan === "OWNER";
  const current = (to: string) => (loc.path === to || loc.path.startsWith(to + "/") ? ("page" as const) : undefined);

  if (status === "loading" || status === "anon") {
    return (
      <div className="app" aria-busy="true">
        <aside className="rail" aria-hidden="true"><Skeleton h={28} w={140} /><Skeleton h={40} /><Skeleton h={40} /><Skeleton h={40} /></aside>
        <div className="main-col"><div className="page"><Skeleton h={32} w={220} /><Skeleton h={120} /><span className="sr-only" role="status">{status === "anon" ? "Redirecting to sign in" : "Loading your workspace"}</span></div></div>
      </div>
    );
  }
  if (status === "error") {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <h1>We could not load your workspace</h1>
          {error ? <ErrorBanner error={error} onRetry={() => void refresh()} /> : <Button onClick={() => void refresh()}>Try again</Button>}
        </div>
      </div>
    );
  }
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="app">
        <aside className="rail">
          <Brand />
          <nav className="nav" aria-label="Workspace">
            {visible.map((i) => (
              <Link key={i.to} to={i.to} ariaCurrent={current(i.to)}><Icon name={i.icon} />{i.label}</Link>
            ))}
          </nav>
          <div className="rail-foot">
            {caps.plan ? <span className="badge" style={{ alignSelf: "flex-start" }}>Plan: {caps.plan}</span> : null}
            {isOwner ? <a className="btn btn-ghost owner-link" href="/hq" style={{ justifyContent: "flex-start" }}><Icon name="shield" />Owner HQ</a> : null}
            <a className="btn btn-ghost" href="/docs" style={{ justifyContent: "flex-start" }}><Icon name="book" />Docs</a>
          </div>
        </aside>
        <div className="main-col">
          <header className="topbar">
            <div className="topbar-left"><span className="menu-btn"><Brand /></span></div>
            <div className="row" style={{ flexWrap: "nowrap", gap: 4 }}>
              <button type="button" className="btn btn-ghost palette-btn" onClick={() => setPaletteOpen(true)} aria-label="Open command palette" aria-keyshortcuts="Control+K Meta+K">
                <Icon name="search" /><span className="palette-btn-text">Search</span><kbd className="kbd">Ctrl K</kbd>
              </button>
              <ThemeToggle />
              <AccountMenu isOwner={isOwner} />
            </div>
          </header>
          {readOnly ? <div style={{ padding: "12px 24px 0" }}><Banner tone="warning" title="Changes are paused">{readOnlyReason} You can still read your data. Actions that change data are turned off here, and the server decides what is allowed.</Banner></div> : null}
          {configError ? <div style={{ padding: "12px 24px 0" }}><Banner tone="warning" title="Settings could not be loaded">Some features are hidden until runtime settings load. <Button onClick={() => void refresh()}>Reload settings</Button></Banner></div> : null}
          <main id="main" ref={main} tabIndex={-1} style={{ outline: "none", display: "flex", flex: 1, minHeight: 0 }}>
            {children}
          </main>
        </div>
      </div>
      <nav className="mobile-nav" aria-label="Workspace" style={{ gridTemplateColumns: `repeat(${Math.max(5, visible.length)}, minmax(64px, 1fr))` }}>
        {visible.map((i) => (
          <Link key={i.to} to={i.to} ariaCurrent={current(i.to)}><Icon name={i.icon} /><span>{i.short}</span></Link>
        ))}
      </nav>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onNavigate={() => { /* navigation handled inside palette */ }} />
    </>
  );
}

export { appHref, IconButton };
