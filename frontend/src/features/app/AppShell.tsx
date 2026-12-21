import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, appHref, useRouter } from "../../router.tsx";
import { useSession } from "../../state/session.tsx";
import { Banner, Button, ErrorBanner, IconButton, Skeleton } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import type { IconName } from "../../ui/Icon.tsx";
import { ThemeToggle } from "../site/SiteShell.tsx";

interface NavItem { to: string; label: string; icon: IconName; show: boolean }

function Brand() {
  return (
    <Link to="/overview" className="brand">
      <span className="brand-mark" aria-hidden="true">R</span>
      <span>RentaSweep</span>
    </Link>
  );
}

function AccountMenu() {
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
          <Link to="/account" role="menuitem" onNavigate={() => setOpen(false)}><Icon name="settings" />Account</Link>
          <button type="button" role="menuitem" onClick={async () => { const ok = await signOut(); setFailed(!ok); }}><Icon name="logout" />Sign out</button>
          {failed ? <div className="field-error" role="alert" style={{ padding: "6px 12px" }}>Sign-out was not confirmed. Try again.</div> : null}
        </div>
      ) : null}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { status, caps, me, readOnly, readOnlyReason, configError, error, refresh } = useSession();
  const { loc } = useRouter();
  const main = useRef<HTMLElement>(null);

  // Signed-out visitors go to the new sign-in page with a safe, same-origin return path.
  useEffect(() => {
    if (status === "anon") {
      const back = window.location.pathname + window.location.search;
      window.location.replace(`/login?return=${encodeURIComponent(back)}`);
    }
  }, [status]);

  useEffect(() => {
    main.current?.focus({ preventScroll: true });
  }, [loc.path]);

  const items: NavItem[] = [
    { to: "/overview", label: "Overview", icon: "dashboard", show: true },
    { to: "/discovery", label: "Discovery", icon: "search", show: true },
    { to: "/leads", label: "Leads", icon: "users", show: true },
    { to: "/tools", label: "Tools", icon: "tools", show: true },
    { to: "/connections", label: "Connections", icon: "webhook", show: true },
    // Agency is shown only when the server says branch management is available.
    { to: "/agency", label: "Agency", icon: "building", show: caps.manageBranches },
    { to: "/account", label: "Account", icon: "user", show: true },
  ];
  const visible = items.filter((i) => i.show);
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
            <a className="btn btn-ghost" href="/docs" style={{ justifyContent: "flex-start" }}><Icon name="book" />Docs</a>
          </div>
        </aside>
        <div className="main-col">
          <header className="topbar">
            <div className="topbar-left"><span className="menu-btn"><Brand /></span></div>
            <div className="row" style={{ flexWrap: "nowrap", gap: 4 }}>
              <ThemeToggle />
              <AccountMenu />
            </div>
          </header>
          {readOnly ? <div style={{ padding: "12px 24px 0" }}><Banner tone="warning" title="Changes are paused">{readOnlyReason} You can still read your data. Actions that change data are turned off here, and the server decides what is allowed.</Banner></div> : null}
          {configError ? <div style={{ padding: "12px 24px 0" }}><Banner tone="warning" title="Settings could not be loaded">Some features are hidden until runtime settings load. <Button onClick={() => void refresh()}>Reload settings</Button></Banner></div> : null}
          <main id="main" ref={main} tabIndex={-1} style={{ outline: "none", display: "flex", flex: 1, minHeight: 0 }}>
            {children}
          </main>
        </div>
      </div>
      <nav className="mobile-nav" aria-label="Workspace" style={{ gridTemplateColumns: `repeat(${visible.length}, 1fr)` }}>
        {visible.map((i) => (
          <Link key={i.to} to={i.to} ariaCurrent={current(i.to)}><Icon name={i.icon} />{i.label}</Link>
        ))}
      </nav>
    </>
  );
}

export { appHref, IconButton };
