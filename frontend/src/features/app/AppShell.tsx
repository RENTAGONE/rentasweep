import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, appHref, useRouter } from "../../router.tsx";
import { useSession } from "../../state/session.tsx";
import { Banner, Button, ErrorBanner, IconButton, Skeleton } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import type { IconName } from "../../ui/Icon.tsx";
import { BrandLockup, BrandMark } from "../../ui/Brand.tsx";
import { ThemeToggle } from "../site/SiteShell.tsx";
import { CommandPalette } from "./CommandPalette.tsx";
import { quotaView } from "../../lib/format.ts";

interface NavItem { to: string; label: string; short: string; icon: IconName; show: boolean; group: "work" | "manage" }

function Brand() {
  return (
    <Link to="/overview" className="brand" aria-label="RentaSweep workspace home">
      <BrandLockup compact />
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
  const name = me?.account?.name || me?.email || "";
  const initial = (name.trim()[0] || "R").toUpperCase();
  return (
    <div className="account-menu" ref={root}>
      <button type="button" className="btn btn-ghost account-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="account-avatar" aria-hidden="true">{initial}</span>
        <span className="truncate account-name">{name}</span>
        <Icon name="down" size={16} />
      </button>
      {open ? (
        <div className="menu-pop" role="menu">
          <div className="menu-head"><span className="account-avatar" aria-hidden="true">{initial}</span><span className="small muted wrap-any">{me?.email}</span></div>
          <Link to="/account" role="menuitem" onNavigate={() => setOpen(false)}><Icon name="user" />Account</Link>
          <Link to="/billing" role="menuitem" onNavigate={() => setOpen(false)}><Icon name="card" />Billing</Link>
          <Link to="/settings" role="menuitem" onNavigate={() => setOpen(false)}><Icon name="settings" />Settings</Link>
          {isOwner ? <a href="/hq" role="menuitem"><Icon name="shield" />Owner HQ</a> : null}
          <a href="/docs" role="menuitem"><Icon name="book" />Docs</a>
          <div className="menu-sep" role="separator" />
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
  const [moreOpen, setMoreOpen] = useState(false);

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
    { to: "/overview", label: "Overview", short: "Overview", icon: "dashboard", show: true, group: "work" },
    { to: "/discovery", label: "Discovery", short: "Discover", icon: "search", show: caps.webDiscovery, group: "work" },
    { to: "/leads", label: "Leads", short: "Leads", icon: "users", show: true, group: "work" },
    { to: "/audits", label: "Audits", short: "Audits", icon: "scan", show: caps.audits, group: "work" },
    { to: "/proof-cards", label: "Proof Cards", short: "Proofs", icon: "proof", show: caps.proofCards, group: "work" },
    { to: "/tools", label: "Tools", short: "Tools", icon: "tools", show: true, group: "manage" },
    { to: "/connections", label: "Connections", short: "Connect", icon: "webhook", show: true, group: "manage" },
    // Agency is shown only when the server says branch management is available.
    { to: "/agency", label: "Agency", short: "Agency", icon: "building", show: caps.manageBranches && caps.branchesFeature, group: "manage" },
    { to: "/billing", label: "Billing", short: "Billing", icon: "card", show: true, group: "manage" },
    { to: "/account", label: "Account", short: "Account", icon: "user", show: true, group: "manage" },
    { to: "/settings", label: "Settings", short: "Settings", icon: "settings", show: true, group: "manage" },
  ];
  const visible = items.filter((i) => i.show);
  const primary = visible.filter((i) => i.group === "work");
  const manage = visible.filter((i) => i.group === "manage");
  const activeItem = visible.find((i) => loc.path === i.to || loc.path.startsWith(i.to + "/"));
  const isOwner = caps.plan === "OWNER" || me?.plan === "OWNER";
  const current = (to: string) => (loc.path === to || loc.path.startsWith(to + "/") ? ("page" as const) : undefined);
  const quota = quotaView(me?.quota_used, me?.quota_limit);

  if (status === "loading" || status === "anon") {
    return (
      <div className="app" aria-busy="true">
        <aside className="rail" aria-hidden="true"><Skeleton h={32} w={150} /><Skeleton h={40} /><Skeleton h={40} /><Skeleton h={40} /></aside>
        <div className="main-col"><div className="page"><Skeleton h={32} w={220} /><Skeleton h={140} /><span className="sr-only" role="status">{status === "anon" ? "Redirecting to sign in" : "Loading your workspace"}</span></div></div>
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
          <div className="rail-brand"><Brand /></div>
          <nav className="nav" aria-label="Workspace">
            <span className="rail-nav-section">Workspace</span>
            {primary.map((i) => (
              <Link key={i.to} to={i.to} ariaCurrent={current(i.to)}><Icon name={i.icon} />{i.label}</Link>
            ))}
            <span className="rail-nav-section">Manage</span>
            {manage.map((i) => (
              <Link key={i.to} to={i.to} ariaCurrent={current(i.to)}><Icon name={i.icon} />{i.label}</Link>
            ))}
          </nav>
          <div className="rail-foot">
            {caps.plan ? (
              <div className="rail-plan">
                <div className="rail-plan-top">
                  <span className="small muted">Current plan</span>
                  <span className="badge badge-rose">{caps.plan}</span>
                </div>
                {quota.state === "known" && quota.ratio !== null ? (
                  <div className="stack-sm">
                    <div className="bar" role="progressbar" aria-label="Allowance used" aria-valuemin={0} aria-valuemax={quota.limit ?? 0} aria-valuenow={quota.used ?? 0}><span style={{ width: `${Math.round(quota.ratio * 100)}%` }} /></div>
                    <span className="small muted num">{quota.text}</span>
                  </div>
                ) : (
                  <span className="small secondary num">{quota.text}</span>
                )}
                <Link to="/billing" className="rail-plan-link">View plans <Icon name="right" size={16} /></Link>
              </div>
            ) : null}
            <div className="rail-links">
              {isOwner ? <a className="rail-link" href="/hq"><Icon name="shield" size={16} />Owner HQ</a> : null}
              <a className="rail-link" href="/docs"><Icon name="book" size={16} />Docs</a>
            </div>
          </div>
        </aside>
        <div className="main-col">
          <header className="topbar">
            <div className="topbar-left">
              <span className="menu-btn"><Brand /></span>
              <div className="topbar-title">
                <span className="topbar-crumb">Workspace</span>
                <span className="topbar-page">{activeItem ? activeItem.label : "Overview"}</span>
              </div>
            </div>
            <div className="row topbar-actions">
              <button type="button" className="btn search-pill" onClick={() => setPaletteOpen(true)} aria-label="Open command palette" aria-keyshortcuts="Control+K Meta+K">
                <Icon name="search" size={16} /><span className="palette-btn-text">Search or jump to</span><kbd className="kbd">Ctrl K</kbd>
              </button>
              <ThemeToggle />
              <AccountMenu isOwner={isOwner} />
            </div>
          </header>
          {readOnly ? <div className="shell-note"><Banner tone="warning" title="Changes are paused">{readOnlyReason} You can still read your data. Actions that change data are turned off here, and the server decides what is allowed.</Banner></div> : null}
          {configError ? <div className="shell-note"><Banner tone="warning" title="Settings could not be loaded">Some features are hidden until runtime settings load. <Button onClick={() => void refresh()}>Reload settings</Button></Banner></div> : null}
          <main id="main" ref={main} tabIndex={-1} className="main-area">
            {children}
          </main>
        </div>
      </div>
      <nav className="mobile-nav" aria-label="Workspace">
        {primary.slice(0, 4).map((i) => (
          <Link key={i.to} to={i.to} ariaCurrent={current(i.to)}><Icon name={i.icon} /><span>{i.short}</span></Link>
        ))}
        <button type="button" className="mobile-more" aria-haspopup="dialog" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)}>
          <Icon name="menu" /><span>More</span>
        </button>
      </nav>
      {moreOpen ? (
        <>
          <div className="scrim" onClick={() => setMoreOpen(false)} aria-hidden="true" />
          <div className="drawer-nav" role="dialog" aria-modal="true" aria-label="All workspace pages">
            <div className="row-between">
              <span className="brand"><BrandLockup compact /></span>
              <IconButton icon="close" label="Close menu" onClick={() => setMoreOpen(false)} />
            </div>
            <nav className="nav" aria-label="All workspace pages">
              {visible.map((i) => (
                <Link key={i.to} to={i.to} ariaCurrent={current(i.to)} onNavigate={() => setMoreOpen(false)}><Icon name={i.icon} />{i.label}</Link>
              ))}
            </nav>
            <div className="rail-links">
              {isOwner ? <a className="rail-link" href="/hq"><Icon name="shield" size={16} />Owner HQ</a> : null}
              <a className="rail-link" href="/docs"><Icon name="book" size={16} />Docs</a>
            </div>
          </div>
        </>
      ) : null}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onNavigate={() => { /* navigation handled inside palette */ }} />
    </>
  );
}

export { appHref, IconButton, BrandMark };
